// Keep the expensive field builds off the UI thread. One latest pending job
// per worker: dragging never queues an unbounded sequence of stale frames.
export function createPropagationClient(changed,failed){
 let wanted=null,preview=null,full=null,timer,fieldBuilds=0,previewBuilds=0;
 function makeWorker(kind){
  let worker,busy=false,pending=null,sentSource='',sentUniform=false,group='';
  function reset(){worker?.terminate();worker=null;busy=false;pending=null;sentSource='';sentUniform=false;group='';}
  function submit(job){
   if(kind==='full'&&busy&&group!==job.group)reset();
   if(busy){pending=job;return;}
   if(!worker){
    worker=new Worker(new URL('./bloomLabWorker.mjs',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{
     busy=false;
     if(data.error)failed(data.error);
     else{
      if(data.preview)previewBuilds+=data.builds;else fieldBuilds+=data.builds;
      if(wanted?.id===data.id){
       if(data.preview){if(full?.id!==data.id)preview=data;}else full=data;
       changed();
      }else if(kind==='preview'&&wanted&&data.sourceKey===wanted.sourceKey&&data.mode===wanted.mode&&!matches(full,wanted)){
       // Show the latest completed interactive frame while dragging, even
       // if a newer value is already queued. Never replace a current full frame.
       preview=data;changed();
      }
     }
     const next=pending;pending=null;if(next&&next.id===wanted?.id)submit(next);
    };
    worker.onerror=e=>{reset();failed(e.message||'Emission worker failed to load');};
   }
   busy=true;group=job.group;
   const {source,uniformSource,...rest}=job;
   const newSource=sentSource!==job.sourceKey;
   if(newSource){sentSource=job.sourceKey;sentUniform=false;}
   const sendUniform=!!uniformSource&&!sentUniform;if(sendUniform)sentUniform=true;
   worker.postMessage({...rest,preview:kind==='preview',source:newSource?source:undefined,uniformSource:sendUniform?uniformSource:undefined,needUniform:!!uniformSource});
  }
  return {submit,clear(){pending=null;}};
 }
 const quick=makeWorker('preview'),exact=makeWorker('full');
 const matches=(value,job)=>value?.key===job.key&&(!job.uniformSource||value.uniformField);
 return {
  update(job){
   if(job.spread<=0){wanted=null;clearTimeout(timer);quick.clear();exact.clear();return {field:null,uniformField:null,preview:false,ms:0};}
   job.group=JSON.stringify([job.sourceKey,job.mode,job.spread]);
   job.key=JSON.stringify([job.group,job.mode==='distribution'?job.intensityDistribution:0,job.mode==='distribution'?job.saturationDistribution:0]);
   job.id=JSON.stringify([job.key,!!job.uniformSource]);
   if(wanted?.id!==job.id){
    wanted=job;clearTimeout(timer);quick.clear();exact.clear();
    if(!matches(full,job)){
     quick.submit(job);
     // Tight configurable kernels are evaluated at native resolution in
     // the quick worker, so there is no redundant full-resolution job.
     if(!(job.mode==='distribution'&&job.spread<=6))timer=setTimeout(()=>{if(wanted?.id===job.id)exact.submit(job);},160);
    }
   }
   return matches(full,job)?full:matches(preview,job)?preview:
    preview&&preview.sourceKey===job.sourceKey&&preview.mode===job.mode&&(!job.uniformSource||preview.uniformField)?{...preview,preview:true,pending:true}:null;
  },
  stats(){return {fieldBuilds,previewBuilds,quality:wanted?(matches(full,wanted)?'full':matches(preview,wanted)?'preview':'pending'):'full'};}
 };
}
