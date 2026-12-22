import {questWorkStart,questWorkEnd} from './questTiming.ts';
import {questPanelInput} from './questPointer.ts';

type Poll=()=>boolean;
type Job={submit:()=>Poll|undefined;complete:()=>void};
/** Only one final AC GPU bake may be in flight on Quest. Replace stale
 * queued work, and let pointer/UI tasks run while the GPU finishes. */
export function createQuestGpuQueue(scheduleFrame:(run:()=>void)=>void){
 const queued=new Map<object,Job>(),deferred=new Set<()=>void>();
 let scheduled=false,active:{poll:Poll;complete:()=>void}|undefined;
 const schedule=()=>{if(!scheduled&&(active||queued.size)){scheduled=true;scheduleFrame(tick);}};
 function tick(){
  scheduled=false;
  if(active){
   if(!active.poll()){schedule();return;}
   const {complete}=active;active=undefined;complete();
   const callbacks=[...deferred];deferred.clear();for(const callback of callbacks)callback();
   // Give presentations a frame before starting another expensive bake.
   schedule();return;
  }
  const next=queued.entries().next();
  if(next.done)return;
  const [owner,job]=next.value;queued.delete(owner);
  const poll=job.submit();
  if(poll)active={poll,complete:job.complete};else job.complete();
  schedule();
 }
 return {
  enqueue(owner:object,job:Job){queued.set(owner,job);schedule();},
  cancel(owner:object){queued.delete(owner);},
  deferPaint(callback:()=>void){if(!active)return false;deferred.add(callback);return true;},
 };
}
const enabled=questPanelInput();
const queue=createQuestGpuQueue(run=>requestAnimationFrame(()=>setTimeout(run,0)));
export const useQuestGpuQueue=enabled;
export const deferQuestGpuPaint=(callback:()=>void)=>enabled&&queue.deferPaint(callback);
export const cancelQuestGpuBake=(owner:object)=>queue.cancel(owner);
export function enqueueQuestGpuBake(owner:object,gl:WebGL2RenderingContext,submit:()=>boolean,complete:()=>void){
 let submitted=false;
 queue.enqueue(owner,{submit(){
  const started=questWorkStart();try{submitted=submit();}finally{questWorkEnd('Final AC submit',started);}
  if(!submitted||gl.isContextLost())return;
  const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  if(!fence)return;
  gl.flush();
  return ()=>{
   const status=gl.clientWaitSync(fence,0,0);
   if(status===gl.TIMEOUT_EXPIRED&&!gl.isContextLost())return false;
   gl.deleteSync(fence);return true;
  };
 },complete(){if(submitted)complete();}});
}
