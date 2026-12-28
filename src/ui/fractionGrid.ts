export type GridBounds={low:number;high:number};
type Axis={origin:number;span:number};
type Position={axis:Axis;index:number;offset:number;value:number;clipped:boolean};
type Target=Position&{target:number};
export type FractionGridState={denominator:number;unit?:GridBounds;direct:boolean;hidden:boolean;position?:Position};
export const validGridBounds=(b:unknown):b is GridBounds=>{const v=b as GridBounds|undefined;return !!v&&Number.isFinite(v.low)&&Number.isFinite(v.high)&&v.high>v.low;};
const sameAxis=(a:Axis,b:Axis)=>a.origin===b.origin&&a.span===b.span;
const nearInteger=(n:number)=>Math.abs(n-Math.round(n))<1e-8;
const clamp=(n:number,low:number,high:number)=>Math.max(low,Math.min(high,n));

/** One grid per slider. Integer coordinates survive adapter rounding and commits.
 * The numeric domain, division unit and visible fraction are independent. */
export class FractionGrid{
 hidden=false;
 private position?:Position;
 private pending?:Target;
 readonly denominator:number;
 readonly unit?:GridBounds;
 readonly direct:boolean;
 private initial?:Position;
 constructor(denominator:number,unit?:GridBounds,direct=true){this.denominator=denominator;this.unit=unit;this.direct=direct;}
 snapshot():FractionGridState{
  return {denominator:this.denominator,unit:this.unit,direct:this.direct,hidden:this.hidden,position:this.position};
 }
 static restore(value:unknown):FractionGrid|undefined{
  const state=value as FractionGridState|undefined;
  if(!state||!Number.isSafeInteger(state.denominator)||state.denominator<1||state.denominator>999999||state.unit!==undefined&&!validGridBounds(state.unit))return;
  const grid=new FractionGrid(state.denominator,state.unit,state.direct!==false);grid.hidden=state.hidden===true;
  const pos=state.position;
  if(pos&&pos.axis&&Number.isFinite(pos.axis.origin)&&Number.isFinite(pos.axis.span)&&pos.axis.span>0&&Number.isSafeInteger(pos.index)&&Number.isFinite(pos.offset)&&Math.abs(pos.offset)<=.5&&Number.isFinite(pos.value)&&typeof pos.clipped==='boolean')grid.position=pos;
  return grid;
 }
 private axis(bounds:GridBounds):Axis{
  const {low,high}=this.unit??bounds;
  return {origin:low,span:high-low};
 }
 private raw(value:number,axis:Axis){return (value-axis.origin)/axis.span*this.denominator;}
 private tracked(value:number,axis:Axis){
  const pos=this.position;
  return pos&&sameAxis(pos.axis,axis)&&pos.value===value?pos:undefined;
 }
 /** MB4 uses a frozen unit and doesn't change the current value on setup.
  * Ctrl+MB4 can start between grid marks; preserve that phase for stepping. */
 anchor(value:number,bounds:GridBounds){
  const axis=this.axis(bounds),raw=this.raw(value,axis),index=Math.round(raw);
  this.position={axis,index,offset:nearInteger(raw)?0:raw-index,value,clipped:false};
 }
 begin(){this.initial=this.position&&{...this.position};}
 forget(){this.position=undefined;}
 private target(index:number,offset:number,bounds:GridBounds):Target{
  const axis=this.axis(bounds),raw=axis.origin+axis.span*((index+offset)/this.denominator);
  const target=clamp(Number(raw.toPrecision(12)),bounds.low,bounds.high);
  // Cap the index as well as the value, so holding at a limit never creates
  // an invisible backlog. Reversing immediately returns to the last mark.
  const lo=this.raw(bounds.low,axis)-offset,hi=this.raw(bounds.high,axis)-offset;
  const clipped=index<lo-1e-8||index>hi+1e-8;
  if(clipped){
   index=index>hi?Math.ceil(hi-1e-8):Math.floor(lo+1e-8);
  }
  return {axis,index,offset,target,value:target,clipped};
 }
 directTarget(index:number,bounds:GridBounds){return this.target(index,0,bounds);}
 step(value:number,bounds:GridBounds,direction:1|-1,count=1){
  const axis=this.axis(bounds),pos=this.tracked(value,axis),raw=this.raw(value,axis);
  const index=pos?.index??(nearInteger(raw)?Math.round(raw):direction>0?Math.floor(raw):Math.ceil(raw));
  return this.target(index+direction*count,pos?.offset??0,bounds);
 }
 /** Synchronous preview callbacks may render before the adapter returns. */
 apply(target:Target,write:()=>boolean,actual:()=>number){
  this.pending=target;
  try{
   if(!write())return false;
   this.position={...target,value:actual()};return true;
  }finally{this.pending=undefined;}
 }
 /** Commit rounding is authoritative for the next exact value lookup. */
 complete(before:number,after:number,cancel=false){
  if(cancel){this.position=this.initial?.value===after?this.initial:undefined;this.initial=undefined;return;}
  this.initial=undefined;
  if(this.position?.value===before)this.position.value=after;
 }
 numerator(value:number,bounds:GridBounds){
  const axis=this.axis(bounds),pos=this.pending??this.tracked(value,axis);
  if(pos&&sameAxis(pos.axis,axis))return pos.clipped||pos.offset!==0?undefined:pos.index;
  const raw=this.raw(value,axis);
  return nearInteger(raw)?Math.round(raw):undefined;
 }
 metric(value:number,bounds:GridBounds){
  const axis=this.axis(bounds),index=this.numerator(value,bounds);
  return {text:index===undefined?undefined:`${index}/${this.denominator}`,ratio:(value-bounds.low)/(bounds.high-bounds.low),min:this.raw(bounds.low,axis),max:this.raw(bounds.high,axis)};
 }
 maxIndex(bounds:GridBounds){return Math.max(this.denominator,Math.ceil(this.raw(bounds.high,this.axis(bounds))));}
}
