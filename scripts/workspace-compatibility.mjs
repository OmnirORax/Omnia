import {execFileSync} from 'node:child_process';
import {Console} from 'node:console';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {loadRevision} from './workspace-compatibility/fixtures.mjs';
import {checkDirection,errorMessage} from './workspace-compatibility/round-trip.mjs';

// node scripts/workspace-compatibility.mjs [previous [candidate]]
// Omitted revisions mean the candidate's first parent and HEAD. Run in the
// target Git checkout. Stdout is one JSON result, with exit codes 0/1/2 for
// compatible/incompatible/indeterminate respectively.
function command(file,args,options={}){
 try{
  return execFileSync(file,args,{stdio:['ignore','pipe','pipe'],timeout:180000,...options});
 }catch(error){
  const detail=error.stderr?.toString().trim().split('\n').at(-1);
  throw Error(detail?`${file} ${args[0]}: ${detail}`:errorMessage(error));
 }
}

function commit(ref){
 try{
  return command('git',['rev-parse','--verify','--end-of-options',ref+'^{commit}']).toString().trim();
 }catch(error){
  throw Error(`Could not resolve revision ${ref}. ${errorMessage(error)}`);
 }
}

// A matching installed lock lets historical validators reuse the checkout's
// dependencies without network access or a second installation.
function checkoutDependencies(){
 try{
  const root=command('git',['rev-parse','--show-toplevel']).toString().trim();
  const manifest=['package.json','package-lock.json'].map(file=>readFileSync(join(root,file),'utf8'));
  const modules=join(root,'node_modules');
  const expected=JSON.parse(manifest[1]).packages,installed=JSON.parse(readFileSync(join(modules,'.package-lock.json'),'utf8')).packages;
  if(!expected||!installed||!Object.keys(installed).length)return [];
  for(const [path,pkg] of Object.entries(expected)){
   if(!path)continue;
   const actual=installed[path];
   if(!actual){if(pkg.optional)continue;return [];}
   if(actual.version!==pkg.version||actual.integrity!==pkg.integrity||actual.resolved!==pkg.resolved||!existsSync(join(root,path,'package.json')))return [];
  }
  for(const path of Object.keys(installed))if(path&&!Object.hasOwn(expected,path))return [];
  return [{manifest,modules}];
 }catch{return [];}
}
function snapshot(temp,name,revision,dependencies){
 const root=join(temp,name);
 mkdirSync(root);
 const archive=join(temp,name+'.tar');
 console.error('Preparing '+name+' '+revision.slice(0,7));
 // Validators and their fixtures need source, not historical artwork or /reuse.
 command('git',['archive','--format=tar','--output='+archive,revision,'src','tests','package.json','package-lock.json']);
 command('tar',['-xf',archive,'-C',root]);
 rmSync(archive);
 const manifest=['package.json','package-lock.json'].map(file=>readFileSync(join(root,file),'utf8'));
 const installed=dependencies.find(entry=>entry.manifest.every((file,i)=>file===manifest[i]));
 const modules=join(root,'node_modules');
 if(installed){
  symlinkSync(installed.modules,modules,'junction');
  console.error('Reusing matching installed dependencies.');
 }else{
  console.error('Installing dependencies for '+name+' (different or missing lock).');
  const cache=process.env.npm_config_cache?resolve(process.env.npm_config_cache):join(temp,'npm-cache');
  const args=['ci','--cache',cache,'--no-audit','--no-fund'];
  // npm.cmd is a shell script on Windows and cannot be executed by execFileSync.
  if(process.platform==='win32'){
   const npm=process.env.npm_execpath??join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
   command(process.execPath,[npm,...args],{cwd:root,stdio:['ignore','ignore','inherit']});
  }else command('npm',args,{cwd:root,stdio:['ignore','ignore','inherit']});
  dependencies.push({manifest,modules});
 }
 return root;
}

const result={previous:null,candidate:null,outcome:'indeterminate',directions:[],reasons:[]};
// Keep logs from either revision out of the launcher's JSON stream.
globalThis.console=new Console(process.stderr);
let temp;
try{
 const [previous,candidate='HEAD',...extra]=process.argv.slice(2);
 if(extra.length)throw Error('Usage: node scripts/workspace-compatibility.mjs [previous [candidate]]');
 result.candidate=commit(candidate);
 result.previous=commit(previous??result.candidate+'^1');
 temp=mkdtempSync(join(tmpdir(),'omnium-workspace-compatibility-'));
 const dependencies=checkoutDependencies();
 const before=snapshot(temp,'previous',result.previous,dependencies);
 const after=snapshot(temp,'candidate',result.candidate,dependencies);
 console.error('Loading historical validators and fixtures.');
 console.error('Loading previous revision fixtures.');
 const older=await loadRevision(before,result.previous,{allowDuplicateFixtureIds:true});
 console.error(`Loaded ${older.fixtures.length} previous fixtures.`);
 console.error('Loading candidate revision fixtures.');
 const newer=await loadRevision(after,result.candidate,{allowDuplicateFixtureIds:process.env.OMNIUM_EXACT_HISTORICAL_PAIR==='1'});
 console.error(`Loaded ${newer.fixtures.length} candidate fixtures.`);
 for(const [from,to,producer,consumer] of [
  [result.previous,result.candidate,older,newer],
  [result.candidate,result.previous,newer,older],
 ]){
  console.error('Testing '+from.slice(0,7)+' -> '+to.slice(0,7));
  const {fixtures,reasons}=checkDirection(producer,consumer);
  result.directions.push({from,to,fixtures});
  result.reasons.push(...reasons.map(reason=>({from,to,...reason})));
 }
 result.outcome=result.reasons.some(reason=>reason.kind!=='fixture_error')?'incompatible':
  result.reasons.length?'indeterminate':'compatible';
}catch(error){
 result.reasons.push({kind:'setup_error',message:errorMessage(error)});
}finally{
 if(temp)rmSync(temp,{recursive:true,force:true});
}
process.stdout.write(JSON.stringify(result,null,2)+'\n');
process.exitCode={compatible:0,incompatible:1,indeterminate:2}[result.outcome];
