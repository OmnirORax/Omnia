/** Native paint outputs are presentation only, not discovery inputs. The
 * channel list drives both the root writer and the discovery filter. */
export const NATIVE_SPATIAL_INK_CHANNELS=['background','button','buttonText'] as const;
const nativeOutputNames=['x','y','field',...NATIVE_SPATIAL_INK_CHANNELS.map(channel=>`${channel}-ink`),'icon-opacity','icon-brightness'];
const nativeOutputPattern=new RegExp(`--omnium-native-spatial-(?:${nativeOutputNames.join('|')}):[^;]*;?`,'g');
export function withoutSpatialOutputStyles(css:string){return css.replace(nativeOutputPattern,'').trim();}

/** Root output paint is already routed to its renderers. Only changes to native
 * coverage/geometry need discovery. Preserve unrelated custom and geometry
 * properties, even if they happen to have a visual-looking name. */
const rootPaintProperties=[
 '--visual-text-color','--visual-text-textShadow','--visual-checkbox-ink','--visual-checkbox-auto-ink',
 '--visual-text-border-base-color','--visual-text-border-color','--visual-text-border-shadow',
 '--visual-button-border-base-color','--visual-button-border-color','--visual-button-border-shadow',
 '--visual-background',
] as const;
const paintProperties=new Set<string>(rootPaintProperties);
export function withoutRootPresentationPaint(css:string){
 return css.split(';').map(part=>part.trim()).filter(part=>{
  const colon=part.indexOf(':');return !!part&&!paintProperties.has(part.slice(0,colon).trim());
 }).join(';');
}
/** A live preview changes presentation, not the native discovery contract.
 * Publish the final native paint change once, including a preview whose final
 * value is already on screen. */
export function createRootPaintRevision(){
 let committed:string|undefined,revision=0;
 return (style:Pick<CSSStyleDeclaration,'getPropertyValue'>,preview:boolean)=>{
  if(preview)return;
  const next=JSON.stringify(rootPaintProperties.map(key=>style.getPropertyValue(key)));
  if(next===committed)return;
  committed=next;return String(++revision);
 };
}

/** Placement and other style changes are independent: a mutation batch can move
 * an owner and also restore its cursor (or alter its size) before delivery. */
const positionOnly=/^(left|right|top|bottom):/;
const translation=/^transform:\s*translate(?:3d|X|Y)?\(\s*[-.\d]+px(?:,\s*[-.\d]+px){0,2}\)$/;
const translateProperty=/^translate:\s*-?[\d.]+(?:px|%)?(?:\s+-?[\d.]+(?:px|%)?)?(?:\s+0(?:px)?)?$/;
function splitPlacement(css:string){
 const placement:string[]=[],other:string[]=[];
 for(const part of css.split(';').map(part=>part.trim())){
  if(positionOnly.test(part)){placement.push(part);continue;}
  if(translation.test(part)){placement.push(part);other.push('transform:translate');continue;}
  if(translateProperty.test(part)){placement.push(part);other.push('translate:placement');continue;}
  other.push(part);
 }
 return {placement:placement.join(';'),other:other.join(';')};
}
export function spatialStyleChanges(before:string,after:string){
 const a=splitPlacement(before),b=splitPlacement(after);
 return {placement:a.placement!==b.placement,other:a.other!==b.other};
}
