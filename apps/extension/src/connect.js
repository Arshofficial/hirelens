// Runs only on the HireLens web app. Lets HireLens see the extension is installed, and hand it this
// browser's extension key when the user presses "Connect this browser" there.
(function () {
  const announce = () => window.postMessage({ type: "hirelens-extension-present", version: chrome.runtime.getManifest().version }, location.origin);
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin || !e.data) return;
    if (e.data.type === "hirelens-extension-ping") announce();
    if (e.data.type === "hirelens-extension-connect" && typeof e.data.token === "string" && /^hle_[\w-]{20,64}$/.test(e.data.token)) {
      chrome.storage.local.set({ token: e.data.token, connectedAt: Date.now() }, () =>
        window.postMessage({ type: "hirelens-extension-connected" }, location.origin),
      );
    }
  });
  announce();
})();
