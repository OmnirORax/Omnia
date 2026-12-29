import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {deployMigrations,guardedMigrations} from './migration-sql.mjs';
export const files=[
 {file:'20261024000100_backend_foundation.sql',table:'workspaces'},
 '20261024000200_asset_reservation_integrity.sql',
 '20261024000300_scene_generation.sql',
 {file:'20261113000100_shared_draft.sql',table:'omnium_site_draft'},
 '20261113000200_omnic_draft_format.sql',
 '20261114000100_shared_image_lifecycle.sql',
 '20261114000200_shared_image_deletions.sql',
 {file:'20261123000100_account_workspaces.sql',table:'omnium_account_workspaces'},
 '20261211122741_workspace_snapshots.sql',
 '20261211181653_workspace_image_storage.sql',
 '20261211184207_workspace_compatibility_groups.sql',
 '20261211192809_adopt_shared_draft.sql',
];
export const sql=guardedMigrations(files);
export const deployCloud=options=>deployMigrations({...options,files,verify:`select
 to_regprocedure('public.save_account_workspace(uuid,uuid,bigint,uuid,jsonb)') is not null
 and to_regprocedure('private.save_workspace_snapshot(uuid,uuid,bigint,uuid,jsonb,text[])') is not null as save_ready,
 (select relrowsecurity from pg_class where oid='public.omnium_account_workspaces'::regclass) as rls_ready,
 (select relkind='v' from pg_class where oid='public.omnium_site_draft'::regclass) as legacy_read_view,
 to_regprocedure('public.reserve_content_asset(uuid,uuid,text,text,bigint,text)') is not null as content_assets_ready,
 to_regprocedure('public.read_workspace_groups(uuid,uuid,uuid,bigint,text,boolean)') is not null
 and to_regprocedure('public.save_workspace_group(uuid,uuid,uuid,bigint,uuid,jsonb,text,text,text[],jsonb)') is not null
 and to_regprocedure('public.create_shared_draft_group(uuid,text,jsonb,jsonb,bigint,text[])') is not null as groups_ready
`,flags:['save_ready','rls_ready','legacy_read_view','content_assets_ready','groups_ready']});
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{console.log(JSON.stringify(await deployCloud({url:process.env.VITE_SUPABASE_URL,token:process.env.SUPABASE_ACCESS_TOKEN,mode:process.argv[2]??'plan'})));}catch(error){console.error(error.message);process.exitCode=1;}}
