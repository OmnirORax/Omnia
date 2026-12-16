-- Disposable PostgreSQL only. The runner seeds both legacy storage paths.
-- SYNTHETIC WORLD
select set_config('test.recovery_world', jsonb_set(current_setting('test.shared_world')::jsonb,
  '{scene,image}', to_jsonb('sha256:'||repeat('b',64)))::text, false);
insert into public.omnium_site_draft(id,revision,world,previous_world,updated_at)
values(1,41,current_setting('test.shared_world')::jsonb,current_setting('test.recovery_world')::jsonb,'2026-11-20T15:00:00Z');

insert into public.omnium_draft_assets(id,name,type,data,size,uploaded_at)
select 'sha256:'||repeat(id,64),id,'image/png','data',1,'-infinity'
from unnest(array['a','b','f']) id;

-- Hosted default relation grants must not make the legacy view writable.
alter default privileges in schema public grant all on tables to service_role;
-- CUTOVER
select public.test_assert((select relkind='v' from pg_class where oid='public.omnium_site_draft'::regclass));
select public.test_assert((select revision=1 and snapshot=current_setting('test.snapshot')::jsonb
  and previous_snapshot is null from public.omnium_account_workspaces
  where workspace_id=current_setting('test.workspace')::uuid));

set role service_role;
select public.test_assert(not has_table_privilege('public.omnium_site_draft','UPDATE'));
select public.test_assert((select revision=41 and snapshot->'world'=current_setting('test.shared_world')::jsonb
  and previous_snapshot->'world'=current_setting('test.recovery_world')::jsonb
  and updated_at='2026-11-20T15:00:00Z' from public.omnium_account_workspaces where workspace_id is null));
select public.test_assert((select revision=41 and world=current_setting('test.shared_world')::jsonb
  and previous_world=current_setting('test.recovery_world')::jsonb from public.omnium_site_draft where id=1));
select public.test_assert(public.omnium_prune_draft_assets()=1);
select public.omnium_put_draft_asset('sha256:'||repeat('c',64),'new','image/png','new data',1);

select set_config('test.next_world', jsonb_set(current_setting('test.shared_world')::jsonb,
  '{scene,image}', to_jsonb('sha256:'||repeat('c',64)))::text, false);
select public.test_assert(public.omnium_save_draft(40,current_setting('test.next_world')::jsonb,
  array['sha256:'||repeat('a',64)]) is null);
select public.test_assert((select not delete_requested from public.omnium_draft_assets where id='sha256:'||repeat('a',64)));

do $$ begin
  perform public.omnium_save_draft(41,current_setting('test.next_world')::jsonb,array['sha256:'||repeat('c',64)]);
  raise exception 'Accepted deletion of a referenced image';
exception when raise_exception then
  if sqlerrm <> 'Deleted image still used by draft' then raise; end if;
end $$;
do $$ begin
  perform public.omnium_save_draft(41,jsonb_set(current_setting('test.next_world')::jsonb,'{version}','2'));
  raise exception 'Accepted a format downgrade';
exception when raise_exception then
  if sqlerrm <> 'Open the latest Omnium build before pushing this draft' then raise; end if;
end $$;
do $$ begin
  perform public.omnium_save_draft(41,jsonb_set(current_setting('test.next_world')::jsonb,
    '{scene,image}',to_jsonb('sha256:'||repeat('d',64))));
  raise exception 'Accepted a missing image';
exception when raise_exception then
  if sqlerrm <> 'Draft image missing' then raise; end if;
end $$;

select public.test_assert(public.omnium_save_draft(41,current_setting('test.next_world')::jsonb,
  array['sha256:'||repeat('a',64)])=42);
select public.test_assert((select snapshot->'world'=current_setting('test.next_world')::jsonb
  and previous_snapshot->'world'=current_setting('test.shared_world')::jsonb
  from public.omnium_account_workspaces where workspace_id is null));
select public.test_assert((select delete_requested from public.omnium_draft_assets where id='sha256:'||repeat('a',64)));
select public.test_assert(not exists(select 1 from public.omnium_draft_assets where id='sha256:'||repeat('b',64)));
select public.test_assert(public.omnium_save_draft(42,current_setting('test.next_world')::jsonb)=43);
select public.test_assert(not exists(select 1 from public.omnium_draft_assets where id='sha256:'||repeat('a',64)));

do $$ begin
  perform public.save_account_workspace(null,null,43,gen_random_uuid(),current_setting('test.snapshot')::jsonb);
  raise exception 'Account endpoint targeted the shared singleton';
exception when insufficient_privilege then null;
end $$;
select public.test_assert((public.save_account_workspace(current_setting('test.workspace')::uuid,
  '00000000-0000-0000-0000-000000000001',0,'30000000-0000-0000-0000-000000000001',
  current_setting('test.snapshot')::jsonb)).revision=1);
select public.test_assert((public.save_account_workspace(current_setting('test.workspace')::uuid,
  '00000000-0000-0000-0000-000000000001',1,gen_random_uuid(),current_setting('test.snapshot')::jsonb)).revision=2);
select public.test_assert((select revision=43 from public.omnium_site_draft));
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select public.test_assert((select count(*)=1 and count(workspace_id)=1 from public.omnium_account_workspaces));
select public.test_assert(not has_table_privilege('public.omnium_site_draft','SELECT'));
select public.test_assert(not has_function_privilege('public.omnium_save_draft(bigint,jsonb,text[])','EXECUTE'));
select public.test_assert(not has_function_privilege('private.save_workspace_snapshot(uuid,uuid,bigint,uuid,jsonb,text[])','EXECUTE'));
reset role;

select public.test_assert(not has_table_privilege('anon','public.omnium_account_workspaces','SELECT'));
select public.test_assert(not has_function_privilege('anon','public.omnium_save_draft(bigint,jsonb,text[])','EXECUTE'));

-- Send both same-revision writes before collecting either result.
create extension dblink;
select dblink_connect('writer_a','host=127.0.0.1 dbname=postgres user=postgres');
select dblink_connect('writer_b','host=127.0.0.1 dbname=postgres user=postgres');
select dblink_send_query('writer_a',format('select public.omnium_save_draft(43,%L)',current_setting('test.next_world')));
select dblink_send_query('writer_b',format('select public.omnium_save_draft(43,%L)',current_setting('test.next_world')));
select public.test_assert((select count(revision)=1 and max(revision)=44 from (
  select revision from dblink_get_result('writer_a') as result(revision bigint)
  union all
  select revision from dblink_get_result('writer_b') as result(revision bigint)
) outcomes));
select dblink_disconnect('writer_a');
select dblink_disconnect('writer_b');
select public.test_assert((select revision=44 from public.omnium_site_draft));

-- A full staging budget still leaves committed images alone. Failed uploads
-- roll back, and abandoned uploads expire before the next budget check.
insert into public.omnium_draft_assets(id,name,type,data,size)
select 'staging-'||id,'staging','image/png','data',10485760 from generate_series(1,10) id;
set role service_role;
do $$ begin
  perform public.omnium_put_draft_asset('overflow','staging','image/png','data',1);
  raise exception 'Accepted an over-budget upload';
exception when raise_exception then
  if sqlerrm <> 'Draft image library is full' then raise; end if;
end $$;
select public.test_assert(not exists(select 1 from public.omnium_draft_assets where id='overflow'));
update public.omnium_draft_assets set uploaded_at=now()-interval '31 minutes' where id like 'staging-%';
select public.omnium_put_draft_asset('fresh','staging','image/png','data',1);
select public.test_assert(not exists(select 1 from public.omnium_draft_assets where id like 'staging-%'));
select public.test_assert((select count(*)=2 from public.omnium_draft_assets where id in ('fresh','sha256:'||repeat('c',64))));
reset role;
