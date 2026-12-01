import {PALETTE_FAMILIES} from '../scene/palette.ts';

/** Coordinates use the source image, with the origin at its top left. */
export type MotifRect=readonly [x:number,y:number,width:number,height:number];
export type MotifPoint=readonly [number,number];
export type MotifCrop={image:string;rect:MotifRect;polygon?:readonly MotifPoint[]};
export const MOTIF_COPY_MODES=[['original','Original only'],['adaptive','Adaptive copies'],['uniform','Uniform copies']] as const;
export type MotifCopyMode=typeof MOTIF_COPY_MODES[number][0];
export const MOTIF_LASSO_LIMIT=128;
export type MotifFill={width:number;height:number;families:string};
export type MotifPatch={source:MotifRect;x:number;y:number;scale?:number};
export type PixelMotifs={image?:string;owners:readonly number[];fill?:MotifFill;polygon?:readonly MotifPoint[];size:readonly [number,number];patches:readonly MotifPatch[]};
export const PIXEL_MOTIF_LIMIT=8;
export const MOTIF_EXTENTS=[['finite','Finite'],['x','Repeat X'],['y','Repeat Y'],['xy','Repeat X + Y']] as const;
export type MotifExtent=typeof MOTIF_EXTENTS[number][0];
export const MOTIF_TUNING={
 tolerance:{label:'Hue tolerance °',min:0,max:180,initial:180},
 floor:{label:'Brightness floor',min:0,max:255,initial:0},
 spacing:{label:'Spacing %',min:0,max:50,initial:2},
 detail:{label:'Detail %',min:0,max:100,initial:72},
 uniform:{label:'Uniform size %',min:0,max:100,initial:0},
 offset:{label:'Center offset %',min:-90,max:90,initial:0},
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

export function withinMotifHue(hue:number,swatch:number,tolerance:number){
 if(tolerance===0)return Math.floor(hue)===Math.floor(swatch);
 const distance=Math.abs(hue-swatch);
 return Math.min(distance,360-distance)<=tolerance;
}

const validImage=(image:unknown)=>typeof image==='string'&&image.length>0&&image.length<=200;
function validRect(rect:unknown):rect is MotifRect{
 if(!Array.isArray(rect)||rect.length!==4||!rect.every(Number.isFinite))return false;
 const [x,y,w,h]=rect;
 return x>=0&&y>=0&&w>0&&h>0&&x+w<=1+1e-9&&y+h<=1+1e-9;
}
export function validMotifCrop(value:unknown):value is MotifCrop{
 const crop=value as MotifCrop|undefined;
 return !!crop&&validImage(crop.image)&&validRect(crop.rect)&&validPolygon(crop.polygon);
}
function validPolygon(polygon:unknown){
 return polygon===undefined||Array.isArray(polygon)&&polygon.length>=3&&polygon.length<=MOTIF_LASSO_LIMIT&&polygon.every(point=>Array.isArray(point)&&point.length===2&&point.every(n=>Number.isFinite(n)&&n>=0&&n<=1));
}
export function validPixelMotifs(value:unknown,colorCount:number){
 const motifs=value as PixelMotifs|undefined;
 if(!motifs||motifs.image!==undefined&&!validImage(motifs.image)||!Array.isArray(motifs.size)||motifs.size.length!==2||!motifs.size.every(n=>Number.isFinite(n)&&n>0&&n<=PIXEL_MOTIF_LIMIT*2))return false;
 const [width,height]=motifs.size,{fill,owners}=motifs;
 if(!Array.isArray(owners)||owners.length!==PALETTE_FAMILIES.length||!owners.every(n=>Number.isInteger(n)&&n>=-1&&n<colorCount)||!validPolygon(motifs.polygon))return false;
 if(fill!==undefined){
  if(!fill||!Number.isInteger(fill.width)||!Number.isInteger(fill.height)||fill.width<1||fill.height<1||fill.width*fill.height>4096||typeof fill.families!=='string'||fill.families.length!==fill.width*fill.height||!/^[0-9a]+$/.test(fill.families))return false;
  for(const family of new Set(fill.families))if(!(owners[parseInt(family,16)]>=0))return false;
 }
 return Array.isArray(motifs.patches)&&motifs.patches.length>0&&motifs.patches.length<=PIXEL_MOTIF_LIMIT&&motifs.patches.every(p=>{
  if(!p||!Number.isFinite(p.x)||p.x<0||!Number.isFinite(p.y)||p.y<0||!validRect(p.source))return false;
  const scale=p.scale===undefined?1:p.scale;
  return Number.isFinite(scale)&&scale>0&&scale<=1&&p.x+p.source[2]*scale<=width+1e-9&&p.y+p.source[3]*scale<=height+1e-9;
 });
}
