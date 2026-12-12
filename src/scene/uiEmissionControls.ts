import {acInkMaterial,type ACInkMaterial} from '../properties/acSourceInk.ts';
import {intensityDomain,acEditableGlowKeys,acEditableNeutralGlowKeys,acEditNeutralWorld,acEditableMaterialKeys,acReadMaterial,acEditMaterialWorld,acEditContourWidthWorld,acReadGlow,acGlowWorld,acApplyAppearance,acEditGlowWorld,acEditedPaintVisible,acSetInkFiltersWorld,acEditSharedInkFilterWorld,acEditSharedInkFilterColorsWorld,acAssignInkFilterWorld} from './acIntensity.ts';
import {paintSelectorInk} from './paintSelectorInk.ts';
import {dropdown, setDropdownValue} from '../ui/dropdown.ts';
import {acEdgeContrastStrength,coreColorDelta} from '../properties/uiEdgeContrast.ts';
import {DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW,acGlowNeutralFilter,type ACGlowNeutralFilter,AC_GLOW_MAX_SPREAD,AC_HUE_SHIFT,AC_TEXT_EFFECTS,AC_EDGE_THICKNESS,AC_CONTRAST_THICKNESS,acEdgeThickness,acContrastThickness,AC_NEAR_TEXT_RADIUS,acNearTextRadius,acCoreMode,acCoreModeDelta,acCoreLevel,acTextEmissionEnabled,acTextureGlowEnabled,acTextureSpread,acSpreadDelta,resolveACGlow,resolveUiEmissionBackground,type UiEmissionSettings} from '../properties/uiEmission.ts';
import {configureImageColorRule,autoColorKey,paintHierarchyKeys,paintKeyParts,paintLeafActive,paintLeafLocked,setPaintHierarchyActive,togglePaintHierarchyEditing,unlockedPaintKeys} from './autoColors.ts';
import {MOTIF_GLOW_CHANNELS,PAINT_LEAVES,type PaintLeafKey,type GlowLeafKey,type PaintLeaf,type PaintSource,isInkLeaf,type InkLeaf,type InkLeafKey} from './autoColorChannels.ts';
import {imageV2Palette,glowLeafProfile,paintLeafTuning,paintLeafContourWidth,editPaintTuning,DEFAULT_PAINT_TUNING,type GlowEdit} from './imageV2Settings.ts';
import {sceneSlider,type SceneNumericRow} from './sceneSlider.ts';
import {createInkFilter,sharedInkFilterMaterial,type InkFilterColorSelection} from './inkFilterProfiles.ts';
import {motifMembershipDelta,selectedMotifRanks} from './motifMembership.ts';
import {motifSwatches} from './motifSwatches.ts';
import type {MotifCandidate} from './colorCombo.ts';
import {acCoverageMass} from './uiEmissionPropagationMath.mjs';
import {createEmissionBallPreviews} from './uiEmissionBallPreviews.ts';
import {locate,type World,type Origin} from '../core/model.ts';
import type {PaletteSettings,GlowLeafProfiles,PaintTuning,PaintTunings} from '../properties/textPalette.ts';
import type {Paint} from '../properties/visual.ts';

type Host={read:()=>World;change:(edit:(world:World)=>void)=>void;subscribe:(listener:()=>void)=>()=>void;
 motifs?:(origin?:Origin,settings?:PaletteSettings)=>readonly MotifCandidate[];subscribeMotifs?:(listener:()=>void)=>()=>void;
 preview:(world:World)=>void;previewAppearance?:(world:World)=>void;previewTheme?:(origin:Origin|undefined,settings?:PaletteSettings)=>Paint|undefined;
 previewText?:(origin:Origin|undefined,patch?:Paint)=>void;feedback:(text:string)=>void};

/** Global AC controls, ordered by editing frequency. */
export function uiEmissionControls(host:Host,body:HTMLElement,subscriptions:(()=>void)[],attempt:(action:()=>void)=>void,section:'ac'|'text'='ac',origin?:Origin){
 const key=autoColorKey(origin),rule=()=>host.read().appearance?.imageColors?.[key];
 const sceneSettings=()=>resolveUiEmissionBackground(rule()?.imageV2?.uiEmission??DEFAULT_UI_EMISSION);
 let draft:UiEmissionSettings|undefined;
 let source:PaintSource='ordinary';
 let sharedEdit='';
 const filters=()=>rule()?.imageV2?.inkFilters;
 const sharedId=()=>sharedEdit&&filters()?.shared[sharedEdit]?sharedEdit:'';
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
 const box={feedback:host.feedback,loadDial:()=>import('../ui/operationMathDial.tsx')};
 const balls=section==='ac'?createEmissionBallPreviews(on=>{
  if(on===!!draft)return;
  const scene=sceneSettings();
  draft=on?{...scene,...material(),glow:glow()}:undefined;
  ballDelta=undefined;sync();
 },box):undefined;if(balls)subscriptions.push(()=>balls.dispose());
 let ballDelta:Partial<UiEmissionSettings>|undefined;
 const syncBalls=()=>{if(!balls)return;const settings={...current(),...material(),glow:glow(),...ballDelta};balls.update({...settings,glow:{...DEFAULT_AC_GLOW,...settings.glow}});};
 const syncs:(()=>void)[]=[];
 const sync=()=>{for(const update of syncs)update();syncBalls();};
 const makeSlider=sceneSlider(body,subscriptions,attempt,syncs,()=>{},()=>!draft,box),numericRows:SceneNumericRow[]=[];
 const slider:typeof makeSlider=(...args)=>{const row=makeSlider(...args);numericRows.push(row);return row;};
 const cancelEdits=()=>{for(const row of numericRows)row.cancelValueEdit();};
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
 type NumericKey=Exclude<keyof UiEmissionSettings,'enabled'|'backgroundMode'|'glow'|'textEffect'|'edgeThickness'|'edgeContrastThickness'|'edgeContrast'|'edgeContrastStrength'|'edgeSaturationGap'|'edgeHueGap'|'edgeOpacityGap'|'edgeBrightnessGap'|'nearTextRadius'|'nearTextBrightness'|'visibleColorOnly'|'bwThreshold'|'bwCutoff'|'neutralEdgesOnly'|'neutralBlackOnly'|'neutralNoGlow'|'edgeExcludeBW'>;
 function numeric(key:NumericKey,label:string,max:number,bitmap:boolean,previewInterval=0){
  const row=slider(label,0,max,()=>Math.round(current()[key]*100),n=>update({[key]:n/100}),{
   preview:n=>preview(n===undefined?undefined:{[key]:n/100}),bitmap,previewInterval,
  });
  if(key==='paleAmount')balls?.add(row,label,()=>[{[key]:0},{[key]:max/100}]);
  syncs.push(()=>{row.querySelector('input')!.disabled=!draft&&(!active()||!!sharedId());});
  return row;
 }
 const preferred=<T extends PaintLeafKey>(keys:T[])=>keys.find(k=>paintKeyParts(k)[0]===source)??keys[0];
 const selectedInkKeys=()=>sharedId()?[]:unlockedPaintKeys(rule()).filter((k):k is InkLeafKey=>isInkLeaf(paintKeyParts(k)[1]));
 const selectedGlowKeys=()=>sharedId()?[]:acEditableGlowKeys(host.read(),origin);
 const neutralGlowKeys=()=>sharedId()?[]:acEditableNeutralGlowKeys(host.read(),origin);
 const selectedMaterialKeys=()=>sharedId()?[]:acEditableMaterialKeys(host.read(),origin);
 const material=()=>draft?acInkMaterial(draft):sharedInkFilterMaterial(filters(),sharedId())??acReadMaterial(host.read(),origin,selectedMaterialKeys(),source);
 const materialEditable=()=>!!draft||!!sharedId()||selectedMaterialKeys().length>0;
 const sharedConsumers=()=>{const id=sharedId();return id?paintHierarchyKeys(undefined,PAINT_LEAVES.filter(leaf=>isInkLeaf(leaf)&&filters()?.components[leaf]?.shared===id)):[];};
 const materialWorld=(world:World,delta:Partial<ACInkMaterial>)=>sharedId()?acEditSharedInkFilterWorld(world,origin,sharedId(),delta):acEditMaterialWorld(world,origin,selectedMaterialKeys(),delta);
 const neutralEditable=()=>materialEditable()||neutralGlowKeys().length>0;
 const glowNeutral=()=>acGlowNeutralFilter(current(),draft?glow():preferred(neutralGlowKeys())?profile(preferred(neutralGlowKeys())!):undefined);
 const neutralCutoff=()=>materialEditable()?material().bwCutoff:glowNeutral().cutoff;
 const neutralBlackOnly=()=>materialEditable()?material().neutralBlackOnly:glowNeutral().blackOnly;
 const textShapeEditable=()=>!draft&&active()&&selectedInkKeys().some(k=>paintKeyParts(k)[1]==='text');
 const contourShapeEditable=()=>textShapeEditable()||!draft&&active()&&selectedMaterialKeys().some(k=>paintKeyParts(k)[1]==='textContour');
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
 function tuningSlider(property:'brightness'|'transparency',label:string,max:number){
  const row=slider(label,0,max,()=>Math.round(ink()[property]*100),n=>{
   if(!draft&&selectedInkKeys().length)host.change(world=>applyAppearance(world,tuneWorld(world,{[property]:n/100})));
  },{step:1,format:n=>Math.round(n)+'%',preview:n=>{
   if(draft)return;
   const world=host.read(),next=n===undefined?world:tuneWorld(world,{[property]:n/100});
   previewEditedPaint(world,next,selectedInkKeys());
  }});
  syncs.push(()=>{row.querySelector('input')!.disabled=!!draft||!selectedInkKeys().length;});return row;
 }
 function updateMaterial(delta:Partial<ACInkMaterial>){
  if(draft){update(delta);return;}
  if(!materialEditable())return;
  host.change(world=>applyAppearance(world,materialWorld(world,delta)));
 }
 function previewMaterial(delta?:Partial<ACInkMaterial>){
  if(draft){preview(delta);return;}
  ballDelta=delta;syncBalls();
  const world=host.read(),keys=sharedId()?sharedConsumers():selectedMaterialKeys(),next=delta?materialWorld(world,delta):world;
  previewEditedPaint(world,next,keys);
 }
 function editNeutral(delta:Partial<ACGlowNeutralFilter>,previewing=false){
  if(draft){
   const next={...glowNeutral(),...delta};
   const patch={bwCutoff:next.cutoff,neutralBlackOnly:next.blackOnly,neutralNoGlow:next.exclude,glow:{...glow(),neutralFilter:next}};
   if(previewing)preview(patch);else update(patch);return;
  }
  if(sharedId()){
   const patch:Partial<ACInkMaterial>={};
   if(delta.cutoff!==undefined)patch.bwCutoff=delta.cutoff;
   if(delta.blackOnly!==undefined)patch.neutralBlackOnly=delta.blackOnly;
   if(Object.keys(patch).length){if(previewing)previewMaterial(patch);else updateMaterial(patch);}
   return;
  }
  if(previewing){
   const world=host.read(),next=acEditNeutralWorld(world,origin,delta);
   previewEditedPaint(world,next,[...selectedMaterialKeys(),...neutralGlowKeys()]);
  }else host.change(world=>applyAppearance(world,acEditNeutralWorld(world,origin,delta)));
 }
 function materialSlider(property:Exclude<keyof ACInkMaterial,'neutralBlackOnly'|'edgeExcludeBW'>,label:string,min:number,max:number){
  const row=slider(label,min,max,()=>Math.round(material()[property]*100),n=>updateMaterial({[property]:n/100}),{
   step:1,format:n=>(min<0&&n>0?'+':'')+Math.round(n)+'%',preview:n=>previewMaterial(n===undefined?undefined:{[property]:n/100}),
  });
  row.title='Ink material: edit the selected shared filter or unlocked component values.';
  syncs.push(()=>{row.querySelector('input')!.disabled=!materialEditable();});
  return row;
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
    cancelEdits();
    if(root){const switching=source!==root;source=root;if(switching||e.shiftKey){sync();return;}}
    const k=keys();if(k.length)attempt(()=>host.change(world=>setPaintHierarchyActive(world,origin,k,!allActive(k))));sync();
   };
   const edit=(additive=false)=>{
    cancelEdits();sharedEdit='';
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
  const all=origin?PAINT_LEAVES.filter(leaf=>leaf!=='trailGlow'&&leaf!=='ripple'):PAINT_LEAVES;
  button(sources,'Automatic color',all,'AC','ordinary');
  button(sources,'Motif color',all,'M','motif');
  button(targets,'Text and icons',['text','icon','glyphGlow'],'T');
  button(targets,'Text contour',['textContour'],'T').classList.add('ac-paint-text-contour');
  button(targets,'Window contours',['border','borderGlow'],'').classList.add('ac-paint-contour');
  button(targets,'Backgrounds',['background'],'').classList.add('ac-paint-background');
  button(targets,'Button contours',['buttonBorder','buttonBorderGlow'],'').classList.add('ac-paint-button-contour');
  button(targets,'Button surfaces',['button'],'').classList.add('ac-paint-button');
   button(targets,'Checkbox fill',['checkbox'],'▣');
  const world=document.createElement('div');world.className='ac-paint-world';targets.append(world);
  button(world,'Node and Omnic',['nodes','nodeGlow'],'').classList.add('ac-paint-circle');
  button(world,'Binder',['binders','binderGlow'],'').classList.add('ac-paint-binder');
  if(!origin){button(targets,'Mouse trail',['trailGlow'],'∿');button(targets,'Ripple color',['ripple'],'◎');}
 }
 /** Compact source ownership controls; every filter uses the existing DOFs. */
 function filterSelector(){
  const editRow=document.createElement('label'),edit=document.createElement('select'),add=document.createElement('button'),name=document.createElement('input');
  edit.setAttribute('aria-label','Edit ink filter');add.type='button';add.textContent='+';add.setAttribute('aria-label','Create shared filter');
  name.type='text';name.maxLength=100;name.placeholder='Filter name';name.setAttribute('aria-label','Shared filter name');
  editRow.append('Edit',dropdown(edit),add,name);body.append(editRow);
  const inputRow=document.createElement('label'),input=document.createElement('select');
  input.setAttribute('aria-label','Input for unlocked ink components');inputRow.append('Input',dropdown(input));body.append(inputRow);
  const colorSection=document.createElement('section'),colorTitle=document.createElement('strong'),swatches=motifSwatches((candidate,action)=>{
   const id=sharedId();if(!id)return;
   const visible=colorCandidates(),delta=motifMembershipDelta(candidate.id,action,visible);if(!delta)return;
   const ranks=selectedMotifRanks(visible,delta);if(!ranks.length)return;
   changeColors({...((selectedColors())??{}),ranks});
  });
  colorSection.className='ink-filter-colors';colorTitle.textContent='Wallpaper colors';
  colorSection.title='Choose the wallpaper colors this shared filter maps. Every component linked to this filter inherits the same selection. Right-click a swatch to select only it.';
  const colorActions=document.createElement('div'),inverseRow=document.createElement('label'),inverse=document.createElement('input'),excludeRow=document.createElement('label'),exclude=document.createElement('input'),customRow=document.createElement('label'),custom=document.createElement('input'),original=document.createElement('button');
  inverse.type=exclude.type='checkbox';custom.type='color';inverseRow.append(inverse,'Reverse color order');excludeRow.append(exclude,'Exclude B/W');
  customRow.append('Map selected colors to',custom);original.type='button';original.textContent='Original colors';
  colorActions.append(inverseRow,excludeRow,customRow,original);colorSection.append(colorTitle,swatches.root,colorActions);body.append(colorSection);
  const selectedColors=():InkFilterColorSelection|undefined=>filters()?.shared[sharedId()]?.colors;
  const colorCandidates=()=>{
   const selection=selectedColors(),base={excludeNeutralMotifs:selection?.excludeNeutralMotifs??false,inverseOccupation:selection?.inverseOccupation??false};
   if(!host.motifs)return [];
   const candidates=selection?host.motifs(origin,{...base,motifMapping:true,autoMotifColor:false,motifRanks:[...selection.ranks]}):host.motifs(origin,base);
   return selection?candidates:candidates.map(candidate=>({...candidate,enabled:false,occupation:undefined}));
  };
  const changeColors=(next?:InkFilterColorSelection)=>{
   const id=sharedId();if(!id)return;
   cancelEdits();host.change(world=>applyAppearance(world,acEditSharedInkFilterColorsWorld(world,origin,id,next)));
  };
  let optionKey='',shownName='';
  edit.onchange=()=>{cancelEdits();sharedEdit=edit.value;sync();};
  add.onclick=()=>attempt(()=>{
   cancelEdits();let id='';
   host.change(world=>{
    const created=createInkFilter(world.appearance?.imageColors?.[key]?.imageV2?.inkFilters);
    id=created.id;applyAppearance(world,acSetInkFiltersWorld(world,origin,created.profiles));
   });
   sharedEdit=id;sync();name.focus();name.select();
  });
  name.onchange=()=>attempt(()=>{
   const id=sharedId();if(!id)return;
   cancelEdits();host.change(world=>applyAppearance(world,acEditSharedInkFilterWorld(world,origin,id,{},name.value)));sync();
  });
  input.onchange=()=>attempt(()=>{
   const id=input.value;if(!id)return;
   cancelEdits();
   host.change(world=>applyAppearance(world,acAssignInkFilterWorld(world,origin,selectedMaterialKeys(),id==='legacy'?null:id==='original'?undefined:id)));sync();
  });
  inverse.onchange=()=>attempt(()=>{const value=selectedColors();if(value)changeColors({...value,inverseOccupation:inverse.checked});});
  exclude.onchange=()=>attempt(()=>{const value=selectedColors();if(value)changeColors({...value,excludeNeutralMotifs:exclude.checked});});
  custom.onchange=()=>attempt(()=>{const value=selectedColors();if(value)changeColors({...value,customColor:custom.value});});
  original.onclick=()=>attempt(()=>changeColors(undefined));
  syncs.push(()=>{
   const profiles=filters(),entries=Object.entries(profiles?.shared??{}),signature=JSON.stringify(entries.map(([id,f])=>[id,f.name]));
   if(signature!==optionKey||!edit.options.length){
    optionKey=signature;
    edit.replaceChildren(new Option('Local components',''),...entries.map(([id,f])=>new Option(f.name,id)));
    const mixed=new Option('Mixed / no target','');mixed.disabled=true;
    input.replaceChildren(mixed,new Option('Original','original'),new Option('Legacy (previous settings)','legacy'),...entries.map(([id,f])=>new Option(f.name,id)));
   }
   const id=sharedId();setDropdownValue(edit,id);
   const nextName=id?profiles?.shared[id]?.name??'':'';
   if(shownName!==nextName||document.activeElement!==name)name.value=nextName;
   shownName=nextName;name.hidden=!id;name.disabled=!!draft;
   edit.disabled=add.disabled=!!draft||!active();
   const keys=selectedMaterialKeys();
   const values=keys.map(k=>{const binding=profiles?.components[paintKeyParts(k)[1] as InkLeaf];return binding?binding.shared??'original':'legacy';});
   setDropdownValue(input,values.length&&values.every(v=>v===values[0])?values[0]:'');
   input.disabled=!!draft||!active()||!keys.length;
   const selection=id?profiles?.shared[id]?.colors:undefined;
   colorSection.hidden=!id||!host.motifs;
   swatches.render(colorCandidates(),!!draft||!id||!host.motifs);
   inverse.checked=!!selection?.inverseOccupation;inverse.disabled=!!draft||!selection;
   exclude.checked=!!selection?.excludeNeutralMotifs;exclude.disabled=!!draft||!selection;
   custom.value=selection?.customColor??'#ffffff';custom.disabled=!!draft||!selection;
   original.hidden=!selection;original.disabled=!!draft||!id;
  });
 }
 const previewGlow=(delta?:GlowEdit)=>{
  ballDelta=delta?{glow:{...glow(),...deltaFor(delta)}}:undefined;syncBalls();
  if(draft)return;
  const world=host.read();
  const keys=selectedGlowKeys(),next=delta&&keys.length?editWorld(world,delta):world;
  previewEditedPaint(world,next,keys);
 };
 // Edge appearance is independent from glyph shape and from core/halo gain.
 const updateEdge=(delta:Partial<UiEmissionSettings>)=>{
  host.change(world=>{
   const settings={...current(),...delta};
   applyAppearance(world,glowWorld(world,settings));
  });
 };
 if(section==='text'){
 const localBrightness=slider('Near-text brightness %',0,100,()=>Math.round((current().nearTextBrightness??1)*100),n=>{
  host.change(world=>applyAppearance(world,glowWorld(world,{...current(),nearTextBrightness:n/100})));
 },{preview:n=>{const world=host.read();if(host.previewAppearance)host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),nearTextBrightness:n/100}));else preview(n===undefined?undefined:{nearTextBrightness:n/100});}});
 syncs.push(()=>{localBrightness.querySelector('input')!.disabled=!editable();});
 const localRadius=slider('Near-text radius (px)',AC_NEAR_TEXT_RADIUS.min,AC_NEAR_TEXT_RADIUS.max,()=>acNearTextRadius(current()),n=>update({nearTextRadius:n}),{
  step:AC_NEAR_TEXT_RADIUS.step,format:n=>Number(n.toFixed(2))+' px',
  preview:n=>{
   if(draft||!host.previewAppearance){preview(n===undefined?undefined:{nearTextRadius:n});return;}
   const world=host.read();
   host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),nearTextRadius:n}));
  },
 });
 syncs.push(()=>{localRadius.querySelector('input')!.disabled=!editable()||(current().nearTextBrightness??1)>=1;});
 checkbox('Contour stroke',()=>current().edgeContrast==='outer-stroke',on=>updateEdge({...coreColorDelta(current()),edgeContrast:on?'outer-stroke':'off'}),()=>!!draft||!active());
 const contrastWidthRow=slider('Contour stroke thickness ×',AC_CONTRAST_THICKNESS.min,AC_CONTRAST_THICKNESS.max,()=>acContrastThickness(current()),n=>updateEdge({edgeContrastThickness:n}),{
  step:AC_CONTRAST_THICKNESS.step,format:n=>Number(n.toFixed(2))+'×',preview:n=>{
   if(draft||!active())return;
   const world=host.read();
   if(host.previewAppearance)host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),edgeContrastThickness:n}));
   else preview(n===undefined?undefined:{edgeContrastThickness:n});
  },
 });
 syncs.push(()=>{contrastWidthRow.querySelector('input')!.disabled=!!draft||!active()||current().edgeContrast!=='outer-stroke';});
 const strengthRow=slider('Contour stroke strength %',0,100,()=>acEdgeContrastStrength(current())*100,n=>updateEdge({edgeContrastStrength:n/100}),{
  step:1,format:n=>Math.round(n)+'%',preview:n=>{
   if(draft||!active())return;
   const world=host.read();
   if(host.previewAppearance)host.previewAppearance(n===undefined?world:glowWorld(world,{...current(),edgeContrastStrength:n/100}));
   else preview(n===undefined?undefined:{edgeContrastStrength:n/100});
  },
 });
 syncs.push(()=>{strengthRow.querySelector('input')!.disabled=!!draft||!active()||current().edgeContrast!=='outer-stroke';});
 targetSelector();
 subscriptions.push(host.subscribe(sync));sync();return;
 }
 if(!balls)return;
 targetSelector();filterSelector();
 const paleRow=materialSlider('paleAmount','Pale %',0,99);
 balls.add(paleRow,'Pale %',()=>[{paleAmount:0},{paleAmount:.99}]);
 const backgroundRow=numeric('backgroundBrightness','Background brightness %',100,false);
 const saturationRow=materialSlider('saturation','Saturation %',0,200);
 const brightnessRow=tuningSlider('brightness','Brightness %',100);
 const transparencyRow=tuningSlider('transparency','Transparency %',100);
 const sourceRow=document.createElement('label'),sourceMode=document.createElement('select');
 sourceMode.add(new Option('RGB','rgb'));sourceMode.add(new Option('Raw hue','hue'));sourceMode.add(new Option('Hue shift','hueShift'));
 sourceRow.append('Glow source',dropdown(sourceMode));body.append(sourceRow);
 sourceMode.title='Raw hue removes the shared white component. Hue shift rotates the existing hue without changing saturation or peak brightness. Neutral colors remain neutral.';
 sourceMode.onchange=()=>attempt(()=>updateGlow({sourceMode:sourceMode.value==='hueShift'?'hueShift':sourceMode.value==='hue'?'hue':'rgb'}));
 syncs.push(()=>{setDropdownValue(sourceMode,glow().sourceMode??'rgb');sourceMode.disabled=!editable();});
 const bwRow=slider('b/w %',0,100,()=>Math.round(neutralCutoff()*100),n=>editNeutral({cutoff:n/100}),{
  step:1,format:n=>Math.round(n)+'%',preview:n=>{
   if(n!==undefined)editNeutral({cutoff:n/100},true);
   else if(draft)preview();else {const world=host.read();previewEditedPaint(world,world,[]);}
  },
 });
 bwRow.title='Minimum brightness and relative saturation for unlocked ink and supported emission profiles; 0% disables neutralization, using the default cutoff for exclusion.';
 syncs.push(()=>{bwRow.querySelector('input')!.disabled=!neutralEditable();});
 const hueShiftRow=slider('Hue shift %',AC_HUE_SHIFT.min*100,AC_HUE_SHIFT.max*100,()=>Math.round((glow().hueShift??AC_HUE_SHIFT.initial)*100),n=>updateGlow({hueShift:n/100}),{
  step:1,format:n=>(glow().hueShiftReverse?'−':'+')+Math.round(n)+'%',preview:n=>previewGlow(n===undefined?undefined:{hueShift:n/100}),
 });
 const hueShiftInput=hueShiftRow.querySelector('input')!,hueShiftLabel=document.createElement('span'),hueShiftSign=document.createElement('button');
 hueShiftLabel.style.cssText='display:inline-flex;align-items:center;gap:3px;white-space:nowrap';
 hueShiftSign.type='button';hueShiftSign.setAttribute('aria-label','Reverse hue shift');
 hueShiftSign.style.cssText='padding:0 4px;min-width:0;line-height:1.2;font:inherit;border:1px solid currentColor;border-radius:3px;background:transparent;color:inherit;cursor:pointer';
 hueShiftSign.onclick=event=>{event.preventDefault();hueShiftRow.cancelValueEdit();attempt(()=>updateGlow({hueShiftReverse:!glow().hueShiftReverse}));};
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
 const intensityRead=()=>Math.round(intensity().read(glow()));
 const intensityDelta=(n:number)=>intensity().delta(n);
 const intensityRow=slider('Intensity',0,intensityMax,intensityRead,n=>updateGlow(intensityDelta(n)),{
  step:1,format:n=>intensity().format(n),
  preview:n=>previewGlow(n===undefined?undefined:intensityDelta(n)),
 });
 const intensityInput=intensityRow.querySelector('input')!;
 const modeLabel=document.createElement('span');
 modeLabel.style.cssText='display:inline-flex;align-items:center;gap:3px;white-space:nowrap';
 const modes=([['%',false,'Proportional intensity'],['-',true,'Uniform intensity']] as const).map(([symbol,uniform,title])=>{
  const button=document.createElement('button');
  button.type='button';button.textContent=symbol;button.title=title;button.setAttribute('aria-label',title);
  button.style.cssText='padding:0 4px;min-width:0;line-height:1.2;font:inherit;border:1px solid transparent;border-radius:3px;background:transparent;color:inherit;cursor:pointer';
  button.onclick=event=>{event.preventDefault();if(uniformMode===uniform)return;intensityRow.cancelValueEdit();uniformMode=uniform;syncs[intensityIndex]();syncIntensityMode();syncBalls();};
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
  step:1,preview:n=>previewGlow(n===undefined?undefined:spreadDelta(n)),
 });
 const spreadInput=spreadRow.querySelector('input')!,spreadModes=document.createElement('span');
 spreadModes.style.cssText='display:inline-flex;align-items:center;gap:3px;white-space:nowrap';
 const spreadButtons=(['emission','texture'] as const).map(target=>{
  const button=document.createElement('button');button.type='button';button.textContent=target==='emission'?'E':'T';
  button.title=target==='emission'?'Edit emission field':'Edit texture field';button.setAttribute('aria-label',button.title);
  button.style.cssText='padding:0 4px;min-width:0;line-height:1.2;font:inherit;border:1px solid transparent;border-radius:3px;background:transparent;color:inherit;cursor:pointer';
  button.onclick=event=>{event.preventDefault();spreadRow.cancelValueEdit();const selected=effectiveSpreadTarget();spreadTarget=selected==='both'?(target==='emission'?'texture':'emission'):selected===target?target:'both';sync();};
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
 const fillIntensityRow=materialSlider('fillGain','Fill intensity %',0,200);
 const fillBlackLiftRow=materialSlider('fillOffset','Fill black lift %',0,100);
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
  step:.1,format:n=>Number(n.toFixed(1))+'%',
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
 const tailRows:HTMLElement[]=[paleRow,backendRow];
 for(const [key,label,min,max,step] of [['distribution','Intensity distribution',-1,1,.05],
  ['highlight','Khronos',0,1,.01],
 ] as const){
  const row=slider(label,min,max,()=>glow()[key],n=>updateGlow({[key]:n}),{step,preview:n=>previewGlow(n===undefined?undefined:{[key]:n})});
  balls.add(row,label,()=>[{glow:{[key]:min}},{glow:{[key]:max}}]);
  tailRows.push(row);
  syncs.push(()=>{row.querySelector('input')!.disabled=!editable();});
 }
 // Move the existing controls as one compact editing group.
 // This preserves their handlers, preview state and subscriptions.
 paleRow.before(sourceRow,hueShiftRow,backgroundRow,saturationRow,brightnessRow,transparencyRow,textEmissionRow,textureGlowRow,textureIntensityRow,intensityRow,spreadRow,limitRow,fillIntensityRow,fillBlackLiftRow,sharpRow,coreRow,coreIntensityRow);
 const effectRow=document.createElement('label'),effect=document.createElement('select');
 for(const [id,label] of AC_TEXT_EFFECTS)effect.add(new Option(label,id));
 effectRow.append('Text effect',dropdown(effect));body.append(effectRow);
 effect.onchange=()=>attempt(()=>{
  const choice=AC_TEXT_EFFECTS.find(([id])=>id===effect.value)?.[0];
  if(!choice||!textShapeEditable())return;
  host.change(world=>{
   const settings={...current(),textEffect:choice};
   applyAppearance(world,glowWorld(world,settings));
  });
 });
 syncs.push(()=>{setDropdownValue(effect,current().textEffect??'off');effect.disabled=!textShapeEditable();});
 const edgeRow=slider('Text / contour thickness ×',AC_EDGE_THICKNESS.min,AC_EDGE_THICKNESS.max,()=>{
  const selected=preferred(selectedMaterialKeys().filter(k=>paintKeyParts(k)[1]==='textContour'));
  return selected?paintLeafContourWidth(rule()?.imageV2,paintKeyParts(selected)[0]):acEdgeThickness(current());
 },n=>{
  if(contourShapeEditable())host.change(world=>applyAppearance(world,acEditContourWidthWorld(world,origin,n)));
 },{step:AC_EDGE_THICKNESS.step,format:n=>Number(n.toFixed(2))+'×',preview:n=>{
  if(!contourShapeEditable())return;
  const world=host.read(),next=n===undefined?world:acEditContourWidthWorld(world,origin,n);
  if(host.previewAppearance)host.previewAppearance(next);else host.preview(next);
 }});
 syncs.push(()=>{const s=current();edgeRow.querySelector('input')!.disabled=!contourShapeEditable()||(!(s.textEffect&&s.textEffect!=='off')&&!selectedMaterialKeys().some(k=>paintKeyParts(k)[1]==='textContour'));});
 body.append(bwRow);
 checkbox('Contour only on B/W',()=>!!current().neutralEdgesOnly,on=>updateEdge({neutralEdgesOnly:on}),()=>!textShapeEditable());
 checkbox('No glow on B/W',()=>glowNeutral().exclude,on=>editNeutral({exclude:on}),()=>!draft&&!neutralGlowKeys().length);
 checkbox('Black only',neutralBlackOnly,on=>editNeutral({blackOnly:on}),()=>!neutralEditable());
 checkbox('Modification exclude B/W',()=>material().edgeExcludeBW,on=>updateMaterial({edgeExcludeBW:on}),()=>!materialEditable());
 materialSlider('edgeSaturationGap','Saturation offset %',-100,100);
 materialSlider('edgeHueGap','Hue offset %',-50,50);
 const tail=document.createDocumentFragment();tail.append(...tailRows);
 subscriptions.push(host.subscribe(sync));if(host.subscribeMotifs)subscriptions.push(host.subscribeMotifs(sync));sync();
 return {header:balls.header,tail};
}
