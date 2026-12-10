import {execFileSync} from 'node:child_process';
import {Console} from 'node:console';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync} from 'node:fs';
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
  return execFileSync(file,args,{stdio:['ignore','pipe','pipe'],...options});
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

function snapshot(temp,name,revision,dependencies){
 const root=join(temp,name);
 mkdirSync(root);
 const archive=join(temp,name+'.tar');
 command('git',['archive','--format=tar','--output='+archive,revision]);
 command('tar',['-xf',archive,'-C',root]);
 rmSync(archive);
 const manifest=['package.json','package-lock.json'].map(file=>readFileSync(join(root,file),'utf8'));
 const installed=dependencies.find(entry=>entry.manifest.every((file,i)=>file===manifest[i]));
 const modules=join(root,'node_modules');
 if(installed)symlinkSync(installed.modules,modules,'junction');
 else{
  const cache=process.env.npm_config_cache?resolve(process.env.npm_config_cache):join(temp,'npm-cache');
  const args=['ci','--cache',cache,'--no-audit','--no-fund'];
  // npm.cmd is a shell script on Windows and cannot be executed by execFileSync.
  if(process.platform==='win32'){
   const npm=process.env.npm_execpath??join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
   command(process.execPath,[npm,...args],{cwd:root});
  }else command('npm',args,{cwd:root});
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
 const dependencies=[];
 const before=snapshot(temp,'previous',result.previous,dependencies);
 const after=snapshot(temp,'candidate',result.candidate,dependencies);
 const [older,newer]=await Promise.all([loadRevision(before,result.previous),loadRevision(after,result.candidate)]);
 for(const [from,to,producer,consumer] of [
  [result.previous,result.candidate,older,newer],
  [result.candidate,result.previous,newer,older],
 ]){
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
