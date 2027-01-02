import {sameValue} from '../core/equality.ts';
import {createRootPaintRevision} from './spatialPresentationStyle.ts';
import {ruleAuto,ruleAutoGlow,paintLeafActive,type AutoColorRule} from '../scene/autoColors.ts';
import {activeUiEmission,activeACGlow,acCoreRadiance,acCoreHighlight,acHueRGB,acRawHueStrength,acHueShift,acRotateHueRGB,acTextEmissionEnabled,type ACGlowSettings} from '../properties/uiEmission.ts';
import {acSourceInkRGB,acSourceTuning,acInkMaterial,acAdjustInkRGB,acMaterialDisplayRGB} from '../properties/acSourceInk.ts';
import {acEmissionResponse,limitACEmissionColor} from '../text/uiEmissionACComposite.ts';
import {paletteHex,paletteRGB} from '../scene/palette.ts';
import {motifMapped,effectiveMotifGlow,glowLeafProfile,paintLeafTuning,effectivePaintTuning,backgroundInkMaterial,nativeWindowContourColor,windowContourUsesNativeShadow,windowContourRenderGlow} from '../scene/imageV2Settings.ts';
import {isInkLeaf,type MotifColorChannel,type PaintSource,type GlowLeaf,type PaintLeaf} from '../scene/autoColorChannels.ts';
import {toLinear,toDisplay} from '../scene/bloomLabMath.mjs';
import type {TextPalette,PaletteSettings} from '../properties/textPalette.ts';
import {createPalettePaint} from './palettePaint.ts';
import {setTextPaint} from '../properties/textPaint.ts';
import {textGlowShadow} from '../properties/textGlow.ts';
import {TARGETS,UI_BORDER_SELECTOR,UI_SURFACE_SELECTOR,UI_DECORATION,BUTTON_CONTOUR_SELECTOR} from '../composer/runtime/appearance/registry.ts';
import { BACKGROUND_DEFAULTS, renderedTextPaint, resolvedTextPaint, fontFamily,fontSizeScale, paintColor, type Appearance, type Paint,type ResolvedPaint } from '../properties/visual.ts';
import { setEmboldenStroke } from '../properties/embolden.ts';

export function setDOMTextPaint(target:{color:string;fontFamily:string;textShadow:string},paint:Paint={}){
 const value=setTextPaint({setColor:color=>{target.color=paintColor({color});},setGlow:(color,strength,spread)=>{target.textShadow=textGlowShadow(strength,paintColor({color}),spread);}},paint);
 target.fontFamily=fontFamily(value.font);return value;
}
export function textStyle(paint?:Paint){const style={color:'',fontFamily:'',textShadow:''};setDOMTextPaint(style,paint);return style;}

/** Native glyphs without reconstructable geometry retain the existing CSS presentation.
 * Resolve their uniform ink from AC, independently for fill and emission.
 * Spatially enrolled glyphs replace this native presentation, not its source settings.
 */
const hex=(rgb:readonly number[])=>paletteHex(rgb.map(v=>255*v));
const peak=(rgb:readonly number[])=>Math.max(...rgb);
const setPeak=(rgb:readonly number[],target:number)=>peak(rgb)>0?rgb.map(v=>v*target/peak(rgb)):[target,target,target];
function nativeRadiance(rgb:readonly number[],gain:number,uniform:number,highlight:number){
 const linear=rgb.map(toLinear);
 return acEmissionResponse(setPeak(linear,gain*peak(linear)+uniform),highlight).map(toDisplay);
}
function nativeGlowPaint(rgb:readonly number[],profile:ACGlowSettings,inherited?:readonly number[]){
 const hue=inherited??acRotateHueRGB(acHueRGB(rgb,acRawHueStrength(profile)),acHueShift(profile));
 const light=nativeRadiance(hue,2**profile.stops,profile.uniform,profile.highlight);
 const alpha=acTextEmissionEnabled(profile)?peak(light):0;
 return {glowColor:hex(inherited?hue:setPeak(light,alpha>0?1:0)),glow:alpha,glowSpread:profile.spread};
}
export function nativeACTextPaint(paint:Paint|undefined,rule:AutoColorRule|undefined,palette:TextPalette|undefined,fillChannel:'text'|'checkbox'='text',preview?:{channel:MotifColorChannel;source:PaintSource;leaf?:GlowLeaf}){
 const autoFill=preview?true:fillChannel==='checkbox'?paintLeafActive(rule,'ordinary','checkbox')||paintLeafActive(rule,'motif','checkbox'):ruleAuto(rule,'text');
 return resolveNativeACTextPaint(paint,palette,!!rule?.enabled,autoFill,ruleAutoGlow(rule,'glyphGlow'),fillChannel,preview);
}
/** Document inheritance has already resolved automatic vs authored fill and glow.
 * Use the same native AC carrier for math shapes whose geometry cannot be painted
 * by the document's spatial text mask. */
export function nativeDocumentTextPaint(paint:ResolvedPaint){
 const palette=paint.palette??paint.fieldPalette;
 if(!palette||palette.debugPattern)return renderedTextPaint(paint);
 return resolveNativeACTextPaint(paint,palette,true,!!paint.palette,!paint.fixedGlow,'text');
}
function resolveNativeACTextPaint(paint:Paint|undefined,palette:TextPalette|undefined,enabled:boolean,autoFill:boolean,autoGlow:boolean,fillChannel:'text'|'checkbox',preview?:{channel:MotifColorChannel;source:PaintSource;leaf?:GlowLeaf}){
 const base=renderedTextPaint(paint,false);
 const emission=activeUiEmission(palette),glow=activeACGlow(emission);
 if(!palette?.colors.length||!emission||!glow||!enabled)return base;
 const rawSource=(channel:MotifColorChannel)=>{
  const selected=((preview?preview.source==='motif':motifMapped(palette,channel))?palette.colors[0]:palette.dominantColor)??palette.colors[0];
  return paletteRGB(selected).map(v=>v/255);
 };
 const source=(channel:MotifColorChannel)=>acSourceInkRGB(rawSource(channel),acSourceTuning(emission));
 const authored=resolvedTextPaint(paint);
 let color=authored.color;
 const previewGlow=preview?.leaf?glowLeafProfile(palette,preview.source,preview.leaf):glow;
 const previewChannel=preview?.channel as PaintLeaf|undefined;
 const tuning=preview&&previewChannel&&isInkLeaf(previewChannel)?paintLeafTuning(palette,preview.source,previewChannel):effectivePaintTuning(palette,fillChannel,autoFill);
 if(autoFill){
  const coreGlow=preview?previewGlow:fillChannel==='text'?effectiveMotifGlow(palette,'textGlow',autoGlow)??glow:glow;
  const material=previewChannel==='background'?backgroundInkMaterial(palette):tuning.material,raw=material?.color?paletteRGB(material.color).map(v=>v/255):rawSource(preview?.channel??fillChannel);
  const fill=acSourceInkRGB(raw,material??acSourceTuning(emission)),core=acCoreRadiance(coreGlow);
  const ink=coreGlow.coreLock||preview?.channel==='textContour'?fill:nativeRadiance(fill,core.gain,core.uniform,acCoreHighlight(coreGlow));
  const shaded=ink.map(v=>Math.min(1,(v+(1-v)*(material?.paleAmount??emission.paleAmount))*tuning.brightness));
  const adjusted=material?acAdjustInkRGB(shaded,fill,raw,material):shaded;
  const limit=fillChannel==='text'&&(!previewChannel||previewChannel==='text')?material?.textColorLimit:undefined;
  color=hex(limit?.enabled?limitACEmissionColor(adjusted,adjusted,limit):adjusted);
 }
 if(!preview&&!autoGlow)return {...base,color,opacity:1-tuning.transparency,glow:authored.glow,glowColor:authored.glowColor,glowSpread:authored.glowSpread};
 const profile=preview?previewGlow:effectiveMotifGlow(palette,'textGlow')??glow;
 const mappedGlow=preview?.leaf==='borderGlow'?windowContourRenderGlow(palette,profile):profile;
 const inherited=preview?.leaf==='borderGlow'&&windowContourUsesNativeShadow(palette,true)?nativeWindowContourColor(palette,mappedGlow):undefined;
 const rgb=source(preview?.channel??'textGlow');
 const halo=nativeGlowPaint(rgb,mappedGlow,inherited);
 return {...base,color,opacity:1-tuning.transparency,...halo,glow:halo.glow*(preview?1:1-tuning.transparency)};
}
/** Native input glyphs cannot sample a wallpaper field. The carrier uses the
 * same material resolver and native halo response as other solid paint. */
export function nativeSliderTextPaint(base:ReturnType<typeof nativeACTextPaint>,rule:AutoColorRule|undefined,settings?:PaletteSettings){
 const inkActive=paintLeafActive(rule,'ordinary','sliderText'),glowActive=paintLeafActive(rule,'ordinary','sliderTextGlow');
 const tuning=paintLeafTuning(settings,'ordinary','sliderText');
 const limit=tuning.material?.textColorLimit;
 if(!inkActive&&!glowActive&&!limit?.enabled)return {color:undefined,shadow:undefined};
 const raw=paletteRGB(base.color).map(v=>v/255);
 const rgb=inkActive?acMaterialDisplayRGB(raw,tuning.material??acInkMaterial(),tuning.brightness):raw;
 const limited=limit?.enabled?limitACEmissionColor(rgb,rgb,limit):rgb;
 const color=inkActive||limit?.enabled?hex(limited):base.color;
 const opacity=inkActive?1-tuning.transparency:base.opacity;
 const halo=glowActive?nativeGlowPaint(rgb,glowLeafProfile(settings,'ordinary','sliderTextGlow')):base;
 return {color:inkActive||limit?.enabled?paintColor({color,opacity}):undefined,shadow:glowActive?textGlowShadow(halo.glow,halo.glowColor,halo.glowSpread):undefined};
}
export function textBorderStyle(paint:Paint={}){const value=renderedTextPaint(paint),halo=textGlowShadow(value.glow,value.glowColor,value.glowSpread);return {borderColor:value.color,boxShadow:halo==='none'?'var(--omnium-custom-shadow,0 0 0 transparent)':`var(--omnium-custom-shadow,0 0 0 transparent),${halo}`};}
const scrollbarCSS=`
:root[data-visual-text],:root[data-visual-text] *{scrollbar-color:var(--document-text-color,var(--visual-text-color)) transparent !important}
@supports selector(::-webkit-scrollbar){
 :root[data-visual-text],:root[data-visual-text] *{scrollbar-color:auto !important}
 :root[data-visual-text] ::-webkit-scrollbar{width:12px;height:12px;background:transparent}
 :root[data-visual-text] ::-webkit-scrollbar-track,:root[data-visual-text] ::-webkit-scrollbar-corner,:root[data-visual-text] ::-webkit-scrollbar-button{background:transparent}
 :root[data-visual-text] ::-webkit-scrollbar-thumb{background:var(--document-text-color,var(--visual-text-color));box-shadow:var(--document-text-shadow,var(--visual-text-textShadow));border-radius:6px;border:3px solid transparent;background-clip:padding-box}
 /* Reuse the native icon field. Fixed coordinates follow the thumb without scroll listeners. */
 :root[data-visual-text][data-spatial-native-field] :is(.panel,.panel *,#tools,#tools *,[data-ui-paint-owner="document"] .cm-scroller)::-webkit-scrollbar-thumb{
  background-image:var(--omnium-native-spatial-field);background-size:100vw 100vh;background-attachment:fixed;
 }
}`;
let palettePaint:ReturnType<typeof createPalettePaint>|undefined;
const buttonSurface=TARGETS.find(target=>target.id==='ui.buttons.background')!.binding!.selector!;
let previous:readonly unknown[]|undefined,borderStyle:HTMLStyleElement|undefined;
const rootPaintRevision=createRootPaintRevision();
function publishRootPaint(preview:boolean){
 const root=document.documentElement,revision=rootPaintRevision(root.style,preview);
 if(revision!==undefined)root.setAttribute('data-spatial-paint-revision',revision);
}
export function updateUIAppearance(appearance?: Appearance,text=appearance?.text,preview=false,nativeSettings?:PaletteSettings) {
  const next=[appearance,text,nativeSettings] as const;if(sameValue(next,previous)){publishRootPaint(preview);return;}previous=next;
  if(!borderStyle){borderStyle=document.createElement('style');borderStyle.dataset.textBorderPaint='';borderStyle.textContent=`
@layer omnium-native-spatial {
 :where(${buttonSurface}):not(.panel-edge){--omnium-spatial-background:button}
}
:root[data-visual-text] :is(${UI_BORDER_SELECTOR}):not(.panel-edge){border-color:var(--omnium-spatial-hide-border,${UI_DECORATION.color}) !important;box-shadow:${UI_DECORATION.shadow} !important}:root[data-visual-text] :is(${UI_BORDER_SELECTOR}):not(.panel-edge)[data-spatial-border]{border-color:transparent !important}:root[data-visual-text] :is(${UI_SURFACE_SELECTOR}):not(.panel-edge){box-shadow:${UI_DECORATION.shadow} !important}:root[data-visual-text][data-focus-theme] :is(${UI_BORDER_SELECTOR}):where(.panel),:root[data-visual-text] :is(${UI_BORDER_SELECTOR}):where(.panel[data-focus-theme]){border-color:transparent !important}${scrollbarCSS}
:root[data-visual-text] :is(${BUTTON_CONTOUR_SELECTOR}):not(.panel-edge){--omnium-contour-ink:var(--visual-button-border-color);--omnium-contour-halo:var(--visual-button-border-shadow)}
:root[data-visual-text] :is(${UI_BORDER_SELECTOR}):not(:where(${BUTTON_CONTOUR_SELECTOR}))[data-spatial-native-read]{--omnium-contour-ink:var(--visual-text-border-base-color)}
:root[data-visual-text] :is(${BUTTON_CONTOUR_SELECTOR})[data-spatial-native-read]{--omnium-contour-ink:var(--visual-button-border-base-color)}
:root[data-spatial-auto-button-contour-glow] :is(${BUTTON_CONTOUR_SELECTOR})[data-spatial-gpu-border]:not([data-spatial-native-read]){--omnium-spatial-hide-shadow:var(--omnium-custom-shadow,0 0 0 transparent)}`;document.head.append(borderStyle);}
  const root=document.documentElement.style;
  document.documentElement.toggleAttribute('data-visual-text',true);
  document.documentElement.toggleAttribute('data-visual-background',!!appearance?.background);
  (palettePaint??=createPalettePaint(document.documentElement)).render({...text,glow:0});
  root.setProperty('--visual-text-scale',String(fontSizeScale(text)));
  setEmboldenStroke(root,text?.embolden);
  const rule=appearance?.imageColors?.default;
  const nativeText={...renderedTextPaint(text,false),palette:undefined,fieldPalette:undefined};
  const fallback={...nativeACTextPaint(text,rule,appearance?.text?.palette),palette:undefined,fieldPalette:undefined};
  const style=textStyle(fallback);
  if(fallback.opacity!==undefined)style.color=paintColor({color:fallback.color,opacity:fallback.opacity});
  for(const [name,value] of Object.entries(style))root.setProperty(`--visual-text-${name}`,value);
  const sliderText=nativeSliderTextPaint(fallback,rule,nativeSettings);
  root.setProperty('--visual-slider-text-color',sliderText.color??'');
  root.setProperty('--visual-slider-text-shadow',sliderText.shadow??'');
  const checkbox=nativeACTextPaint(text,rule,appearance?.text?.palette,'checkbox');
  root.setProperty('--visual-checkbox-ink',checkbox.opacity===undefined?checkbox.color:paintColor({color:checkbox.color,opacity:checkbox.opacity}));
  const palette=appearance?.text?.palette;
  for(const channel of ['background','button'] as const){
   const automatic=!!palette?.colors.length&&ruleAuto(rule,channel),source=motifMapped(palette,channel)?'motif':'ordinary';
   document.documentElement.toggleAttribute('data-spatial-auto-'+channel,automatic);
   const p=nativeACTextPaint(text,rule,palette,'text',{channel,source});
   const tuning=effectivePaintTuning(palette,channel,automatic);
   root.setProperty('--omnium-native-spatial-'+channel+'-ink',automatic?paintColor({color:p.color,opacity:1-tuning.transparency}):'');
  }
  const iconTuning=effectivePaintTuning(palette,'icon',ruleAuto(rule,'icon'));
  root.setProperty('--omnium-native-spatial-icon-brightness',String(iconTuning.material?1:iconTuning.brightness));
  root.setProperty('--omnium-native-spatial-icon-opacity',String(1-iconTuning.transparency));
  const checkboxAuto=paintLeafActive(rule,'ordinary','checkbox')||paintLeafActive(rule,'motif','checkbox');
  root.setProperty('--visual-checkbox-auto-ink',checkboxAuto?paintColor({color:checkbox.color,opacity:checkbox.opacity??1}):'');
  const dominant=palette?.dominantColor;
  const borderGlow=ruleAutoGlow(rule,'borderGlow'),authored=resolvedTextPaint(text);
  const borderHalo=borderGlow?nativeACTextPaint(text,rule,palette,'text',{channel:'border',source:motifMapped(palette,'borderGlow')?'motif':'ordinary',leaf:'borderGlow'}):authored;
  const border=textBorderStyle({...nativeText,color:ruleAuto(rule,'border')?(dominant??nativeText.color):appearance?.text?.color,glow:borderHalo.glow,glowColor:borderHalo.glowColor,glowSpread:borderHalo.glowSpread});const borderTuning=effectivePaintTuning(palette,'border',ruleAuto(rule,'border'));
  const borderColor=ruleAuto(rule,'border')&&motifMapped(palette,'border')?palette?.colors[0]??border.borderColor:border.borderColor;
  const tunedBorder=borderTuning.material?paletteHex(acMaterialDisplayRGB(paletteRGB(borderColor).map(v=>v/255),borderTuning.material,borderTuning.brightness).map(v=>v*255)):borderTuning.brightness===1?borderColor:paletteHex(paletteRGB(borderColor).map(c=>Math.min(255,c*borderTuning.brightness)));
  document.documentElement.toggleAttribute('data-spatial-auto-window-contour-glow',borderGlow&&!windowContourUsesNativeShadow(palette,borderGlow));
  root.setProperty('--visual-text-border-base-color',borderColor);
  root.setProperty('--visual-text-border-color',borderTuning.transparency===0?tunedBorder:paintColor({color:tunedBorder,opacity:1-borderTuning.transparency}));root.setProperty('--visual-text-border-shadow',border.boxShadow);
  const buttonBorderAuto=ruleAuto(rule,'buttonBorder'),buttonBorderGlow=ruleAutoGlow(rule,'buttonBorderGlow');
  const buttonBorderPaint=nativeACTextPaint(text,rule,palette,'text',{channel:'buttonBorder',source:motifMapped(palette,'buttonBorder')?'motif':'ordinary',leaf:'buttonBorderGlow'});
  const buttonHalo=nativeACTextPaint(text,rule,palette,'text',{channel:'buttonBorder',source:motifMapped(palette,'buttonBorderGlow')?'motif':'ordinary',leaf:'buttonBorderGlow'});
  const buttonBorder=textBorderStyle({...nativeText,color:buttonBorderAuto?buttonBorderPaint.color:authored.color,glow:buttonBorderGlow?buttonHalo.glow:authored.glow,glowColor:buttonBorderGlow?buttonHalo.glowColor:authored.glowColor,glowSpread:buttonBorderGlow?buttonHalo.glowSpread:authored.glowSpread});
  root.setProperty('--visual-button-border-base-color',buttonBorder.borderColor);
  document.documentElement.toggleAttribute('data-spatial-contour-alpha',borderTuning.transparency>0||buttonBorderAuto&&(buttonBorderPaint.opacity??1)<1);
  document.documentElement.toggleAttribute('data-spatial-auto-button-contour-glow',buttonBorderGlow);
  root.setProperty('--visual-button-border-color',buttonBorderAuto?paintColor({color:buttonBorder.borderColor,opacity:buttonBorderPaint.opacity??1}):buttonBorder.borderColor);
  root.setProperty('--visual-button-border-shadow',buttonBorder.boxShadow);
  const background=appearance?.background;
  const paint={...BACKGROUND_DEFAULTS,...background};
  root.setProperty('--visual-background',background?paintColor(paint):'');
  publishRootPaint(preview);
}
