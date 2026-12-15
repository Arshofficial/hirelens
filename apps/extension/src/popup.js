// Hirelens AI extension popup: see which form this is, pick the prepared application, fill it (every step of
// multi-page forms), then record the outcome: submitted, or couldn't apply.
const API = "https://hirelens-api-oop3.onrender.com";
const WEB = "https://hirelens-web.onrender.com";
const app = document.getElementById("app");
const h = (html) => (app.innerHTML = html);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const $ = (id) => document.getElementById(id);

async function api(path, token, init = {}) {
  const res = await fetch(API + path, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers || {}) } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) throw Object.assign(new Error("signed-out"), { code: 401 });
  if (!res.ok) throw new Error(body?.error?.message || `Request failed (${res.status})`);
  return body;
}

function connectView() {
  h(`<p>Connect this browser to your Hirelens AI account to fill applications.</p>
     <a class="btn primary" href="${WEB}/extension/" target="_blank">Connect in Hirelens AI</a>
     <p class="muted small">Opens Hirelens AI. Sign in, then press “Connect this browser”.</p>`);
}

const COMPANY = /\b(inc|ltd|llc|llp|gmbh|pvt|private limited|limited|corp(oration)?|technologies|labs|solutions|systems|software|group|bank|consulting|services)\b\.?/i;
/** Contact details from the resume: name, email, phone, links; current company and title when the resume says so plainly. */
function contact(text) {
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
  const phone = text.match(/(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,4}\)[\s-]?)?\d[\d\s-]{7,13}\d/)?.[0]?.replace(/\s+/g, " ").trim();
  const url = (re) => { const m = text.match(re)?.[0]; return m ? (m.startsWith("http") ? m : `https://${m}`) : undefined; };
  const lines = text.split("\n").map((l) => l.trim());
  const first = lines.find(Boolean) || "";
  const ok = /^[\p{L}][\p{L} .'-]{1,60}$/u.test(first) && first.split(/\s+/).length <= 5;
  const parts = ok ? first.split(/\s+/).map((w) => (w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w)) : [];
  // First entry under the experience heading, e.g. "Software Developer — Varite Inc., Gurugram   Aug 2025 – Present".
  let currentCompany, currentTitle;
  const ex = lines.findIndex((l) => /^(professional |work )?experience|employment( history)?$/i.test(l));
  if (ex >= 0) {
    const entry = lines.slice(ex + 1).find((l) => l && !/^[-•*▪–◦]\s/.test(l));
    const bits = (entry || "").replace(/\s{2,}.*$|\b(19|20)\d{2}\b.*$|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(19|20)\d{2}.*$/i, "").split(/\s+[—–|]\s+|\s+-\s+|\s+at\s+/).map((b) => b.replace(/[,;]\s*[^,;]*$/, (m) => (COMPANY.test(m) ? m : "")).trim()).filter(Boolean);
    if (bits.length === 2) {
      const [a, b] = bits;
      if (COMPANY.test(b) && !COMPANY.test(a)) { currentTitle = a; currentCompany = b.replace(/,\s*[^,]*$/, ""); }
      else if (COMPANY.test(a) && !COMPANY.test(b)) { currentCompany = a.replace(/,\s*[^,]*$/, ""); currentTitle = b; }
    }
  }
  const f = {
    fullName: parts.join(" ") || undefined, firstName: parts[0], lastName: parts.length > 1 ? parts[parts.length - 1] : undefined,
    email, phone: phone && phone.replace(/\D/g, "").length >= 10 ? phone : undefined,
    linkedin: url(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+/i), github: url(/(?:https?:\/\/)?github\.com\/[A-Za-z0-9_-]+/i),
    currentCompany, currentTitle,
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

/** Which applicant system this page is, how many fields it shows, and forms embedded from other sites (frames). */
async function detect(tab) {
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["fill.js"] });
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => window.__hirelensDetect && window.__hirelensDetect() });
    const v = JSON.parse(r?.result || "{}");
    return { ats: v.ats || "", fields: v.fields || 0, frames: Array.isArray(v.frames) ? v.frames : [] };
  } catch {
    return { ats: "", fields: 0, frames: [], blocked: true };
  }
}

async function fill(token, id, tab, status, watch, site) {
  status.className = "status";
  status.textContent = "Getting your details and resume…";
  // Forms are often embedded from another site (a Comeet or Greenhouse frame on a careers page): ask once for this
  // page's site and the form's. Asked first, while the click still counts as the person's own action.
  const frames = site?.frames || [];
  const origins = [new URL(tab.url).origin, ...frames.map((f) => f.origin)].filter((o, i, a) => a.indexOf(o) === i).map((o) => o + "/*");
  const granted = await chrome.permissions.request({ origins }).catch(() => false);
  if (!granted && frames.length) {
    status.className = "status warn";
    status.innerHTML = `This form sits inside a frame from <b>${esc(new URL(frames[0].origin).hostname)}</b>. Allow access when Chrome asks, or open the form on its own and press Fill there.<br><button id="solo">Open the form on its own</button>`;
    document.getElementById("solo").onclick = () => chrome.tabs.create({ url: frames[0].url });
    return;
  }
  const [{ kit }, file, mine] = await Promise.all([
    api(`/v1/applications/${id}/kit`, token),
    api(`/v1/applications/${id}/resume-file`, token),
    api("/v1/apply-details", token).catch(() => ({ details: {} })),
  ]);
  const details = mine.details || {};
  // Answers the AI left as "(add yours)" take the person's own detail when the question is about it.
  const pick = (q) => (/notice|availab|start date|when can you (start|join)|joining/i.test(q) ? "noticePeriod" : /expected|expectation|desired (salary|pay|ctc)/i.test(q) ? "expectedPay" : /current (salary|pay|ctc|compensation)/i.test(q) ? "currentPay" : /years? of experience|how many years|total experience/i.test(q) ? "experience" : /authori[sz]|visa|sponsor|right to work/i.test(q) ? "workAuthorization" : /where are you (based|located)|location|city|relocat/i.test(q) ? "city" : null);
  const answers = kit.answers.map((a) => (/\(add yours\)/i.test(a.answer) && details[pick(a.question)] ? { ...a, answer: details[pick(a.question)] } : a));
  const data = { allFrames: true, watch, fields: { ...contact(kit.resume), ...details }, coverNote: kit.coverNote, answers, resume: { name: file.name, mimeType: file.mimeType, base64: file.base64 } };
  status.textContent = "Filling…";
  await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["fill.js"] });
  const results = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: (d) => window.__hirelensFillAsync && window.__hirelensFillAsync(d), args: [data] });
  const sum = { filled: 0, resume: false, left: 0, leftLabels: [], sensitive: 0, consent: 0, ats: "" };
  for (const r of results) {
    try {
      const v = JSON.parse(r.result || "{}");
      sum.filled += v.filled || 0; sum.left += v.left || 0; sum.sensitive += v.sensitive || 0; sum.consent += v.consent || 0;
      sum.resume = sum.resume || v.resume; sum.ats = sum.ats || v.ats;
      for (const l of v.leftLabels || []) if (!sum.leftLabels.includes(l)) sum.leftLabels.push(l);
    } catch {}
  }
  const lines = [`<b>Filled ${sum.filled} field${sum.filled === 1 ? "" : "s"}${sum.resume ? " · resume attached" : ""}.</b>`];
  if (sum.leftLabels.length) lines.push(`Still needed (outlined in amber):<ul>${sum.leftLabels.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`);
  else if (sum.left) lines.push(`${sum.left} required field${sum.left === 1 ? "" : "s"} still need you (outlined in amber).`);
  const yours = [sum.sensitive && `${sum.sensitive} equal-opportunity question${sum.sensitive === 1 ? "" : "s"}`, sum.consent && `${sum.consent} consent box${sum.consent === 1 ? "" : "es"}`].filter(Boolean);
  if (yours.length) lines.push(`<span class="muted">Left for you on purpose: ${yours.join(", ")}.</span>`);
  lines.push(watch ? `<span class="muted">Next steps of this form fill as they appear. Check everything, then submit.</span>` : `<span class="muted">Check everything, complete any step the site asks for, then submit.</span>`);
  status.innerHTML = lines.join("<br>");
  if (!sum.filled && !sum.resume) {
    status.className = "status warn";
    status.innerHTML = frames.length
      ? `Couldn't reach the form inside this page. <button id="solo">Open the form on its own</button> and press Fill there.`
      : `No form fields filled here. If the form sits behind a sign-in or an "Apply" button, open it first, then press Fill again.`;
    if (frames.length) document.getElementById("solo").onclick = () => chrome.tabs.create({ url: frames[0].url });
  }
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
  if (!list.length) return h(`<p>No prepared applications yet.</p><p class="muted">In Hirelens AI, open a job and press Apply with AI. It appears here.</p><a class="btn" href="${WEB}/" target="_blank">Open Hirelens AI</a>`);
  // First choice: the job matching this page's site; next, the job last opened from Hirelens AI (within 6 hours),
  // since job boards and sign-ins often lead to an employer site with a different address.
  const { current, watch: watchPref } = await chrome.storage.local.get(["current", "watch"]);
  const recent = current && Date.now() - current.at < 6 * 3600_000 ? current.id : null;
  const score = (a) => closeness(a.jobUrl, tab?.url) * 10 + (a.id === recent ? 5 : 0) + (a.applied ? -1 : 0) + (a.status === "failed" ? -2 : 0);
  const ranked = [...list].sort((a, b) => score(b) - score(a));
  const best = ranked[0];
  const matched = closeness(best.jobUrl, tab?.url) > 0 || best.id === recent;
  const tag = (a) => (a.status === "failed" ? " (couldn't apply)" : a.applied ? " (applied)" : "");
  h(`<div id="site" class="site muted small">Checking this page…</div>
     <label>Application
       <select id="pick">${ranked.map((a) => `<option value="${esc(a.id)}">${esc(a.role)} · ${esc(a.company)}${tag(a)}</option>`).join("")}</select></label>
     ${matched ? (best.id === recent && !closeness(best.jobUrl, tab?.url) ? `<p class="muted small">The job you opened from Hirelens AI.</p>` : "") : `<p class="muted small">Pick the job this form is for.</p>`}
     <div class="row"><button class="primary" id="fill">Fill this page</button><button id="open">Open job</button></div>
     <label class="check"><input type="checkbox" id="watch" ${watchPref === false ? "" : "checked"} /> Keep filling the next steps of this form</label>
     <p id="status" class="muted small">Hirelens AI fills and attaches; you check and submit. It never submits for you.</p>
     <div class="outcome">
       <button id="applied">I submitted it</button>
       <button id="failed" class="ghost">Couldn't apply</button>
     </div>
     <div id="why" class="why" hidden>
       <label>What went wrong?
         <select id="reason"><option>The form had errors</option><option>The job is closed</option><option>The site blocked me</option><option>Sign-in or account needed</option><option>Other</option></select></label>
       <button id="failedOk">Save to tracker</button>
     </div>`);
  const pick = $("pick"), status = $("status");
  let site = null;
  detect(tab).then((d) => {
    site = d;
    const inFrame = d.frames.length ? ` · form from ${esc(new URL(d.frames[0].origin).hostname)}` : "";
    $("site").innerHTML = d.blocked ? "Hirelens AI can't read this page (browser page or store)."
      : d.ats ? `<span class="dot"></span>${esc(d.ats)} form${d.fields ? ` · ${d.fields} field${d.fields === 1 ? "" : "s"}` : ""}${inFrame}`
      : d.fields ? `<span class="dot"></span>Application form · ${d.fields} fields${inFrame}`
      : d.frames.length ? `<span class="dot"></span>Form inside the page${inFrame}` : "No form fields on this page yet.";
  });
  const selected = () => list.find((a) => a.id === pick.value);
  $("watch").onchange = (e) => chrome.storage.local.set({ watch: e.target.checked });
  $("open").onclick = () => selected()?.jobUrl && chrome.tabs.create({ url: selected().jobUrl });
  $("fill").onclick = async (e) => {
    e.target.disabled = true;
    try { await fill(token, pick.value, tab, status, $("watch").checked, site); } catch (err) { status.className = "status error"; status.textContent = err.message; }
    e.target.disabled = false;
    e.target.textContent = "Fill again";
  };
  $("applied").onclick = async (e) => {
    e.target.disabled = true;
    try { await api(`/v1/applications/${pick.value}/applied`, token, { method: "POST", body: "{}" }); status.className = "status"; status.textContent = "Marked as applied in your Hirelens AI tracker."; }
    catch (err) { status.className = "status error"; status.textContent = err.message; e.target.disabled = false; }
  };
  $("failed").onclick = () => { $("why").hidden = false; };
  $("failedOk").onclick = async (e) => {
    e.target.disabled = true;
    try {
      await api(`/v1/applications/${pick.value}/failed`, token, { method: "POST", body: JSON.stringify({ reason: $("reason").value }) });
      $("why").hidden = true; status.className = "status"; status.textContent = "Saved as “Couldn't apply” in your tracker.";
    } catch (err) { status.className = "status error"; status.textContent = err.message; e.target.disabled = false; }
  };
}
main();
