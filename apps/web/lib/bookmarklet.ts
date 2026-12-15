/**
 * "Fill with Hirelens AI": a bookmark the user taps on an employer's application form. It reads the details the user
 * copied in Hirelens AI (clipboard, HireLens-marked JSON only), fills empty text fields, and never submits.
 * It runs only when the user taps it, in their own browser, on the page they opened.
 */
function fill() {
  const go = (raw: string) => {
    let d: { hirelens?: number; fields?: Record<string, string>; coverNote?: string; answers?: { question: string; answer: string }[] };
    try {
      d = JSON.parse(raw);
    } catch {
      d = {};
    }
    if (d.hirelens !== 1) return alert("Copy your details in Hirelens AI first (Copy my details), then tap this bookmark again.");
    const f = d.fields || {};
    const rules: [RegExp, string][] = [
      [/e-?mail/, "email"],
      [/phone|mobile|tel\b|contact number/, "phone"],
      [/linkedin/, "linkedin"],
      [/github/, "github"],
      [/first.?name|given.?name|forename/, "firstName"],
      [/last.?name|family.?name|surname/, "lastName"],
      [/full.?name|^name$|your name|candidate name/, "fullName"],
      [/notice|when can you (start|join)|earliest start|availability/, "noticePeriod"],
      [/expected (salary|ctc|pay|compensation)|salary expectation|desired (salary|pay)/, "expectedPay"],
      [/current (salary|ctc|pay|compensation)/, "currentPay"],
      [/years of experience|total experience|experience \(years\)/, "experience"],
      [/\bcity\b|current location|where are you (based|located)|\blocation\b/, "city"],
    ];
    const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 3);
    let n = 0;
    const set = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, v);
      for (const t of ["input", "change", "blur"]) el.dispatchEvent(new Event(t, { bubbles: true }));
      n++;
    };
    const label = (el: HTMLElement) => {
      const id = el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      return [id && id.textContent, el.closest("label")?.textContent, el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.getAttribute("name"), el.id, el.getAttribute("autocomplete")]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
    };
    document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea").forEach((el) => {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (el.value || el.disabled || el.readOnly || !el.offsetParent) return;
      if (el instanceof HTMLInputElement && !["text", "email", "tel", "url", ""].includes(type)) return;
      const l = label(el);
      if (/captcha|password|otp|one.?time|verification code/.test(l)) return;
      if (el instanceof HTMLTextAreaElement || l.length > 40) {
        const a = (d.answers || []).find((q) => {
          const w = words(q.question);
          return w.length && w.filter((x) => l.includes(x)).length / w.length >= 0.5;
        });
        if (a && !/\(add yours\)/.test(a.answer)) return set(el, a.answer);
        if (el instanceof HTMLTextAreaElement && /cover|motivation|why|about you|additional/.test(l) && d.coverNote) return set(el, d.coverNote);
      }
      for (const [re, key] of rules) if (re.test(l) && f[key]) return set(el, f[key]!);
      // A field labelled just "Name" (or named name / full_name) takes the full name.
      const own = (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent) || el.closest("label")?.textContent || el.getAttribute("aria-label") || "";
      const nm = (el.getAttribute("name") || el.id || "").toLowerCase();
      if (f.fullName && (/^(full |your |candidate )?name$/.test(own.replace(/[*:]/g, " ").replace(/\s+/g, " ").trim().toLowerCase()) || /(^|[_-])(full_?)?name$/.test(nm))) return set(el, f.fullName);
    });
    alert(`Hirelens AI filled ${n} field${n === 1 ? "" : "s"}. Attach your resume, check everything, then submit.`);
  };
  if (navigator.clipboard && navigator.clipboard.readText) navigator.clipboard.readText().then(go, () => go(prompt("Paste your Hirelens AI details here") || ""));
  else go(prompt("Paste your Hirelens AI details here") || "");
}

/** The bookmark's address: the function above as a javascript: URL. */
export function bookmarkletUrl(): string {
  const src = `(${fill.toString()})()`.replace(/\n\s*/g, " ");
  return `javascript:${encodeURIComponent(src)}`;
}
