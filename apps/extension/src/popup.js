// HireLens extension popup: pick the prepared application for this page, fill the form, mark it applied.
const API = "https://hirelens-api-oop3.onrender.com";
const WEB = "https://hirelens-web.onrender.com";
const app = document.getElementById("app");
const h = (html) => (app.innerHTML = html);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

async function api(path, token, init = {}) {
  const res = await fetch(API + path, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers || {}) } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) throw Object.assign(new Error("signed-out"), { code: 401 });
  if (!res.ok) throw new Error(body?.error?.message || `Request failed (${res.status})`);
  return body;
}

function connectView() {
  h(`<p>Connect this browser to your HireLens account to fill applications.</p>
     <a class="btn primary" href="${WEB}/extension/" target="_blank">Connect in HireLens</a>
     <p class="muted small">Opens HireLens. Sign in, then press “Connect this browser”.</p>`);
}

/** Contact details from the tailored resume: name, email, phone, LinkedIn, GitHub. */
function contact(text) {
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
  const phone = text.match(/(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,4}\)[\s-]?)?\d[\d\s-]{7,13}\d/)?.[0]?.replace(/\s+/g, " ").trim();
  const url = (re) => { const m = text.match(re)?.[0]; return m ? (m.startsWith("http") ? m : `https://${m}`) : undefined; };
  const first = text.split("\n").map((l) => l.trim()).find(Boolean) || "";
  const ok = /^[\p{L}][\p{L} .'-]{1,60}$/u.test(first) && first.split(/\s+/).length <= 5;
  const parts = ok ? first.split(/\s+/).map((w) => (w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w)) : [];
  const f = {
    fullName: parts.join(" ") || undefined, firstName: parts[0], lastName: parts.length > 1 ? parts[parts.length - 1] : undefined,
    email, phone: phone && phone.replace(/\D/g, "").length >= 10 ? phone : undefined,
    linkedin: url(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+/i), github: url(/(?:https?:\/\/)?github\.com\/[A-Za-z0-9_-]+/i),
  };
  Object.keys(f).forEach((k) => f[k] === undefined && delete f[k]);
  return f;
}

/** How well a prepared job's link matches the open tab (same site first, then same path). */
function closeness(jobUrl, tabUrl) {
  try {
    const a = new URL(jobUrl), b = new URL(tabUrl);
    const host = (x) => x.hostname.replace(/^www\./, "");
    if (host(a) !== host(b)) return 0;
    return a.pathname === b.pathname ? 3 : b.pathname.startsWith(a.pathname.split("/").slice(0, 3).join("/")) ? 2 : 1;
  } catch { return 0; }
}

async function fill(token, id, tab, status) {
  status.className = "status";
  status.textContent = "Getting your details and resume…";
  const origin = new URL(tab.url).origin + "/*";
  // Forms are often embedded from another site (e.g. a careers page with a Greenhouse frame): ask once for access to this page's frames.
  await chrome.permissions.request({ origins: [origin] }).catch(() => false);
  const [{ kit }, file, mine] = await Promise.all([
    api(`/v1/applications/${id}/kit`, token),
    api(`/v1/applications/${id}/resume-file`, token),
    api("/v1/apply-details", token).catch(() => ({ details: {} })),
  ]);
  const details = mine.details || {};
  // Answers the AI left as "(add yours)" take the person's own detail when the question is about it.
  const pick = (q) => (/notice|availab|start date|when can you (start|join)|joining/i.test(q) ? "noticePeriod" : /expected|expectation|desired (salary|pay|ctc)/i.test(q) ? "expectedPay" : /current (salary|pay|ctc|compensation)/i.test(q) ? "currentPay" : /years? of experience|how many years|total experience/i.test(q) ? "experience" : /authori[sz]|visa|sponsor|right to work/i.test(q) ? "workAuthorization" : /where are you (based|located)|location|city|relocat/i.test(q) ? "city" : null);
  const answers = kit.answers.map((a) => (/\(add yours\)/i.test(a.answer) && details[pick(a.question)] ? { ...a, answer: details[pick(a.question)] } : a));
  const data = { fields: { ...contact(kit.resume), ...details }, coverNote: kit.coverNote, answers, resume: { name: file.name, mimeType: file.mimeType, base64: file.base64 } };
  await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["fill.js"] });
  const results = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: (d) => window.__hirelensFill && window.__hirelensFill(d), args: [data] });
  let filled = 0, attached = false, left = 0;
  for (const r of results) { try { const v = JSON.parse(r.result || "{}"); filled += v.filled || 0; left += v.left || 0; attached = attached || v.resume; } catch {} }
  status.textContent = `Filled ${filled} field${filled === 1 ? "" : "s"}${attached ? " · resume attached" : ""}.${left ? ` ${left} left for you (choices, location, questions).` : ""} Check everything, complete any step the site asks for, then submit.`;
}

async function main() {
  const { token } = await chrome.storage.local.get("token");
  if (!token) return connectView();
  // ?tab=<id> lets tests drive the popup from its own tab; normally it's the active tab.
  const forced = Number(new URLSearchParams(location.search).get("tab"));
  const tab = forced ? await chrome.tabs.get(forced) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  let list;
  try {
    list = (await api("/v1/ext/applications", token)).applications;
  } catch (e) {
    if (e.code === 401) { await chrome.storage.local.remove("token"); return connectView(); }
    return h(`<p class="status error">${esc(e.message)}</p>`);
  }
  if (!list.length) return h(`<p>No prepared applications yet.</p><p class="muted">In HireLens, open a job and press Apply with AI. It appears here.</p><a class="btn" href="${WEB}/" target="_blank">Open HireLens</a>`);
  // First choice: the job matching this page's site; next, the job last opened from HireLens (within 6 hours),
  // since job boards and sign-ins often lead to an employer site with a different address.
  const { current } = await chrome.storage.local.get("current");
  const recent = current && Date.now() - current.at < 6 * 3600_000 ? current.id : null;
  const score = (a) => closeness(a.jobUrl, tab?.url) * 10 + (a.id === recent ? 5 : 0) + (a.applied ? -1 : 0);
  const ranked = [...list].sort((a, b) => score(b) - score(a));
  const best = ranked[0];
  const matched = closeness(best.jobUrl, tab?.url) > 0 || best.id === recent;
  h(`<label>Application
       <select id="pick">${ranked.map((a) => `<option value="${esc(a.id)}">${esc(a.role)} · ${esc(a.company)}${a.applied ? " (applied)" : ""}</option>`).join("")}</select></label>
     ${matched ? (best.id === recent && !closeness(best.jobUrl, tab?.url) ? `<p class="muted small">The job you opened from HireLens.</p>` : "") : `<p class="muted small">Pick the job this form is for.</p>`}
     <div class="row"><button class="primary" id="fill">Fill this page</button><button id="open">Open job</button></div>
     <button id="applied">I submitted it</button>
     <p id="status" class="muted small">HireLens never submits for you.</p>`);
  const pick = document.getElementById("pick");
  const status = document.getElementById("status");
  const selected = () => list.find((a) => a.id === pick.value);
  document.getElementById("open").onclick = () => selected()?.jobUrl && chrome.tabs.create({ url: selected().jobUrl });
  document.getElementById("fill").onclick = async (e) => {
    e.target.disabled = true;
    try { await fill(token, pick.value, tab, status); } catch (err) { status.className = "status error"; status.textContent = err.message; }
    e.target.disabled = false;
  };
  document.getElementById("applied").onclick = async (e) => {
    e.target.disabled = true;
    try { await api(`/v1/applications/${pick.value}/applied`, token, { method: "POST", body: "{}" }); status.className = "status"; status.textContent = "Marked as applied in your HireLens tracker."; }
    catch (err) { status.className = "status error"; status.textContent = err.message; e.target.disabled = false; }
  };
}
main();
