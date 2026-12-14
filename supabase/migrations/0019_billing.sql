-- Payments (Razorpay, one-time passes), the pass each payment buys, and referral earnings (10% of a referred
-- person's first payment). Written only by the API; each person can read their own rows.
create table if not exists public.payments (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  plan        text not null check (plan in ('month', 'year')),
  region      text not null check (region in ('india', 'intl')),
  amount      int  not null check (amount > 0),          -- paise
  currency    text not null default 'INR',
  order_id    text not null unique,
  payment_id  text unique,
  status      text not null default 'created' check (status in ('created', 'paid', 'failed')),
  created_at  timestamptz not null default now(),
  paid_at     timestamptz
);
create index if not exists payments_user_idx on public.payments (user_id, created_at desc);

create table if not exists public.passes (
  user_id     uuid primary key,
  plan        text not null check (plan in ('month', 'year')),
  valid_until timestamptz not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.referral_earnings (
  id               uuid primary key default gen_random_uuid(),
  referrer_user_id uuid not null,
  referred_user_id uuid not null unique,                  -- first payment only
  payment_id       uuid not null references public.payments (id),
  amount           int  not null check (amount >= 0),     -- paise
  currency         text not null default 'INR',
  status           text not null default 'pending' check (status in ('pending', 'paid', 'void')),
  created_at       timestamptz not null default now()
);
create index if not exists referral_earnings_referrer_idx on public.referral_earnings (referrer_user_id, created_at desc);

alter table public.payments enable row level security;
alter table public.passes enable row level security;
alter table public.referral_earnings enable row level security;
drop policy if exists payments_owner_select on public.payments;
create policy payments_owner_select on public.payments for select to authenticated using (user_id = auth.uid());
drop policy if exists passes_owner_select on public.passes;
create policy passes_owner_select on public.passes for select to authenticated using (user_id = auth.uid());
drop policy if exists referral_earnings_party_select on public.referral_earnings;
create policy referral_earnings_party_select on public.referral_earnings for select to authenticated
  using (referrer_user_id = auth.uid() or referred_user_id = auth.uid());
grant select on public.payments, public.passes, public.referral_earnings to authenticated;
