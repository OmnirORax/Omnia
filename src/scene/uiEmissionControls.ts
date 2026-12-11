import {resolveMouseTrailSettings,MOUSE_TRAIL_LIMITS,type MouseTrailSettings} from '../properties/mouseTrailSettings.ts';
import {intensityDomain,acEditableGlowKeys,acReadGlow,acGlowWorld,acApplyAppearance,acEditGlowWorld,acEditedPaintVisible} from './acIntensity.ts';
import {paintSelectorInk} from './paintSelectorInk.ts';
import {dropdown, setDropdownValue} from '../ui/dropdown.ts';
import {AC_EDGE_CONTRAST_MODES,acEdgeContrastIndex,acEdgeContrastStrength,edgeGaps} from '../properties/uiEdgeContrast.ts';
import {DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW,AC_GLOW_MAX_SPREAD,AC_HUE_SHIFT,acBWThreshold,AC_TEXT_EFFECTS,AC_EDGE_THICKNESS,AC_CONTRAST_THICKNESS,acEdgeThickness,acContrastThickness,acTextThicknessDelta,AC_NEAR_TEXT_RADIUS,acNearTextRadius,acCoreMode,acCoreModeDelta,acCoreLevel,acTextEmissionEnabled,acTextureGlowEnabled,acTextureSpread,acSpreadDelta,resolveACGlow,resolveUiEmissionBackground,type UiEmissionSettings} from '../properties/uiEmission.ts';
import {ruleAutoGlow,configureImageColorRule,autoColorKey,paintHierarchyKeys,paintKeyParts,paintLeafActive,paintLeafLocked,setPaintHierarchyActive,togglePaintHierarchyEditing,unlockedPaintKeys} from './autoColors.ts';
import {MOTIF_GLOW_CHANNELS,PAINT_LEAVES,type PaintLeafKey,type GlowLeafKey,type PaintLeaf,type PaintSource,isInkLeaf,type InkLeaf,type InkLeafKey} from './autoColorChannels.ts';
import {imageV2Palette,glowLeafProfile,paintLeafTuning,editPaintTuning,DEFAULT_PAINT_TUNING,type GlowEdit} from './imageV2Settings.ts';
import {sceneSlider} from './sceneSlider.ts';
import {acCoverageMass} from './uiEmissionPropagationMath.mjs';
import {createEmissionBallPreviews} from './uiEmissionBallPreviews.ts';
import {locate,type World,type Origin} from '../core/model.ts';
import type {PaletteSettings,GlowLeafProfiles,PaintTuning,PaintTunings} from '../properties/textPalette.ts';
import type {Paint} from '../properties/visual.ts';

type Host={read:()=>World;change:(edit:(world:World)=>void)=>void;subscribe:(listener:()=>void)=>()=>void;
 preview:(world:World)=>void;previewAppearance?:(world:World)=>void;previewTheme?:(origin:Origin|undefined,settings?:PaletteSettings)=>Paint|undefined;
 previewText?:(origin:Origin|undefined,patch?:Paint)=>void;feedback:(text:string)=>void};

/** Global AC controls, ordered by editing frequency. */
export function uiEmissionControls(host:Host,body:HTMLElement,subscriptions:(()=>void)[],attempt:(action:()=>void)=>void,section:'ac'|'text'='ac',origin?:Origin){
 const key=autoColorKey(origin),rule=()=>host.read().appearance?.imageColors?.[key];
 const sceneSettings=()=>resolveUiEmissionBackground(rule()?.imageV2?.uiEmission??DEFAULT_UI_EMISSION);
 let draft:UiEmissionSettings|undefined;
 let source:PaintSource='ordinary';
 const current=()=>draft??sceneSettings();
 const active=()=>!!rule()?.enabled&&!!rule()?.imageV2;
 const editable=()=>!!draft||(section==='text'?active():selectedGlowKeys().length>0);
 const update=(delta:Partial<UiEmissionSettings>,enable=false)=>{
  if(draft){draft={...draft,...delta};sync();return;}
  host.change(world=>{
  const before=world.appearance?.imageColors?.[key];
  const settings={...resolveUiEmissionBackground(before?.imageV2?.uiEmission??DEFAULT_UI_EMISSION),...delta};
  configureImageColorRule(world,origin,{uiEmission:settings},delta.enabled===false?false:enable&&!before?.enabled?true:undefined,true);
  });
 };
 // Preview-only edits live exclusively in this panel's draft. Neither
 // a world write nor a wallpaper/appearance preview is needed.
 const balls=section==='ac'?createEmissionBallPreviews(on=>{
  if(on===!!draft)return;
  const scene=sceneSettings();
  draft=on?{...scene,glow:glow()}:undefined;
  ballDelta=undefined;sync();
 }):undefined;if(balls)subscriptions.push(()=>balls.dispose());
 let ballDelta:Partial<UiEmissionSettings>|undefined;
 const syncBalls=()=>{if(!balls)return;const settings={...current(),glow:glow(),...ballDelta};balls.update({...settings,glow:{...DEFAULT_AC_GLOW,...settings.glow}});};
 const syncs:(()=>void)[]=[];
 const sync=()=>{for(const update of syncs)update();syncBalls();};
 const slider=sceneSlider(body,subscriptions,attempt,syncs,()=>{},()=>!draft);
 function checkbox(label:string,read:()=>boolean,commit:(value:boolean)=>void,disabled?:()=>boolean){
  const row=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';row.append(label,input);body.append(row);
  input.onchange=()=>attempt(()=>commit(input.checked));
  syncs.push(()=>{input.checked=read();input.disabled=disabled?.()??false;});
  return row;
 }
 function preview(delta?:Partial<UiEmissionSettings>){
  ballDelta=delta;syncBalls();
  if(draft)return;
  const world=host.read(),previous=rule();
  if(!delta||!previous||!active()){host.previewTheme?.(origin);host.preview(world);return;}
  const settings={...current(),...delta};
  const next={...world,appearance:{...world.appearance,imageColors:{...world.appearance?.imageColors,[key]:{...previous,imageV2:{...previous.imageV2,uiEmission:settings}}}}};
  host.previewTheme?.(origin,imageV2Palette({...previous.imageV2,uiEmission:settings}));host.preview(next);
 }
 type NumericKey=Exclude<keyof UiEmissionSettings,'enabled'|'backgroundMode'|'glow'|'textEffect'|'edgeThickness'|'edgeContrastThickness'|'edgeContrast'|'edgeContrastStrength'|'edgeSaturationGap'|'edgeHueGap'|'edgeOpacityGap'|'edgeBrightnessGap'|'nearTextRadius'|'nearTextBrightness'|'visibleColorOnly'|'bwThreshold'|'bwCutoff'|'neutralEdgesOnly'|'edgeExcludeBW'>;
 function numeric(key:NumericKey,label:string,max:number,bitmap:boolean){
  const row=slider(label,0,max,()=>Math.round(current()[key]*100),n=>update({[key]:n/100}),{
   preview:n=>preview(n===undefined?undefined:{[key]:n/100}),bitmap,
  });
  if(key==='paleAmount')balls?.add(row,label,()=>[{[key]:0},{[key]:max/100}]);
  syncs.push(()=>{row.querySelector('input')!.disabled=!draft&&!active();});
  return row;
 }
 const preferred=<T extends PaintLeafKey>(keys:T[])=>keys.find(k=>paintKeyParts(k)[0]===source)??keys[0];
 const selectedInkKeys=()=>unlockedPaintKeys(rule()).filter((k):k is InkLeafKey=>isInkLeaf(paintKeyParts(k)[1]));
 const selectedGlowKeys=()=>acEditableGlowKeys(host.read(),origin);
 const ink=()=>{const k=preferred(selectedInkKeys());if(!k)return DEFAULT_PAINT_TUNING;const [s,l]=paintKeyParts(k);return paintLeafTuning(rule()?.imageV2,s,l as InkLeaf);};
 const profile=(k:GlowLeafKey)=>{const [source,leaf]=paintKeyParts(k);return glowLeafProfile(rule()?.imageV2,source,leaf as typeof MOTIF_GLOW_CHANNELS[number]);};
 const glow=()=>draft?resolveACGlow(draft.glow):acReadGlow(host.read(),origin,selectedGlowKeys(),source);
 const glowWorld=(world:World,settings:UiEmissionSettings,profiles?:GlowLeafProfiles,tuning?:PaintTunings)=>acGlowWorld(world,origin,settings,profiles,tuning);
 const applyAppearance=(world:World,next:World)=>acApplyAppearance(world,next,origin);
 const editWorld=(world:World,delta:GlowEdit)=>acEditGlowWorld(world,origin,selectedGlowKeys(),delta);
 const tuneWorld=(world:World,delta:Partial<PaintTuning>)=>{
  const previous=world.appearance?.imageColors?.[key]?.imageV2;
  return glowWorld(world,resolveUiEmissionBackground(previous?.uiEmission??DEFAULT_UI_EMISSION),undefined,editPaintTuning(previous,selectedInkKeys(),delta));
 };
 function tuningSlider(property:keyof PaintTuning,label:string,max:number){
  const row=slider(label,0,max,()=>Math.round(ink()[property]*100),n=>{
   if(!draft&&selectedInkKeys().length)host.change(world=>applyAppearance(world,tuneWorld(world,{[property]:n/100})));
  },{step:1,previewInterval:16,format:n=>Math.round(n)+'%',preview:n=>{
   if(draft)return;
   const world=host.read(),next=n===undefined?world:tuneWorld(world,{[property]:n/100});
   previewEditedPaint(world,next,selectedInkKeys());
  }});
  syncs.push(()=>{row.querySelector('input')!.disabled=!!draft||!selectedInkKeys().length;});return row;
 }
 const deltaFor=(delta:GlowEdit,g=glow())=>typeof delta==='function'?delta(g):delta;
 const updateGlow=(delta:GlowEdit)=>{
  if(draft){update({glow:{...glow(),...deltaFor(delta)}});return;}
  if(!selectedGlowKeys().length)return;
  host.change(world=>applyAppearance(world,editWorld(world,delta)));
 };
 const selectedGlowProfiles=()=>draft?[glow()]:selectedGlowKeys().map(profile);
 let scenePreview=false;
 function previewEditedPaint(world:World,next:World,keys:readonly PaintLeafKey[]){
  
  const visible=next!==world&&acEditedPaintVisible(world,next,origin,keys);
  if(!visible&&!scenePreview)return;
  scenePreview=visible;
  const candidate=visible?next:world;
  if(host.previewAppearance)host.previewAppearance(candidate);else host.preview(candidate);
 }
 function targetSelector(){
  const tree=document.createElement('div');tree.className='ac-paint-tree';tree.setAttribute('data-ui-paint-owner','');tree.setAttribute('role','group');tree.setAttribute('aria-label','Automatic appearance targets');body.append(tree);
  const sources=document.createElement('div'),targets=document.createElement('div');sources.className='ac-paint-sources';targets.className='ac-paint-targets';tree.append(sources,targets);
  function button(parent:HTMLElement,label:string,leaves:readonly PaintLeaf[],face:string,root?:PaintSource){
   const b=document.createElement('button');b.type='button';b.className='ac-paint-node';
   const visual=document.createElement('span');visual.className='ac-paint-face';visual.textContent=face;b.append(visual);
   const keys=(s= root??source)=>paintHierarchyKeys(s,leaves);
   const allActive=(k:PaintLeafKey[])=>k.length>0&&k.every(v=>paintLeafActive(rule(),...paintKeyParts(v)));
   b.title=label+(root?' · Click: switch source or toggle all if already selected':' · Click: toggle in selected source')+' · Right-click: select editing target · Shift+right-click: toggle additional targets';
   b.onclick=e=>{
    if(root){const switching=source!==root;source=root;if(switching||e.shiftKey){sync();return;}}
    const k=keys();if(k.length)attempt(()=>host.change(world=>setPaintHierarchyActive(world,origin,k,!allActive(k))));sync();
   };
   const edit=(additive=false)=>{
    if(root)source=root;
    const k=keys();if(!draft&&k.length)attempt(()=>host.change(world=>togglePaintHierarchyEditing(world,origin,k,additive)));sync();
   };
   b.oncontextmenu=e=>{e.preventDefault();e.stopPropagation();edit(e.shiftKey);};
   b.onkeydown=e=>{if(e.key==='F10'&&e.shiftKey){e.preventDefault();edit();}};
   syncs.push(()=>{
    const k=keys(),a=k.map(v=>paintLeafActive(rule(),...paintKeyParts(v))),l=k.map(v=>!paintLeafLocked(rule(),...paintKeyParts(v)));
    const state=(v:boolean[])=>v.length>0&&v.every(Boolean)?'all':v.some(Boolean)?'some':'none';
    b.dataset.activation=state(a);b.dataset.editing=state(l);
    if(root)b.dataset.sourceSelected=String(root===source);
    b.setAttribute('aria-pressed',state(a)==='all'?'true':state(a)==='some'?'mixed':'false');
    b.setAttribute('aria-label',label+', '+state(a)+' active, '+state(l)+' editable');b.disabled=!!draft||!k.length;
    const world=host.read(),currentRule=world.appearance?.imageColors?.[key],paint=origin?locate(world,origin)?.textAppearance:world.appearance?.text;
    const enabled=(s:PaintSource)=>keys(s).some(k=>paintLeafActive(currentRule,...paintKeyParts(k)));
    const effective=root?(enabled(root)?root:undefined):enabled('motif')?'motif':enabled('ordinary')?'ordinary':undefined;
    const ink=paintSelectorInk(paint?.palette,effective);
    if(b.style.getPropertyValue('--ac-preview-ink')!==ink)b.style.setProperty('--ac-preview-ink',ink);
    b.dataset.effectiveSource=effective??'none';
   });
   parent.append(b);return b;
  }
  const all=origin?PAINT_LEAVES.filter(leaf=>leaf!=='trailGlow'):PAINT_LEAVES;
  button(sources,'Automatic color',all,'AC','ordinary');
  button(sources,'Motif color',all,'M','motif');
  button(targets,'Text and icons',['text','icon','glyphGlow'],'T');
  button(targets,'Window contours',['border','borderGlow'],'').classList.add('ac-paint-contour');
  button(targets,'Backgrounds',['background'],'').classList.add('ac-paint-background');
  button(targets,'Button contours',['buttonBorder','buttonBorderGlow'],'').classList.add('ac-paint-button-contour');
  button(targets,'Button surfaces and checkbox marks',['button','checkbox'],'').classList.add('ac-paint-button');
  const world=document.createElement('div');world.className='ac-paint-world';targets.append(world);
  button(world,'Node and Omnic',['nodes','nodeGlow'],'').classList.add('ac-paint-circle');
  button(world,'Binder',['binders','binderGlow'],'').classList.add('ac-paint-binder');
  if(!origin)button(targets,'Mouse trail',['trailGlow'],'∿');
 }
 const previewGlow=(delta?:GlowEdit)=>{
  ballDelta=delta?{glow:{...glow(),...deltaFor(delta)}}:undefined;syncBalls();
  if(draft)return;
  const world=host.read();
  const keys=selectedGlowKeys(),next=delta&&keys.length?editWorld(world,delta):world;
  previewEditedPaint(world,next,keys);
 };
 if(section==='text'){
 for(const [key,label,max,bitmap] of [
  ['backgroundBrightness','Background brightness %',100,false],
  ['fillGain','Fill intensity %',200,true],['fillOffset','Fill black lift %',100,true],
 ] as const)numeric(key,label,max,bitmap);
 const localBrightness=slider('Near-text brightness %',0,100,()=>Math.round((current().nearTextBrightness??1)*100),n=>{
  host.change(world=>applyAppearance(world,glowWorld(world,{...current(),nearTextBrightness:n/100})));
 },{previewInterval:16,preview:n=>{const world=host.read();if(host.previewAppearance)host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),nearTextBrightness:n/100}));else preview(n===undefined?undefined:{nearTextBrightness:n/100});}});
 syncs.push(()=>{localBrightness.querySelector('input')!.disabled=!editable();});
 const localRadius=slider('Near-text radius (px)',AC_NEAR_TEXT_RADIUS.min,AC_NEAR_TEXT_RADIUS.max,()=>acNearTextRadius(current()),n=>update({nearTextRadius:n}),{
  step:AC_NEAR_TEXT_RADIUS.step,previewInterval:16,format:n=>Number(n.toFixed(2))+' px',
  preview:n=>{
   if(draft||!host.previewAppearance){preview(n===undefined?undefined:{nearTextRadius:n});return;}
   const world=host.read();
   host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),nearTextRadius:n}));
  },
 });
 syncs.push(()=>{localRadius.querySelector('input')!.disabled=!editable()||(current().nearTextBrightness??1)>=1;});
 const effectRow=document.createElement('label'),effect=document.createElement('select');
 for(const [id,label] of AC_TEXT_EFFECTS)effect.add(new Option(label,id));
 effectRow.append('Text effect',dropdown(effect));body.append(effectRow);
 effect.onchange=()=>attempt(()=>{
  const choice=AC_TEXT_EFFECTS.find(([id])=>id===effect.value)?.[0];
  if(!choice||draft)return;
  host.change(world=>{
   const settings={...current(),textEffect:choice};
   applyAppearance(world,glowWorld(world,settings));
  });
 });
 syncs.push(()=>{setDropdownValue(effect,current().textEffect??'off');effect.disabled=!!draft||!active();});
 const edgeRow=slider('Text effect thickness ×',AC_EDGE_THICKNESS.min,AC_EDGE_THICKNESS.max,()=>acEdgeThickness(current()),n=>{
  host.change(world=>{
   const before=current();
   const settings={...before,...acTextThicknessDelta(before,n)};
   applyAppearance(world,glowWorld(world,settings));
  });
 },{step:AC_EDGE_THICKNESS.step,format:n=>Number(n.toFixed(2))+'×',previewInterval:16,preview:n=>{
  if(draft||!active())return;
  const world=host.read();
  if(host.previewAppearance)host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),...acTextThicknessDelta(current(),n)}));
  else preview(n===undefined?undefined:acTextThicknessDelta(current(),n));
 }});
 syncs.push(()=>{const s=current();edgeRow.querySelector('input')!.disabled=!!draft||!active()||!s.textEffect||s.textEffect==='off';});
 // Edge appearance is independent from glyph shape and from core/halo gain.
 const updateEdge=(delta:Partial<UiEmissionSettings>)=>{
  host.change(world=>{
   const settings={...current(),...delta};
   applyAppearance(world,glowWorld(world,settings));
  });
 };
 checkbox('only on b/w',()=>!!current().neutralEdgesOnly,on=>updateEdge({neutralEdgesOnly:on}),()=>!!draft||!active());
 const contrastRow=document.createElement('label'),contrast=document.createElement('select');
 for(const [id,label] of AC_EDGE_CONTRAST_MODES)contrast.add(new Option(label,id));
 contrastRow.append('Edge contrast',dropdown(contrast));body.append(contrastRow);
 contrast.title='Color relations on the existing glyph contour.';
 contrast.onchange=()=>attempt(()=>{
  const choice=AC_EDGE_CONTRAST_MODES.find(([id])=>id===contrast.value)?.[0];
  if(choice&&!draft&&active())updateEdge({edgeContrast:choice});
 });
 syncs.push(()=>{setDropdownValue(contrast,AC_EDGE_CONTRAST_MODES[acEdgeContrastIndex(current().edgeContrast)][0]);contrast.disabled=!!draft||!active();});
 checkbox('Edge contrast exclude B/W',()=>!!current().edgeExcludeBW,on=>updateEdge({edgeExcludeBW:on}),()=>!!draft||!active()||current().edgeContrast!=='edge-gap');
 const contrastWidthRow=slider('Edge contrast thickness ×',AC_CONTRAST_THICKNESS.min,AC_CONTRAST_THICKNESS.max,()=>acContrastThickness(current()),n=>updateEdge({edgeContrastThickness:n}),{
  step:AC_CONTRAST_THICKNESS.step,format:n=>current().edgeContrast==='edge-gap'&&n>=AC_CONTRAST_THICKNESS.max?'Full':Number(n.toFixed(2))+'×',previewInterval:16,preview:n=>{
   if(draft||!active())return;
   const world=host.read();
   if(host.previewAppearance)host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),edgeContrastThickness:n}));
   else preview(n===undefined?undefined:{edgeContrastThickness:n});
  },
 });
 syncs.push(()=>{contrastWidthRow.querySelector('input')!.disabled=!!draft||!active()||!acEdgeContrastIndex(current().edgeContrast);});
 const strengthRow=slider('Edge contrast strength %',0,100,()=>acEdgeContrastStrength(current())*100,n=>updateEdge({edgeContrastStrength:n/100}),{
  step:1,previewInterval:16,format:n=>Math.round(n)+'%',preview:n=>{
   if(draft||!active())return;
   const world=host.read();
   if(host.previewAppearance)host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),edgeContrastStrength:n/100}));
   else preview(n===undefined?undefined:{edgeContrastStrength:n/100});
  },
 });
 syncs.push(()=>{strengthRow.querySelector('input')!.disabled=!!draft||!active()||!acEdgeContrastIndex(current().edgeContrast);});
 for(const [key,label,max,index] of [
  ['edgeSaturationGap','Saturation offset %',100,0],
  ['edgeHueGap','Hue offset %',50,1],
 ] as const){
  const row=slider(label,-max,max,()=>Math.round(edgeGaps(current())[index]*100),n=>updateEdge({[key]:n/100}),{
   step:1,previewInterval:16,format:n=>(n>0?'+':'')+Math.round(n)+'%',preview:n=>{
    if(draft||!active())return;
    const world=host.read();
    if(host.previewAppearance)host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),[key]:n/100}));
    else preview(n===undefined?undefined:{[key]:n/100});
   },
  });
  syncs.push(()=>{const selected=current().edgeContrast==='edge-gap';row.style.display=selected?'':'none';row.querySelector('input')!.disabled=!selected||!!draft||!active();});
 }
 targetSelector();
 subscriptions.push(host.subscribe(sync));sync();return;
 }
 if(!balls)return;
 targetSelector();
 if(!origin){
  const readTrail=()=>resolveMouseTrailSettings(host.read().settings?.mouseTrail);
  const trailWorld=(world:World,delta:Partial<MouseTrailSettings>):World=>({...world,settings:{...(world.settings??{latticeScale:1,names:'expanded'}),mouseTrail:{...resolveMouseTrailSettings(world.settings?.mouseTrail),...delta}}});
  const writeTrail=(delta:Partial<MouseTrailSettings>)=>host.change(world=>{world.settings=trailWorld(world,delta).settings;
   if(delta.enabled&&!ruleAutoGlow(world.appearance?.imageColors?.default,'trailGlow'))setPaintHierarchyActive(world,undefined,paintHierarchyKeys('ordinary',['trailGlow']),true);
  });
  checkbox('Mouse trail',()=>readTrail().enabled,enabled=>writeTrail({enabled}),()=>!!draft);
  for(const [key,label,scale,step] of [['thickness','Trail thickness (px)',1,1],['lifetime','Trail lifetime (ms)',1,10],['taper','Trail taper %',100,1],['fade','Trail fade',1,.05],['opacity','Trail opacity %',100,1]] as const){
   const [min,max]=MOUSE_TRAIL_LIMITS[key];
   const row=slider(label,min*scale,max*scale,()=>readTrail()[key]*scale,n=>writeTrail({[key]:n/scale}),{step,previewInterval:16,preview:n=>{
    const world=host.read();host.previewAppearance?.(n===undefined?world:trailWorld(world,{[key]:n/scale}));
   }});
   syncs.push(()=>{row.querySelector('input')!.disabled=!!draft||!readTrail().enabled;});
  }
 }
 const paleRow=numeric('paleAmount','Pale %',99,false);
 const saturationRow=numeric('saturation','Saturation %',200,true);
 const brightnessRow=tuningSlider('brightness','Brightness %',100);
 const transparencyRow=tuningSlider('transparency','Transparency %',100);
 const sourceRow=document.createElement('label'),sourceMode=document.createElement('select');
 sourceMode.add(new Option('RGB','rgb'));sourceMode.add(new Option('Raw hue','hue'));sourceMode.add(new Option('Hue shift','hueShift'));
 sourceRow.append('Glow source',dropdown(sourceMode));body.append(sourceRow);
 sourceMode.title='Raw hue removes the shared white component. Hue shift rotates the existing hue without changing saturation or peak brightness. Neutral colors remain neutral.';
 sourceMode.onchange=()=>attempt(()=>updateGlow({sourceMode:sourceMode.value==='hueShift'?'hueShift':sourceMode.value==='hue'?'hue':'rgb'}));
 syncs.push(()=>{setDropdownValue(sourceMode,glow().sourceMode??'rgb');sourceMode.disabled=!editable();});
 const bwRow=slider('b/w %',0,100,()=>Math.round(acBWThreshold(current())*100),n=>update({bwCutoff:n/100}),{
  step:1,format:n=>Math.round(n)+'%',preview:n=>preview(n===undefined?undefined:{bwCutoff:n/100}),bitmap:true,
 });
 bwRow.title='Actual minimum brightness and saturation required to retain color. 0% disables neutralization; 100% neutralizes every color. Only on b/w remains independent and uses 9% when neutralization is off.';
 syncs.push(()=>{bwRow.querySelector('input')!.disabled=!draft&&!active();});
 const hueShiftRow=slider('Hue shift %',AC_HUE_SHIFT.min*100,AC_HUE_SHIFT.max*100,()=>Math.round((glow().hueShift??AC_HUE_SHIFT.initial)*100),n=>updateGlow({hueShift:n/100}),{
  step:1,previewInterval:16,format:n=>(glow().hueShiftReverse?'−':'+')+Math.round(n)+'%',preview:n=>previewGlow(n===undefined?undefined:{hueShift:n/100}),
 });
 const hueShiftInput=hueShiftRow.querySelector('input')!,hueShiftLabel=document.createElement('span'),hueShiftSign=document.createElement('button');
 hueShiftLabel.style.cssText='display:inline-flex;align-items:center;gap:3px;white-space:nowrap';
 hueShiftSign.type='button';hueShiftSign.setAttribute('aria-label','Reverse hue shift');
 hueShiftSign.style.cssText='padding:0 4px;min-width:0;line-height:1.2;font:inherit;border:1px solid currentColor;border-radius:3px;background:transparent;color:inherit;cursor:pointer';
 hueShiftSign.onclick=event=>{event.preventDefault();hueShiftInput.blur();attempt(()=>updateGlow({hueShiftReverse:!glow().hueShiftReverse}));};
 hueShiftLabel.append('Hue shift ',hueShiftSign);hueShiftRow.firstChild!.replaceWith(hueShiftLabel);
 syncs.push(()=>{
  const g=glow(),disabled=!editable()||!acTextEmissionEnabled(g);
  hueShiftRow.style.display=g.sourceMode==='hueShift'?'':'none';
  hueShiftInput.disabled=hueShiftSign.disabled=disabled;
  hueShiftSign.textContent=g.hueShiftReverse?'−':'+';
  hueShiftSign.setAttribute('aria-pressed',String(!!g.hueShiftReverse));
 });
 const textEmissionRow=checkbox('Text emission',()=>acTextEmissionEnabled(glow()),on=>updateGlow({textEmissionEnabled:on}),()=>!editable());
 const textureGlowRow=checkbox('Texture glow',()=>acTextureGlowEnabled(glow()),on=>updateGlow({textureGlowEnabled:on}),()=>!editable());
 const textureIntensityRow=document.createElement('label'),textureIntensityToggle=document.createElement('input');
 textureIntensityToggle.type='checkbox';textureIntensityRow.append('Couple texture intensity',textureIntensityToggle);body.append(textureIntensityRow);
 textureIntensityRow.title='Allow proportional and uniform glow intensity to affect texture glow.';
 textureIntensityToggle.onchange=()=>attempt(()=>updateGlow({patternIntensityCoupled:textureIntensityToggle.checked}));
 syncs.push(()=>{
  const g=glow();
  textureIntensityRow.style.display=acTextureGlowEnabled(g)?'':'none';
  textureIntensityToggle.checked=g.patternIntensityCoupled===true;textureIntensityToggle.disabled=!editable();
 });
 const backendRow=document.createElement('label'),backend=document.createElement('select');
 backend.add(new Option('Cached separate fields (approximation)','separate'));
 backend.add(new Option('Cached joint emission (refresh at rest)','joint'));
 backendRow.append('Propagation',dropdown(backend));body.append(backendRow);
 backend.onchange=()=>attempt(()=>updateGlow({propagation:backend.value==='separate'?'separate':'joint'}));
 syncs.push(()=>{setDropdownValue(backend,glow().propagation);backend.disabled=!!draft||!editable()||!acTextEmissionEnabled(glow());});
 // A single visible control with two independently stored values.
 // Preserve the original slider positions and increments, not just endpoints.
 let uniformMode=false;
 const intensityIndex=syncs.length;
 // Keep the original 100% reference and both existing increments.
 const intensity=()=>intensityDomain(uniformMode?'uniform':'proportional');
 const intensityMax=()=>intensity().max;
 const intensityRead=()=>intensity().read(glow());
 const intensityDelta=(n:number)=>intensity().delta(n);
 const intensityRow=slider('Intensity',0,intensityMax,intensityRead,n=>updateGlow(intensityDelta(n)),{
  step:1,previewInterval:16,format:n=>intensity().format(n),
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
 let spreadTarget:'emission'|'texture'|'both'='emission';
 const effectiveSpreadTarget=(g=glow())=>{
  const text=acTextEmissionEnabled(g),texture=acTextureGlowEnabled(g);
  return texture&&!text?'texture':text&&!texture?'emission':spreadTarget;
 };
 const spreadRead=()=>effectiveSpreadTarget()==='texture'?acTextureSpread(glow()):glow().spread;
 const spreadDelta=(n:number):GlowEdit=>g=>{const target=effectiveSpreadTarget(g);return target==='both'?{spread:n,textureSpread:n}:acSpreadDelta(g,target,n);};
 const spreadRow=slider('Glow spread (px)',0,AC_GLOW_MAX_SPREAD,spreadRead,n=>updateGlow(spreadDelta(n)),{
  step:1,previewInterval:16,preview:n=>previewGlow(n===undefined?undefined:spreadDelta(n)),
 });
 const spreadInput=spreadRow.querySelector('input')!,spreadModes=document.createElement('span');
 spreadModes.style.cssText='display:inline-flex;align-items:center;gap:3px;white-space:nowrap';
 const spreadButtons=(['emission','texture'] as const).map(target=>{
  const button=document.createElement('button');button.type='button';button.textContent=target==='emission'?'E':'T';
  button.title=target==='emission'?'Edit emission field':'Edit texture field';button.setAttribute('aria-label',button.title);
  button.style.cssText='padding:0 4px;min-width:0;line-height:1.2;font:inherit;border:1px solid transparent;border-radius:3px;background:transparent;color:inherit;cursor:pointer';
  button.onclick=event=>{event.preventDefault();spreadInput.blur();const selected=effectiveSpreadTarget();spreadTarget=selected==='both'?(target==='emission'?'texture':'emission'):selected===target?target:'both';sync();};
  spreadModes.append(button);return {button,target};
 });
 // Existing ball icons illustrate emission, not a wallpaper texture.
 balls.add(spreadRow,'Glow spread (px)',()=>[{glow:{spread:0}},{glow:{spread:AC_GLOW_MAX_SPREAD}}],spreadModes);
 function syncSpreadTarget(){
  const g=glow(),text=acTextEmissionEnabled(g),texture=acTextureGlowEnabled(g),target=effectiveSpreadTarget();
  spreadInput.disabled=!editable()||!text&&!texture;
  spreadInput.setAttribute('aria-label',target==='both'?'Emission and texture spread':target==='emission'?'Text emission spread':'Texture glow spread');
  spreadRow.title=spreadInput.getAttribute('aria-label')!;
  for(const {button,target:choice} of spreadButtons){
   const selected=target==='both'||target===choice;button.disabled=!editable()||(choice==='emission'?!text:!texture);
   button.setAttribute('aria-pressed',String(selected));button.style.opacity=selected?'1':'.5';
   button.style.borderColor=selected?'currentColor':'transparent';button.style.fontWeight=selected?'bold':'normal';
   button.style.background=selected?'color-mix(in srgb, currentColor 15%, transparent)':'transparent';
  }
  // Do not display emission thumbnails as texture previews.
  for(const button of [spreadRow.firstElementChild,spreadRow.lastElementChild])
   if(button instanceof HTMLElement)button.style.visibility=target==='texture'?'hidden':'visible';
 }
 syncs.push(syncSpreadTarget);
 const limitRow=document.createElement('label'),limitToggle=document.createElement('input');
 limitToggle.type='checkbox';limitRow.append('Limit accumulation',limitToggle);body.append(limitRow);
 limitToggle.onchange=()=>attempt(()=>{
  const on=limitToggle.checked;
  updateGlow(g=>{
   const target=effectiveSpreadTarget(g);
   return {...(target!=='texture'?{textAccumulationLimit:on?acCoverageMass(g.spread,g.distribution):null}:{}),...(target!=='emission'?{patternAccumulationLimit:on?acCoverageMass(acTextureSpread(g),g.distribution):null}:{})};
  });
 });
 syncs.push(()=>{
  const profiles=selectedGlowProfiles();
  const values=profiles.flatMap(g=>{const target=effectiveSpreadTarget(g);return [...(target!=='texture'&&acTextEmissionEnabled(g)?[g.textAccumulationLimit!=null]:[]),...(target!=='emission'&&acTextureGlowEnabled(g)?[g.patternAccumulationLimit!=null]:[])];});
  limitToggle.checked=values.length>0&&values.every(Boolean);limitToggle.indeterminate=values.some(Boolean)&&!values.every(Boolean);limitToggle.disabled=!editable()||!values.length;
 });
 const sharpRow=checkbox('Sharp ink',()=>selectedGlowProfiles().length>0&&selectedGlowProfiles().every(g=>g.sharp),on=>updateGlow({sharp:on}),()=>!selectedGlowKeys().length);
 const sharpInput=sharpRow.querySelector('input')!;
 syncs.push(()=>{const values=selectedGlowProfiles().map(g=>g.sharp);sharpInput.indeterminate=values.some(Boolean)&&!values.every(Boolean);});
 const coreRow=document.createElement('label'),coreMode=document.createElement('select');
 for(const [id,label] of [['protectedCurrent','Protected (current)'],['protected','Protected (base)'],['coupled','Coupled to glow'],['independent','Independent']] as const)coreMode.add(new Option(label,id));
 coreRow.append('Core mode',dropdown(coreMode));body.append(coreRow);
 coreMode.title='Protected (current) captures the current core illumination; protected (base) retains adjusted base ink. Coupled follows glow intensity; independent uses its own intensity values.';
 coreMode.onchange=()=>attempt(()=>{
  const mode=coreMode.value;
  if(mode==='protected'||mode==='protectedCurrent'||mode==='coupled'||mode==='independent')updateGlow(g=>acCoreModeDelta(g,mode));
 });
 // The core slider controls the entire independent radiance, not one of
 // two potentially saturated contributions. Its range is the visible peak.
 const coreIntensityRow=slider('Core intensity %',0,100,()=>acCoreLevel(glow())*100,n=>updateGlow({coreLevel:n/100}),{
  step:.1,previewInterval:16,format:n=>Number(n.toFixed(1))+'%',
  preview:n=>previewGlow(n===undefined?undefined:{coreLevel:n/100}),
 });
 const coreIntensityInput=coreIntensityRow.querySelector('input')!;
 coreIntensityInput.title='Independent display-range intensity. Scales both captured source contributions together, without changing the halo.';
 function syncCore(){
  const g=glow(),mode=acCoreMode(g),disabled=!editable()||!g.sharp;
  setDropdownValue(coreMode,mode);coreMode.disabled=disabled;
  coreIntensityRow.style.display=mode==='independent'?'':'none';
  coreIntensityInput.disabled=disabled||mode!=='independent';
  coreIntensityInput.setAttribute('aria-label','Core intensity');
 }
 syncs.push(syncCore);
 for(const [key,label,min,max,step] of [['distribution','Intensity distribution',-1,1,.05],
  ['highlight','Khronos',0,1,.01],
 ] as const){
  const row=slider(label,min,max,()=>glow()[key],n=>updateGlow({[key]:n}),{step,previewInterval:16,preview:n=>previewGlow(n===undefined?undefined:{[key]:n})});
  balls.add(row,label,()=>[{glow:{[key]:min}},{glow:{[key]:max}}]);
  syncs.push(()=>{row.querySelector('input')!.disabled=!editable();});
 }
 // Move the existing controls as one compact editing group.
 // This preserves their handlers, preview state and subscriptions.
 paleRow.before(sourceRow,hueShiftRow,saturationRow,bwRow,brightnessRow,transparencyRow,textEmissionRow,textureGlowRow,textureIntensityRow,intensityRow,spreadRow,limitRow,sharpRow,coreRow,coreIntensityRow);
 subscriptions.push(host.subscribe(sync));sync();
 return balls.header;
}
