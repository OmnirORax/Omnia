import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,symlink,link,readFile,realpath} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {inspectLocalRepository,localRepositoryGrants,localRepositoryTools} from '../scripts/codex-local-repository.mjs';

async function fixture(t){
 const temp=await mkdtemp(join(tmpdir(),'omnia-repo-test-')),root=join(temp,'repo');
 t.after(()=>rm(temp,{recursive:true,force:true}));
 await mkdir(root);await mkdir(join(root,'src'));
 const git=(...args)=>execFileSync('git',['-C',root,...args],{stdio:'ignore'});
 git('init','-q');
 await writeFile(join(root,'package.json'),'{"name":"fixture"}\n');
 await writeFile(join(root,'src','main.ts'),'first\nsecond\nthird\n');
 await writeFile(join(root,'.env'),'secret=private\n');
 await writeFile(join(root,'untracked.txt'),'not tracked');
 await writeFile(join(temp,'outside.txt'),'outside secret');
 git('add','package.json','src/main.ts','.env');
 // A dirty tracked file is the local working copy, not the staged blob.
 await writeFile(join(root,'src','main.ts'),'first\nupdated\nthird\n');
 return {temp,root,git};
}

test('only an absolute Git root can be explicitly connected; grants bind identity and expire',async t=>{
 const {root,temp}=await fixture(t);let now=100;
 const grants=localRepositoryGrants(()=>now),profile={clientId:'client',subject:'sub'},doc=[1,2,3,4];
 const connected=await grants.connect(root,1,profile,doc);
 assert.equal(connected.path,await realpath(root));
 for(const path of [temp,join(root,'src'),'relative'])await assert.rejects(inspectLocalRepository(path));
 assert.equal(grants.resolve(connected.id,1,profile,doc).root,connected.path);
 assert.throws(()=>grants.resolve(connected.id,2,profile,doc));
 assert.throws(()=>grants.resolve(connected.id,1,{...profile,subject:'other'},doc));
 assert.throws(()=>grants.resolve(connected.id,1,profile,[0,0,0,0]));
 grants.disconnect(connected.id,2,profile,doc);assert.ok(grants.resolve(connected.id,1,profile,doc));
 grants.disconnect(connected.id,1,profile,doc);assert.throws(()=>grants.resolve(connected.id,1,profile,doc));
 const renewed=await grants.connect(root,1,profile,doc);
 now+=3600001;assert.throws(()=>grants.resolve(renewed.id,1,profile,doc),/expired/);
});
test('repository list and read expose tracked current text only; no traversal or secret dotfiles',async t=>{
 const {root,temp}=await fixture(t);
 const tools=localRepositoryTools(await inspectLocalRepository(root));
 assert.deepEqual(await tools('omnia_list_repository',{prefix:'',offset:0}),{paths:['package.json','src/main.ts'],total:2,next_offset:null});
 assert.deepEqual((await tools('omnia_list_repository',{prefix:'src/',offset:0})).paths,['src/main.ts']);
 assert.equal((await tools('omnia_read_repository_file',{path:'src/main.ts',start_line:2,line_count:1})).text,'updated');
 for(const path of ['untracked.txt','.env','../outside.txt',join(temp,'outside.txt'),'.git/config','src/main.ts:secret','src\\main.ts'])assert.ok((await tools('omnia_read_repository_file',{path,start_line:1,line_count:5})).error,path);
 assert.ok((await tools('run_command',{command:'git status'})).error);
 assert.equal(await readFile(join(root,'src','main.ts'),'utf8'),'first\nupdated\nthird\n');
});
test('tracked entries replaced by links or external directory aliases are not followed',async t=>{
 const {root,temp}=await fixture(t);
 const scope=await inspectLocalRepository(root);
 const tools=localRepositoryTools(scope);
 await rm(join(root,'src','main.ts'));
 await link(join(temp,'outside.txt'),join(root,'src','main.ts'));
 assert.ok((await tools('omnia_read_repository_file',{path:'src/main.ts',start_line:1,line_count:5})).error);
 await rm(join(root,'src'),{recursive:true});
 // Junctions work on Windows without requiring symlink administrator privilege.
 await mkdir(join(temp,'external'));await writeFile(join(temp,'external','main.ts'),'outside');
 await symlink(join(temp,'external'),join(root,'src'),process.platform==='win32'?'junction':'dir');
 assert.ok((await tools('omnia_read_repository_file',{path:'src/main.ts',start_line:1,line_count:5})).error);
});
test('tool call count is bounded and cancellation stops further reads',async t=>{
 const {root}=await fixture(t);const controller=new AbortController();
 const scope=await inspectLocalRepository(root);
 const tools=localRepositoryTools(scope,controller.signal);
 for(let i=0;i<32;i++)assert.equal((await tools('omnia_list_repository',{prefix:'',offset:0})).total,2);
 assert.match((await tools('omnia_list_repository',{prefix:'',offset:0})).error,/budget/);
 const fresh=localRepositoryTools(scope,controller.signal);
 controller.abort();await assert.rejects(fresh('omnia_list_repository',{prefix:'',offset:0}),/abort/i);
});

test('multi-file proposal stays read-only until approval and rejects stale batches',async t=>{
 const {root}=await fixture(t);
 const {applyLocalEdits}=await import('../scripts/codex-local-repository.mjs');
 const scope=await inspectLocalRepository(root);
 let proposal;
 const tools=localRepositoryTools(scope,undefined,files=>{proposal=files;});
 const result=await tools('omnia_propose_repository_edit',{edits:[
  {path:'package.json',before:'fixture',after:'reviewed'},
  {path:'src/main.ts',before:'updated',after:'approved'}
 ]});
 assert.equal(result.prepared,true);
 assert.match(await readFile(join(root,'package.json'),'utf8'),/fixture/);
 await writeFile(join(root,'src','main.ts'),'stale\n');
 await assert.rejects(applyLocalEdits(scope,proposal),/Could not apply/);
 assert.match(await readFile(join(root,'package.json'),'utf8'),/fixture/);
 await writeFile(join(root,'src','main.ts'),'first\nupdated\nthird\n');
 await applyLocalEdits(scope,proposal);
 assert.match(await readFile(join(root,'package.json'),'utf8'),/reviewed/);
 assert.equal(await readFile(join(root,'src','main.ts'),'utf8'),'first\napproved\nthird\n');
});

test('multi-file approval can create a new nested file without overwriting collisions',async t=>{
 const {root}=await fixture(t);
 const {applyLocalEdits}=await import('../scripts/codex-local-repository.mjs');
 const scope=await inspectLocalRepository(root);let proposal;
 const tools=localRepositoryTools(scope,undefined,files=>{proposal=files;});
 const result=await tools('omnia_propose_repository_edit',{edits:[
  {path:'package.json',before:'fixture',after:'reviewed'},
  {path:'src/generated.ts',before:'',after:'export const answer = 42;\n'}
 ]});
 assert.equal(result.prepared,true);
 assert.equal(await readFile(join(root,'src','generated.ts'),'utf8').catch(()=>null),null);
 assert.equal(proposal[1].created,true);
 // A file appearing after review invalidates the entire batch, leaving the
 // existing-file edit untouched.
 await writeFile(join(root,'src','generated.ts'),'user data\n');
 await assert.rejects(applyLocalEdits(scope,proposal),/Could not apply/);
 assert.match(await readFile(join(root,'package.json'),'utf8'),/fixture/);
 await rm(join(root,'src','generated.ts'));
 await applyLocalEdits(scope,proposal);
 assert.match(await readFile(join(root,'package.json'),'utf8'),/reviewed/);
 assert.equal(await readFile(join(root,'src','generated.ts'),'utf8'),'export const answer = 42;\n');
 // Approved new files remain readable and editable in later turns without git add.
 const followup=localRepositoryTools(scope);
 assert.ok((await followup('omnia_list_repository',{prefix:'src/',offset:0})).paths.includes('src/generated.ts'));
 assert.equal((await followup('omnia_read_repository_file',{path:'src/generated.ts'})).text,'export const answer = 42;\n');
 let second;
 const next=localRepositoryTools(scope,undefined,files=>{second=files;});
 assert.equal((await next('omnia_propose_repository_edit',{edits:[{path:'src/generated.ts',before:'42',after:'43'}]})).prepared,true);
 await applyLocalEdits(scope,second);
 assert.equal(await readFile(join(root,'src','generated.ts'),'utf8'),'export const answer = 43;\n');
 // A fresh repository scope (as after disconnect/reconnect or an account switch)
 // discovers approved untracked files from per-worktree Git metadata.
 const grants=localRepositoryGrants(),profile={clientId:'client',subject:'sub'},document=[1,2,3,4];
 const firstAccount=await grants.connect(root,1,profile,document);
 grants.disconnect(firstAccount.id,1,profile,document);
 const secondAccount=await grants.connect(root,2,{clientId:'other-client',subject:'other-subject'},[4,3,2,1]);
 const reconnected=grants.resolve(secondAccount.id,2,{clientId:'other-client',subject:'other-subject'},[4,3,2,1]);
 const afterReconnect=localRepositoryTools(reconnected);
 assert.ok((await afterReconnect('omnia_list_repository',{prefix:'src/',offset:0})).paths.includes('src/generated.ts'));
 assert.equal((await afterReconnect('omnia_read_repository_file',{path:'src/generated.ts'})).text,'export const answer = 43;\n');
 let afterReconnectProposal;
 const editing=localRepositoryTools(reconnected,undefined,files=>{afterReconnectProposal=files;});
 assert.equal((await editing('omnia_propose_repository_edit',{edits:[{path:'src/generated.ts',before:'43',after:'44'}]})).prepared,true);
 await applyLocalEdits(reconnected,afterReconnectProposal);
 const restarted=localRepositoryTools(await inspectLocalRepository(root));
 assert.equal((await restarted('omnia_read_repository_file',{path:'src/generated.ts'})).text,'export const answer = 44;\n');
});

test('new-file proposals reject missing parents, traversal, reserved files and existing targets',async t=>{
 const {root}=await fixture(t);const scope=await inspectLocalRepository(root);
 const tools=localRepositoryTools(scope);
 for(const path of ['missing/file.ts','../outside.ts','.env','src/main.ts','src\\\\escape.ts']){
  const result=await tools('omnia_propose_repository_edit',{edits:[{path,before:'',after:'new content'}]});
  assert.ok(result.error,path);
 }
});

test('read defaults and pending review return exact text without writing',async t=>{
 const {root}=await fixture(t);
 const scope=await inspectLocalRepository(root);
 await writeFile(join(root,'src','main.ts'),'first\r\nupdated 😀\r\nthird\r\n');
 let pending;
 const tools=localRepositoryTools(scope,undefined,files=>{pending=files;},()=>pending);
 assert.match((await tools('omnia_read_repository_file',{path:'src/main.ts'})).text,/updated 😀/);
 assert.match((await tools('omnia_read_repository_file',{path:'src/main.ts',line_count:201})).error,/200/);
 assert.ok((await tools('omnia_read_pending_edit',{path:''})).error);
 assert.equal((await tools('omnia_propose_repository_edit',{edits:[{path:'src/main.ts',before:'updated 😀\nthird',after:'reviewed 😀\nthird'}]})).prepared,true);
 assert.deepEqual(await tools('omnia_read_pending_edit',{path:'src/main.ts'}),{path:'src/main.ts',before:'updated 😀\r\nthird',after:'reviewed 😀\r\nthird'});
 assert.equal(await readFile(join(root,'src','main.ts'),'utf8'),'first\r\nupdated 😀\r\nthird\r\n');
});

test('a removed approved file does not prevent repository access after reconnect',async t=>{
 const {root}=await fixture(t);
 const {applyLocalEdits}=await import('../scripts/codex-local-repository.mjs');
 const scope=await inspectLocalRepository(root);let proposal;
 const tools=localRepositoryTools(scope,undefined,files=>{proposal=files;});
 assert.equal((await tools('omnia_propose_repository_edit',{edits:[
  {path:'src/removed.ts',before:'',after:'removed\n'},
  {path:'src/unreadable.ts',before:'',after:'text\n'},
  {path:'src/retained.ts',before:'',after:'retained\n'}
 ]})).prepared,true);
 await applyLocalEdits(scope,proposal);
 await rm(join(root,'src','removed.ts'));
 await writeFile(join(root,'src','unreadable.ts'),Buffer.from([0xff]));
 const reconnected=await inspectLocalRepository(root);let edit;
 const fresh=localRepositoryTools(reconnected,undefined,files=>{edit=files;});
 assert.deepEqual((await fresh('omnia_list_repository',{prefix:'src/',offset:0})).paths,['src/main.ts','src/retained.ts']);
 assert.equal((await fresh('omnia_read_repository_file',{path:'src/main.ts'})).text,'first\nupdated\nthird\n');
 assert.equal((await fresh('omnia_read_repository_file',{path:'src/retained.ts'})).text,'retained\n');
 assert.equal((await fresh('omnia_propose_repository_edit',{edits:[{path:'src/retained.ts',before:'retained',after:'edited'}]})).prepared,true);
 await applyLocalEdits(reconnected,edit);
 assert.equal(await readFile(join(root,'src','retained.ts'),'utf8'),'edited\n');
 assert.ok((await fresh('omnia_read_repository_file',{path:'untracked.txt'})).error);
});
