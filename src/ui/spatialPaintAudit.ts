import {spatialOutput,type createSpatialPaintDiscovery,type PaintKind,type PaintReporter} from './spatialPaintDiscovery.ts';

type CoverageRow={element:Element;kind:PaintKind;source:string;status:'automatic'|'manual'|'excluded'|'unsupported';reason:string};
type AuditWindow=Window&{omniumSpatialPaintAudit?: (scope?:Element)=>{components:CoverageRow[];unhandled:CoverageRow[];discovery:ReturnType<typeof createSpatialPaintDiscovery>['metrics'];rendering?:object}};

/** Call omniumSpatialPaintAudit() from the Vite dev console, optionally passing an element. */
export function installSpatialPaintAudit(discovery:ReturnType<typeof createSpatialPaintDiscovery>,reporters:PaintReporter[],rendering?:()=>object){
 (window as AuditWindow).omniumSpatialPaintAudit=(scope=document.documentElement)=>{
  const components:CoverageRow[]=[];
  for(const entry of discovery.elements)if(scope.contains(entry.element)){
   for(const part of entry.parts){
    const decision=part.reason?{status:part.excluded?'excluded' as const:'unsupported' as const,reason:part.reason}:
     reporters.map(report=>report(entry,part)).find(Boolean)??{status:'unsupported' as const,reason:'No shared paint adapter is available.'};
    components.push({element:entry.element,kind:part.kind,source:part.source,...decision});
   }
  }
  // Generated paint is not exposed as DOM nodes. Inspect it only when requested.
  const walk=(element:Element)=>{
   if(spatialOutput(element)||element.closest('[data-ui-paint-owner]'))return;
   const base=getComputedStyle(element);
   if(base.display==='none'||base.opacity==='0'||base.contentVisibility==='hidden')return;
   const excluded=!!element.closest('[data-spatial-exclude]');
   const add=(kind:PaintKind,source:string)=>components.push({element,kind,source,status:excluded?'excluded':'unsupported',
    reason:excluded?'An explicit exclusion controls this subtree.':'Generated CSS paint has no DOM geometry in the current compositor.'});
   for(const pseudo of ['::before','::after',...(base.display==='list-item'?['::marker']:[])]){
    const style=getComputedStyle(element,pseudo),marker=pseudo==='::marker'&&base.listStyleType!=='none';
    if(style.visibility!=='visible'||style.display==='none'||!marker&&(style.content==='none'||style.content==='normal'))continue;
    if(marker||style.content!=='""')add(style.content.startsWith('url(')?'symbol':'text',pseudo);
    if(style.backgroundImage!=='none'||style.backgroundColor!=='rgba(0, 0, 0, 0)')add('fill',pseudo);
    if([style.borderTopWidth,style.borderRightWidth,style.borderBottomWidth,style.borderLeftWidth].some(width=>parseFloat(width)>0))add('contour',pseudo);
    if(style.textShadow!=='none'||style.boxShadow!=='none')add('glow',pseudo);
   }
   for(const child of element.children)walk(child);
  };
  walk(scope);
  const unhandled=components.filter(row=>row.status==='unsupported');
  console.table(unhandled.map(({element,kind,source,status,reason})=>({element,kind,source,status,reason})));
  return {components,unhandled,discovery:discovery.metrics,rendering:rendering?.()};
 };
}
