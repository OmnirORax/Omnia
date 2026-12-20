import * as T from 'three';
import {bindWorldSpatialViewport} from './spatialMaterialPaint.ts';
import {createXRMouseEdges,mouseMask,xrMouseButtons,type XRMouseButton} from './xrControllerMouse.ts';

type Point={x:number;y:number};
const POINTER_ID=900001;
const MAX_PANEL_EDGE=1536;

/** Experimental locally rendered world panel. No XR renderer, texture or polling
 * is allocated until the user explicitly enters a real immersive-vr session. */
export function createXRWorldPanel(renderer:T.WebGLRenderer,world:T.Scene,camera:T.PerspectiveCamera,env:{
 start:()=>void; frame:(time:number)=>void; end:()=>void; feedback:(text:string)=>void;
}){
 const canvas=renderer.domElement;
 let session:XRSession|undefined,entering=false,draw: (()=>void)|undefined;
 async function enter(){
  if(entering||session)return;
  if(!navigator.xr)throw Error('WebXR is unavailable in this browser.');
  entering=true;
  let active:XRSession|undefined;
  try{
   // Request on the original user gesture, before awaiting any other operation.
   active=await navigator.xr.requestSession('immersive-vr',{optionalFeatures:['local-floor','dom-overlay'],domOverlay:{root:document.body}});
   session=active;
   // Native DOM composition, when granted, retains the actual menus and editors.
   const nativeOverlay=!!active.domOverlayState;
   const canvasOpacity=canvas.style.opacity,canvasPointerEvents=canvas.style.pointerEvents;
   const xrScene=new T.Scene();xrScene.background=new T.Color(0x161b23);
   const xrCamera=new T.PerspectiveCamera(60,1,.05,30);
   const target=new T.WebGLRenderTarget(1,1,{depthBuffer:true});
   const geometry=new T.PlaneGeometry(1,1),material=new T.MeshBasicMaterial({map:target.texture,toneMapped:false});
   const panel=new T.Mesh(geometry,material);xrScene.add(panel);
   const cursorGeometry=new T.RingGeometry(.007,.011,24),cursorMaterial=new T.MeshBasicMaterial({color:0xffffff,depthTest:false});
   const cursor=new T.Mesh(cursorGeometry,cursorMaterial);cursor.visible=false;cursor.renderOrder=10;xrScene.add(cursor);
   const ray=new T.Raycaster(),direction=new T.Vector3(),position=new T.Vector3(),orientation=new T.Quaternion(),forward=new T.Vector3();
   let source:XRInputSource|undefined,last:Point|undefined,start:Point|undefined,button:XRMouseButton|undefined,inside=false,placed=false,disposed=false,failed=false;
   const edges=createXRMouseEdges(),modifiers={ctrlKey:false,shiftKey:false,altKey:false,metaKey:false};
   // Synthetic events do not register a native active pointer. Emulate capture
   // only for our reserved id on this canvas; real pointers keep native capture.
   const native={set:canvas.setPointerCapture,release:canvas.releasePointerCapture,has:canvas.hasPointerCapture};
   let captured=false;
   canvas.setPointerCapture=function(id){if(id===POINTER_ID)captured=true;else native.set.call(this,id);};
   canvas.releasePointerCapture=function(id){if(id===POINTER_ID)captured=false;else native.release.call(this,id);};
   canvas.hasPointerCapture=function(id){return id===POINTER_ID?captured:native.has.call(this,id);};
   const emit=(type:string,p:Point,changed=-1,buttons=button===undefined?0:mouseMask(button))=>{
    canvas.dispatchEvent(new PointerEvent(type,{pointerId:POINTER_ID,pointerType:'mouse',isPrimary:true,clientX:p.x,clientY:p.y,button:changed,buttons,bubbles:type!=='pointerenter'&&type!=='pointerleave',cancelable:true,composed:true,...modifiers}));
   };
   const clear=(keepSource=false)=>{
    if(last&&button!==undefined)emit('pointercancel',last,button,0);
    button=undefined;start=undefined;captured=false;
    if(last&&inside)emit('pointerleave',last,-1,0);
    inside=false;last=undefined;cursor.visible=false;edges.reset(keepSource?xrMouseButtons(source?.gamepad):[]);if(!keepSource)source=undefined;
   };
   const keys=(event:KeyboardEvent)=>{modifiers.ctrlKey=event.ctrlKey;modifiers.shiftKey=event.shiftKey;modifiers.altKey=event.altKey;modifiers.metaKey=event.metaKey;};
   const suspend=()=>{clear(true);Object.assign(modifiers,{ctrlKey:false,shiftKey:false,altKey:false,metaKey:false});};
   const visibility=()=>{if(active?.visibilityState!=='visible')suspend();};
   const resize=()=>{
    const rect=canvas.getBoundingClientRect(),width=Math.max(1,rect.width),height=Math.max(1,rect.height),ratio=width/height;
    const factor=Math.min(1,MAX_PANEL_EDGE/Math.max(width,height));
    const w=Math.max(1,Math.round(width*factor)),h=Math.max(1,Math.round(height*factor));
    if(target.width!==w||target.height!==h)target.setSize(w,h);
    const panelWidth=Math.min(2.8,1.65*ratio);panel.scale.set(panelWidth,panelWidth/ratio,1);
   };
   draw=()=>{
    resize();
    const previous=renderer.getRenderTarget(),enabled=renderer.xr.enabled,autoClear=renderer.autoClear;
    try{
     renderer.xr.enabled=false;renderer.autoClear=true;renderer.setRenderTarget(target);
     bindWorldSpatialViewport(target.width,target.height);
     renderer.render(world,camera);
    }finally{renderer.setRenderTarget(previous);renderer.xr.enabled=enabled;renderer.autoClear=autoClear;}
   };
   const dispose=()=>{
    if(disposed)return;disposed=true;
    clear();window.removeEventListener('keydown',keys,true);window.removeEventListener('keyup',keys,true);
    active?.removeEventListener('visibilitychange',visibility);
    canvas.setPointerCapture=native.set;canvas.releasePointerCapture=native.release;canvas.hasPointerCapture=native.has;
    if(nativeOverlay){canvas.style.opacity=canvasOpacity;canvas.style.pointerEvents=canvasPointerEvents;}
    renderer.setAnimationLoop(null);renderer.xr.enabled=false;draw=undefined;session=undefined;
    target.dispose();geometry.dispose();material.dispose();cursorGeometry.dispose();cursorMaterial.dispose();
    env.end();
    if(!failed)env.feedback(nativeOverlay?'VR: native HTML overlay granted.':'VR: this browser did not grant a native HTML overlay.');
   };
   active.addEventListener('end',dispose,{once:true});
   active.addEventListener('visibilitychange',visibility);
   if(nativeOverlay){canvas.style.opacity='0';canvas.style.pointerEvents='none';}
   window.addEventListener('keydown',keys,true);window.addEventListener('keyup',keys,true);
   canvas.focus({preventScroll:true});
   renderer.xr.enabled=true;renderer.xr.setReferenceSpaceType('local');
   try{await renderer.xr.setSession(active);}catch(error){failed=true;dispose();throw error;}
   if(disposed)return;
   env.start();
   renderer.setAnimationLoop((time,frame)=>{
    if(!frame||disposed)return;
    try{
    const space=renderer.xr.getReferenceSpace();if(!space)return;
    const viewer=frame.getViewerPose(space);if(!viewer)return;
    if(!placed){
     const pose=viewer.transform;position.set(pose.position.x,pose.position.y,pose.position.z);
     orientation.set(pose.orientation.x,pose.orientation.y,pose.orientation.z,pose.orientation.w);
     forward.set(0,0,-1).applyQuaternion(orientation);forward.y=0;if(forward.lengthSq()<.001)forward.set(0,0,-1);forward.normalize();
     panel.position.copy(position).addScaledVector(forward,2.4);panel.lookAt(position);panel.updateMatrixWorld(true);resize();placed=true;
    }
    const inputs=Array.from(frame.session.inputSources).filter(item=>item.targetRayMode==='tracked-pointer'&&String(item.gamepad?.mapping)==='xr-standard');
    if(source&&!inputs.includes(source))clear();
    const pressedSource=button===undefined?inputs.find(item=>item!==source&&xrMouseButtons(item.gamepad).length):undefined;
    if(pressedSource||!source){if(source)clear();source=pressedSource??inputs.find(item=>item.handedness==='right')??inputs[0];}
    if(source&&frame.session.visibilityState==='visible'){
     const pose=frame.getPose(source.targetRaySpace,space);
     if(pose){
      const t=pose.transform;position.set(t.position.x,t.position.y,t.position.z);orientation.set(t.orientation.x,t.orientation.y,t.orientation.z,t.orientation.w);
      direction.set(0,0,-1).applyQuaternion(orientation);ray.set(position,direction);
      panel.updateMatrixWorld(true);
      const hit=ray.intersectObject(panel,false)[0];
      if(hit?.uv){
       const rect=canvas.getBoundingClientRect();
       let p={x:Math.round(rect.left+hit.uv.x*rect.width),y:Math.round(rect.top+(1-hit.uv.y)*rect.height)};
       // Small hand tremor must not convert a stationary context click into a drag.
       if(start&&button!==undefined&&button===2&&Math.hypot(p.x-start.x,p.y-start.y)<5)p=start;
       if(!inside){inside=true;emit('pointerenter',p);}
       if(!last||last.x!==p.x||last.y!==p.y)emit('pointermove',p);
       last=p;cursor.visible=true;cursor.position.copy(hit.point).addScaledVector(direction,-.003);cursor.quaternion.copy(panel.quaternion);
       const change=edges.update(xrMouseButtons(source.gamepad));
       if(change.released!==undefined&&button!==undefined){emit('pointerup',p,change.released,0);button=undefined;captured=false;start=undefined;}
       if(change.pressed!==undefined){
        // Let native overlay controls receive their browser events without also
        // starting a world gesture underneath them.
        const overlayTarget=nativeOverlay?document.elementFromPoint(p.x,p.y):null;
        if(!overlayTarget||overlayTarget===document.body||overlayTarget===document.documentElement||canvas.parentElement?.contains(overlayTarget)){
         button=change.pressed;start=p;canvas.focus({preventScroll:true});emit('pointerdown',p,button);
         if(button===2)canvas.dispatchEvent(new MouseEvent('contextmenu',{clientX:p.x,clientY:p.y,button:2,buttons:2,bubbles:true,cancelable:true,...modifiers}));
        }
       }
      }else if(inside)clear(true);else edges.reset(xrMouseButtons(source.gamepad));
     }else if(inside)clear(true);
    }
    env.frame(time);
    renderer.render(xrScene,xrCamera);
    }catch(error){failed=true;env.feedback(error instanceof Error?error.message:String(error));void active?.end().catch(()=>{});}
   });
  }catch(error){if(active)await active.end().catch(()=>{});session=undefined;throw error;}
  finally{entering=false;}
 }
 return {get active(){return !!session&&!!draw;},get supported(){return typeof navigator.xr?.requestSession==='function';},enter,drawWorld(){draw?.();},leave(){return session?.end();}};
}
