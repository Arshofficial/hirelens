-- Referrals: every user gets a code to share; a new user can enter one code at sign-up.
-- Rewards (10% of each paid order, cash-out from $20) start once paid plans exist; see docs/GROWTH_PLAN.md.
create table if not exists public.referral_codes (
  user_id    uuid primary key,
  code       text not null unique check (code ~ '^HLR-[2-9A-HJKMNP-Z]{6}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.referrals (
  referred_user_id uuid primary key,             -- one referrer per user, fixed once set
  referrer_user_id uuid not null,
  code             text not null,
  created_at       timestamptz not null default now(),
  check (referred_user_id <> referrer_user_id)   -- no self-referral
);
create index if not exists referrals_referrer_idx on public.referrals (referrer_user_id, created_at desc);

alter table public.referral_codes enable row level security;
alter table public.referrals enable row level security;
drop policy if exists referral_codes_owner_select on public.referral_codes;
create policy referral_codes_owner_select on public.referral_codes for select to authenticated using (user_id = auth.uid());
drop policy if exists referrals_party_select on public.referrals;
create policy referrals_party_select on public.referrals for select to authenticated
  using (referred_user_id = auth.uid() or referrer_user_id = auth.uid());
