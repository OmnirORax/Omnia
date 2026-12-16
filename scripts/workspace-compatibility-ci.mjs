import {execFileSync,spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {compatibilityFingerprint,compatibilityStatusContext,compatibilityStatusDescription} from './workspace-version-launcher.mjs';

const [mode,directory,before,exactPrevious,exactCandidate]=process.argv.slice(2);
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const root=git('rev-parse','--show-toplevel'),head=git('rev-parse','HEAD');
const fingerprint=compatibilityFingerprint(root);
const sha=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value);
if(!directory||!['check','publish'].includes(mode))throw Error('Usage: workspace-compatibility-ci.mjs check|publish REPORT_DIRECTORY [previous-push] [exact-previous exact-candidate]');
const explicit=Boolean(exactPrevious||exactCandidate||process.env.GITHUB_EVENT_NAME==='workflow_dispatch');
if(explicit&&(!sha(exactPrevious)||!sha(exactCandidate)||exactPrevious===exactCandidate||/^0+$/.test(exactPrevious)||/^0+$/.test(exactCandidate)))throw Error('An explicit comparison requires two distinct full commit SHAs.');
const candidate=explicit?exactCandidate:head;
const dir=resolve(directory);
const valid=report=>sha(report.previous)&&(!explicit||report.previous===exactPrevious)&&report.candidate===candidate&&report.checkerFingerprint===fingerprint&&['compatible','incompatible'].includes(report.outcome)&&Array.isArray(report.directions)&&report.directions.length===2&&report.directions.some(d=>d.from===report.previous&&d.to===candidate&&Array.isArray(d.fixtures)&&d.fixtures.length>0)&&report.directions.some(d=>d.from===candidate&&d.to===report.previous&&Array.isArray(d.fixtures)&&d.fixtures.length>0)&&Array.isArray(report.reasons);
if(mode==='check'){
 mkdirSync(dir,{recursive:true});
 // Compare every merge parent and the previous push tip, without assuming
 // compatibility is transitive. Ordinary commits still have just one parent.
 const parents=git('rev-list','--parents','-n','1',candidate).split(' ').slice(1);
 if(explicit)git('cat-file','-e',candidate+'^{commit}');
 const revisions=explicit?new Set([exactPrevious]):new Set([...parents,before].filter(value=>sha(value)&&value!==candidate&&!/^0+$/.test(value)));
 for(const previous of revisions){
  try{git('cat-file','-e',previous+'^{commit}');}catch{if(explicit)throw Error('Requested revision unavailable: '+previous);console.log('Previous revision unavailable: '+previous);continue;}
  const run=spawnSync(process.execPath,['scripts/workspace-compatibility.mjs',previous,candidate],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','inherit'],maxBuffer:16*1024*1024,timeout:420000,env:{...process.env,OMNIUM_EXACT_HISTORICAL_PAIR:explicit?'1':'0'}});
  if(run.error)throw run.error;
  const report={...JSON.parse(run.stdout),checkerFingerprint:fingerprint};
  console.log(JSON.stringify(report));
  if(run.status===2&&report.outcome==='indeterminate')throw Error('Compatibility is indeterminate; no result published.');
  if(!valid(report)||report.previous!==previous||run.status!==(report.outcome==='compatible'?0:1))throw Error('Invalid compatibility result.');
  writeFileSync(join(dir,previous+'.json'),JSON.stringify(report));
 }
}else{
 const repository=process.env.GITHUB_REPOSITORY,token=process.env.GH_TOKEN;
 if(!repository||!token||!(/^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(repository)))throw Error('Missing GitHub publishing credentials.');
 for(const file of readdirSync(dir).filter(name=>/^[a-f0-9]{40}\.json$/.test(name))){
  const report=JSON.parse(readFileSync(join(dir,file),'utf8'));
  if(!valid(report)||file!==report.previous+'.json')throw Error('Invalid stored compatibility report.');
  // Both outcomes mean the comparison ran successfully. An incompatible
  // result is not a failed build; it requests a separate workspace group.
  const response=await fetch('https://api.github.com/repos/'+repository+'/statuses/'+candidate,{method:'POST',headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','content-type':'application/json'},body:JSON.stringify({state:'success',context:compatibilityStatusContext(report.previous,fingerprint),description:compatibilityStatusDescription(report.outcome),target_url:'https://github.com/'+repository+'/actions/runs/'+process.env.GITHUB_RUN_ID}),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Compatibility publication failed (HTTP '+response.status+').');
  console.log('Published '+report.previous+' -> '+candidate+': '+report.outcome);
 }
}
