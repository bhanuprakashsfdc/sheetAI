import {
  cleanData,
  extractTable,
  fetchUrl,
  mapColumns,
  parseJson,
  summarize,
  writeToSheet
} from "./tools.js";

const API_ENDPOINTS = {
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  openai: "https://api.openai.com/v1/chat/completions",
  anthropic: "https://api.anthropic.com/v1/messages",
  grok: "https://api.x.ai/v1/chat/completions"
};

const DEFAULT_MODEL = "openai/gpt-4o-mini";

const PLANNER_SYSTEM_PROMPT = `You are an AI data agent that controls a spreadsheet.

Convert user instructions into a JSON execution plan.

Available tools:
- fetch_url
- extract_table
- parse_json
- map_columns
- write_to_sheet
- clean_data
- summarize

Rules:
- Always break tasks into steps
- Output MUST be valid JSON
- No explanations
- Include step-by-step actions
- Prefer public API endpoints when possible
- Ensure plan ends with write_to_sheet for sheet updates

Example:
{
  "steps": [
    { "tool": "fetch_url", "url": "https://api.example.com/data" },
    { "tool": "parse_json" },
    { "tool": "map_columns", "mapping": { "name": "A", "price": "B" } },
    { "tool": "write_to_sheet" }
  ]
}`;

const TOOL_HANDLERS = {
  fetch_url: fetchUrl,
  extract_table: extractTable,
  parse_json: parseJson,
  clean_data: cleanData,
  map_columns: mapColumns,
  write_to_sheet: writeToSheet,
  summarize: summarize
};

export class AgentRunner {
  constructor({ apiKey, tabId, onLog, onPlan, model = DEFAULT_MODEL, provider = "openrouter" }) {
    this.apiKey = apiKey;
    this.tabId = tabId;
    this.onLog = onLog;
    this.onPlan = onPlan;
    this.model = model;
    this.provider = provider;
    this.abortController = new AbortController();
  }

  stop() {
    this.abortController.abort();
  }

  async run(prompt, existingPlan = null) {
    this.assertReady();

    // Create a new AbortController for each run to allow multiple executions
    this.abortController = new AbortController();

    const context = {
      tabId: this.tabId,
      raw: "",
      data: null,
      outputRows: null,
      signal: this.abortController.signal,
      callLlm: (message, opts) => this.callLlm(message, opts)
    };

    const plan = existingPlan || (await this.plan(prompt));
    this.onPlan?.(plan);
    this.onLog?.("ok", `Plan received with ${plan.steps.length} steps.`);

    for (let idx = 0; idx < plan.steps.length; idx += 1) {
      if (context.signal.aborted) {
        throw new Error("Execution stopped by user.");
      }

      const step = plan.steps[idx];
      const handler = TOOL_HANDLERS[step.tool];
      if (!handler) {
        throw new Error(`Unsupported tool: ${step.tool}`);
      }

      this.onLog?.("info", `(${idx + 1}/${plan.steps.length}) Running ${step.tool}`);

      let attempts = 0;
      const maxAttempts = Number(step.retry ?? 1);
      while (attempts < maxAttempts) {
        attempts += 1;
        try {
          const output = await handler(step, context);
          context.raw = typeof output === "string" ? output : JSON.stringify(output);
          this.onLog?.("ok", `✓ ${step.tool} complete`);
          this.onLog?.("info", previewStepOutput(output));
          break;
        } catch (error) {
          if (attempts >= maxAttempts) {
            throw error;
          }
          this.onLog?.("error", `${step.tool} failed (${attempts}/${maxAttempts}), retrying: ${error.message}`);
        }
      }
    }

    return {
      ok: true,
      context
    };
  }

  async plan(prompt) {
    this.onLog?.("info", "Generating execution plan...");
    const raw = await this.callLlm(prompt, {
      json: true,
      systemPrompt: PLANNER_SYSTEM_PROMPT
    });

    const plan = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!plan?.steps || !Array.isArray(plan.steps)) {
      throw new Error("Planner returned invalid JSON plan.");
    }
    return plan;
  }

  async callLlm(userPrompt, { json = false, systemPrompt = PLANNER_SYSTEM_PROMPT } = {}) {
    const apiUrl = API_ENDPOINTS[this.provider] || API_ENDPOINTS.openrouter;
    
    // Prepare request body based on provider
    let requestBody;
    let headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${this.apiKey}`
    };
    
    if (this.provider === "anthropic") {
      // Anthropic uses a different API format
      requestBody = {
        model: this.model,
        max_tokens: 4096,
        system: systemPrompt,
        messages: [
          { role: "user", content: userPrompt }
        ]
      };
      headers = {
        "Content-Type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01"
      };
    } else {
      // OpenAI-compatible format (OpenRouter, OpenAI, Grok)
      requestBody = {
        model: this.model,
        response_format: json ? { type: "json_object" } : undefined,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ]
      };
    }
    
    const response = await fetch(apiUrl, {
      method: "POST",
      headers: headers,
      body: JSON.stringify(requestBody),
      signal: this.abortController.signal
    });

    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload?.error?.message || "LLM request failed");
    }

    // Extract content based on provider
    if (this.provider === "anthropic") {
      return payload?.content?.[0]?.text || "";
    } else {
      return payload?.choices?.[0]?.message?.content || "";
    }
  }

  assertReady() {
    if (!this.apiKey) {
      throw new Error(`Missing ${this.provider} API key.`);
    }
    if (!this.tabId) {
      throw new Error("No active Google Sheets tab detected.");
    }
  }
}

function previewStepOutput(output) {
  const normalized = typeof output === "string" ? output : JSON.stringify(output);
  return `Preview: ${normalized.slice(0, 280)}${normalized.length > 280 ? "..." : ""}`;
}
