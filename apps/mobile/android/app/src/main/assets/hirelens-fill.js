// Hirelens AI form filler (v2), shared by the Android app and the browser extension. It never submits.
//
// It knows the common applicant systems found behind Hirelens AI listings (Greenhouse, Lever, Ashby, SmartRecruiters,
// Workday, Workable and smaller European ones), reads each field's real label (labels, ARIA, web-component hosts,
// fieldset legends, Lever cards), decides what the field asks for, and fills it in the shape the site expects:
// plain text, numbers only, a dropdown option, a radio choice, or a search-as-you-type pick (city, country).
//
// It leaves for the person: demographic / equal-opportunity questions, consent and declaration boxes, anything it
// is not sure about, sign-ins and human checks. Filled fields flash green; required fields left empty get an
// amber outline until the person fills them.
//
//   window.__hirelensFill(data)       → JSON string, first pass only (the Android app calls this).
//   window.__hirelensFillAsync(data)  → Promise<JSON string>, everything incl. pick-lists (the extension calls this).
//   data.watch = true                 → keep filling new steps of multi-page forms for 15 minutes.
(function () {
  if (window.__hirelensFillAsync) return;

  // ---------- what a field asks for ----------
  var SENSITIVE = /gender|\bsex\b|pronoun|\brace\b|racial|ethnic|disab|veteran|transgender|sexual orientation|lgbt|religio|date of birth|\bdob\b|\bage\b|marital|criminal|convict|caste|pregnan|medical|health condition|hispanic|latino/i;
  var CONSENT = /consent|privacy|terms|i agree|agree to|acknowledg|gdpr|data processing|i certify|i confirm|declar|attest|accurate and complete|retain my|talent (pool|community)|marketing|newsletter|subscribe/i;
  var SKIP = /captcha|password|otp|one.?time|verification code|security code|middle name|country code|dial code|extension\b|salutation|suffix|referr(al|er) (name|code|email)|employee id|who referred/i;

  // Ordered: specific before general. [pattern on label, key]
  var RULES = [
    [/(confirm|re-?enter|repeat|verify|retype|again).{0,20}e-?mail|e-?mail.{0,12}(confirm|again)/i, "emailConfirm"],
    [/e-?mail/i, "email"],
    [/phone|mobile|\btel\b|contact number|whatsapp/i, "phone"],
    [/linked.?in/i, "linkedin"],
    [/github/i, "github"],
    [/portfolio|personal (site|website)|^website|website url|\bblog\b/i, "website"],
    [/preferred (first )?name|nickname/i, "firstName"],
    [/first.?name|given.?name|forename/i, "firstName"],
    [/last.?name|family.?name|surname/i, "lastName"],
    [/full.?name|^name$|^your name|candidate name|legal name|^name\b/i, "fullName"],
    [/current (company|employer|organi[sz]ation)|^company$|^employer|most recent (company|employer)|present employer/i, "currentCompany"],
    [/current (job )?(title|role|position|designation)|^job title$|^designation/i, "currentTitle"],
    [/notice|when can you (start|join)|earliest (start|joining)|availability to (start|join)|joining date|available to start/i, "noticePeriod"],
    [/expect(ed|ation)s?.{0,25}(salary|ctc|pay|compensation|remuneration)|(salary|ctc|pay|compensation).{0,15}expect|desired (salary|pay|compensation)/i, "expectedPay"],
    [/current.{0,15}(salary|ctc|pay|compensation|remuneration)|(salary|ctc|compensation).{0,10}current/i, "currentPay"],
    [/years.{0,20}experience|experience.{0,20}years|total experience|how much experience|relevant experience \(/i, "experience"],
    [/relocat/i, "relocate"],
    [/sponsor/i, "sponsorship"],
    [/authori[sz]ed to work|eligib\w* to work|right to work|work (permit|authori[sz]ation)|legally (able|allowed|permitted) to work/i, "workAuthorization"],
    [/how did you (hear|find|learn|come across|get to know|come to know)|where did you (hear|find|see|learn)|source of (application|hire)|referral source|^source$/i, "howHeard"],
    [/^country|country of residence|country\b.{0,20}(live|reside|based)|which country/i, "country"],
    [/\bcity\b|current location|where are you (currently )?(based|located)|^location|\blocation\b|town|place of residence|address.{0,10}city/i, "city"],
    [/cover.?letter|message to|note to|hiring (manager|team)|why (do you want|are you interested|this role|us)|motivation|about yourself|introduce yourself|additional information|anything else|personal note|^note$|^comments?$/i, "coverNote"],
  ];

  // Applicant-system field names and ids that say exactly what a field is (checked before labels).
  var NAMES = [
    [/^(first_name|firstname|first-name-input|fname|legalNameSection_firstName|_systemfield_first_name)$/i, "firstName"],
    [/^(last_name|lastname|last-name-input|lname|legalNameSection_lastName|_systemfield_last_name)$/i, "lastName"],
    [/^(name|full_name|fullname|_systemfield_name|candidate_name)$/i, "fullName"],
    [/^(email|email-input|_systemfield_email|candidate_email|emailAddress)$/i, "email"],
    [/^(confirm-email-input|confirm_email|email_confirmation|emailConfirm)$/i, "emailConfirm"],
    [/^(phone|phone-number|phoneNumber|mobile|candidate_phone|phone-input)$/i, "phone"],
    [/^(org|company|current_company)$/i, "currentCompany"],
    [/^(location|candidate-location|addressSection_city|city)$/i, "city"],
    [/^urls\[linkedin\]$|^linkedin(-input)?$/i, "linkedin"],
    [/^urls\[github\]$|^github$/i, "github"],
    [/^urls\[portfolio\]$|^(website|portfolio)$/i, "website"],
    [/^country$/i, "country"],
  ];
  var AUTOCOMPLETE = { "given-name": "firstName", "family-name": "lastName", name: "fullName", email: "email", tel: "phone", "tel-national": "phone",
    organization: "currentCompany", "organization-title": "currentTitle", "address-level2": "city", country: "country", "country-name": "country", url: "website" };

  var DIAL = [["+91", "India"], ["+44", "United Kingdom"], ["+353", "Ireland"], ["+1", "United States"], ["+61", "Australia"], ["+65", "Singapore"],
    ["+49", "Germany"], ["+33", "France"], ["+31", "Netherlands"], ["+971", "United Arab Emirates"], ["+64", "New Zealand"], ["+27", "South Africa"], ["+34", "Spain"], ["+39", "Italy"], ["+48", "Poland"]];

  function atsOfHost(h) {
    return /greenhouse\.io$/.test(h) ? "Greenhouse" : /lever\.co$/.test(h) ? "Lever" : /ashbyhq\.com$/.test(h) ? "Ashby" : /smartrecruiters\.com$/.test(h) ? "SmartRecruiters" :
      /comeet\.(co|com)$/.test(h) ? "Comeet" : /workable\.com$/.test(h) ? "Workable" : /myworkdayjobs\.com$/.test(h) ? "Workday" : /recruitee\.com$/.test(h) ? "Recruitee" : /personio\.(de|com)$/.test(h) ? "Personio" : "";
  }
  function ats() {
    var h = location.hostname, d = document;
    if (/comeet\.(co|com)$/.test(h)) return "Comeet";
    if (/greenhouse\.io$/.test(h) || d.querySelector("#application_form, form#application-form, #grnhse_app, iframe[src*='greenhouse.io'], form[action*='greenhouse']")) return "Greenhouse";
    if (/lever\.co$/.test(h)) return "Lever";
    if (/ashbyhq\.com$/.test(h)) return "Ashby";
    if (/smartrecruiters\.com$/.test(h)) return "SmartRecruiters";
    if (/myworkdayjobs\.com$|workday\.com$/.test(h)) return "Workday";
    if (/workable\.com$/.test(h)) return "Workable";
    if (/personio\.(de|com)$/.test(h)) return "Personio";
    if (/recruitee\.com$/.test(h)) return "Recruitee";
    if (/teamtailor\.com$/.test(h)) return "Teamtailor";
    if (/bamboohr\.com$/.test(h)) return "BambooHR";
    if (/breezy\.hr$/.test(h)) return "Breezy";
    if (/applytojob\.com$/.test(h)) return "JazzHR";
    if (/icims\.com$/.test(h)) return "iCIMS";
    if (/successfactors|sapsf/.test(h)) return "SuccessFactors";
    if (/taleo\.net$/.test(h)) return "Taleo";
    if (/join\.com$/.test(h)) return "JOIN";
    if (/rippling\.com$/.test(h)) return "Rippling";
    if (/dover\.(com|io)$/.test(h)) return "Dover";
    if (/pinpointhq\.com$/.test(h)) return "Pinpoint";
    return "";
  }

  // ---------- reading the page ----------
  function deep(root, sel) {
    var out = Array.prototype.slice.call(root.querySelectorAll(sel));
    root.querySelectorAll("*").forEach(function (n) { if (n.shadowRoot) out = out.concat(deep(n.shadowRoot, sel)); });
    return out;
  }
  function host(el) { var r = el.getRootNode && el.getRootNode(); return r && r.host ? r.host : null; }
  function visible(el) { return !!(el.offsetParent || (el.getClientRects && el.getClientRects().length)); }
  function clean(s) { return String(s || "").replace(/[*:]+/g, " ").replace(/\s+/g, " ").trim(); }
  function byId(el, id) { var r = el.getRootNode(); return (r.getElementById ? r.getElementById(id) : null) || el.ownerDocument.getElementById(id); }

  /** A label's own words, without the text of controls inside it (a select's options, say). */
  function textOf(node) {
    var c = node.cloneNode(true);
    Array.prototype.forEach.call(c.querySelectorAll("select, input, textarea, option, [role=listbox]"), function (x) { x.remove(); });
    return c.textContent;
  }
  /** The question a field asks, as the person sees it. */
  function labelOf(el) {
    var r = el.getRootNode(), t = "";
    if (el.id && r.querySelector) { var l = r.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l) t = textOf(l); }
    if (!t && el.closest("label")) t = textOf(el.closest("label"));
    if (!t && el.getAttribute("aria-labelledby")) t = el.getAttribute("aria-labelledby").split(/\s+/).map(function (i) { var n = byId(el, i); return n ? n.textContent : ""; }).join(" ");
    var h = host(el);
    if (!t) t = el.getAttribute("aria-label") || (h && (h.getAttribute("label") || h.getAttribute("aria-label"))) || "";
    if (!t && h && r.querySelectorAll && r.querySelectorAll("input, textarea, select").length === 1) { var hl = r.querySelector("label"); if (hl) t = hl.textContent; }
    if (!t) { var q = el.closest(".application-question, .custom-question, [data-automation-id^='formField'], .field, .form-group, .form-field"); if (q) { var ql = q.querySelector("label, legend, .application-label, .text, [class*='label']"); if (ql && ql !== el) t = ql.textContent; } }
    if (!t) { var fs = el.closest("fieldset"); if (fs && fs.querySelector("legend")) t = fs.querySelector("legend").textContent; }
    if (!t) { var p = el.parentElement; for (var i = 0; i < 3 && p && !t; i++, p = p.parentElement) { var c = p.querySelector("label, legend"); if (c && !c.contains(el)) t = c.textContent; } }
    return clean(t || el.getAttribute("placeholder") || "");
  }
  /** The question for a radio / checkbox group (not the option's own text). */
  function groupLabel(el) {
    var fs = el.closest("fieldset, [role=radiogroup], [role=group], .application-question, .custom-question, .field, .form-group");
    if (fs) {
      var lg = fs.querySelector("legend, .application-label, [class*='label']:not(label)");
      if (lg && !lg.contains(el)) return clean(lg.textContent);
      var by = fs.getAttribute("aria-labelledby"); if (by) { var n = byId(el, by.split(/\s+/)[0]); if (n) return clean(n.textContent); }
      if (fs.getAttribute("aria-label")) return clean(fs.getAttribute("aria-label"));
    }
    return "";
  }
  function hintOf(el) {
    var h = host(el);
    return [el.getAttribute("name"), el.id, el.getAttribute("data-automation-id"), el.getAttribute("data-qa"), h && h.id].filter(Boolean).join(" ");
  }
  function keyFor(el, lab) {
    if (SENSITIVE.test(lab)) return "sensitive";
    var names = [el.getAttribute("name"), el.id, el.getAttribute("data-automation-id"), host(el) && host(el).id].filter(Boolean);
    // Labels with "confirm" win over a generic autocomplete="email".
    if (/(confirm|re-?enter|repeat|verify|retype|again)/i.test(lab) && /e-?mail/i.test(lab)) return "emailConfirm";
    for (var i = 0; i < NAMES.length; i++) for (var j = 0; j < names.length; j++) if (NAMES[i][0].test(names[j])) return NAMES[i][1];
    var ac = (el.getAttribute("autocomplete") || (host(el) && host(el).getAttribute("autocomplete")) || "").toLowerCase().split(/\s+/).pop();
    if (AUTOCOMPLETE[ac]) return AUTOCOMPLETE[ac];
    for (var k = 0; k < RULES.length; k++) if (RULES[k][0].test(lab)) return RULES[k][1];
    if (/salary|compensation|\bctc\b|remuneration|pay expectation/i.test(lab)) return "expectedPay";
    return "";
  }

  // ---------- turning the person's details into what a field wants ----------
  function num(s) { var m = String(s || "").replace(/,/g, "").match(/\d+(\.\d+)?/); return m ? Number(m[0]) : null; }
  function payValue(v, lab) {
    var n = num(v); if (n === null) return v;
    var s = String(v).toLowerCase(), mult = 1;
    if (/lpa|lakh|lac|\bl\b/.test(s)) mult = 100000; else if (/\bcr|crore/.test(s)) mult = 10000000; else if (/\d\s*k\b/.test(s)) mult = 1000; else if (/\d\s*m\b|mn|million/.test(s)) mult = 1000000;
    if (/lakh|lpa|\blac/i.test(lab)) return String(+(n * mult / 100000).toFixed(2));
    if (/thousand|\(k\)|in k\b/i.test(lab)) return String(Math.round(n * mult / 1000));
    return String(Math.round(n * mult));
  }
  function wantsNumber(el, lab) {
    return el.type === "number" || el.getAttribute("inputmode") === "numeric" || el.getAttribute("inputmode") === "decimal" ||
      /\(?in (days|weeks|months|years|lakhs?|lpa|numbers?|digits?)\)?|\(years\)|\(days\)|\(numeric|numbers only|\(yearly\)|yearly|per annum|annual|\(lpa\)|\(inr\)|\(usd\)|\(gbp\)|\(eur\)/i.test(lab);
  }
  function shape(key, v, el, lab) {
    if (v === undefined || v === null || v === "") return "";
    v = String(v);
    var number = wantsNumber(el, lab);
    if (key === "noticePeriod" && number) {
      if (/immediate|right away|^\s*now\s*$|^\s*0\s*days?\b/i.test(v)) return "0";
      var n = num(v); if (n === null) return "";
      if (/week/i.test(v) && /day/i.test(lab)) return String(n * 7);
      if (/month/i.test(v) && /day/i.test(lab)) return String(n * 30);
      if (/day/i.test(v) && /week/i.test(lab)) return String(Math.ceil(n / 7));
      if (/day/i.test(v) && /month/i.test(lab)) return String(Math.max(0, Math.round(n / 30)));
      return String(n);
    }
    if (key === "experience" && (number || /^(total )?years|years of|\(years\)|in years/i.test(lab))) { var e = num(v); return e === null ? "" : String(e); }
    if ((key === "currentPay" || key === "expectedPay") && number) return payValue(v, lab);
    return v;
  }
  /** Long text: no characters forms commonly reject, cut to the field's limit at a sentence end. */
  function fit(el, v) {
    v = String(v).replace(/\s*;\s*/g, ", ").replace(/[\u2028\u2029]/g, " ");
    var max = el.maxLength > 0 ? el.maxLength : 0;
    if (max && v.length > max) {
      var cut = v.slice(0, max), end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"));
      v = end > max * 0.5 ? cut.slice(0, end + 1) : cut.slice(0, max - 1).replace(/\s+\S*$/, "") + "…";
      if (v.length > max) v = v.slice(0, max);
    }
    return v;
  }
  /** Yes / No questions, answered only when the person's own details say so plainly. */
  function yesNo(key, f) {
    var w = String(f.workAuthorization || "").toLowerCase();
    if (key === "relocate") { if (/no relocation|not (willing|open) to relocate|remote only|won'?t relocate|cannot relocate/.test(w)) return "No"; if (/(willing|open|happy) to relocate/.test(w)) return "Yes"; }
    if (key === "sponsorship") { if (/(need|require)s? (a |visa )?sponsor/.test(w)) return "Yes"; if (/no sponsorship|(don'?t|do not|doesn'?t) (need|require)/.test(w)) return "No"; }
    if (key === "workAuthorization") { if (/(need|require)s? (a |visa )?sponsor|not (authori[sz]ed|eligible)/.test(w)) return "No"; if (/authori[sz]ed|eligible|citizen|permanent resident|work permit|right to work/.test(w)) return "Yes"; }
    return "";
  }
  /** A phone field next to its own country-code picker takes the national number only. */
  function phoneFor(el, v) {
    v = String(v || ""); if (!el) return v;
    var up = function (n) { return n.parentElement || (n.getRootNode && n.getRootNode().host) || null; };
    var box = up(el), i = 0;
    while (box && i++ < 4 && !/(^|\s)\+\d{1,3}\b/.test(box.textContent || "") && !box.querySelector("select, [role=combobox], [aria-haspopup]")) box = up(box);
    var hasCode = box && box !== el && (/(^|\s)\+\d{1,3}\b/.test(box.textContent || "") || (box.querySelector("select, [role=combobox], [aria-haspopup]") && /country|code|flag/i.test(box.innerHTML.slice(0, 4000))));
    return hasCode ? v.replace(/^\s*(\+|00)\d{1,3}[\s-]?/, "").trim() : v;
  }
  function valueFor(key, f, data, el, lab) {
    if (key === "phone") return phoneFor(el, f.phone);
    if (key === "emailConfirm") return f.email;
    if (key === "coverNote") return data.coverNote;
    if (key === "country") { if (f.country) return f.country; var ph = String(f.phone || "").replace(/\s/g, ""); for (var i = 0; i < DIAL.length; i++) if (ph.indexOf(DIAL[i][0]) === 0) return DIAL[i][1]; return ""; }
    if (key === "relocate" || key === "sponsorship") return yesNo(key, f);
    if (key === "workAuthorization") return el && /^(select|radio|combo)/.test(el.__hlKind || "") ? yesNo(key, f) : f.workAuthorization;
    if (key === "howHeard") return "Hirelens AI";
    return shape(key, f[key], el, lab);
  }
  function words(s) { return String(s).toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(function (w) { return w.length > 3; }); }
  function answerFor(lab, data) {
    var lw = lab.toLowerCase(), best = null, bestScore = 0;
    (data.answers || []).forEach(function (q) {
      var w = words(q.question); if (!w.length || /\(add yours/i.test(q.answer)) return;
      var s = w.filter(function (x) { return lw.indexOf(x) >= 0; }).length / w.length;
      if (s > bestScore) { bestScore = s; best = q; }
    });
    return bestScore >= 0.5 ? best.answer : "";
  }

  // ---------- writing to the page ----------
  var mine = new WeakMap(); // element → value Hirelens AI put there (to re-apply once if a framework wipes it)
  function setValue(el, v) {
    var proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    var d = Object.getOwnPropertyDescriptor(proto, "value");
    try { el.focus({ preventScroll: true }); } catch (e) {}
    if (d && d.set) d.set.call(el, v); else el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  }
  function done(el) { try { el.dispatchEvent(new Event("blur", { bubbles: true, composed: true })); el.blur(); } catch (e) {} }
  function mark(el, ok) {
    var t = el.type === "radio" || el.type === "checkbox" ? el.closest("label") || el : el;
    if (ok) { var o = t.style.outline; t.style.outline = "2px solid rgba(34,197,94,.85)"; setTimeout(function () { t.style.outline = o; }, 3500); }
    else if (!t.__hlFlag) {
      t.__hlFlag = true; var prev = t.style.outline; t.style.outline = "2px solid rgba(245,158,11,.9)";
      var off = function () { t.style.outline = prev; t.__hlFlag = false; t.removeEventListener("input", off); t.removeEventListener("change", off); };
      t.addEventListener("input", off); t.addEventListener("change", off);
    }
  }
  function norm(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9+ ]/g, " ").replace(/\s+/g, " ").trim(); }
  /** The option that best matches a wanted value (exact, then starts-with, then contains; Yes/No by meaning). */
  function bestOption(texts, want, key) {
    var w = norm(want); if (!w && key !== "howHeard") return -1;
    var score = function (t) {
      t = norm(t); if (!t || /^(select|choose|please select|--)/.test(t)) return 0;
      // Hirelens AI is a job board: pick that, else a general online option, else "Other". Never "referral" or the company's own site.
      if (key === "howHeard") return /company|career|referr|employee|friend|recruiter/.test(t) ? 0 : /job ?boards?|job portal|job search|aggregator|hirelens/.test(t) ? 4 : /online|internet|website|web search/.test(t) ? 3 : /^other\b/.test(t) ? 2 : 0;
      if (t === w) return 10;
      if (w === "yes" || w === "no") return new RegExp("^" + w + "\\b").test(t) ? 8 : 0;
      if (t.indexOf(w) === 0) return 7;
      if (t.indexOf(w) >= 0) return 5;
      if (w.indexOf(t) >= 0 && t.length > 3) return 4;
      return 0;
    };
    var bi = -1, bs = 0;
    texts.forEach(function (t, i) { var s = score(t); if (s > bs) { bs = s; bi = i; } });
    return bi;
  }
  function choose(sel, want, key) {
    var opts = Array.prototype.slice.call(sel.options);
    var i = bestOption(opts.map(function (o) { return o.text; }), want, key);
    if (i < 0) return false;
    setValue(sel, opts[i].value); done(sel); return true;
  }
  function radioGroup(el) {
    var root = el.getRootNode();
    return el.name ? Array.prototype.slice.call(root.querySelectorAll('input[type="radio"][name="' + CSS.escape(el.name) + '"]')) : [el];
  }
  function optionText(r) { var l = r.id && r.getRootNode().querySelector('label[for="' + CSS.escape(r.id) + '"]'); return clean((l && l.textContent) || (r.closest("label") && textOf(r.closest("label"))) || r.value); }
  function click(el) {
    ["pointerdown", "mousedown", "pointerup", "mouseup"].forEach(function (t) { try { el.dispatchEvent(new MouseEvent(t, { bubbles: true, composed: true, cancelable: true })); } catch (e) {} });
    el.click();
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  /** Search-as-you-type pick lists (react-select, ARIA comboboxes, web-component autocompletes). */
  async function pick(el, want, key) {
    var w = String(want || ""); if (!w) return false;
    var typed = key === "city" ? w.split(",")[0].trim() : w;
    setValue(el, typed);
    try { el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, composed: true })); } catch (e) {}
    for (var t = 0; t < 14; t++) {
      await sleep(200);
      var opts = deep(el.ownerDocument, "[role=option], .select__option, [class*='option'][id*='option'], li[id*='-option-']").filter(visible);
      if (!opts.length) continue;
      var i = bestOption(opts.map(function (o) { return o.textContent; }), typed, key);
      if (i < 0 && opts.length === 1 && key === "city") i = 0;
      if (i < 0) break;
      click(opts[i]); await sleep(150); done(el); return true;
    }
    try { el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true })); } catch (e) {}
    return false;
  }
  function isPickList(el) {
    var h = host(el);
    return el.getAttribute("role") === "combobox" || el.getAttribute("aria-autocomplete") === "list" || el.getAttribute("aria-haspopup") === "listbox" ||
      !!el.closest(".select__control, [class*='select__value-container']") || !!(h && /autocomplete/i.test(h.getAttribute("data-sr-id") || ""));
  }

  function attach(doc, resume) {
    if (!resume || !resume.base64) return false;
    var inputs = deep(doc, 'input[type="file"]').filter(function (el) { return !el.disabled && (!el.files || !el.files.length); });
    var lab = function (el) { return (labelOf(el) + " " + hintOf(el) + " " + (el.getAttribute("accept") || "")).toLowerCase(); };
    var pickIn = inputs.filter(function (el) { return /resume|\bcv\b|curriculum/.test(lab(el)) && !/cover/.test(lab(el)); })[0] ||
      inputs.filter(function (el) { return !/cover|photo|picture|avatar|image|transcript|profile image|portfolio/.test(lab(el)) && !/^image\//.test(el.getAttribute("accept") || ""); })[0];
    if (!pickIn) return false;
    try {
      var bin = atob(resume.base64), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var dt = new DataTransfer();
      dt.items.add(new File([bytes], resume.name, { type: resume.mimeType }));
      pickIn.files = dt.files;
      pickIn.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      pickIn.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
      return true;
    } catch (e) { return false; }
  }

  // ---------- one pass over the page ----------
  function docsOf(data) {
    var docs = [document];
    if (!data.allFrames) Array.prototype.forEach.call(document.querySelectorAll("iframe"), function (fr) { try { if (fr.contentDocument) docs.push(fr.contentDocument); } catch (e) {} });
    return docs;
  }
  function controls(doc) {
    return deep(doc, "input, textarea, select").filter(function (el) {
      var type = (el.getAttribute("type") || "text").toLowerCase();
      return !/^(hidden|submit|button|image|reset|file|password|search)$/.test(type) && !el.disabled && !el.readOnly && visible(el);
    });
  }
  function pass(data, report, later) {
    var f = data.fields || {}, seenRadio = {};
    docsOf(data).forEach(function (doc) {
      controls(doc).forEach(function (el) {
        var type = (el.getAttribute("type") || "text").toLowerCase();
        var radio = type === "radio", box = type === "checkbox";
        var lab = radio || box ? groupLabel(el) || labelOf(el) : labelOf(el);
        if (radio && el.name) { if (seenRadio[el.name]) return; seenRadio[el.name] = 1; }
        if (box) { if (CONSENT.test(labelOf(el) + " " + lab)) report.consent++; return; } // never tick boxes for the person
        if (SKIP.test(lab)) return;
        var key = keyFor(el, lab + " " + (lab ? "" : hintOf(el)));
        if (key === "sensitive") { report.sensitive++; return; }
        el.__hlKind = el.tagName === "SELECT" ? "select" : radio ? "radio" : isPickList(el) ? "combo" : "text";
        if (radio) {
          var group = radioGroup(el);
          if (group.some(function (r) { return r.checked; })) return;
          var want = key ? valueFor(key, f, data, el, lab) : "";
          var i = want || key === "howHeard" ? bestOption(group.map(optionText), want, key) : -1;
          if (i >= 0) { click(group[i]); mark(group[i], true); report.filled++; return; }
          return report.left(el, lab);
        }
        if (el.tagName === "SELECT") {
          if (el.selectedIndex > 0 && el.value) return;
          var sv = key ? valueFor(key, f, data, el, lab) : "";
          if ((sv || key === "howHeard") && choose(el, sv, key)) { mark(el, true); report.filled++; return; }
          return report.left(el, lab);
        }
        if (el.value) {
          // A value Hirelens AI set that the page wiped (Angular, React re-render) is set again, once.
          return;
        }
        if (mine.has(el)) { if (!el.__hlRetried) { el.__hlRetried = true; setValue(el, mine.get(el)); done(el); } return; }
        var v = key ? valueFor(key, f, data, el, lab) : "";
        if (!v && (el.tagName === "TEXTAREA" || lab.length > 25)) v = answerFor(lab, data);
        if (!v && el.tagName === "TEXTAREA" && key === "" && data.coverNote && /cover|letter|message|note/i.test(lab + hintOf(el))) v = data.coverNote;
        if (!v) return report.left(el, lab);
        if (el.__hlKind === "combo") { later.push({ el: el, v: v, key: key, lab: lab }); return; }
        if (el.tagName === "TEXTAREA" || lab.length > 25 || key === "coverNote") v = fit(el, v); else if (el.maxLength > 0) v = String(v).slice(0, el.maxLength);
        setValue(el, v); done(el); mine.set(el, v); mark(el, true); report.filled++;
      });
      if (!report.resume) report.resume = attach(doc, data.resume);
    });
  }
  function newReport() {
    var r = { filled: 0, resume: false, sensitive: 0, consent: 0, leftLabels: [], leftCount: 0 };
    r.left = function (el, lab) {
      var req = el.required || el.getAttribute("aria-required") === "true" || /\*\s*$/.test(lab) || (host(el) && host(el).hasAttribute("required"));
      if (!req) return;
      r.leftCount++; mark(el, false);
      var l = lab.replace(/\*+$/, "").trim().slice(0, 60); if (l && r.leftLabels.indexOf(l) < 0) r.leftLabels.push(l);
    };
    return r;
  }
  function summary(r) {
    return JSON.stringify({ ats: ats(), filled: r.filled, resume: r.resume, left: r.leftCount, leftLabels: r.leftLabels.slice(0, 8), sensitive: r.sensitive, consent: r.consent });
  }
  async function runLater(later, r) {
    for (var i = 0; i < later.length; i++) {
      var x = later[i];
      if (x.el.value && !mine.has(x.el)) continue;
      var ok = await pick(x.el, x.v, x.key);
      if (ok) { mine.set(x.el, x.el.value); mark(x.el, true); r.filled++; } else { setValue(x.el, ""); r.left(x.el, x.lab); }
    }
  }
  async function full(data) {
    var r = newReport(), later = [];
    pass(data, r, later);
    await runLater(later, r);
    await sleep(700);
    var r2 = newReport(), later2 = [];
    pass(data, r2, later2); // second pass: fields shown after the first answers, and values a framework wiped
    await runLater(later2, r2);
    r.filled += r2.filled; r.resume = r.resume || r2.resume; r.leftCount = r2.leftCount; r.leftLabels = r2.leftLabels; r.sensitive = r2.sensitive; r.consent = r2.consent;
    return r;
  }

  // Multi-page forms (Workday, SmartRecruiters "Next", Greenhouse sections): fill each new step as it appears.
  var watching = null;
  function watch(data) {
    if (watching) { watching.data = data; return; }
    watching = { data: data, until: Date.now() + 15 * 60000, busy: false, t: 0 };
    var obs = new MutationObserver(function () {
      if (Date.now() > watching.until) { obs.disconnect(); watching = null; return; }
      clearTimeout(watching.t);
      watching.t = setTimeout(async function () {
        if (watching.busy) return; watching.busy = true;
        try { var r = newReport(), later = []; pass(watching.data, r, later); await runLater(later, r); } catch (e) {}
        watching.busy = false;
      }, 900);
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  window.__hirelensFill = function (data) {
    var r = newReport(), later = [];
    pass(data, r, later);
    runLater(later, newReport()); // pick-lists finish in the background
    if (data.watch) watch(data);
    return summary(r);
  };
  window.__hirelensFillAsync = async function (data) {
    var r = await full(data);
    if (data.watch) watch(data);
    return summary(r);
  };
  window.__hirelensDetect = function () {
    var n = 0; docsOf({}).forEach(function (d) { n += controls(d).length + deep(d, 'input[type="file"]').length; });
    // Frames from other sites that look like a form (big enough to hold one): the extension asks for access to them.
    var frames = [];
    Array.prototype.forEach.call(document.querySelectorAll("iframe"), function (f) {
      try {
        var u = new URL(f.src, location.href), r = f.getBoundingClientRect();
        if (/^https?:$/.test(u.protocol) && u.origin !== location.origin && r.width > 250 && r.height > 200 && !/recaptcha|hcaptcha|google|youtube|vimeo|doubleclick|facebook|twitter|linkedin\.com\/embed/.test(u.hostname)) frames.push({ origin: u.origin, url: u.href.split("#")[0] });
      } catch (e) {}
    });
    return JSON.stringify({ ats: ats() || (frames[0] ? atsOfHost(new URL(frames[0].origin).hostname) : ""), fields: n, frames: frames });
  };
})();
