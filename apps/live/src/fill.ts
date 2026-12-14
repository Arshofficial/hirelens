/**
 * Autofill that runs inside each frame of the employer's page. It only fills EMPTY fields, never
 * presses submit, and reports what it filled so the user can check it.
 * Kept free of imports: Playwright serialises the function and runs it in the page.
 */
export type FillData = {
  fields: Partial<Record<FieldKey, string>>;
  coverNote?: string;
  answers?: { question: string; answer: string }[];
};
export type FieldKey = "firstName" | "lastName" | "fullName" | "email" | "phone" | "linkedin" | "github" | "website" | "location" | "company" | "title";
export type FillResult = { filled: string[] };

export function fillPage(data: FillData): FillResult {
  const filled: string[] = [];
  const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

  const labelOf = (el: HTMLElement): string => {
    const parts: string[] = [];
    const id = el.getAttribute("id");
    if (id) {
      const l = document.querySelector(`label[for="${CSS.escape(id)}"]`);
      if (l) parts.push(l.textContent ?? "");
    }
    const wrap = el.closest("label");
    if (wrap) parts.push(wrap.textContent ?? "");
    const by = el.getAttribute("aria-labelledby");
    if (by) for (const ref of by.split(/\s+/)) parts.push(document.getElementById(ref)?.textContent ?? "");
    parts.push(el.getAttribute("aria-label") ?? "", el.getAttribute("placeholder") ?? "", el.getAttribute("name") ?? "", id ?? "", el.getAttribute("autocomplete") ?? "");
    // Text just before the field (many forms put the question in a sibling element).
    let prev = el.parentElement;
    for (let i = 0; i < 2 && prev && parts.join("").length < 3; i++, prev = prev.parentElement) parts.push(prev.textContent?.slice(0, 200) ?? "");
    return norm(parts.join(" | "));
  };

  const visible = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
  };

  const setValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    // Native setter + events, so React/Vue forms register the change.
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  };

  const RULES: [FieldKey, RegExp][] = [
    ["email", /e-?mail/],
    ["phone", /phone|mobile|tel\b|contact number|whatsapp/],
    ["linkedin", /linked\s?in/],
    ["github", /git\s?hub/],
    ["firstName", /first.?name|given.?name|fname|forename/],
    ["lastName", /last.?name|family.?name|surname|lname/],
    ["fullName", /full.?name|^name\b|\bname\b(?!.*(company|employer|school|university|reference|manager))|your name|candidate name/],
    ["website", /portfolio|website|personal site|blog|\burl\b/],
    ["location", /\bcity\b|location|where are you based|current address|address-level2/],
    ["company", /current (company|employer)|present (company|employer)|\bemployer\b/],
    ["title", /current (job )?title|current (role|position|designation)|job title/],
  ];

  const words = (s: string) => new Set(norm(s).split(/[^a-z0-9]+/).filter((w) => w.length > 3));
  const overlap = (a: Set<string>, b: Set<string>) => {
    let n = 0;
    for (const w of a) if (b.has(w)) n++;
    return a.size ? n / a.size : 0;
  };
  const usedAnswers = new Set<number>();

  const fields = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea"));
  for (const el of fields) {
    if (el.disabled || el.readOnly || !visible(el)) continue;
    if (el instanceof HTMLInputElement && !["text", "email", "tel", "url", "search", ""].includes(el.type)) continue;
    if (el.value.trim()) continue; // never overwrite what's there
    const label = labelOf(el);
    if (!label || /password|captcha|otp|verification code|search jobs/.test(label)) continue;

    // Application questions: match by the words they share with a prepared answer.
    if (data.answers?.length && (el instanceof HTMLTextAreaElement || label.length > 25)) {
      const lw = words(label);
      let best = -1;
      let score = 0;
      data.answers.forEach((a, i) => {
        if (usedAnswers.has(i)) return;
        const s = overlap(words(a.question), lw);
        if (s > score) [best, score] = [i, s];
      });
      if (best >= 0 && score >= 0.5) {
        usedAnswers.add(best);
        setValue(el, data.answers[best]!.answer);
        filled.push(`Answer: ${data.answers[best]!.question.slice(0, 40)}`);
        continue;
      }
    }
    if (el instanceof HTMLTextAreaElement || el.getAttribute("contenteditable")) {
      if (data.coverNote && /cover|motivation|why (do )?you|why are you|interest(ed)? in|additional information|message to|tell us about yourself/.test(label)) {
        setValue(el, data.coverNote);
        filled.push("Cover note");
        continue;
      }
    }
    const auto = norm(el.getAttribute("autocomplete"));
    const key: FieldKey | undefined =
      auto === "given-name" ? "firstName" : auto === "family-name" ? "lastName" : auto === "name" ? "fullName" : auto === "email" ? "email" : auto === "tel" ? "phone" : RULES.find(([, re]) => re.test(label))?.[0];
    if (!key) continue;
    let value = data.fields[key];
    if (!value && key === "fullName" && data.fields.firstName) value = [data.fields.firstName, data.fields.lastName].filter(Boolean).join(" ");
    if (!value) continue;
    setValue(el, value);
    filled.push(key);
  }
  return { filled };
}
