import { AgentRunner } from "./agent.js";
import { getActiveTab, getSheetContext } from "./sheets.js";

const els = {
  providerSelect: document.getElementById("providerSelect"),
  apiKey: document.getElementById("apiKey"),
  toggleKeyVisibility: document.getElementById("toggleKeyVisibility"),
  saveKey: document.getElementById("saveKey"),
  modelSelect: document.getElementById("modelSelect"),
  refreshModels: document.getElementById("refreshModels"),
  prompt: document.getElementById("prompt"),
  runBtn: document.getElementById("runBtn"),
  stopBtn: document.getElementById("stopBtn"),
  logs: document.getElementById("logs"),
  planEditor: document.getElementById("planEditor"),
  togglePlan: document.getElementById("togglePlan"),
  clearLogs: document.getElementById("clearLogs"),
  themeToggle: document.getElementById("themeToggle")
};

let runner = null;

init();

function init() {
  loadSettings();
  bindEvents();
  log("info", "Ready. Select a starting cell in Google Sheets and run the agent.");
}

function bindEvents() {
  els.saveKey.addEventListener("click", saveApiKey);
  els.runBtn.addEventListener("click", runAgent);
  els.stopBtn.addEventListener("click", stopAgent);
  els.togglePlan.addEventListener("click", () => {
    els.planEditor.hidden = !els.planEditor.hidden;
  });
  els.clearLogs.addEventListener("click", () => {
    els.logs.innerHTML = "";
  });
  els.themeToggle.addEventListener("click", toggleTheme);
  els.refreshModels.addEventListener("click", fetchModels);
  els.modelSelect.addEventListener("change", saveSelectedModel);
  els.providerSelect.addEventListener("change", saveSelectedProvider);
  els.toggleKeyVisibility.addEventListener("click", toggleKeyVisibility);
}

async function runAgent() {
  const apiKey = els.apiKey.value.trim();
  const prompt = els.prompt.value.trim();
  const selectedModel = els.modelSelect.value;
  
  if (!apiKey || !prompt) {
    log("error", "Please add API key and instruction prompt.");
    return;
  }

  if (!selectedModel) {
    log("error", "Please select a model.");
    return;
  }

  const active = await getActiveTab();
  if (!active?.tabId || !/docs\.google\.com\/spreadsheets/.test(active.url || "")) {
    log("error", "Open a Google Sheets tab first.");
    return;
  }

  let context;
  try {
    context = await getSheetContext(active.tabId);
    log("info", `Connected to sheet: ${context.sheetName} | Range: ${context.selectedRange || "(current cell)"}`);
  } catch (error) {
    log("error", `Failed to connect to sheet: ${error.message}`);
    return;
  }

  setRunning(true);
  log("info", `Using model: ${selectedModel}`);
  runner = new AgentRunner({
    apiKey,
    model: selectedModel,
    provider: els.providerSelect.value,
    tabId: active.tabId,
    onLog: log,
    onPlan: (plan) => {
      els.planEditor.value = JSON.stringify(plan, null, 2);
    }
  });

  try {
    const editedPlan = safeParsePlan(els.planEditor.value);
    await runner.run(prompt, editedPlan);
    log("ok", "Agent run completed.");
  } catch (error) {
    log("error", error.message);
  } finally {
    setRunning(false);
  }
}

function stopAgent() {
  if (runner) {
    runner.stop();
    log("error", "Stop requested. Cancelling in-flight actions...");
  }
}

function saveApiKey() {
  const key = els.apiKey.value.trim();
  const provider = els.providerSelect.value;
  localStorage.setItem(`sheetai_${provider}_key`, key);
  log("ok", `API key saved for ${provider}.`);
  
  // Automatically fetch models after saving API key
  if (key) {
    fetchModels();
  }
}

function loadSettings() {
  // Load saved provider
  const savedProvider = localStorage.getItem("sheetai_provider") || "openrouter";
  els.providerSelect.value = savedProvider;
  
  // Load saved API key for the selected provider
  const savedKey = localStorage.getItem(`sheetai_${savedProvider}_key`) || "";
  els.apiKey.value = savedKey;
  
  const theme = localStorage.getItem("sheetai_theme") || "dark";
  document.documentElement.dataset.theme = theme;
  
  // Load saved model selection
  const savedModel = localStorage.getItem("sheetai_selected_model") || "";
  if (savedModel) {
    const option = document.createElement("option");
    option.value = savedModel;
    option.textContent = savedModel;
    option.selected = true;
    els.modelSelect.appendChild(option);
  }
  
  // Fetch models if API key is available
  if (els.apiKey.value.trim()) {
    fetchModels();
  }
}

async function fetchModels() {
  const apiKey = els.apiKey.value.trim();
  const provider = els.providerSelect.value;
  
  if (!apiKey) {
    els.modelSelect.innerHTML = '<option value="">Enter API key first</option>';
    return;
  }

  els.modelSelect.innerHTML = '<option value="">Loading models...</option>';
  els.refreshModels.disabled = true;
  log("info", `Fetching available models from ${provider}...`);

  try {
    let modelsUrl;
    let headers = {
      "Authorization": `Bearer ${apiKey}`
    };
    
    // Set API endpoint based on provider
    switch (provider) {
      case "openrouter":
        modelsUrl = "https://openrouter.ai/api/v1/models";
        break;
      case "openai":
        modelsUrl = "https://api.openai.com/v1/models";
        break;
      case "anthropic":
        // Anthropic doesn't have a models endpoint, use hardcoded list
        populateModels([
          { id: "claude-3-5-sonnet-20241022", name: "Claude 3.5 Sonnet", pricing: { prompt: "0.003" } },
          { id: "claude-3-5-haiku-20241022", name: "Claude 3.5 Haiku", pricing: { prompt: "0.00025" } },
          { id: "claude-3-opus-20240229", name: "Claude 3 Opus", pricing: { prompt: "0.015" } },
          { id: "claude-3-sonnet-20240229", name: "Claude 3 Sonnet", pricing: { prompt: "0.003" } },
          { id: "claude-3-haiku-20240307", name: "Claude 3 Haiku", pricing: { prompt: "0.00025" } }
        ]);
        els.refreshModels.disabled = false;
        return;
      case "grok":
        modelsUrl = "https://api.x.ai/v1/models";
        break;
      default:
        throw new Error(`Unknown provider: ${provider}`);
    }

    const response = await fetch(modelsUrl, {
      headers: headers
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch models: ${response.status}`);
    }

    const data = await response.json();
    populateModels(data.data || []);
  } catch (error) {
    log("error", `Failed to load models: ${error.message}`);
    els.modelSelect.innerHTML = '<option value="">Failed to load models</option>';
  } finally {
    els.refreshModels.disabled = false;
  }
}

function populateModels(models) {
  const savedModel = localStorage.getItem("sheetai_selected_model") || "";
  
  // Sort models: free models first, then alphabetically (create a copy to avoid mutating original)
  const sortedModels = [...models].sort((a, b) => {
    const aIsFree = a.pricing?.prompt === "0" || a.pricing?.prompt === 0;
    const bIsFree = b.pricing?.prompt === "0" || b.pricing?.prompt === 0;
    
    if (aIsFree && !bIsFree) return -1;
    if (!aIsFree && bIsFree) return 1;
    return a.name.localeCompare(b.name);
  });

  els.modelSelect.innerHTML = "";
  
  // Add default option
  const defaultOption = document.createElement("option");
  defaultOption.value = "";
  defaultOption.textContent = "Select a model";
  els.modelSelect.appendChild(defaultOption);

  // Add model options
  sortedModels.forEach(model => {
    const option = document.createElement("option");
    option.value = model.id;
    
    const isFree = model.pricing?.prompt === "0" || model.pricing?.prompt === 0;
    const displayName = isFree ? `${model.name} (free)` : model.name;
    option.textContent = displayName;
    
    if (model.id === savedModel) {
      option.selected = true;
    }
    
    els.modelSelect.appendChild(option);
  });

  const freeCount = models.filter(m => m.pricing?.prompt === "0" || m.pricing?.prompt === 0).length;
  log("ok", `Loaded ${models.length} models (${freeCount} free)`);
}

function saveSelectedModel() {
  const selectedModel = els.modelSelect.value;
  if (selectedModel) {
    localStorage.setItem("sheetai_selected_model", selectedModel);
    log("ok", `Model selected: ${selectedModel}`);
  }
}

function saveSelectedProvider() {
  const selectedProvider = els.providerSelect.value;
  localStorage.setItem("sheetai_provider", selectedProvider);
  
  // Load the API key for the selected provider
  const savedKey = localStorage.getItem(`sheetai_${selectedProvider}_key`) || "";
  els.apiKey.value = savedKey;
  
  log("info", `Switched to ${selectedProvider} provider`);
  
  // Fetch models for the new provider
  if (savedKey) {
    fetchModels();
  } else {
    els.modelSelect.innerHTML = '<option value="">Enter API key first</option>';
  }
}

function toggleKeyVisibility() {
  const isPassword = els.apiKey.type === "password";
  els.apiKey.type = isPassword ? "text" : "password";
  els.toggleKeyVisibility.textContent = isPassword ? "🙈" : "👁️";
  els.toggleKeyVisibility.title = isPassword ? "Hide key" : "Show key";
}

function toggleTheme() {
  const current = document.documentElement.dataset.theme;
  const next = current === "light" ? "dark" : "light";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("sheetai_theme", next);
}

function setRunning(isRunning) {
  els.runBtn.disabled = isRunning;
  els.stopBtn.disabled = !isRunning;
}

function safeParsePlan(raw) {
  if (!raw?.trim()) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.steps)) {
      log("info", "Using manually edited plan from JSON editor.");
      return parsed;
    }
    return null;
  } catch {
    log("error", "Plan editor contains invalid JSON. Falling back to fresh plan generation.");
    return null;
  }
}

function log(level, message) {
  const item = document.createElement("div");
  item.className = `log-item ${level === "error" ? "log-item--error" : ""} ${level === "ok" ? "log-item--ok" : ""}`;
  const ts = new Date().toLocaleTimeString();
  item.textContent = `[${ts}] ${message}`;
  els.logs.prepend(item);
}
