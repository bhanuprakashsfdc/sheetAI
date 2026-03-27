import { AgentRunner } from "./agent.js";
import { getActiveTab, getSheetContext } from "./sheets.js";

const els = {
  apiKey: document.getElementById("apiKey"),
  saveKey: document.getElementById("saveKey"),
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
}

async function runAgent() {
  const apiKey = els.apiKey.value.trim();
  const prompt = els.prompt.value.trim();
  if (!apiKey || !prompt) {
    log("error", "Please add API key and instruction prompt.");
    return;
  }

  const active = await getActiveTab();
  if (!active?.tabId || !/docs\.google\.com\/spreadsheets/.test(active.url || "")) {
    log("error", "Open a Google Sheets tab first.");
    return;
  }

  const context = await getSheetContext(active.tabId);
  log("info", `Connected to sheet: ${context.sheetName} | Range: ${context.selectedRange || "(current cell)"}`);

  setRunning(true);
  runner = new AgentRunner({
    apiKey,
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
  localStorage.setItem("sheetai_openrouter_key", key);
  log("ok", "API key saved locally in this browser profile.");
}

function loadSettings() {
  els.apiKey.value = localStorage.getItem("sheetai_openrouter_key") || "";
  const theme = localStorage.getItem("sheetai_theme") || "dark";
  document.documentElement.dataset.theme = theme;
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
