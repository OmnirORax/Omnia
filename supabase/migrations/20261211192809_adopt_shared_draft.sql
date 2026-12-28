-- Make the first classified copy or an explicitly fresh group under the same
-- lock as Shared Draft saves and image lifecycle operations.
create function public.create_shared_draft_group(
  p_request uuid,p_commit text,p_world jsonb,p_catalog jsonb,p_source_revision bigint default null,
  p_deleted_images text[] default '{}'
) returns jsonb language plpgsql set search_path = '' as $$
declare legacy public.omnium_account_workspaces; catalog jsonb;
begin
  perform private.lock_shared_workspace();
  if not exists(
    select from public.omnium_account_workspaces
    where workspace_id is null and group_id is not null and creation_request_id = p_request
  ) then
    select coalesce(jsonb_agg(jsonb_build_object('groupId',group_id,'producingCommit',producing_commit)
      order by group_id),'[]') into catalog
    from public.omnium_account_workspaces where workspace_id is null and group_id is not null;
    if catalog is distinct from p_catalog then raise sqlstate '23505' using message = 'conflict'; end if;

    if p_source_revision is not null or catalog = '[]'::jsonb then
      select * into legacy from public.omnium_account_workspaces where workspace_id is null and group_id is null;
      if p_source_revision is not null then
        if catalog <> '[]'::jsonb or legacy.revision is distinct from p_source_revision
          or legacy.snapshot->'world' is distinct from p_world
        then raise sqlstate '23505' using message = 'source_changed'; end if;
      elsif found then raise sqlstate '23505' using message = 'adoption_required'; end if;
    end if;
  end if;
  -- The unclassified row remains a backup, including its previous snapshot.
  -- This is a new write by the verified adopting revision.
  return public.save_workspace_group(null,null,null,0,p_request,
    jsonb_build_object('world',p_world),p_commit,null,p_deleted_images);
end;
$$;
revoke all on function public.create_shared_draft_group(uuid,text,jsonb,jsonb,bigint,text[]) from public,anon,authenticated;
grant execute on function public.create_shared_draft_group(uuid,text,jsonb,jsonb,bigint,text[]) to service_role;
