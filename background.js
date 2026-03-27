const SHEETS_MATCH = /^https:\/\/docs\.google\.com\/spreadsheets\//;

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id || !tab.url || !SHEETS_MATCH.test(tab.url)) {
    return;
  }

  try {
    await chrome.tabs.sendMessage(tab.id, { type: "SHEETAI_TOGGLE_SIDEBAR" });
  } catch (error) {
    // Content script not ready yet, inject it first
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"]
    });
    // Try again after injection
    await chrome.tabs.sendMessage(tab.id, { type: "SHEETAI_TOGGLE_SIDEBAR" });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "SHEETAI_GET_ACTIVE_TAB") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      sendResponse({ tabId: tab?.id ?? null, url: tab?.url ?? null });
    });
    return true;
  }

  if (message?.type === "SHEETAI_FORWARD_TO_CONTENT") {
    const tabId = message.tabId;
    if (!tabId) {
      sendResponse({ ok: false, error: "Missing tabId" });
      return;
    }

    chrome.tabs.sendMessage(tabId, message.payload, (response) => {
      const runtimeErr = chrome.runtime.lastError;
      if (runtimeErr) {
        sendResponse({ ok: false, error: runtimeErr.message });
        return;
      }
      // Check if the content script returned an error
      if (response && typeof response === 'object' && response.ok === false) {
        sendResponse({ ok: false, error: response.error || "Content script operation failed" });
        return;
      }
      sendResponse({ ok: true, data: response });
    });

    return true;
  }
});
