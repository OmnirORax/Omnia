-- A NULL workspace is the single Cloudflare Access draft. It has no Supabase
-- account, membership, or private image mapping. RLS membership checks exclude it.
lock table public.omnium_site_draft in access exclusive mode;
alter table public.omnium_account_workspaces
 drop constraint omnium_account_workspaces_pkey,
 alter column workspace_id drop not null,
 add unique nulls not distinct (workspace_id),
 alter column updated_by drop not null,
 alter column request_id drop not null,
 drop constraint omnium_account_workspaces_revision_check,
 add column previous_snapshot jsonb,
 add check (
  (workspace_id is null and updated_by is null and request_id is null and revision >= 0)
  or (workspace_id is not null and updated_by is not null and request_id is not null and revision > 0 and previous_snapshot is null)
 );

insert into public.omnium_account_workspaces (revision,snapshot,previous_snapshot,updated_at)
select revision,jsonb_build_object('world',world),
 case when previous_world is not null then jsonb_build_object('world',previous_world) end,updated_at
from public.omnium_site_draft;
drop table public.omnium_site_draft;

-- Image leases, quotas and the older Edge reader still operate on this
-- projection. FOR UPDATE through the view locks the canonical snapshot row.
create view public.omnium_site_draft with (security_invoker=true) as
 select 1 as id,revision,snapshot->'world' as world,
 previous_snapshot->'world' as previous_world,updated_at
 from public.omnium_account_workspaces where workspace_id is null;
revoke all on public.omnium_site_draft from public,anon,authenticated;
grant select,update on public.omnium_site_draft to service_role;

-- Both entry points serialize saves before validating references or changing
-- images. Private workspaces lock their parent even on the first revision.
create function private.save_workspace_snapshot(
 p_workspace uuid,p_actor uuid,p_expected bigint,p_request uuid,p_snapshot jsonb,p_deleted text[]
) returns public.omnium_account_workspaces
language plpgsql security definer set search_path='' as $$
declare
 current_row public.omnium_account_workspaces;
 saved public.omnium_account_workspaces;
 world jsonb := p_snapshot->'world';
 image jsonb;
begin
 if p_workspace is not null then
  perform 1 from public.workspaces where id=p_workspace for update;
  if not exists(select from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role in ('owner','editor')) then
   raise sqlstate '42501' using message='forbidden';
  end if;
  if p_expected is null or p_expected<0 or p_request is null
   or p_snapshot->>'format' is distinct from 'omnium-v2-private-workspace'
   or p_snapshot->>'version' is distinct from '1' or jsonb_typeof(world) is distinct from 'object'
   or jsonb_typeof(p_snapshot->'images') is distinct from 'array' or octet_length(p_snapshot::text)>10400000 then
   raise sqlstate '22023' using message='invalid_input';
  end if;
  select * into current_row from public.omnium_account_workspaces where workspace_id=p_workspace;
  if current_row.request_id=p_request then
   if current_row.updated_by<>p_actor or current_row.snapshot<>p_snapshot then raise sqlstate '23505' using message='conflict';end if;
   return current_row;
  end if;
 else
  select * into current_row from public.omnium_account_workspaces where workspace_id is null for update;
  if not found then raise sqlstate '23505' using message='conflict';end if;
 end if;
 if coalesce(current_row.revision,0) is distinct from p_expected then raise sqlstate '23505' using message='conflict';end if;

 if p_workspace is null then
  if octet_length(world::text)>4000000 or world->>'format' is distinct from 'omnium-world' or coalesce(world->>'version','') not in ('2','3') then raise exception 'Invalid draft';end if;
  if cardinality(p_deleted)>1000 or exists(select from unnest(p_deleted) id where id is null or id!~'^sha256:[a-f0-9]{64}$') then raise exception 'Invalid image deletions';end if;
  if world->>'version'='2' and current_row.snapshot#>>'{world,version}'='3' then raise exception 'Open the latest Omnium build before pushing this draft';end if;
  if exists(select from public.omnium_draft_image_refs(world) r where r.image=any(p_deleted)) then raise exception 'Deleted image still used by draft';end if;
  if exists(select from public.omnium_draft_image_refs(world) r where not exists(select from public.omnium_draft_assets a where a.id=r.image)) then raise exception 'Draft image missing';end if;
  if (select count(*)>100 or coalesce(sum(a.size),0)>104857600 from public.omnium_draft_assets a join public.omnium_draft_image_refs(world) r on r.image=a.id) then raise exception 'Draft images exceed workspace limit';end if;
 else
  for image in select value from jsonb_array_elements(p_snapshot->'images') loop
   perform 1 from public.assets where id=(image->>'assetId')::uuid and workspace_id=p_workspace and state='ready' for update;
   if not found then raise sqlstate '22023' using message='missing_private_image';end if;
  end loop;
 end if;

 insert into public.omnium_account_workspaces as stored(workspace_id,revision,snapshot,request_id,updated_by)
 values(p_workspace,p_expected+1,p_snapshot,p_request,p_actor)
 on conflict (workspace_id) do update set
  revision=excluded.revision,snapshot=excluded.snapshot,request_id=excluded.request_id,updated_by=excluded.updated_by,
  previous_snapshot=case when p_workspace is null then stored.snapshot end,updated_at=now()
 returning * into saved;
 if p_workspace is null then
  update public.omnium_draft_assets set delete_requested=true where id=any(p_deleted);
  perform public.omnium_prune_draft_assets();
 end if;
 return saved;
end;$$;
revoke all on function private.save_workspace_snapshot(uuid,uuid,bigint,uuid,jsonb,text[]) from public,anon,authenticated,service_role;

create or replace function public.save_account_workspace(p_workspace uuid,p_actor uuid,p_expected bigint,p_request uuid,p_snapshot jsonb)
returns public.omnium_account_workspaces language plpgsql security definer set search_path='' as $$
begin
 if p_workspace is null then raise sqlstate '42501' using message='forbidden';end if;
 return private.save_workspace_snapshot(p_workspace,p_actor,p_expected,p_request,p_snapshot,null);
end;$$;

create or replace function public.omnium_save_draft(expected bigint,snapshot jsonb,deleted_images text[] default '{}'::text[])
returns bigint language plpgsql security definer set search_path='' as $$
begin
 return (private.save_workspace_snapshot(null,null,expected,null,jsonb_build_object('world',snapshot),deleted_images)).revision;
exception when unique_violation then return null;
end;$$;
