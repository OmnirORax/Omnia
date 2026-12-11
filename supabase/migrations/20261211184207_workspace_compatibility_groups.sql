-- NULL group_id is the unclassified slot. Existing bytes, revisions,
-- recovery snapshots and timestamps retain their original values.
alter table public.omnium_account_workspaces
  add column group_id uuid,
  add column producing_commit text,
  add column previous_producing_commit text,
  add column creation_request_id uuid,
  drop constraint workspace_snapshot_identity,
  drop constraint workspace_snapshot_scope,
  add constraint workspace_snapshot_identity unique nulls not distinct (workspace_id, group_id),
  add constraint workspace_snapshot_scope check (
    (workspace_id is null and updated_by is null and revision >= 0)
    or (workspace_id is not null and updated_by is not null and revision > 0)
  ),
  add constraint workspace_snapshot_provenance check (
    (group_id is null and producing_commit is null and previous_producing_commit is null
      and creation_request_id is null and (workspace_id is null or previous_snapshot is null))
    or (group_id is not null and producing_commit is not null and producing_commit ~ '^[0-9a-f]{40}$'
      and creation_request_id is not null and revision > 0
      and ((previous_snapshot is null and previous_producing_commit is null)
        or (previous_snapshot is not null and previous_producing_commit is not null
          and previous_producing_commit ~ '^[0-9a-f]{40}$')))
  );
create unique index workspace_group_creation on public.omnium_account_workspaces(workspace_id, creation_request_id)
  nulls not distinct where group_id is not null;

alter policy account_workspace_read on public.omnium_account_workspaces using (
  group_id is null and workspace_id is not null and (select private.workspace_role(workspace_id)) is not null
);
create or replace view public.omnium_site_draft with (security_invoker = true) as
select 1 as id, revision, snapshot->'world' as world,
  previous_snapshot->'world' as previous_world, updated_at
from public.omnium_account_workspaces where workspace_id is null and group_id is null;

-- Shared assets, including staging and deletion, use a scope lock even when
-- there is no unclassified row. Account scopes retain the workspace row lock.
create function private.lock_shared_workspace() returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('omnium-shared-workspace-assets', 0));
$$;

create function private.snapshot_image_refs(p_workspace uuid, current_snapshot jsonb, recovery_snapshot jsonb)
returns text[] language sql immutable set search_path = '' as $$
  select array(select image from (
    select image from public.omnium_draft_image_refs(current_snapshot->'world') where p_workspace is null
    union
    select image from public.omnium_draft_image_refs(recovery_snapshot->'world') where p_workspace is null
    union
    select image->>'assetId' from jsonb_array_elements(coalesce(current_snapshot->'images', '[]')) image
      where p_workspace is not null
    union
    select image->>'assetId' from jsonb_array_elements(coalesce(recovery_snapshot->'images', '[]')) image
      where p_workspace is not null
  ) refs where image is not null);
$$;
alter table public.omnium_account_workspaces add column image_refs text[] generated always as (
  private.snapshot_image_refs(workspace_id, snapshot, previous_snapshot)
) stored;
create index workspace_snapshot_image_refs on public.omnium_account_workspaces using gin(image_refs);

create or replace function private.shared_workspace_image_refs() returns table(image text)
language sql stable set search_path = '' as $$
  select distinct image from public.omnium_account_workspaces saved
  cross join lateral unnest(saved.image_refs) refs(image)
  where saved.workspace_id is null;
$$;

create or replace function private.protect_account_workspace_image() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'DELETE' or new.state = 'deleting') and exists (
    select from public.omnium_account_workspaces saved
    where saved.workspace_id = old.workspace_id and saved.image_refs @> array[old.id::text]
  ) then raise sqlstate '23503' using message = 'private_workspace_image_in_use'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function private.lock_shared_workspace(), private.snapshot_image_refs(uuid,jsonb,jsonb)
  from public, anon, authenticated;
grant execute on function private.lock_shared_workspace(), private.snapshot_image_refs(uuid,jsonb,jsonb) to service_role;


create or replace function public.omnium_prune_draft_assets() returns bigint
language plpgsql set search_path = '' as $$
declare removed bigint;
begin
  perform private.lock_shared_workspace();
  with refs as materialized (select image from private.shared_workspace_image_refs())
  delete from public.omnium_draft_assets a
  where (a.delete_requested or a.uploaded_at < now() - interval '30 minutes')
    and not exists(select 1 from refs r where r.image = a.id);
  get diagnostics removed = row_count;
  return removed;
end;
$$;

create or replace function public.omnium_put_draft_asset(
  asset_id text, asset_name text, asset_type text, asset_data text, asset_size integer
) returns void language plpgsql set search_path = '' as $$
begin
  perform private.lock_shared_workspace();
  perform public.omnium_prune_draft_assets();
  insert into public.omnium_draft_assets(id, name, type, data, size)
  values(asset_id, asset_name, asset_type, asset_data, asset_size)
  on conflict(id) do update set uploaded_at = now(), delete_requested = false;
  if (
    with refs as materialized (select image from private.shared_workspace_image_refs())
    select count(*) > 100 or coalesce(sum(a.size), 0) > 104857600
    from public.omnium_draft_assets a
    where not exists(select 1 from refs r where r.image = a.id)
  ) then raise exception 'Draft image library is full'; end if;
end;
$$;

create or replace function private.complete_workspace_asset(
  p_id uuid, p_actor uuid, p_byte_size bigint, p_media_type text, p_content_id text
) returns public.assets language plpgsql set search_path = '' as $$
declare asset public.assets;
begin
  if p_actor is null then
    perform private.lock_shared_workspace();
  end if;
  select * into asset from public.assets where id = p_id for update;
  if not found then raise sqlstate 'P0002' using message = 'not_found'; end if;
  if (asset.workspace_id is null) <> (p_actor is null)
    or (p_actor is not null and (asset.created_by is distinct from p_actor or not exists (
      select 1 from public.workspace_members where workspace_id = asset.workspace_id
        and user_id = p_actor and role in ('owner','editor')
    )))
  then raise sqlstate '42501' using message = 'forbidden'; end if;
  if asset.state = 'deleting' or asset.byte_size is distinct from p_byte_size
    or asset.media_type is distinct from p_media_type or asset.content_id is distinct from p_content_id
    or not exists (select 1 from storage.objects where bucket_id = 'workspace-assets' and name = asset.object_key)
  then raise sqlstate '23505' using message = 'conflict'; end if;
  update public.assets set state = 'ready' where id = p_id returning * into asset;
  return asset;
end;
$$;

create or replace function public.shared_asset_cleanup() returns jsonb
language plpgsql set search_path = '' as $$
begin
  perform private.lock_shared_workspace();
  if not private.shared_storage_active() then return '[]'::jsonb; end if;
  perform private.queue_shared_asset_cleanup();
  return coalesce((select jsonb_agg(jsonb_build_object('id',id,'object_key',object_key))
    from public.assets where workspace_id is null and state = 'deleting'), '[]'::jsonb);
end;
$$;

create or replace function public.complete_shared_asset_cleanup(p_ids uuid[]) returns void
language plpgsql set search_path = '' as $$
begin
  perform private.lock_shared_workspace();
  with refs as materialized (select image from private.shared_workspace_image_refs())
  delete from public.assets a
  where not exists (select from refs where image = a.content_id) and a.workspace_id is null and a.state = 'deleting' and a.id = any(p_ids)
    and not exists (select from storage.objects o where o.bucket_id = 'workspace-assets' and o.name = a.object_key);
end;
$$;

create or replace function public.shared_asset_catalog(p_ids text[], p_renew boolean default false) returns jsonb
language plpgsql set search_path = '' as $$
begin
  if p_renew then
    perform private.lock_shared_workspace();
  end if;
  if not private.shared_storage_active() then return null; end if;
  if p_renew then
    update public.assets set staged_at = now(), delete_requested = false
      where workspace_id is null and state = 'ready' and content_id = any(p_ids);
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',content_id,'name',name,'type',media_type,'object_key',object_key))
    from public.assets where workspace_id is null and state = 'ready' and content_id = any(p_ids)), '[]'::jsonb);
end;
$$;

create or replace function public.reserve_shared_asset(
  p_content_id text, p_name text, p_media_type text, p_byte_size bigint, p_copy boolean default false
) returns public.assets language plpgsql set search_path = '' as $$
declare asset public.assets;
begin
  perform private.lock_shared_workspace();
  if p_copy is distinct from (not private.shared_storage_active())
  then raise exception 'Shared image storage mode changed'; end if;
  if p_content_id is null or p_content_id !~ '^sha256:[a-f0-9]{64}$'
  then raise sqlstate '22023' using message = 'invalid_input'; end if;
  if p_copy then
    if not exists (
      select from public.omnium_draft_assets where id = p_content_id
        and name = p_name and type = p_media_type and size = p_byte_size
    ) then raise exception 'Legacy image changed'; end if;
  end if;

  select * into asset from public.assets where workspace_id is null and content_id = p_content_id for update;
  if found then
    if asset.state = 'deleting' or asset.media_type is distinct from p_media_type
      or asset.byte_size is distinct from p_byte_size then raise exception 'Shared image storage mode changed'; end if;
    update public.assets set staged_at = now(), delete_requested = false where id = asset.id returning * into asset;
    return asset;
  end if;

  if not p_copy and (
    with refs as materialized (select image from private.shared_workspace_image_refs())
    select count(*) >= 100 or coalesce(sum(a.byte_size), 0) + p_byte_size > 104857600
    from public.assets a where a.workspace_id is null
      and not exists (select from refs where image = a.content_id)
  ) then raise exception 'Draft image library is full'; end if;

  insert into public.assets(id, name, media_type, byte_size, content_id)
    values(gen_random_uuid(), p_name, p_media_type, p_byte_size, p_content_id) returning * into asset;
  return asset;
end;
$$;

create or replace function public.activate_shared_asset_storage() returns boolean
language plpgsql set search_path = '' as $$
begin
  perform private.lock_shared_workspace();
  if private.shared_storage_active() then return false; end if;
  if exists (
    select from public.omnium_draft_assets old
    left join public.assets a on a.workspace_id is null and a.content_id = old.id
      and a.name = old.name and a.media_type = old.type and a.byte_size = old.size and a.state = 'ready'
    left join storage.objects o on o.bucket_id = 'workspace-assets' and o.name = a.object_key
    where o.id is null
  ) or exists (
    select from private.shared_workspace_image_refs() r
    where not exists (select from public.omnium_draft_assets old where old.id = r.image)
  ) then raise exception 'Legacy images are not fully verified'; end if;

  update public.assets a set staged_at = old.uploaded_at, delete_requested = old.delete_requested
    from public.omnium_draft_assets old where a.workspace_id is null and a.content_id = old.id;
  -- Copies from earlier batches that the legacy lifecycle has since pruned.
  update public.assets a set delete_requested = true where a.workspace_id is null
    and not exists (select from public.omnium_draft_assets old where old.id = a.content_id);
  perform private.queue_shared_asset_cleanup();
  drop table public.omnium_draft_assets;
  return true;
end;
$$;

create function private.save_workspace_snapshot(
  p_workspace uuid, p_actor uuid, p_expected bigint, p_request uuid,
  p_snapshot jsonb, p_deleted_images text[], p_group uuid, p_commit text, p_observed_commit text, p_seed jsonb
) returns public.omnium_account_workspaces
language plpgsql set search_path = '' as $$
declare
  shared boolean := p_workspace is null;
  saved public.omnium_account_workspaces;
  world jsonb;
  group_identity uuid := p_group;
  creation_request uuid;
  classified boolean := p_commit is not null;
  writer_commit text := p_commit;
  image jsonb;
begin
  if shared then
    if p_actor is not null then raise sqlstate '42501' using message = 'forbidden'; end if;
    perform private.lock_shared_workspace();
  else
    perform 1 from public.workspaces where id = p_workspace for update;
    if not exists(
      select from public.workspace_members
      where workspace_id = p_workspace and user_id = p_actor and role in ('owner', 'editor')
    ) then raise sqlstate '42501' using message = 'forbidden'; end if;
  end if;

  if p_expected is null or p_expected < 0 or p_request is null
    or (classified and p_commit !~ '^[0-9a-f]{40}$')
    or (not classified and (p_group is not null or p_observed_commit is not null or p_seed is not null))
    or (p_seed is not null and (p_group is not null or p_snapshot is not null))
  then raise sqlstate '22023' using message = 'invalid_input'; end if;

  if classified and p_group is null then
    if p_expected <> 0 or p_observed_commit is not null
    then raise sqlstate '22023' using message = 'invalid_input'; end if;
    if p_seed is not null then
      select snapshot into p_snapshot from public.omnium_account_workspaces
        where workspace_id is not distinct from p_workspace and group_id = (p_seed->>'groupId')::uuid
          and revision = (p_seed->>'revision')::bigint and producing_commit = p_seed->>'producingCommit';
      if not found then raise sqlstate '23505' using message = 'source_changed'; end if;
      -- A byte-for-byte seed retains the source writer. The destination
      -- writer takes over provenance on its first successful save.
      writer_commit := p_seed->>'producingCommit';
    end if;
    select * into saved from public.omnium_account_workspaces
      where workspace_id is not distinct from p_workspace and creation_request_id = p_request;
    if found then
      if saved.request_id <> p_request or saved.updated_by is distinct from p_actor
        or saved.producing_commit is distinct from writer_commit
        or saved.snapshot is distinct from p_snapshot
      then raise sqlstate '23505' using message = 'conflict'; end if;
      return saved;
    end if;
    group_identity := gen_random_uuid();
    creation_request := p_request;
  else
    select * into saved from public.omnium_account_workspaces
      where workspace_id is not distinct from p_workspace and group_id is not distinct from p_group;
    if classified and not found then raise sqlstate 'P0002' using message = 'group_not_found'; end if;
    if shared and not classified and not found then raise exception 'Draft not initialized'; end if;
    if found and (classified or not shared) and saved.request_id = p_request then
      if saved.updated_by is distinct from p_actor or saved.snapshot is distinct from p_snapshot
        or saved.producing_commit is distinct from p_commit
      then raise sqlstate '23505' using message = 'conflict'; end if;
      return saved;
    end if;
    creation_request := saved.creation_request_id;
  end if;
  world := p_snapshot->'world';

  if classified and saved.producing_commit is distinct from p_observed_commit
  then raise sqlstate '23505' using message = 'conflict'; end if;

  if not shared and (
    p_snapshot->>'format' is distinct from 'omnium-v2-private-workspace'
    or p_snapshot->>'version' is distinct from '1'
    or jsonb_typeof(world) is distinct from 'object'
    or jsonb_typeof(p_snapshot->'images') is distinct from 'array'
    or octet_length(p_snapshot::text) > 10400000
  ) then raise sqlstate '22023' using message = 'invalid_input'; end if;

  if coalesce(saved.revision, 0) is distinct from p_expected then
    if shared then return null; end if;
    raise sqlstate '23505' using message = 'conflict';
  end if;

  if shared then
    if jsonb_typeof(world) is distinct from 'object' or octet_length(world::text) > 4000000
      or coalesce(world->>'format', '') <> 'omnium-world'
      or coalesce(world->>'version', '') not in ('2', '3')
    then raise exception 'Invalid draft'; end if;
    if not classified and world->>'version' = '2' and saved.snapshot#>>'{world,version}' = '3'
    then raise exception 'Open the latest Omnium build before pushing this draft'; end if;
    if cardinality(p_deleted_images) > 1000 or exists(
      select 1 from unnest(p_deleted_images) id where id is null or id !~ '^sha256:[a-f0-9]{64}$'
    ) then raise exception 'Invalid image deletions'; end if;
    if exists(
      select 1 from public.omnium_draft_image_refs(world) r where r.image = any(p_deleted_images)
    ) then raise exception 'Deleted image still used by draft'; end if;
    if private.shared_storage_active() then
      if exists(
        select from public.omnium_draft_image_refs(world) r where not exists(
          select from public.assets a where a.workspace_id is null and a.content_id = r.image and a.state = 'ready'
        )
      ) then raise exception 'Draft image missing'; end if;
      if (
        select count(*) > 100 or coalesce(sum(a.byte_size), 0) > 104857600
        from public.assets a join public.omnium_draft_image_refs(world) r on r.image = a.content_id
        where a.workspace_id is null
      ) then raise exception 'Draft images exceed workspace limit'; end if;
    else
      if exists(
        select 1 from public.omnium_draft_image_refs(world) r
        where not exists(select 1 from public.omnium_draft_assets a where a.id = r.image)
      ) then raise exception 'Draft image missing'; end if;
      if (
        select count(*) > 100 or coalesce(sum(a.size), 0) > 104857600
        from public.omnium_draft_assets a join public.omnium_draft_image_refs(world) r on r.image = a.id
      ) then raise exception 'Draft images exceed workspace limit'; end if;
    end if;
  else
    for image in select value from jsonb_array_elements(p_snapshot->'images') loop
      perform 1 from public.assets
      where id = (image->>'assetId')::uuid and workspace_id = p_workspace and state = 'ready'
        and (content_id is null or image->>'sceneId' !~ '^sha256:[a-f0-9]{64}$' or content_id = image->>'sceneId')
      for update;
      if not found then raise sqlstate '22023' using message = 'missing_private_image'; end if;
    end loop;
  end if;

  insert into public.omnium_account_workspaces
    (workspace_id, group_id, revision, snapshot, previous_snapshot, request_id, updated_by,
      producing_commit, previous_producing_commit, creation_request_id)
  values (p_workspace, group_identity, p_expected + 1, p_snapshot,
    case when shared or classified then saved.snapshot end, p_request, p_actor,
    writer_commit, saved.producing_commit, creation_request)
  on conflict (workspace_id, group_id) do update
    set revision = excluded.revision, snapshot = excluded.snapshot,
        previous_snapshot = excluded.previous_snapshot, request_id = excluded.request_id,
        updated_by = excluded.updated_by, updated_at = now(),
        producing_commit = excluded.producing_commit,
        previous_producing_commit = excluded.previous_producing_commit
  returning * into saved;

  if shared then
    if private.shared_storage_active() then
      update public.assets set delete_requested = true
        where workspace_id is null and content_id = any(p_deleted_images);
      perform private.queue_shared_asset_cleanup();
    else
      update public.omnium_draft_assets set delete_requested = true where id = any(p_deleted_images);
      perform public.omnium_prune_draft_assets();
    end if;
  end if;
  return saved;
end;
$$;

-- The deployed save RPCs keep their signatures and can only reach the
-- unclassified slot. Classified snapshots have a separate, service-only path.
create or replace function private.save_workspace_snapshot(
  p_workspace uuid, p_actor uuid, p_expected bigint, p_request uuid,
  p_snapshot jsonb, p_deleted_images text[]
) returns public.omnium_account_workspaces
language sql set search_path = '' as $$
  select private.save_workspace_snapshot(p_workspace, p_actor, p_expected, p_request,
    p_snapshot, p_deleted_images, null, null, null, null);
$$;

create function private.workspace_group_metadata(saved public.omnium_account_workspaces)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'groupId', saved.group_id, 'revision', saved.revision, 'producingCommit', saved.producing_commit,
    'previousRevision', case when saved.previous_snapshot is not null then saved.revision - 1 end,
    'previousProducingCommit', saved.previous_producing_commit, 'updatedAt', saved.updated_at
  );
$$;

create function public.read_workspace_groups(
  p_workspace uuid, p_actor uuid, p_group uuid default null,
  p_revision bigint default null, p_commit text default null, p_recovery boolean default false
) returns jsonb language plpgsql stable set search_path = '' as $$
declare saved public.omnium_account_workspaces;
begin
  if (p_workspace is null) <> (p_actor is null)
    or (p_workspace is not null and not exists (
      select from public.workspace_members where workspace_id = p_workspace and user_id = p_actor
    ))
  then raise sqlstate '42501' using message = 'forbidden'; end if;

  if p_group is null then
    if p_revision is not null or p_commit is not null or p_recovery
    then raise sqlstate '22023' using message = 'invalid_input'; end if;
    return coalesce((select jsonb_agg(private.workspace_group_metadata(s) order by s.group_id nulls first)
      from public.omnium_account_workspaces s where s.workspace_id is not distinct from p_workspace), '[]'::jsonb);
  end if;

  select * into saved from public.omnium_account_workspaces
    where workspace_id is not distinct from p_workspace and group_id = p_group;
  if not found then raise sqlstate 'P0002' using message = 'group_not_found'; end if;
  if p_revision is null then return private.workspace_group_metadata(saved); end if;

  if p_commit is null or saved.revision is distinct from p_revision
    or p_commit is distinct from (case when p_recovery then saved.previous_producing_commit else saved.producing_commit end)
  then raise sqlstate '23505' using message = 'conflict'; end if;
  return private.workspace_group_metadata(saved) || jsonb_build_object('snapshot',
    case when p_recovery then saved.previous_snapshot else saved.snapshot end);
end;
$$;

create function public.save_workspace_group(
  p_workspace uuid, p_actor uuid, p_group uuid, p_expected bigint, p_request uuid,
  p_snapshot jsonb, p_commit text, p_observed_commit text,
  p_deleted_images text[] default '{}', p_seed jsonb default null
) returns jsonb language plpgsql set search_path = '' as $$
declare saved public.omnium_account_workspaces;
begin
  if p_commit is null then raise sqlstate '22023' using message = 'invalid_input'; end if;
  saved := private.save_workspace_snapshot(p_workspace, p_actor, p_expected, p_request,
    p_snapshot, p_deleted_images, p_group, p_commit, p_observed_commit, p_seed);
  if saved.group_id is null then raise sqlstate '23505' using message = 'conflict'; end if;
  return jsonb_build_object('metadata', private.workspace_group_metadata(saved), 'cleanup', coalesce((
    select jsonb_agg(jsonb_build_object('id',id,'object_key',object_key))
    from public.assets where p_workspace is null and workspace_id is null and state = 'deleting'
  ), '[]'::jsonb));
end;
$$;

revoke all on function private.save_workspace_snapshot(uuid,uuid,bigint,uuid,jsonb,text[],uuid,text,text,jsonb),
  private.workspace_group_metadata(public.omnium_account_workspaces),
  public.read_workspace_groups(uuid,uuid,uuid,bigint,text,boolean),
  public.save_workspace_group(uuid,uuid,uuid,bigint,uuid,jsonb,text,text,text[],jsonb)
  from public, anon, authenticated;
grant execute on function private.save_workspace_snapshot(uuid,uuid,bigint,uuid,jsonb,text[],uuid,text,text,jsonb),
  private.workspace_group_metadata(public.omnium_account_workspaces),
  public.read_workspace_groups(uuid,uuid,uuid,bigint,text,boolean),
  public.save_workspace_group(uuid,uuid,uuid,bigint,uuid,jsonb,text,text,text[],jsonb)
  to service_role;
