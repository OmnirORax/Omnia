import {readFileSync} from 'node:fs';
import {files,sql} from './deploy-cloud.mjs';
import {guardedMigrations} from './migration-sql.mjs';
import {withDisposablePostgres} from './disposable-postgres.mjs';
import {addStructure,emptyWorld} from '../src/core/model.ts';
import {checkedWorld} from '../src/core/transfer.ts';
import {emptyUILayout} from '../src/composer/runtime/ui/layout.ts';

const fixture=name=>readFileSync(new URL('../tests/'+name,import.meta.url),'utf8');

await withDisposablePostgres('cloud-fresh',execute=>{
 execute(fixture('account-cloud.sql').replace('-- MIGRATION',()=>sql));
 execute(sql);
 execute("select public.test_assert((select count(*)=0 from public.omnium_account_workspaces where workspace_id is null));");
 console.log('Fresh cloud schema passed account access, conflicts, retries, image protection and migration reruns.');
});

const world=emptyWorld();
world.version=3;
world.scene.image='sha256:'+'a'.repeat(64);
const node=addStructure(world,[1,2,3],42);
world.session={
 version:1,
 views:{state:{menu:null,windows:{doc:{kind:'document',instance:7,args:[node.origin]}}},poses:{7:'left: 42px; top: 80px;'}},
 layout:emptyUILayout(),
 details:{'window:8/composer-panel':{kind:'presets'}},
 shortcuts:{Omnium:{'world:5':'5'}},
 selection:[node.origin],
};
const worldLiteral="'"+JSON.stringify(checkedWorld(world)).replaceAll("'","''")+"'";

await withDisposablePostgres('cloud-upgrade',execute=>{
 const snapshotCutover=files.indexOf('20261211122741_workspace_snapshots.sql');
 const setup=fixture('account-cloud.sql').replace('-- MIGRATION',()=>guardedMigrations(files.slice(0,snapshotCutover)));
 const checks=fixture('workspace-snapshot-upgrade.sql')
  .replace('-- SYNTHETIC WORLD',()=>`select set_config('test.shared_world',${worldLiteral},false);`)
  .replace('-- CUTOVER',()=>sql);
 execute(setup+'\n'+checks+'\n'+fixture('workspace-group-cloud.sql'));
 execute(sql);
 console.log('Cloud upgrade passed World/session preservation, independent group revisions and provenance, legacy isolation, and recovery image protection.');
});
