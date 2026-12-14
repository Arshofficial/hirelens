// HireLens apply browser: fills empty fields on the employer's form and attaches the resume. Never submits.
// Called by the app as window.__hirelensFill(data) after each page load (data comes from the user's HireLens kit).
(function () {
  if (window.__hirelensFill) return;
  var rules = [
    [/e-?mail/, "email"],
    [/phone|mobile|\btel\b|contact number/, "phone"],
    [/linkedin/, "linkedin"],
    [/github/, "github"],
    [/website|portfolio|personal site/, "website"],
    [/first.?name|given.?name|forename/, "firstName"],
    [/last.?name|family.?name|surname/, "lastName"],
    [/full.?name|^name$|your name|candidate name/, "fullName"],
  ];
  function words(s) { return s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(function (w) { return w.length > 3; }); }
  // The field's own visible label (e.g. "Name", "LinkedIn:"), without placeholder or attribute noise.
  function ownLabel(el) {
    var byFor = el.id ? el.ownerDocument.querySelector('label[for="' + CSS.escape(el.id) + '"]') : null;
    var wrap = el.closest("label");
    var by = el.getAttribute("aria-labelledby");
    var labelled = by ? by.split(/\s+/).map(function (i) { var n = el.ownerDocument.getElementById(i); return n ? n.textContent : ""; }).join(" ") : "";
    return ((byFor && byFor.textContent) || (wrap && wrap.textContent) || labelled || el.getAttribute("aria-label") || "").replace(/[*:]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  }
  function label(el) {
    var byFor = el.id ? el.ownerDocument.querySelector('label[for="' + CSS.escape(el.id) + '"]') : null;
    var wrap = el.closest("label");
    return [byFor && byFor.textContent, wrap && wrap.textContent, el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.getAttribute("name"), el.id, el.getAttribute("autocomplete")]
      .filter(Boolean).join(" ").toLowerCase();
  }
  function set(el, v) {
    var proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var d = Object.getOwnPropertyDescriptor(proto, "value");
    if (d && d.set) d.set.call(el, v); else el.value = v;
    ["input", "change", "blur"].forEach(function (t) { el.dispatchEvent(new Event(t, { bubbles: true })); });
  }
  function fillDoc(doc, data, filled) {
    var f = data.fields || {};
    doc.querySelectorAll("input, textarea").forEach(function (el) {
      var type = (el.getAttribute("type") || "text").toLowerCase();
      if (el.value || el.disabled || el.readOnly || !el.offsetParent) return;
      if (el.tagName === "INPUT" && ["text", "email", "tel", "url", ""].indexOf(type) < 0) return;
      var l = label(el);
      if (/captcha|password|otp|one.?time|verification code/.test(l)) return;
      if (el.tagName === "TEXTAREA" || l.length > 40) {
        var a = (data.answers || []).filter(function (q) {
          var w = words(q.question);
          return w.length && w.filter(function (x) { return l.indexOf(x) >= 0; }).length / w.length >= 0.5;
        })[0];
        if (a && !/\(add yours\)/.test(a.answer)) { set(el, a.answer); filled.push("answer"); return; }
        if (el.tagName === "TEXTAREA" && /cover|motivation|why|about you|additional/.test(l) && data.coverNote) { set(el, data.coverNote); filled.push("cover"); return; }
      }
      for (var i = 0; i < rules.length; i++) if (rules[i][0].test(l) && f[rules[i][1]]) { set(el, f[rules[i][1]]); filled.push(rules[i][1]); return; }
      // A field labelled just "Name" (or named name / full_name / _systemfield_name) takes the full name.
      var own = ownLabel(el), nm = (el.getAttribute("name") || el.id || "").toLowerCase();
      if (f.fullName && (/^(full |your |candidate )?name$/.test(own) || /(^|[_-])(full_?)?name$/.test(nm))) { set(el, f.fullName); filled.push("fullName"); }
    });
  }
  function attach(doc, resume) {
    if (!resume || !resume.base64) return false;
    var inputs = Array.prototype.slice.call(doc.querySelectorAll('input[type="file"]')).filter(function (el) { return !el.files || !el.files.length; });
    var pick = inputs.filter(function (el) { return /resume|cv|curriculum/.test(label(el)); })[0] ||
      inputs.filter(function (el) { return !/cover|photo|picture|avatar|transcript/.test(label(el)); })[0];
    if (!pick) return false;
    try {
      var bin = atob(resume.base64), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var dt = new DataTransfer();
      dt.items.add(new File([bytes], resume.name, { type: resume.mimeType }));
      pick.files = dt.files;
      pick.dispatchEvent(new Event("input", { bubbles: true }));
      pick.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    } catch (e) { return false; }
  }
  // Visible empty fields (text, choices, files) the user still has to complete themselves.
  function leftFor(doc) {
    var n = 0;
    doc.querySelectorAll("input, textarea, select").forEach(function (el) {
      if (!el.offsetParent || el.disabled) return;
      var type = (el.getAttribute("type") || "text").toLowerCase();
      if (type === "hidden" || type === "submit" || type === "button") return;
      if (type === "file") { if (!el.files || !el.files.length) n++; return; }
      if (type === "checkbox" || type === "radio") return;
      if (!el.value) n++;
    });
    return n;
  }
  window.__hirelensFill = function (data) {
    var filled = [], attached = false;
    var docs = [document];
    Array.prototype.forEach.call(document.querySelectorAll("iframe"), function (fr) { try { if (fr.contentDocument) docs.push(fr.contentDocument); } catch (e) {} });
    docs.forEach(function (doc) { fillDoc(doc, data, filled); if (!attached) attached = attach(doc, data.resume); });
    var left = docs.reduce(function (n, d) { return n + leftFor(d); }, 0);
    return JSON.stringify({ filled: filled.length, resume: attached, left: left });
  };
})();
