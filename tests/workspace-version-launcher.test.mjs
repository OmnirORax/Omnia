import {execFileSync} from 'node:child_process';
import {createDraftBinding} from '../scripts/classified-draft.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {watchPull,bootPlugin,pullCommit,pullPosition,launcherPlugin,requestedPull,resolvePullHead,MARKER,initialize,registerCompatibility,groupFor,prepareTransition,activateGroup,storageSnapshot,diskArchives,replaceEntry,classifyRevision,switchPage,revisionAddress,requestedRevision,resolvePreviewRevision,compatibilityStatusContext,compatibilityStatusDescription,githubRepository,publishedCompatibility,compatibilityEvidenceKey,resolveCompatibilityEvidence} from '../scripts/workspace-version-launcher.mjs';

const A='a'.repeat(40),B='b'.repeat(40),C='c'.repeat(40),D='d'.repeat(40),E='e'.repeat(40);
const report=(previous,current,compatible)=>({previous,current,compatible});
function registry(){
 let r=initialize(A);
 r=registerCompatibility(r,report(A,B,true));
 r=registerCompatibility(r,report(B,C,false));
 r=registerCompatibility(r,report(C,D,true));
 return registerCompatibility(r,report(D,E,false));
}
function browser(){
 const values=new Map();
 return {get length(){return values.size;},key:i=>[...values.keys()][i]??null,getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
}
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'omnium-workspace-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const archive=diskArchives(dir),r=registry(),storage=browser();
 const open=revision=>activateGroup(storage,groupFor(r,revision),request=>prepareTransition(r,groupFor(r,revision),request,archive));
 return {r,archive,storage,open};
}
test('compatible revisions share one group; unknown or contradictory assignments fail closed',()=>{
 const r=registry();
 assert.equal(groupFor(r,B),A);assert.equal(groupFor(r,D),C);assert.equal(groupFor(r,E),E);
 assert.throws(()=>groupFor(r,'f'.repeat(40)),/Unknown revision/);
 assert.throws(()=>registerCompatibility(r,report(A,B,false)),/cannot be changed/);
 assert.throws(()=>registerCompatibility(r,report(A,'f'.repeat(40),null)),/completed compatibility/);
});
test('switches A/B and C/D without duplicating saves; restores separate edits when crossing groups',async t=>{
 const {storage,open,archive}=fixture(t);
 await open(A);storage.setItem('omnium.v2.world.3','old');
 assert.equal(await open(B),false);assert.equal(storage.getItem('omnium.v2.world.3'),'old');
 await open(C);assert.equal(storage.getItem('omnium.v2.world.3'),'old');
 storage.setItem('omnium.v2.world.3','trail');
 assert.equal(await open(D),false);
 await open(A);assert.equal(storage.getItem('omnium.v2.world.3'),'old');
 storage.setItem('omnium.v2.world.3','old-edited');
 await open(D);assert.equal(storage.getItem('omnium.v2.world.3'),'trail');
 await open(B);assert.equal(storage.getItem('omnium.v2.world.3'),'old-edited');
 assert.equal(archive.read(B),undefined);assert.equal(archive.read(D),undefined);
});
test('new group inherits its actual parent, not the currently opened historical group',async t=>{
 const {storage,open}=fixture(t);
 await open(A);storage.setItem('world','old');
 await open(C);storage.setItem('world','new');
 await open(A);storage.setItem('world','old2');
 await open(E);assert.equal(storage.getItem('world'),'new');
});
test('a failed archive write leaves current workspace untouched',async t=>{
 const {r,storage,open,archive}=fixture(t);
 await open(A);storage.setItem('world','precious');
 await assert.rejects(activateGroup(storage,C,request=>prepareTransition(r,C,request,{...archive,write(){throw Error('disk full');}})),/disk full/);
 assert.equal(storage.getItem('world'),'precious');assert.deepEqual(JSON.parse(storage.getItem(MARKER)),{group:A,pending:false});
});
test('interrupted replacement restores the archived destination without overwriting either archive with partial data',async t=>{
 const {storage,open,archive}=fixture(t);
 await open(A);storage.setItem('world','old');await open(C);storage.setItem('world','new');await open(A);
 const set=storage.setItem;let fail=true;
 storage.setItem=(key,value)=>{if(key==='world'&&fail){fail=false;throw Error('quota');}set(key,value);};
 await assert.rejects(open(C),/quota/);
 assert.deepEqual(JSON.parse(storage.getItem(MARKER)),{group:C,pending:true});
 await open(C);assert.equal(storage.getItem('world'),'new');assert.equal(archive.read(A).world,'old');
});
test('unassigned data is not overwritten; parent must be initialized first',async t=>{
 const {storage,open}=fixture(t);storage.setItem('world','unassigned');
 await assert.rejects(open(A),/unassigned data/);assert.equal(storage.getItem('world'),'unassigned');
 storage.removeItem('world');await assert.rejects(open(C),/parent compatibility group/);
 assert.equal(storage.getItem(MARKER),null);
});
test('historical main entry is gated by bootstrap and an unknown entry fails closed',()=>{
 const html='<html><script type="module" src="/src/main.ts"></script></html>';
 assert.match(replaceEntry(html),/__omnium_workspace__\/boot.mjs/);
 assert.throws(()=>replaceEntry('<html></html>'),/Unsupported historical entry/);
});
test('snapshot excludes the transition marker and preserves all storage keys',()=>{
 const storage=browser();storage.setItem(MARKER,'marker');storage.setItem('world','{}');storage.setItem('shortcuts','[]');
 assert.deepEqual(storageSnapshot(storage),{world:'{}',shortcuts:'[]'});
});

test('Codex result format maps outcomes and refuses indeterminate reports',()=>{
 const r=initialize(A);
 const next=registerCompatibility(r,{previous:A,candidate:B,outcome:'compatible'});
 assert.equal(groupFor(next,B),A);
 assert.equal(groupFor(registerCompatibility(next,{previous:B,candidate:C,outcome:'incompatible'}),C),C);
 assert.throws(()=>registerCompatibility(next,{previous:B,candidate:C,outcome:'indeterminate'}),/completed compatibility/);
});
test('only the requested revision is compared to the last registered revision; existing assignments are reused',()=>{
 const calls=[],saved=[];
 const compare=(previous,current)=>{calls.push([previous,current]);return {previous,candidate:current,outcome:'compatible'};};
 const r=classifyRevision(initialize(A),D,A,compare,next=>saved.push(next));
 assert.deepEqual(calls,[[A,D]]);assert.equal(saved.length,1);assert.equal(groupFor(r,D),A);
 assert.throws(()=>groupFor(r,B),/Unknown revision/);assert.throws(()=>groupFor(r,C),/Unknown revision/);
 assert.equal(classifyRevision(r,D,null,()=>{throw Error('unexpected comparison');},()=>{throw Error('unexpected checkpoint');}),r);
 const next=classifyRevision(r,E,D,compare,value=>saved.push(value));
 assert.deepEqual(calls,[[A,D],[D,E]]);assert.equal(groupFor(next,E),A);
});
test('direct incompatible destination inherits the comparison group; indeterminate and unknown baselines do not assign a group',()=>{
 const initial=registry(),F='f'.repeat(40),saved=[];
 const compare=(previous,current)=>({previous,candidate:current,outcome:'incompatible'});
 const next=classifyRevision(initial,F,D,compare,value=>saved.push(value));
 assert.equal(groupFor(next,F),F);assert.equal(next.groups[F].parent,C);
 assert.equal(saved.length,1);
 assert.throws(()=>classifyRevision(initial,F,D,(previous,current)=>({previous,candidate:current,outcome:'indeterminate'}),value=>saved.push(value)),/completed compatibility/);
 assert.throws(()=>classifyRevision(initial,F,F,()=>{throw Error('unexpected comparison');},value=>saved.push(value)),/previously registered/);
 assert.throws(()=>classifyRevision(initial,F,D,()=>({previous:A,candidate:F,outcome:'compatible'}),value=>saved.push(value)),/does not match/);
 assert.equal(saved.length,1);assert.throws(()=>groupFor(initial,F),/Unknown revision/);
});

test('neutral switch page uses the existing workspace lock and waits for a new server instance',()=>{
 const html=switchPage(B,'old-instance','test-token');
 assert.match(html,/omnium-historical-workspace/);
 assert.match(html,/ifAvailable:true/);
 assert.match(html,/next.instance!==c.instance/);
 assert.match(html,/next.revision!==c.revision/);
 assert.match(html,/location.replace\(url.href\)/);
 assert.throws(()=>switchPage('invalid','old','token'),/full Git commit SHA/);
});

test('historical tab title identifies the actual served revision',()=>{
 const html='<html><head><title>Omnium</title></head><body><script type="module" src="/src/main.ts"></script></body></html>';
 const result=replaceEntry(html,B);
 assert.match(result,/<title>Omnium · bbbbbbb<\/title>/);
 assert.equal((result.match(/<title>/g)||[]).length,1);
 assert.match(result,/__omnium_workspace__\/boot.mjs/);
 assert.match(replaceEntry(html.replace('<title>Omnium</title>',''),A),/<title>Omnium · aaaaaaa<\/title>/);
 assert.throws(()=>replaceEntry(html,'invalid'),/full Git commit SHA/);
});

test('stable preview address keeps the active commit editable and preserves unrelated query flags',()=>{
 assert.equal(revisionAddress('http://127.0.0.1:5174/',B),'/?rev=bbbbbbb');
 assert.equal(revisionAddress('http://127.0.0.1:5174/?rev=aaaaaaa&worldac=exact#x',B),'/?worldac=exact&rev=bbbbbbb#x');
 assert.equal(requestedRevision(new URL('http://127.0.0.1:5174/?rev=bbbbbbb')),'bbbbbbb');
 assert.equal(requestedRevision(new URL('http://127.0.0.1:5174/__omnium_workspace__/switch?rev=bbbbbbb')),'bbbbbbb');
 assert.equal(requestedRevision(new URL('http://127.0.0.1:5174/src/main.ts?rev=bbbbbbb')),null);
});

test('preview resolution fetches once only for a locally unresolved commit',()=>{
 let fetches=0,lookups=0,available=false;
 const lookup=ref=>{lookups++;if(!available)throw Error('Unknown revision');return B;};
 const fetchMissing=()=>{fetches++;available=true;};
 assert.equal(resolvePreviewRevision('bbbbbbb',lookup,fetchMissing),B);
 assert.equal(lookups,2);assert.equal(fetches,1);
 assert.equal(resolvePreviewRevision('bbbbbbb',lookup,fetchMissing),B);
 assert.equal(lookups,3);assert.equal(fetches,1);
});
test('failed or untrusted revision resolution never loops or fetches for arbitrary refs',()=>{
 let fetches=0;
 const lookup=()=>{throw Error('Unknown revision');};
 const fetchMissing=()=>{fetches++;};
 assert.throws(()=>resolvePreviewRevision('bbbbbbb',lookup,fetchMissing),/could not be resolved after fetching origin/);
 assert.equal(fetches,1);
 assert.throws(()=>resolvePreviewRevision('feature/branch',lookup,fetchMissing),/Unknown revision/);
 assert.throws(()=>resolvePreviewRevision('bbbbbbb',lookup),/Unknown revision/);
 assert.equal(fetches,1);
 assert.throws(()=>resolvePreviewRevision('ccccccc',lookup,()=>{throw Error('offline');}),/offline/);
});

test('published evidence must match the exact pair, checker identity and trusted completed status',async()=>{
 const fingerprint='1'.repeat(32),context=compatibilityStatusContext(A,fingerprint);
 const status={context,state:'success',creator:{login:'github-actions[bot]'},description:compatibilityStatusDescription('compatible')};
 const lookup=async statuses=>publishedCompatibility('owner/repo',A,B,fingerprint,async url=>{
  assert.equal(url,'https://api.github.com/repos/owner/repo/commits/'+B+'/statuses?per_page=100');
  return Response.json(statuses);
 });
 assert.deepEqual(await lookup([status]),{previous:A,candidate:B,outcome:'compatible',source:'github-actions',checkerFingerprint:fingerprint});
 assert.equal((await lookup([{...status,description:compatibilityStatusDescription('incompatible')}])).outcome,'incompatible');
 for(const invalid of [{...status,context:compatibilityStatusContext(C,fingerprint)},{...status,context:compatibilityStatusContext(A,'2'.repeat(32))},{...status,state:'pending'},{...status,creator:{login:'unknown'}},{...status,description:'indeterminate'}])assert.equal(await lookup([invalid]),undefined);
 assert.equal(await lookup([{...status,state:'error'},status]),undefined,'an incomplete latest result cannot resurrect older evidence');
 assert.equal(await publishedCompatibility('owner/repo',A,B,fingerprint,async()=>{throw Error('offline');}),undefined);
 assert.throws(()=>compatibilityStatusDescription('indeterminate'));
});
test('only GitHub origin repositories are eligible for public compatibility lookup',()=>{
 for(const remote of ['https://github.com/owner/repo.git','git@github.com:owner/repo.git','ssh://git@github.com/owner/repo','https://github.com/owner/repo'])assert.equal(githubRepository(remote),'owner/repo');
 for(const remote of ['https://github.com.evil.example/owner/repo','https://token@github.com/owner/repo','https://github.com/owner/repo/extra','file:///repo'])assert.equal(githubRepository(remote),undefined);
});

test('account identity stays on the origin across group transitions and is never archived',async t=>{
 const {storage,open,archive}=fixture(t);
 const session='omnia.backend.auth.example.test',verifier=session+'-code-verifier';
 storage.setItem(session,'synthetic-session');storage.setItem(verifier,'synthetic-verifier');
 await open(A);storage.setItem('world','first');
 await open(C);storage.setItem('world','second');storage.setItem(session,'rotated-session');
 await open(A);
 assert.equal(storage.getItem('world'),'first');
 assert.equal(storage.getItem(session),'rotated-session');
 assert.equal(storage.getItem(verifier),'synthetic-verifier');
 assert.deepEqual(archive.read(A),{world:'first'});assert.deepEqual(archive.read(C),{world:'second'});
 await open(C);assert.equal(storage.getItem('world'),'second');assert.equal(storage.getItem(session),'rotated-session');
});
test('transition payloads and archives cannot inject account credentials',async t=>{
 const {r,archive,storage,open}=fixture(t);
 const key='omnia.backend.auth.example.test';
 await open(A);storage.setItem('world','precious');storage.setItem(key,'live-session');
 const marker=JSON.parse(storage.getItem(MARKER)),before=archive.read(A);
 assert.throws(()=>prepareTransition(r,C,{marker,data:{world:'precious',[key]:'synthetic-secret'}},archive),/Invalid workspace storage entry/);
 assert.deepEqual(archive.read(A),before);
 assert.throws(()=>archive.write(C,{[key]:'synthetic-secret'}),/Invalid workspace storage entry/);
 await assert.rejects(activateGroup(storage,C,async()=>({world:'other',[key]:'stale-session'})),/Invalid workspace storage entry/);
 assert.equal(storage.getItem('world'),'precious');assert.equal(storage.getItem(key),'live-session');
 assert.deepEqual(JSON.parse(storage.getItem(MARKER)),marker);
});

test('exact bidirectional evidence is saved once and reused in either orientation, without another network request',async()=>{
 const fingerprint='1'.repeat(32),records=new Map(),calls=[];
 const deps={read:key=>records.get(key),write:(key,report)=>records.set(key,report),
  published:async(from,to)=>{calls.push(['published',from,to]);return {previous:from,candidate:to,outcome:'compatible',checkerFingerprint:fingerprint,source:'github-actions'};},
  check(){throw Error('unexpected local check');}};
 assert.equal((await resolveCompatibilityEvidence(A,B,fingerprint,deps)).outcome,'compatible');
 const reverse=await resolveCompatibilityEvidence(B,A,fingerprint,deps);
 assert.equal(reverse.previous,B);assert.equal(reverse.candidate,A);
 assert.equal(records.size,1);assert.deepEqual(calls,[['published',A,B]]);
 assert.equal(compatibilityEvidenceKey(A,B),compatibilityEvidenceKey(B,A));
});
test('stale or unrelated evidence cannot substitute for an exact comparison; local results are reusable',async()=>{
 const fingerprint='1'.repeat(32),records=new Map(),calls=[];
 const key=compatibilityEvidenceKey(A,C);
 records.set(key,{previous:A,candidate:B,outcome:'compatible',checkerFingerprint:fingerprint});
 const deps={read:key=>records.get(key),write:(key,report)=>records.set(key,report),
  published:async()=>({previous:A,candidate:C,outcome:'compatible',checkerFingerprint:'2'.repeat(32)}),
  check:(from,to)=>{calls.push([from,to]);return {previous:from,candidate:to,outcome:'incompatible'};}};
 assert.equal((await resolveCompatibilityEvidence(A,C,fingerprint,deps)).outcome,'incompatible');
 assert.equal((await resolveCompatibilityEvidence(C,A,fingerprint,deps)).outcome,'incompatible');
 assert.deepEqual(calls,[[A,C]]);
 assert.equal(records.get(key).checkerFingerprint,fingerprint);
 await resolveCompatibilityEvidence(A,C,'3'.repeat(32),deps);
 assert.deepEqual(calls,[[A,C],[A,C]]);
});
test('indeterminate or mismatched comparison cannot be cached as completed evidence',async()=>{
 const fingerprint='1'.repeat(32);
 const deps={read:()=>undefined,published:async()=>undefined,write(){throw Error('unexpected write');}};
 await assert.rejects(resolveCompatibilityEvidence(A,B,fingerprint,{...deps,check:()=>({previous:A,candidate:B,outcome:'indeterminate'})}),/indeterminate/);
 await assert.rejects(resolveCompatibilityEvidence(A,B,fingerprint,{...deps,check:()=>({previous:A,candidate:C,outcome:'compatible'})}),/does not match/);
});

test('cloud bindings are immutable within a session, independent between sessions',()=>{
 const cloud='11000000-0000-0000-0000-000000000001',other='11000000-0000-0000-0000-000000000002';
 const first=createDraftBinding(),second=createDraftBinding();
 assert.equal(first.get(),undefined);first.bind(cloud);first.bind(cloud);
 assert.equal(second.get(),undefined);second.bind(cloud);
 assert.throws(()=>first.bind(other),/changed/);
 assert.throws(()=>createDraftBinding().bind(A),/Invalid/);
 assert.equal(first.get(),cloud);assert.equal(second.get(),cloud);
 assert.equal(createDraftBinding().get(),undefined);
});

test('clock placement stays on the browser origin across workspace groups',async t=>{
 const {storage,open}=fixture(t),key='omnium.ui.clock-position';
 await open(A);storage.setItem(key,'{"x":120,"y":80}');
 await open(C);assert.equal(storage.getItem(key),'{"x":120,"y":80}');
 storage.setItem(key,'{"x":300,"y":200}');await open(A);
 assert.equal(storage.getItem(key),'{"x":300,"y":200}');assert.equal(storageSnapshot(storage)[key],undefined);
});

test('follow URLs preserve flags and hashes, and an explicit revision pins the tab',()=>{
 const url=path=>new URL(path,'http://127.0.0.1:5174');
 assert.equal(requestedPull(url('/?pr=143')),'143');
 assert.equal(revisionAddress(url('/?pr=42&sha=aaaaaaa&commit=latest'),B,'20/20'),'/?pr=42&sha=bbbbbbb&commit=20/20');
 assert.equal(revisionAddress(url('/?fromPR=42&rev=aaaaaaa'),A,'3/20'),'/?fromPR=42&rev=aaaaaaa&commit=3/20');
 assert.equal(requestedPull(url('/index.html?pr=8')),'8');
 assert.equal(requestedPull(url('/src/main.ts?pr=143')),null);
 assert.equal(requestedPull(url('/?pr=143&rev=aaaaaaa')),null);
 for(const value of ['','0','-1','1&pr=2','refs/heads/main','123abc'])assert.throws(()=>requestedPull(url('/?pr='+value)),/positive PR/);
 assert.equal(revisionAddress(url('/?pr=143&worldac=exact&__omnium_loaded=once#x'),A),'/?pr=143&worldac=exact&sha=aaaaaaa&commit=latest#x');
 assert.equal(revisionAddress(url('/?pr=144&sha=aaaaaaa'),B),'/?pr=144&sha=bbbbbbb&commit=latest');
 assert.equal(revisionAddress(url('/?pr=143&sha=aaaaaaa&rev=bbbbbbb#x'),B),'/?rev=bbbbbbb#x');
});

test('PR refresh follows a moving origin head, fetches only missing objects and leaves checkout untouched',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'omnium-pr-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const origin=join(dir,'origin'),local=join(dir,'local');
 const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();
 git(dir,'init','-q','-b','preview',origin);
 git(dir,'init','-q',local);
 git(local,'remote','add','origin',origin);
 const commit=message=>{
  git(origin,'-c','user.name=Test','-c','user.email=test@example.com','commit','--allow-empty','-qm',message);
  git(origin,'update-ref','refs/pull/42/head','HEAD');
  return git(origin,'rev-parse','HEAD');
 };
 const base=commit('base');
 const first=commit('first');
 assert.equal(await resolvePullHead(local,'42'),first);
 const second=commit('second');
 // Remote metadata names a newer head than the local preview has fetched.
 git(local,'remote','set-url','origin','https://github.com/example/project.git');
 const newer=async()=>{
  git(local,'remote','set-url','origin',origin);
  return {ok:true,json:async()=>({commits:2,base:{sha:base},head:{sha:second}})};
 };
 assert.throws(()=>execFileSync('git',['cat-file','-e',second],{cwd:local,stdio:'ignore'}));
 assert.equal(await pullPosition(local,'42',first,newer),'1/2');
 git(local,'remote','set-url','origin',origin);
 assert.notEqual(first,second);
 assert.equal(await resolvePullHead(local,'42'),second);
 git(local,'remote','set-url','origin','https://github.com/example/project.git');
 const metadata=async()=>({ok:true,json:async()=>({commits:2,base:{sha:base},head:{sha:second}})});
 assert.equal(await pullPosition(local,'42',first,metadata),'1/2');
 assert.equal(await pullPosition(local,'42',second,metadata),'2/2');
 assert.equal(await pullPosition(local,'42',base,metadata),null);
 assert.equal(await pullCommit(local,'42',1,metadata,async()=>second),first);
 assert.equal(await pullCommit(local,'42',2,metadata,async()=>second),second);
 await assert.rejects(pullCommit(local,'42',3,metadata),/1 to 2/);
 await assert.rejects(pullCommit(local,'42',1,metadata,async()=>first),/changed/);
 git(local,'remote','set-url','origin',origin);
 assert.equal(git(local,'status','--porcelain'),'');
 assert.equal(git(local,'branch','--list'),'');
 // Simulate a PR merge ref with an unavailable GitHub API.
 const merge=git(origin,'-c','user.name=Test','-c','user.email=test@example.com','commit-tree','HEAD^{tree}','-p',base,'-p',second,'-m','test merge');
 git(origin,'update-ref','refs/pull/42/merge',merge);
 assert.equal(await pullPosition(local,'42',second),'2/2');
 assert.equal(await pullCommit(local,'42',1),first);
 git(origin,'update-ref','refs/pull/42/head',first);
 await assert.rejects(resolvePullHead(local,'42'),/branch tip/);
 await assert.rejects(resolvePullHead(local,'43'),/not found/);
});

test('launcher checks PR only for trusted entry navigation and returns through the existing switch page',async()=>{
 let middleware,calls=0,head=A;
 const plugin=launcherPlugin({},A,{},{
  revision:A,root:'.',onSwitch(){},resolvePull:async (_,pr)=>{calls++;assert.equal(pr,'42');return head;}
 });
 plugin.configureServer({middlewares:{use(fn){middleware=fn;}}});
 async function request(url,site='none'){
  const res={headers:{},setHeader(k,v){this.headers[k]=v;},end(body){this.body=body;}};
  await middleware({url,method:'GET',headers:{host:'127.0.0.1:5174','sec-fetch-site':site}},res,()=>{res.next=true;});
  return res;
 }
 assert.equal((await request('/?pr=42','cross-site')).statusCode,403);
 assert.equal((await request('/?pr=abc')).statusCode,409);
 assert.equal((await request('/src/main.ts?pr=42')).next,true);
 const pin=await request('/?pr=42&sha=BBBBBBB&worldac=exact');
 assert.equal(pin.statusCode,303);
 assert.equal(pin.headers.Location,'/?worldac=exact&fromPR=42&rev=bbbbbbb');
 assert.equal((await request('/?pr=42&sha='+C)).headers.Location,'/?fromPR=42&rev='+C);
 assert.equal((await request('/?pr=42&sha=HEAD')).statusCode,409);
 assert.equal(calls,0);
 assert.equal((await request('/?pr=42&sha=aaaaaaa')).next,true);
 head=B;
 const changed=await request('/?pr=42&sha=aaaaaaa');
 assert.ok(changed.body.includes(B));
 assert.match(changed.body,/omnium-historical-workspace/);
 assert.equal(calls,2);
 // Simulate a new launcher process serving B after a slow compatibility check.
 const restart=revision=>launcherPlugin({},revision,{},{
  revision,root:'.',onSwitch(){},resolvePull:async()=>{calls++;return head;}
 }).configureServer({middlewares:{use(fn){middleware=fn;}}});
 restart(B);
 const {instance}=JSON.parse((await request('/__omnium_workspace__/ready')).body);
 head=C;
 const followup=await request('/?pr=42&__omnium_loaded='+instance);
 assert.ok(followup.body.includes(C));
 assert.equal(calls,3);
 restart(C);
 assert.equal((await request('/?pr=42')).next,true);
 assert.equal(calls,4);
 assert.equal((await request('/?pr=42')).next,true);
 assert.equal(calls,5);
 // Edit just the PR number with the previously displayed SHA still in place.
 const alternate=launcherPlugin({},C,{},{
  revision:C,root:'.',onSwitch(){},resolvePull:async (_,pr)=>{assert.equal(pr,'77');return B;}
 });
 alternate.configureServer({middlewares:{use(fn){middleware=fn;}}});
 const switched=await request('/?pr=77&sha=ccccccc');
 assert.ok(switched.body.includes(B));
 assert.ok(switched.body.includes('url.searchParams.delete("sha")'));
});

test('editing the last URL field pins an ordinal even with a stale total, and latest resumes following',async()=>{
 let middleware,lookups=0;
 const plugin=launcherPlugin({},A,{},{
  revision:A,root:'.',onSwitch(){},resolvePull:async()=>A,lookupPosition:async()=>'365/365',
  lookupCommit:async(_,pr,index)=>{lookups++;assert.equal(pr,'42');assert.equal(index,150);return B;}
 });
 plugin.configureServer({middlewares:{use(fn){middleware=fn;}}});
 async function request(url){
  const res={headers:{},setHeader(k,v){this.headers[k]=v;},end(body){this.body=body;}};
  await middleware({url,method:'GET',headers:{host:'127.0.0.1:5174','sec-fetch-site':'same-origin'}},res,()=>{res.next=true;});
  return res;
 }
 assert.equal((await request('/?pr=42')).next,true);
 const counter=await request('/__omnium_workspace__/position?pr=42');
 assert.equal(JSON.parse(counter.body).position,'365/365');
 assert.equal(revisionAddress('http://127.0.0.1:5174/?pr=42',A,'365/365'),'/?pr=42&sha=aaaaaaa&commit=365/365');
 assert.equal((await request('/?pr=42&sha=aaaaaaa&commit=365/365')).next,true);
 assert.equal((await request('/?pr=43&sha=aaaaaaa&commit=365/365')).next,true);
 assert.equal(lookups,0);
 for(const prefix of ['pr=42&sha=aaaaaaa','fromPR=42&rev=aaaaaaa']){
  assert.equal((await request('/?'+prefix+'&commit=150/360')).headers.Location,'/?fromPR=42&rev='+B);
  assert.equal((await request('/?'+prefix+'&commit=invalid')).statusCode,409);
 }
 assert.equal(lookups,2);
 assert.equal((await request('/?fromPR=42&rev=aaaaaaa&commit=latest')).headers.Location,'/?pr=42');
});

test('legacy parent archives retain workspace data without importing browser settings or rewriting the source',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'omnium-legacy-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const archive=diskArchives(dir),storage=browser(),r=registry(),file=join(dir,A+'.json');
 const clock='omnium.ui.clock-position',auth='omnia.backend.auth.example';
 const original=JSON.stringify({world:'saved',[clock]:'old',[auth]:'old-session'});
 writeFileSync(file,original);
 storage.setItem(clock,'live');storage.setItem(auth,'live-session');
 await activateGroup(storage,C,request=>prepareTransition(r,C,request,archive));
 assert.equal(storage.getItem('world'),'saved');
 assert.equal(storage.getItem(clock),'live');assert.equal(storage.getItem(auth),'live-session');
 assert.deepEqual(archive.read(C),{world:'saved'});
 assert.equal(readFileSync(file,'utf8'),original);
 writeFileSync(file,JSON.stringify({world:null,[clock]:'old'}));
 assert.throws(()=>archive.read(A),/Archive aaaaaaa: Invalid workspace storage entry/);
 writeFileSync(file,JSON.stringify({[MARKER]:'reserved'}));
 assert.throws(()=>archive.read(A),/reserved browser key/);
});

test('Vite scans neither the real entry nor the generated boot URL before the final HTML pass',async()=>{
 const plugin=launcherPlugin({},A,{},{revision:A,root:'.'});
 const html='<html><head></head><body><script type="module" src="/src/main.ts"></script></body></html>';
 const interim=plugin.transformIndexHtml.handler(html,{path:'/'});
 assert.doesNotMatch(interim,/main\.ts|boot\.mjs/);
 assert.equal(bootPlugin.transformIndexHtml.handler(interim),replaceEntry(html,A));
 let middleware;
 plugin.configureServer({middlewares:{use(fn){middleware=fn;}}});
 let source;
 await middleware({url:'/__omnium_workspace__/boot.mjs',method:'GET',headers:{}},{setHeader(){},end(text){source=text;}},()=>assert.fail());
 assert.match(source,/await activateGroup/);
 assert.match(source,/await import\('\/src\/main.ts'\)/);
});

test('PR refresh recovers stale pull refs using only the verified origin branch or a converged Git lookup',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'omnium-moving-pr-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 execFileSync('git',['init','-q',dir]);
 execFileSync('git',['remote','add','origin','https://github.com/example/project.git'],{cwd:dir});
 let reads=0,converge=false;
 const run=async(_,args)=>{
  if(args[0]==='cat-file'){assert.equal(args[2],B+'^{commit}');return;}
  assert.equal(args[0],'ls-remote');reads++;
  return {stdout:(converge&&reads>1?B:A)+'\trefs/pull/42/head\n'+C+'\trefs/heads/other\n'+B+'\trefs/heads/feat/ui\n'};
 };
 const metadata=repo=>async()=>({ok:true,json:async()=>({state:'open',number:42,head:{ref:'feat/ui',repo:{full_name:repo}}})});
 assert.equal(await resolvePullHead(dir,'42',run,metadata('example/project')),B);
 await assert.rejects(resolvePullHead(dir,'42',run,metadata('fork/project')),/verified branch tip/);
 converge=true;reads=0;
 assert.equal(await resolvePullHead(dir,'42',run,async()=>{throw Error('offline');}),B);
});

test('F5 on an older displayed SHA follows the PR; a typed edit pins it',async()=>{
 let middleware;
 launcherPlugin({},B,{},{revision:B,root:'.',onSwitch(){},resolvePull:async()=>B})
  .configureServer({middlewares:{use(fn){middleware=fn;}}});
 async function request(url){
  const res={headers:{},setHeader(k,v){this.headers[k]=v;},end(body){this.body=body;}};
  await middleware({url,method:'GET',headers:{host:'127.0.0.1:5174','sec-fetch-site':'same-origin'}},res,()=>{res.next=true;});
  return res;
 }
 const path='/?pr=143&sha=aaaaaaa&commit=375/375&flag=test';
 const response=await request(path);
 const script=response.body.match(/<script>([\s\S]+)<\/script>/)[1];
 function destination(type){
  let dest;
  const location={href:'http://127.0.0.1:5174'+path,replace:href=>{dest=new URL(href);}};
  new Function('location','performance',script)(location,{getEntriesByType:()=>[{type}]});
  return dest.pathname+dest.search;
 }
 assert.equal(destination('reload'),'/?pr=143&flag=test');
 assert.equal((await request(destination('reload'))).next,true);
 assert.equal((await request(destination('navigate'))).headers.Location,'/?flag=test&fromPR=143&rev=aaaaaaa');
});

test('auto follow is opt-in, defers during edits, retries offline and requires confirmation for a changed tip',async()=>{
 let tick,requests=0,redirect,head=A,accepted=false,prompts=0;
 const listeners={};
 const tab={
  location:{href:'http://127.0.0.1:5174/?pr=42',replace(url){redirect=url;}},
  document:{},addEventListener(key,fn){listeners[key]=fn;},removeEventListener(key){delete listeners[key];},
  confirm(){prompts++;return accepted;},
  setTimeout(fn,ms){assert.equal(ms,30000);tick=fn;},clearTimeout(){tick=null;},
  async fetch(url){
   requests++;
   assert.equal(url,'/test/head?pr=42');
   if(requests===1)throw Error('offline');
   return {ok:true,json:async()=>({revision:A,head})};
  }
 };
 watchPull('/test/',A,tab);
 tab.location.href='http://127.0.0.1:5174/?fromPR=42&rev=aaaaaaa&auto=1';
 watchPull('/test/',A,tab);
 assert.equal(tick,undefined);
 tab.location.href='http://127.0.0.1:5174/?pr=42&auto=1&worldac=exact&sha=aaaaaaa&commit=4/4#doc';
 watchPull('/test/',A,tab);
 tab.document.hidden=true;
 await tick();
 tab.document.hidden=false;
 tab.document.activeElement={isContentEditable:true};
 await tick();
 assert.equal(requests,0);
 tab.document.activeElement=null;
 await tick();
 await tick();
 assert.equal(requests,2);
 assert.equal(redirect,undefined);
 assert.equal(prompts,0);
 head=B;
 const original=tab.location.href;
 await tick();
 assert.equal(prompts,1);
 assert.equal(redirect,undefined);
 assert.equal(tab.location.href,original);
 assert.equal(tick,null);
 assert.deepEqual(listeners,{});
 // A manual reload boots a fresh watcher with the same URL.
 accepted=true;
 watchPull('/test/',A,tab);
 await tick();
 assert.equal(prompts,2);
 assert.equal(redirect,'http://127.0.0.1:5174/?pr=42&auto=1&worldac=exact#doc');
 listeners.pagehide();
 assert.equal(tick,null);
});

test('head probe verifies same origin and reports a change without switching the workspace',async()=>{
 let middleware,calls=0;
 launcherPlugin({},A,{},{revision:A,root:'.',resolvePull:async (_,pr)=>{
  calls++;assert.equal(pr,'42');return B;
 },onSwitch:()=>assert.fail()}).configureServer({middlewares:{use(fn){middleware=fn;}}});
 async function probe(site){
  const res={setHeader(){},end(data){this.data=JSON.parse(data);}};
  await middleware({method:'GET',url:'/__omnium_workspace__/head?pr=42',headers:{host:'127.0.0.1:5174','sec-fetch-site':site}},res,()=>assert.fail());
  return res;
 }
 assert.equal((await probe('cross-site')).statusCode,403);
 assert.equal(calls,0);
 assert.deepEqual((await probe('same-origin')).data,{revision:A,head:B});
 assert.equal(calls,1);
});
