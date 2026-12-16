-- Runs after the synthetic singleton upgrade with both authorization scopes populated.
select set_config('test.commit_a',repeat('a',40),false);
select set_config('test.commit_b',repeat('b',40),false);
select set_config('test.account_legacy',(select to_jsonb(s)::text from public.omnium_account_workspaces s
  where workspace_id=current_setting('test.workspace')::uuid and group_id is null),false);
select set_config('test.shared_legacy',(select to_jsonb(s)::text from public.omnium_account_workspaces s
  where workspace_id is null and group_id is null),false);

set role service_role;
select set_config('test.group_a',(public.save_workspace_group(null,null,null,0,
  '40000000-0000-0000-0000-000000000001',jsonb_build_object('world',current_setting('test.next_world')::jsonb),
  current_setting('test.commit_a'),null)#>>'{metadata,groupId}'),false);
select public.test_assert((public.save_workspace_group(null,null,null,0,
  '40000000-0000-0000-0000-000000000001',jsonb_build_object('world',current_setting('test.next_world')::jsonb),
  current_setting('test.commit_a'),null)#>>'{metadata,groupId}')=current_setting('test.group_a'));
select set_config('test.group_b',(public.save_workspace_group(null,null,null,0,gen_random_uuid(),null,
  current_setting('test.commit_b'),null,'{}',jsonb_build_object('groupId',current_setting('test.group_a'),
    'revision',1,'producingCommit',current_setting('test.commit_a')))#>>'{metadata,groupId}'),false);
select public.test_assert(current_setting('test.group_a')<>current_setting('test.group_b'));
select public.test_assert((select count(*)=3 and count(group_id)=2 from public.omnium_account_workspaces where workspace_id is null));
select public.test_assert(public.read_workspace_groups(null,null,current_setting('test.group_b')::uuid,1,current_setting('test.commit_a'))#>'{snapshot,world}'=current_setting('test.next_world')::jsonb);
select public.test_assert((select to_jsonb(s)=current_setting('test.shared_legacy')::jsonb from public.omnium_account_workspaces s
  where workspace_id is null and group_id is null));
select public.test_assert(jsonb_array_length(public.read_workspace_groups(null,null))=3);

select public.test_assert((public.save_workspace_group(null,null,current_setting('test.group_a')::uuid,1,
  '40000000-0000-0000-0000-000000000002',jsonb_build_object('world',current_setting('test.next_world')::jsonb-'scene'),
  current_setting('test.commit_b'),current_setting('test.commit_a'))#>>'{metadata,revision}')::int=2);
select public.test_assert(public.read_workspace_groups(null,null,current_setting('test.group_a')::uuid,2,current_setting('test.commit_a'),true)#>'{snapshot,world}'=current_setting('test.next_world')::jsonb);
select public.test_assert((public.read_workspace_groups(null,null,current_setting('test.group_a')::uuid)->>'producingCommit')=current_setting('test.commit_b'));
select public.test_assert((public.read_workspace_groups(null,null,current_setting('test.group_b')::uuid)->>'revision')::int=1);
do $$ begin
  perform public.save_workspace_group(null,null,current_setting('test.group_a')::uuid,2,gen_random_uuid(),
    jsonb_build_object('world',current_setting('test.next_world')::jsonb),current_setting('test.commit_b'),current_setting('test.commit_a'));
  raise exception 'Accepted stale writer provenance';
exception when unique_violation then null;
end $$;
do $$ begin
  perform public.save_workspace_group(null,null,null,0,gen_random_uuid(),null,current_setting('test.commit_b'),null,
    '{}',jsonb_build_object('groupId',current_setting('test.group_a'),'revision',1,'producingCommit',current_setting('test.commit_a')));
  raise exception 'Accepted a stale seed source';
exception when unique_violation then null;
end $$;
do $$ begin
  perform public.read_workspace_groups(null,null,current_setting('test.group_a')::uuid,1,current_setting('test.commit_a'));
  raise exception 'Returned changed data after a metadata read';
exception when unique_violation then null;
end $$;

-- Existing service endpoints can only write the unclassified slot.
select public.test_assert(public.omnium_save_draft(2,current_setting('test.next_world')::jsonb) is null);
select public.test_assert(public.omnium_save_draft(44,current_setting('test.next_world')::jsonb)=45);
select public.test_assert((select revision=45 from public.omnium_site_draft));
select public.test_assert((public.read_workspace_groups(null,null,current_setting('test.group_a')::uuid)->>'revision')::int=2);

select set_config('test.account_group',(public.save_workspace_group(current_setting('test.workspace')::uuid,
  '00000000-0000-0000-0000-000000000001',null,0,gen_random_uuid(),current_setting('test.snapshot')::jsonb,
  current_setting('test.commit_a'),null)#>>'{metadata,groupId}'),false);
select public.test_assert((select to_jsonb(s)=current_setting('test.account_legacy')::jsonb from public.omnium_account_workspaces s
  where workspace_id=current_setting('test.workspace')::uuid and group_id is null));
select public.test_assert((public.save_account_workspace(current_setting('test.workspace')::uuid,
  '00000000-0000-0000-0000-000000000001',2,gen_random_uuid(),current_setting('test.snapshot')::jsonb-'images'||'{"images":[]}'::jsonb)).revision=3);
select public.test_assert((public.save_workspace_group(current_setting('test.workspace')::uuid,
  '00000000-0000-0000-0000-000000000001',current_setting('test.account_group')::uuid,1,gen_random_uuid(),
  current_setting('test.snapshot')::jsonb-'images'||'{"images":[]}'::jsonb,current_setting('test.commit_a'),
  current_setting('test.commit_a'))#>>'{metadata,revision}')::int=2);
select public.test_assert((public.read_workspace_groups(current_setting('test.workspace')::uuid,
  '00000000-0000-0000-0000-000000000002',current_setting('test.account_group')::uuid,2,current_setting('test.commit_a'),true)->'snapshot')=current_setting('test.snapshot')::jsonb);
do $$ begin
  perform public.read_workspace_groups(current_setting('test.workspace')::uuid,'00000000-0000-0000-0000-000000000003');
  raise exception 'Unrelated account listed groups';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.save_workspace_group(current_setting('test.workspace')::uuid,'00000000-0000-0000-0000-000000000002',null,0,
    gen_random_uuid(),current_setting('test.snapshot')::jsonb,current_setting('test.commit_a'),null);
  raise exception 'Viewer saved a group';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.read_workspace_groups(null,null,current_setting('test.account_group')::uuid);
  raise exception 'Shared scope read an account group';
exception when no_data_found then null;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select public.test_assert((select count(*)=1 and count(group_id)=0 from public.omnium_account_workspaces));
select public.test_assert(not has_function_privilege('public.read_workspace_groups(uuid,uuid,uuid,bigint,text,boolean)','EXECUTE'));
do $$ begin
  perform public.begin_asset_delete('20000000-0000-0000-0000-000000000001');
  raise exception 'Deleted an image held only by group recovery';
exception when foreign_key_violation then null;
end $$;
reset role;

create function public.test_group_race(p_group uuid,p_world jsonb,p_commit text) returns bigint
language plpgsql as $$
begin
  return (public.save_workspace_group(null,null,p_group,2,gen_random_uuid(),
    jsonb_build_object('world',p_world),p_commit,p_commit)#>>'{metadata,revision}')::bigint;
exception when unique_violation then
  return null;
end;
$$;
select dblink_connect('group_writer_a','host=127.0.0.1 dbname=postgres user=postgres');
select dblink_connect('group_writer_b','host=127.0.0.1 dbname=postgres user=postgres');
select dblink_send_query('group_writer_a',format('select public.test_group_race(%L,%L,%L)',
  current_setting('test.group_a'),current_setting('test.next_world'),current_setting('test.commit_b')));
select dblink_send_query('group_writer_b',format('select public.test_group_race(%L,%L,%L)',
  current_setting('test.group_a'),current_setting('test.next_world'),current_setting('test.commit_b')));
select public.test_assert((select count(revision)=1 and max(revision)=3 from (
  select revision from dblink_get_result('group_writer_a') as result(revision bigint)
  union all
  select revision from dblink_get_result('group_writer_b') as result(revision bigint)
) outcomes));
select dblink_disconnect('group_writer_a');
select dblink_disconnect('group_writer_b');
select public.test_assert((select revision=1 from public.omnium_account_workspaces where group_id=current_setting('test.group_b')::uuid));
