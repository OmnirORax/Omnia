import {dropdown, setDropdownValue} from '../ui/dropdown.ts';
import {AC_EDGE_CONTRAST_MODES,acEdgeContrastStrength} from '../properties/uiEdgeContrast.ts';
import {DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW,AC_GLOW_MAX_SPREAD,AC_HUE_SHIFT,acBWThreshold,AC_GLOW_STOPS,AC_GLOW_UNIFORM,AC_TEXT_EFFECTS,AC_EDGE_THICKNESS,acEdgeThickness,acContrastThickness,acTextThicknessDelta,AC_NEAR_TEXT_RADIUS,acNearTextRadius,acCoreMode,acCoreModeDelta,acCoreLevel,acTextEmissionEnabled,acTextureGlowEnabled,acTextureSpread,acSpreadDelta,resolveACGlow,resolveUiEmissionBackground,type UiEmissionSettings,type ACGlowSettings} from '../properties/uiEmission.ts';
import {configureImageColorRule,autoColorKey,paintHierarchyKeys,paintKeyParts,paintLeafActive,paintLeafLocked,setPaintHierarchyActive,setPaintHierarchyLocked,unlockedPaintKeys} from './autoColors.ts';
import {MOTIF_GLOW_CHANNELS,PAINT_SOURCES,isGlowLeaf,type PaintLeafKey,type GlowLeafKey,type PaintLeaf} from './autoColorChannels.ts';
import {imageV2Palette,glowLeafProfile,editGlowLeaves,type GlowEdit} from './imageV2Settings.ts';
import {sceneSlider} from './sceneSlider.ts';
import {acCoverageMass} from './uiEmissionPropagationMath.mjs';
import {createEmissionBallPreviews} from './uiEmissionBallPreviews.ts';
import {locate,type World,type Origin} from '../core/model.ts';
import {paintPreview} from '../core/appearance.ts';
import type {PaletteSettings,GlowLeafProfiles} from '../properties/textPalette.ts';
import type {Paint} from '../properties/visual.ts';

type Host={read:()=>World;change:(edit:(world:World)=>void)=>void;subscribe:(listener:()=>void)=>()=>void;
 preview:(world:World)=>void;previewAppearance?:(world:World)=>void;previewTheme?:(origin:Origin|undefined,settings?:PaletteSettings)=>Paint|undefined;
 previewText?:(origin:Origin|undefined,patch?:Paint)=>void;feedback:(text:string)=>void};

/** Global AC controls, ordered by editing frequency. */
export function uiEmissionControls(host:Host,body:HTMLElement,subscriptions:(()=>void)[],attempt:(action:()=>void)=>void,section:'ac'|'text'='ac',origin?:Origin){
 const key=autoColorKey(origin),rule=()=>host.read().appearance?.imageColors?.[key];
 const sceneSettings=()=>resolveUiEmissionBackground(rule()?.imageV2?.uiEmission??DEFAULT_UI_EMISSION);
 let draft:UiEmissionSettings|undefined;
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
  host.previewTheme?.(origin,imageV2Palette({...previous.imageV2,uiEmission:settings}));
  host.preview({...world,appearance:{...world.appearance,imageColors:{...world.appearance?.imageColors,[key]:{...previous,imageV2:{...previous.imageV2,uiEmission:settings}}}}});
 }
 type NumericKey=Exclude<keyof UiEmissionSettings,'enabled'|'backgroundMode'|'glow'|'textEffect'|'edgeThickness'|'edgeContrastThickness'|'edgeContrast'|'edgeContrastStrength'|'nearTextRadius'|'nearTextBrightness'|'visibleColorOnly'|'bwThreshold'|'bwCutoff'|'neutralEdgesOnly'>;
 function numeric(key:NumericKey,label:string,max:number,bitmap:boolean){
  const row=slider(label,0,max,()=>Math.round(current()[key]*100),n=>update({[key]:n/100}),{
   preview:n=>preview(n===undefined?undefined:{[key]:n/100}),bitmap,
  });
  if(key==='paleAmount')balls?.add(row,label,()=>[{[key]:0},{[key]:max/100}]);
  syncs.push(()=>{row.querySelector('input')!.disabled=!draft&&!active();});
  return row;
 }
 const selectedGlowKeys=()=>unlockedPaintKeys(rule()).filter((k):k is GlowLeafKey=>isGlowLeaf(paintKeyParts(k)[1]));
 const profile=(k:GlowLeafKey)=>{const [source,leaf]=paintKeyParts(k);return glowLeafProfile(rule()?.imageV2,source,leaf as typeof MOTIF_GLOW_CHANNELS[number]);};
 const glow=()=>draft?resolveACGlow(draft.glow):selectedGlowKeys().length?profile(selectedGlowKeys()[0]):resolveACGlow(current().glow);
 const glowWorld=(world:World,settings:UiEmissionSettings,profiles?:GlowLeafProfiles):World=>{
  const appearance=world.appearance,rule=appearance?.imageColors?.[key];
  if(!rule)return world;
  const uiEmission=resolveUiEmissionBackground(settings),glowProfiles=profiles??rule.imageV2?.glowProfiles;
  const palette=origin?locate(world,origin)?.textAppearance?.palette:appearance?.text?.palette;
  const candidate=palette?paintPreview(world,origin?'nodeText':'text',origin?[origin]:[],{palette:{...palette,uiEmission,...(glowProfiles?{glowProfiles}:{})}},'automatic'):{...world,appearance:{...appearance}};
  candidate.appearance={...candidate.appearance,imageColors:{...appearance?.imageColors,[key]:{...rule,imageV2:{...rule.imageV2,uiEmission,...(glowProfiles?{glowProfiles}:{})}}}};
  return candidate;
 };
 const applyAppearance=(world:World,next:World)=>{world.appearance=next.appearance;if(origin)world.nodes=next.nodes;};
 const editWorld=(world:World,delta:GlowEdit)=>{
  const previous=world.appearance?.imageColors?.[key]?.imageV2;
  return glowWorld(world,resolveUiEmissionBackground(previous?.uiEmission??DEFAULT_UI_EMISSION),editGlowLeaves(previous,selectedGlowKeys(),delta));
 };
 const deltaFor=(delta:GlowEdit,g=glow())=>typeof delta==='function'?delta(g):delta;
 const updateGlow=(delta:GlowEdit)=>{
  if(draft){update({glow:{...glow(),...deltaFor(delta)}});return;}
  if(!selectedGlowKeys().length)return;
  host.change(world=>applyAppearance(world,editWorld(world,delta)));
 };
 const selectedGlowProfiles=()=>draft?[glow()]:selectedGlowKeys().map(profile);
 function targetSelector(glowOnly=false){
  const tree=document.createElement('div');tree.setAttribute('role','group');tree.setAttribute('aria-label','Paint hierarchy');tree.className='ac-paint-tree';body.append(tree);
  type Shape='surface'|'border'|'background'|'icon'|'checkbox'|'glow';
  const geometry:Record<Shape,string>={
   surface:'<rect x="2" y="4" width="12" height="8" rx="1" fill="currentColor" stroke="none"/>',
   border:'<rect x="2" y="4" width="12" height="8" rx="1"/>',
   background:'<rect x="1.5" y="2.5" width="13" height="11" rx="1" fill="currentColor" opacity=".45" stroke="none"/><rect x="5" y="5" width="6" height="6" rx=".5"/>',
   icon:'<path d="M8 2.5 13.5 8 8 13.5 2.5 8Z" fill="currentColor" stroke="none"/>',
   checkbox:'<rect x="2.5" y="2.5" width="11" height="11" rx="1"/><path d="m5 8 2 2 4-4"/>',
   glow:'<circle cx="8" cy="8" r="2.2" fill="currentColor" stroke="none"/><path d="M8 1v2m0 10v2M1 8h2m10 0h2M3 3l1.5 1.5m7 7L13 13M3 13l1.5-1.5m7-7L13 3"/>',
  };
  function symbol(kind:Shape){
   const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
   svg.setAttribute('viewBox','0 0 16 16');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.4');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.classList.add('ac-paint-symbol');svg.innerHTML=geometry[kind];
   return svg;
  }
  type Face={text?:string;shape?:Shape};
  function node(parent:HTMLElement,label:string,keys:PaintLeafKey[],face:Face,group=false,cell=false){
   const b=document.createElement('button');b.type='button';b.className='ac-paint-node'+(group?' ac-paint-branch':'')+(cell?' ac-paint-cell':'');b.setAttribute('data-ui-paint-owner','');
   if(face.shape)b.append(symbol(face.shape));
   if(face.text)b.append(document.createTextNode(face.text));
   b.title=label+' · Left click: activate/deactivate. Right click: lock/unlock edits.';
   const act=()=>keys.every(k=>paintLeafActive(rule(),...paintKeyParts(k)));
   const locked=()=>keys.every(k=>paintLeafLocked(rule(),...paintKeyParts(k)));
   b.onclick=()=>attempt(()=>host.change(world=>setPaintHierarchyActive(world,origin,keys,!act())));
   b.oncontextmenu=e=>{e.preventDefault();e.stopPropagation();if(!draft)attempt(()=>host.change(world=>setPaintHierarchyLocked(world,origin,keys,!locked())));};
   b.onkeydown=e=>{if(e.key==='F10'&&e.shiftKey){e.preventDefault();if(!draft)attempt(()=>host.change(world=>setPaintHierarchyLocked(world,origin,keys,!locked())));}};
   syncs.push(()=>{
    const a=keys.map(k=>paintLeafActive(rule(),...paintKeyParts(k))),l=keys.map(k=>paintLeafLocked(rule(),...paintKeyParts(k)));
    b.dataset.activation=a.every(Boolean)?'all':a.some(Boolean)?'some':'none';
    b.dataset.locked=l.every(Boolean)?'all':l.some(Boolean)?'some':'none';
    b.setAttribute('aria-pressed',a.every(Boolean)?'true':a.some(Boolean)?'mixed':'false');
    b.setAttribute('aria-label',label+', '+b.dataset.activation+' active, '+b.dataset.locked+' locked');b.disabled=!!draft;
   });
   parent.append(b);
  }
  // The destination hierarchy is shown once. Its two columns are independent
  // source targets; the shared name acts on both without introducing new state.
  function row(label:string,face:Face,leaves:readonly PaintLeaf[],depth:number,group=false,root=false){
   const item=document.createElement('div');item.className='ac-paint-row'+(root?' ac-paint-root':'');tree.append(item);
   const name=document.createElement('div');name.className='ac-paint-name';name.style.setProperty('--ac-depth',String(depth));item.append(name);
   node(name,label,paintHierarchyKeys(undefined,leaves),face,group);
   for(const source of PAINT_SOURCES){
    const keys=paintHierarchyKeys(source,leaves),sourceLabel=source==='ordinary'?'AC':'Motifs';
    if(keys.length)node(item,sourceLabel+' '+label,keys,root?{text:sourceLabel}:{},group,!root);
    else item.append(document.createElement('span'));
   }
  }
  const surfaces:PaintLeaf[]=['button','nodes','binders'];
  const ink:PaintLeaf[]=['text','icon','checkbox','border','background',...surfaces];
  const glow:PaintLeaf[]=[...MOTIF_GLOW_CHANNELS];
  const all=glowOnly?glow:[...ink,...glow];
  row('All',{text:'All'},all,0,true,true);
  if(!glowOnly){
   row('Paint',{text:'Paint'},ink,1,true);
   row('Text',{text:'Text'},['text'],2);
   row('Icons',{shape:'icon'},['icon'],2);
   row('Checkbox marks',{shape:'checkbox'},['checkbox'],2);
   row('Window borders',{text:'Window',shape:'border'},['border'],2);
   row('Window backgrounds',{text:'Window',shape:'background'},['background'],2);
   row('Surfaces',{shape:'surface'},surfaces,2,true);
   row('Button surfaces',{text:'Button'},['button'],3);
   row('Node surfaces',{text:'Node'},['nodes'],3);
   row('Binder surfaces',{text:'Binder'},['binders'],3);
  }
  row('Glow',{shape:'glow'},glow,1,true);
  row('Text / icon glow',{text:'Text',shape:'icon'},['glyphGlow'],2);
  row('Window border glow',{text:'Window',shape:'border'},['borderGlow'],2);
  row('Node / Omnic glow',{text:'Node / Omnic'},['nodeGlow'],2);
  row('Binder glow',{text:'Binder'},['binderGlow'],2);
 }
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
 const contrastGroups=new Map<string,HTMLOptGroupElement>();
 for(const [id,label,group] of AC_EDGE_CONTRAST_MODES){
  if(id==='off'){contrast.add(new Option(label,id));continue;}
  let bucket=contrastGroups.get(group);
  if(!bucket){bucket=document.createElement('optgroup');bucket.label=group;contrastGroups.set(group,bucket);contrast.append(bucket);}
  bucket.append(new Option(label,id));
 }
 contrastRow.append('Edge contrast',dropdown(contrast));body.append(contrastRow);
 contrast.title='Fixed color relations on the existing glyph contour. No adaptive analysis.';
 contrast.onchange=()=>attempt(()=>{
  const choice=AC_EDGE_CONTRAST_MODES.find(([id])=>id===contrast.value)?.[0];
  if(choice&&!draft&&active())updateEdge({edgeContrast:choice});
 });
 syncs.push(()=>{setDropdownValue(contrast,current().edgeContrast??'off');contrast.disabled=!!draft||!active();});
 const contrastWidthRow=slider('Edge contrast thickness ×',AC_EDGE_THICKNESS.min,AC_EDGE_THICKNESS.max,()=>acContrastThickness(current()),n=>updateEdge({edgeContrastThickness:n}),{
  step:AC_EDGE_THICKNESS.step,format:n=>Number(n.toFixed(2))+'×',previewInterval:16,preview:n=>{
   if(draft||!active())return;
   const world=host.read();
   if(host.previewAppearance)host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),edgeContrastThickness:n}));
   else preview(n===undefined?undefined:{edgeContrastThickness:n});
  },
 });
 syncs.push(()=>{contrastWidthRow.querySelector('input')!.disabled=!!draft||!active()||!current().edgeContrast||current().edgeContrast==='off';});
 const strengthRow=slider('Edge contrast strength %',0,100,()=>acEdgeContrastStrength(current())*100,n=>updateEdge({edgeContrastStrength:n/100}),{
  step:1,previewInterval:16,format:n=>Math.round(n)+'%',preview:n=>{
   if(draft||!active())return;
   const world=host.read();
   if(host.previewAppearance)host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),edgeContrastStrength:n/100}));
   else preview(n===undefined?undefined:{edgeContrastStrength:n/100});
  },
 });
 syncs.push(()=>{strengthRow.querySelector('input')!.disabled=!!draft||!active()||!current().edgeContrast||current().edgeContrast==='off';});
 targetSelector(true);
 const sharpRow=checkbox('Sharp ink',()=>selectedGlowProfiles().length>0&&selectedGlowProfiles().every(g=>g.sharp),on=>updateGlow({sharp:on}),()=>!selectedGlowKeys().length);
 const sharpInput=sharpRow.querySelector('input')!;
 syncs.push(()=>{const values=selectedGlowProfiles().map(g=>g.sharp);sharpInput.indeterminate=values.some(Boolean)&&!values.every(Boolean);});
 subscriptions.push(host.subscribe(sync));sync();return;
 }
 if(!balls)return;
 targetSelector();
 const sharedColor=document.createElement('small');sharedColor.textContent='Shared source color';body.append(sharedColor);
 const paleRow=numeric('paleAmount','Pale %',99,false);
 const saturationRow=numeric('saturation','Saturation %',200,true);
 const previewGlow=(delta?:GlowEdit)=>{
  ballDelta=delta?{glow:{...glow(),...deltaFor(delta)}}:undefined;syncBalls();
  if(draft)return;
  const world=host.read();
  if(!delta||!selectedGlowKeys().length){if(host.previewAppearance)host.previewAppearance(world);else preview();return;}
  const next=editWorld(world,delta);
  if(host.previewAppearance)host.previewAppearance(next);
  else host.preview(next);
 };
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
 const intensityMax=()=>{const r=uniformMode?AC_GLOW_UNIFORM:AC_GLOW_STOPS;return Math.round((r.max-r.min)/r.step);};
 const intensityRead=()=>uniformMode?(glow().uniform-AC_GLOW_UNIFORM.min)/AC_GLOW_UNIFORM.step:(glow().stops-AC_GLOW_STOPS.min)/AC_GLOW_STOPS.step;
 const intensityDelta=(n:number):Partial<ACGlowSettings>=>uniformMode?{uniform:Number((AC_GLOW_UNIFORM.min+n*AC_GLOW_UNIFORM.step).toFixed(2))}:{stops:Number((AC_GLOW_STOPS.min+n*AC_GLOW_STOPS.step).toFixed(1))};
 const intensityRow=slider('Intensity',0,intensityMax,intensityRead,n=>updateGlow(intensityDelta(n)),{
  step:1,previewInterval:16,format:n=>uniformMode?String(Number((n*.05).toFixed(2))):(100*n*AC_GLOW_STOPS.step/(AC_GLOW_STOPS.referenceMax-AC_GLOW_STOPS.min)).toFixed(1)+'%',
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
 for(const [key,label,min,max,step] of [['distribution','Intensity distribution',-1,1,.05],
  ['highlight','Khronos',0,1,.01],
 ] as const){
  const row=slider(label,min,max,()=>glow()[key],n=>updateGlow({[key]:n}),{step,previewInterval:16,preview:n=>previewGlow(n===undefined?undefined:{[key]:n})});
  balls.add(row,label,()=>[{glow:{[key]:min}},{glow:{[key]:max}}]);
  syncs.push(()=>{row.querySelector('input')!.disabled=!editable();});
 }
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
 // Move the existing controls as one compact editing group.
 // This preserves their handlers, preview state and subscriptions.
 sharedColor.before(sourceRow,hueShiftRow,textEmissionRow,textureGlowRow,textureIntensityRow,intensityRow,spreadRow,limitRow);
 paleRow.before(saturationRow,bwRow);
 subscriptions.push(host.subscribe(sync));sync();
 return balls.header;
}
