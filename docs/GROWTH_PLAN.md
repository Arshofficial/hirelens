# HireLens — growth plan (planning only, nothing built yet)

Logged 13 Dec 2026. Status: ideas to decide on; no code or spend yet.

## 1. Talent pool is the asset
- The goal is a large pool of signed-up candidates (the "talent pool").
- Phase 1: freshers, through universities and grad schools (placement cells, student clubs, campus ambassadors).
- Phase 2: experienced people, through professional forums and communities.

## 2. Referral rewards ("a cut" on sign-up)
- People who bring sign-ups earn a reward per qualified sign-up.
- Open questions:
  - Who gets the cut: the referrer, the new user, or both?
  - What counts as qualified (verified email, resume uploaded, first Apply with AI)?
  - Cash or free Apply-with-AI credits? Credits cost $0 to start; cash needs a payout provider and KYC.
- Guard against fake sign-ups: one reward per verified person, a hold period, a cap per referrer.

## 3. HireLens Business Development Partner roles (commission-based)
- List HireLens's own roles on the market, modelled on commission-only partner roles like this one seen in the pool:
  "Independent Business Development Partner", Sakinatou Agency, Zürich, remote, freelance, commission only (HL-TVK3EXV via Arbeitnow).
- Roles to consider:
  - Campus Ambassador (per university): runs sign-up drives, earns per qualified student sign-up.
  - Community Partner (forums, professional groups): earns per qualified experienced sign-up.
  - Business Development Partner: brings employers or placement cells, earns a share of revenue they bring.
- Needs before launch: a contractor agreement, a commission schedule, a tracking link per partner (referral codes), a payout method. State clearly that it is commission-only with no fixed pay.
- Post these roles as HireLens postings in the pool, labelled as HireLens's own.

## 4. Community outreach assistant (disclosed, human-approved)
- An agent that watches public groups and forums the team has joined, finds threads where someone asks for job-search help, and drafts a reply that mentions HireLens.
- A person reviews and posts each reply, from an account that says it is from or affiliated with HireLens, and only where the group's rules allow promotion.
- Not planned: bots that post on their own, or that drop the link while hiding the affiliation. That breaks most groups' rules, gets accounts banned, and would damage trust in HireLens.

## 5. Pricing (from the Apply with AI plan)
- First 3 Apply-with-AI jobs free, then $1/month (proposed).
- Payment fees take a large share of $1; consider a yearly price or a credits pack instead.

## 6. Product items
- Sign up with Google: shown as "Coming soon" on the sign-in page. To enable it: create a Google Cloud OAuth client and add it in Supabase Auth → Providers → Google (free).
