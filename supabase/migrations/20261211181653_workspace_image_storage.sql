-- Account workspace membership and Cloudflare Access remain independent scopes.
-- A NULL workspace is the Access-gated shared image library. Object keys for
-- existing account assets are unchanged.
alter table public.assets
  alter column workspace_id drop not null,
  alter column created_by drop not null,
  alter column object_key set expression as (coalesce(workspace_id::text, 'shared') || '/' || id::text),
  drop constraint assets_name_check,
  add column content_id text,
  add column staged_at timestamptz not null default now(),
  add column delete_requested boolean not null default false,
  add constraint asset_scope check (
    (workspace_id is null and created_by is null and content_id is not null and length(name) <= 120)
    or (workspace_id is not null and created_by is not null and length(btrim(name)) between 1 and 200)
  ),
  add constraint asset_content_id check (content_id ~ '^sha256:[a-f0-9]{64}$');

create unique index asset_scope_content on public.assets(workspace_id, content_id)
  nulls not distinct where content_id is not null;

alter policy asset_read on public.assets using (
  workspace_id is not null and (select private.workspace_role(workspace_id)) is not null
  and (state = 'ready' or created_by = (select auth.uid()) or (select private.workspace_role(workspace_id)) in ('owner', 'editor'))
);

create function public.reserve_content_asset(
  p_id uuid, p_workspace_id uuid, p_name text, p_media_type text, p_byte_size bigint, p_content_id text
) returns public.assets language plpgsql security definer set search_path = '' as $$
declare asset public.assets;
begin
  perform 1 from public.workspaces where id = p_workspace_id for update;
  if coalesce(private.workspace_role(p_workspace_id), '') not in ('owner', 'editor')
  then raise sqlstate '42501' using message = 'forbidden'; end if;
  if p_content_id is null or p_content_id !~ '^sha256:[a-f0-9]{64}$'
  then raise sqlstate '22023' using message = 'invalid_input'; end if;

  select * into asset from public.assets
    where workspace_id = p_workspace_id and content_id = p_content_id for update;
  if found then
    if asset.byte_size is distinct from p_byte_size or asset.media_type is distinct from p_media_type
      or asset.state = 'deleting'
      or (asset.state = 'pending' and asset.created_by is distinct from auth.uid())
    then raise sqlstate '23505' using message = 'conflict'; end if;
    return asset;
  end if;
  asset := public.reserve_asset(p_id, p_workspace_id, p_name, p_media_type, p_byte_size);
  -- An old ready reservation identifier must never be relabeled as new bytes.
  if asset.state <> 'pending' or asset.content_id is not null
  then raise sqlstate '23505' using message = 'conflict'; end if;
  update public.assets set content_id = p_content_id where id = asset.id returning * into asset;
  return asset;
end;
$$;

create function private.complete_workspace_asset(
  p_id uuid, p_actor uuid, p_byte_size bigint, p_media_type text, p_content_id text
) returns public.assets language plpgsql set search_path = '' as $$
declare asset public.assets;
begin
  if p_actor is null then
    perform 1 from public.omnium_account_workspaces where workspace_id is null for update;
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

create or replace function public.complete_asset(p_id uuid, p_actor uuid, p_byte_size bigint, p_media_type text)
returns public.assets language sql security invoker set search_path = '' as $$
  select private.complete_workspace_asset(p_id, p_actor, p_byte_size, p_media_type, null);
$$;

create function public.complete_content_asset(
  p_id uuid, p_actor uuid, p_byte_size bigint, p_media_type text, p_content_id text
) returns public.assets language sql set search_path = '' as $$
  select private.complete_workspace_asset(p_id, p_actor, p_byte_size, p_media_type, p_content_id);
$$;

-- Older account object IDs and keys are retained when their verified hash is
-- indexed. Where historical duplicates exist, elect one reusable target.
create function public.index_account_asset_content(p_id uuid, p_content_id text)
returns boolean language plpgsql set search_path = '' as $$
declare scope uuid;
begin
  select workspace_id into scope from public.assets where id = p_id;
  if scope is null or p_content_id is null or p_content_id !~ '^sha256:[a-f0-9]{64}$'
  then raise sqlstate '22023' using message = 'invalid_input'; end if;
  perform 1 from public.workspaces where id = scope for update;
  if exists(select from public.assets where workspace_id = scope and content_id = p_content_id and id <> p_id)
  then return false; end if;
  update public.assets set content_id = p_content_id
    where id = p_id and state = 'ready' and (content_id is null or content_id = p_content_id);
  if not found then raise sqlstate '23505' using message = 'conflict'; end if;
  return true;
end;
$$;

create function private.shared_storage_active() returns boolean
language sql stable set search_path = '' as $$
  select to_regclass('public.omnium_draft_assets') is null;
$$;

-- Queue physical deletion before releasing the snapshot lock. Keep rows until
-- Storage acknowledges removal so retries cannot reserve a deleting digest.
create function private.queue_shared_asset_cleanup() returns void
language sql set search_path = '' as $$
  with refs as materialized (select image from private.shared_workspace_image_refs())
  update public.assets a set state = 'deleting'
  where a.workspace_id is null and a.state <> 'deleting'
    and (a.delete_requested or a.staged_at < now() - interval '30 minutes')
    and not exists(select from refs where image = a.content_id);
$$;

create function public.shared_asset_cleanup() returns jsonb
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.omnium_account_workspaces where workspace_id is null for update;
  if not found or not private.shared_storage_active() then return '[]'::jsonb; end if;
  perform private.queue_shared_asset_cleanup();
  return coalesce((select jsonb_agg(jsonb_build_object('id',id,'object_key',object_key))
    from public.assets where workspace_id is null and state = 'deleting'), '[]'::jsonb);
end;
$$;

create function public.complete_shared_asset_cleanup(p_ids uuid[]) returns void
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.omnium_account_workspaces where workspace_id is null for update;
  with refs as materialized (select image from private.shared_workspace_image_refs())
  delete from public.assets a
  where not exists (select from refs where image = a.content_id) and a.workspace_id is null and a.state = 'deleting' and a.id = any(p_ids)
    and not exists (select from storage.objects o where o.bucket_id = 'workspace-assets' and o.name = a.object_key);
end;
$$;

create function public.shared_asset_catalog(p_ids text[], p_renew boolean default false) returns jsonb
language plpgsql set search_path = '' as $$
begin
  if p_renew then
    perform 1 from public.omnium_account_workspaces where workspace_id is null for update;
    if not found then return '[]'::jsonb; end if;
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

create function public.reserve_shared_asset(
  p_content_id text, p_name text, p_media_type text, p_byte_size bigint, p_copy boolean default false
) returns public.assets language plpgsql set search_path = '' as $$
declare asset public.assets;
begin
  perform 1 from public.omnium_account_workspaces where workspace_id is null for update;
  if not found then raise exception 'Draft not initialized'; end if;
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

-- This is intentionally a separate, explicit operation after the binary-capable
-- site-draft bundle is serving traffic. Only the database owner can activate.
create function public.activate_shared_asset_storage() returns boolean
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.omnium_account_workspaces where workspace_id is null for update;
  if private.shared_storage_active() then return false; end if;
  if not found then raise exception 'Draft not initialized'; end if;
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

revoke all on function public.reserve_content_asset(uuid,uuid,text,text,bigint,text) from public, anon, authenticated;
grant execute on function public.reserve_content_asset(uuid,uuid,text,text,bigint,text) to authenticated;

revoke all on function private.complete_workspace_asset(uuid,uuid,bigint,text,text),
  private.shared_storage_active(), private.queue_shared_asset_cleanup(),
  public.complete_content_asset(uuid,uuid,bigint,text,text), public.index_account_asset_content(uuid,text),
  public.shared_asset_cleanup(), public.complete_shared_asset_cleanup(uuid[]),
  public.shared_asset_catalog(text[],boolean), public.reserve_shared_asset(text,text,text,bigint,boolean),
  public.activate_shared_asset_storage() from public, anon, authenticated;
grant execute on function private.complete_workspace_asset(uuid,uuid,bigint,text,text),
  private.shared_storage_active(), private.queue_shared_asset_cleanup(),
  public.complete_content_asset(uuid,uuid,bigint,text,text), public.index_account_asset_content(uuid,text),
  public.shared_asset_cleanup(), public.complete_shared_asset_cleanup(uuid[]),
  public.shared_asset_catalog(text[],boolean), public.reserve_shared_asset(text,text,text,bigint,boolean)
  to service_role;
revoke all on function public.activate_shared_asset_storage() from service_role;

create or replace function private.save_workspace_snapshot(
  p_workspace uuid, p_actor uuid, p_expected bigint, p_request uuid,
  p_snapshot jsonb, p_deleted_images text[]
) returns public.omnium_account_workspaces
language plpgsql set search_path = '' as $$
declare
  shared boolean := p_workspace is null;
  saved public.omnium_account_workspaces;
  world jsonb := p_snapshot->'world';
  image jsonb;
begin
  if shared then
    select * into saved from public.omnium_account_workspaces
      where workspace_id is null for update;
    if not found then raise exception 'Draft not initialized'; end if;
  else
    -- First writes have no snapshot row to lock. Use the same workspace lock
    -- as membership changes and recheck the authenticated actor in this transaction.
    perform 1 from public.workspaces where id = p_workspace for update;
    if not exists(
      select 1 from public.workspace_members
      where workspace_id = p_workspace and user_id = p_actor and role in ('owner', 'editor')
    ) then raise sqlstate '42501' using message = 'forbidden'; end if;

    if p_expected is null or p_expected < 0 or p_request is null
      or p_snapshot->>'format' is distinct from 'omnium-v2-private-workspace'
      or p_snapshot->>'version' is distinct from '1'
      or jsonb_typeof(world) is distinct from 'object'
      or jsonb_typeof(p_snapshot->'images') is distinct from 'array'
      or octet_length(p_snapshot::text) > 10400000
    then raise sqlstate '22023' using message = 'invalid_input'; end if;

    select * into saved from public.omnium_account_workspaces where workspace_id = p_workspace;
    if found and saved.request_id = p_request then
      if saved.updated_by <> p_actor or saved.snapshot <> p_snapshot
      then raise sqlstate '23505' using message = 'conflict'; end if;
      return saved;
    end if;
  end if;

  if coalesce(saved.revision, 0) is distinct from p_expected then
    if shared then return null; end if;
    raise sqlstate '23505' using message = 'conflict';
  end if;

  if shared then
    if jsonb_typeof(world) is distinct from 'object' or octet_length(world::text) > 4000000
      or coalesce(world->>'format', '') <> 'omnium-world'
      or coalesce(world->>'version', '') not in ('2', '3')
    then raise exception 'Invalid draft'; end if;
    if world->>'version' = '2' and saved.snapshot#>>'{world,version}' = '3'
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
    (workspace_id, revision, snapshot, previous_snapshot, request_id, updated_by)
  values (p_workspace, p_expected + 1, p_snapshot,
    case when shared then saved.snapshot end, p_request, p_actor)
  on conflict (workspace_id) do update
    set revision = excluded.revision, snapshot = excluded.snapshot,
        previous_snapshot = excluded.previous_snapshot, request_id = excluded.request_id,
        updated_by = excluded.updated_by, updated_at = now()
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


create function public.save_draft_with_asset_cleanup(expected bigint, snapshot jsonb, deleted_images text[])
returns jsonb language plpgsql set search_path = '' as $$
declare revision bigint;
begin
  revision := public.omnium_save_draft(expected, snapshot, deleted_images);
  return jsonb_build_object('revision', revision, 'cleanup', coalesce((
    select jsonb_agg(jsonb_build_object('id',id,'object_key',object_key))
    from public.assets where revision is not null and workspace_id is null and state = 'deleting'
  ), '[]'::jsonb));
end;
$$;
revoke all on function public.save_draft_with_asset_cleanup(bigint,jsonb,text[]) from public, anon, authenticated;
grant execute on function public.save_draft_with_asset_cleanup(bigint,jsonb,text[]) to service_role;
