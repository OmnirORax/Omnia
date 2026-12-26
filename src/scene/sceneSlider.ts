import {beginWallpaperSliderPreview} from './documentWallpaper.ts';
import {bindOperationValueControl} from '../ui/operationValueControl.ts';
export type SceneValueBoxBinding={feedback:(message:string)=>void;loadDial:()=>Promise<typeof import('../ui/operationMathDial.tsx')>};
export type SceneNumericRow=HTMLLabelElement&{cancelValueEdit:()=>void;selectEndpoint:(index:number)=>void;valueBox?:HTMLElement};

export type SceneSliderOptions={
 preferenceId?:string;shareRetained?:boolean;integer?:boolean;format?:(n:number)=>string;preview?:(n?:number)=>void;bitmap?:boolean;parent?:HTMLElement;step?:number|(()=>number);previewInterval?:number;mixed?:()=>boolean;
};
export type SceneSliderBinding=SceneSliderOptions&{
 label:string;min:number|(()=>number);max:number|(()=>number);read:()=>number;commit:(n:number)=>void;
};
/** A visible row and an off-panel projection receive the same numeric descriptor. */
export function sceneSliderArgs(binding:SceneSliderBinding):[string,SceneSliderBinding['min'],SceneSliderBinding['max'],()=>number,(n:number)=>void,SceneSliderOptions]{
 return [binding.label,binding.min,binding.max,binding.read,binding.commit,binding];
}

export function sceneSlider(body:HTMLElement,subscriptions:(()=>void)[],attempt:(action:()=>void)=>void,numberSync:(()=>void)[],register:(input:HTMLInputElement)=>void,usesPixels:()=>boolean,box?:SceneValueBoxBinding){
 return function slider(label:string,min:number|(()=>number),max:number|(()=>number),read:()=>number,commit:(n:number)=>void,options:SceneSliderOptions={}){
    const {format=(n:number)=>String(Number(n.toPrecision(12))),preview,bitmap,parent=body,step=1,previewInterval=0,mixed,preferenceId,shareRetained,integer}=options;
    const minimum=()=>typeof min==='number'?min:min();
    const increment=()=>typeof step==='number'?step:step();
    const row=document.createElement('label') as SceneNumericRow,input=document.createElement('input'),value=box?undefined:document.createElement('output');
    row.className=box?'scene-slider scene-value-box':'scene-slider';input.type=box?'button':'range';input.min=String(minimum());input.step=String(increment());
    input.setAttribute('aria-label',label);row.append(label,input);if(value)row.append(value);parent.append(row);
    if(parent===body)register(input);
    const display=(n:number,editing=false)=>{
      const text=!editing&&mixed?.()?'Mixed':format(n);
      if(value&&value.value!==text)value.value=text;
      if(input.getAttribute('aria-valuetext')!==text)input.setAttribute('aria-valuetext',text);

    };
    let active=false,baseline=0,pending=0,lastSent=-Infinity,timer:ReturnType<typeof setTimeout>|undefined,releaseBitmap:(()=>void)|undefined;
    const maximum=()=>typeof max==='number'?max:max();
    let binding:ReturnType<typeof bindOperationValueControl>|undefined;
    const sync=()=>{input.min=String(minimum());input.step=String(increment());input.max=String(maximum());if(binding){binding.sync();return;}const n=read();if(active&&!Object.is(n,baseline))finish();if(!active){input.value=String(n);display(n);}};
    const finish=()=>{
      // The rapidly changing number is painted natively only during input.
      // Rejoin the shared glyph mask once, at the end of the interaction.
      value?.removeAttribute('data-ui-paint-owner');
      if(!active)return;
      active=false;clearTimeout(timer);timer=undefined;lastSent=-Infinity;
      releaseBitmap?.();releaseBitmap=undefined;preview?.();
    };
    const cancel=()=>{finish();sync();};
    const show=()=>{timer=undefined;if(active){lastSent=performance.now();preview?.(pending);}};
    const sample=(n:number)=>{
      if(value&&!value.hasAttribute('data-ui-paint-owner'))value.setAttribute('data-ui-paint-owner','');
      if(value)display(n,true);
      if(!preview)return;
      if(!active){baseline=read();active=true;if(bitmap&&usesPixels())releaseBitmap=beginWallpaperSliderPreview();}
      if(!previewInterval){preview(n);return;}
      pending=n;
      const delay=previewInterval-(performance.now()-lastSent);
      if(timer===undefined){if(delay<=0)show();else timer=setTimeout(show,delay);}
    };
    const apply=(n:number)=>attempt(()=>{try{finish();if(!input.disabled&&(n!==read()||mixed?.()))commit(n);}finally{sync();}});
    if(box){
      binding=bindOperationValueControl(input,{label,min,max,step,preferenceId,shareRetained,integer:integer??(Number.isInteger(increment())&&Number.isInteger(minimum())),read,format,mixed,range:row,...box,preview:n=>n===undefined?finish():sample(n),commit:apply});
      row.valueBox=binding.element;
      row.cancelValueEdit=()=>{binding?.cancel();finish();sync();};
      subscriptions.push(()=>{binding?.();finish();});
    }else{
      input.oninput=()=>sample(input.valueAsNumber);
      input.onchange=()=>apply(input.valueAsNumber);
      input.onpointercancel=input.onblur=cancel;
      input.onpointerup=()=>setTimeout(cancel,0);
      row.cancelValueEdit=cancel;
      subscriptions.push(finish);
    }
    row.selectEndpoint=index=>{if(input.disabled)return;row.cancelValueEdit();apply(index===0?minimum():maximum());};
    numberSync.push(sync);
    return row;
  }
}

