/** Arrow focus follows the currently focused UI control, not pointer hover.
 * Native text/value widgets and composite widgets keep their own key handling. */
type Direction='ArrowUp'|'ArrowDown'|'ArrowLeft'|'ArrowRight';
type Rect=Pick<DOMRectReadOnly,'left'|'right'|'top'|'bottom'>;
const directions=new Set<string>(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
export function directionalTarget<T>(current:Rect,choices:readonly {target:T;rect:Rect}[],direction:Direction):T|undefined{
 const vertical=direction==='ArrowUp'||direction==='ArrowDown',sign=direction==='ArrowUp'||direction==='ArrowLeft'?-1:1;
 const primary=(r:Rect)=>(vertical?r.top+r.bottom:r.left+r.right)/2;
 const cross=(r:Rect)=>(vertical?r.left+r.right:r.top+r.bottom)/2;
 const bounds=(r:Rect)=>vertical?[r.left,r.right]:[r.top,r.bottom];
 const [start,end]=bounds(current);
 let best:T|undefined,score:readonly number[]|undefined;
 for(const {target,rect} of choices){
  const forward=(primary(rect)-primary(current))*sign;if(forward<=.5)continue;
  const [a,b]=bounds(rect),gap=Math.max(0,start-b,a-end);
  const next=[Number(gap>0),forward+gap*2,Math.abs(cross(rect)-cross(current))];
  if(!score||next.some((value,i)=>value<score![i]&&next.slice(0,i).every((v,j)=>v===score![j]))){best=target;score=next;}
 }
 return best;
}
const controls='button,a[href],input[type="button"],input[type="submit"],input[type="reset"],input[type="checkbox"],[role="button"][tabindex]';
const nativeArrows='[role="combobox"],[role="slider"],[role="spinbutton"],[role="tablist"],[role="listbox"],[role="tree"],[role="grid"],[role="menu"],[role="toolbar"],[contenteditable]:not([contenteditable="false"]),.cm-editor';
const scopes='.panel,#tools,[role="dialog"],[data-input-owner],[data-context-controller],body>header';
function available(control:HTMLElement){return control.tabIndex>=0&&!control.closest('[hidden],[inert],[aria-hidden="true"]')&&!control.matches(':disabled,[aria-disabled="true"]')&&!control.closest(nativeArrows)&&control.getClientRects().length>0&&getComputedStyle(control).visibility==='visible';}
export function routeUIArrowKey(event:Pick<KeyboardEvent,'key'|'defaultPrevented'|'isComposing'|'ctrlKey'|'metaKey'|'altKey'|'shiftKey'|'preventDefault'|'stopImmediatePropagation'>,resolve:()=>{current:Rect;choices:readonly {target:HTMLElement;rect:Rect}[]}|undefined){
 if(event.defaultPrevented||event.isComposing||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||!directions.has(event.key))return false;
 const context=resolve();if(!context)return false;
 // At a boundary, keep the arrow in its current UI scope rather than
 // forwarding it to a world movement binding.
 event.preventDefault();event.stopImmediatePropagation();
 const target=directionalTarget(context.current,context.choices,event.key as Direction);
 if(target){target.focus({preventScroll:true});target.scrollIntoView({block:'nearest',inline:'nearest'});
  if((event.key==='ArrowUp'||event.key==='ArrowDown')&&target.matches('[data-scene-image-action="apply"]'))target.click();
 }
 return true;
}
export function installUIArrowNavigation(blocked:()=>boolean){
 window.addEventListener('keydown',event=>{
  if(blocked())return;
  routeUIArrowKey(event,()=>{
   const focused=document.activeElement;
   if(!(focused instanceof HTMLElement)||!focused.matches(controls)||!available(focused))return;
   const scope=focused.closest('[data-ui-arrow-scope]')??focused.closest('.panel,#tools,[role="dialog"]')??focused.closest(scopes);
   if(!scope)return;
   return {current:focused.getBoundingClientRect(),choices:[...scope.querySelectorAll<HTMLElement>(controls)].filter(control=>control!==focused&&available(control)).map(target=>({target,rect:target.getBoundingClientRect()}))};
  });
 },true);
}
