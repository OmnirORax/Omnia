import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const registry = JSON.parse(readFileSync(new URL('../.agents/systems/registry.json', import.meta.url), 'utf8'));
const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const known = id => Object.hasOwn(registry, id) && Number.isInteger(registry[id]?.issue) && registry[id].issue > 0;
const seed = new Map(readFileSync(new URL('../.agents/systems/pr-126.tsv', import.meta.url), 'utf8')
  .trimEnd().split('\n').slice(1).map(line => {
    const [sha, date, systems, pr, ...subject] = line.split('\t');
    return [sha, {sha, date, systems: systems.split(','), pr, subject: subject.join('\t')}];
  }));

function gitRecords(revisions) {
  const format = '%H%x00%aI%x00%s%x00%(trailers:key=System,valueonly,separator=%x1f)%x00%(trailers:key=Active-History,valueonly)%x00';
  const output = execFileSync('git', ['log', '--no-merges', '-z', '--format='+format, ...revisions, '--'], {encoding:'utf8', maxBuffer:64*1024*1024});
  const fields = output.split('\0'), records = [];
  for (let i=0; i+5<fields.length; i+=6) {
    const [sha,date,subject,raw,activeHistory] = fields.slice(i,i+5);
    if (!sha) continue;
    records.push(seed.get(sha) ?? {sha,date,subject,excludeFromHistory:activeHistory.trim()==='exclude',systems:raw ? raw.split('\x1f').map(s=>s.trim()) : []});
  }
  return records;
}

function validate(record) {
  const ids = record.systems;
  return ids.length && new Set(ids).size===ids.length && ids.every(id=>idPattern.test(id)&&known(id));
}

const [command, arg, revision = 'HEAD'] = process.argv.slice(2);
if (command === 'list') {
  for (const [id, system] of Object.entries(registry)) console.log(id+'\t#'+system.issue+'\t'+system.description);
} else if (command === 'history' && known(arg)) {
  const excluded = new Set(JSON.parse(readFileSync(new URL('../.agents/systems/active-history-exclusions.json', import.meta.url), 'utf8')));
  if (revision.startsWith('-')) throw new Error('Expected a relevant Git revision');
  const records = new Map();
  for (const record of gitRecords([revision])) if (record.systems.length) records.set(record.sha,record);
  for (const record of [...records.values()].filter(r=>r.systems.includes(arg)&&!excluded.has(r.sha)&&!r.excludeFromHistory).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date)||a.sha.localeCompare(b.sha))) {
    console.log([record.date,record.sha,record.pr?'#'+record.pr:'',record.systems.join(','),record.subject].join('\t'));
  }
} else if (command === 'check' && arg && !arg.startsWith('-')) {
  const records = gitRecords([arg]);
  const invalid = records.filter(record=>!validate(record));
  for (const record of invalid) console.error(record.sha+' '+record.subject+' — missing, duplicate or unregistered System trailer');
  if (invalid.length) process.exitCode=1;
  else console.log('Classified commits: '+records.length);
} else {
  console.error('Usage: node scripts/system-history.mjs list | history <system-id> [revision] | check <git-revision-range>');
  process.exitCode=1;
}
