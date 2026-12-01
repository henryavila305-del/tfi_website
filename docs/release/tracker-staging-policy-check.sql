begin;
insert into public.tfi_tracker_entitlements(owner_id,verified_until)
select id,now()+interval '5 minutes' from auth.users where email='tfi-stage-1@example.test';
select set_config('request.jwt.claims',(select jsonb_build_object('sub',id,'role','authenticated','is_anonymous',false)::text from auth.users where email='tfi-stage-1@example.test'),true);
set local role authenticated;
do $$ begin
  begin
    insert into public.tfi_personal_bets(request_id,game_id,game_date,market,selection,odds,units)
    values ('11111111-1111-1111-1111-111111111111','1','2026-11-30','Total','Fixture',-110,1);
    raise exception 'Disabled gate allowed write';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.tfi_tracker_release set enabled=true where singleton;
set local role authenticated;
insert into public.tfi_personal_bets(request_id,game_id,game_date,market,selection,odds,units)
values ('11111111-1111-1111-1111-111111111111','1','2026-11-30','Total','Fixture',-110,1);
do $$ begin
  update public.tfi_personal_bets set status='win' where request_id='11111111-1111-1111-1111-111111111111';
  if not found then raise exception 'Owner grade blocked'; end if;
end $$;
reset role;
insert into public.tfi_tracker_entitlements(owner_id,verified_until)
select id,now()+interval '5 minutes' from auth.users where email='tfi-stage-2@example.test';
select set_config('request.jwt.claims',(select jsonb_build_object('sub',id,'role','authenticated','is_anonymous',false)::text from auth.users where email='tfi-stage-2@example.test'),true);
set local role authenticated;
do $$ begin
  if exists(select 1 from public.tfi_personal_bets) then raise exception 'Cross-account read'; end if;
  update public.tfi_personal_bets set status='loss';
  if found then raise exception 'Cross-account grade'; end if;
end $$;
reset role;
update public.tfi_tracker_entitlements set verified_until=now()-interval '1 second' where owner_id=(select id from auth.users where email='tfi-stage-1@example.test');
select set_config('request.jwt.claims',(select jsonb_build_object('sub',id,'role','authenticated','is_anonymous',false)::text from auth.users where email='tfi-stage-1@example.test'),true);
set local role authenticated;
do $$ begin
  if exists(select 1 from public.tfi_personal_bets) then raise exception 'Expired entitlement allowed read'; end if;
end $$;
reset role;
rollback;
select enabled as switch_after_test from public.tfi_tracker_release;
