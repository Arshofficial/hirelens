# Hirelens AI — growth plan (planning only, nothing built yet)

Logged 13 Dec 2026. Status: planning; referral and pricing rules decided (sections 2 and 5); nothing built yet.

## 1. Talent pool is the asset
- The goal is a large pool of signed-up candidates (the "talent pool").
- Phase 1: freshers, through universities and grad schools (placement cells, student clubs, campus ambassadors).
- Phase 2: experienced people, through professional forums and communities.

## 2. Referral rewards — decided 13 Dec 2026
- Who earns: human promoters. College collaborators first; any student with strong potential can become one.
- What counts: a paid conversion. A sign-up alone earns nothing.
- How it's tracked: a "Referred by" box on the sign-up form captures each user's referrer. Rewards go to that referrer.
- Reward: 10% of every order the referred user pays, recurring.
- Paid in cash.
- Cash-out: once a referrer's balance reaches the minimum, $20 (was $100).
- Payout provider: choose one when the first referrer nears the minimum.
- Built (13 Dec 2026): referral codes (HLR-XXXXXX) for every user; "Referral code (optional)" box on sign-up, checked live; share links that pre-fill it (`/login/?mode=signup&ref=CODE`); "Invite & earn" page with the code, link and sign-up count. Enforced: no self-referral, one referrer per account, can't be added after the first week.
- Still to build with payments: rewards ledger (10% per paid order), hold until the refund window closes, cash-out at $20.

What 10% means in money (before payment-provider fees):
| Plan | Price | Referrer's 10% | Paid orders to reach $20 |
|---|---|---|---|
| Monthly | $1 / month | $0.10 per month | 200 paid months |
| Yearly | $12 / year | $1.20 per year | about 17 yearly orders |
| Yearly on offer | $6 / year | $0.60 per year | about 34 yearly orders |

## 3. Hirelens AI Business Development Partner roles (commission-based)
- List Hirelens AI's own roles on the market, modelled on commission-only partner roles like this one seen in the pool:
  "Independent Business Development Partner", Sakinatou Agency, Zürich, remote, freelance, commission only (HL-TVK3EXV via Arbeitnow).
- Roles to consider:
  - Campus Ambassador (per university): runs sign-up drives, earns per qualified student sign-up.
  - Community Partner (forums, professional groups): earns per qualified experienced sign-up.
  - Business Development Partner: brings employers or placement cells, earns a share of revenue they bring.
- Needs before launch: a contractor agreement, a commission schedule, a tracking link per partner (referral codes), a payout method. State clearly that it is commission-only with no fixed pay.
- Post these roles as Hirelens AI postings in the pool, labelled as Hirelens AI's own.

## 4. Community outreach assistant (disclosed, human-approved)
- An agent that watches public groups and forums the team has joined, finds threads where someone asks for job-search help, and drafts a reply that mentions Hirelens AI.
- A person reviews and posts each reply, from an account that says it is from or affiliated with Hirelens AI, and only where the group's rules allow promotion.
- Not planned: bots that post on their own, or that drop the link while hiding the affiliation. That breaks most groups' rules, gets accounts banned, and would damage trust in Hirelens AI.

## 5. Pricing — decided 13 Dec 2026
- First 3 Apply-with-AI jobs free.
- Then: $1 a month, or $12 a year.
- Launch offer: $6 a year.
- Note: card fees take a large share of a $1 charge, so the yearly plans keep more per user.

## 5b. Payment options (future, nothing built)
- Status: no payments exist yet. No checkout, no paywall; the "3 free jobs" limit isn't enforced (only a 20-per-day safety cap).
- Idea: accept USDT (TRC20). The user pastes their transaction ID; Hirelens AI checks it on the Tron blockchain (right address, USDT, amount, confirmed, used once).
- Use a unique amount per order (e.g. 12.000317) so nobody can claim someone else's payment.
- USDT only for the yearly plans: a TRC20 transfer costs the sender about $2–4.50, more than the $1 monthly plan.
- Receive into a self-custody wallet, not an exchange deposit address (exchanges can freeze many small deposits from strangers).
- India: UPI for local users. Check GST and crypto tax rules with a CA before launch.

## 6. Product items
- Sign up with Google: shown as "Coming soon" on the sign-in page. To enable it: create a Google Cloud OAuth client and add it in Supabase Auth → Providers → Google (free).
