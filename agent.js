import {
  cleanData,
  extractTable,
  fetchUrl,
  mapColumns,
  parseJson,
  summarize,
  writeToSheet
} from "./tools.js";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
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
  constructor({ apiKey, tabId, onLog, onPlan, model = DEFAULT_MODEL }) {
    this.apiKey = apiKey;
    this.tabId = tabId;
    this.onLog = onLog;
    this.onPlan = onPlan;
    this.model = model;
    this.abortController = new AbortController();
  }

  stop() {
    this.abortController.abort();
  }

  async run(prompt, existingPlan = null) {
    this.assertReady();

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
    const response = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
        model: this.model,
        response_format: json ? { type: "json_object" } : undefined,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ]
      }),
      signal: this.abortController.signal
    });

    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload?.error?.message || "LLM request failed");
    }

    return payload?.choices?.[0]?.message?.content || "";
  }

  assertReady() {
    if (!this.apiKey) {
      throw new Error("Missing OpenRouter API key.");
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
