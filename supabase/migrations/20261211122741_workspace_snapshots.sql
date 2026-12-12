-- A NULL workspace_id is the Access-gated singleton. Account rows keep their
-- existing workspace foreign key, membership policy and snapshot envelope.
lock table public.omnium_site_draft in access exclusive mode;

alter table public.omnium_account_workspaces
  drop constraint omnium_account_workspaces_pkey,
  alter column workspace_id drop not null,
  alter column updated_by drop not null,
  drop constraint omnium_account_workspaces_revision_check,
  add constraint workspace_snapshot_identity unique nulls not distinct (workspace_id),
  add column previous_snapshot jsonb,
  add constraint workspace_snapshot_scope check (
    (workspace_id is null and updated_by is null and revision >= 0)
    or (workspace_id is not null and updated_by is not null and revision > 0 and previous_snapshot is null)
  );

alter policy account_workspace_read on public.omnium_account_workspaces
  using (workspace_id is not null and (select private.workspace_role(workspace_id)) is not null);

insert into public.omnium_account_workspaces
  (workspace_id, revision, snapshot, previous_snapshot, request_id, updated_by, updated_at)
select null, revision, jsonb_build_object('world', world),
  case when previous_world is not null then jsonb_build_object('world', previous_world) end,
  gen_random_uuid(), null, updated_at
from public.omnium_site_draft;

-- Both image operations lock the same row as snapshot writes. Current and
-- recovery references continue to protect the existing shared image library.
create function private.shared_workspace_image_refs() returns table(image text)
language sql stable set search_path = '' as $$
  select refs.image
  from public.omnium_account_workspaces saved
  cross join lateral (
    select image from public.omnium_draft_image_refs(saved.snapshot->'world')
    union
    select image from public.omnium_draft_image_refs(saved.previous_snapshot->'world')
  ) refs
  where saved.workspace_id is null;
$$;

create or replace function public.omnium_prune_draft_assets() returns bigint
language plpgsql set search_path = '' as $$
declare removed bigint;
begin
  perform 1 from public.omnium_account_workspaces where workspace_id is null for update;
  if not found then return 0; end if;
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
  perform 1 from public.omnium_account_workspaces where workspace_id is null for update;
  if not found then raise exception 'Draft not initialized'; end if;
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

create function private.save_workspace_snapshot(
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
    if exists(
      select 1 from public.omnium_draft_image_refs(world) r
      where not exists(select 1 from public.omnium_draft_assets a where a.id = r.image)
    ) then raise exception 'Draft image missing'; end if;
    if (
      select count(*) > 100 or coalesce(sum(a.size), 0) > 104857600
      from public.omnium_draft_assets a join public.omnium_draft_image_refs(world) r on r.image = a.id
    ) then raise exception 'Draft images exceed workspace limit'; end if;
  else
    for image in select value from jsonb_array_elements(p_snapshot->'images') loop
      perform 1 from public.assets
      where id = (image->>'assetId')::uuid and workspace_id = p_workspace and state = 'ready'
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
    update public.omnium_draft_assets set delete_requested = true where id = any(p_deleted_images);
    perform public.omnium_prune_draft_assets();
  end if;
  return saved;
end;
$$;

revoke all on function private.shared_workspace_image_refs(),
  private.save_workspace_snapshot(uuid, uuid, bigint, uuid, jsonb, text[]) from public, anon, authenticated;
grant execute on function private.shared_workspace_image_refs(),
  private.save_workspace_snapshot(uuid, uuid, bigint, uuid, jsonb, text[]) to service_role;

create or replace function public.save_account_workspace(
  p_workspace uuid, p_actor uuid, p_expected bigint, p_request uuid, p_snapshot jsonb
) returns public.omnium_account_workspaces
language plpgsql security invoker set search_path = '' as $$
begin
  if p_workspace is null or p_actor is null
  then raise sqlstate '42501' using message = 'forbidden'; end if;
  return private.save_workspace_snapshot(p_workspace, p_actor, p_expected, p_request, p_snapshot, null);
end;
$$;

create or replace function public.omnium_save_draft(
  expected bigint, snapshot jsonb, deleted_images text[] default '{}'::text[]
) returns bigint language sql set search_path = '' as $$
  select (private.save_workspace_snapshot(null, null, expected, gen_random_uuid(),
    jsonb_build_object('world', snapshot), deleted_images)).revision;
$$;

-- The currently deployed Edge bundle can read through the view during a
-- database-first cutover. Its existing save RPC now uses the same canonical row.
drop table public.omnium_site_draft;
create view public.omnium_site_draft with (security_invoker = true) as
select 1 as id, revision, snapshot->'world' as world,
  previous_snapshot->'world' as previous_world, updated_at
from public.omnium_account_workspaces where workspace_id is null;
revoke all on public.omnium_site_draft from public, anon, authenticated, service_role;
grant select on public.omnium_site_draft to service_role;
