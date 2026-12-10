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
