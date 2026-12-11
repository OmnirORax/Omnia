import {readFileSync} from 'node:fs';
import {snapshotPrerequisites,sql} from './deploy-cloud.mjs';
import {guardedMigrations} from './migration-sql.mjs';
import {withDisposablePostgres} from './disposable-postgres.mjs';

await withDisposablePostgres('cloud',execute=>{
 const fixture=readFileSync(new URL('../tests/account-cloud.sql',import.meta.url),'utf8');
 execute(fixture.replace('-- MIGRATION',()=>guardedMigrations(snapshotPrerequisites))
                .replace('-- CONSOLIDATION',()=>sql));
 execute(sql);
 console.log('Cloud PostgreSQL checks passed, including snapshot consolidation and migration reruns.');
});
