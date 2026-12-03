import {textGlowLayers} from '../properties/textGlow.ts';

// A nine-slice tile keeps the curved corners and stretches only the flat edges.
// Cache by appearance, never by position or box size.
const tiles=new Map<string,{image:string;pad:number;slice:number;texels:number}>();
export function spatialHaloMask(radii:readonly number[],strength:number,spread:number){
  const layers=textGlowLayers(strength,spread);
  if(!layers.length)return;
  const ratio=Math.min(2,Math.max(1,Math.round(devicePixelRatio)));
  const key=JSON.stringify([radii,layers,ratio]);
  const existing=tiles.get(key);
  if(existing)return existing;
  const pad=Math.ceil(Math.max(...layers.map(layer=>layer.blur))*2)+1;
  const slice=pad+Math.ceil(Math.max(...radii))+1;
  if(slice>128)return;
  const size=2*slice+1;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size*ratio;
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  ctx.scale(ratio,ratio);
  const width=size-2*pad;
  for(const {blur,opacity} of layers){
    ctx.shadowColor=`rgba(255,255,255,${opacity})`;
    ctx.shadowBlur=blur*ratio;
    ctx.shadowOffsetX=canvas.width;
    ctx.beginPath();
    ctx.roundRect(pad-size,pad,width,width,[...radii]);
    ctx.fill();
  }
  ctx.shadowColor='transparent';
  ctx.globalCompositeOperation='destination-out';
  ctx.beginPath();
  ctx.roundRect(pad,pad,width,width,[...radii]);
  ctx.fill();
  const tile={image:`url(${JSON.stringify(canvas.toDataURL())})`,pad,slice,texels:slice*ratio};
  // Eviction drops cache ownership. Open prototypes retain their own CSS URL.
  if(tiles.size>=32)tiles.delete(tiles.keys().next().value!);
  tiles.set(key,tile);
  return tile;
}
