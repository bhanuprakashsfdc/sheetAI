const SHEETS_MATCH = /^https:\/\/docs\.google\.com\/spreadsheets\//;

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id || !tab.url || !SHEETS_MATCH.test(tab.url)) {
    return;
  }

  await chrome.tabs.sendMessage(tab.id, { type: "SHEETAI_TOGGLE_SIDEBAR" });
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
      sendResponse({ ok: true, data: response });
    });

    return true;
  }
});
