-- Apply to the dedicated staging project only.
create table public.tracker_beta_bets (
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
alter table public.tracker_beta_bets enable row level security;
revoke all on public.tracker_beta_bets from public, anon, authenticated;
grant select, insert (request_id, game_id, game_date, market, selection, odds, units),
  update (status) on public.tracker_beta_bets to authenticated;
create policy staging_owner_select on public.tracker_beta_bets for select to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt()->'app_metadata'->'tfi_tracker_staging') = 'true'::jsonb);
create policy staging_owner_insert on public.tracker_beta_bets for insert to authenticated
  with check ((select auth.uid()) = owner_id and (select auth.jwt()->'app_metadata'->'tfi_tracker_staging') = 'true'::jsonb);
create policy staging_owner_grade on public.tracker_beta_bets for update to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt()->'app_metadata'->'tfi_tracker_staging') = 'true'::jsonb)
  with check ((select auth.uid()) = owner_id and (select auth.jwt()->'app_metadata'->'tfi_tracker_staging') = 'true'::jsonb);
