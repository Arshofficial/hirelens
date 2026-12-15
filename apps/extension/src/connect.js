// Runs only on the Hirelens AI web app. Lets Hirelens AI see the extension is installed, and hand it this
// browser's extension key when the user presses "Connect this browser" there.
(function () {
  if (window.__hirelensConnect) return window.__hirelensConnect(); // already running here: just say hello again

  const announce = () => window.postMessage({ type: "hirelens-extension-present", version: chrome.runtime.getManifest().version }, location.origin);
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin || !e.data) return;
    if (e.data.type === "hirelens-extension-ping") announce();
    // The job the user just opened from Hirelens AI: the popup picks it even after the site sends them elsewhere
    // (a job board's page, a sign-in, then the employer's own form).
    if (e.data.type === "hirelens-extension-current" && typeof e.data.applicationId === "string" && /^[0-9a-f-]{36}$/.test(e.data.applicationId)) {
      chrome.storage.local.set({ current: { id: e.data.applicationId, label: String(e.data.label || "").slice(0, 160), at: Date.now() } });
    }
    if (e.data.type === "hirelens-extension-connect" && typeof e.data.token === "string" && /^hle_[\w-]{20,64}$/.test(e.data.token)) {
      chrome.storage.local.set({ token: e.data.token, connectedAt: Date.now() }, () =>
        window.postMessage({ type: "hirelens-extension-connected" }, location.origin),
      );
    }
  });
  window.__hirelensConnect = announce;
  announce();
})();
