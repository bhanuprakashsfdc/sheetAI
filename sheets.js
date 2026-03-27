/**
 * Small adapter for talking to the content script running on Google Sheets.
 * Sidebar runs in an extension iframe and cannot directly manipulate the page DOM.
 */
export async function getActiveTab() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "SHEETAI_GET_ACTIVE_TAB" }, resolve);
  });
}

export async function getSheetContext(tabId) {
  return forwardToContent(tabId, { type: "SHEETAI_GET_SHEET_CONTEXT" });
}

export async function writeRows(tabId, rows, options = {}) {
  return forwardToContent(tabId, {
    type: "SHEETAI_WRITE_ROWS",
    rows,
    options
  });
}

async function forwardToContent(tabId, payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      {
        type: "SHEETAI_FORWARD_TO_CONTENT",
        tabId,
        payload
      },
      (result) => {
        if (!result?.ok) {
          reject(new Error(result?.error || "Failed to communicate with content script"));
          return;
        }
        resolve(result.data);
      }
    );
  });
}
