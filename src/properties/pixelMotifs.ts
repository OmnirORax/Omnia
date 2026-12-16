import {PALETTE_FAMILIES} from '../scene/palette.ts';

/** Coordinates use the source image, with the origin at its top left. */
export type MotifRect=readonly [x:number,y:number,width:number,height:number];
export type MotifPoint=readonly [number,number];
export type MotifMask={width:number;height:number;bits:string};
export type MotifCrop={image:string;rect:MotifRect;polygon?:readonly MotifPoint[];mask?:MotifMask;swatches?:readonly string[]};
export const MOTIF_COPY_MODES=[['adaptive','Adaptive copies'],['uniform','Uniform copies']] as const;
export type MotifCopyMode=typeof MOTIF_COPY_MODES[number][0];
export const MOTIF_LASSO_LIMIT=128;
export type MotifFill={width:number;height:number;families:string};
export type MotifPatch={source:MotifRect;x:number;y:number;scale?:number};
export type MotifInkPalette={colors:readonly string[];pixelSources:readonly string[];weights:readonly number[]};
export type PixelMotifs={image?:string;owners?:readonly number[];fill?:MotifFill;inkMask?:string;carrierInk?:string;inkPalette?:MotifInkPalette;polygon?:readonly MotifPoint[];mask?:MotifMask;size:readonly [number,number];patches:readonly MotifPatch[]};
export const MOTIF_MASK_EDGE=256;
export const PIXEL_MOTIF_LIMIT=8;
export const MOTIF_EXTENTS=[['finite','Finite'],['x','Repeat X'],['y','Repeat Y'],['xy','Repeat X + Y']] as const;
export type MotifExtent=typeof MOTIF_EXTENTS[number][0];
export const MOTIF_GROUPINGS=[['field','Whole text field'],['carrier','Whole carrier']] as const;
export type MotifGrouping=typeof MOTIF_GROUPINGS[number][0];
export const MOTIF_GRID=64;
export const MOTIF_TUNING={
 spacing:{label:'Spacing %',min:0,max:50,initial:2},
 detail:{label:'Detail %',min:0,max:100,initial:72},
 uniform:{label:'Uniform size %',min:0,max:100,initial:0},
 limit:{label:'Copy limit',min:0,max:PIXEL_MOTIF_LIMIT-1,initial:PIXEL_MOTIF_LIMIT-1},
 pitch:{label:'Repeat pitch %',min:10,max:100,initial:100},
} as const;
export type MotifTuning=Partial<Record<keyof typeof MOTIF_TUNING,number>>;

export function validMotifTuning(value:unknown){
 return value===undefined||!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([key,n])=>{
  if(!Object.hasOwn(MOTIF_TUNING,key))return false;
  const {min,max}=MOTIF_TUNING[key as keyof MotifTuning];
  return Number.isInteger(n)&&n>=min&&n<=max;
 });
}


const validImage=(image:unknown)=>typeof image==='string'&&image.length>0&&image.length<=200;
function validRect(rect:unknown):rect is MotifRect{
 if(!Array.isArray(rect)||rect.length!==4||!rect.every(Number.isFinite))return false;
 const [x,y,w,h]=rect;
 return x>=0&&y>=0&&w>0&&h>0&&x+w<=1+1e-9&&y+h<=1+1e-9;
}
export function validMotifCrop(value:unknown):value is MotifCrop{
 const crop=value as MotifCrop|undefined;
 const swatches=crop?.swatches;
 return !!crop&&validImage(crop.image)&&validRect(crop.rect)&&validPolygon(crop.polygon)&&validMotifMask(crop.mask)&&
  (swatches===undefined||Array.isArray(swatches)&&swatches.length>0&&swatches.length<=PALETTE_FAMILIES.length&&
   new Set(swatches).size===swatches.length&&swatches.every(id=>PALETTE_FAMILIES.includes(id)));
}
function validMotifMask(value:unknown){
 if(value===undefined)return true;
 const mask=value as MotifMask|null;
 return !!mask&&[mask.width,mask.height].every(n=>Number.isInteger(n)&&n>=1&&n<=MOTIF_MASK_EDGE)&&
  typeof mask.bits==='string'&&mask.bits.length===Math.ceil(mask.width*mask.height/4)&&/^[0-9a-f]+$/.test(mask.bits);
}
export function encodeMotifBits(count:number,test:(i:number)=>boolean){
 const result:string[]=[];
 for(let i=0;i<count;i+=4){
  let bits=0;
  for(let k=0;k<4&&i+k<count;k++)if(test(i+k))bits|=1<<k;
  result.push(bits.toString(16));
 }
 return result.join('');
}
export function motifBit(bits:string,i:number){return !!(parseInt(bits[i>>2],16)&(1<<(i%4)));}
function validPolygon(polygon:unknown){
 return polygon===undefined||Array.isArray(polygon)&&polygon.length>=3&&polygon.length<=MOTIF_LASSO_LIMIT&&polygon.every(point=>Array.isArray(point)&&point.length===2&&point.every(n=>Number.isFinite(n)&&n>=0&&n<=1));
}
export function validPixelMotifs(value:unknown,colorCount:number){
 const motifs=value as PixelMotifs|undefined;
 if(!motifs||motifs.image!==undefined&&!validImage(motifs.image)||!Array.isArray(motifs.size)||motifs.size.length!==2||!motifs.size.every(n=>Number.isFinite(n)&&n>0&&n<=PIXEL_MOTIF_LIMIT*2))return false;
 const [width,height]=motifs.size,{fill,owners}=motifs;
 const inkPalette=motifs.inkPalette;
 if(inkPalette!==undefined){
  if(!inkPalette||!validInkColors(inkPalette.colors)||!validInkColors(inkPalette.pixelSources))return false;
  colorCount=inkPalette.colors.length;
  if(inkPalette.pixelSources.length!==colorCount||!Array.isArray(inkPalette.weights)||inkPalette.weights.length!==colorCount||
    !inkPalette.weights.every(value=>Number.isFinite(value)&&value>0&&value<=1))return false;
 }
 for(const ink of [motifs.inkMask,motifs.carrierInk]){
  if(ink!==undefined&&(typeof ink!=='string'||ink.length!==MOTIF_GRID*MOTIF_GRID/4||!/^[0-9a-f]+$/.test(ink)))return false;
 }
 if(owners!==undefined&&(!Array.isArray(owners)||owners.length!==PALETTE_FAMILIES.length||!owners.every(n=>Number.isInteger(n)&&n>=-1&&n<colorCount))||!validPolygon(motifs.polygon)||!validMotifMask(motifs.mask))return false;
 if(fill!==undefined){
  if(!owners||!fill||!Number.isInteger(fill.width)||!Number.isInteger(fill.height)||fill.width<1||fill.height<1||fill.width*fill.height>4096||typeof fill.families!=='string'||fill.families.length!==fill.width*fill.height||!/^[0-9a]+$/.test(fill.families))return false;
  for(const family of new Set(fill.families))if(!(owners[parseInt(family,16)]>=0))return false;
 }
 return Array.isArray(motifs.patches)&&motifs.patches.length>0&&motifs.patches.length<=PIXEL_MOTIF_LIMIT&&motifs.patches.every(p=>{
  if(!p||!Number.isFinite(p.x)||p.x<0||!Number.isFinite(p.y)||p.y<0||!validRect(p.source))return false;
  const scale=p.scale===undefined?1:p.scale;
  return Number.isFinite(scale)&&scale>0&&scale<=1&&p.x+p.source[2]*scale<=width+1e-9&&p.y+p.source[3]*scale<=height+1e-9;
 });
}
function validInkColors(colors:unknown):colors is string[]{
 return Array.isArray(colors)&&colors.length>0&&colors.length<=PALETTE_FAMILIES.length&&
  colors.every(color=>typeof color==='string'&&/^#[\da-f]{6}$/i.test(color));
}
