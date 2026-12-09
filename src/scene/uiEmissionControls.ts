import {dropdown, setDropdownValue} from '../ui/dropdown.ts';
import {AC_EDGE_CONTRAST_MODES,acEdgeContrastStrength} from '../properties/uiEdgeContrast.ts';
import {DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW,AC_GLOW_MAX_SPREAD,AC_HUE_SHIFT,acBWThreshold,AC_GLOW_STOPS,AC_GLOW_UNIFORM,AC_TEXT_EFFECTS,AC_EDGE_THICKNESS,acEdgeThickness,acContrastThickness,acTextThicknessDelta,AC_NEAR_TEXT_RADIUS,acNearTextRadius,acCoreMode,acCoreModeDelta,acCoreLevel,acTextEmissionEnabled,acTextureGlowEnabled,acTextureSpread,acSpreadDelta,resolveACGlow,resolveUiEmissionBackground,type UiEmissionSettings,type ACGlowSettings} from '../properties/uiEmission.ts';
import {configureImageColorRule,ruleAuto,setAutoColorChannel,autoColorKey,configureMotifMapping,motifMappingEnabled,motifMappingChannel,setMotifMappingChannel} from './autoColors.ts';
import {AUTO_COLOR_CHANNELS,AUTO_COLOR_LABELS,MOTIF_GLOW_CHANNELS,MOTIF_GLOW_LABELS,type MotifColorChannel,type AutoColorChannel} from './autoColorChannels.ts';
import {imageV2Palette,motifGlowProfile,editGlowProfiles,type GlowEdit} from './imageV2Settings.ts';
import {sceneSlider} from './sceneSlider.ts';
import {acCoverageMass} from './uiEmissionPropagationMath.mjs';
import {createEmissionBallPreviews} from './uiEmissionBallPreviews.ts';
import {locate,type World,type Origin} from '../core/model.ts';
import {paintPreview} from '../core/appearance.ts';
import type {PaletteSettings,MotifGlowSettings} from '../properties/textPalette.ts';
import type {Paint} from '../properties/visual.ts';

type Host={read:()=>World;change:(edit:(world:World)=>void)=>void;subscribe:(listener:()=>void)=>()=>void;
 preview:(world:World)=>void;previewAppearance?:(world:World)=>void;previewTheme?:(origin:Origin|undefined,settings?:PaletteSettings)=>Paint|undefined;
 previewText?:(origin:Origin|undefined,patch?:Paint)=>void;feedback:(text:string)=>void};

/** Global AC controls, ordered by editing frequency. */
export function uiEmissionControls(host:Host,body:HTMLElement,subscriptions:(()=>void)[],attempt:(action:()=>void)=>void,section:'ac'|'text'='ac',origin?:Origin){
 const key=autoColorKey(origin),rule=()=>host.read().appearance?.imageColors?.[key];
 const sceneSettings=()=>resolveUiEmissionBackground(rule()?.imageV2?.uiEmission??DEFAULT_UI_EMISSION);
 let targets={ordinary:true,motif:false};
 let draft:UiEmissionSettings|undefined;
 const current=()=>draft??sceneSettings();
 const active=()=>!!rule()?.enabled&&!!rule()?.imageV2;
 const editable=()=>!!draft||active();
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
 const syncBalls=()=>{const settings={...current(),glow:glow(),...ballDelta};balls?.update({...settings,glow:{...DEFAULT_AC_GLOW,...settings.glow}});};
 const syncs:(()=>void)[]=[];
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
  syncs.push(()=>{row.querySelector('input')!.disabled=!editable();});
  return row;
 }
 const glow=()=>draft?resolveACGlow(draft.glow):targets.ordinary?resolveACGlow(current().glow):motifGlowProfile(rule()?.imageV2);
 const glowWorld=(world:World,settings:UiEmissionSettings,motifGlow?:MotifGlowSettings):World=>{
  const appearance=world.appearance,rule=appearance?.imageColors?.[key];
  if(!rule)return world;
  const uiEmission=resolveUiEmissionBackground(settings),motif=motifGlow??rule.imageV2?.motifGlow;
  const palette=origin?locate(world,origin)?.textAppearance?.palette:appearance?.text?.palette;
  const candidate=palette?paintPreview(world,origin?'nodeText':'text',origin?[origin]:[],{palette:{...palette,uiEmission,...(motif?{motifGlow:motif}:{})}},'automatic'):{...world,appearance:{...appearance}};
  candidate.appearance={...candidate.appearance,imageColors:{...appearance?.imageColors,[key]:{...rule,imageV2:{...rule.imageV2,uiEmission,...(motif?{motifGlow:motif}:{})}}}};
  return candidate;
 };
 const applyAppearance=(world:World,next:World)=>{world.appearance=next.appearance;if(origin)world.nodes=next.nodes;};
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
 const textSync=()=>{for(const update of syncs)update();};subscriptions.push(host.subscribe(textSync));textSync();return;
 }
 if(!balls)return;
 // One paint-routing table, independent from the glow-profile editor.
 // Keep the existing shared automatic-glow gate and per-source motif routes.
 const routing=document.createElement('table');
 routing.setAttribute('aria-label','Automatic paint routing');
 routing.style.cssText='width:100%;border-collapse:collapse;table-layout:auto';
 const head=routing.createTHead().insertRow();
 for(const label of ['Paint','AC','Motifs']){
  const cell=document.createElement('th');cell.scope='col';cell.textContent=label;cell.style.textAlign=label==='Paint'?'left':'center';head.append(cell);
 }
 const rows=routing.createTBody();
 const cell=(row:HTMLTableRowElement,label?:string)=>{
  const td=row.insertCell();td.style.cssText='padding:2px 4px;vertical-align:middle;'+(label===undefined?'text-align:center;':'text-align:left;');
  if(label!==undefined)td.textContent=label;
  return td;
 };
 function routeToggle(td:HTMLTableCellElement,label:string,read:()=>boolean,write:(on:boolean)=>void,disabled:()=>boolean){
  const input=document.createElement('input');input.type='checkbox';input.setAttribute('aria-label',label);input.title=label;td.append(input);
  input.onchange=()=>attempt(()=>write(input.checked));
  syncs.push(()=>{input.checked=read();input.disabled=disabled();});
 }
 const master=rows.insertRow();cell(master,'Enabled');
 routeToggle(cell(master),'Auto Colorer (AC)',active,on=>update({enabled:on},on),()=>!!draft);
 routeToggle(cell(master),'Use motif mapping',()=>motifMappingEnabled(rule()),on=>host.change(world=>configureMotifMapping(world,origin,{},on)),()=>!!draft);
 const autoRoute=(td:HTMLTableCellElement,channel:AutoColorChannel)=>routeToggle(td,'Auto '+AUTO_COLOR_LABELS[channel],
  ()=>ruleAuto(rule(),channel),on=>host.change(world=>setAutoColorChannel(world,origin,channel,on)),()=>!!draft||!active());
 const motifRoute=(td:HTMLTableCellElement,channel:MotifColorChannel,label:string)=>routeToggle(td,'Map '+label,
  ()=>motifMappingChannel(rule(),channel),on=>host.change(world=>setMotifMappingChannel(world,origin,channel,on)),()=>!!draft);
 for(const channel of AUTO_COLOR_CHANNELS){
  if(channel==='textGlow'){
   for(const [index,glow] of MOTIF_GLOW_CHANNELS.entries()){
    const row=rows.insertRow();cell(row,MOTIF_GLOW_LABELS[glow]);
    if(index===0){const shared=cell(row);shared.rowSpan=MOTIF_GLOW_CHANNELS.length;autoRoute(shared,channel);shared.title='Shared AC gate for all glow routes';}
    motifRoute(cell(row),glow,MOTIF_GLOW_LABELS[glow]);
   }
  }else{
   const row=rows.insertRow();cell(row,AUTO_COLOR_LABELS[channel]);autoRoute(cell(row),channel);motifRoute(cell(row),channel,AUTO_COLOR_LABELS[channel]);
  }
 }
 const marks=rows.insertRow();cell(marks,'Checkbox marks');const unsupported=cell(marks);unsupported.textContent='–';unsupported.title='No independent AC checkbox-mark route';motifRoute(cell(marks),'checkbox','Checkbox marks');
 body.append(routing);
 const targetRow=document.createElement('div'),targetButtons=document.createElement('span');
 targetRow.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:6px';targetButtons.style.cssText='display:inline-flex;align-items:center;gap:6px';
 targetRow.append('Edit glow',targetButtons);body.append(targetRow);
 for(const [target,label] of [['ordinary','AC'],['motif','Motifs']] as const){
  const toggle=document.createElement('input'),item=document.createElement('label');toggle.type='checkbox';item.append(label,toggle);targetButtons.append(item);
  toggle.onchange=()=>{targets={...targets,[target]:toggle.checked};if(!targets.ordinary&&!targets.motif)targets[target]=true;ballDelta=undefined;sync();};
  syncs.push(()=>{toggle.checked=targets[target];toggle.disabled=!!draft||!active()||(target==='motif'&&!rule()?.imageV2?.motifMapping&&!rule()?.imageV2?.motifGlow);});
 }
 const paleRow=numeric('paleAmount','Pale %',99,false);
 const saturationRow=numeric('saturation','Saturation %',200,true);
 const editWorld=(world:World,delta:GlowEdit)=>{
  const previous=world.appearance?.imageColors?.[key]?.imageV2,{glow,motifGlow}=editGlowProfiles(previous,targets,delta);
  return glowWorld(world,{...resolveUiEmissionBackground(previous?.uiEmission??DEFAULT_UI_EMISSION),glow},motifGlow);
 };
 const deltaFor=(delta:GlowEdit,g=glow())=>typeof delta==='function'?delta(g):delta;
 const updateGlow=(delta:GlowEdit)=>{
  if(draft){update({glow:{...glow(),...deltaFor(delta)}});return;}
  host.change(world=>applyAppearance(world,editWorld(world,delta)));
 };
 const previewGlow=(delta?:GlowEdit)=>{
  ballDelta=delta?{glow:{...glow(),...deltaFor(delta)}}:undefined;syncBalls();
  if(draft)return;
  const world=host.read();
  if(!delta||!active()){if(host.previewAppearance)host.previewAppearance(world);else preview();return;}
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
 syncs.push(()=>{bwRow.querySelector('input')!.disabled=!editable();});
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
 syncs.push(()=>{setDropdownValue(backend,glow().propagation);backend.disabled=!!draft||!active()||!acTextEmissionEnabled(glow());});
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
  const profiles=draft?[glow()]:[...(targets.ordinary?[resolveACGlow(current().glow)]:[]),...(targets.motif?[motifGlowProfile(rule()?.imageV2)]:[])];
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
 checkbox('Sharp ink',()=>glow().sharp,on=>updateGlow({sharp:on}),()=>!!draft||!active());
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
 // Move the existing controls, including the emitter header, as one compact editing group.
 // This preserves their handlers, preview state and subscriptions.
 paleRow.before(sourceRow,hueShiftRow,textEmissionRow,textureGlowRow,textureIntensityRow,saturationRow,bwRow,balls.header,intensityRow,spreadRow,limitRow);
 const sync=()=>{if(!draft&&!rule()?.imageV2?.motifMapping&&!rule()?.imageV2?.motifGlow)targets={ordinary:true,motif:false};for(const update of syncs)update();syncBalls();};subscriptions.push(host.subscribe(sync));sync();
}
