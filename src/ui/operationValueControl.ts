import {clearMathCursorReadout} from './mathCursorReadout.ts';
import {registerValueDrag,cancelValueDrag,sliderMetric} from './valueDrag.ts';
import {createOperationNumber,type OperationNumber,type ConfirmedMathValue} from './operationNumber.ts';
import {popupControlTarget} from '../composer/runtime/ui/popupPlacement.ts';
import {confirmWindowWithin} from './windowDismissal.ts';
let closeActive:(()=>void)|undefined;
type ValueBoxOptions={deferTextPreview?:boolean;preferenceId?:string;shareRetained?:boolean;label:string;min:number|(()=>number);max:number|(()=>number);integer?:boolean;step:number|(()=>number);read:()=>number;preview:(n?:number)=>void;commit:(n:number,expression?:string)=>void;feedback:(message:string)=>void;loadDial:()=>Promise<typeof import('./operationMathDial.tsx')>;range?:HTMLElement;format?:(n:number)=>string;mixed?:()=>boolean};
type RetainedValue={configuration:ConfirmedMathValue;snap?:number;min:number;max:number;maximum:number};
// Only explicitly shared numerical owners retain the dial session across projections.
const sharedRetainedValues=new Map<string,RetainedValue>();
/** Display the same numeric owner as a compact button-fill range; no separate gesture or value. */
function rangeProjection(input:HTMLInputElement,row:HTMLElement){
 const wrapper=document.createElement('span'),indicator=document.createElement('span'),fill=document.createElement('span');
 wrapper.className='value-range-box';indicator.className='value-range-indicator';fill.className='value-range-fill';
 indicator.setAttribute('aria-hidden','true');
 row.append(wrapper);wrapper.append(input,indicator);indicator.append(fill);
 let last=-1;
 return {element:wrapper,display(fraction:number,mixed=false){
  fill.style.opacity=mixed?'0':'1';
  if(fraction!==last){last=fraction;fill.style.transform=`scaleX(${fraction})`;}
 }};
}
/** A value box lends one scratch parameter to shared sliding and dial configuration. */
export function bindOperationValueControl(button:HTMLInputElement,options:ValueBoxOptions){
 type Session={number:OperationNumber;baseline:number;maximum:number;mixed:boolean;sliding:boolean;checkpointed?:boolean;subdivided?:boolean;expression?:string;panel?:HTMLElement;unmount?:()=>void;epoch:number;scrub?:ReturnType<OperationNumber['scrub']>;resume?:(accept?:boolean)=>void};
 let session:Session|undefined,disposed=false,committing=false,retained:RetainedValue|undefined;
 const retainedId=options.shareRetained?options.preferenceId:undefined;
 const minimum=()=>typeof options.min==='number'?options.min:options.min();
 const increment=()=>typeof options.step==='number'?options.step:options.step();
 const maximum=()=>typeof options.max==='number'?options.max:options.max();
 const projection=options.range?rangeProjection(button,options.range):undefined;
 if(projection)button.setAttribute('aria-keyshortcuts','Q W E R S D A');
 const display=(n:number,editing=false)=>{
  const mixed=!editing&&options.mixed?.()===true;
  const metric=sliderMetric(button,n,session?.number.min??minimum(),session?.number.max??maximum());
  const display=options.format?.(n)??String(n);
  const formatted=mixed?'Mixed':metric?.text??display.replace(/^-?\d+\.\d{4,}$/,text=>String(Number(Number(text).toFixed(3))));
  if(button.value!==formatted)button.value=formatted;
  button.setAttribute?.('aria-valuetext',formatted);button.toggleAttribute?.('data-mixed',mixed);
  if(projection){
   const max=maximum(),span=max-minimum();
   const fraction=metric?.ratio??(span>0?(n-minimum())/span:1);
   projection.display(Math.max(0,Math.min(1,fraction)),mixed);
  }
 };
 const commit=(n:number)=>{if(button.disabled)return;committing=true;try{options.commit(n,session?.expression);}finally{committing=false;}};
 const remember=(active:Session)=>{retained={configuration:active.number.currentConfiguration,snap:active.number.grid?.snap,min:active.number.min,max:active.number.max,maximum:active.maximum};if(retainedId)sharedRetainedValues.set(retainedId,retained);};
 const closePanel=(accept=false)=>{delete button.dataset.mathActive;const active=session;if(!active)return;if(accept&&active.panel)confirmWindowWithin(active.panel);active.epoch++;active.unmount?.();active.unmount=undefined;active.panel?.remove();active.panel=undefined;};
 const end=()=>{if(!session)return;cancelValueDrag(button);if(!session)return;const owner=session.number.readoutOwner;closePanel();session=undefined;clearMathCursorReadout(owner);display(options.read());options.preview();if(closeActive===end)closeActive=undefined;};
 const start=(sliding:boolean)=>{closeActive?.();const max=maximum(),value=options.read();if(retainedId)retained=sharedRetainedValues.get(retainedId);if(retained?.maximum!==max){retained=undefined;if(retainedId)sharedRetainedValues.delete(retainedId);}const active:Session={sliding,baseline:value,maximum:max,mixed:options.mixed?.()===true,epoch:0,number:undefined!};
  active.number=createOperationNumber({label:options.label,value,initialConfiguration:retained?.configuration.value===value?retained.configuration:{mode:'value',base:1,anchor:value,count:0,value},gridSnap:retained?.snap??(increment()===1?undefined:increment()),min:minimum(),max,integer:options.integer,formatValue:options.format,reject:options.feedback,apply:(n,phase)=>{
   if(disposed||session!==active||button.disabled)return;display(n,true);
   if(phase==='commit'&&!active.sliding){commit(n);queueMicrotask(()=>{if(session===active){remember(active);end();}});}else options.preview(n);
  }});if(retained){if(retained.min!==minimum())active.number.setLimit('min',retained.min);if(retained.max!==max)active.number.setLimit('max',retained.max);}session=active;closeActive=end;if(active.number.current!==options.read())active.number.preview(active.number.current,active.number.currentConfiguration);return active;
 };
 const openPanel=async(resume?:(accept?:boolean)=>void)=>{const active=session??start(false);if(active.panel)return;active.resume=resume;
  if(active.sliding)active.number.commit(active.number.current,active.number.currentConfiguration,active.subdivided);
  // A keyboard-only opener starts directly in configuration, without saving its baseline.
  const bounds=button.getBoundingClientRect(),placement={target:popupControlTarget(button),requested:{x:bounds.left+bounds.width/2,y:bounds.top+bounds.height/2}};
  const panel=document.createElement('div');panel.className='operation-number-dial';panel.dataset.inputOwner='';Object.assign(panel.style,{position:'fixed',left:`${placement.requested.x}px`,top:`${placement.requested.y}px`,zIndex:'10000'});document.body.append(panel);active.panel=panel;button.dataset.mathActive='';const epoch=++active.epoch;panel.tabIndex=-1;panel.focus();
  const done=()=>{if(session!==active||active.epoch!==epoch)return;if(active.sliding)active.resume?.(false);else end();};
  try{const module=await options.loadDial();if(!disposed&&session===active&&active.epoch===epoch&&active.panel===panel)active.unmount=module.mountOperationMathDial(panel,active.number,done,undefined,placement);}catch(error){if(session===active&&active.epoch===epoch){options.feedback(String(error));if(active.sliding)active.resume?.(false);else end();}}
 };
 const readDrag=()=>{if(disposed||button.disabled)return;const active=session??start(true),scrub=active.number.scrub();active.scrub=scrub;return {...scrub,incrementMaximum:active.number.max,pixelsPerStep:9,axis:{x:1,y:0}};};
 const adjustValue=(transform:(value:number)=>number)=>{if(session)session.expression=undefined;const number=session?.number;if(!number)return;let value=transform(number.current);if(number.integer)value=transform(number.current)===number.current?number.current:Math.round(value)===number.current?number.current+Math.sign(value-number.current):Math.round(value);value=Math.max(number.min,Math.min(number.max,value));if(!number.type(String(value),true))return;return readDrag();};
 const checkpoint=()=>{const active=session;if(!active)return;
  const value=active.number.current;
  // Publish through the same authored commit path without closing the numeric owner.
  active.number.commit(value,active.number.currentConfiguration,active.subdivided);
  if(value!==active.baseline||active.mixed)commit(value);
  active.baseline=options.read();active.mixed=options.mixed?.()===true;active.checkpointed=true;
  remember(active);options.preview();
  return readDrag();
 };
 const stop=registerValueDrag(button,{preferenceLabel:options.label,preferenceId:options.preferenceId,refreshDisplay:()=>{
  if(button.disabled||session?.panel)return;
  display(session?.number.current??options.read(),session?.sliding);
 },head:projection?{step:increment,input:n=>session?.number.type(String(n),true)??false}:undefined,read:readDrag,checkpoint,bounds:()=>({min:session?.number.min??minimum(),max:session?.number.max??maximum()}),
  scale:factor=>adjustValue(value=>value*factor),
  increment:delta=>adjustValue(value=>value+delta),
  text:{input:text=>{if(!options.deferTextPreview)session?.number.type(text);button.value=text;},accept:text=>{const active=session;if(!active||!active.number.type(text,true))return false;active.expression=/[+*/()-]/.test(text.slice(1))?text:undefined;return true;}},
  actual:()=>session?.number.current??options.read(),subdivide:n=>{const active=session;if(!active||!active.number.subdivide(n))return false;active.subdivided=true;return true;},input:n=>{const active=session;if(active?.scrub)active.number.preview(active.scrub.toValue(n),active.scrub.configuration(n));},commit:()=>{const active=session;if(!active)return;remember(active);if(!active.checkpointed||active.number.current!==active.baseline||active.mixed)commit(active.number.current);end();},cancel:()=>end(),configure:{owns:target=>!!session?.panel?.contains(target),open:resume=>{void openPanel(resume);},close:accept=>closePanel(accept)},
 });
 button.onclick=()=>{if(disposed||button.disabled||session?.panel)return Promise.resolve();return openPanel();};
 const sync=()=>{if(disposed||committing)return;if(session&&(button.disabled||session.maximum!==maximum()||session.baseline!==options.read()||session.mixed!==(options.mixed?.()===true)))end();if(!session)display(options.read());};
 sync();
 return Object.assign(()=>{if(disposed)return;stop();end();disposed=true;button.onclick=null;},{sync,cancel:end,element:projection?.element??button});
}

