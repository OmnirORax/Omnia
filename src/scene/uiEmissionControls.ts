import {V3_EDGE_CONTRAST_MODES,v3EdgeContrastStrength} from '../properties/uiEdgeContrast.ts';
import {DEFAULT_UI_EMISSION,DEFAULT_V3_GLOW,V3_GLOW_MAX_SPREAD,V3_HUE_SHIFT,v3BWThreshold,V3_GLOW_STOPS,V3_GLOW_UNIFORM,V3_TEXT_EFFECTS,V3_EDGE_THICKNESS,v3EdgeThickness,v3ContrastThickness,v3TextThicknessDelta,V3_NEAR_TEXT_RADIUS,v3NearTextRadius,v3CoreMode,v3CoreModeDelta,v3CoreLevel,v3TextEmissionEnabled,v3TextureGlowEnabled,v3TextureSpread,v3SpreadDelta,activeUiEmission,resolveV3Glow,type UiEmissionSettings,type V3GlowSettings} from '../properties/uiEmission.ts';
import {configureImageColorRule,ruleAuto,setAutoColorChannel} from './autoColors.ts';
import {uiEmissionPalette} from './imageV2Settings.ts';
import {sceneSlider} from './sceneSlider.ts';
import {v3CoverageMass} from './uiEmissionPropagationMath.mjs';
import {createEmissionBallPreviews} from './uiEmissionBallPreviews.ts';
import type {World} from '../core/model.ts';
import type {PaletteSettings} from '../properties/textPalette.ts';
import type {Paint} from '../properties/visual.ts';
import {paintForm} from '../ui/visualControls.ts';

type Host={read:()=>World;change:(edit:(world:World)=>void)=>void;subscribe:(listener:()=>void)=>()=>void;
 preview:(world:World)=>void;previewAppearance?:(world:World)=>void;previewTheme?:(origin:undefined,settings?:PaletteSettings)=>Paint|undefined;
 previewText?:(origin:undefined,patch?:Paint)=>void;feedback:(text:string)=>void};

/** V3 controls are global. V2 retains its separate controls and saved values. */
export function uiEmissionControls(host:Host,body:HTMLElement,subscriptions:(()=>void)[],attempt:(action:()=>void)=>void){
 const rule=()=>host.read().appearance?.imageColors?.default;
 const sceneSettings=()=>rule()?.imageV2?.uiEmission??DEFAULT_UI_EMISSION;
 let draft:UiEmissionSettings|undefined;
 const current=()=>draft??sceneSettings();
 const active=()=>!!rule()?.enabled&&!!rule()?.imageV2?.uiEmission?.enabled&&!activeUiEmission(rule()?.imageV2)?.v4;
 const editable=()=>!!draft||active();
 const update=(delta:Partial<UiEmissionSettings>,enable=false)=>{
  if(draft){draft={...draft,...delta};sync();return;}
  host.change(world=>{
  const before=world.appearance?.imageColors?.default;
  const settings={...DEFAULT_UI_EMISSION,...before?.imageV2?.uiEmission,...delta};
  const v4=before?.imageV2?.uiEmissionV4;
  configureImageColorRule(world,undefined,{uiEmission:settings,...(enable&&v4?{uiEmissionV4:{...v4,enabled:false}}:{})},enable&&!before?.enabled?true:undefined);
  });
 };
 // Preview-only edits live exclusively in this panel's draft. Neither
 // a world write nor a wallpaper/appearance preview is needed.
 const balls=createEmissionBallPreviews(on=>{
  if(on===!!draft)return;
  const scene=sceneSettings();
  draft=on?{...DEFAULT_UI_EMISSION,...scene,glow:{...DEFAULT_V3_GLOW,...scene.glow}}:undefined;
  ballDelta=undefined;sync();
 });subscriptions.push(()=>balls.dispose());
 let ballDelta:Partial<UiEmissionSettings>|undefined;
 const syncBalls=()=>{const settings={...current(),...ballDelta};balls.update({...settings,glow:{...DEFAULT_V3_GLOW,...settings.glow}});};
 const syncs:(()=>void)[]=[];
 const slider=sceneSlider(body,subscriptions,attempt,syncs,()=>{},()=>!draft);
 function checkbox(label:string,read:()=>boolean,commit:(value:boolean)=>void,disabled?:()=>boolean){
  const row=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';row.append(label,input);body.append(row);
  input.onchange=()=>attempt(()=>commit(input.checked));
  syncs.push(()=>{input.checked=read();input.disabled=disabled?.()??false;});
 }
 checkbox('Use V3',active,on=>update({enabled:on},on),()=>!!draft);
 for(const [channel,label] of [['text','text'],['textGlow','glow'],['border','window borders'],['background','window backgrounds'],['button','button surfaces'],['icon','icons'],['nodes','node surfaces'],['binders','binder surfaces']] as const)
  checkbox('Auto '+label,()=>active()&&ruleAuto(rule(),channel),on=>host.change(world=>setAutoColorChannel(world,undefined,channel,on)),()=>!!draft||!active());
 const modeRow=document.createElement('label'),mode=document.createElement('select');
 mode.add(new Option('Global dimming','global'));mode.add(new Option('Highlight compression','highlights'));mode.add(new Option('Near-text compression','local'));
 modeRow.append('Background mode',mode);body.append(modeRow);
 mode.onchange=()=>attempt(()=>update({backgroundMode:mode.value==='local'?'local':mode.value==='highlights'?'highlights':'global'}));
 syncs.push(()=>{mode.value=current().backgroundMode;mode.disabled=!editable();});
 function preview(delta?:Partial<UiEmissionSettings>){
  ballDelta=delta;syncBalls();
  if(draft)return;
  const world=host.read(),previous=rule();
  if(!delta||!previous||!active()){host.previewTheme?.(undefined);host.preview(world);return;}
  const settings={...current(),...delta};
  host.previewTheme?.(undefined,uiEmissionPalette(settings));
  host.preview({...world,appearance:{...world.appearance,imageColors:{...world.appearance?.imageColors,default:{...previous,imageV2:{...previous.imageV2,uiEmission:settings}}}}});
 }
 type NumericKey=Exclude<keyof UiEmissionSettings,'enabled'|'backgroundMode'|'glow'|'textEffect'|'edgeThickness'|'edgeContrastThickness'|'edgeContrast'|'edgeContrastStrength'|'nearTextRadius'|'visibleColorOnly'|'bwThreshold'|'bwCutoff'|'neutralEdgesOnly'>;
 for(const [key,label,max,bitmap] of [
  ['backgroundBrightness','Background brightness %',100,false],['backgroundOffset','Background black lift %',100,false],
  ['fillGain','Fill intensity %',200,true],['fillOffset','Fill black lift %',100,true],
  ['paleAmount','Pale %',99,false],['saturation','Saturation %',200,true],
 ] as const satisfies readonly (readonly [NumericKey,string,number,boolean])[]){
  const row=slider(label,0,max,()=>Math.round(current()[key]*100),n=>update({[key]:n/100}),{
   preview:n=>preview(n===undefined?undefined:{[key]:n/100}),bitmap,
  });
  if(key==='paleAmount')balls.add(row,label,()=>[{[key]:0},{[key]:max/100}]);
  syncs.push(()=>{row.querySelector('input')!.disabled=!editable();});
 }
 const glow=()=>resolveV3Glow(current().glow);
 // Glow parameters do not change the inherited palette or image pixels.
 // Preview the actual resolved appearance directly, without awaiting the
 // sampled-palette analysis queue or re-deriving any motif colors.
 const glowWorld=(world:World,settings:UiEmissionSettings):World=>{
  const appearance=world.appearance,rule=appearance?.imageColors?.default,text=appearance?.text;
  if(!rule)return world;
  return {...world,appearance:{...appearance,imageColors:{...appearance?.imageColors,default:{...rule,imageV2:{...rule.imageV2,uiEmission:settings}}},
   ...(text?.palette?{text:{...text,palette:{...text.palette,uiEmission:settings}}}:{})}};
 };
 const localRadius=slider('Near-text radius (px)',V3_NEAR_TEXT_RADIUS.min,V3_NEAR_TEXT_RADIUS.max,()=>v3NearTextRadius(current()),n=>update({nearTextRadius:n}),{
  step:V3_NEAR_TEXT_RADIUS.step,previewInterval:16,format:n=>Number(n.toFixed(2))+' px',
  preview:n=>{
   if(draft||!host.previewAppearance){preview(n===undefined?undefined:{nearTextRadius:n});return;}
   const world=host.read();
   host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),nearTextRadius:n}));
  },
 });
 modeRow.after(localRadius);
 syncs.push(()=>{localRadius.style.display=current().backgroundMode==='local'?'':'none';localRadius.querySelector('input')!.disabled=!editable()||current().backgroundMode!=='local';});
 const effectRow=document.createElement('label'),effect=document.createElement('select');
 for(const [id,label] of V3_TEXT_EFFECTS)effect.add(new Option(label,id));
 effectRow.append('Text effect',effect);body.append(effectRow);
 effect.onchange=()=>attempt(()=>{
  const choice=V3_TEXT_EFFECTS.find(([id])=>id===effect.value)?.[0];
  if(!choice||draft)return;
  host.change(world=>{
   const settings={...DEFAULT_UI_EMISSION,...world.appearance?.imageColors?.default?.imageV2?.uiEmission,textEffect:choice};
   world.appearance=glowWorld(world,settings).appearance;
  });
 });
 syncs.push(()=>{effect.value=current().textEffect??'off';effect.disabled=!!draft||!active();});
 const edgeRow=slider('Text effect thickness ×',V3_EDGE_THICKNESS.min,V3_EDGE_THICKNESS.max,()=>v3EdgeThickness(current()),n=>{
  host.change(world=>{
   const before={...DEFAULT_UI_EMISSION,...world.appearance?.imageColors?.default?.imageV2?.uiEmission};
   const settings={...before,...v3TextThicknessDelta(before,n)};
   world.appearance=glowWorld(world,settings).appearance;
  });
 },{step:V3_EDGE_THICKNESS.step,format:n=>Number(n.toFixed(2))+'×',previewInterval:16,preview:n=>{
  if(draft||!active())return;
  const world=host.read();
  if(host.previewAppearance)host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),...v3TextThicknessDelta(current(),n)}));
  else preview(n===undefined?undefined:v3TextThicknessDelta(current(),n));
 }});
 syncs.push(()=>{const s=current();edgeRow.querySelector('input')!.disabled=!!draft||!active()||!s.textEffect||s.textEffect==='off';});
 // Edge appearance is independent from glyph shape and from core/halo gain.
 const updateEdge=(delta:Partial<UiEmissionSettings>)=>{
  host.change(world=>{
   const settings={...DEFAULT_UI_EMISSION,...world.appearance?.imageColors?.default?.imageV2?.uiEmission,...delta};
   world.appearance=glowWorld(world,settings).appearance;
  });
 };
 checkbox('only on b/w',()=>!!current().neutralEdgesOnly,on=>updateEdge({neutralEdgesOnly:on}),()=>!!draft||!active());
 const contrastRow=document.createElement('label'),contrast=document.createElement('select');
 const contrastGroups=new Map<string,HTMLOptGroupElement>();
 for(const [id,label,group] of V3_EDGE_CONTRAST_MODES){
  if(id==='off'){contrast.add(new Option(label,id));continue;}
  let bucket=contrastGroups.get(group);
  if(!bucket){bucket=document.createElement('optgroup');bucket.label=group;contrastGroups.set(group,bucket);contrast.append(bucket);}
  bucket.append(new Option(label,id));
 }
 contrastRow.append('Edge contrast',contrast);body.append(contrastRow);
 contrast.title='Fixed color relations on the existing glyph contour. No adaptive analysis.';
 contrast.onchange=()=>attempt(()=>{
  const choice=V3_EDGE_CONTRAST_MODES.find(([id])=>id===contrast.value)?.[0];
  if(choice&&!draft&&active())updateEdge({edgeContrast:choice});
 });
 syncs.push(()=>{contrast.value=current().edgeContrast??'off';contrast.disabled=!!draft||!active();});
 const contrastWidthRow=slider('Edge contrast thickness ×',V3_EDGE_THICKNESS.min,V3_EDGE_THICKNESS.max,()=>v3ContrastThickness(current()),n=>updateEdge({edgeContrastThickness:n}),{
  step:V3_EDGE_THICKNESS.step,format:n=>Number(n.toFixed(2))+'×',previewInterval:16,preview:n=>{
   if(draft||!active())return;
   const world=host.read();
   if(host.previewAppearance)host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),edgeContrastThickness:n}));
   else preview(n===undefined?undefined:{edgeContrastThickness:n});
  },
 });
 syncs.push(()=>{contrastWidthRow.querySelector('input')!.disabled=!!draft||!active()||!current().edgeContrast||current().edgeContrast==='off';});
 const strengthRow=slider('Edge contrast strength %',0,100,()=>v3EdgeContrastStrength(current())*100,n=>updateEdge({edgeContrastStrength:n/100}),{
  step:1,previewInterval:16,format:n=>Math.round(n)+'%',preview:n=>{
   if(draft||!active())return;
   const world=host.read();
   if(host.previewAppearance)host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),edgeContrastStrength:n/100}));
   else preview(n===undefined?undefined:{edgeContrastStrength:n/100});
  },
 });
 syncs.push(()=>{strengthRow.querySelector('input')!.disabled=!!draft||!active()||!current().edgeContrast||current().edgeContrast==='off';});
 const updateGlow=(delta:Partial<V3GlowSettings>)=>{
  if(draft){update({glow:{...glow(),...delta}});return;}
  host.change(world=>{
  const settings={...DEFAULT_UI_EMISSION,...world.appearance?.imageColors?.default?.imageV2?.uiEmission,glow:{...glow(),...delta}};
  world.appearance=glowWorld(world,settings).appearance;
  });
 };
 const previewGlow=(delta?:Partial<V3GlowSettings>)=>{
  ballDelta=delta?{glow:{...glow(),...delta}}:undefined;syncBalls();
  if(draft)return;
  if(!host.previewAppearance){preview(delta?{glow:{...glow(),...delta}}:undefined);return;}
  const world=host.read();
  if(!delta||!active()){host.previewAppearance(world);return;}
  host.previewAppearance(glowWorld(world,{...current(),glow:{...glow(),...delta}}));
 };
 const sourceRow=document.createElement('label'),sourceMode=document.createElement('select');
 sourceMode.add(new Option('RGB','rgb'));sourceMode.add(new Option('Raw hue','hue'));sourceMode.add(new Option('Hue shift','hueShift'));
 sourceRow.append('Glow source',sourceMode);body.append(sourceRow);
 sourceMode.title='Raw hue strengthens existing hue in proportion to source saturation, preserving peak brightness without amplifying near-neutral noise into fully saturated colors. Hue shift rotates hue without changing saturation or peak brightness.';
 sourceMode.onchange=()=>attempt(()=>updateGlow({sourceMode:sourceMode.value==='hueShift'?'hueShift':sourceMode.value==='hue'?'hue':'rgb'}));
 syncs.push(()=>{sourceMode.value=glow().sourceMode??'rgb';sourceMode.disabled=!editable();});
 const inheritanceRow=document.createElement('label'),inheritanceMode=document.createElement('select');
 inheritanceMode.add(new Option('Pixel','pixel'));inheritanceMode.add(new Option('Local average','average'));
 inheritanceRow.append('Text emission inheritance',inheritanceMode);body.append(inheritanceRow);
 inheritanceMode.onchange=()=>attempt(()=>updateGlow({inheritanceMode:inheritanceMode.value==='average'?'average':'pixel'}));
 syncs.push(()=>{inheritanceMode.value=glow().inheritanceMode??'pixel';inheritanceMode.disabled=!editable()||!v3TextEmissionEnabled(glow());});
 const bwRow=slider('b/w %',0,100,()=>Math.round(v3BWThreshold(current())*100),n=>update({bwCutoff:n/100}),{
  step:1,format:n=>Math.round(n)+'%',preview:n=>preview(n===undefined?undefined:{bwCutoff:n/100}),bitmap:true,
 });
 bwRow.title='Actual minimum brightness and saturation required to retain color. 0% disables neutralization; 100% neutralizes every color. Only on b/w remains independent and uses 9% when neutralization is off.';
 syncs.push(()=>{bwRow.querySelector('input')!.disabled=!editable();});
 const hueShiftRow=slider('Hue shift %',V3_HUE_SHIFT.min*100,V3_HUE_SHIFT.max*100,()=>Math.round((glow().hueShift??V3_HUE_SHIFT.initial)*100),n=>updateGlow({hueShift:n/100}),{
  step:1,previewInterval:16,format:n=>(glow().hueShiftReverse?'−':'+')+Math.round(n)+'%',preview:n=>previewGlow(n===undefined?undefined:{hueShift:n/100}),
 });
 const hueShiftInput=hueShiftRow.querySelector('input')!,hueShiftLabel=document.createElement('span'),hueShiftSign=document.createElement('button');
 hueShiftLabel.style.cssText='display:inline-flex;align-items:center;gap:3px;white-space:nowrap';
 hueShiftSign.type='button';hueShiftSign.setAttribute('aria-label','Reverse hue shift');
 hueShiftSign.style.cssText='padding:0 4px;min-width:0;line-height:1.2;font:inherit;border:1px solid currentColor;border-radius:3px;background:transparent;color:inherit;cursor:pointer';
 hueShiftSign.onclick=event=>{event.preventDefault();hueShiftInput.blur();attempt(()=>updateGlow({hueShiftReverse:!glow().hueShiftReverse}));};
 hueShiftLabel.append('Hue shift ',hueShiftSign);hueShiftRow.firstChild!.replaceWith(hueShiftLabel);
 syncs.push(()=>{
  const g=glow(),disabled=!editable()||!v3TextEmissionEnabled(g);
  hueShiftRow.style.display=g.sourceMode==='hueShift'?'':'none';
  hueShiftInput.disabled=hueShiftSign.disabled=disabled;
  hueShiftSign.textContent=g.hueShiftReverse?'−':'+';
  hueShiftSign.setAttribute('aria-pressed',String(!!g.hueShiftReverse));
 });
 checkbox('Text emission',()=>v3TextEmissionEnabled(glow()),on=>updateGlow({textEmissionEnabled:on}),()=>!editable());
 const textLimitRow=document.createElement('label'),textLimitToggle=document.createElement('input');
 textLimitToggle.type='checkbox';textLimitRow.append('Limit text accumulation',textLimitToggle);body.append(textLimitRow);
 textLimitRow.title='Lock the text accumulation budget at the current spread and distribution. Wider spread redistributes that budget without increasing it. Glow intensity remains independent.';
 textLimitToggle.onchange=()=>attempt(()=>{
  const g=glow();
  updateGlow({textAccumulationLimit:textLimitToggle.checked?v3CoverageMass(g.spread,g.distribution):null});
 });
 syncs.push(()=>{
  const g=glow();
  textLimitRow.style.display=v3TextEmissionEnabled(g)?'':'none';textLimitToggle.checked=g.textAccumulationLimit!=null;textLimitToggle.disabled=!editable();
 });
 checkbox('Texture glow',()=>v3TextureGlowEnabled(glow()),on=>updateGlow({textureGlowEnabled:on}),()=>!editable());
 const textureIntensityRow=document.createElement('label'),textureIntensityToggle=document.createElement('input');
 textureIntensityToggle.type='checkbox';textureIntensityRow.append('Couple texture intensity',textureIntensityToggle);body.append(textureIntensityRow);
 textureIntensityRow.title='Allow proportional and uniform glow intensity to affect texture glow.';
 textureIntensityToggle.onchange=()=>attempt(()=>updateGlow({patternIntensityCoupled:textureIntensityToggle.checked}));
 syncs.push(()=>{
  const g=glow();
  textureIntensityRow.style.display=v3TextureGlowEnabled(g)?'':'none';
  textureIntensityToggle.checked=g.patternIntensityCoupled===true;textureIntensityToggle.disabled=!editable();
 });
 // Capture a geometry-independent bound at the current spread. This does
 // not read back a GPU field or invalidate its cached convolution.
 const textureLimitRow=document.createElement('label'),textureLimitToggle=document.createElement('input');
 textureLimitToggle.type='checkbox';textureLimitRow.append('Limit texture accumulation',textureLimitToggle);body.append(textureLimitRow);
 textureLimitRow.title='Cap summed glyph influence before color amplification. Enabling captures the current spread and distribution full-coverage upper bound until switched off.';
 textureLimitToggle.onchange=()=>attempt(()=>{
  const g=glow();
  updateGlow({patternAccumulationLimit:textureLimitToggle.checked?v3CoverageMass(v3TextureSpread(g),g.distribution):null});
 });
 syncs.push(()=>{
  const g=glow(),visible=v3TextureGlowEnabled(g),enabled=g.patternAccumulationLimit!=null;
  textureLimitRow.style.display=visible?'':'none';textureLimitToggle.checked=enabled;textureLimitToggle.disabled=!editable();
 });
 const backendRow=document.createElement('label'),backend=document.createElement('select');
 backend.add(new Option('Cached separate fields (approximation)','separate'));
 backend.add(new Option('Cached joint emission (refresh at rest)','joint'));
 backendRow.append('Propagation',backend);body.append(backendRow);
 backend.onchange=()=>attempt(()=>updateGlow({propagation:backend.value==='separate'?'separate':'joint'}));
 syncs.push(()=>{backend.value=glow().propagation;backend.disabled=!!draft||!active()||!v3TextEmissionEnabled(glow());});
 // A single visible control with two independently stored values.
 // Preserve the original slider positions and increments, not just endpoints.
 let uniformMode=false;
 const intensityIndex=syncs.length;
 // Keep the original 100% reference and both existing increments.
 const intensityMax=()=>{const r=uniformMode?V3_GLOW_UNIFORM:V3_GLOW_STOPS;return Math.round((r.max-r.min)/r.step);};
 const intensityRead=()=>uniformMode?(glow().uniform-V3_GLOW_UNIFORM.min)/V3_GLOW_UNIFORM.step:(glow().stops-V3_GLOW_STOPS.min)/V3_GLOW_STOPS.step;
 const intensityDelta=(n:number):Partial<V3GlowSettings>=>uniformMode?{uniform:Number((V3_GLOW_UNIFORM.min+n*V3_GLOW_UNIFORM.step).toFixed(2))}:{stops:Number((V3_GLOW_STOPS.min+n*V3_GLOW_STOPS.step).toFixed(1))};
 const intensityRow=slider('Intensity',0,intensityMax,intensityRead,n=>updateGlow(intensityDelta(n)),{
  step:1,previewInterval:16,format:n=>uniformMode?String(Number((n*.05).toFixed(2))):(100*n*V3_GLOW_STOPS.step/(V3_GLOW_STOPS.referenceMax-V3_GLOW_STOPS.min)).toFixed(1)+'%',
  preview:n=>previewGlow(n===undefined?undefined:intensityDelta(n)),
 });
 const intensityInput=intensityRow.querySelector('input')!;
 const modeLabel=document.createElement('span');
 modeLabel.style.cssText='display:inline-flex;align-items:center;gap:3px;white-space:nowrap';
 const modes=([['%',false,'Proportional intensity'],['-',true,'Uniform intensity']] as const).map(([symbol,uniform,title])=>{
  const button=document.createElement('button');
  button.type='button';button.textContent=symbol;button.title=title;button.setAttribute('aria-label',title);
  button.style.cssText='padding:0 4px;min-width:0;line-height:1.2;font:inherit;border:1px solid transparent;border-radius:3px;background:transparent;color:inherit;cursor:pointer';
  button.onclick=event=>{event.preventDefault();if(uniformMode===uniform)return;intensityInput.blur();uniformMode=uniform;syncs[intensityIndex]();syncIntensityMode();syncBalls();};
  modeLabel.append(button);
  return {button,uniform};
 });
 balls.add(intensityRow,'Intensity',()=>[{glow:intensityDelta(0)},{glow:intensityDelta(intensityMax())}],modeLabel);
 function syncIntensityMode(){
  intensityInput.disabled=!editable();
  intensityInput.setAttribute('aria-label',uniformMode?'Uniform intensity':'Proportional intensity');
  for(const {button,uniform} of modes){
   const selected=uniformMode===uniform;
   button.disabled=!editable();button.setAttribute('aria-pressed',String(selected));
   button.style.opacity=selected?'1':'.5';
   button.style.borderColor=selected?'currentColor':'transparent';
   button.style.fontWeight=selected?'bold':'normal';
   button.style.background=selected?'color-mix(in srgb, currentColor 15%, transparent)':'transparent';
  }
 }
 syncs.push(syncIntensityMode);
 let spreadTarget:'emission'|'texture'='emission';
 const effectiveSpreadTarget=()=>{
  const g=glow(),text=v3TextEmissionEnabled(g),texture=v3TextureGlowEnabled(g);
  return texture&&!text?'texture':text&&!texture?'emission':spreadTarget;
 };
 const spreadIndex=syncs.length;
 const spreadRead=()=>effectiveSpreadTarget()==='texture'?v3TextureSpread(glow()):glow().spread;
 const spreadDelta=(n:number)=>v3SpreadDelta(glow(),effectiveSpreadTarget(),n);
 const spreadRow=slider('Glow spread (px)',0,V3_GLOW_MAX_SPREAD,spreadRead,n=>updateGlow(spreadDelta(n)),{
  step:1,previewInterval:16,preview:n=>previewGlow(n===undefined?undefined:spreadDelta(n)),
 });
 const spreadInput=spreadRow.querySelector('input')!,spreadModes=document.createElement('span');
 spreadModes.style.cssText='display:inline-flex;align-items:center;gap:3px;white-space:nowrap';
 const spreadButtons=(['emission','texture'] as const).map(target=>{
  const button=document.createElement('button');button.type='button';button.textContent=target==='emission'?'E':'T';
  button.title=target==='emission'?'Text emission spread':'Texture glow spread';button.setAttribute('aria-label',button.title);
  button.style.cssText='padding:0 4px;min-width:0;line-height:1.2;font:inherit;border:1px solid transparent;border-radius:3px;background:transparent;color:inherit;cursor:pointer';
  button.onclick=event=>{event.preventDefault();spreadInput.blur();spreadTarget=target;syncs[spreadIndex]();syncSpreadTarget();syncBalls();};
  spreadModes.append(button);return {button,target};
 });
 // Existing ball icons illustrate emission, not a wallpaper texture.
 balls.add(spreadRow,'Glow spread (px)',()=>[{glow:{spread:0}},{glow:{spread:V3_GLOW_MAX_SPREAD}}],spreadModes);
 function syncSpreadTarget(){
  const g=glow(),text=v3TextEmissionEnabled(g),texture=v3TextureGlowEnabled(g),target=effectiveSpreadTarget();
  spreadInput.disabled=!editable()||!text&&!texture;
  spreadInput.setAttribute('aria-label',target==='emission'?'Text emission spread':'Texture glow spread');
  spreadRow.title=spreadInput.getAttribute('aria-label')!;
  for(const {button,target:choice} of spreadButtons){
   const selected=target===choice;button.disabled=!editable()||(choice==='emission'?!text:!texture);
   button.setAttribute('aria-pressed',String(selected));button.style.opacity=selected?'1':'.5';
   button.style.borderColor=selected?'currentColor':'transparent';button.style.fontWeight=selected?'bold':'normal';
   button.style.background=selected?'color-mix(in srgb, currentColor 15%, transparent)':'transparent';
  }
  // Do not display emission thumbnails as texture previews.
  for(const button of [spreadRow.firstElementChild,spreadRow.lastElementChild])
   if(button instanceof HTMLElement)button.style.visibility=target==='texture'?'hidden':'visible';
 }
 syncs.push(syncSpreadTarget);
 for(const [key,label,min,max,step] of [['distribution','Intensity distribution',-1,1,.05],
  ['highlight','Khronos',0,1,.01],
 ] as const){
  const row=slider(label,min,max,()=>glow()[key],n=>updateGlow({[key]:n}),{step,previewInterval:16,preview:n=>previewGlow(n===undefined?undefined:{[key]:n})});
  balls.add(row,label,()=>[{glow:{[key]:min}},{glow:{[key]:max}}]);
  syncs.push(()=>{row.querySelector('input')!.disabled=!editable();});
 }
 checkbox('Sharp ink',()=>glow().sharp,on=>updateGlow({sharp:on}),()=>!!draft||!active());
 const coreRow=document.createElement('label'),coreMode=document.createElement('select');
 for(const [id,label] of [['protected','Protected (indestructible)'],['coupled','Coupled to glow'],['independent','Independent']] as const)coreMode.add(new Option(label,id));
 coreRow.append('Core mode',coreMode);body.append(coreRow);
 coreMode.title='Protected retains the adjusted base ink; coupled follows glow intensity; independent uses its own intensity values.';
 coreMode.onchange=()=>attempt(()=>{
  const mode=coreMode.value;
  if(mode==='protected'||mode==='coupled'||mode==='independent')updateGlow(v3CoreModeDelta(glow(),mode));
 });
 // The core slider controls the entire independent radiance, not one of
 // two potentially saturated contributions. Its range is the visible peak.
 const coreIntensityRow=slider('Core intensity %',0,100,()=>v3CoreLevel(glow())*100,n=>updateGlow({coreLevel:n/100}),{
  step:.1,previewInterval:16,format:n=>Number(n.toFixed(1))+'%',
  preview:n=>previewGlow(n===undefined?undefined:{coreLevel:n/100}),
 });
 const coreIntensityInput=coreIntensityRow.querySelector('input')!;
 coreIntensityInput.title='Independent display-range intensity. Scales both captured source contributions together, without changing the halo.';
 function syncCore(){
  const g=glow(),mode=v3CoreMode(g),disabled=!editable()||!g.sharp;
  coreMode.value=mode;coreMode.disabled=disabled;
  coreIntensityRow.style.display=mode==='independent'?'':'none';
  coreIntensityInput.disabled=disabled||mode!=='independent';
  coreIntensityInput.setAttribute('aria-label','Core intensity');
 }
 syncs.push(syncCore);
 const typography=paintForm('text',[],host.read,host.change,host.feedback,patch=>host.previewText?.(undefined,patch),undefined,['font','fontSize','embolden']);
 body.append(typography.root);subscriptions.push(()=>typography.dispose());
 const sync=()=>{for(const update of syncs)update();typography.root.inert=!!draft;syncBalls();};subscriptions.push(host.subscribe(sync));sync();
}
