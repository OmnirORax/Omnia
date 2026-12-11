export const GIT_COMMIT = /^[a-f0-9]{40}$/;
declare const OMNIUM_COMPATIBILITY_CONTEXT: string;
declare const OMNIUM_COMPATIBLE_STATUS: string;
declare const OMNIUM_INCOMPATIBLE_STATUS: string;

const repository = 'OmnirORax/Omnia';
const api = 'https://api.github.com/repos/' + repository;
export type CompatibilityOutcome = 'compatible'|'incompatible'|'indeterminate';
type EvidenceSettings = {prefix:string;compatible:string;incompatible:string;token?:string};

/** Statuses are authoritative only for the precise pair and bundled checker fingerprint. */
export function workspaceCompatibility(settings:EvidenceSettings,fetcher:typeof fetch=fetch){
 const verified=new Map<string,number>();
 const headers={accept:'application/vnd.github+json',...(settings.token?{authorization:'Bearer '+settings.token}:{})};
 const get=async(path:string)=>{
  try{
   const response=await fetcher(api+path,{headers,signal:AbortSignal.timeout(2500)});
   return response.ok?await response.json():undefined;
  }catch{return undefined;}
 };
 const status=async(previous:string,candidate:string):Promise<CompatibilityOutcome>=>{
  const statuses=await get('/commits/'+candidate+'/statuses?per_page=100');
  if(!Array.isArray(statuses))return 'indeterminate';
  const found=statuses.find(item=>item?.context===settings.prefix+previous);
  if(found?.state!=='success'||found.creator?.login!=='github-actions[bot]')return 'indeterminate';
  const outcome=found.description===settings.compatible?'compatible':found.description===settings.incompatible?'incompatible':null;
  const runId=typeof found.target_url==='string'&&/^https:\/\/github\.com\/OmnirORax\/Omnia\/actions\/runs\/(\d+)$/i.exec(found.target_url)?.[1];
  if(!outcome||!runId)return 'indeterminate';
  const workflow=await get('/actions/runs/'+runId);
  // A manually requested exact comparison runs the current checker, not
  // historical workflow code. Bind the run title to the requested pair.
  const exactDispatch=workflow?.event==='workflow_dispatch'&&workflow.display_title==='Workspace compatibility '+previous+' -> '+candidate;
  return workflow?.path==='.github/workflows/workspace-compatibility.yml'&&workflow.conclusion==='success'
    &&(workflow.event==='workflow_dispatch'?exactDispatch:workflow.head_sha===candidate)?outcome:'indeterminate';
 };
 return {
  async compare(producer:string,reader:string):Promise<CompatibilityOutcome>{
   if(!GIT_COMMIT.test(producer)||!GIT_COMMIT.test(reader))return 'indeterminate';
   if(producer===reader)return 'compatible';
   if(!settings.prefix)return 'indeterminate';
   const key=[producer,reader].sort().join('/');
   if((verified.get(key)??0)>Date.now())return 'compatible';
   const outcomes=await Promise.all([status(producer,reader),status(reader,producer)]);
   if(outcomes.includes('incompatible'))return 'incompatible';
   if(!outcomes.includes('compatible'))return 'indeterminate';
   if(verified.size>=256)verified.clear();
   verified.set(key,Date.now()+300_000);
   return 'compatible';
  },
  async known(commit:string):Promise<boolean>{
   return GIT_COMMIT.test(commit)&&(await get('/git/commits/'+commit))?.sha===commit;
  },
 };
}

export function productionWorkspaceCompatibility(token?:string){
 return workspaceCompatibility({
  prefix:typeof OMNIUM_COMPATIBILITY_CONTEXT==='string'?OMNIUM_COMPATIBILITY_CONTEXT:'',
  compatible:typeof OMNIUM_COMPATIBLE_STATUS==='string'?OMNIUM_COMPATIBLE_STATUS:'',
  incompatible:typeof OMNIUM_INCOMPATIBLE_STATUS==='string'?OMNIUM_INCOMPATIBLE_STATUS:'',
  token,
 });
}
export type WorkspaceCompatibility = ReturnType<typeof workspaceCompatibility>;
