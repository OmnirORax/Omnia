// Keep the last paint during input. A quiet interval also lets scrolling and
// layout notifications settle before reading any text geometry.
export const TEXT_QUIET_MS=160;
type Job=()=>void;
const jobs=new Map<Job,number>(),pointers=new Set<number>();
const events=['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture','wheel','scroll','keydown','keyup','beforeinput','compositionstart','compositionend','resize','blur'];
let timer:ReturnType<typeof setTimeout>|undefined,activity=-Infinity,users=0,composing=false,target:Window|undefined;
function listen(event:Event){
 const {type}=event,pointer=(event as PointerEvent).pointerId;
 if(type==='pointerdown')pointers.add(pointer);
 if(type==='pointerup'||type==='pointercancel'||type==='lostpointercapture')pointers.delete(pointer);
 if(type==='compositionstart')composing=true;
 if(type==='compositionend'||type==='blur')composing=false;
 if(type==='blur')pointers.clear();
 if(jobs.size||pointers.size||composing)activity=performance.now();
 arm();
}
function arm(){
 if(timer!==undefined||!jobs.size||pointers.size||composing)return;
 let first=Infinity;
 for(const when of jobs.values())first=Math.min(first,when);
 timer=setTimeout(flush,Math.max(0,Math.ceil(Math.max(first,activity+TEXT_QUIET_MS)-performance.now())));
}
function flush(){
 timer=undefined;
 const now=performance.now();
 if(!pointers.size&&!composing&&now>=activity+TEXT_QUIET_MS){
  for(const [job,when] of [...jobs]){
   if(when>now||jobs.get(job)!==when)continue;
   jobs.delete(job);job();
  }
 }
 arm();
}
export function createIdleTextWork(job:Job){
 if(users++===0&&typeof window!=='undefined'){
  target=window;
  for(const event of events)target.addEventListener(event,listen,{capture:true,passive:true});
 }
 let closed=false,immediate:ReturnType<typeof setTimeout>|undefined;
 const cancelIdle=()=>{
  jobs.delete(job);
  if(!jobs.size&&timer!==undefined){clearTimeout(timer);timer=undefined;}
 };
 const cancelImmediate=()=>{clearTimeout(immediate);immediate=undefined;};
 const cancel=()=>{cancelIdle();cancelImmediate();};
 return {
  request(waitForIdle=true){
   if(closed)return;
   if(waitForIdle){cancelImmediate();jobs.set(job,performance.now()+TEXT_QUIET_MS);arm();}
   else{
    cancelIdle();
    immediate??=setTimeout(()=>{immediate=undefined;job();},0);
   }
  },
  cancel,
  dispose(){
   if(closed)return;
   closed=true;cancel();
   if(--users)return;
   if(target)for(const event of events)target.removeEventListener(event,listen,true);
   target=undefined;pointers.clear();composing=false;activity=-Infinity;
  },
 };
}
