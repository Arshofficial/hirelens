// When Hirelens AI is installed or updated, tell any Hirelens AI tabs already open: they show "Installed" right away,
// without a page reload (Chrome only adds content scripts to pages loaded after install).
chrome.runtime.onInstalled.addListener(async () => {
  const tabs = await chrome.tabs.query({ url: ["https://hirelens-web.onrender.com/*", "http://localhost:3000/*"] });
  for (const tab of tabs) {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["connect.js"] }).catch(() => undefined);
  }
});
