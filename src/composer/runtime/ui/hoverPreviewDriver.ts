import {createRelativePointer} from '../../../ui/relativePointer.ts';
import type {createHoverPreview} from './hoverPreview.ts';
/** The composer and world lend their DOF sessions to the same pointer lifecycle. */
export function installHoverPreviewDriver(session:ReturnType<typeof createHoverPreview>){
  const relative=createRelativePointer(()=>session.cancel());
  let frame=0,x=0,y=0,tail=false;
  const flush=()=>{cancelAnimationFrame(frame);frame=0;session.move(x,y);};
  const move=(e:MouseEvent|PointerEvent)=>{if(!session.active()||e.buttons&&!session.relativeInput())return;if(!session.relativeInput()&&e.target instanceof Element&&e.target.closest('[data-hover-preview-disabled]')){session.cancel();return;}const point=relative.sample(e);x=point.x;y=point.y;if(!frame)frame=requestAnimationFrame(flush);};
  const consume=(e:Event)=>{e.preventDefault();e.stopImmediatePropagation();};
  const down=(e:PointerEvent)=>{tail=false;if(!session.active())return;if(e.button!==0){session.cancel();return;}if(!session.capturesPress())return;
   const point=relative.sample(e);x=point.x;y=point.y;flush();if(session.commit()){tail=true;consume(e);}};
  const after=(e:Event)=>{if(!tail)return;consume(e);if(e.type==='click')tail=false;};
  const stop=session.subscribe(()=>{cancelAnimationFrame(frame);frame=0;const input=session.relativeInput();if(input)relative.start(input.surface??document.body,input.origin);else relative.stop();});
  const cancel=()=>{cancelAnimationFrame(frame);frame=0;session.cancel();};
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&session.active()){cancel();consume(e);}};
  const stopMoves=relative.observeMove(move);window.addEventListener('pointerdown',down,true);window.addEventListener('keydown',key,true);window.addEventListener('blur',cancel);
  for(const type of ['mousedown','pointerup','mouseup','click'])window.addEventListener(type,after,true);
  return()=>{stop();cancel();relative.stop();stopMoves();window.removeEventListener('pointerdown',down,true);window.removeEventListener('keydown',key,true);window.removeEventListener('blur',cancel);for(const type of ['mousedown','pointerup','mouseup','click'])window.removeEventListener(type,after,true);};
}
