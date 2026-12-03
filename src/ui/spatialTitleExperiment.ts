import {useDocumentWallpaper} from '../scene/documentWallpaper.ts';
import type {ResolvedPaint} from '../properties/visual.ts';

type NativeCanvas = HTMLCanvasElement & {requestPaint?:()=>void};
type NativeContext = CanvasRenderingContext2D & {
  drawElementImage?: (element:HTMLElement,x:number,y:number,width:number,height:number)=>DOMMatrix;
};
type NativePaintEvent = Event & {changedElements?:Element[]};

/** The title is an owned, text-only paint layer. The panel and its controls stay native. */
export function spatialTitleExperiment(root:HTMLElement,paint:()=>ResolvedPaint){
  const title=root.querySelector<HTMLElement>(':scope > header > span');
  const canvas=document.createElement('canvas') as NativeCanvas;
  const ctx=canvas.getContext('2d') as NativeContext|null;
  const cache=document.createElement('canvas');
  const cached=cache.getContext('2d');
  if(!title||!ctx?.drawElementImage||!canvas.requestPaint||!cached)return;
  const options=new URLSearchParams(location.search);
  const nativeOnly=options.get('spatial-title')==='native';
  const manualValue=nativeOnly?null:options.get('spatial-title-manual');
  const manual=manualValue&&/^#[\da-f]{6}$/i.test(manualValue)?manualValue:undefined;
  const fieldHost=document.createElement('span');
  let field:HTMLImageElement|undefined,url='',placement='',closed=false;
  let frame=0,dirty=true,captures=0,composites=0,captureMs=0,compositeMs=0;
  let subscription='',enabled=false;
  const maxEdge=2048;
  canvas.style.cssText='display:block;flex:none;pointer-events:none';
  canvas.setAttribute('content','drawable');
  canvas.setAttribute('layoutsubtree','');
  function report(){
    canvas.dataset.spatialMetrics=JSON.stringify({captures,composites,captureMs,compositeMs});
  }
  function position(){
    const rect=canvas.getBoundingClientRect();
    const [width,height]=getComputedStyle(document.documentElement).getPropertyValue('--scene-text-frame-size').trim().split(/\s+/).map(parseFloat);
    return {x:rect.left,y:rect.top,width:width||innerWidth,height:height||innerHeight};
  }
  function compose(){
    if(!enabled||!ctx||!captures)return;
    const pos=field?position():undefined;
    const key=JSON.stringify([pos,url,manual]);
    if(key===placement&&!dirty)return;
    const start=performance.now();
    placement=key;dirty=false;
    const {width,height}=canvas;
    ctx.clearRect(0,0,width,height);
    ctx.drawImage(cache,0,0);
    if(manual||field){
      ctx.globalCompositeOperation='source-in';
      if(manual){ctx.fillStyle=manual;ctx.fillRect(0,0,width,height);}
      else if(field&&pos){
        const cssWidth=parseFloat(canvas.style.width),cssHeight=parseFloat(canvas.style.height);
        const sx=field.naturalWidth/pos.width,sy=field.naturalHeight/pos.height;
        // A single draw covers the destination, including transparencies at
        // viewport edges. Canvas clips the source and destination together.
        ctx.drawImage(field,pos.x*sx,pos.y*sy,cssWidth*sx,cssHeight*sy,0,0,width,height);
      }
      ctx.globalCompositeOperation='source-over';
    }
    composites++;compositeMs+=performance.now()-start;report();
  }
  function schedule(){
    if(!enabled||frame)return;
    frame=requestAnimationFrame(()=>{frame=0;compose();});
  }
  function onPaint(event:Event){
    if(!enabled||!ctx||!cached||!title)return;
    const changed=(event as NativePaintEvent).changedElements;
    if(captures&&changed&&!changed.includes(title))return;
    const start=performance.now();
    const {width:w,height:h}=title.getBoundingClientRect();
    if(!w||!h)return;
    const ratio=Math.min(devicePixelRatio,2,maxEdge/Math.max(w,h));
    const width=Math.ceil(w*ratio),height=Math.ceil(h*ratio);
    if(canvas.width!==width||canvas.height!==height){
      canvas.width=cache.width=width;
      canvas.height=cache.height=height;
      canvas.style.width=`${w}px`;
      canvas.style.height=`${h}px`;
    }
    try{
      ctx.clearRect(0,0,width,height);
      ctx.drawElementImage!(title,0,0,width,height);
      cached.clearRect(0,0,width,height);
      cached.drawImage(canvas,0,0);
      captures++;captureMs+=performance.now()-start;dirty=true;compose();
    }catch{stop();}
  }
  function updateField(){
    queueMicrotask(()=>{
      if(closed||!enabled)return;
      const next=fieldHost.style.getPropertyValue('--document-image-frame').match(/^url\("(.*)"\)$/)?.[1]??'';
      if(next===url)return;
      url=next;
      if(!url){field=undefined;dirty=true;schedule();return;}
      const image=new Image();image.src=url;
      void image.decode().then(()=>{
        if(closed||!enabled||next!==url)return;
        field=image;dirty=true;schedule();
      }).catch(()=>{});
    });
  }
  const motion=new MutationObserver(schedule);
  const fields=new MutationObserver(updateField);
  fields.observe(fieldHost,{attributes:true});
  const resize=new ResizeObserver(schedule);
  function detach(){
    if(!enabled)return;
    enabled=false;
    cancelAnimationFrame(frame);frame=0;
    canvas.removeEventListener('paint',onPaint);
    canvas.replaceWith(title!);
    title!.removeAttribute('drawable');
    field=undefined;url='';subscription='';captures=0;placement='';
    useDocumentWallpaper(fieldHost);
  }
  function update(){
    if(closed||!title)return;
    const resolved=paint(),palette=resolved.palette;
    // A native snapshot flattens shadows into the title. Keep its existing glow path
    // until fill and glow can be captured independently.
    if(!nativeOnly&&((resolved.glow??0)>0||(!manual&&(!palette||palette.debugPattern)))){
      detach();
      return;
    }
    if(!enabled){
      enabled=true;
      const {width,height}=title.getBoundingClientRect();
      canvas.style.width=`${width}px`;canvas.style.height=`${height}px`;
      title.replaceWith(canvas);
      title.setAttribute('drawable','');
      canvas.append(title);
      canvas.addEventListener('paint',onPaint);
      canvas.requestPaint!();
    }
    if(nativeOnly||manual||!palette)return;
    // Use the screen-aligned base field. Text-centered motifs depend on different geometry.
    const base=palette.centerImagePixels||palette.pixelMotifs
      ?{...palette,centerImagePixels:false,pixelMotifs:undefined,scale:1}:palette;
    const key=JSON.stringify(base);
    if(key===subscription)return;
    subscription=key;useDocumentWallpaper(fieldHost,base,updateField,'spatial-fill');
  }
  function stop(){
    closed=true;detach();motion.disconnect();fields.disconnect();resize.disconnect();
    window.removeEventListener('resize',schedule);window.removeEventListener('scroll',schedule,true);
  }
  motion.observe(root,{attributes:true,attributeFilter:['style']});
  resize.observe(root);
  window.addEventListener('resize',schedule);
  window.addEventListener('scroll',schedule,true);
  update();
  return {update,stop};
}
