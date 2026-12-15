# Applicant systems behind Hirelens AI listings (survey, Dec 2026)

Source: the Hirelens AI job pool (16,312 postings). Links and mentions by system:
Himalayas 5,098 · Arbeitnow 4,644 · Ashby 1,177 (+1,126 mentions) · Greenhouse 741 direct + embedded on
stripe.com, mongodb.com, databricks.com, elastic.co, okta.com… (804 mentions) · Jobicy 543 · Adzuna ~2,000 ·
Jooble 245 · Remote OK 106 · mentions of Workday 98, Lever 95, Dover 45, Pinpoint 28, SuccessFactors 24,
Workable 11, Personio 9, Rippling 5. Himalayas and Arbeitnow lead on to employer systems (e.g. SmartRecruiters).

Forms studied live (read only, nothing typed): SmartRecruiters, Ashby, Greenhouse, Lever.

| System | What the filler handles |
|---|---|
| SmartRecruiters | `spl-*` web components (shadow DOM); confirm-email and LinkedIn wiped by the framework once → set again; city search list → pick; phone beside a +code picker → national number; message rejects `;` |
| Ashby | `_systemfield_*` names; Location combobox → pick; salary / notice text; radio groups |
| Greenhouse | `first_name`… with autocomplete; Country / Location react-select → pick; free-text questions capped at 255 chars → cut at a sentence; Yes/No as pick lists; EEO pick lists never answered |
| Lever | `name`, `org` (current company), `urls[LinkedIn]`…; `cards[…]` questions; "(In days)", "(Yearly)", "Years of experience" → numbers only; gender radios never answered |
| Comeet | form inside a comeet.co frame on comeet.com pages → popup asks access for the frame too (or opens the form on its own); "Personal note" takes the cover note |
| Workday, Workable, Personio, Recruitee, Teamtailor, BambooHR, Breezy, JazzHR, iCIMS, SuccessFactors, Taleo, JOIN, Rippling, Dover, Pinpoint | detected by host; generic label / autocomplete / name rules; multi-step pages fill as they appear (watch mode) |

Never done for the person: equal-opportunity / demographic answers, consent and declaration boxes, sign-ins, human checks, submitting.
Tests: `apps/web/e2e/form-filler.spec.ts` with stand-in forms `e2e/test-{greenhouse,lever,smartrecruiters}-form.html`.
