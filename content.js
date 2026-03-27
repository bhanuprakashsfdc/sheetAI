const SIDEBAR_ID = "sheetai-sidebar-root";
const SIDEBAR_WIDTH = 420;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "SHEETAI_TOGGLE_SIDEBAR") {
    toggleSidebar();
    sendResponse({ ok: true });
    return;
  }

  if (message?.type === "SHEETAI_GET_SHEET_CONTEXT") {
    sendResponse(getSheetContext());
    return;
  }

  if (message?.type === "SHEETAI_WRITE_ROWS") {
    writeRowsToActiveSheet(message.rows || [], message.options || {})
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }
});

function toggleSidebar() {
  const existing = document.getElementById(SIDEBAR_ID);
  if (existing) {
    existing.remove();
    document.documentElement.style.removeProperty("--sheetai-sidebar-width");
    document.body.style.removeProperty("margin-right");
    return;
  }

  const container = document.createElement("div");
  container.id = SIDEBAR_ID;
  Object.assign(container.style, {
    position: "fixed",
    top: "0",
    right: "0",
    width: `${SIDEBAR_WIDTH}px`,
    height: "100vh",
    zIndex: "2147483647",
    borderLeft: "1px solid #1f2937",
    boxShadow: "0 0 24px rgba(0,0,0,.35)",
    background: "#0b1220"
  });

  const iframe = document.createElement("iframe");
  iframe.src = chrome.runtime.getURL("sidebar.html");
  iframe.title = "SheetAI Sidebar";
  Object.assign(iframe.style, {
    width: "100%",
    height: "100%",
    border: "none",
    background: "#0b1220"
  });

  container.appendChild(iframe);
  document.body.appendChild(container);

  document.documentElement.style.setProperty("--sheetai-sidebar-width", `${SIDEBAR_WIDTH}px`);
  document.body.style.marginRight = `${SIDEBAR_WIDTH}px`;
}

function getSheetContext() {
  const sheetName =
    document.querySelector("#docs-sheet-tab .docs-sheet-active-tab .docs-sheet-tab-name")?.textContent?.trim() ||
    document.querySelector(".docs-sheet-active-tab .docs-sheet-tab-name")?.textContent?.trim() ||
    "Unknown Sheet";

  const selectedRange =
    document.querySelector("input[aria-label='Name box']")?.value?.trim() ||
    document.querySelector(".docs-sheet-name-box-input")?.value?.trim() ||
    "";

  const selectedCells = Array.from(document.querySelectorAll("div[role='gridcell'][aria-selected='true']"))
    .slice(0, 50)
    .map((cell) => cell.textContent?.trim() || "");

  return {
    ok: true,
    sheetName,
    selectedRange,
    selectedCells
  };
}

async function writeRowsToActiveSheet(rows, options) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false, error: "No rows to write" };
  }

  const anchorCell = document.querySelector("div[role='gridcell'][aria-selected='true']");
  if (!anchorCell) {
    return { ok: false, error: "Select a starting cell in Google Sheets before running write_to_sheet." };
  }

  anchorCell.click();

  const formulaInput =
    document.querySelector("textarea[aria-label='Formula bar']") ||
    document.querySelector("textarea#t-formula-bar-input") ||
    document.querySelector("textarea.docs-texteventtarget-iframe");

  if (!formulaInput) {
    return { ok: false, error: "Could not find formula input. Google Sheets DOM may have changed." };
  }

  const rowDelay = Number(options.rowDelayMs ?? 90);
  const colDelay = Number(options.colDelayMs ?? 30);

  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c += 1) {
      const value = row[c] == null ? "" : String(row[c]);
      setFormulaValue(formulaInput, value);

      const key = c === row.length - 1 ? "Enter" : "Tab";
      dispatchKey(formulaInput, key);
      await delay(colDelay);
    }

    if (r < rows.length - 1) {
      await delay(rowDelay);
    }
  }

  return { ok: true, insertedRows: rows.length };
}

function setFormulaValue(input, value) {
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function dispatchKey(target, key) {
  const eventInit = {
    key,
    code: key,
    bubbles: true,
    cancelable: true,
    composed: true
  };

  target.dispatchEvent(new KeyboardEvent("keydown", eventInit));
  target.dispatchEvent(new KeyboardEvent("keypress", eventInit));
  target.dispatchEvent(new KeyboardEvent("keyup", eventInit));
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
