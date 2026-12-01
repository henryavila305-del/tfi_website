-- Release candidate. Apply to production only after explicit approval.
begin;

create table public.tfi_tracker_release (
  singleton boolean primary key check (singleton),
  enabled boolean not null default false
);
insert into public.tfi_tracker_release(singleton) values (true);

create table public.tfi_tracker_entitlements (
  owner_id uuid primary key references auth.users(id),
  verified_until timestamptz not null
);

create table public.tfi_personal_bets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  request_id uuid not null,
  game_id text not null check (game_id ~ '^[0-9]{1,12}$'),
  game_date date not null,
  market text not null check (market in ('Moneyline','Spread','Total','Player prop')),
  selection text not null check (length(btrim(selection)) between 1 and 120),
  odds integer not null check (abs(odds::bigint) between 100 and 100000),
  units numeric not null check (units > 0 and units <= 10000),
  status text not null default 'pending' check (status in ('pending','win','loss','push')),
  unique (owner_id, request_id)
);

alter table public.tfi_tracker_release enable row level security;
alter table public.tfi_tracker_entitlements enable row level security;
alter table public.tfi_personal_bets enable row level security;
revoke all on public.tfi_tracker_release, public.tfi_tracker_entitlements, public.tfi_personal_bets from public, anon, authenticated;
grant select on public.tfi_tracker_release, public.tfi_tracker_entitlements to authenticated;
grant select, insert (request_id, game_id, game_date, market, selection, odds, units),
  update (status) on public.tfi_personal_bets to authenticated;
grant select, insert, update, delete on public.tfi_tracker_entitlements to service_role;

create policy tracker_release_state on public.tfi_tracker_release for select to authenticated using (true);
create policy tracker_own_entitlement on public.tfi_tracker_entitlements for select to authenticated
  using ((select auth.uid()) = owner_id);

create policy tracker_access_gate on public.tfi_personal_bets as restrictive for all to authenticated
  using (
    exists (select 1 from public.tfi_tracker_release where singleton and enabled)
    and exists (select 1 from public.tfi_tracker_entitlements where owner_id = (select auth.uid()) and verified_until > now())
    and (select auth.jwt()->>'is_anonymous') is distinct from 'true'
  )
  with check (
    exists (select 1 from public.tfi_tracker_release where singleton and enabled)
    and exists (select 1 from public.tfi_tracker_entitlements where owner_id = (select auth.uid()) and verified_until > now())
    and (select auth.jwt()->>'is_anonymous') is distinct from 'true'
  );
create policy tracker_owner_read on public.tfi_personal_bets for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy tracker_owner_insert on public.tfi_personal_bets for insert to authenticated
  with check ((select auth.uid()) = owner_id);
create policy tracker_owner_grade on public.tfi_personal_bets for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

commit;
