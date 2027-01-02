import {sliderIncrementPreference,sliderPreference} from './sliderIncrementPreference.ts';
import {FractionGrid,validGridBounds,type GridBounds,type FractionGridState} from './fractionGrid.ts';
import {readMB4Denominator,saveMB4Denominator} from './fractionGridPreference.ts';
import {parseNumericExpression} from './numericExpression.ts';
import {popupBesideTarget} from '../composer/runtime/ui/popupPlacement.ts';
import {bindOperationValueControl} from './operationValueControl.ts';
import {universalHistory} from '../core/universalHistory.ts';
import {positionCursorReadout} from './cursorReadout.ts';
import {selectionLatch} from './selectionLatch.ts';
import {createRelativePointer} from './relativePointer.ts';
import {claimUIPress} from '../composer/runtime/ui/pointerOwnership.ts';
import {PAGE_INPUT_SUSPEND} from '../composer/runtime/ui/pageInputBoundary.ts';
import {createOperationNumber} from './operationNumber.ts';
import {reportSystemMessage} from './systemMessage.ts';
import {getWindowGesture,getSpatialValueDrag,observeSpatialValueDrag} from './spatialValueDrag.ts';
import {mathematicalValueRejection} from '../properties/mathematicalDial.ts';
export type NumberDrag = {value:number;min?:number;max?:number;incrementMaximum?:number;step?:number;pixelsPerStep?:number;axis?:{x:number;y:number};activation?:'click'|'drag'};
export function defaultValueIncrement(config:Partial<NumberDrag>){
 const max=config.incrementMaximum??config.max;
 return max!==undefined&&Number.isFinite(max)&&max>0?Number((max/100).toPrecision(12)):1;
}
function valueDragUnit({value,min,max,step,pixelsPerStep}:NumberDrag){
 const bounded=min!==undefined&&max!==undefined&&Number.isFinite(max-min)&&max>min;
 return pixelsPerStep&&step?step/pixelsPerStep:bounded?(max-min)/200:step&&step>0?step/6:Math.max(1,Math.abs(value))/100;
}
/** Horizontal relative movement; bounds and declared increments remain authoritative. */
export function horizontalValue(config:NumberDrag,delta:number){
  const {value,min,max,step}=config;
  if(!Number.isFinite(delta)||delta===0)return value;
  let next=value+delta*valueDragUnit(config);
  if(step&&step>0){const anchor=min??0;next=anchor+Math.round((next-anchor)/step)*step;}
  if(min!==undefined)next=Math.max(min,next);if(max!==undefined)next=Math.min(max,next);
  return Number.isFinite(next)?Number(next.toPrecision(12)):value;
}
export function valueDragDistance(config:NumberDrag,dx:number,dy:number){const axis=config.axis;if(!axis)return dx;const length=Math.hypot(axis.x,axis.y);return length>0?(dx*axis.x+(Number.isFinite(dy)?dy:0)*axis.y)/length:dx;}
export type ValueDragAdapter={head?:{step:()=>number;input:(value:number)=>boolean};preferenceLabel?:string;preferenceId?:string;refreshDisplay?:()=>void;buttonStep?:boolean;bounds?:()=>{min:number;max:number};subdivide?:(value:number)=>boolean;actual?:()=>number;increment?:(delta:number)=>NumberDrag|undefined;scale?:(factor:number)=>NumberDrag|undefined;text?:{input:(text:string)=>void;accept:(text:string)=>boolean};configure?:{open:(resume:(accept?:boolean)=>void)=>void;close:(accept:boolean)=>void;owns?:(target:Element)=>boolean};start?:()=>void;checkpoint?:(value:number)=>NumberDrag|undefined;read:()=>NumberDrag|undefined;input:(value:number)=>void;commit:(value:number)=>void;cancel:(value:number)=>void};
const adapters=new WeakMap<HTMLElement,ValueDragAdapter>(),activeOwners=new WeakMap<HTMLElement,()=>void>();
// Explicitly aliased projections share the same arithmetic owner, even when
// the panel is closed. Ordinary controls remain isolated by DOM instance.
const preferenceId=(root:HTMLElement)=>adapters.get(root)?.preferenceId;
function ownerMap<T>(){
 const local=new WeakMap<HTMLElement,T>(),shared=new Map<string,T>();
 return {get(root:HTMLElement){const id=preferenceId(root);return id?shared.get(id):local.get(root);},
  set(root:HTMLElement,value:T){const id=preferenceId(root);if(id)shared.set(id,value);else local.set(root,value);},
  delete(root:HTMLElement){const id=preferenceId(root);return id?shared.delete(id):local.delete(root);},
  has(root:HTMLElement){const id=preferenceId(root);return id?shared.has(id):local.has(root);}};
}
const grids=ownerMap<FractionGrid>();
const customGridBounds=ownerMap<{low:number;high:number}>();
type SelectionMode='multiply'|'increment'|'fraction';
type ReferenceBounds=GridBounds&{source:'Shift'|'Control'};
type ArithmeticBase={value:number;direction?:'multiply'|'divide'};
type SliderState={mode?:SelectionMode;grid?:FractionGridState;mb4?:boolean;reference?:ReferenceBounds;bounds?:GridBounds;base?:ArithmeticBase};
const buttonModes=ownerMap<SelectionMode>(),referenceBounds=ownerMap<ReferenceBounds>();
const mb4Active=ownerMap<FractionGrid>(),arithmeticBases=ownerMap<ArithmeticBase>();
const restoredSliders=ownerMap<boolean>();
const sliderStates=sliderPreference<SliderState>(root=>adapters.get(root)?.preferenceLabel,'active-state',value=>value&&typeof value==='object'&&!Array.isArray(value)?value as SliderState:undefined,preferenceId);
const restoreSliderState=(root:HTMLElement)=>{
  if(restoredSliders.has(root)||!root.isConnected||getSpatialValueDrag()?.root===root)return;
  restoredSliders.set(root,true);
  const state=sliderStates.read(root);if(!state)return;
  if(state.mode==='multiply'||state.mode==='increment'||state.mode==='fraction')buttonModes.set(root,state.mode);
  const grid=FractionGrid.restore(state.grid);
  if(grid){grids.set(root,grid);if(state.mb4===true)mb4Active.set(root,grid);}
  if(validGridBounds(state.bounds))customGridBounds.set(root,state.bounds);
  if(validGridBounds(state.reference)&&(state.reference.source==='Shift'||state.reference.source==='Control')){referenceBounds.set(root,state.reference);customGridBounds.set(root,state.reference);}
  if(state.base&&Number.isFinite(state.base.value)&&(state.base.direction===undefined||state.base.direction==='multiply'||state.base.direction==='divide'))arithmeticBases.set(root,state.base);
  return true;
};
const saveSliderState=(root:HTMLElement)=>{
  if(getSpatialValueDrag()?.root===root||!restoredSliders.has(root))return;
  const grid=grids.get(root);
  sliderStates.save(root,{mode:buttonModes.get(root),grid:grid?.snapshot(),mb4:!!grid&&mb4Active.get(root)===grid,reference:referenceBounds.get(root),bounds:customGridBounds.get(root),base:arithmeticBases.get(root)});
};
const displays=new Set<()=>void>();
let compressedDisplay=false;
/** UI-only projection; the numeric adapter always reads and writes absolute values. */
export function sliderMetric(root:HTMLElement,value:number,min:number,max:number){
  if(adapters.has(root))restoreSliderState(root);
  const grid=grids.get(root),bounds=customGridBounds.get(root);
  if(grid?.hidden)return;
  const low=Math.max(min,bounds?.low??min),high=Math.min(max,bounds?.high??max);
  if(high<=low||!Number.isFinite(high-low)||!Number.isFinite(value))return;
  if(!grid&&!compressedDisplay)return;
  const ratio=(value-low)/(high-low);
  if(grid)return grid.metric(value,{low,high});
  // Continued fractions return the smallest denominator within display precision.
  let x=ratio,p=1,q=0,prevP=0,prevQ=1;
  for(let i=0;i<24;i++){
    const a=Math.floor(x),nextP=a*p+prevP,nextQ=a*q+prevQ;
    if(nextQ>1000000||!Number.isFinite(nextP))break;
    [prevP,p]=[p,nextP];[prevQ,q]=[q,nextQ];
    if(Math.abs(p/q-ratio)<1e-8||x===a)break;
    x=1/(x-a);
  }
  return {text:q?`${p}/${q}`:String(Number(ratio.toPrecision(8))),ratio,min:0,max:1};
}
function setCompressedDisplay(value:boolean){compressedDisplay=value;for(const refresh of displays)refresh();}

export const cancelValueDrag=(root:HTMLElement)=>activeOwners.get(root)?.();
export function registerValueDrag(root:HTMLElement,adapter:ValueDragAdapter){
  adapters.set(root,adapter);if(adapter.refreshDisplay)displays.add(adapter.refreshDisplay);root.dataset.valueDrag='';
  return()=>{cancelValueDrag(root);if(!adapter.preferenceId){grids.delete(root);customGridBounds.delete(root);referenceBounds.delete(root);buttonModes.delete(root);mb4Active.delete(root);arithmeticBases.delete(root);restoredSliders.delete(root);}adapters.delete(root);if(adapter.refreshDisplay)displays.delete(adapter.refreshDisplay);delete root.dataset.valueDrag;};
}
function numericInput(target:EventTarget|null){
  return target instanceof HTMLInputElement&&!target.disabled&&!target.readOnly&&
    (target.type==='range'||target.type==='number'||target.inputMode==='numeric'||target.inputMode==='decimal')?target:undefined;
}
function inputAdapter(field:HTMLInputElement):ValueDragAdapter{
  const number=(text:string)=>text.trim()&&Number.isFinite(Number(text))?Number(text):undefined;
  const write=(value:number)=>{
    // Bypass React's value tracker so its existing onChange receives the edit.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,String(value));
    field.dispatchEvent(new Event('input',{bubbles:true}));
  };
  const read=()=>{
    const value=field.value.trim()?Number(field.value):NaN;if(!Number.isFinite(value))return;
    return {value,pixelsPerStep:Number(field.dataset?.valuePixelsPerStep)||undefined,min:number(field.min),max:number(field.max),step:field.step==='any'?undefined:number(field.step)??(field.type==='number'||field.inputMode==='numeric'?1:undefined)};
  };
  const typed=(text:string,report=false)=>{const value=parseNumericExpression(text),reason=mathematicalValueRejection(value,{min:number(field.min)??-Number.MAX_SAFE_INTEGER,max:number(field.max)??Number.MAX_SAFE_INTEGER,integer:field.step!=='any'&&(number(field.step)??1)===1});if(reason){if(report){field.setCustomValidity(reason);field.reportValidity();}return false;}field.setCustomValidity('');write(value);return true;};
  return {buttonStep:true,read,text:{input:text=>{typed(text);field.value=text;},accept:text=>typed(text,true)},input:write,commit:value=>{if(field.value!==String(value))write(value);field.dispatchEvent(new Event('change',{bubbles:true}));field.blur();},cancel:value=>{field.setCustomValidity('');write(value);field.dispatchEvent(new Event('change',{bubbles:true}));}};
}
export let scaleActiveValueDrag=(_factor:number):boolean=>false;
let iterationRate=25,previewRate:number|undefined;
export const valueDragHoldInterval=()=>1000/(previewRate??iterationRate);
export let setValueDragShortcutTarget=(_root?:HTMLElement,_point?:{x:number;y:number},_cancel?:boolean):void=>{};
function arithmeticStep(direction:1|-1,mode:SelectionMode|undefined,increment:number,multiply:number,count=1,base?:ArithmeticBase){
 const delta=mode!=='multiply'?direction*increment*count:base!==undefined?base.value*(base.direction==='multiply'?direction*(multiply-1):base.direction==='divide'?direction*(1-1/multiply):(direction>0?multiply:1/multiply)-1)*count:undefined;
 return {delta,factor:(direction>0?multiply:1/multiply)**count};
}
export function installValueDrag(loadAmountDial?:()=>Promise<typeof import('./operationMathDial.tsx')>,lastSliderPress?:(event:PointerEvent)=>boolean){
  type Drag={head?:{left:number;width:number;min:number;max:number;start:number};id:number;root:HTMLElement;adapter:ValueDragAdapter;config:NumberDrag;x:number;y:number;active:boolean;selected?:SelectionMode;configuring:boolean;text?:string;baseline:number;released:boolean;next:number};
  let shortcutRoot:HTMLElement|undefined;
  let lastSlider:{root:WeakRef<HTMLElement>;identity?:string;registered:boolean}|undefined;
  let routedPress:{id:number;button:number;modifiers:number}|undefined;
  const modifiers=(event:Pick<MouseEvent,'ctrlKey'|'altKey'|'shiftKey'|'metaKey'>)=>Number(!!event.ctrlKey)+2*Number(!!event.altKey)+4*Number(!!event.shiftKey)+8*Number(!!event.metaKey);
  const rememberSlider=(root:HTMLElement)=>{
    if(root===speedReadout||amountDial?.contains(root)||getSpatialValueDrag()?.root===root||!root.isConnected)return;
    const adapter=adapters.get(root),registered=!!adapter;
    if(!adapter?.actual&&!adapter?.buttonStep&&!numericInput(root))return;
    lastSlider={root:new WeakRef(root),identity:registered?sliderStates.identity(root):undefined,registered};
  };
  const lastSliderRoot=()=>{
    if(!lastSlider)return;
    const root=lastSlider.root.deref();
    if(root?.isConnected&&(lastSlider.registered?adapters.has(root)&&sliderStates.identity(root)===lastSlider.identity:!!numericInput(root)))return root;
    // A rebuilt panel may have a new element for the same stable field. Never
    // invoke a disposed adapter or silently select a different field.
    const identity=lastSlider.identity;if(!identity)return;
    const matches=Array.from(document.querySelectorAll<HTMLElement>('[data-value-drag]')).filter(node=>adapters.has(node)&&sliderStates.identity(node)===identity);
    if(matches.length===1){lastSlider.root=new WeakRef(matches[0]);return matches[0];}
  };
  const spatialForInput=()=>shortcutRoot?undefined:getSpatialValueDrag();
  const adapterFor=(root:HTMLElement):ValueDragAdapter|undefined=>{const spatial=spatialForInput();return spatial?.root===root?spatial.adapter:adapters.get(root);};
  const rootFor=(target:EventTarget|null,field?:HTMLInputElement)=>{
    const spatial=spatialForInput();
    if(spatial&&!amountDial&&!speedReadout)return spatial.root;
    if(getWindowGesture()&&!getSpatialValueDrag())return;
    const root=(shortcutRoot&&!speedReadout&&!amountDial&&!drag?.configuring?shortcutRoot:undefined)??(target instanceof Element?target.closest<HTMLElement>('[data-value-drag]'):undefined)??field;
    if(root&&restoreSliderState(root))adapters.get(root)?.refreshDisplay?.();
    return root;
  };
  const recent=ownerMap<[number,number]>();
  const rememberValue=(current:Drag,before:number)=>{if(Number.isFinite(before)&&Number.isFinite(current.next)&&before!==current.next)recent.set(current.root,[before,current.next]);};
  let subdivision:{root:HTMLElement;low:number;high:number;index:number;entrySide:number}|undefined;
  let drag:Drag|undefined,suppressClick=false,enterHeld=false,operationLocked=false;const suspended:Drag[]=[];
  const modeFor=(root:HTMLElement|undefined)=>root?buttonModes.get(root):undefined;
  const setMode=(root:HTMLElement|undefined,mode?:SelectionMode,persist=true)=>{if(root){if(mode)buttonModes.set(root,mode);else buttonModes.delete(root);if(persist)saveSliderState(root);}};
  let altConsumed=false;
  let periodPress:{root:HTMLElement;value:number;chosen:boolean}|undefined;
  let directDigits:{root:HTMLElement;text:string;time:number}|undefined;
  let lastGridDenominator=readMB4Denominator();
  const mb4Preferences=sliderIncrementPreference(root=>adapterFor(root)?.preferenceLabel,'mb4-denominator',preferenceId);
  const mb4Counts=ownerMap<number>();
  const mb4Count=(root:HTMLElement)=>mb4Counts.get(root)??mb4Preferences.read(root)?.value??lastGridDenominator;
  let gridEdit:{root:HTMLElement;digits:string;bounded:{low:number;high:number};mouse?:boolean}|undefined;
  let gridReadout:HTMLOutputElement|undefined;
  const clearGridEdit=()=>{gridEdit=undefined;gridReadout?.remove();gridReadout=undefined;};
  const showGrid=()=>{if(!gridEdit)return;gridReadout??=document.createElement('output');gridReadout.className='axis-coordinate';gridReadout.style.cssText='z-index:2147483647;pointer-events:none;';gridReadout.dataset.uiPaintOwner='';if(!gridReadout.isConnected)(document.fullscreenElement??document.body).append(gridReadout);gridReadout.textContent=gridEdit.digits||String(gridEdit.mouse?mb4Count(gridEdit.root)??'…':'…');const rect=gridEdit.root.getBoundingClientRect();positionCursorReadout(gridReadout,{x:rect.right,y:rect.top},0);};

  
  const buttonAxes=ownerMap<NonNullable<typeof subdivision>>();
  const buttonDriven=(current:Drag|undefined)=>!!current&&(!!current.adapter.actual||!!current.adapter.buttonStep);
  let typingTimer:ReturnType<typeof setTimeout>|undefined;
  const clearTyping=()=>{if(typingTimer!==undefined){clearTimeout(typingTimer);typingTimer=undefined;}};
  const holdInterval=valueDragHoldInterval;
  let speedLabel:HTMLElement|undefined;
  let pendingSettingShift=false,amountSetting=false,cancelSettingDial:(()=>void)|undefined;
  let speedReadout:HTMLInputElement|undefined,speedDispose:(()=>void)|undefined;
  const closeSpeed=()=>{pendingSettingShift=false;amountSetting=false;cancelSettingDial=undefined;speedDispose?.();speedDispose=undefined;speedReadout?.remove();speedReadout=undefined;speedLabel?.remove();speedLabel=undefined;};
  let held:{owner:Drag;button:number;timer?:ReturnType<typeof setTimeout>}|undefined;
  const stopHold=()=>{if(held){clearTimeout(held.timer);held=undefined;}};
  let lastPoint={x:0,y:0},pointerKnown=false;
  window.addEventListener('pointermove',event=>{if(!relative.locked){lastPoint={x:event.clientX,y:event.clientY};pointerKnown=true;}},true);
  // Compact cursor glyphs share the same mode state as the arithmetic owner.
  const cursorGlyph=(glyph:string,value='')=>'url("data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><g text-anchor="middle" font-family="sans-serif" font-weight="bold" fill="white" stroke="#222" paint-order="stroke"><text x="16" y="15" font-size="17" stroke-width="1.5">'+glyph+'</text><text x="16" y="26" font-size="9" stroke-width="1"'+(value.length>6?' textLength="30" lengthAdjust="spacingAndGlyphs"':'')+'>'+value+'</text></g></svg>')+'") 16 10, auto';
  const compactNumber=(n:number)=>Number(n.toPrecision(5)).toString();
  let lastCursorKey='',lastCursorImage='';
  const configuredCursor=(glyph:string,value='')=>{const key=glyph+':'+value;if(key!==lastCursorKey){lastCursorKey=key;lastCursorImage=cursorGlyph(glyph,value);}return lastCursorImage;};
  let cursorRoot:HTMLElement|undefined,previousCursor='',previousPriority='';
  const refreshCursor=(force=true)=>{
    // A window gesture already owns the pointer. Hit testing after a geometry
    // write forces layout even though rootFor ignores the element underneath.
    const owned=getWindowGesture()&&!amountDial&&!speedReadout&&!shortcutRoot;
    const target=pointerKnown&&!owned?document.elementFromPoint(lastPoint.x,lastPoint.y):null,field=numericInput(target),root=rootFor(target,field);
    const adapter=root?adapterFor(root):undefined;
    const next=root&&!root.closest('[data-range-control]')&&(adapter?.actual||adapter?.buttonStep||field&&!adapter)?root:undefined;
    if(!force&&cursorRoot===next)return;
    if(gridEdit&&gridEdit.root!==next&&!spatialForInput()&&!gridEdit.root.isConnected)clearGridEdit();
    if(cursorRoot!==next){if(cursorRoot)cursorRoot.style.setProperty('cursor',previousCursor,previousPriority);cursorRoot=next;if(next){previousCursor=next.style.cursor;previousPriority=next.style.getPropertyPriority('cursor');}}
    if(next){
      const mode=(drag?.root===next&&!buttonDriven(drag)?drag.selected:modeFor(next))==='multiply'?'multiply':'increment';
      const denominator=grids.get(next)?.denominator,axis=subdivision?.root===next?subdivision:buttonAxes.get(next);
      let glyph='±',value='';
      if(gridEdit?.root===next){glyph='⅟';value=gridEdit.digits||String(gridEdit.mouse?mb4Count(gridEdit.root)??'…':'…');}
      else if(modeFor(next)==='fraction'){glyph='÷';value=compactNumber(amountFor(next,'fraction'));}
      else if(drag?.root===next&&(multiplierEdit||pausedMultiplierEdit)){glyph='↕';value=compactNumber(multiplier);}
      else if(mode==='multiply'){glyph='×';value=expressionFor(next,'multiply')??compactNumber(amountFor(next,'multiply'));}
      else if(denominator){glyph='÷';value=String(denominator);}
      else if(axis){glyph='½';value='2^'+axis.index;}
      else {value=expressionFor(next,'increment')??compactNumber(amountFor(next,'increment'));}
      const arithmeticLock=arithmeticBases.get(next);if(arithmeticLock)glyph=(arithmeticLock.direction==='multiply'?'·+':arithmeticLock.direction==='divide'?'·−':'·')+glyph;
       const image=configuredCursor(glyph,value);
      if(next.style.cursor!==image)next.style.setProperty('cursor',image,'important');
    }
  };
  window.addEventListener('pointermove',()=>{refreshCursor(false);if(buttonDriven(drag)&&drag?.text!==undefined&&cursorRoot!==drag.root&&drag.root!==speedReadout)confirmSliding();},true);
  const openSetting=(root:HTMLElement,kind:'rate'|SelectionMode,requested:{x:number;y:number})=>{
    if(speedReadout?.isConnected){if(drag?.root===speedReadout)finish();closeSpeed();return;}
    if(drag)finish();
    if(!loadAmountDial)return;
    const adapter=adapterFor(root)??(numericInput(root)?inputAdapter(root as HTMLInputElement):undefined),config=kind==='increment'?adapter?.read():undefined,base=kind==='fraction'?2:config?(referenceBounds.has(root)?Number(((referenceBounds.get(root)!.high-referenceBounds.get(root)!.low)/100).toPrecision(12)):defaultValueIncrement(config)):1;
    if(config&&adapter?.actual)adapter.cancel(config.value);
    const name=kind==='rate'?'↔rate':kind==='multiply'?'× multiplier':kind==='fraction'?'÷ divisions':'± increment';
    const input=document.createElement('input');input.type='text';input.inputMode='decimal';input.className=root.className;input.setAttribute('aria-label',name);input.title=name;input.style.cssText='position:fixed;z-index:2147483647;pointer-events:auto;width:'+(spatialForInput()?.root===root?60:Math.max(60,root.getBoundingClientRect().width))+'px;';input.dataset.uiPaintOwner='';
    (document.fullscreenElement??document.body).append(input);speedReadout=input;input.focus();
    const label=document.createElement('span');label.textContent=name;label.style.cssText='position:fixed;z-index:2147483647;pointer-events:none;text-align:center;';(document.fullscreenElement??document.body).append(label);speedLabel=label;
    const binding=bindOperationValueControl(input,{deferTextPreview:true,label:name,min:kind==='rate'?1:kind==='fraction'?1:Math.min(.1,base),max:kind==='rate'?1000:Math.max(100,base,amountFor(root,kind)??base),step:kind==='rate'||kind==='fraction'?1:Math.min(.1,base),read:()=>kind==='rate'?iterationRate:amountFor(root,kind)??base,format:n=>kind!=='rate'&&n===amountFor(root,kind)&&expressionFor(root,kind)?expressionFor(root,kind)!:String(n),preview:n=>{if(kind==='rate')previewRate=n;},commit:(n,expression)=>{if(kind==='rate')iterationRate=n;else saveAmount(root,kind,n,expression);},feedback:reportSystemMessage,loadDial:loadAmountDial});
    speedDispose=binding;amountSetting=kind!=='rate';cancelSettingDial=binding.cancel;
    const rect=root.getBoundingClientRect();
    const targetBounds={x:rect.left,y:rect.top,width:rect.width,height:rect.height};
    const fit=()=>{const child=input.getBoundingClientRect(),viewport={x:8,y:24,width:Math.max(0,innerWidth-16),height:Math.max(0,innerHeight-32)};
      const right=targetBounds.x+targetBounds.width+8,left=targetBounds.x-child.width-8;
      const point=right+child.width<=innerWidth-8||left>=8?{x:right+child.width<=innerWidth-8?right:left,y:Math.max(24,Math.min(targetBounds.y+(targetBounds.height-child.height)/2,innerHeight-8-child.height))}:popupBesideTarget(targetBounds,child,viewport,{x:targetBounds.x+targetBounds.width/2,y:targetBounds.y+targetBounds.height/2});input.style.left=point.x+'px';input.style.top=point.y+'px';label.style.left=point.x+'px';label.style.width=input.getBoundingClientRect().width+'px';label.style.top=(point.y-label.getBoundingClientRect().height)+'px';};
    const dispose=speedDispose,observer=new ResizeObserver(fit);observer.observe(input);window.addEventListener('resize',fit);speedDispose=()=>{observer.disconnect();window.removeEventListener('resize',fit);dispose?.();};fit();
    lastPoint=requested;pointerKnown=true;refreshCursor();
  };
  window.addEventListener('pointerdown',event=>{if(speedReadout&&event.target!==speedReadout&&!amountDial&&!(event.target instanceof Element&&adapters.get(speedReadout)?.configure?.owns?.(event.target))){if(drag?.root===speedReadout)finish();closeSpeed();}},true);
  const flipValue=(owner:HTMLElement,adapter:ValueDragAdapter)=>{
    const config=adapter.read();if(!config)return;
    const value=adapter.actual?.()??config.value,bounds=adapter.bounds?.()??config;
    const selectedBounds=referenceBounds.get(owner),low=selectedBounds?.low??bounds.min??0;
    const high=selectedBounds?.high??bounds.max??config.incrementMaximum;
        if(!Number.isFinite(low)||high===undefined||!Number.isFinite(high)){adapter.cancel(config.value);reportSystemMessage('Flip requires a finite slider range.');return;}
        const next=Number((low+high-value).toPrecision(12));
        grids.get(owner)?.forget();
        if(adapter.subdivide?adapter.subdivide(next):adapter.text?adapter.text.accept(String(next)):(adapter.input(next),true)){
          rememberSlider(owner);adapter.commit(next);const after=adapter.actual?.()??next;if(after!==value)recent.set(owner,[value,after]);if(grids.has(owner))saveSliderState(owner);adapter.refreshDisplay?.();
        }else adapter.cancel(config.value);
        return;

  };
  const beginGrid=(root:HTMLElement,adapter:ValueDragAdapter,fullRange?:boolean)=>{
    const config=adapter.read();if(!config)return;
    const value=adapter.actual?.()??config.value,bounds=adapter.bounds?.()??config,reference=referenceBounds.get(root),selected=fullRange===undefined||reference?.source==='Shift'?reference:undefined;
    const low=selected?.low??bounds.min??0,high=selected?.high??(fullRange||value===0||value===low?bounds.max??config.incrementMaximum:value);
    if(adapter.actual)adapter.cancel(config.value);
    if(high===undefined||!Number.isFinite(low)||!Number.isFinite(high)||high<=low){reportSystemMessage('Set a nonzero finite range before defining a grid.');return;}
    clearGridEdit();subdivision=undefined;directDigits=undefined;
    const remembered=fullRange!==undefined?mb4Count(root):undefined;
    if(remembered!==undefined&&(!grids.has(root)||mb4Active.get(root)!==grids.get(root))){
      const grid=new FractionGrid(remembered,{low,high});grid.hidden=true;grid.anchor(value,{low,high});
      if(!selected){referenceBounds.delete(root);customGridBounds.delete(root);}buttonAxes.delete(root);grids.set(root,grid);mb4Active.set(root,grid);setMode(root);rememberSlider(root);adapter.refreshDisplay?.();return;
    }
    gridEdit={root,digits:'',bounded:{low,high},mouse:fullRange!==undefined};showGrid();
  };
  const interactionEvent=<K extends keyof WindowEventMap>(type:K,handler:(event:WindowEventMap[K])=>void)=>window.addEventListener(type,event=>{try{handler(event);}finally{refreshCursor();}},true);
  window.addEventListener('blur',()=>{if(cursorRoot)cursorRoot.style.setProperty('cursor',previousCursor,previousPriority);cursorRoot=undefined;});
  const labelFor=(root:HTMLElement)=>adapterFor(root)?.preferenceLabel;
  const amountPreferences={
    increment:sliderIncrementPreference(labelFor,'increment',preferenceId),
    multiply:sliderIncrementPreference(labelFor,'multiply',preferenceId),
    fraction:sliderIncrementPreference(labelFor,'fraction',preferenceId),
  };
  const amountFor=(root:HTMLElement,kind:SelectionMode)=>amountPreferences[kind].read(root)?.value??(kind==='increment'?1:2);
  const expressionFor=(root:HTMLElement,kind:SelectionMode)=>amountPreferences[kind].read(root)?.expression;
  const saveAmount=(root:HTMLElement,kind:SelectionMode,n:number,expression?:string)=>amountPreferences[kind].save(root,n,expression);
  const incrementAmount=(current:Drag)=>amountFor(current.root,'increment');
  let multiplier=2,multiplierEdit:{mode:SelectionMode;baseline:number;original:number;x:number;text?:string}|undefined;
  let pausedMultiplierEdit:typeof multiplierEdit;
  let multiplierReadout:HTMLOutputElement|undefined;
  let amountOwner:Drag|undefined;
  let amountDial:HTMLElement|undefined,disposeAmountDial:(()=>void)|undefined;
  const closeAmountDial=()=>{amountOwner=undefined;const dispose=disposeAmountDial,host=amountDial;disposeAmountDial=undefined;amountDial=undefined;dispose?.();host?.remove();};
  const amountConfig=()=>{
    const edit=multiplierEdit??pausedMultiplierEdit;
    const base=edit?.mode==='increment'&&drag?defaultValueIncrement(drag.config):1;
    return {min:Math.min(.1,base),max:Math.max(100,base),step:Math.min(.1,base),pixelsPerStep:9};
  };
  const showMultiplier=()=>{
    if(!drag?.root.isConnected)return;
    if(!multiplierReadout?.isConnected){
      multiplierReadout=document.createElement('output');multiplierReadout.className='axis-coordinate';
      multiplierReadout.style.cssText='z-index:2147483647;pointer-events:none;';
      multiplierReadout.dataset.uiPaintOwner='';
      (document.fullscreenElement??document.body).append(multiplierReadout);
    }
    const value=multiplierEdit?.text??String(Number(multiplier.toPrecision(8)));
    multiplierReadout.textContent=(multiplierEdit?.mode==='increment'?'MB5 + / MB4 − ':'MB5 × / MB4 ÷ ')+value;
    const rect=drag.root.getBoundingClientRect();
    positionCursorReadout(multiplierReadout,{x:rect.right,y:rect.top},0);
  };
  const relative=createRelativePointer(()=>{if(multiplierEdit||pausedMultiplierEdit)endMultiplier(true);else finish(true);});
  const endMultiplier=(cancel=false)=>{
    multiplierEdit??=pausedMultiplierEdit;pausedMultiplierEdit=undefined;
    if(!multiplierEdit)return;
    closeAmountDial();
    if(cancel)multiplier=multiplierEdit.original;else if(drag)saveAmount(drag.root,multiplierEdit.mode,multiplier,multiplierEdit.text);
    multiplierEdit=undefined;relative.stop();if(drag){drag.config={...drag.config,value:drag.next};drag.x=lastPoint.x;drag.y=lastPoint.y;}multiplierReadout?.remove();multiplierReadout=undefined;
    document.documentElement.classList.remove('value-dragging');
    if(drag?.active&&!drag.configuring)startSliding(drag);
  };
  const acceptMultiplier=()=>{
    if(multiplierEdit?.text!==undefined){
      const value=parseNumericExpression(multiplierEdit.text);
      if(!multiplierEdit.text.trim()||!Number.isFinite(value))return false;
      multiplier=Math.max(amountConfig().min,Math.min(amountConfig().max,value));
    }
    endMultiplier();return true;
  };
  const toggleAmountDial=async()=>{
    const edit=multiplierEdit??pausedMultiplierEdit;if(!edit||!drag||!loadAmountDial)return;
    if(amountDial){const value=multiplier;closeAmountDial();pausedMultiplierEdit=undefined;multiplierEdit=edit;multiplier=value;edit.baseline=value;edit.x=lastPoint.x;edit.text=undefined;showMultiplier();if(!buttonDriven(drag))relative.start(drag.root,lastPoint,{requireLock:true});return;}
    amountOwner=drag;pausedMultiplierEdit=edit;multiplierEdit=undefined;multiplierReadout?.remove();multiplierReadout=undefined;
    relative.stop();suppressClick=false;document.documentElement.classList.remove('value-dragging');
    const host=document.createElement('div');amountDial=host;host.dataset.inputOwner='';host.style.cssText='position:fixed;z-index:2147483647;';(document.fullscreenElement??document.body).append(host);
    const rect=drag.root.getBoundingClientRect();host.style.left=`${rect.right}px`;host.style.top=`${rect.top}px`;
    try{
    const {mountOperationMathDial}=await loadAmountDial();
    if(amountDial!==host||pausedMultiplierEdit!==edit)return;
    const number=createOperationNumber({min:amountConfig().min,max:amountConfig().max,label:edit.mode==='multiply'?'Multiplier':'Increment',value:multiplier,apply:(value,phase)=>{if(phase!=='restore'){multiplier=value;edit.text=undefined;}},reject:()=>{}});
    disposeAmountDial=mountOperationMathDial(host,number,()=>{if(pausedMultiplierEdit===edit&&amountDial===host)endMultiplier();},undefined,{target:rect,requested:{x:rect.right,y:rect.top}});
    }catch(error){if(amountDial===host&&pausedMultiplierEdit===edit){closeAmountDial();reportSystemMessage(String(error));endMultiplier(true);}}
  };
  const stop=(event:Event)=>{event.preventDefault();event.stopImmediatePropagation();};
  const shiftOrigin=(current:Drag,distance:number)=>{const axis=current.config.axis&&Math.hypot(current.config.axis.x,current.config.axis.y)>0?current.config.axis:{x:1,y:0},length=Math.hypot(axis.x,axis.y);current.x+=distance*axis.x/length;current.y+=distance*axis.y/length;};
  const finish=(cancel=false)=>{
    const current=drag;if(!current)return;
    stopHold();clearTyping();
    if(!cancel&&current.text!==undefined){if(!current.adapter.text?.accept(current.text))return;grids.get(current.root)?.forget();const before=current.next;current.next=parseNumericExpression(current.text);rememberValue(current,before);}
    const editing=current===amountOwner||!amountDial?multiplierEdit??pausedMultiplierEdit:undefined;if(editing)pausedMultiplierEdit=undefined; if(editing){closeAmountDial();if(!cancel)saveAmount(current.root,editing.mode,multiplier,editing.text);multiplierEdit=undefined;multiplierReadout?.remove();multiplierReadout=undefined;}
    // Detach ownership before callbacks can synchronously dispose or reopen controls.
    operationLocked=false;subdivision=undefined;drag=suspended.pop();activeOwners.delete(current.root);delete current.root.dataset.valueDragSelected;delete current.root.dataset.mathActive;relative.stop();
    if(current.root.hasPointerCapture(current.id))current.root.releasePointerCapture(current.id);
    if(current.active)suppressClick=!cancel||!current.released;
    try{if(current.active){
      const grid=grids.get(current.root),before=current.adapter.actual?.()??current.next;
      if(cancel)current.adapter.cancel(current.baseline);else{rememberSlider(current.root);current.adapter.commit(current.next);}
      const after=current.adapter.actual?.()??current.next;
      if(current.head&&!cancel&&current.head.start!==after){
        recent.set(current.root,[current.head.start,after]);
        buttonAxes.delete(current.root);
        grid?.forget();
      }
      grid?.complete(before,after,cancel);
      if(grid){if(!cancel)saveSliderState(current.root);current.adapter.refreshDisplay?.();}
    }}
    finally{current.adapter.configure?.close(false);if(!drag?.active||drag.configuring||drag===amountOwner)document.documentElement.classList.remove('value-dragging');}
  };
  // History stores serializable exit identities; live field references stay local.
  let exitIdentity=0,exitSequence=0;
  const exited=new Map<number,Pick<Drag,'root'|'adapter'|'selected'>>();
  universalHistory.register('ui.sliderDisplay',{branch:false,read:()=>compressedDisplay,write:setCompressedDisplay});
  universalHistory.register('ui.valueDragExit',{branch:false,read:()=>exitIdentity,write:(id:number)=>{
    if(id===exitIdentity)return;
    if(id<exitIdentity){
      const saved=exited.get(exitIdentity);
      if(!saved?.root.isConnected)throw Error('Value field is unavailable');
      if(drag)finish();
      const config=saved.adapter.read();if(!config)throw Error('Value field is unavailable');
      drag={...saved,id:-1,config,x:lastPoint.x,y:lastPoint.y,active:true,configuring:false,baseline:config.value,next:config.value,released:true};
      const current=drag;current.adapter.start?.();activeOwners.set(current.root,()=>{if(drag===current)finish(true);});
      operationLocked=true;current.root.dataset.mathActive='';if(current.selected)current.root.dataset.valueDragSelected=current.selected;
    }else if(drag&&operationLocked)finish();
    exitIdentity=id;
  }});
  const exitLocked=()=>{
    const current=drag;if(!current)return;
    const before=exitIdentity;
    finish();if(drag===current)return;
    const id=++exitSequence;exited.set(id,{root:current.root,adapter:current.adapter,selected:current.selected});exitIdentity=id;
    universalHistory.record('ui.valueDragExit',before,id,['ui'],universalHistory.contextPath);
  };
  const checkpoint=(current:Drag)=>{
    const before=current.adapter.actual?.()??current.next,config=current.adapter.checkpoint?.(current.next);
    if(config&&drag===current){rememberSlider(current.root);current.config=config;current.next=current.baseline=config.value;const grid=grids.get(current.root);grid?.complete(before,current.adapter.actual?.()??config.value);if(grid){saveSliderState(current.root);grid.begin();current.adapter.refreshDisplay?.();}}
  };
  const confirmSliding=()=>{
    clearTyping();
    if(operationLocked&&drag?.active&&!drag.configuring){
      if(drag.text!==undefined){if(!drag.adapter.text?.accept(drag.text))return;drag.next=parseNumericExpression(drag.text);drag.text=undefined;}
      const current=drag,adapter=current.adapter,root=current.root,selected=current.selected;
      if(adapter.checkpoint){
        relative.stop();checkpoint(current);current.released=true;
        document.documentElement.classList.remove('value-dragging');suppressClick=true;return;
      }
      finish();
      const config=adapter.read();if(!config)return;
      drag={id:current.id,root,adapter,config,x:lastPoint.x,y:lastPoint.y,active:true,selected,configuring:false,baseline:config.value,released:true,next:config.value};
      operationLocked=true;activeOwners.set(root,()=>{if(drag?.root===root)finish(true);});root.dataset.mathActive='';if(selected)root.dataset.valueDragSelected=selected;
      document.documentElement.classList.remove('value-dragging');suppressClick=true;return;
    }
    finish();
  };
  const startSliding=(current:Drag,origin=lastPoint)=>{
    current.x=origin.x;current.y=origin.y;
    if(buttonDriven(current)){document.documentElement.classList.remove('value-dragging');return;}
    document.documentElement.classList.add('value-dragging');
    relative.start(current.root,origin,{requireLock:true});
  };
  const activate=(current:NonNullable<typeof drag>,event?:MouseEvent|PointerEvent)=>{
    current.adapter.start?.();grids.get(current.root)?.begin();activeOwners.set(current.root,()=>{while(drag&&drag!==current&&suspended.includes(current))finish(true);if(drag===current)finish(true);});current.active=true;current.root.dataset.mathActive='';if(event){stop(event);claimUIPress(current.id,'pointerType' in event?event.pointerType:'mouse',event.buttons);}
    selectionLatch.use();
    if(current.selected)current.root.dataset.valueDragSelected=current.selected;
    if(!current.head)startSliding(current,{x:current.x,y:current.y});
  };
  const toggleMultiplier=(mode:SelectionMode)=>{
    if(!drag?.active||!drag.root.isConnected)return;
    if(multiplierEdit){const same=multiplierEdit.mode===mode;if(!acceptMultiplier()||same)return;}
    if(drag.text!==undefined){if(!drag.adapter.text?.accept(drag.text))return;const config=drag.adapter.read();if(!config)return;drag.text=undefined;drag.config=config;drag.next=config.value;}
    if(!loadAmountDial)return;
    multiplier=amountFor(drag.root,mode);
    multiplierEdit={mode,baseline:multiplier,original:multiplier,x:lastPoint.x};
    if(!buttonDriven(drag))document.documentElement.classList.add('value-dragging');
    showMultiplier();
    if(!buttonDriven(drag))relative.start(drag.root,lastPoint,{requireLock:true});
  };
  window.addEventListener('wheel',event=>{try{
    if(event.deltaY!==0&&!amountDial&&!event.ctrlKey){
      const field=numericInput(event.target),root=rootFor(event.target,field);
      const adapter=root&&!root.closest('[data-range-control]')?(adapterFor(root)??(field?inputAdapter(field):undefined)):undefined;
      if(root&&adapter&&(adapter.actual||adapter.buttonStep)&&!drag?.configuring){
        stop(event);stopHold();
        if(drag)finish();if(drag)return;
        const config=adapter.read();if(!config)return;
        const bounds=adapter.bounds?.()??config,grid=referenceBounds.get(root)??customGridBounds.get(root),target=event.deltaY>0?Math.max(grid?.low??-Infinity,bounds.min??-Infinity):Math.min(grid?.high??Infinity,bounds.max??Infinity);
        if(target===undefined||!Number.isFinite(target)){if(adapter.actual)adapter.cancel(config.value);return;}
        grids.get(root)?.forget();
        const before=adapter.actual?.()??config.value;
        if(adapter.subdivide){if(!adapter.subdivide(target)){adapter.cancel(config.value);return;}}else if(adapter.text){if(!adapter.text.accept(String(target))){adapter.cancel(config.value);return;}}
        else adapter.input(target);
        rememberSlider(root);adapter.commit(target);const after=adapter.actual?.()??target;if(before!==after)recent.set(root,[before,after]);if(grids.has(root))saveSliderState(root);return;
      }
    }
  }finally{refreshCursor();}},{capture:true,passive:false});
  // Pointer events only report the first press and final release of a mouse
  // chord. Compatibility mouse events supply the intermediate button changes.
  let sidePress:{root:HTMLElement;adapter:ValueDragAdapter;down:number;seen:number;ctrl:boolean}|undefined;
  const sideDown=(event:MouseEvent)=>{
    // Do not cancel pointerdown: that suppresses the compatibility mouse
    // events needed to observe the second button in a chord.
    const consume=()=>{if(event.type==='pointerdown')event.stopImmediatePropagation();else stop(event);};
    if(event.button!==1&&event.button!==3&&event.button!==4)return false;
    const bit=event.button===1?4:event.button===3?8:16;
    if(sidePress){sidePress.down|=bit;sidePress.seen|=bit;consume();return true;}
    const spatial=spatialForInput(),field=numericInput(event.target),root=(event.button===3&&gridEdit?.mouse?gridEdit.root:undefined)??spatial?.root??rootFor(event.target,field)??cursorRoot;
    const adapter=root&&!root.closest('[data-range-control]')?(adapterFor(root)??(numericInput(root)?inputAdapter(root as HTMLInputElement):undefined)):undefined;
    if(!root||!adapter||!(adapter.actual||adapter.buttonStep)||amountDial||drag?.configuring)return false;
    spatial?.beginAdjustment();
    sidePress={root,adapter,down:bit,seen:bit,ctrl:!!event.ctrlKey};consume();return true;
  };
  const sideUp=(event:MouseEvent)=>{
    if(!sidePress||(event.button!==1&&event.button!==3&&event.button!==4))return false;
    const bit=event.button===1?4:event.button===3?8:16;
    stop(event);sidePress.down&=~bit;
    if(sidePress.down)return true;
    const {root,adapter,seen,ctrl}=sidePress;sidePress=undefined;
    if(!root.isConnected||amountDial||drag?.configuring)return true;
    stopHold();if(drag)finish();if(drag)return true;
    if(seen===24){if(!multiplierEdit)openSetting(root,modeFor(root)??'increment',lastPoint);return true;}
    if(seen===12){const grid=grids.get(root);if(grid){grid.hidden=!grid.hidden;saveSliderState(root);adapter.refreshDisplay?.();}return true;}
    if(seen===4){flipValue(root,adapter);return true;}
    if(seen===8){
      if(gridEdit?.mouse){clearGridEdit();return true;}
      beginGrid(root,adapter,ctrl);return true;
    }
    if(seen!==16)return true;
    clearGridEdit();setMode(root,modeFor(root)==='multiply'?undefined:'multiply',false);subdivision=undefined;buttonAxes.delete(root);directDigits=undefined;
    if(!modeFor(root)){grids.delete(root);mb4Active.delete(root);adapter.refreshDisplay?.();}saveSliderState(root);rememberSlider(root);
    return true;
  };
  interactionEvent('mousedown',event=>{sideDown(event);});
  interactionEvent('mouseup',event=>{sideUp(event);});
  let pendingReference:HTMLElement|undefined;
  function toggleReference(owner:HTMLElement,adapter:ValueDragAdapter,key:'Shift'|'Control'){
      if(referenceBounds.get(owner)?.source===key){referenceBounds.delete(owner);customGridBounds.delete(owner);grids.get(owner)?.forget();}
      else{
        const config=adapter.read();if(!config)return;
        const bounds=adapter.bounds?.()??config,pair=recent.get(owner);
        const low=key==='Shift'&&pair?Math.min(...pair):bounds.min??0;
        const high=key==='Shift'&&pair?Math.max(...pair):bounds.max??config.incrementMaximum;
        if(adapter.actual)adapter.cancel(config.value);
        if((key==='Shift'&&!pair)||high===undefined||!Number.isFinite(high)||!Number.isFinite(low)||high<=low){reportSystemMessage('Set a nonzero finite range first.');return;}
        referenceBounds.set(owner,{low,high,source:key});customGridBounds.set(owner,{low,high});
      }
      clearGridEdit();subdivision=undefined;buttonAxes.delete(owner);saveSliderState(owner);adapter.refreshDisplay?.();
  }
  interactionEvent('pointerdown',event=>{
    pendingReference=undefined;
    routedPress=undefined;
    if(!relative.locked){lastPoint={x:event.clientX,y:event.clientY};pointerKnown=true;}
    
    if(periodPress&&event.pointerType!=='touch'&&(event.button===0||event.button===2)&&periodPress.root.isConnected&&(spatialForInput()?.root??rootFor(event.target,numericInput(event.target))??cursorRoot)===periodPress.root){
      periodPress.chosen=true;arithmeticBases.set(periodPress.root,{value:periodPress.value,direction:event.button===2?'multiply':'divide'});saveSliderState(periodPress.root);refreshCursor();
      stop(event);claimUIPress(event.pointerId,event.pointerType,event.buttons);suppressClick=true;return;
    }
    if(event.pointerType!=='touch'&&sideDown(event)){claimUIPress(event.pointerId,event.pointerType,event.buttons);return;}
    const spatial=spatialForInput();
    if(spatial&&!amountDial&&!speedReadout&&event.pointerType!=='touch'){
      if(event.button===0&&!gridEdit){
        if(!spatial.adjusting)return;
      }
      if(event.button===1||event.button===2||event.button===3||event.button===4)spatial.beginAdjustment();
    }
    directDigits=undefined;
    if(gridEdit&&event.pointerType!=='touch'&&(event.button===0||gridEdit.mouse&&event.button===2)){
      stop(event);claimUIPress(event.pointerId,event.pointerType,event.buttons);stopHold();suppressClick=true;
      const edit=gridEdit,value=edit.digits?Number(edit.digits):edit.mouse?mb4Count(edit.root)??0:0;
      if(!Number.isSafeInteger(value)||value<1){reportSystemMessage('Enter a valid fractional grid count.');return;}
      const adapter=adapterFor(edit.root)??(numericInput(edit.root)?inputAdapter(edit.root as HTMLInputElement):undefined);
      if(!adapter)return;
      if(drag)finish();if(drag)return;
      const config=adapter.read();if(!config)return;
      const previousBounds=customGridBounds.get(edit.root),previousReference=referenceBounds.get(edit.root),previousGrid=grids.get(edit.root);
      const grid=new FractionGrid(value,edit.mouse?edit.bounded:undefined);
      if(edit.mouse){
        grid.hidden=true;
        if(previousReference?.source!=='Shift'){referenceBounds.delete(edit.root);customGridBounds.delete(edit.root);}
        grid.anchor(adapter.actual?.()??config.value,edit.bounded);
      }else customGridBounds.set(edit.root,edit.bounded);
      grids.set(edit.root,grid);
      const current:Drag={id:-1,root:edit.root,adapter,config,x:lastPoint.x,y:lastPoint.y,active:false,configuring:false,baseline:config.value,released:true,next:config.value};
      const stepOnConfirm=edit.mouse&&event.button===2;
      if((stepOnConfirm&&!stepGrid(current,grid,1))||(!edit.mouse&&!applyGrid(current,grid,grid.directTarget(1,edit.bounded)))){
        if(previousBounds)customGridBounds.set(edit.root,previousBounds);else customGridBounds.delete(edit.root);
        if(previousReference)referenceBounds.set(edit.root,previousReference);
        if(previousGrid)grids.set(edit.root,previousGrid);else grids.delete(edit.root);
        adapter.cancel(config.value);return;
      }
      buttonAxes.delete(edit.root);subdivision=undefined;setMode(edit.root,undefined,false);directDigits=undefined;
      clearGridEdit();
      if(edit.mouse&&!stepOnConfirm){const before=adapter.actual?.()??config.value;adapter.cancel(config.value);grid.complete(before,adapter.actual?.()??config.value);rememberSlider(edit.root);}
      else{rememberSlider(edit.root);adapter.commit(current.next);grid.complete(current.next,adapter.actual?.()??current.next);}
      if(edit.mouse){mb4Counts.set(edit.root,value);mb4Preferences.save(edit.root,value);mb4Active.set(edit.root,grid);lastGridDenominator=value;saveMB4Denominator(value);}
      saveSliderState(edit.root);adapter.refreshDisplay?.();return;
    }
    if(event.button===0&&event.ctrlKey&&!event.altKey&&!event.shiftKey&&!event.metaKey&&event.pointerType!=='touch'&&!amountDial&&!spatial&&!shortcutRoot&&!drag?.configuring){
      const track=event.target instanceof Element?event.target.closest<HTMLElement>('.value-range-box'):null;
      const root=track?.querySelector<HTMLElement>('[data-value-drag]'),adapter=root?adapters.get(root):undefined;
      if(track&&root&&adapter?.head&&adapter.bounds&&!(root instanceof HTMLInputElement&&root.disabled)){
        if(drag)finish();if(drag)return;
        const bounds=adapter.bounds(),rect=track.getBoundingClientRect();
        if(rect.width>0&&Number.isFinite(bounds.max-bounds.min)&&bounds.max>bounds.min){
          const config=adapter.read();if(!config)return;
          const current:Drag={id:event.pointerId,root,adapter,config,x:event.clientX,y:event.clientY,active:false,configuring:false,baseline:config.value,released:false,next:config.value,head:{left:rect.left,width:rect.width,min:bounds.min,max:bounds.max,start:adapter.actual?.()??config.value}};
          drag=current;activate(current,event);suppressClick=true;sampleHead(current,event.clientX);return;
        }
      }
    }
    if(event.pointerType!=='touch'&&(event.button===0||event.button===2)&&!amountDial){
      const field=numericInput(event.target),local=rootFor(event.target,field);
      const remote=!local&&!shortcutRoot&&!speedReadout&&!spatial&&!drag?.configuring&&!operationLocked&&!multiplierEdit&&lastSliderPress?.(event)?lastSliderRoot():undefined;
      const root=remote??local,source=remote?numericInput(remote):field;
      if(remote&&restoreSliderState(remote))adapters.get(remote)?.refreshDisplay?.();
      const adapter=root&&!root.closest('[data-range-control]')?(adapterFor(root)??(source?inputAdapter(source):undefined)):undefined;
      if(root&&adapter&&(adapter.actual||adapter.buttonStep)&&!drag?.configuring){
        if(drag?.root!==root){if(drag)finish();const config=adapter.read();if(!config)return;lastPoint={x:event.clientX,y:event.clientY};pointerKnown=true;drag={id:event.pointerId,root,adapter,config,x:lastPoint.x,y:lastPoint.y,active:false,selected:modeFor(root),configuring:false,baseline:config.value,released:false,next:config.value};activate(drag,event);}
        const current=drag!;if(modeFor(root)==='multiply')subdivision=undefined;else if(!subdivision){const axis=buttonAxes.get(root);if(axis){axis.root=root;subdivision=axis;}}stop(event);claimUIPress(event.pointerId,event.pointerType,event.buttons);stopHold();current.released=false;
        if(remote)routedPress={id:event.pointerId,button:event.button,modifiers:modifiers(event)};
        const factor=event.button===2?2:.5;
        if(modeFor(root)==='fraction')current.selected='fraction';
        const tick=()=>{if(drag!==current||!current.root.isConnected){stopHold();return;}adjustActiveValueDrag(factor);};
        tick();if(drag===current){const repeat=()=>{if(!held||held.owner!==current)return;tick();if(held?.owner===current)held.timer=setTimeout(repeat,holdInterval());};held={owner:current,button:event.button,timer:setTimeout(repeat,180)};}return;
      }
      if(buttonDriven(drag)&&drag?.active&&!drag.configuring){if(operationLocked)exitLocked();else finish();}
    }
    if(amountDial&&drag===amountOwner){const target=event.target instanceof Element?event.target.closest<HTMLElement>('[data-value-drag]'):null;if(event.button!==0||!target||!amountDial.contains(target))return;suspended.push(drag!);drag=undefined;}
    if(multiplierEdit&&event.button===0){stop(event);claimUIPress(event.pointerId,event.pointerType,event.buttons);acceptMultiplier();suppressClick=true;return;}
    if(event.button!==0||event.pointerType==='touch')return;
    if(operationLocked&&drag?.active&&!relative.active){stop(event);exitLocked();suppressClick=true;return;}
    if(drag?.selected&&relative.active){stop(event);if(drag.released){confirmSliding();suppressClick=true;}return;}
    const field=numericInput(event.target),root=rootFor(event.target,field);
    const mode:SelectionMode|undefined=event.ctrlKey&&!event.altKey?'multiply':undefined;
    if(drag?.selected&&!(operationLocked&&!relative.active)){if(!drag.root.isConnected){finish(true);}else if(mode&&root===drag.root){stop(event);if(mode===drag.selected)finish();else{drag.selected=mode;lastPoint={x:event.clientX,y:event.clientY};drag.root.dataset.valueDragSelected=mode;startSliding(drag);}suppressClick=true;return;}else if(!root||root.closest('[data-range-control]')){if(root){stop(event);suppressClick=true;}return;}else finish();}
    const paused=drag?.configuring?drag:undefined;
    if(paused){if(!root||root===paused.root||!paused.adapter.configure?.owns?.(root))return;}else{if(drag?.active){if(operationLocked&&!relative.active){if(root===drag.root){stop(event);startSliding(drag);return;}if(!root||root.closest('[data-range-control]'))return;finish();}else{stop(event);confirmSliding();return;}}finish(true);}
    suppressClick=false;if(!root||root.closest('[data-range-control]'))return;const adapter=adapterFor(root)??(field?inputAdapter(field):undefined),config=adapter?.read();if(!adapter||!config)return;
    if(paused){suspended.push(paused);drag=undefined;}
    lastPoint={x:event.clientX,y:event.clientY};pointerKnown=true;drag={id:event.pointerId,root,adapter,config,x:event.clientX,y:event.clientY,active:false,selected:mode,configuring:false,baseline:config.value,released:false,next:config.value};
    if(drag.selected||config.activation!=='drag')activate(drag,event);
  });
  const sampleHead=(current:Drag,x:number)=>{
    const head=current.head;if(!head||!current.adapter.head)return;
    const ratio=Math.max(0,Math.min(1,(x-head.left)/head.width)),step=current.adapter.head.step();
    const raw=head.min+ratio*(head.max-head.min);
    const next=Number(Math.max(head.min,Math.min(head.max,ratio===1?head.max:step>0?head.min+Math.round((raw-head.min)/step)*step:raw)).toPrecision(12));
    const before=current.adapter.actual?.()??current.next;
    if(next!==before&&current.adapter.head.input(next))current.next=current.adapter.actual?.()??next;
  };
  window.addEventListener('pointermove',event=>{const current=drag;if(!current?.head||current.id!==event.pointerId)return;if(!current.root.isConnected){finish(true);return;}stop(event);sampleHead(current,event.clientX);},true);
  const move=(event:MouseEvent|PointerEvent)=>{
    if(amountDial&&drag===amountOwner)return;
    if(buttonDriven(drag))return;
    if(multiplierEdit){
      if(!drag?.root.isConnected){finish(true);return;}
      stop(event);if(multiplierEdit.text!==undefined||!relative.locked)return;
      const point=relative.locked?relative.sample(event):{x:event.clientX,y:event.clientY},config={...amountConfig(),value:multiplierEdit.baseline};
      const next=horizontalValue(config,point.x-multiplierEdit.x);
      if(multiplier!==next){multiplier=next;showMultiplier();}return;
    }
    const current=drag;if(!current||current.configuring)return;
    if(current.active){if(!relative.active&&(current.selected||operationLocked))return;stop(event);if(current.text!==undefined||!relative.locked)return;}
    if(!current.root.isConnected){finish(true);return;}
    if(!current.active){if(Math.abs(valueDragDistance(current.config,event.clientX-current.x,event.clientY-current.y))<4)return;activate(current,event);if(!relative.locked)return;}
    stop(event);const point=relative.sample(event);lastPoint={x:event.clientX,y:event.clientY};
    const config=current.config,unit=valueDragUnit(config),distance=valueDragDistance(config,point.x-current.x,point.y-current.y);
    if(referenceBounds.has(current.root)||subdivision?.root===current.root||grids.has(current.root)||current.selected||incrementAmount(current)!==1){
      const step=config.pixelsPerStep??9,count=Math.trunc(distance/step);if(!count)return;
      shiftOrigin(current,count*step);adjustActiveValueDrag(count>0?2:.5,Math.min(Math.abs(count),100),false);return;
    }
    const bounded=Math.max(config.min===undefined?-Infinity:(config.min-config.value)/unit,Math.min(config.max===undefined?Infinity:(config.max-config.value)/unit,distance));
    // Shift the origin by discarded movement, keeping the original sensitivity
    // and fractional steps so reversing at either limit responds immediately.
    const overflow=distance-bounded;
    if(overflow)shiftOrigin(current,overflow);
    const next=horizontalValue(config,bounded);if(next!==current.next){const before=current.adapter.actual?.()??current.next;current.next=next;current.adapter.input(next);const actual=current.adapter.actual?.()??next;if(before!==actual)recent.set(current.root,[before,actual]);}
  };
  relative.observeMove(move);
  interactionEvent('pointerup',event=>{if(drag?.head&&drag.id===event.pointerId&&event.button===0){stop(event);sampleHead(drag,event.clientX);finish();suppressClick=true;return;}if(event.pointerType!=='touch'&&sideUp(event))return;if(held&&event.button===held.button){const current=held.owner;stopHold();stop(event);suppressClick=true;current.released=true;if(drag===current&&!multiplierEdit)confirmSliding();return;}if(routedPress?.id===event.pointerId&&routedPress.button===event.button){stop(event);suppressClick=true;return;}if(buttonDriven(drag))return;if(amountDial&&drag===amountOwner||operationLocked&&!relative.active||drag?.configuring||drag?.id!==event.pointerId||event.button!==0)return;if(drag.selected&&drag.released)return;if(!drag.active){finish();return;}stop(event);drag.released=true;suppressClick=true;if(drag.root.hasPointerCapture(drag.id))drag.root.releasePointerCapture(drag.id);});
  window.addEventListener('mouseup',event=>{if(buttonDriven(drag))return;if((!amountDial||drag!==amountOwner)&&drag?.active&&relative.active&&!drag.selected&&!drag.configuring&&event.button===0){drag.released=true;suppressClick=true;stop(event);if(drag.root.hasPointerCapture(drag.id))drag.root.releasePointerCapture(drag.id);}},true);
  window.addEventListener('mousedown',event=>{if(buttonDriven(drag))return;if(amountDial&&drag===amountOwner)return;if(event.button===0&&multiplierEdit){stop(event);acceptMultiplier();suppressClick=true;return;}if(relative.locked&&drag?.active&&!drag.configuring&&event.button===0){stop(event);if(drag.released)confirmSliding();}},true);
  window.addEventListener('dragstart',event=>{if(!amountDial&&drag&&!drag.selected)stop(event);},true);
  interactionEvent('pointercancel',event=>{if(drag?.head&&drag.id===event.pointerId){finish(true);return;}sidePress=undefined;if(held){stopHold();finish(true);return;}if(!amountDial&&drag?.id===event.pointerId&&!drag.selected&&!drag.configuring&&!relative.active&&!operationLocked)finish(true);});
  window.addEventListener('lostpointercapture',event=>{if(!amountDial&&drag?.id===event.pointerId&&!drag.active)finish(true);},true);
  const resume=(accept=true)=>{const current=drag;if(!current?.configuring)return;current.configuring=false;current.adapter.configure?.close(accept);const config=current.adapter.read();if(!config){finish(true);return;}current.config=config;current.next=config.value;current.released=true;suppressClick=false;current.root.dataset.mathActive='';startSliding(current);};
  const gridBounds=(current:Drag)=>{
    const bounds=current.adapter.bounds?.(),custom=referenceBounds.get(current.root)??customGridBounds.get(current.root),low=Math.max(custom?.low??-Infinity,bounds?.min??current.config.min??0),high=Math.min(custom?.high??Infinity,bounds?.max??current.config.incrementMaximum??current.config.max??Infinity);
    if(high===undefined||!Number.isFinite(high)||!Number.isFinite(low)||high<=low){reportSystemMessage('Fractional grid requires a finite slider range.');return;}
    return {low,high};
  };
  const applyGrid=(current:Drag,grid:FractionGrid,target:ReturnType<FractionGrid['directTarget']>)=>{
    const before=current.adapter.actual?.()??current.next,next=target.target;
    if(!grid.apply(target,()=>{
      if(current.adapter.subdivide)return current.adapter.subdivide(next);
      if(current.adapter.text)return current.adapter.text.accept(String(next));
      return false;
    },()=>current.adapter.actual?.()??next))return false;
    current.next=current.adapter.actual?.()??next;rememberValue(current,before);current.adapter.refreshDisplay?.();return true;
  };
  const stepGrid=(current:Drag,grid:FractionGrid,direction:1|-1,count=1)=>{
    const bounds=gridBounds(current);if(!bounds)return false;
    const value=current.adapter.actual?.()??current.next;
    return applyGrid(current,grid,grid.step(value,bounds,direction,count*Math.max(1,Math.round(incrementAmount(current)))));
  };
  const adjustActiveValueDrag=(factor:number,count=1,rebase=true)=>{
   const current=drag;if(amountDial&&current===amountOwner||!current?.active||current.configuring)return false;
   if(!current.root.isConnected){finish(true);return false;}
   if(multiplierEdit){
    multiplier=Math.max(amountConfig().min,Math.min(amountConfig().max,Number((multiplier*factor).toPrecision(12))));
    multiplierEdit.text=undefined;multiplierEdit.baseline=multiplier;multiplierEdit.x=relative.locked?relative.sample({clientX:0,clientY:0}).x:lastPoint.x;
    showMultiplier();return true;
   }
   if(subdivision?.root===current.root){
    const axis=subdivision;
    for(let i=0;i<count;i++){
      const index=axis.index+(factor>1?1:-1),offset=index+axis.entrySide;
      const endpoint=offset>=0?axis.high:axis.low;
      const next=offset*axis.entrySide>=1?(axis.entrySide>0?axis.high:axis.low):Number((endpoint+((axis.low+axis.high)/2-endpoint)*2**(-Math.abs(offset))).toPrecision(12));
      const before=current.adapter.actual?.()??current.next;
      if(current.adapter.subdivide){if(!current.adapter.subdivide(next))break;}else current.adapter.input(next);
      axis.index=index;current.next=next;
      if(before!==next)recent.set(current.root,[before,next]);
    }
    if(operationLocked&&!relative.active)checkpoint(current);
    if(rebase){const point=relative.position;current.x=point.x;current.y=point.y;}return true;
   }
   const dynamic=current.selected==='fraction'||buttonDriven(current)&&modeFor(current.root)==='fraction';
   const denominator=dynamic?Math.max(1,Math.round(amountFor(current.root,'fraction'))):grids.get(current.root)?.denominator;
   if(denominator&&current.selected!=='multiply'){
    if(current.text!==undefined){if(!current.adapter.text?.accept(current.text))return true;current.text=undefined;}
    let grid=grids.get(current.root);
    if(!grid||grid.denominator!==denominator){grid=new FractionGrid(denominator,undefined,false);}
    if(!stepGrid(current,grid,factor>1?1:-1,count))return true;
    if(operationLocked&&!relative.active)checkpoint(current);return true;
   }
   grids.get(current.root)?.forget();
   const before=current.adapter.actual?.()??current.next;
   const base=arithmeticBases.get(current.root),multiply=amountFor(current.root,'multiply');
   const step=arithmeticStep(factor>1?1:-1,current.selected,incrementAmount(current),multiply,count,base),delta=step.delta;
   if(current.selected==='multiply')factor=step.factor;
   const point=relative.position;
   if(current.text!==undefined){if(!current.adapter.text?.accept(current.text))return true;const config=current.adapter.read();if(!config){finish(true);return true;}current.text=undefined;current.config=config;current.next=config.value;}
   const lockedBounds=referenceBounds.get(current.root);
   if(lockedBounds){
    const value=current.adapter.actual?.()??current.next;
    const next=Number(Math.max(lockedBounds.low,Math.min(lockedBounds.high,delta!==undefined?value+delta:lockedBounds.high-(lockedBounds.high-value)/factor)).toPrecision(12));
    if(current.adapter.subdivide){if(!current.adapter.subdivide(next))return true;}else if(current.adapter.text){if(!current.adapter.text.accept(String(next)))return true;}else current.adapter.input(next);
    current.next=current.adapter.actual?.()??next;current.config={...current.config,value:current.next};
   }else if(delta!==undefined?current.adapter.increment:current.adapter.scale){
    const config=delta!==undefined?current.adapter.increment!(delta):current.adapter.scale!(factor);if(!config)return true;
    current.config=config;current.next=config.value;
   }else{
    const config={...current.config,value:current.next},next=horizontalValue(config,(delta??(config.value*factor-config.value))/valueDragUnit(config));
    current.next=next;current.config={...config,value:next};current.adapter.input(next);
   }
   const actual=current.adapter.actual?.()??current.next;if(before!==actual)recent.set(current.root,[before,actual]);
   if(operationLocked&&!relative.active)checkpoint(current);
   if(rebase){current.x=point.x;current.y=point.y;}return true;
  };
  scaleActiveValueDrag=factor=>buttonDriven(drag)?false:subdivision?.root===drag?.root&&!!subdivision?true:adjustActiveValueDrag(factor);
  const draftKey=(key:string,text?:string)=>/^[\d.,+*/()-]$/.test(key)||key==='Backspace'||key==='Delete'||text!==undefined&&/^[eE]$/.test(key);
  const editDraft=(current:Drag,event:KeyboardEvent)=>{
    stop(event);
    const key=event.key;
    if(event.repeat&&key!=='Backspace'&&key!=='Delete')return;
    const before=current.text??'';
    current.text=key==='Backspace'?before.slice(0,-1):key==='Delete'?'':before+(key===','?'.':key);
    current.adapter.text?.input(current.text);
    if(!buttonDriven(current))return;
    clearTyping();
    if(current.root===speedReadout||/[+*/()-]/.test(current.text.slice(1)))return;
    typingTimer=setTimeout(()=>{typingTimer=undefined;if(drag===current&&current.text!==undefined)confirmSliding();},800);
  };
  interactionEvent('keyup',event=>{
    if(event.key==='Control'&&pendingReference){
      const owner=pendingReference;pendingReference=undefined;
      const adapter=adapters.get(owner);
      if(owner.isConnected&&adapter?.head&&!drag)toggleReference(owner,adapter,'Control');
    }
    if(routedPress&&held&&modifiers(event)!==routedPress.modifiers){const current=held.owner;stopHold();current.released=true;if(drag===current)finish();}
    if(event.key==='.'&&periodPress){const press=periodPress;periodPress=undefined;stop(event);if(!press.chosen&&press.root.isConnected){if(arithmeticBases.has(press.root))arithmeticBases.delete(press.root);else arithmeticBases.set(press.root,{value:press.value});saveSliderState(press.root);refreshCursor();}return;}
    if(event.key==='Shift'&&pendingSettingShift){
      pendingSettingShift=false;stop(event);
      if(!speedReadout)return;
      if(drag?.root===speedReadout)finish();
      if(!drag)speedReadout.click();
      return;
    }
    if(event.key==='Alt'&&altConsumed){altConsumed=false;stop(event);return;}
    if(event.key==='Alt'&&drag?.active&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey){stop(event);return;}
    if(event.key==='Enter'&&enterHeld){enterHeld=false;stop(event);}
  });
  function handleSliderKey(event:KeyboardEvent){
   if(event.key!=='Control')pendingReference=undefined;
   if(event.key==='Control'&&drag?.head){stop(event);return;}
   if(getWindowGesture()&&!getSpatialValueDrag())return;
   if(event.key!=='Shift')pendingSettingShift=false;
   const shortcut=({pause:'e',insert:'a',pageup:'d'} as Record<string,string>)[event.key.toLowerCase()];
   // The open setting owns keyboard text before hover/grid shortcuts.
   if(speedReadout&&!amountDial&&!multiplierEdit&&!drag?.configuring&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&!event.isComposing){
    const key=event.key;
    // Shift can produce /, +, * or parentheses. Only a tap toggles the dial.
    if(key==='Shift'&&amountSetting){
      stop(event);
      if(!event.repeat){
        selectionLatch.use();stopHold();
        if(speedReadout.dataset.mathActive!==undefined&&drag?.root!==speedReadout)cancelSettingDial?.();
        else pendingSettingShift=true;
      }
      return;
    }
    if(draftKey(key,drag?.root===speedReadout?drag.text:undefined)){
      if(drag?.root!==speedReadout){if(drag)finish();if(drag)return;const root=speedReadout,adapter=adapterFor(root),config=adapter?.read();if(!adapter||!config)return;drag={id:-1,root,adapter,config,x:lastPoint.x,y:lastPoint.y,active:false,configuring:false,baseline:config.value,released:true,next:config.value};activate(drag);}
      if(drag)editDraft(drag,event);
      return;
    }
    if(drag?.root===speedReadout&&drag.text!==undefined&&(key==='Enter'||key==='Escape')){stop(event);if(key==='Escape')finish(true);else if(!event.repeat){enterHeld=true;confirmSliding();}return;}
   }
   const spatial=spatialForInput();
   if(spatial&&!amountDial&&!speedReadout&&!multiplierEdit&&!drag?.configuring){
    const windowKey=!event.ctrlKey&&!event.altKey&&!event.metaKey&&!event.isComposing;
    const plain=windowKey&&!event.shiftKey;
    if(windowKey&&['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(event.key)){
      if(gridEdit){stop(event);return;}
      stop(event);if(event.repeat)return;
      if(drag?.root===spatial.root){if(drag.text!==undefined&&!drag.adapter.text?.accept(drag.text))return;drag.text=undefined;finish();}
      if(spatial.selectAxis(event.key==='ArrowUp'||event.key==='ArrowDown'?'y':'x')){recent.delete(spatial.root);arithmeticBases.delete(spatial.root);buttonAxes.delete(spatial.root);grids.delete(spatial.root);customGridBounds.delete(spatial.root);referenceBounds.delete(spatial.root);subdivision=undefined;}
      spatial.beginAdjustment();return;
    }
    if(windowKey&&!gridEdit&&(event.key==='Escape'||event.key==='Enter'&&drag?.text===undefined)){
      stop(event);spatial.finish(event.key==='Escape');return;
    }
    if((plain&&/^[\d.,+*/()-]$/.test(event.key))||(!event.altKey&&!event.metaKey&&shortcut!==undefined&&shortcut!=='a')){
      spatial.beginAdjustment();refreshCursor();
    }
   }
   if(gridEdit&&!event.metaKey&&!event.isComposing){
    if(event.key==='Escape'){stop(event);clearGridEdit();return;}
    if(/^\d$/.test(event.key)||event.key==='Backspace'||event.key==='Delete'){stop(event);if(!event.repeat){gridEdit.digits=event.key==='Backspace'?gridEdit.digits.slice(0,-1):event.key==='Delete'?'':(gridEdit.digits+event.key).slice(0,6);showGrid();}return;}
   }
   const owner=speedReadout??spatial?.root??cursorRoot??drag?.root;
   if(owner&&owner!==speedReadout&&event.key==='.'&&!event.ctrlKey&&!event.shiftKey&&!event.altKey&&!event.metaKey&&!event.isComposing&&!amountDial&&!multiplierEdit&&!gridEdit&&!drag?.configuring&&drag?.text===undefined){
     const adapter=adapterFor(owner)??(numericInput(owner)?inputAdapter(owner as HTMLInputElement):undefined);
     if(adapter&&(adapter.actual||adapter.buttonStep)){
       stop(event);if(event.repeat)return;stopHold();if(drag)finish();if(drag)return;
       const config=adapter.read();if(!config)return;const value=adapter.actual?.()??config.value;if(adapter.actual)adapter.cancel(config.value);if(Number.isFinite(value))periodPress={root:owner,value,chosen:false};
        return;
     }
    }
    if(owner&&owner!==speedReadout&&!event.altKey&&!event.metaKey&&!event.isComposing&&!amountDial&&!multiplierEdit&&!drag?.configuring&&drag?.text===undefined&&(event.key==='Shift'||event.key==='Control')){
    const adapter=adapterFor(owner)??(numericInput(owner)?inputAdapter(owner as HTMLInputElement):undefined);
    if(adapter&&(adapter.actual||adapter.buttonStep)){
      stop(event);if(event.repeat)return;stopHold();if(drag)finish();if(drag)return;
      // Ctrl alone toggles the reference. Ctrl+click only positions the head.
      if(event.key==='Control'&&adapter.head){pendingReference=owner;return;}
      toggleReference(owner,adapter,event.key);return;
    }
   }
   if(owner&&!event.altKey&&!event.metaKey&&!event.isComposing&&!amountDial&&!multiplierEdit&&!drag?.configuring&&drag?.text===undefined&&shortcut!==undefined&&!(shortcut==='a'&&(event.ctrlKey||event.shiftKey))){
    const adapter=adapterFor(owner)??(numericInput(owner)?inputAdapter(owner as HTMLInputElement):undefined);
    if(adapter&&(adapter.actual||adapter.buttonStep)){
      stop(event);if(event.repeat)return;stopHold();if(drag)finish();if(drag)return;
      if(shortcut==='a'){const before=compressedDisplay;setCompressedDisplay(!before);universalHistory.record('ui.sliderDisplay',before,!before,['ui'],universalHistory.contextPath);return;}
      if(shortcut==='d'){openSetting(owner,'rate',lastPoint);return;}
      if(shortcut==='e'){beginGrid(owner,adapter);return;}

    }
   }
   if(!event.ctrlKey&&!event.altKey&&!event.metaKey&&!event.shiftKey&&!event.isComposing&&!amountDial&&!multiplierEdit&&!drag?.configuring){
    const gridRoot=speedReadout??spatial?.root??cursorRoot;
    const grid=gridRoot?grids.get(gridRoot):undefined;
    if(gridRoot&&grid?.direct&&modeFor(gridRoot)!=='multiply'&&/^\d$/.test(event.key)){
      stop(event);if(event.repeat)return;stopHold();if(drag)finish();
      const adapter=adapterFor(gridRoot)??(gridRoot instanceof HTMLInputElement?inputAdapter(gridRoot):undefined),config=adapter?.read();if(!adapter||!config)return;
      drag={id:-1,root:gridRoot,adapter,config,x:lastPoint.x,y:lastPoint.y,active:false,configuring:false,baseline:config.value,released:true,next:config.value};activate(drag);
      const bounds=gridBounds(drag);if(!bounds){finish(true);return;}const now=Date.now();
      const combined=directDigits?.root===gridRoot&&now-directDigits.time<700?directDigits.text+event.key:event.key;
      directDigits={root:gridRoot,text:Number(combined)<=grid.maxIndex(bounds)?combined:event.key,time:now};
      if(applyGrid(drag,grid,grid.directTarget(Number(directDigits.text),bounds)))confirmSliding();else finish(true);return;
    }
   }
   if((cursorRoot||buttonDriven(drag)||spatial)&&['Control','Shift','Alt'].includes(event.key)&&!(event.key==='Shift'&&event.altKey)&&!amountSetting&&!speedReadout&&!amountDial&&!multiplierEdit&&!drag?.configuring)return;
   if(event.key==='Alt'&&!event.repeat&&!event.ctrlKey&&!event.shiftKey&&!event.metaKey&&!drag?.configuring&&!multiplierEdit&&!amountDial){
    if(cursorRoot||buttonDriven(drag)||spatial){
     stop(event);altConsumed=true;stopHold();if(drag&&buttonDriven(drag)){finish();if(drag)return;}
     setMode(cursorRoot??spatial?.root);subdivision=undefined;if(cursorRoot)buttonAxes.delete(cursorRoot);return;
    }
    // Preserve the legacy free-pointer latch for non-button-driven controls.
    if(drag?.active){stop(event);altConsumed=true;if(operationLocked){exitLocked();}else{operationLocked=true;confirmSliding();}return;}
   }
   if((event.key==='Control'||event.key==='Shift'&&event.ctrlKey)&&!event.repeat&&!event.metaKey&&!event.altKey&&!multiplierEdit&&!amountDial&&!drag?.configuring){
    const divide=event.shiftKey||event.key==='Shift';
    if(!divide&&cursorRoot&&(!drag?.active||drag.root!==cursorRoot)&&!operationLocked){
      const root=cursorRoot;if(drag)finish();buttonAxes.delete(root);setMode(root,'multiply');refreshCursor();stop(event);return;
    }
    if(!drag?.active&&(pointerKnown||spatial)){
      const target=document.elementFromPoint(lastPoint.x,lastPoint.y),field=numericInput(target),root=rootFor(target,field);
      const adapter=root&&!root.closest('[data-range-control]')?(adapterFor(root)??(field?inputAdapter(field):undefined)):undefined;
      if(root&&adapter&&(!divide||recent.has(root))){finish();const config=adapter.read();if(config){drag={id:-1,root,adapter,config,x:lastPoint.x,y:lastPoint.y,active:false,selected:divide?undefined:'multiply',configuring:false,baseline:config.value,released:true,next:config.value};activate(drag);if(!divide){if(buttonDriven(drag)){setMode(drag.root,drag.selected);}stop(event);return;}}}
    }else if(drag?.active&&!divide){
      const current=drag;subdivision=undefined;current.selected='multiply';if(buttonDriven(current)){setMode(current.root,current.selected);buttonAxes.delete(current.root);}if(current.selected)current.root.dataset.valueDragSelected=current.selected;else delete current.root.dataset.valueDragSelected;current.config={...current.config,value:current.next};const point=relative.position;current.x=point.x;current.y=point.y;if(!relative.active)startSliding(current);stop(event);return;
    }
   }
   if(event.key==='Enter'&&enterHeld){stop(event);return;}

   if(amountDial&&drag===amountOwner){if(event.key==='Shift'&&!event.repeat){stop(event);void toggleAmountDial();}else if(event.key==='Escape'){stop(event);endMultiplier(true);}return;}
   if(multiplierEdit){
    if(event.key==='Shift'&&!event.repeat){stopHold();stop(event);void toggleAmountDial();return;}
    if(amountDial&&event.key!=='Escape')return;
    if(event.key==='Escape'){stop(event);endMultiplier(true);return;}
    if(event.key==='Enter'){stop(event);enterHeld=true;if(!event.repeat)acceptMultiplier();return;}
    if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.isComposing){
     const key=event.key;
     if(/^[\d.,+*/()-]$/.test(key)||key==='Backspace'||key==='Delete'||multiplierEdit.text!==undefined&&/^[eE]$/.test(key)){
      stop(event);const before=multiplierEdit.text??'';multiplierEdit.text=key==='Backspace'?before.slice(0,-1):key==='Delete'?'':before+(key===','?'.':key);
      const value=parseNumericExpression(multiplierEdit.text);if(multiplierEdit.text.trim()&&Number.isFinite(value))multiplier=Math.max(amountConfig().min,Math.min(amountConfig().max,value));showMultiplier();return;
     }
     if(key==='ArrowLeft'||key==='ArrowRight'){stop(event);multiplier=horizontalValue({...amountConfig(),value:multiplier},key==='ArrowRight'?9:-9);multiplierEdit.text=String(multiplier);showMultiplier();return;}
    }
    return;
   }
   if(event.key==='Shift'&&!event.repeat&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&suspended.length){stop(event);selectionLatch.use();finish();resume();return;}
   if(!drag?.active&&(speedReadout||pointerKnown||spatial)&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.isComposing&&/^[\d.,+*/()-]$/.test(event.key)){
    const target=document.elementFromPoint(lastPoint.x,lastPoint.y),field=numericInput(target),root=speedReadout??rootFor(target,field);
    const adapter=root&&!root.closest('[data-range-control]')?(adapterFor(root)??(field?inputAdapter(field):undefined)):undefined;
    if(root&&adapter?.text&&(adapter.actual||adapter.buttonStep)){
      finish();const config=adapter.read();if(config){drag={id:-1,root,adapter,config,x:lastPoint.x,y:lastPoint.y,active:false,selected:modeFor(root),configuring:false,baseline:config.value,released:true,next:config.value};activate(drag);}
    }
   }
   if(event.key==='Shift'&&!event.repeat&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&!drag?.configuring&&cursorRoot&&cursorRoot!==speedReadout){stop(event);selectionLatch.use();stopHold();openSetting(cursorRoot,modeFor(cursorRoot)??'increment',lastPoint);return;}
   if(!drag?.active&&!speedReadout&&!amountDial&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey&&!gridEdit&&(event.key==='ArrowLeft'||event.key==='ArrowRight')){
    const root=spatial?.root??cursorRoot;
    if(root&&(spatial||grids.has(root))){
     const adapter=adapterFor(root)??(numericInput(root)?inputAdapter(root as HTMLInputElement):undefined),config=adapter?.read();
     if(adapter&&config){drag={id:-1,root,adapter,config,x:lastPoint.x,y:lastPoint.y,active:false,selected:modeFor(root),configuring:false,baseline:config.value,released:true,next:config.value};activate(drag);stop(event);adjustActiveValueDrag(event.key==='ArrowRight'?2:.5);finish();return;}
    }
   }
   const current=drag;if(!current?.active)return;
   if((event.key==='Shift'&&event.ctrlKey||event.key==='Control'&&event.shiftKey)&&!event.repeat&&!event.metaKey&&!event.altKey&&!current.configuring){
    stop(event);selectionLatch.use();
    const pair=recent.get(current.root);if(!pair)return;
    current.selected=undefined;setMode(current.root);subdivision={root:current.root,low:Math.min(...pair),high:Math.max(...pair),index:0,entrySide:(current.adapter.actual?.()??current.next)>= (pair[0]+pair[1])/2?1:-1};
    delete current.root.dataset.valueDragSelected;
    if(buttonDriven(current)&&subdivision)buttonAxes.set(current.root,subdivision);
    const point=relative.position;current.x=point.x;current.y=point.y;return;
   }
   if(event.key==='Shift'&&!event.repeat&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!current.configuring&&loadAmountDial){stopHold();stop(event);selectionLatch.use();toggleMultiplier(current.selected??'increment');return;}
   if(event.key==='Shift'&&!event.ctrlKey&&!event.metaKey&&(event.altKey||current.configuring)&&current.adapter.configure){stop(event);selectionLatch.use();if(event.repeat)return;if(current.text!==undefined){if(!current.adapter.text?.accept(current.text))return;current.text=undefined;}if(current.configuring){resume();}else{current.configuring=true;relative.stop();suppressClick=false;document.documentElement.classList.remove('value-dragging');current.adapter.configure.open(resume);}return;}
   if(!current.configuring&&(event.key==='ArrowLeft'||event.key==='ArrowRight')&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey&&!event.isComposing){
    stop(event);const point=relative.position;
    if(current.text!==undefined){if(!current.adapter.text?.accept(current.text))return;const config=current.adapter.read();if(!config){finish(true);return;}current.text=undefined;current.config=config;current.next=config.value;current.x=point.x;current.y=point.y;}
    if(subdivision?.root===current.root||grids.has(current.root)||current.selected||incrementAmount(current)!==1){adjustActiveValueDrag(event.key==='ArrowRight'?2:.5);return;}
    const config={...current.config,value:current.next},step=config.step&&config.step>0?config.step:1;
    const next=horizontalValue(config,(event.key==='ArrowRight'?1:-1)*step/valueDragUnit(config));
    // Keyboard and mouse share one parameter and origin: returning to the mouse
    // must continue from this step instead of restoring the previous sample.
    shiftOrigin(current,valueDragDistance(current.config,point.x-current.x,point.y-current.y)-(next-current.config.value)/valueDragUnit(current.config));
    if(next!==current.next){const before=current.next;current.next=next;current.adapter.input(next);rememberValue(current,before);if(operationLocked&&!relative.active)checkpoint(current);}return;
   }
   if(!current.configuring&&current.adapter.text&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.isComposing){
    const key=event.key;
    if(draftKey(key,current.text)){editDraft(current,event);return;}
    if(current.text!==undefined&&key.length===1){stop(event);return;}
   }
   if(event.key==='Enter'&&!current.configuring&&!event.ctrlKey&&!event.metaKey&&!event.altKey){stop(event);enterHeld=true;if(!event.repeat)confirmSliding();return;}
   if(event.key==='Escape'){stop(event);finish(true);}
  }
  interactionEvent('keydown',event=>handleSliderKey(event));
  window.addEventListener('contextmenu',event=>{if(routedPress?.button===2){stop(event);return;}const target=event.target;const field=numericInput(target),root=rootFor(target,field);const adapter=root?adapterFor(root):undefined;if(root&&!root.closest('[data-range-control]')&&(adapter?.actual||adapter?.buttonStep||field&&!adapter))stop(event);},true);
  window.addEventListener('click',event=>{if((!amountDial||drag!==amountOwner)&&suppressClick&&event.detail>0){suppressClick=false;stop(event);}},true);
  setValueDragShortcutTarget=(root,point,cancel=false)=>{
    if(point){lastPoint=point;pointerKnown=true;}
    if(shortcutRoot!==root){
      const previous=shortcutRoot;
      if(drag&&(drag.root===previous||root&&drag.root!==root))finish(cancel);
      if(gridEdit?.root===previous||root&&gridEdit?.root!==root)clearGridEdit();
      if(sidePress?.root===previous)sidePress=undefined;
      if(periodPress?.root===previous)periodPress=undefined;
      shortcutRoot=root;
    }
    refreshCursor();
  };
  const cancelAll=()=>{pendingReference=undefined;routedPress=undefined;periodPress=undefined;sidePress=undefined;pendingSettingShift=false;clearGridEdit();stopHold();enterHeld=false;altConsumed=false;endMultiplier(true);while(drag)finish(true);getSpatialValueDrag()?.finish(true);};
  window.addEventListener('blur',cancelAll);window.addEventListener(PAGE_INPUT_SUSPEND,cancelAll);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelAll();});
  observeSpatialValueDrag(previous=>{
    if(previous){
      if(gridEdit?.root===previous.root)clearGridEdit();
      if(drag?.root===previous.root){drag.text=undefined;finish();}
      if(cursorRoot===previous.root&&previous.root.isConnected){previous.root.style.setProperty('cursor',previousCursor,previousPriority);cursorRoot=undefined;}
      if(speedReadout)closeSpeed();
      recent.delete(previous.root);arithmeticBases.delete(previous.root);buttonAxes.delete(previous.root);grids.delete(previous.root);customGridBounds.delete(previous.root);referenceBounds.delete(previous.root);
    }
    refreshCursor();
  });
}

