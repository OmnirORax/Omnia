import {ruleAuto} from '../scene/autoColors.ts';
import {createPalettePaint} from './palettePaint.ts';
import {setTextPaint} from '../properties/textPaint.ts';
import {textGlowShadow} from '../properties/textGlow.ts';
import {TARGETS,UI_BORDER_SELECTOR,UI_SURFACE_SELECTOR,UI_DECORATION} from '../composer/runtime/appearance/registry.ts';
import { BACKGROUND_DEFAULTS, renderedTextPaint, fontFamily,fontSizeScale, paintColor, type Appearance, type Paint } from '../properties/visual.ts';
import { setEmboldenStroke } from '../properties/embolden.ts';

export function setDOMTextPaint(target:{color:string;fontFamily:string;textShadow:string},paint:Paint={}){
 const value=setTextPaint({setColor:color=>{target.color=paintColor({color});},setGlow:(color,strength,spread)=>{target.textShadow=textGlowShadow(strength,paintColor({color}),spread);}},paint);
 target.fontFamily=fontFamily(value.font);return value;
}
export function textStyle(paint?:Paint){const style={color:'',fontFamily:'',textShadow:''};setDOMTextPaint(style,paint);return style;}

export function textBorderStyle(paint:Paint={}){const value=renderedTextPaint(paint),halo=textGlowShadow(value.glow,value.glowColor,value.glowSpread);return {borderColor:value.color,boxShadow:halo==='none'?'var(--omnium-custom-shadow,0 0 0 transparent)':`var(--omnium-custom-shadow,0 0 0 transparent),${halo}`};}
const scrollbarCSS=`
:root[data-visual-text],:root[data-visual-text] *{scrollbar-color:var(--document-text-color,var(--visual-text-color)) transparent !important}
@supports selector(::-webkit-scrollbar){
 :root[data-visual-text],:root[data-visual-text] *{scrollbar-color:auto !important}
 :root[data-visual-text] ::-webkit-scrollbar{width:12px;height:12px;background:transparent}
 :root[data-visual-text] ::-webkit-scrollbar-track,:root[data-visual-text] ::-webkit-scrollbar-corner,:root[data-visual-text] ::-webkit-scrollbar-button{background:transparent}
 :root[data-visual-text] ::-webkit-scrollbar-thumb{background:var(--document-text-color,var(--visual-text-color));box-shadow:var(--document-text-shadow,var(--visual-text-textShadow));border-radius:6px}
}`;
let palettePaint:ReturnType<typeof createPalettePaint>|undefined;
const buttonSurface=TARGETS.find(target=>target.id==='ui.buttons.background')!.binding!.selector!;
let previous='',borderStyle:HTMLStyleElement|undefined;
export function updateUIAppearance(appearance?: Appearance,text=appearance?.text) {
  const next=JSON.stringify([appearance,text]);if(next===previous)return;previous=next;
  if(!borderStyle){borderStyle=document.createElement('style');borderStyle.dataset.textBorderPaint='';borderStyle.textContent=`
@layer omnium-native-spatial {
 :where(${buttonSurface}):not(.panel-edge){--omnium-spatial-background:button}
}
:root[data-visual-text] :is(${UI_BORDER_SELECTOR}):not(.panel-edge){border-color:var(--omnium-spatial-hide-border,${UI_DECORATION.color}) !important;box-shadow:${UI_DECORATION.shadow} !important}:root[data-visual-text] :is(${UI_BORDER_SELECTOR}):not(.panel-edge)[data-spatial-border]{border-color:transparent !important}:root[data-visual-text] :is(${UI_SURFACE_SELECTOR}):not(.panel-edge){box-shadow:${UI_DECORATION.shadow} !important}:root[data-visual-text][data-focus-theme] :is(${UI_BORDER_SELECTOR}):where(.panel),:root[data-visual-text] :is(${UI_BORDER_SELECTOR}):where(.panel[data-focus-theme]){border-color:transparent !important}${scrollbarCSS}`;document.head.append(borderStyle);}
  const root=document.documentElement.style;
  document.documentElement.toggleAttribute('data-visual-text',true);
  document.documentElement.toggleAttribute('data-visual-background',!!appearance?.background);
  (palettePaint??=createPalettePaint(document.documentElement)).render({...text,glow:0});
  root.setProperty('--visual-text-scale',String(fontSizeScale(text)));
  setEmboldenStroke(root,text?.embolden);
  const rule=appearance?.imageColors?.default;
   const nativeText={...renderedTextPaint(text,false),...(ruleAuto(rule,'textGlow')?{glow:0}:{}),palette:undefined,fieldPalette:undefined};
  for(const [name,value] of Object.entries(textStyle(nativeText))) {
    root.setProperty(`--visual-text-${name}`,value);
  }
  const dominant=appearance?.text?.palette?.dominantColor;
  const border=textBorderStyle({...nativeText,color:ruleAuto(rule,'border')?(dominant??nativeText.color):appearance?.text?.color,glowColor:ruleAuto(rule,'textGlow')?(dominant??nativeText.glowColor):appearance?.text?.glowColor});root.setProperty('--visual-text-border-color',border.borderColor);root.setProperty('--visual-text-border-shadow',border.boxShadow);
  const background=appearance?.background;
  const paint={...BACKGROUND_DEFAULTS,...background};
  root.setProperty('--visual-background',background?paintColor(paint):'');
}
