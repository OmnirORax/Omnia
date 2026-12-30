import {DEFAULT_TEXT_FONT} from '../properties/defaultFont.ts';
import {isImportedFont} from '../properties/importedFont.ts';
import {effectivePaintTuning} from '../scene/imageV2Settings.ts';
import {patternSourceActive,ruleAutoGlow,textContourActive} from '../scene/autoColors.ts';
import {NODE_VISUAL_DEFAULTS,validateNodePaint,type NodePaint} from '../properties/nodeVisuals.ts';
import {brightHex} from '../composer/runtime/appearance/resolve.ts';
import { locate, type Origin, type World, type Structure } from './model.ts';
import { inherited,createInheritanceReader } from './lattice.ts';
import { capabilities } from './capabilities.ts';
import { BACKGROUND_DEFAULTS, automaticTextColor, resolvedTextPaint, validatePaint, type ResolvedPaint } from '../properties/visual.ts';
import { SPHERE_VISUAL_DEFAULTS } from '../properties/sphereVisualDefaults.ts';
import {translucentOpacity} from '../properties/translucency.ts';

export type VisualTarget = 'nodeDefaults' | 'nodes' | 'nodeText' | 'text' | 'background';
/** Resolve defaults once in the existing node update; author values remain untouched. */
export function nodePaint(world:World,node?:Structure):NodePaint {
 const base={...NODE_VISUAL_DEFAULTS,...world.appearance?.nodes};
 if(!node)return base;
 return {...base,color:node.colorOverride||node.variantOf&&node.overrides?.includes('color')||node.color!==SPHERE_VISUAL_DEFAULTS.color?node.color:base.color,
  brightness:node.brightness??base.brightness,opacity:node.opacity??base.opacity,
  translucency:node.translucency??base.translucency,translucencyRadius:node.translucencyRadius??base.translucencyRadius,glowColor:node.glowColor??base.glowColor,glow:node.glow??base.glow};
}
/** Outgoing connections share their source's resolved visual channels. */
export function connectorPaint(world:World,source:Structure,actual=inherited(source,world)) {
 const paint=nodePaint(world,actual);
 const rule=world.appearance?.imageColors?.default;
 const spatialAutomatic=!!rule?.enabled&&!!rule.imageV2&&!rule.manual.includes('binders')&&
  !(actual.colorOverride||actual.variantOf&&actual.overrides?.includes('color')||actual.color!==SPHERE_VISUAL_DEFAULTS.color);
 return {...(spatialAutomatic?{spatialAutomatic,brightness:paint.brightness}:{}),color:brightHex(paint.color!,paint.brightness!),opacity:translucentOpacity(paint.opacity!,paint.translucency)*(1-effectivePaintTuning(world.appearance?.text?.palette,'binders',spatialAutomatic).transparency),glow:paint.glow!,...(paint.glowColor?{glowColor:paint.glowColor}:{})};
}
/** A fresh reader per render/preview pass avoids repeating inheritance per edge. */
export function connectorPaintReader(world:World){
 const inherit=createInheritanceReader(world),paints=new Map<Structure,ReturnType<typeof connectorPaint>>();return (source:Structure)=>{let paint=paints.get(source);if(!paint){paint=connectorPaint(world,source,inherit(source));paints.set(source,paint);}return paint;};
}
export function resolveNodeSettings(world:World,node:Structure):Structure {
 if(!world.appearance?.nodes&&node.brightness===undefined)return node;
 const paint=nodePaint(world,node);return {...node,...paint,color:paint.color!};
}
export function resolveNodeAppearance(world:World,node:Structure):Structure {
 const actual=resolveNodeSettings(world,node);return actual.brightness===undefined||actual.brightness===1?actual:{...actual,color:brightHex(actual.color,actual.brightness)};
}
function unresolvedPaint(world: World, target: VisualTarget, origin?: Origin): NodePaint&ResolvedPaint {
 if(target==='nodeDefaults')return nodePaint(world);
 if(target==='background')return {...BACKGROUND_DEFAULTS,...world.appearance?.background};
 if(target==='text')return worldTextPaint(world);
 const node=origin&&locate(world,origin),actual=node&&inherited(node,world);
 if(target==='nodes')return nodePaint(world,actual);
 return resolvedNodeTextPaint(world,actual);
}
export function readPaint(world:World,target:VisualTarget,origin?:Origin):NodePaint&ResolvedPaint{const paint=unresolvedPaint(world,target,origin);return {...paint,glowColor:paint.glowColor??paint.color};}
// Embedded font data remains portable in legacy paint and preset fields. The
// library keeps previously imported choices even when no paint selects them.
export function rememberImportedFont(world:World,paint:Pick<ResolvedPaint,'font'|'fontName'>|undefined){
 const id=paint?.font;if(!id||id===DEFAULT_TEXT_FONT||!isImportedFont(id))return;
 const library=world.appearance?.importedFonts??[];
 if(library.some(font=>font.id===id))return;
 world.appearance={...world.appearance,importedFonts:[...library,{id,label:paint?.fontName??'Imported font'}]};
}
function retainTextFonts(world:World,target:VisualTarget,origins:readonly Origin[]){
 if(target==='text')rememberImportedFont(world,world.appearance?.text);
 else if(target==='nodeText')for(const origin of origins)rememberImportedFont(world,locate(world,origin)?.textAppearance);
}
export function writePaint(world: World, target: VisualTarget, origins: readonly Origin[], patch: NodePaint,mode:'manual'|'automatic'='manual') {
  if(target==='nodes'||target==='nodeDefaults')validateNodePaint(patch);else validatePaint(patch,target==='nodeText'||target==='text');
  if((target==='text'||target==='nodeText')&&patch.font!==undefined){
   retainTextFonts(world,target,origins);
   const name=patch.fontName??(!Object.hasOwn(patch,'fontName')?world.appearance?.importedFonts?.find(font=>font.id===patch.font)?.label:undefined);
   patch={...patch,...(name!==undefined?{fontName:name}:{})};rememberImportedFont(world,patch);
  }
  if(mode==='manual'&&(target==='text'||target==='nodeText'))for(const origin of target==='nodeText'?origins:[undefined]){
   const key=origin?JSON.stringify(origin):'default',existing=world.appearance?.imageColors?.[key],rule=existing??(origin&&world.appearance?.imageColors?.default?.enabled?{enabled:false,inherit:true,manual:[]}:undefined);
   if(!rule?.enabled&&!rule?.inherit)continue;
   const manual=[...new Set([...rule.manual,...(patch.color!==undefined?['text' as const]:[]),...(patch.glowColor!==undefined?['textGlow' as const]:[])])];
   world.appearance={...world.appearance,imageColors:{...world.appearance!.imageColors,[key]:{...rule,manual}}};
  }
  const surface=target==='background'?'background':target==='nodeDefaults'?'nodes':undefined;
  if(mode==='manual'&&surface&&patch.color!==undefined){
   const rule=world.appearance?.imageColors?.default;
   if(rule?.enabled&&rule.imageV2&&!rule.manual.includes(surface)){
    world.appearance!.imageColors={...world.appearance!.imageColors,default:{...rule,manual:[...rule.manual,surface]}};
   }
  }
  const clearPalette=(origin?:Origin)=>{
    const rule=world.appearance?.imageColors?.[origin?JSON.stringify(origin):'default'];
    return (target==='text'||target==='nodeText')&&patch.palette===undefined&&('palette' in patch||mode==='manual'&&
      (!rule?.imageV2&&(patch.color!==undefined||patch.glowColor!==undefined&&!rule?.enabled&&!rule?.inherit)));
  };
  if(target==='nodes'||target==='nodeText')for(const origin of origins){
    const node=locate(world,origin);if(!node)continue;
    if(target==='nodes'){
      const bindings=capabilities(node).flatMap(capability=>capability.properties);
      for(const [key,value] of Object.entries(patch))if(typeof value==='number'||typeof value==='string')bindings.find(binding=>binding.property.key===key)?.write(value);
    }else{
      node.textAppearance={...inherited(node,world).textAppearance,...patch};if(patch.font!==undefined&&patch.fontName===undefined)delete node.textAppearance.fontName;if(clearPalette(origin))delete node.textAppearance.palette;
      if(node.variantOf)node.overrides=[...new Set([...(node.overrides??[]),'textAppearance'])];
    }
  }
  else {world.appearance??={};const key=target==='nodeDefaults'?'nodes':target==='text'?'text':'background';world.appearance[key]={...world.appearance[key],...patch};if(key==='text'&&patch.font!==undefined&&patch.fontName===undefined)delete world.appearance.text!.fontName;if(clearPalette())delete world.appearance[key]!.palette;}
}
export function resetPaint(world: World,target: VisualTarget,origins: readonly Origin[]) {
  retainTextFonts(world,target,origins);
  if(target==='nodes'||target==='nodeText')for(const origin of origins){
    const node=locate(world,origin);if(!node)continue;
    const keys=target==='nodeText'?['textAppearance']:['color','brightness','opacity','glow','glowColor','translucency','translucencyRadius'];
    if(target==='nodeText')delete node.textAppearance;
    else {node.color=SPHERE_VISUAL_DEFAULTS.color;delete node.colorOverride;delete node.brightness;delete node.opacity;delete node.glow;delete node.glowColor;delete node.translucency;delete node.translucencyRadius;}
    if(node.variantOf)node.overrides=node.overrides?.filter(key=>!keys.includes(key));
  }
  else if(world.appearance)delete world.appearance[target==='nodeDefaults'?'nodes':target==='text'?'text':'background'];
}

/** Transient appearance overlays share all normal validation/inheritance, without editing the source world. */
export function paintPreview(world:World,target:VisualTarget,origins:readonly Origin[],patch:NodePaint,mode:'manual'|'automatic'='manual'):World{
 const selected=new Set(origins.map(origin=>JSON.stringify(origin))),local=target==='nodes'||target==='nodeText';
 const candidate={...world,appearance:{...world.appearance},nodes:local?world.nodes.map(node=>selected.has(JSON.stringify(node.origin))?{...node}:node):world.nodes};
 writePaint(candidate,target,origins,patch,mode);return candidate;
}
export function authoredTextPaint(world:World,origin?:Origin){
 const node=origin&&locate(world,origin);
 return resolvedTextPaint({...world.appearance?.text,...(node?inherited(node,world).textAppearance:undefined)});
}
export function worldTextPaint(world:World):ResolvedPaint{
 const authored=world.appearance?.text,rule=world.appearance?.imageColors?.default;
 const color=rule?.enabled&&rule.imageV2&&!rule.manual.includes('text')?automaticTextColor(authored?.palette):undefined;
 const paint=resolvedTextPaint({...authored,...(color?{color}:{}),
  ...(rule?.enabled&&!ruleAutoGlow(rule,'glyphGlow')&&!authored?.glowColor?{glowColor:resolvedTextPaint(authored).color}:{})});
 const fieldPalette=rule?.enabled&&rule.imageV2&&rule.manual.includes('text')?paint.palette:undefined;
 const patternSource=patternSourceActive(rule,paint.palette??fieldPalette,'text');
 const patternContourSource=patternSourceActive(rule,paint.palette??fieldPalette,'textContour');
 const patternGlowSource=patternSourceActive(rule,paint.palette??fieldPalette,'glyphGlow');
 const inactiveFieldPalette=rule?.imageV2&&!rule.enabled?paint.palette:undefined;
 if(rule?.imageV2&&(!rule.enabled||rule.manual.includes('text')))delete paint.palette;
 return {...paint,...(patternSource?{patternSource:true}:{}),...(patternContourSource?{patternContourSource:true}:{}),...(patternGlowSource?{patternGlowSource:true}:{}),...(textContourActive(rule)?{textContour:true}:{}),...(fieldPalette?{fieldPalette}:{}),...(rule?.enabled&&!ruleAutoGlow(rule,'glyphGlow')?{fixedGlow:true}:{}),
   ...(inactiveFieldPalette?{inactiveFieldPalette}:{}),
  ...(rule?.imageV2&&(paint.palette||fieldPalette)?{fieldGlowTechnique:rule.imageV2?.glowTechnique}:{}),};
}
function resolvedNodeTextPaint(world:World,actual?:Structure,lookup:(origin:Origin)=>Structure|undefined=origin=>locate(world,origin)){
 const local=actual?.textAppearance,paint={...world.appearance?.text,...local,...(local?.font!==undefined?{fontName:local.fontName}:{})},rules=world.appearance?.imageColors,rule=actual&&rules?.[JSON.stringify(actual.origin)];
 let fieldRule=rule,manualText=!!rule?.manual.includes('text');
 let fixedGlow=!!rule?.enabled&&!ruleAutoGlow(rule,'glyphGlow');
 if(rules?.default?.enabled){
  const manual=new Set(rule?.manual);let blocked=!!rule&&(rule.enabled||!rule.inherit),parent=actual?.variantOf;const seen=new Set<Structure>();
  while(parent&&!blocked){const source=lookup(parent);if(!source||seen.has(source))break;seen.add(source);const inheritedRule=rules[JSON.stringify(source.origin)];if(inheritedRule){blocked=inheritedRule.enabled||!inheritedRule.inherit;for(const channel of inheritedRule.manual)manual.add(channel);}parent=source.variantOf;}
  if(blocked&&local?.palette===undefined&&(local?.color!==undefined||local?.glowColor!==undefined))paint.palette=undefined;
  if(!blocked){fieldRule=rules.default;manualText=manual.has('text')||rules.default.manual.includes('text');paint.palette=world.appearance?.text?.palette;fixedGlow=manual.has('textGlow')||!ruleAutoGlow(rules.default,'glyphGlow');}
  if(!blocked)for(const [field,channel]of [['color','text'],['glowColor','textGlow']] as const)if(!manual.has(channel)){const value=world.appearance?.text?.[field];if(value!==undefined)paint[field]=value;}
 }
 if(!rules?.default?.enabled&&local?.palette===undefined&&(rules?.default?.imageV2||local?.color!==undefined||local?.glowColor!==undefined))paint.palette=undefined;
 const inactiveFieldPalette=rule?.imageV2&&!rule.enabled?local?.palette
  :!rule&&rules?.default?.imageV2&&!rules.default.enabled?world.appearance?.text?.palette:undefined;
 if(rule?.imageV2)paint.palette=rule.enabled&&local?.palette?local.palette:undefined;
 const color=fieldRule?.enabled&&fieldRule.imageV2&&!manualText?automaticTextColor(paint.palette):undefined;
 if(color){if(fixedGlow&&!paint.glowColor)paint.glowColor=paint.color;paint.color=color;}
 const fieldPalette=fieldRule?.enabled&&manualText?paint.palette:undefined;
 if(manualText)delete paint.palette;
 const patternSource=patternSourceActive(fieldRule,paint.palette??fieldPalette,'text');
 const patternContourSource=patternSourceActive(fieldRule,paint.palette??fieldPalette,'textContour');
 const patternGlowSource=patternSourceActive(fieldRule,paint.palette??fieldPalette,'glyphGlow');
 return {...resolvedTextPaint(paint),...(patternSource?{patternSource:true}:{}),...(patternContourSource?{patternContourSource:true}:{}),...(patternGlowSource?{patternGlowSource:true}:{}),...(textContourActive(fieldRule)?{textContour:true}:{}),...(fieldPalette?{fieldPalette}:{}),...(fixedGlow?{fixedGlow}:{}),
  ...(inactiveFieldPalette?{inactiveFieldPalette}:{}),
  ...(fieldRule?.imageV2&&(paint.palette||fieldPalette)?{fieldGlowTechnique:fieldRule.imageV2?.glowTechnique}:{}),};
}
export function nodeTextPaint(world:World,actual:Structure,lookup?:(origin:Origin)=>Structure|undefined){return resolvedNodeTextPaint(world,actual,lookup);}
