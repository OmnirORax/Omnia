-- Disposable database only. Never execute this fixture against a hosted project.
create role anon;create role authenticated;create role service_role bypassrls;
create schema auth;create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated,anon,service_role;grant execute on function auth.uid() to authenticated,anon,service_role;
create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated,anon,service_role;grant select,insert on storage.objects to authenticated;grant all on storage.objects,storage.buckets to service_role;
insert into auth.users values('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002'),('00000000-0000-0000-0000-000000000003');
-- MIGRATION
create function public.test_assert(ok boolean) returns void language plpgsql as $$begin if ok is not true then raise exception 'Assertion failed';end if;end$$;
set role authenticated;select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select set_config('test.workspace',(public.create_workspace('Private test','10000000-0000-0000-0000-000000000001')).id::text,false);
select public.set_workspace_member(current_setting('test.workspace')::uuid,'00000000-0000-0000-0000-000000000002','viewer');
reset role;
insert into public.assets(id,workspace_id,created_by,name,media_type,byte_size,state) values('20000000-0000-0000-0000-000000000001',current_setting('test.workspace')::uuid,'00000000-0000-0000-0000-000000000001','image','image/png',1,'ready');
select set_config('test.snapshot','{"format":"omnium-v2-private-workspace","version":1,"world":{"format":"omnium-world","version":2,"nodes":[]},"images":[{"sceneId":"scene","assetId":"20000000-0000-0000-0000-000000000001"}]}',false);
set role service_role;
select public.test_assert((public.save_account_workspace(current_setting('test.workspace')::uuid,'00000000-0000-0000-0000-000000000001',0,'30000000-0000-0000-0000-000000000001',current_setting('test.snapshot')::jsonb)).revision=1);
select public.test_assert((public.save_account_workspace(current_setting('test.workspace')::uuid,'00000000-0000-0000-0000-000000000001',0,'30000000-0000-0000-0000-000000000001',current_setting('test.snapshot')::jsonb)).revision=1);
do $$begin perform public.save_account_workspace(current_setting('test.workspace')::uuid,'00000000-0000-0000-0000-000000000001',0,gen_random_uuid(),current_setting('test.snapshot')::jsonb);raise exception 'Stale write accepted';exception when unique_violation then null;end$$;
do $$begin perform public.save_account_workspace(current_setting('test.workspace')::uuid,'00000000-0000-0000-0000-000000000002',1,gen_random_uuid(),current_setting('test.snapshot')::jsonb);raise exception 'Viewer write accepted';exception when insufficient_privilege then null;end$$;
reset role;set role authenticated;select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
select public.test_assert((select count(*)=1 from public.omnium_account_workspaces));
do $$begin perform public.save_account_workspace(current_setting('test.workspace')::uuid,'00000000-0000-0000-0000-000000000001',1,gen_random_uuid(),current_setting('test.snapshot')::jsonb);raise exception 'Forged actor accepted';exception when insufficient_privilege then null;end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);select public.test_assert((select count(*)=0 from public.omnium_account_workspaces));
reset role;
do $$begin update public.assets set state='deleting' where id='20000000-0000-0000-0000-000000000001';raise exception 'Referenced scene deletion allowed';exception when foreign_key_violation then null;end$$;
select public.test_assert((select state='ready' from public.assets where id='20000000-0000-0000-0000-000000000001'));

-- Pre-upgrade singleton, its predecessor, and an account row exist simultaneously.
select set_config('test.old_world','{"format":"omnium-world","version":3,"nodes":[],"selection":["current"],"session":{"mode":"editing"}}',false);
select set_config('test.recovery','{"format":"omnium-world","version":2,"nodes":[],"selection":["recovery"]}',false);
insert into public.omnium_site_draft values (1,0,current_setting('test.old_world')::jsonb,current_setting('test.recovery')::jsonb,'2026-01-01');
-- CONSOLIDATION
select public.test_assert((select snapshot=jsonb_build_object('world',current_setting('test.old_world')::jsonb)
 and previous_snapshot=jsonb_build_object('world',current_setting('test.recovery')::jsonb) and revision=0
 and updated_at='2026-01-01' and updated_by is null and request_id is null
 from public.omnium_account_workspaces where workspace_id is null));
select public.test_assert((select revision=1 and snapshot=current_setting('test.snapshot')::jsonb
 from public.omnium_account_workspaces where workspace_id=current_setting('test.workspace')::uuid));
select public.test_assert(not has_table_privilege('authenticated','public.omnium_site_draft','SELECT')
 and not has_table_privilege('anon','public.omnium_site_draft','SELECT')
 and not has_function_privilege('authenticated','public.omnium_save_draft(bigint,jsonb,text[])','EXECUTE')
 and not has_function_privilege('anon','private.save_workspace_snapshot(uuid,uuid,bigint,uuid,jsonb,text[])','EXECUTE'));

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select public.test_assert((select count(*)=1 and bool_and(workspace_id is not null) from public.omnium_account_workspaces));
reset role;
set role service_role;
do $$begin
 perform public.save_account_workspace(null,'00000000-0000-0000-0000-000000000001',0,gen_random_uuid(),current_setting('test.snapshot')::jsonb);
 raise exception 'An account used the shared scope';
exception when insufficient_privilege then null;
end$$;
do $$begin
 perform public.omnium_save_draft(0,current_setting('test.recovery')::jsonb);
 raise exception 'World format downgrade accepted';
exception when raise_exception then if sqlerrm<>'Open the latest Omnium build before pushing this draft' then raise;end if;
end$$;
select set_config('test.image','sha256:'||repeat('a',64),false);
select public.omnium_put_draft_asset(current_setting('test.image'),'new image','image/png','data',1);
select set_config('test.next_world',(current_setting('test.old_world')::jsonb ||
 jsonb_build_object('scene',jsonb_build_object('image',current_setting('test.image'))))::text,false);
select public.test_assert(public.omnium_save_draft(0,current_setting('test.next_world')::jsonb)=1);
select public.test_assert(public.omnium_save_draft(0,current_setting('test.old_world')::jsonb,array[current_setting('test.image')]) is null);
select public.test_assert((select not delete_requested from public.omnium_draft_assets where id=current_setting('test.image')));
select public.test_assert((select revision=1 and world=current_setting('test.next_world')::jsonb and previous_world=current_setting('test.old_world')::jsonb from public.omnium_site_draft));
select public.test_assert(public.omnium_save_draft(1,current_setting('test.old_world')::jsonb,array[current_setting('test.image')])=2);
select public.test_assert((select delete_requested from public.omnium_draft_assets where id=current_setting('test.image')));
select public.test_assert(public.omnium_save_draft(2,current_setting('test.old_world')::jsonb)=3);
select public.test_assert(not exists(select from public.omnium_draft_assets where id=current_setting('test.image')));

-- Upgrade preserves retries against already-committed data and account isolation.
select public.test_assert((public.save_account_workspace(current_setting('test.workspace')::uuid,'00000000-0000-0000-0000-000000000001',0,'30000000-0000-0000-0000-000000000001',current_setting('test.snapshot')::jsonb)).revision=1);
do $$begin
 perform public.save_account_workspace(current_setting('test.workspace')::uuid,'00000000-0000-0000-0000-000000000002',1,gen_random_uuid(),current_setting('test.snapshot')::jsonb);
 raise exception 'Viewer saved an account workspace after upgrade';
exception when insufficient_privilege then null;
end$$;
select public.test_assert((public.save_account_workspace(current_setting('test.workspace')::uuid,'00000000-0000-0000-0000-000000000001',1,gen_random_uuid(),current_setting('test.snapshot')::jsonb)).revision=2);
select public.test_assert((select revision=3 from public.omnium_account_workspaces where workspace_id is null));
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
select public.test_assert((select count(*)=0 from public.omnium_account_workspaces));
select set_config('test.new_workspace',(public.create_workspace('Fresh workspace','10000000-0000-0000-0000-000000000002')).id::text,false);
select public.set_workspace_member(current_setting('test.new_workspace')::uuid,'00000000-0000-0000-0000-000000000002','editor');
reset role;
set role service_role;
do $$begin
 perform public.save_account_workspace(current_setting('test.new_workspace')::uuid,'00000000-0000-0000-0000-000000000002',0,gen_random_uuid(),current_setting('test.snapshot')::jsonb);
 raise exception 'Another workspace asset was accepted';
exception when invalid_parameter_value then if sqlerrm<>'missing_private_image' then raise;end if;
end$$;
select public.test_assert((public.save_account_workspace(current_setting('test.new_workspace')::uuid,'00000000-0000-0000-0000-000000000002',0,gen_random_uuid(),jsonb_set(current_setting('test.snapshot')::jsonb,'{images}','[]'::jsonb))).revision=1);
do $$begin
 perform public.save_account_workspace(current_setting('test.new_workspace')::uuid,'00000000-0000-0000-0000-000000000002',0,gen_random_uuid(),jsonb_set(current_setting('test.snapshot')::jsonb,'{images}','[]'::jsonb));
 raise exception 'Stale account revision accepted';
exception when unique_violation then null;
end$$;
reset role;
