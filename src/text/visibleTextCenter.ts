import {MOTIF_GRID} from '../properties/pixelMotifs.ts';

/** Bounds use viewport fractions, with y increasing downward. */
export type ScreenTextBounds={left:number;top:number;right:number;bottom:number};

export function mergeVisibleTextBounds(a:ScreenTextBounds|undefined,b:ScreenTextBounds){
 const left=Math.max(0,b.left),top=Math.max(0,b.top),right=Math.min(1,b.right),bottom=Math.min(1,b.bottom);
 if(!(left<right&&top<bottom))return a;
 return a?{left:Math.min(a.left,left),top:Math.min(a.top,top),right:Math.max(a.right,right),bottom:Math.max(a.bottom,bottom)}:{left,top,right,bottom};
}

type TextExtent={bounds:ScreenTextBounds;regions?:readonly ScreenTextBounds[]};
const documents=new Map<object,TextExtent>();
const demandListeners=new Set<()=>void>(),repaintListeners=new Set<()=>void>();
const carrierListeners=new Set<()=>void>();
const viewport={left:0,top:0,right:1,bottom:1};
let world:TextExtent|undefined,enabled=false,carrierEnabled=false,waitForIdle=true,position=viewport,carrierMask=new Uint8Array(MOTIF_GRID*MOTIF_GRID);
export function rasterTextCarrier(bounds:ScreenTextBounds,regions:Iterable<ScreenTextBounds>){
 const mask=new Uint8Array(MOTIF_GRID*MOTIF_GRID),grid=MOTIF_GRID;
 const u=(x:number)=>Math.max(0,Math.min(grid,Math.ceil((x-bounds.left)/(bounds.right-bounds.left)*grid-.5)));
 const v=(y:number)=>Math.max(0,Math.min(grid,Math.ceil((y-bounds.top)/(bounds.bottom-bounds.top)*grid-.5)));
 for(const region of regions){
  const left=u(region.left),right=u(region.right);
  if(right<=left)continue;
  for(let y=v(region.top);y<v(region.bottom);y++)mask.fill(1,y*grid+left,y*grid+right);
 }
 return mask;
}
function publish(){
 let bounds=world?.bounds;
 for(const {bounds:box} of documents.values())bounds=mergeVisibleTextBounds(bounds,box);
 const next=bounds??viewport,{left,top,right,bottom}=next;
 if(carrierEnabled){
  const mask=rasterTextCarrier(next,[...(world?.regions??[]),...[...documents.values()].flatMap(extent=>extent.regions??[])]);
  if(mask.some((cell,i)=>cell!==carrierMask[i])){
   carrierMask=mask;
   for(const listener of carrierListeners)listener();
  }
 }
 if(Math.abs(left-position.left)<1e-6&&Math.abs(top-position.top)<1e-6&&Math.abs(right-position.right)<1e-6&&Math.abs(bottom-position.bottom)<1e-6)return;
 position=next;
 if(typeof document!=='undefined'){
  const style=document.documentElement?.style;
  style?.setProperty?.('--visible-text-left',`${left*100}vw`);
  style?.setProperty?.('--visible-text-top',`${top*100}vh`);
  style?.setProperty?.('--visible-text-width',`${(right-left)*100}vw`);
  style?.setProperty?.('--visible-text-height',`${(bottom-top)*100}vh`);
 }
 for(const listener of repaintListeners)listener();
}

export const visibleTextCenter={
 get enabled(){return enabled;},
 get carrierEnabled(){return carrierEnabled;},
 get waitForIdle(){return waitForIdle;},
 get carrierMask(){return carrierMask;},
 get bounds(){return position;},
 setEnabled(next:boolean,carrier=false,idle=true){
  if(next===enabled&&carrier===carrierEnabled&&idle===waitForIdle)return;
  enabled=next;carrierEnabled=carrier;waitForIdle=idle;
  if(!carrierEnabled)carrierMask=new Uint8Array(MOTIF_GRID*MOTIF_GRID);
  if(!enabled){documents.clear();world=undefined;publish();}
  for(const listener of demandListeners)listener();
 },
 updateDocument(key:object,bounds?:ScreenTextBounds,regions?:readonly ScreenTextBounds[]){
  if(!enabled)return;
  if(bounds)documents.set(key,{bounds,regions});else documents.delete(key);
  publish();
 },
 updateWorld(bounds?:ScreenTextBounds,regions?:readonly ScreenTextBounds[]){if(enabled){world=bounds?{bounds,regions}:undefined;publish();}},
 onCarrier(listener:()=>void){carrierListeners.add(listener);return ()=>{carrierListeners.delete(listener);};},
 onDemand(listener:()=>void){demandListeners.add(listener);return ()=>{demandListeners.delete(listener);};},
 onRepaint(listener:()=>void){repaintListeners.add(listener);return ()=>{repaintListeners.delete(listener);};},
};
