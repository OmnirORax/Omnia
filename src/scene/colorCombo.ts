import {extractScenePalette,paletteHex,paletteRGB,paletteFamily,PALETTE_FAMILIES,type SceneSignal,type ScenePalette} from './palette.ts';
import {rankMotifCandidates} from './motifMembership.ts';
import {buildCenteredPixelMotifs,buildPixelMotifs} from './pixelMotifs.ts';
import type {PixelMotifs} from '../properties/pixelMotifs.ts';
import {paletteInk,activeCustomMotifColor,type PaletteSettings,type InkFilterColorPalette} from '../properties/textPalette.ts';
import type {InkFilterProfiles} from './inkFilterProfiles.ts';
export type ImageColorCombo={text:string;textGlow:string;textPalette:string[];textPixelSources?:string[];textPixelMotifs?:PixelMotifs;textWeights:number[];textStrength:number;source:ScenePalette};
const vivid=(color:string,amount:number)=>{const rgb=paletteRGB(color),hi=Math.max(...rgb),lo=Math.min(...rgb),span=hi-lo;if(!hi)return '#ffffff';const saturation=Math.min(1,amount);return paletteHex(rgb.map(c=>span?255*(1-saturation+saturation*(c-lo)/span):255));};
export type MotifCandidate={id:string;color:string;weight:number;attention:number;enabled:boolean;occupation?:number};
/** A crop's auto swatches use stable image families and their own membership. */
export function cropColorSettings(settings:PaletteSettings,swatches?:readonly string[]):PaletteSettings{
 return {...settings,...(swatches?{autoMotifColor:false,motifRanks:undefined}:{}),motifOverrides:swatches
  ?Object.fromEntries(PALETTE_FAMILIES.map(id=>[id,swatches.includes(id)]))
  :settings.motifOverrides};
}
/** Automatic mapping selects the dominant visible family; manual membership retains attention eligibility. */
export function motifCandidates(palette:ScenePalette,settings:PaletteSettings={}):MotifCandidate[]{
 const candidates:MotifCandidate[]=[...palette.accents,...palette.neutrals].map(c=>({...c,id:c.id??paletteFamily(paletteRGB(c.color))})).filter(c=>!settings.excludeNeutralMotifs||!c.id.startsWith('n')).map(c=>({id:c.id,color:c.id==='n0'?'#000000':c.id==='n2'?'#ffffff':c.id==='n1'?paletteHex(Array(3).fill(paletteRGB(c.color).reduce((a,b)=>a+b,0)/3)):c.color,weight:c.weight,attention:c.salience??0,enabled:false})).sort((a,b)=>b.attention-a.attention||b.weight-a.weight||a.id.localeCompare(b.id));
 const scores=candidates.map(c=>c.attention).filter(n=>n>0).sort((a,b)=>a-b),middle=Math.floor(scores.length/2),threshold=scores.length?(scores[middle]+scores[Math.floor((scores.length-1)/2)])/16:0;
 const eligible=(c:MotifCandidate)=>threshold===0||c.attention>=threshold;
 // Reuse cached attention; occupation breaks ties. The selected set follows the image.
 const automatic=()=>{
  const count=settings.autoMotifMode==='percent'?Math.max(1,Math.round(candidates.length*(settings.autoMotifPercent??33)/100)):settings.autoMotifCount??1;
  for(const c of candidates.slice(0,count))c.enabled=true;
 };
 const rankOne=(excludeDisabled=false)=>candidates.reduce<MotifCandidate|undefined>((best,c)=>
  eligible(c)&&(!excludeDisabled||settings.motifOverrides?.[c.id]!==false)&&(!best||c.weight>best.weight)?c:best,undefined);
 if(settings.motifRanks&&!(settings.motifMapping&&settings.autoMotifColor===true)){
  const ranked=rankMotifCandidates(candidates);
  for(const rank of settings.motifRanks){const c=ranked[rank-1];if(c)c.enabled=true;}
  // Missing ranks remain saved; never leave an image without usable ink.
  if(!candidates.some(c=>c.enabled)&&ranked.length)ranked[0].enabled=true;
 }else if(settings.motifMapping&&settings.autoMotifColor===undefined){
  // PR108 stored partial overrides without an automatic/manual mode. Retain
  // its exact membership semantics until the user explicitly selects a mode.
  if(!Object.keys(settings.motifOverrides??{}).length)automatic();
  else{
   const primary=rankOne();
   for(const c of candidates)c.enabled=settings.motifOverrides?.[c.id]??(c===primary);
   if(!candidates.some(c=>c.enabled)){const next=rankOne(true);if(next)next.enabled=true;}
  }
 }else if(settings.motifMapping&&settings.autoMotifColor===true){
  automatic();
 }else if(settings.motifMapping){
  const overrides=settings.motifOverrides;
  // Manual membership is a snapshot, not an additive layer on auto rank 1.
  for(const c of candidates)c.enabled=overrides?overrides[c.id]===true:eligible(c);
  // A different wallpaper may not contain any of the saved manual families.
  // Keep the manual snapshot intact and display the eligible rank-one fallback.
  if(!candidates.some(c=>c.enabled)){const primary=rankOne();if(primary)primary.enabled=true;}
 }else{
  for(const c of candidates)c.enabled=settings.motifOverrides?.[c.id]??eligible(c);
 }
 const members=candidates.filter(c=>c.enabled),order=members.map((_,i)=>i).sort((a,b)=>members[b].weight-members[a].weight||a-b),total=members.reduce((sum,c)=>sum+c.weight,0);
 for(let rank=0;rank<order.length;rank++)members[order[rank]].occupation=members[order[settings.inverseOccupation?order.length-1-rank:rank]].weight/total;
 return candidates;
}
export function imageTextPalette(palette:ScenePalette,settings:PaletteSettings={}):{source:string;textGlow:string;text:string;weight:number;strength:number}[]{
 const candidates=motifCandidates(palette,settings);
 // A grayscale image cannot supply a chromatic motif. Preserve the render
 // palette without exposing any neutral swatches; manual custom ink still works.
 if(settings.excludeNeutralMotifs&&!candidates.length)return imageTextPalette(palette,{...settings,excludeNeutralMotifs:false,motifMapping:!!activeCustomMotifColor(settings),motifRanks:undefined,motifOverrides:undefined,autoMotifColor:activeCustomMotifColor(settings)?false:undefined});
 const selected=candidates.filter(c=>c.enabled);if(!selected.length)throw Error('Keep at least one motif color.');
 const ink=paletteInk(settings),saturation=settings.absolutePixelSaturation??1,custom=activeCustomMotifColor(settings);
 return selected.map(c=>{const rgb=paletteRGB(c.color),neutral=Math.max(...rgb)===Math.min(...rgb),rawGlow=neutral?c.color:vivid(c.color,saturation),textGlow=custom??rawGlow;return {source:c.color,textGlow,text:paletteHex(paletteRGB(textGlow).map(v=>255*(1-ink)+v*ink)),weight:c.occupation!,strength:ink};});
}
const motifLayouts=new WeakMap<ScenePalette,Map<string,PixelMotifs|undefined>>();
function resolvedPixelMotifs(source:ScenePalette,owners:readonly number[],image:string|undefined,settings:PaletteSettings){
 const selection=settings.motifCrop?.image===image?settings.motifCrop:undefined;
 const centered=!!settings.centerImagePixels;
 let layouts=motifLayouts.get(source);
 if(!layouts){layouts=new Map();motifLayouts.set(source,layouts);}
 const {pitch,...tuning}=settings.motifTuning??{};
 const options={fit:settings.motifFit,grouping:settings.motifGrouping,copies:settings.motifCopies,tuning};
 const key=JSON.stringify([owners,image,centered||selection?.swatches?selection:selection?.rect,centered,centered?options:undefined]);
 if(!layouts.has(key)){
  if(layouts.size>=12)layouts.delete(layouts.keys().next().value!);
  const layout=centered
   ?buildCenteredPixelMotifs(source.spatial,owners,image,selection?.rect,selection?.polygon,selection?.mask,options)
   :buildPixelMotifs(selection?.swatches?undefined:source.spatial,owners,image,selection?.rect);
  layouts.set(key,!centered&&selection?.swatches&&layout?{...layout,polygon:selection.polygon,mask:selection.mask}:layout);
 }
 return layouts.get(key);
}
function familyDestinations(source:ScenePalette,members:readonly MotifCandidate[]){
 return new Map([...source.accents,...source.neutrals].map(c=>{
  const family=c.id??paletteFamily(paletteRGB(c.color));
  const id=family;
  return [family,members.findIndex(member=>member.id===id)];
 }));
}
export function matchedImageColors(combo:ImageColorCombo,settings:PaletteSettings={},image?:string){
 const sourceSettings=settings.uiEmission?.enabled?{...settings,absolutePixelSaturation:1}:settings;
 const palette=imageTextPalette(combo.source,sourceSettings),first=palette[0],candidates=motifCandidates(combo.source,sourceSettings),members=candidates.filter(c=>c.enabled);
 let textPixelMotifs:PixelMotifs|undefined;
 const repeat=settings.repeatMotifs||settings.centerImagePixels;
 if(repeat){
  const swatches=settings.motifCrop?.image===image?settings.motifCrop?.swatches:undefined;
  const motifSettings=swatches?cropColorSettings(sourceSettings,swatches):sourceSettings;
  const motifMembers=swatches?motifCandidates(combo.source,motifSettings).filter(c=>c.enabled):members;
  const destinations=familyDestinations(combo.source,motifMembers);
  textPixelMotifs=resolvedPixelMotifs(combo.source,PALETTE_FAMILIES.map(id=>destinations.get(id)??-1),image,settings);
  if(swatches&&textPixelMotifs){
   const ink=motifMembers.length?imageTextPalette(combo.source,motifSettings):palette.slice(0,1).map(entry=>({...entry,weight:1}));
   textPixelMotifs={...textPixelMotifs,inkPalette:{
    colors:ink.map(c=>c.textGlow),pixelSources:ink.map(c=>c.source),weights:ink.map(c=>c.weight),
   }};
  }
 }
 return {...combo,text:first.text,textGlow:first.textGlow,textPalette:palette.map(c=>c.textGlow),textPixelSources:palette.map(c=>c.source),textPixelMotifs,textWeights:palette.map(c=>c.weight),textStrength:first.strength};
}
/** Resolve each linked filter's small source-to-ink lookup from the already
 * cached wallpaper analysis. No per-filter spatial field is produced. */
export function inkFilterColorPalettes(source:ScenePalette,profiles?:InkFilterProfiles):Record<string,InkFilterColorPalette>|undefined{
 if(!profiles)return;
 const used=new Set(Object.values(profiles.components).flatMap(binding=>binding?.shared?[binding.shared]:[]));
 const result:Record<string,InkFilterColorPalette>={};
 for(const id of used){
  const selection=profiles.shared[id]?.colors;if(!selection)continue;
  const settings:PaletteSettings={motifMapping:true,autoMotifColor:false,motifRanks:[...selection.ranks],
   inverseOccupation:selection.inverseOccupation,excludeNeutralMotifs:selection.excludeNeutralMotifs,
   ...(selection.customColor?{motifCustomColor:selection.customColor}:{}),absolutePixelSaturation:1};
  const ink=imageTextPalette(source,settings);if(!ink.length)continue;
  result[id]={colors:ink.map(c=>c.textGlow),pixelSources:ink.map(c=>c.source),weights:ink.map(c=>c.weight),...(selection.inverseOccupation?{inverseOccupation:true}:{})};
 }
 return Object.keys(result).length?result:undefined;
}
export function imageColorCombo(pixels:SceneSignal):ImageColorCombo{
 const source=extractScenePalette(pixels);if(!source.accents.length&&!source.neutrals.length)throw Error('Image has no visible colours.');
 return matchedImageColors({source,text:'',textGlow:'',textPalette:[],textWeights:[],textStrength:1});
}
export function dominantSceneColor(source:ScenePalette){
 return [...source.accents,...source.neutrals].reduce<{color:string;weight:number}|undefined>((best,color)=>!best||color.weight>best.weight?color:best,undefined)?.color;
}
export const comboPalette=(combo:ImageColorCombo,settings?:PaletteSettings)=>({...Object.fromEntries(Object.entries(settings??{}).filter(([,value])=>value!==undefined)) as PaletteSettings,...(settings?.excludeNeutralMotifs&&!combo.source.accents.length&&!activeCustomMotifColor(settings)?{motifMapping:false}:{}),version:2 as const,mode:'text' as const,colors:combo.textPalette,pixelSources:combo.textPixelSources,pixelMotifs:combo.textPixelMotifs,weights:combo.textWeights,strength:combo.textStrength,dominantColor:dominantSceneColor(combo.source)});
