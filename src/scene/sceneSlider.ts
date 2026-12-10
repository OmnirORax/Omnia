import {beginWallpaperSliderPreview} from './documentWallpaper.ts';

export function sceneSlider(body:HTMLElement,subscriptions:(()=>void)[],attempt:(action:()=>void)=>void,numberSync:(()=>void)[],register:(input:HTMLInputElement)=>void,usesPixels:()=>boolean){
 return function slider(label:string,min:number,max:number|(()=>number),read:()=>number,commit:(n:number)=>void,options:{
    format?:(n:number)=>string;preview?:(n?:number)=>void;bitmap?:boolean;parent?:HTMLElement;step?:number;previewInterval?:number;
  }={}){
    const {format=(n:number)=>String(n),preview,bitmap,parent=body,step=1,previewInterval=110}=options;
    const row=document.createElement('label'),input=document.createElement('input'),value=document.createElement('output');
    row.className='scene-slider';input.type='range';input.min=String(min);input.step=String(step);
    input.setAttribute('aria-label',label);row.append(label,input,value);parent.append(row);
    if(parent===body)register(input);
    const display=(n:number)=>{
      const text=format(n);
      if(value.value!==text)value.value=text;
      if(input.getAttribute('aria-valuetext')!==text)input.setAttribute('aria-valuetext',text);
    };
    let active=false,baseline=0,pending=0,lastSent=-Infinity,timer:ReturnType<typeof setTimeout>|undefined,releaseBitmap:(()=>void)|undefined;
    const sync=()=>{const n=read();if(active&&!Object.is(n,baseline))finish();if(!active){input.max=String(typeof max==='number'?max:max());input.value=String(n);display(n);}};
    const finish=()=>{
      // The rapidly changing number is painted natively only during input.
      // Rejoin the shared glyph mask once, at the end of the interaction.
      value.removeAttribute('data-ui-paint-owner');
      if(!active)return;
      active=false;clearTimeout(timer);timer=undefined;lastSent=-Infinity;
      releaseBitmap?.();releaseBitmap=undefined;preview?.();
    };
    const cancel=()=>{finish();sync();};
    function show(){timer=undefined;if(active){lastSent=performance.now();preview?.(pending);}}
    input.oninput=()=>{
      if(!value.hasAttribute('data-ui-paint-owner'))value.setAttribute('data-ui-paint-owner','');
      pending=input.valueAsNumber;display(pending);
      if(!preview)return;
      if(!active){baseline=read();active=true;if(bitmap&&usesPixels())releaseBitmap=beginWallpaperSliderPreview();}
      const delay=previewInterval-(performance.now()-lastSent);
      if(timer===undefined){if(delay<=0)show();else timer=setTimeout(show,delay);}
    };
    input.onchange=()=>attempt(()=>{const n=input.valueAsNumber;try{finish();if(n!==read())commit(n);}finally{sync();}});
    input.onpointercancel=input.onblur=cancel;
    input.onpointerup=()=>setTimeout(cancel,0);
    subscriptions.push(finish);numberSync.push(sync);
    return row;
  }
}
