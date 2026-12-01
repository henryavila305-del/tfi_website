-- Opt-in signup QA only. Requires email confirmation and email/password auth.
create policy signup_qa_owner_select on public.tracker_beta_bets for select to authenticated
  using ((select auth.uid()) = owner_id
    and (select auth.jwt()->'app_metadata'->>'provider') = 'email'
    and (select auth.jwt()->>'is_anonymous') = 'false');
create policy signup_qa_owner_insert on public.tracker_beta_bets for insert to authenticated
  with check ((select auth.uid()) = owner_id
    and (select auth.jwt()->'app_metadata'->>'provider') = 'email'
    and (select auth.jwt()->>'is_anonymous') = 'false');
create policy signup_qa_owner_update on public.tracker_beta_bets for update to authenticated
  using ((select auth.uid()) = owner_id
    and (select auth.jwt()->'app_metadata'->>'provider') = 'email'
    and (select auth.jwt()->>'is_anonymous') = 'false')
  with check ((select auth.uid()) = owner_id
    and (select auth.jwt()->'app_metadata'->>'provider') = 'email'
    and (select auth.jwt()->>'is_anonymous') = 'false');
