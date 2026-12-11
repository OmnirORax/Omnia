type DraftChoice='remote'|'local';
type DraftSync={load:(choice:DraftChoice)=>Promise<void>;save:()=>Promise<void>};
export function createLocalDraftActions(sync:DraftSync,update:(connecting:boolean,error?:string)=>void,fetcher:typeof fetch=fetch){
 let busy=false;
 return {
  busy:()=>busy,
  async run(choice:DraftChoice){
   if(busy)return;
   busy=true;
   update(true);
   let failure;
   try{
    const response=await fetcher('/api/draft/sign-in',{method:'POST',headers:{'x-omnium-draft-intent':choice},
     redirect:'error',signal:AbortSignal.timeout(220000)});
    if(!response.ok){
     const result=await response.json().catch(()=>null);
     throw Error(result?.error??'Shared Draft sign-in failed.');
    }
    await sync.load(choice);
    if(choice==='local')await sync.save();
   }catch(error){failure=error instanceof Error?error.message:'Shared Draft is unavailable.';}
   finally{busy=false;update(false,failure);}
  },
 };
}
