import {paletteHex} from './palette.ts';
import {claimUIPress} from '../composer/runtime/ui/pointerOwnership.ts';
import {acInkMaterial,type ACInkMaterial} from '../properties/acSourceInk.ts';
import {DEFAULT_GLOW_COLOR_LIMIT,type ACGlowColorLimit} from '../properties/uiEmission.ts';
import {sameValue} from '../core/equality.ts';
import {acEditableGlowCarrierKeys,acEditableNeutralGlowCarrierKeys,acEditNeutralWorld,acEditableMaterialCarrierKeys,acReadMaterial,acEditMaterialWorld,acEditContourWidthWorld,acReadGlow,acGlowWorld,acApplyAppearance,acEditGlowWorld,acEditedPaintVisible,acEditSharedInkFilterWorld,acAssignInkFilterWorld,acResetCarrierResponses} from './acIntensity.ts';
import {paintSelectorInk} from './paintSelectorInk.ts';
import {dropdown, setDropdownValue} from '../ui/dropdown.ts';
import {bindColorSession} from '../ui/colorSession.ts';
import {acEdgeContrastStrength,coreColorDelta} from '../properties/uiEdgeContrast.ts';
import {DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW,acGlowNeutralFilter,type ACGlowNeutralFilter,AC_GLOW_MAX_SPREAD,AC_HUE_SHIFT,AC_RAW_HUE_STRENGTH,AC_TEXT_EFFECTS,AC_EDGE_THICKNESS,AC_CONTRAST_THICKNESS,acEdgeThickness,acContrastThickness,AC_NEAR_TEXT_RADIUS,acNearTextRadius,acCoreMode,acCoreModeDelta,acCoreLevel,acTextEmissionEnabled,acTextureGlowEnabled,acTextureSpread,resolveACGlow,resolveUiEmissionBackground,type UiEmissionSettings} from '../properties/uiEmission.ts';
import {configureImageColorRule,autoColorKey,paintHierarchyKeys,paintKeyParts,paintCarrierActive,paintCarrierLocked,unlockedPaintCarrierKeys,setPaintCarrierActive,togglePaintCarrierEditing} from './autoColors.ts';
import {isNativePaintLeaf,PAINT_LEAVES,NODE_PAINT_LEAVES,PAINT_CARRIERS,selectedPaintCarrierGroups,type PaintLeafKey,type GlowLeafKey,type GlowLeaf,type PaintLeaf,isInkLeaf,type InkLeaf} from './autoColorChannels.ts';
import {nativeWindowContourColor,windowContourUsesNativeShadow,effectiveMotifGlow,imageV2Palette,glowLeafProfile,motifMapped,paintLeafTuning,paintLeafMaterial,paintLeafContourWidth,backgroundMaterialColor,BACKGROUND_AUTO_BW_DEFAULT,carrierPickerColorEdit,captureInkResponse,captureGlowResponse,DEFAULT_PAINT_TUNING,type GlowEdit} from './imageV2Settings.ts';
import {sceneSlider,sceneSliderArgs,type SceneNumericRow} from './sceneSlider.ts';
import {acBackgroundBrightnessBinding,acTransparencyBinding,acSaturationBinding,acHueBinding,acIntensityBinding,acSpreadBinding,acSpreadValues,createACSliderModes,globalACSliderModes,createACPaintPreview} from './acSliderBindings.ts';
import {glyphSmoothing,setGlyphSmoothing,subscribeGlyphSmoothing,previewGlyphSmoothing} from './documentWallpaper.ts';
import {libraryInkId,inkBindingIds,sharedInkFilterMaterial,sharedInkFilterTuning,sharedGlowTuning,glowTuningEdit,supportsGlowDof,supportsInkDof,supportedInkDofs,type GlowValueKey,type GlowTuningKey,type InkFilterEdit,type InkDof} from './inkFilterProfiles.ts';
import {availableInkFilters,createLibraryInkPreset,deleteLibraryInkPreset,resolvedInkSettings,inkPresetConsumers} from './presetInkLibrary.ts';
import {acCoverageMass} from './uiEmissionPropagationMath.mjs';
import {createEmissionBallPreviews} from './uiEmissionBallPreviews.ts';
import {locate,type World,type Origin} from '../core/model.ts';
import type {PaletteSettings,GlowLeafProfiles,PaintTunings} from '../properties/textPalette.ts';
import type {Paint} from '../properties/visual.ts';

type Host={read:()=>World;change:(edit:(world:World)=>void)=>void;subscribe:(listener:()=>void)=>()=>void;
 preview:(world:World)=>void;previewAppearance?:(world:World)=>void;previewTheme?:(origin:Origin|undefined,settings?:PaletteSettings)=>Paint|undefined;
 previewText?:(origin:Origin|undefined,patch?:Paint)=>void;feedback:(text:string)=>void};

export function selectedValueState<T>(values:readonly T[]){
 const value=values[0];return {value,mixed:values.length>1&&values.some(next=>!sameValue(next,value))};
}

/** Global AC controls, ordered by editing frequency. */
export function uiEmissionControls(host:Host,body:HTMLElement,subscriptions:(()=>void)[],attempt:(action:()=>void)=>void,section:'ac'|'text'='ac',origin?:Origin){
 const key=autoColorKey(origin),rule=()=>host.read().appearance?.imageColors?.[key];
 const sliderModes=origin?createACSliderModes():globalACSliderModes;
 const sceneSettings=()=>resolveUiEmissionBackground(rule()?.imageV2?.uiEmission??DEFAULT_UI_EMISSION);
 let draft:UiEmissionSettings|undefined;
 let sharedEdit='';
 const filters=()=>availableInkFilters(host.read(),rule()?.imageV2?.inkFilters);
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
 function checkbox(label:string,read:()=>boolean,commit:(value:boolean)=>void,disabled?:()=>boolean,mixed?:()=>boolean){
  const row=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';row.append(label,input);body.append(row);
  input.onchange=()=>attempt(()=>commit(input.checked));
  syncs.push(()=>{const indeterminate=mixed?.()??false;input.checked=indeterminate?false:read();input.indeterminate=indeterminate;input.setAttribute('aria-checked',indeterminate?'mixed':String(input.checked));input.disabled=disabled?.()??false;row.style.opacity=input.disabled?'.42':'';});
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
 const preferred=<T extends PaintLeafKey>(keys:T[])=>keys[0];
 const availableCarrierLeaves=origin?NODE_PAINT_LEAVES:PAINT_LEAVES;
 const availableCarrierKey=(key:PaintLeafKey)=>availableCarrierLeaves.includes(paintKeyParts(key)[1]);
 const selectedInkKeys=()=>sharedId()?[]:acEditableMaterialCarrierKeys(host.read(),origin).filter(availableCarrierKey);
 const selectedGlowKeys=()=>sharedId()?[]:acEditableGlowCarrierKeys(host.read(),origin).filter(availableCarrierKey);
 const selectedCarrierKeys=():PaintLeafKey[]=>[...selectedInkKeys(),...selectedGlowKeys()];
 const underlinedCarrierCount=()=>selectedPaintCarrierGroups(unlockedPaintCarrierKeys(rule()).map(key=>paintKeyParts(key)[1]).filter(leaf=>availableCarrierLeaves.includes(leaf))).length;
 const sharedConsumers=()=>{const id=sharedId();return id?paintHierarchyKeys('ordinary',availableCarrierLeaves.filter(leaf=>inkBindingIds(filters()?.components[leaf]).includes(id))):[];};
 const numericGlowEditable=()=>editable()||!!sharedId();
 const selectedDofLeaves=()=>[...new Set((sharedId()?sharedConsumers():selectedCarrierKeys()).map(k=>paintKeyParts(k)[1]))];
 let dofSupportSignature='',dofSupport=new Set<InkDof>();
 const selectedDofSupport=()=>{
  const leaves=selectedDofLeaves(),signature=[...leaves].sort().join('|');
  if(signature!==dofSupportSignature){dofSupportSignature=signature;dofSupport=new Set(supportedInkDofs(leaves));}
  return {leaves,supported:dofSupport};
 };
 const selectedDofGroups=()=>selectedPaintCarrierGroups(selectedDofSupport().leaves);
 const supportsSelectedDof=(key:InkDof)=>{
  if(draft)return true;
  const {leaves,supported}=selectedDofSupport();
  return !!sharedId()&&!leaves.length||leaves.length>0&&supported.has(key);
 };
 const supportsSelectedNeutralDof=(key:'bwCutoff'|'neutralBlackOnly'='bwCutoff')=>{
  if(draft)return true;
  const groups=selectedDofGroups();
  return !!sharedId()&&!groups.length||groups.length>0&&groups.every(group=>group.some(leaf=>isInkLeaf(leaf)?supportsInkDof(leaf,key):supportsInkDof(leaf,'neutralFilter')));
 };
 const supportsSelectedContourDof=()=>{
  if(draft)return true;
  const groups=selectedDofGroups();
  return !!sharedId()&&!groups.length||groups.length>0&&groups.every(group=>group.some(leaf=>sharedId()?supportsInkDof(leaf,'contourWidth'):leaf==='text'||leaf==='textContour'));
 };
 const supportsSelectedTextDof=()=>{
  if(draft)return true;
  const groups=selectedDofGroups();
  return groups.length>0&&groups.every(group=>group.includes('text'));
 };
 const neutralGlowKeys=()=>sharedId()?[]:acEditableNeutralGlowCarrierKeys(host.read(),origin);
 
 const material=()=>draft?acInkMaterial(draft):sharedInkFilterMaterial(filters(),sharedId())??acReadMaterial(host.read(),origin,selectedInkKeys());
 const materialEditable=()=>!!draft||!!sharedId()||selectedInkKeys().length>0;
 const materialWorld=(world:World,delta:InkFilterEdit)=>sharedId()?acEditSharedInkFilterWorld(world,origin,sharedId(),delta):acEditMaterialWorld(world,origin,selectedInkKeys(),delta);
 const neutralEditable=()=>materialEditable()||neutralGlowKeys().length>0;
 const glowNeutral=()=>acGlowNeutralFilter(current(),draft||sharedId()?glow():preferred(neutralGlowKeys())?profile(preferred(neutralGlowKeys())!):undefined);
 const neutralCutoff=()=>sharedId()&&glow().neutralFilter?glowNeutral().cutoff:materialEditable()?material().bwCutoff:glowNeutral().cutoff;
 const neutralBlackOnly=()=>sharedId()&&glow().neutralFilter?glowNeutral().blackOnly:materialEditable()?material().neutralBlackOnly:glowNeutral().blackOnly;
 const textShapeEditable=()=>!draft&&active()&&!sharedId()&&supportsSelectedTextDof();
 const contourShapeEditable=()=>!draft&&active()&&(sharedId()?supportsSelectedDof('contourWidth'):supportsSelectedContourDof());
 const ink=()=>{const k=preferred(selectedInkKeys());if(!k)return DEFAULT_PAINT_TUNING;const [,l]=paintKeyParts(k),settings=resolvedInkSettings(host.read(),rule()?.imageV2);return paintLeafTuning(settings,motifMapped(settings,l)?'motif':'ordinary',l as InkLeaf);};
 const profile=(k:GlowLeafKey)=>{const [,leaf]=paintKeyParts(k),settings=resolvedInkSettings(host.read(),rule()?.imageV2);return glowLeafProfile(settings,motifMapped(settings,leaf)?'motif':'ordinary',leaf as GlowLeaf);};
 const glow=()=>draft?resolveACGlow(draft.glow):sharedId()?resolveACGlow(sharedGlowTuning(filters(),sharedId())):acReadGlow(host.read(),origin,selectedGlowKeys());
 const resolvedSettings=()=>resolvedInkSettings(host.read(),rule()?.imageV2);
 const materialValues=(property:keyof ACInkMaterial)=>{
  if(draft||sharedId())return [material()[property]];
  const settings=resolvedSettings();return selectedInkKeys().map(k=>{const [,leaf]=paintKeyParts(k);return paintLeafMaterial(settings,motifMapped(settings,leaf)?'motif':'ordinary',leaf as InkLeaf)[property];});
 };
 const tuningValues=(property:'brightness'|'transparency')=>{
  if(draft)return [ink()[property]];
  if(sharedId())return [sharedInkFilterTuning(filters(),sharedId(),property)];
  const settings=resolvedSettings();return selectedInkKeys().map(k=>{const [,leaf]=paintKeyParts(k);return paintLeafTuning(settings,motifMapped(settings,leaf)?'motif':'ordinary',leaf as InkLeaf)[property];});
 };
 const mixedMaterial=(property:keyof ACInkMaterial)=>!draft&&!sharedId()&&selectedValueState(materialValues(property)).mixed;
 const mixedTuning=(property:'brightness'|'transparency')=>!draft&&!sharedId()&&selectedValueState(tuningValues(property)).mixed;
 const neutralCutoffValues=()=>{
  if(draft||sharedId())return [neutralCutoff()];
  const settings=resolvedSettings();return [
   ...selectedInkKeys().map(k=>{const [,leaf]=paintKeyParts(k);return paintLeafMaterial(settings,motifMapped(settings,leaf)?'motif':'ordinary',leaf as InkLeaf).bwCutoff;}),
   ...neutralGlowKeys().map(k=>acGlowNeutralFilter(current(),profile(k)).cutoff),
  ];
 };
 const neutralBlackValues=()=>{
  if(draft||sharedId())return [neutralBlackOnly()];
  const settings=resolvedSettings();return [
   ...selectedInkKeys().map(k=>{const [,leaf]=paintKeyParts(k);return paintLeafMaterial(settings,motifMapped(settings,leaf)?'motif':'ordinary',leaf as InkLeaf).neutralBlackOnly;}),
   ...neutralGlowKeys().map(k=>acGlowNeutralFilter(current(),profile(k)).blackOnly),
  ];
 };
 const neutralExcludeValues=()=>draft||sharedId()?[glowNeutral().exclude]:neutralGlowKeys().map(k=>acGlowNeutralFilter(current(),profile(k)).exclude);
 const contourWidthValues=()=>{
  if(draft||sharedId())return [sharedId()?sharedInkFilterTuning(filters(),sharedId(),'contourWidth'):acEdgeThickness(current())];
  const settings=resolvedSettings();return selectedInkKeys().flatMap(k=>{const [,leaf]=paintKeyParts(k);return leaf==='textContour'?[paintLeafContourWidth(settings,motifMapped(settings,leaf)?'motif':'ordinary')]:leaf==='text'?[acEdgeThickness(current())]:[];});
 };
 const glowWorld=(world:World,settings:UiEmissionSettings,profiles?:GlowLeafProfiles,tuning?:PaintTunings)=>acGlowWorld(world,origin,settings,profiles,tuning);
 const applyAppearance=(world:World,next:World)=>acApplyAppearance(world,next,origin);
 const editWorld=(world:World,delta:GlowEdit)=>{if(!sharedId())return acEditGlowWorld(world,origin,selectedGlowKeys(),delta);const base=glow(),patch=typeof delta==='function'?delta(base):delta;return acEditSharedInkFilterWorld(world,origin,sharedId(),glowTuningEdit(patch,base));};
 const tuningKeys=()=>sharedId()?sharedConsumers():selectedInkKeys();
 const tuningEditable=()=>!draft&&(!!sharedId()||selectedInkKeys().length>0);
 function tuningSlider(property:'brightness'|'transparency'){
  const value=()=>sharedId()?sharedInkFilterTuning(filters(),sharedId(),property):ink()[property];
  const commit=(delta:InkFilterEdit)=>{if(tuningEditable())host.change(world=>applyAppearance(world,materialWorld(world,delta)));};
  const previewTuning=(delta?:InkFilterEdit)=>{
   if(draft)return;
   const world=host.read(),next=delta?materialWorld(world,delta):world;
   previewEditedPaint(world,next,tuningKeys());
  };
  const row=property==='transparency'?slider(...sceneSliderArgs(acTransparencyBinding(value,{commit,preview:previewTuning,mixed:()=>mixedTuning(property)},!origin))):
   slider('Brightness %',0,100,()=>Math.round(value()*100),n=>commit({brightness:n/100}),{step:1,format:n=>Math.round(n)+'%',mixed:()=>mixedTuning(property),preview:n=>previewTuning(n===undefined?undefined:{brightness:n/100})});
  syncs.push(()=>{const available=supportsSelectedDof(property);row.querySelector('input')!.disabled=!tuningEditable()||!available;row.style.opacity=available?'':'.42';});return row;
 }
 function updateMaterial(delta:Partial<ACInkMaterial>){
  if(draft){update(delta);return;}
  if(!materialEditable())return;
  host.change(world=>applyAppearance(world,materialWorld(world,delta)));
 }
 function previewMaterial(delta?:Partial<ACInkMaterial>){
  if(draft){preview(delta);return;}
  ballDelta=delta;syncBalls();
  const world=host.read(),keys=sharedId()?sharedConsumers():selectedInkKeys(),next=delta?materialWorld(world,delta):world;
  previewEditedPaint(world,next,keys);
 }
 function editNeutral(delta:Partial<ACGlowNeutralFilter>,previewing=false){
  if(draft){
   const next={...glowNeutral(),...delta};
   const patch={bwCutoff:next.cutoff,neutralBlackOnly:next.blackOnly,neutralNoGlow:next.exclude,glow:{...glow(),neutralFilter:next}};
   if(previewing)preview(patch);else update(patch);return;
  }
  if(sharedId()){
   const baseNeutral=glow().neutralFilter??{...glowNeutral(),cutoff:material().bwCutoff,blackOnly:material().neutralBlackOnly};
   const patch:InkFilterEdit={neutralFilter:{...baseNeutral,...delta}};
   if(delta.cutoff!==undefined)patch.bwCutoff=delta.cutoff;
   if(delta.blackOnly!==undefined)patch.neutralBlackOnly=delta.blackOnly;
   const world=host.read(),next=materialWorld(world,patch);
   if(previewing)previewEditedPaint(world,next,sharedConsumers());
   else host.change(world=>applyAppearance(world,materialWorld(world,patch)));
   return;
  }
  if(previewing){
   const world=host.read(),next=acEditNeutralWorld(world,origin,delta);
   previewEditedPaint(world,next,[...selectedInkKeys(),...neutralGlowKeys()]);
  }else host.change(world=>applyAppearance(world,acEditNeutralWorld(world,origin,delta)));
 }
 function registerMaterialRow(property:InkDof,row:SceneNumericRow,enabled:()=>boolean=()=>true){
  row.title='Ink material: edit the selected shared filter or unlocked component values.';
  syncs.push(()=>{const available=supportsSelectedDof(property);row.querySelector('input')!.disabled=!materialEditable()||!available||!enabled();row.style.opacity=available&&enabled()?'':'.42';});
  return row;
 }
 function materialSlider(property:Exclude<keyof ACInkMaterial,'neutralBlackOnly'|'edgeExcludeBW'|'edgeSaturationGapConditional'|'adaptiveContrastRestore'|'color'|'backgroundAutoColor'|'backgroundAutoExcludeNeutral'|'backgroundRawHue'|'backgroundHueCouple'|'textColorLimit'|'saturation'>,label:string,min:number,max:number,enabled:()=>boolean=()=>true){
  return registerMaterialRow(property,slider(label,min,max,()=>Math.round((material()[property]??.5)*100),n=>updateMaterial({[property]:n/100}),{
   step:1,format:n=>(min<0&&n>0?'+':'')+Math.round(n)+'%',mixed:()=>mixedMaterial(property),preview:n=>previewMaterial(n===undefined?undefined:{[property]:n/100}),
  }),enabled);
 }
 const deltaFor=(delta:GlowEdit,g=glow())=>typeof delta==='function'?delta(g):delta;
 const updateGlow=(delta:GlowEdit)=>{
  if(draft){update({glow:{...glow(),...deltaFor(delta)}});return;}
  if(!numericGlowEditable())return;
  host.change(world=>applyAppearance(world,editWorld(world,delta)));
 };
 const selectedGlowProfiles=()=>draft||sharedId()?[glow()]:selectedGlowKeys().map(profile);
 const selectedGlowDofProfiles=(dof?:GlowValueKey|GlowTuningKey)=>draft||sharedId()?[glow()]:selectedGlowKeys().filter(k=>!dof||supportsGlowDof(paintKeyParts(k)[1] as GlowLeaf,dof)).map(profile);
 const mixedGlow=<T>(read:(g:ReturnType<typeof profile>)=>T,dof?:GlowValueKey|GlowTuningKey)=>!draft&&!sharedId()&&selectedValueState(selectedGlowDofProfiles(dof).map(read)).mixed;
 function selectReadback(select:HTMLSelectElement,value:string,mixed:boolean){
  let option=select.querySelector<HTMLOptionElement>('option[data-mixed-value]');
  if(mixed){if(!option){option=new Option('Mixed','__mixed__');option.disabled=true;option.dataset.mixedValue='true';select.add(option,0);}select.value='__mixed__';}
  else{option?.remove();setDropdownValue(select,value);}
 }
 const previewEditedPaint=createACPaintPreview(candidate=>{if(host.previewAppearance)host.previewAppearance(candidate);else host.preview(candidate);},(world,next,keys)=>{
  const id=sharedId();
  return acEditedPaintVisible(world,next,origin,keys)||!!(libraryInkId(id)&&inkPresetConsumers(world,id).some(key=>{
   const target=key==='default'?undefined:JSON.parse(key) as Origin;
   const leaves=Object.entries(world.appearance?.imageColors?.[key]?.imageV2?.inkFilters?.components??{}).filter(([,b])=>inkBindingIds(b).includes(id)).map(([leaf])=>leaf as PaintLeaf);
   return acEditedPaintVisible(world,next,target,paintHierarchyKeys('ordinary',leaves));
  }));
 });
 function targetSelector(){
  const tree=document.createElement('div');tree.className='ac-paint-tree';tree.setAttribute('data-ui-paint-owner','');tree.setAttribute('role','group');tree.setAttribute('aria-label','Automatic appearance targets');body.append(tree);
  const sources=document.createElement('div'),targets=document.createElement('div');sources.className='ac-paint-sources';targets.className='ac-paint-targets';tree.append(sources,targets);
  function button(parent:HTMLElement,label:string,leaves:readonly PaintLeaf[],face:string){
   const b=document.createElement('button');b.type='button';b.className='ac-paint-node';
   const visual=document.createElement('span');visual.className='ac-paint-face';visual.textContent=face;b.append(visual);
   const keys=()=>paintHierarchyKeys('ordinary',leaves);
   const allActive=(k:PaintLeafKey[])=>k.length>0&&k.every(v=>paintCarrierActive(rule(),paintKeyParts(v)[1]));
   b.title=label+' · Click: toggle in selected coloring rule · Right-click: select editing target · Shift+right-click: toggle additional targets';
   b.onclick=()=>{
    cancelEdits();
    const k=keys();if(k.length)attempt(()=>host.change(world=>setPaintCarrierActive(world,origin,k,!allActive(k))));sync();
   };
   const edit=(additive=false)=>{
    cancelEdits();sharedEdit='';
    const k=keys();if(!draft&&k.length)attempt(()=>host.change(world=>togglePaintCarrierEditing(world,origin,k,additive)));sync();
   };
   b.oncontextmenu=e=>{e.preventDefault();e.stopPropagation();edit(e.shiftKey);};
   b.onkeydown=e=>{if(e.key==='F10'&&e.shiftKey){e.preventDefault();edit();}};
   syncs.push(()=>{
    const k=keys(),a=k.map(v=>paintCarrierActive(rule(),paintKeyParts(v)[1])),l=k.map(v=>!paintCarrierLocked(rule(),paintKeyParts(v)[1]));
    const state=(v:boolean[])=>v.length>0&&v.every(Boolean)?'all':v.some(Boolean)?'some':'none';
    b.dataset.activation=state(a);b.dataset.editing=state(l);
    b.setAttribute('aria-pressed',state(a)==='all'?'true':state(a)==='some'?'mixed':'false');
    b.setAttribute('aria-label',label+', '+state(a)+' active, '+state(l)+' editable');b.disabled=!!draft||!k.length;
    const world=host.read(),currentRule=world.appearance?.imageColors?.[key],paint=origin?locate(world,origin)?.textAppearance:world.appearance?.text;
    const effective=keys().some(k=>paintCarrierActive(currentRule,paintKeyParts(k)[1]))?'ordinary':undefined;
    const ink=paintSelectorInk(paint?.palette,effective);
    if(b.style.getPropertyValue('--ac-preview-ink')!==ink)b.style.setProperty('--ac-preview-ink',ink);
    b.dataset.effectiveSource=effective??'none';
   });
   parent.append(b);return b;
  }
  const carrier=(id:typeof PAINT_CARRIERS[number]['id'])=>PAINT_CARRIERS.find(group=>group.id===id)!;
  const all=availableCarrierLeaves.filter(leaf=>!isNativePaintLeaf(leaf));
  button(sources,'AC',all,'AC');
  button(targets,carrier('text').label,carrier('text').leaves,'T');
  button(targets,carrier('textContour').label,carrier('textContour').leaves,'T').classList.add('ac-paint-text-contour');
  button(targets,carrier('windowContours').label,carrier('windowContours').leaves,'').classList.add('ac-paint-contour');
  button(targets,carrier('backgrounds').label,carrier('backgrounds').leaves,'').classList.add('ac-paint-background');
  button(targets,carrier('buttonContours').label,carrier('buttonContours').leaves,'').classList.add('ac-paint-button-contour');
  button(targets,carrier('buttonSurfaces').label,carrier('buttonSurfaces').leaves,'').classList.add('ac-paint-button');
  button(targets,carrier('checkboxFill').label,carrier('checkboxFill').leaves,'▣');
  const world=document.createElement('div');world.className='ac-paint-world';targets.append(world);
  button(world,carrier('nodes').label,carrier('nodes').leaves,'').classList.add('ac-paint-circle');
  button(world,carrier('binder').label,carrier('binder').leaves,'').classList.add('ac-paint-binder');
  if(!origin){button(targets,carrier('mouseTrail').label,carrier('mouseTrail').leaves,'∿');button(targets,carrier('ripple').label,carrier('ripple').leaves,'◎');}
 }
 /** Compact source ownership controls; every filter uses the existing DOFs. */
 function filterSelector(){
  const editRow=document.createElement('label'),edit=document.createElement('select'),add=document.createElement('button'),name=document.createElement('input'),remove=document.createElement('button');
  edit.setAttribute('aria-label','Edit shared filter');add.type='button';add.textContent='+';add.setAttribute('aria-label','Create shared filter');
  name.type='text';name.maxLength=100;name.placeholder='Filter name';name.setAttribute('aria-label','Shared filter name');
  remove.type='button';remove.textContent='−';remove.title='Delete unused shared preset';
  editRow.append('Edit filter',dropdown(edit),add,name,remove);body.append(editRow);
  const inputRow=document.createElement('label'),input=document.createElement('select');
  input.setAttribute('aria-label','Filter assignment for unlocked components');inputRow.append('Assign filter',dropdown(input));body.append(inputRow);
  let optionKey='',shownName='';
  const captureLeaves=(keys:readonly PaintLeafKey[])=>[...new Set(keys.map(k=>paintKeyParts(k)[1]))];
  // One response can contain an ink and a glow leaf: their DOFs are disjoint.
  const canCapture=(leaves:readonly PaintLeaf[])=>selectedPaintCarrierGroups(leaves).length<=1&&leaves.filter(isInkLeaf).length<=1&&leaves.filter(leaf=>!isInkLeaf(leaf)).length<=1;
  edit.onchange=()=>{cancelEdits();sharedEdit=edit.value;sync();};
  add.onclick=event=>attempt(()=>{
   cancelEdits();let id='';
   host.change(world=>{
    const settings=resolvedInkSettings(world,world.appearance?.imageColors?.[key]?.imageV2),keys=selectedCarrierKeys();
    const leaves=captureLeaves(keys);
    const config=!event.shiftKey&&canCapture(leaves)?Object.assign({},...leaves.map(leaf=>{
     const route=motifMapped(settings,leaf)?'motif':'ordinary';
     return isInkLeaf(leaf)?captureInkResponse(settings,route,leaf):captureGlowResponse(settings,route,leaf);
    })):{};
    const created=createLibraryInkPreset(world,config);
    id=created.id;applyAppearance(world,created.world);
   });
   sharedEdit=id;sync();name.focus();name.select();
  });
  remove.onclick=()=>attempt(()=>{const id=sharedId();if(!libraryInkId(id))return;cancelEdits();host.change(world=>applyAppearance(world,deleteLibraryInkPreset(world,id)));sharedEdit='';sync();});
  name.onchange=()=>attempt(()=>{
   const id=sharedId();if(!id)return;
   cancelEdits();host.change(world=>applyAppearance(world,acEditSharedInkFilterWorld(world,origin,id,{},name.value)));sync();
  });
  input.onchange=()=>attempt(()=>{
   const id=input.value;if(!id)return;
   cancelEdits();
   host.change(world=>applyAppearance(world,acAssignInkFilterWorld(world,origin,selectedCarrierKeys(),id==='legacy'?null:id==='original'?undefined:id)));sync();
  });
  syncs.push(()=>{
   const profiles=filters(),entries=Object.entries(profiles?.shared??{}),signature=JSON.stringify(entries.map(([id,f])=>[id,f.name]));
   if(signature!==optionKey||!edit.options.length){
    optionKey=signature;
    edit.replaceChildren(new Option('Local components',''),...entries.map(([id,f])=>new Option(f.name,id)));
    const mixed=new Option('Multiple / mixed / no target','');mixed.disabled=true;
    input.replaceChildren(mixed,new Option('Original','original'),new Option('Legacy (previous settings)','legacy'),...entries.map(([id,f])=>new Option(f.name,id)));
   }
   const id=sharedId();setDropdownValue(edit,id);
   const nextName=id?profiles?.shared[id]?.name??'':'';
   if(shownName!==nextName||document.activeElement!==name)name.value=nextName;
   shownName=nextName;name.hidden=!id;name.disabled=!!draft;
   remove.hidden=!libraryInkId(id);remove.disabled=!!draft||!id||inkPresetConsumers(host.read(),id).length>0;
   edit.disabled=!!draft||!rule()?.imageV2;
   const keys=selectedCarrierKeys(),leaves=captureLeaves(keys),capturable=canCapture(leaves);
   add.disabled=edit.disabled||!capturable;
   add.title=!capturable?'Select one carrier response to save its configuration':leaves.length?'Save selected carrier configuration; Shift-click creates an empty filter':'Create an empty shared filter';
   const bindings=keys.map(k=>profiles?.components[paintKeyParts(k)[1]]);
   const values=bindings.map(binding=>{const ids=inkBindingIds(binding);return !binding?'legacy':ids.length===1?ids[0]:ids.length?'':'original';});
   const ids=[...new Set(bindings.flatMap(inkBindingIds))];
   const coupled=ids.map(id=>profiles?.shared[id]?.name??id).join(', ');
   input.title=(coupled?'Coupled: '+coupled+'. ':'')+'Assign only the DOFs saved in the selected filter; other assignments remain.';
   setDropdownValue(input,values.length&&values.every(v=>v===values[0])?values[0]:'');
   input.disabled=!!draft||!rule()?.imageV2||!keys.length;
  });
 }
 const previewGlow=(delta?:GlowEdit)=>{
  ballDelta=delta?{glow:{...glow(),...deltaFor(delta)}}:undefined;syncBalls();
  if(draft)return;
  const world=host.read();
  const keys=sharedId()?sharedConsumers():selectedGlowKeys(),next=delta&&numericGlowEditable()?editWorld(world,delta):world;
  previewEditedPaint(world,next,keys);
 };
 // Edge appearance is independent from glyph shape and from core/halo gain.
 const updateEdge=(delta:Partial<UiEmissionSettings>)=>{
  host.change(world=>{
   const settings={...current(),...delta};
   applyAppearance(world,glowWorld(world,settings));
  });
 };
 function colorLimitPicker(label:string,read:()=>ACGlowColorLimit,write:(limit:ACGlowColorLimit)=>void,previewLimit:(limit?:ACGlowColorLimit)=>void,unavailable:()=>boolean,mixed?:()=>boolean){
  const row=checkbox(label,()=>read().enabled,enabled=>write({...read(),enabled}),unavailable,mixed);
  const colorLimitPad=document.createElement('button'),colorLimitPoint=document.createElement('span'),colorLimitValues=document.createElement('output');
  colorLimitPad.type='button';
  colorLimitPad.className='ac-glow-limit-pad';
  colorLimitPad.setAttribute('data-ui-paint-owner','');
  colorLimitPoint.className='ac-glow-limit-point';
  colorLimitPad.append(colorLimitPoint);
  const colorLimitControls=document.createElement('div');
  colorLimitControls.className='ac-glow-limit-controls';
  colorLimitControls.append(colorLimitPad,colorLimitValues);
  body.append(colorLimitControls);
  let drag:{pointerId:number;bounds:DOMRect}|undefined;
  let pendingColorLimit:ACGlowColorLimit|undefined,previewFrame:number|undefined;
  const drawColorLimit=(limit:ACGlowColorLimit)=>{
   colorLimitPoint.style.left=limit.saturation*100+'%';
   colorLimitPoint.style.top=(1-limit.brightness)*100+'%';
   const label=`Saturation ${Math.round(limit.saturation*100)}% · Brightness ${Math.round(limit.brightness*100)}%`;
   colorLimitValues.textContent=label;
   colorLimitPad.setAttribute('aria-label',label+'. Use left/right for saturation and up/down for brightness.');
  };
  const unit=(value:number)=>Math.round(Math.max(0,Math.min(1,value))*100)/100;
  const updateLimitPoint=(event:PointerEvent)=>{
   const rect=drag!.bounds;
   const next={enabled:true,saturation:unit((event.clientX-rect.left)/rect.width),brightness:unit(1-(event.clientY-rect.top)/rect.height)};
   if(sameValue(pendingColorLimit,next))return;
   pendingColorLimit=next;
   drawColorLimit(next);
   if(previewFrame===undefined)previewFrame=requestAnimationFrame(()=>{
    previewFrame=undefined;
    if(pendingColorLimit)previewLimit(pendingColorLimit);
   });
  };
  const finish=()=>{
   if(!drag)return;
   const {pointerId}=drag;
   const limit=pendingColorLimit;
   drag=undefined;
   if(colorLimitPad.hasPointerCapture(pointerId))colorLimitPad.releasePointerCapture(pointerId);
   if(previewFrame!==undefined)cancelAnimationFrame(previewFrame);
   previewFrame=undefined;pendingColorLimit=undefined;
   if(limit)previewLimit();
   drawColorLimit(read());
   return limit;
  };
  subscriptions.push(()=>{finish();});
  colorLimitPad.onpointerdown=event=>{
   if(event.button!==0||colorLimitPad.disabled||drag)return;
   event.preventDefault();
   claimUIPress(event.pointerId,event.pointerType,event.buttons);
   colorLimitPad.focus({preventScroll:true});
   const bounds=colorLimitPad.getBoundingClientRect();
   if(!bounds.width||!bounds.height)return;
   colorLimitPad.setPointerCapture(event.pointerId);
   drag={pointerId:event.pointerId,bounds};
   updateLimitPoint(event);
  };
  colorLimitPad.ondragstart=event=>event.preventDefault();
  colorLimitPad.onpointermove=event=>{if(drag?.pointerId===event.pointerId)updateLimitPoint(event);};
  colorLimitPad.onpointerup=event=>{
   if(drag?.pointerId!==event.pointerId)return;
   updateLimitPoint(event);
   const colorLimit=finish();
   if(colorLimit&&!colorLimitPad.disabled)attempt(()=>write(colorLimit));
  };
  const cancelDrag=(event:PointerEvent)=>{if(drag?.pointerId===event.pointerId)finish();};
  colorLimitPad.onlostpointercapture=cancelDrag;
  colorLimitPad.onpointercancel=cancelDrag;
  colorLimitPad.onkeydown=event=>{
   if(event.key==='Escape'&&pendingColorLimit){event.preventDefault();finish();return;}
   const directions:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]};
   const change=directions[event.key];
   if(!change||colorLimitPad.disabled)return;
   event.preventDefault();
   const limit=read(),step=event.shiftKey ? .1 : .01;
   attempt(()=>write({...limit,saturation:unit(limit.saturation+step*change[0]),brightness:unit(limit.brightness+step*change[1])}));
  };
  syncs.push(()=>{
   const limit=read();
   colorLimitControls.hidden=!limit.enabled;
   colorLimitPad.disabled=unavailable();
   if(pendingColorLimit&&(colorLimitPad.disabled||!limit.enabled))finish();
   drawColorLimit(pendingColorLimit??limit);
  });
  return [row,colorLimitControls] as const;
 }
 const textColorKeys=()=>selectedInkKeys().filter(k=>paintKeyParts(k)[1]==='text');
 const textColorMaterial=()=>draft||sharedId()?material():acReadMaterial(host.read(),origin,textColorKeys());
 const textColorLimitWorld=(world:World,textColorLimit:ACGlowColorLimit)=>sharedId()?materialWorld(world,{textColorLimit}):acEditMaterialWorld(world,origin,textColorKeys(),{textColorLimit});
 const addTextColorLimit=()=>colorLimitPicker('Limit text color',()=>textColorMaterial().textColorLimit??DEFAULT_GLOW_COLOR_LIMIT,
  textColorLimit=>host.change(world=>applyAppearance(world,textColorLimitWorld(world,textColorLimit))),
  limit=>{
   const world=host.read();
   previewEditedPaint(world,limit?textColorLimitWorld(world,limit):world,sharedId()?sharedConsumers():textColorKeys());
  },()=>!!draft||(sharedId()?!(supportsSelectedDof('textColorLimit')||sharedConsumers().some(k=>paintKeyParts(k)[1]==='text')):!textColorKeys().length));
 const sliderTextColorKeys=()=>['ordinary:sliderText'] as const;
 const sliderTextColorMaterial=()=>acReadMaterial(host.read(),origin,sliderTextColorKeys());
 const sliderTextColorLimitWorld=(world:World,limit:ACGlowColorLimit)=>acEditMaterialWorld(world,origin,sliderTextColorKeys(),{textColorLimit:limit},true);
 const [sliderTextColorLimitRow,sliderTextColorLimitControls]=colorLimitPicker('Limit slider text color',()=>sliderTextColorMaterial().textColorLimit??DEFAULT_GLOW_COLOR_LIMIT,
  limit=>host.change(world=>applyAppearance(world,sliderTextColorLimitWorld(world,limit))),
  limit=>{const world=host.read();previewEditedPaint(world,limit?sliderTextColorLimitWorld(world,limit):world,sliderTextColorKeys());},
  ()=>!!draft||!!sharedId()||!supportsInkDof('sliderText','textColorLimit'));
 syncs.push(()=>{const visible=section==='ac'&&textColorKeys().length>0;sliderTextColorLimitRow.hidden=!visible;sliderTextColorLimitControls.hidden=!visible||!(sliderTextColorMaterial().textColorLimit??DEFAULT_GLOW_COLOR_LIMIT).enabled;});
 if(section==='text'){
 addTextColorLimit();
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
 const colorRow=document.createElement('label'),colorInput=document.createElement('input'),sourceButton=document.createElement('button');
 colorInput.type='color';colorInput.setAttribute('aria-label','Carrier color');
 sourceButton.type='button';sourceButton.textContent='Source';sourceButton.title='Use the image or backdrop colors again.';sourceButton.setAttribute('aria-label','Use image or backdrop color');
 const resetButton=document.createElement('button');resetButton.type='button';resetButton.textContent='Reset DOFs';resetButton.title='Restore the default response of all underlined carriers, keeping their chosen colors.';
 resetButton.onclick=()=>attempt(()=>{cancelEdits();host.change(world=>applyAppearance(world,acResetCarrierResponses(world,origin)));sync();});
 const autoColorControl=document.createElement('span'),autoColorInput=document.createElement('input');
 autoColorInput.type='checkbox';autoColorInput.setAttribute('aria-label','Auto background color');
 autoColorControl.append('Auto ',autoColorInput);
 autoColorInput.onchange=()=>attempt(()=>{cancelEdits();updateMaterial({backgroundAutoColor:autoColorInput.checked});sync();});
 const excludeNeutralControl=document.createElement('span'),excludeNeutralInput=document.createElement('input');
 excludeNeutralInput.type='checkbox';excludeNeutralInput.setAttribute('aria-label','Exclude white-black spectrum from Auto background color');
 excludeNeutralControl.append('◐ ',excludeNeutralInput);
 excludeNeutralInput.onchange=()=>attempt(()=>{cancelEdits();updateMaterial({backgroundAutoExcludeNeutral:excludeNeutralInput.checked});sync();});
 colorRow.append('Color',colorInput,autoColorControl,excludeNeutralControl,sourceButton,resetButton);body.append(colorRow);
 const rawHueRow=document.createElement('label'),rawHueInput=document.createElement('input');
 rawHueInput.type='checkbox';rawHueInput.setAttribute('aria-label','Background raw hue');
 rawHueRow.append('Raw hue',rawHueInput);rawHueRow.title='Use only the selected hue at 100% saturation and brightness, before other material settings.';
 rawHueInput.onchange=()=>attempt(()=>{cancelEdits();updateMaterial({backgroundRawHue:rawHueInput.checked});sync();});
 body.append(rawHueRow);
 const pickerAutoState=()=>selectedValueState(materialValues('backgroundAutoColor').map(Boolean));
 const nativeContourColor=()=>{
  const keys=selectedCarrierKeys(),palette=host.read().appearance?.text?.palette;
  if(!keys.length||!keys.every(key=>key.endsWith(':border')||key.endsWith(':borderGlow'))||!windowContourUsesNativeShadow(palette,true))return;
  const profile=effectiveMotifGlow(palette,'borderGlow');
  const rgb=profile&&nativeWindowContourColor(palette,profile);
  return rgb?paletteHex(rgb.map(v=>v*255)):undefined;
 };
 const readPickerColor=()=>{
  const inherited=nativeContourColor();if(inherited)return inherited;
  const manual=selectedValueState(materialValues('color')).value;
  const auto=pickerAutoState();
  const palette=host.read().appearance?.text?.palette;
  const value=backgroundMaterialColor(palette,{color:typeof manual==='string'?manual:null,backgroundAutoColor:!!auto.value,backgroundAutoExcludeNeutral:!!selectedValueState(materialValues('backgroundAutoExcludeNeutral').map(Boolean)).value,bwCutoff:material().bwCutoff,backgroundRawHue:!!selectedValueState(materialValues('backgroundRawHue').map(Boolean)).value});
  return typeof value==='string'?value:'#ffffff';
 };
 const colorDelta=(value:string)=>carrierPickerColorEdit(value,materialValues('backgroundAutoColor').some(Boolean));
 const colorSession=bindColorSession(colorInput,{
  read:readPickerColor,
  preview:value=>{if(nativeContourColor())return;previewMaterial(colorDelta(value));syncColor();},
  commit:value=>attempt(()=>{if(!nativeContourColor())updateMaterial(colorDelta(value));previewMaterial();syncColor();}),
  cancel:()=>{previewMaterial();syncColor();},
 });
 sourceButton.onclick=()=>attempt(()=>{cancelEdits();updateMaterial({color:null});sync();});
 function syncColor(){
  const state=selectedValueState(materialValues('color'));
  colorSession.sync(readPickerColor());
  if(!colorSession.editing)colorInput.value=colorSession.value;
  const colorAvailable=supportsSelectedDof('color');
  const autoAvailable=!draft&&materialEditable()&&supportsSelectedDof('backgroundAutoColor');
  const auto=pickerAutoState(),previewingManual=colorSession.editing;
  autoColorControl.hidden=!autoAvailable;
  autoColorInput.checked=!!auto.value&&!auto.mixed&&!previewingManual;autoColorInput.indeterminate=auto.mixed&&!previewingManual;
  autoColorInput.disabled=!autoAvailable;autoColorInput.setAttribute('aria-checked',autoColorInput.indeterminate?'mixed':String(autoColorInput.checked));
  const autoActive=autoAvailable&&(!!auto.value||auto.mixed)&&!previewingManual;
  const exclude=selectedValueState(materialValues('backgroundAutoExcludeNeutral').map(Boolean));
  excludeNeutralControl.hidden=!autoAvailable;excludeNeutralInput.disabled=!!draft||!materialEditable()||!autoAvailable;
  excludeNeutralInput.checked=!!exclude.value&&!exclude.mixed;excludeNeutralInput.indeterminate=exclude.mixed;
  excludeNeutralInput.setAttribute('aria-checked',exclude.mixed?'mixed':String(excludeNeutralInput.checked));
  const rawHue=selectedValueState(materialValues('backgroundRawHue').map(Boolean));
  rawHueRow.hidden=!autoAvailable;rawHueInput.disabled=!autoAvailable;
  rawHueInput.checked=!!rawHue.value&&!rawHue.mixed;rawHueInput.indeterminate=rawHue.mixed;
  rawHueInput.setAttribute('aria-checked',rawHue.mixed?'mixed':String(rawHueInput.checked));
  colorInput.disabled=!nativeContourColor()&&(!!draft||!materialEditable()||!colorAvailable);colorRow.style.opacity=colorAvailable?'':'.42';
  sourceButton.textContent=!autoActive&&!state.mixed&&state.value===null?'Source ✓':'Source';
  sourceButton.disabled=!!draft||!materialEditable()||!colorAvailable||autoActive||state.value===null&&!state.mixed;
  resetButton.disabled=!!draft||!!sharedId()||!selectedCarrierKeys().length;
  colorRow.title=nativeContourColor()?'Native WC glow color inherited from WB, including glow source and hue offset.':autoActive?(exclude.value?'Background-derived color outside the B/W cutoff; uses your manual color if none qualifies. Adjusting it switches to manual.':'Background-derived color; adjusting it switches to manual.'):state.mixed?'Selected carriers have different colors; choosing a color applies it to all unlocked carriers.':state.value?'Custom carrier color.':'Using image/backdrop colors.';
 }
 syncs.push(syncColor);
 const paleRow=materialSlider('paleAmount','Pale %',0,99);
 balls.add(paleRow,'Pale %',()=>[{paleAmount:0},{paleAmount:.99}]);
 const backgroundRow=slider(...sceneSliderArgs(acBackgroundBrightnessBinding(()=>current().backgroundBrightness,{commit:update,preview},!origin)));
 syncs.push(()=>{backgroundRow.querySelector('input')!.disabled=!draft&&(!active()||!!sharedId());});
 const saturationRow=registerMaterialRow('saturation',slider(...sceneSliderArgs(acSaturationBinding(()=>material().saturation,{commit:updateMaterial,preview:previewMaterial,mixed:()=>mixedMaterial('saturation')},!origin))));
 const brightnessRow=tuningSlider('brightness');
 const transparencyRow=tuningSlider('transparency');
 const sourceRow=document.createElement('label'),sourceMode=document.createElement('select');
 sourceMode.add(new Option('RGB','rgb'));sourceMode.add(new Option('Raw hue','hue'));sourceMode.add(new Option('Hue shift','hueShift'));
 sourceRow.append('Glow source',dropdown(sourceMode));body.append(sourceRow);
 sourceMode.title='Raw hue removes the shared white component. Hue shift rotates the existing hue without changing saturation or peak brightness. Neutral colors remain neutral.';
 sourceMode.onchange=()=>attempt(()=>updateGlow({sourceMode:sourceMode.value==='hueShift'?'hueShift':sourceMode.value==='hue'?'hue':'rgb'}));
 syncs.push(()=>{const values=selectedGlowDofProfiles('sourceMode').map(g=>g.sourceMode??'rgb'),state=selectedValueState(values),available=supportsSelectedDof('sourceMode');selectReadback(sourceMode,state.value??glow().sourceMode??'rgb',state.mixed);sourceMode.disabled=!numericGlowEditable()||!available;sourceRow.style.opacity=available?'':'.42';});
 const glowRawHueRow=slider('Raw hue %',0,100,()=>Math.round((glow().rawHueStrength??AC_RAW_HUE_STRENGTH.initial)*100),n=>updateGlow({rawHueStrength:n/100}),{
  step:1,format:n=>Math.round(n)+'%',mixed:()=>mixedGlow(g=>g.rawHueStrength??AC_RAW_HUE_STRENGTH.initial,'rawHueStrength'),preview:n=>previewGlow(n===undefined?undefined:{rawHueStrength:n/100}),
 });
 syncs.push(()=>{
  const profiles=selectedGlowDofProfiles('sourceMode'),usesRawHue=profiles.some(g=>g.sourceMode==='hue'),available=supportsSelectedDof('rawHueStrength');
  glowRawHueRow.style.display=usesRawHue?'':'none';glowRawHueRow.style.opacity=available?'':'.42';
  glowRawHueRow.querySelector('input')!.disabled=!numericGlowEditable()||!available||!profiles.some(g=>acTextEmissionEnabled(g)||acTextureGlowEnabled(g));
 });
 const smoothingToggle=checkbox('Smooth glyph colors',()=>glyphSmoothing().enabled,on=>setGlyphSmoothing(on),()=>!!draft);
 const smoothingRow=slider('Smoothing %',0,99,()=>glyphSmoothing().amount,n=>setGlyphSmoothing(glyphSmoothing().enabled,n),{format:n=>Math.round(n)+'%',preview:previewGlyphSmoothing});
 syncs.push(()=>{smoothingRow.querySelector('input')!.disabled=!!draft||!glyphSmoothing().enabled;});
 subscriptions.push(subscribeGlyphSmoothing(sync));
 const bwRow=slider('b/w %',0,100,()=>Math.round(neutralCutoff()*100),n=>editNeutral({cutoff:n/100}),{
  step:1,format:n=>Math.round(n)+'%',mixed:()=>selectedValueState(neutralCutoffValues()).mixed,preview:n=>{
   if(n!==undefined)editNeutral({cutoff:n/100},true);
   else if(draft)preview();else {const world=host.read();previewEditedPaint(world,world,[]);}
  },
 });
 bwRow.title='Minimum brightness and relative saturation for unlocked ink and supported emission profiles. 0% disables neutralization; Auto background ◐ uses '+Math.round(BACKGROUND_AUTO_BW_DEFAULT*100)+'% when the cutoff is zero.';
 syncs.push(()=>{const available=supportsSelectedNeutralDof();bwRow.querySelector('input')!.disabled=!neutralEditable()||!available;bwRow.style.opacity=available?'':'.42';});
 const hueShiftRow=slider('Hue shift %',AC_HUE_SHIFT.min*100,AC_HUE_SHIFT.max*100,()=>Math.round((glow().hueShift??AC_HUE_SHIFT.initial)*100),n=>updateGlow({hueShift:n/100}),{
  step:1,format:n=>(glow().hueShiftReverse?'−':'+')+Math.round(n)+'%',mixed:()=>mixedGlow(g=>g.hueShift??AC_HUE_SHIFT.initial,'hueShift'),preview:n=>previewGlow(n===undefined?undefined:{hueShift:n/100}),
 });
 const hueShiftInput=hueShiftRow.querySelector('input')!,hueShiftLabel=document.createElement('span'),hueShiftSign=document.createElement('button');
 hueShiftLabel.style.cssText='display:inline-flex;align-items:center;gap:3px;white-space:nowrap';
 hueShiftSign.type='button';hueShiftSign.setAttribute('aria-label','Reverse hue shift');
 hueShiftSign.style.cssText='padding:0 4px;min-width:0;line-height:1.2;font:inherit;border:1px solid currentColor;border-radius:3px;background:transparent;color:inherit;cursor:pointer';
 hueShiftSign.onclick=event=>{event.preventDefault();hueShiftRow.cancelValueEdit();attempt(()=>updateGlow({hueShiftReverse:mixedGlow(g=>!!g.hueShiftReverse,'hueShiftReverse')?false:!glow().hueShiftReverse}));};
 hueShiftLabel.append('Hue shift ',hueShiftSign);hueShiftRow.firstChild!.replaceWith(hueShiftLabel);
 syncs.push(()=>{
  const g=glow(),usesHueShift=selectedGlowDofProfiles('sourceMode').some(v=>v.sourceMode==='hueShift'),emissionEnabled=selectedGlowDofProfiles('textEmissionEnabled').some(acTextEmissionEnabled),available=supportsSelectedDof('hueShift')&&supportsSelectedDof('hueShiftReverse'),disabled=!numericGlowEditable()||!emissionEnabled||!available,reverseMixed=mixedGlow(v=>!!v.hueShiftReverse,'hueShift');
  hueShiftRow.style.display=usesHueShift?'':'none';hueShiftRow.style.opacity=available?'':'.42';
  hueShiftInput.disabled=hueShiftSign.disabled=disabled;
  hueShiftSign.textContent=reverseMixed?'±':g.hueShiftReverse?'−':'+';hueShiftSign.title=reverseMixed?'Mixed hue-shift direction':'Reverse hue shift';
  hueShiftSign.setAttribute('aria-pressed',reverseMixed?'mixed':String(!!g.hueShiftReverse));
 });
 const textEmissionRow=checkbox('Text emission',()=>acTextEmissionEnabled(glow()),on=>updateGlow({textEmissionEnabled:on}),()=>!numericGlowEditable()||!supportsSelectedDof('textEmissionEnabled'),()=>mixedGlow(g=>acTextEmissionEnabled(g),'textEmissionEnabled'));
 const textureGlowRow=checkbox('Texture glow',()=>{const values=selectedGlowDofProfiles('textureGlowEnabled').map(acTextureGlowEnabled);return values.length>0&&values.every(Boolean);},on=>updateGlow({textureGlowEnabled:on}),()=>!numericGlowEditable()||!supportsSelectedDof('textureGlowEnabled'),()=>mixedGlow(g=>acTextureGlowEnabled(g),'textureGlowEnabled'));
 const textureIntensityRow=document.createElement('label'),textureIntensityToggle=document.createElement('input');
 textureIntensityToggle.type='checkbox';textureIntensityRow.append('Couple texture intensity',textureIntensityToggle);body.append(textureIntensityRow);
 textureIntensityRow.title='Allow proportional and uniform glow intensity to affect texture glow.';
 textureIntensityToggle.onchange=()=>attempt(()=>updateGlow({patternIntensityCoupled:textureIntensityToggle.checked}));
 syncs.push(()=>{
  const values=selectedGlowDofProfiles('patternIntensityCoupled').map(v=>v.patternIntensityCoupled===true),state=selectedValueState(values);
  textureIntensityRow.style.display=selectedGlowDofProfiles('textureGlowEnabled').some(acTextureGlowEnabled)?'':'none';
  textureIntensityToggle.checked=state.mixed?false:values.length>0&&values[0];textureIntensityToggle.indeterminate=state.mixed;textureIntensityToggle.setAttribute('aria-checked',state.mixed?'mixed':String(textureIntensityToggle.checked));const available=supportsSelectedDof('patternIntensityCoupled');textureIntensityToggle.disabled=!numericGlowEditable()||!available;textureIntensityRow.style.opacity=available?'':'.42';
 });
 const backendRow=document.createElement('label'),backend=document.createElement('select');
 backend.add(new Option('Cached separate fields (approximation)','separate'));
 backend.add(new Option('Cached joint emission (refresh at rest)','joint'));
 backendRow.append('Propagation',dropdown(backend));body.append(backendRow);
 backend.onchange=()=>attempt(()=>updateGlow({propagation:backend.value==='separate'?'separate':'joint'}));
 syncs.push(()=>{const values=selectedGlowProfiles().map(g=>g.propagation??'joint'),state=selectedValueState(values),available=supportsSelectedDof('textEmissionEnabled');selectReadback(backend,state.value??glow().propagation??'joint',state.mixed);backend.disabled=!!draft||!editable()||!available||!selectedGlowDofProfiles('textEmissionEnabled').some(acTextEmissionEnabled);backendRow.style.opacity=available?'':'.42';});
 // A single visible control with two independently stored values.
 // Preserve the original slider positions and increments, not just endpoints.
 const uniformMode=()=>sliderModes.intensity==='uniform';
 const intensityIndex=syncs.length;
 const {binding:intensityBinding,domain:intensity,delta:intensityDelta}=acIntensityBinding(()=>sliderModes.intensity,glow,{
  commit:updateGlow,preview:previewGlow,profiles:()=>selectedGlowDofProfiles(uniformMode()?'uniform':'stops')
 },!origin);
 const intensityMax=()=>intensity().max;
 const intensityRow=slider(...sceneSliderArgs(intensityBinding));
 const intensityInput=intensityRow.querySelector('input')!;
 const modeLabel=document.createElement('span');
 modeLabel.style.cssText='display:inline-flex;align-items:center;gap:3px;white-space:nowrap';
 const modes=([['×',false,'Proportional intensity'],['-',true,'Uniform intensity']] as const).map(([symbol,uniform,title])=>{
  const button=document.createElement('button');
  button.type='button';button.textContent=symbol;button.title=title;button.setAttribute('aria-label',title);
  button.style.cssText='padding:0 4px;min-width:0;line-height:1.2;font:inherit;border:1px solid transparent;border-radius:3px;background:transparent;color:inherit;cursor:pointer';
  button.onclick=event=>{event.preventDefault();if(uniformMode()===uniform)return;intensityRow.cancelValueEdit();sliderModes.intensity=uniform?'uniform':'proportional';syncs[intensityIndex]();syncIntensityMode();syncBalls();};
  modeLabel.append(button);
  return {button,uniform};
 });
 balls.add(intensityRow,'Intensity',()=>[{glow:intensityDelta(intensity().min)},{glow:intensityDelta(intensityMax())}],modeLabel);
 function syncIntensityMode(){
  const available=supportsSelectedDof(uniformMode()?'uniform':'stops');intensityInput.disabled=!numericGlowEditable()||!available;intensityRow.style.opacity=available?'':'.42';
  intensityInput.setAttribute('aria-label',uniformMode()?'Uniform intensity':'Proportional intensity');
  for(const {button,uniform} of modes){
   const selected=uniformMode()===uniform,available=supportsSelectedDof(uniform?'uniform':'stops');
   button.disabled=!numericGlowEditable()||!available;
   button.style.opacity=!available?'.42':selected?'1':'.5';
   button.style.borderColor=selected?'currentColor':'transparent';
   button.style.fontWeight=selected?'bold':'normal';
   button.style.background=selected?'color-mix(in srgb, currentColor 15%, transparent)':'transparent';
  }
 }
 syncs.push(syncIntensityMode);
 const spreadValues=()=>{
  const targets:(GlowLeafKey|undefined)[]=draft||sharedId()?[undefined]:selectedGlowKeys();
  return targets.flatMap(k=>acSpreadValues(k?profile(k):glow(),sliderModes.spread,!k||supportsGlowDof(paintKeyParts(k)[1] as GlowLeaf,'textureSpread')));
 };
 const {binding:spreadBinding,effectiveTarget:effectiveSpreadTarget}=acSpreadBinding(()=>sliderModes.spread,glow,spreadValues,{commit:updateGlow,preview:previewGlow},!origin);
 const spreadSelectionTarget=()=>{const targets=selectedGlowProfiles().map(effectiveSpreadTarget);return targets.length&&targets.every(t=>t===targets[0])?targets[0]:targets.length?'both':effectiveSpreadTarget();};
  const spreadSupported=()=>{const target=spreadSelectionTarget();return target==='both'?supportsSelectedDof('spread')&&supportsSelectedDof('textureSpread'):supportsSelectedDof(target==='texture'?'textureSpread':'spread');};
 const spreadRow=slider(...sceneSliderArgs(spreadBinding));
 const spreadInput=spreadRow.querySelector('input')!,spreadModes=document.createElement('span');
 spreadModes.style.cssText='display:inline-flex;align-items:center;gap:3px;white-space:nowrap';
 const spreadButtons=(['emission','texture'] as const).map(target=>{
  const button=document.createElement('button');button.type='button';button.textContent=target==='emission'?'E':'T';
  button.title=target==='emission'?'Edit emission field':'Edit texture field';button.setAttribute('aria-label',button.title);
  button.style.cssText='padding:0 4px;min-width:0;line-height:1.2;font:inherit;border:1px solid transparent;border-radius:3px;background:transparent;color:inherit;cursor:pointer';
  button.onclick=event=>{event.preventDefault();spreadRow.cancelValueEdit();const selected=spreadSelectionTarget();sliderModes.spread=selected==='both'?(target==='emission'?'texture':'emission'):selected===target?target:'both';sync();};
  spreadModes.append(button);return {button,target};
 });
 // Existing ball icons illustrate emission, not a wallpaper texture.
 balls.add(spreadRow,'Glow spread (px)',()=>[{glow:{spread:0}},{glow:{spread:AC_GLOW_MAX_SPREAD}}],spreadModes);
 function syncSpreadTarget(){
  const text=selectedGlowDofProfiles('textEmissionEnabled').some(acTextEmissionEnabled),texture=selectedGlowDofProfiles('textureGlowEnabled').some(acTextureGlowEnabled),target=spreadSelectionTarget(),available=spreadSupported();
  spreadInput.disabled=!numericGlowEditable()||!text&&!texture||!available;spreadRow.style.opacity=available?'':'.42';
  spreadInput.setAttribute('aria-label',target==='both'?'Emission and texture spread':target==='emission'?'Text emission spread':'Texture glow spread');
  spreadRow.title=spreadInput.getAttribute('aria-label')!;
  for(const {button,target:choice} of spreadButtons){
   const selected=target==='both'||target===choice,available=supportsSelectedDof(choice==='texture'?'textureSpread':'spread');button.disabled=!numericGlowEditable()||!available||(choice==='emission'?!text:!texture);button.setAttribute('aria-pressed',String(selected));button.style.opacity=!available?'.42':selected?'1':'.5';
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
  const profiles:( {key?:GlowLeafKey;profile:ReturnType<typeof profile>} )[]=draft||sharedId()?[{profile:glow()}]:selectedGlowKeys().map(key=>({key,profile:profile(key)}));
  const values=profiles.flatMap(({key,profile:g})=>{const leaf=key?paintKeyParts(key)[1] as GlowLeaf:undefined,target=effectiveSpreadTarget(g),textSupported=!leaf||supportsGlowDof(leaf,'textAccumulationLimit'),textureSupported=!leaf||supportsGlowDof(leaf,'patternAccumulationLimit');return [...(textSupported&&target!=='texture'&&acTextEmissionEnabled(g)?[g.textAccumulationLimit!=null]:[]),...(textureSupported&&target!=='emission'&&acTextureGlowEnabled(g)?[g.patternAccumulationLimit!=null]:[])];});
  const target=spreadSelectionTarget(),available=target==='both'?supportsSelectedDof('textAccumulationLimit')&&supportsSelectedDof('patternAccumulationLimit'):supportsSelectedDof(target==='texture'?'patternAccumulationLimit':'textAccumulationLimit');limitToggle.checked=values.length>0&&values.every(Boolean);limitToggle.indeterminate=values.some(Boolean)&&!values.every(Boolean);limitToggle.setAttribute('aria-checked',limitToggle.indeterminate?'mixed':String(limitToggle.checked));limitToggle.disabled=!numericGlowEditable()||!values.length||!available;limitRow.style.opacity=available?'':'.42';
 });
 const [colorLimitRow,colorLimitControls]=colorLimitPicker('Limit glow color',()=>glow().colorLimit??DEFAULT_GLOW_COLOR_LIMIT,
  colorLimit=>updateGlow({colorLimit}),limit=>previewGlow(limit?{colorLimit:limit}:undefined),()=>!numericGlowEditable()||!supportsSelectedDof('colorLimit'),
  ()=>mixedGlow(g=>!!g.colorLimit?.enabled,'colorLimit'));
 const fillIntensityRow=materialSlider('fillGain','Fill intensity %',0,200);
 const fillBlackLiftRow=materialSlider('fillOffset','Fill black lift %',0,100);
 const clipInteriorRow=checkbox('Outer glow only',()=>!!glow().clipInterior,on=>updateGlow({clipInterior:on}),()=>!numericGlowEditable()||!supportsSelectedDof('clipInterior'),()=>mixedGlow(g=>!!g.clipInterior,'clipInterior'));
 const clipModeRow=document.createElement('label'),clipMode=document.createElement('select');
 clipMode.add(new Option('Native shadow','native'));clipMode.add(new Option('Shared AC','spatial'));
 clipModeRow.append('Outer glow mode',dropdown(clipMode));body.append(clipModeRow);
 clipMode.onchange=()=>attempt(()=>updateGlow({clipInteriorMode:clipMode.value==='spatial'?'spatial':'native'}));
 syncs.push(()=>{
  const visible=!draft&&selectedDofSupport().leaves.includes('borderGlow')&&supportsSelectedDof('clipInterior');
  clipInteriorRow.style.display=visible?'':'none';clipModeRow.style.display=visible?'':'none';
  const values=selectedGlowDofProfiles('clipInteriorMode').map(g=>g.clipInteriorMode??'native'),state=selectedValueState(values);
  selectReadback(clipMode,state.value??glow().clipInteriorMode??'native',state.mixed);
  clipMode.disabled=!numericGlowEditable()||!supportsSelectedDof('clipInteriorMode')||!glow().clipInterior;
 });
 const sharpRow=checkbox('Sharp ink',()=>sharedId()?glow().sharp:selectedGlowProfiles().length>0&&selectedGlowProfiles().every(g=>g.sharp),on=>updateGlow({sharp:on}),()=>!numericGlowEditable()||!supportsSelectedDof('sharp'));
 const sharpInput=sharpRow.querySelector('input')!;
 syncs.push(()=>{const values=sharedId()?[]:selectedGlowProfiles().map(g=>g.sharp);sharpInput.indeterminate=!sharedId()&&values.some(Boolean)&&!values.every(Boolean);sharpInput.setAttribute('aria-checked',sharpInput.indeterminate?'mixed':String(sharpInput.checked));});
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
  step:.1,format:n=>Number(n.toFixed(1))+'%',mixed:()=>mixedGlow(g=>acCoreLevel(g),'core'),
  preview:n=>previewGlow(n===undefined?undefined:{coreLevel:n/100}),
 });
 const coreIntensityInput=coreIntensityRow.querySelector('input')!;
 coreIntensityInput.title='Independent display-range intensity. Scales both captured source contributions together, without changing the halo.';
 function syncCore(){
  const g=glow(),modes=selectedGlowDofProfiles('core').map(acCoreMode),state=selectedValueState(modes),mode=state.value??acCoreMode(g),allIndependent=modes.length>0&&modes.every(v=>v==='independent'),sharpEnabled=selectedGlowProfiles().some(v=>v.sharp),available=supportsSelectedDof('core'),disabled=!numericGlowEditable()||!sharpEnabled||!available;
  selectReadback(coreMode,mode,state.mixed);coreMode.disabled=disabled;coreRow.style.opacity=available?'':'.42';
  coreIntensityRow.style.display=allIndependent?'':'none';coreIntensityRow.style.opacity=available?'':'.42';
  coreIntensityInput.disabled=disabled||!allIndependent;
  coreIntensityInput.setAttribute('aria-label','Core intensity');
 }
 syncs.push(syncCore);
 const tailRows:HTMLElement[]=[paleRow,backendRow];
 for(const [key,label,min,max,step] of [['distribution','Intensity distribution',-1,1,.05],
  ['highlight','Khronos',0,1,.01],
 ] as const){
  const row=slider(label,min,max,()=>glow()[key],n=>updateGlow({[key]:n}),{step,mixed:()=>mixedGlow(g=>g[key],key),preview:n=>previewGlow(n===undefined?undefined:{[key]:n})});
  balls.add(row,label,()=>[{glow:{[key]:min}},{glow:{[key]:max}}]);
  tailRows.push(row);
  syncs.push(()=>{const available=supportsSelectedDof(key);row.querySelector('input')!.disabled=!numericGlowEditable()||!available;row.style.opacity=available?'':'.42';});
 }
 // Move the existing controls as one compact editing group.
 // This preserves their handlers, preview state and subscriptions.
 paleRow.before(sourceRow,glowRawHueRow,smoothingToggle,smoothingRow,hueShiftRow,backgroundRow,saturationRow,brightnessRow,transparencyRow,textEmissionRow,textureGlowRow,textureIntensityRow,intensityRow,spreadRow,clipInteriorRow,clipModeRow,limitRow,colorLimitRow,colorLimitControls,fillIntensityRow,fillBlackLiftRow,...addTextColorLimit(),sliderTextColorLimitRow,sliderTextColorLimitControls,sharpRow,coreRow,coreIntensityRow);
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
 syncs.push(()=>{setDropdownValue(effect,current().textEffect??'off');effect.disabled=!textShapeEditable();effectRow.style.opacity=textShapeEditable()?'':'.42';});
 const edgeRow=slider('Edge thickness ×',AC_EDGE_THICKNESS.min,AC_EDGE_THICKNESS.max,()=>{
  if(sharedId())return sharedInkFilterTuning(filters(),sharedId(),'contourWidth');
  const selected=preferred(selectedInkKeys().filter(k=>paintKeyParts(k)[1]==='textContour'));
  return selected?paintLeafContourWidth(resolvedInkSettings(host.read(),rule()?.imageV2),motifMapped(rule()?.imageV2,'textContour')?'motif':'ordinary'):acEdgeThickness(current());
 },n=>{
  if(contourShapeEditable())host.change(world=>applyAppearance(world,sharedId()?materialWorld(world,{contourWidth:n}):acEditContourWidthWorld(world,origin,n)));
 },{step:AC_EDGE_THICKNESS.step,format:n=>Number(n.toFixed(2))+'×',mixed:()=>selectedValueState(contourWidthValues()).mixed,preview:n=>{
  if(!contourShapeEditable())return;
  const world=host.read(),next=n===undefined?world:sharedId()?materialWorld(world,{contourWidth:n}):acEditContourWidthWorld(world,origin,n);
  if(host.previewAppearance)host.previewAppearance(next);else host.preview(next);
 }});
 syncs.push(()=>{const s=current(),available=supportsSelectedContourDof();edgeRow.querySelector('input')!.disabled=!contourShapeEditable()||!available||(!sharedId()&&!(s.textEffect&&s.textEffect!=='off')&&!selectedInkKeys().some(k=>paintKeyParts(k)[1]==='textContour'));edgeRow.style.opacity=available?'':'.42';});
 body.append(bwRow);
 checkbox('Contour only on B/W',()=>!!current().neutralEdgesOnly,on=>updateEdge({neutralEdgesOnly:on}),()=>!textShapeEditable());
 checkbox('No glow on B/W',()=>glowNeutral().exclude,on=>editNeutral({exclude:on}),()=>!neutralEditable()||!supportsSelectedDof('neutralFilter'),()=>selectedValueState(neutralExcludeValues()).mixed);
 checkbox('Black only',neutralBlackOnly,on=>editNeutral({blackOnly:on}),()=>!neutralEditable()||!supportsSelectedNeutralDof('neutralBlackOnly'),()=>selectedValueState(neutralBlackValues()).mixed);
 checkbox('Modification exclude B/W',()=>material().edgeExcludeBW,on=>updateMaterial({edgeExcludeBW:on}),()=>!materialEditable()||!supportsSelectedDof('edgeExcludeBW'),()=>mixedMaterial('edgeExcludeBW'));
 const contrastMaterial=()=>draft||sharedId()?material():acReadMaterial(host.read(),origin,selectedInkKeys().filter(k=>paintKeyParts(k)[1]==='text'));
 materialSlider('edgeSaturationGap','Saturation offset %',-100,100,()=>!contrastMaterial().adaptiveContrastRestore||!sharedId()&&selectedInkKeys().some(k=>paintKeyParts(k)[1]!=='text'));
 const conditionalSaturation=checkbox('Adaptive glow contrast',()=>!!contrastMaterial().edgeSaturationGapConditional,on=>updateMaterial({edgeSaturationGapConditional:on}),()=>!materialEditable()||!supportsSelectedDof('edgeSaturationGapConditional'));
 conditionalSaturation.title='Adapt text color to exterior glow. Glow itself is unchanged.';
 const restoreContrast=checkbox('Minimal contrast correction',()=>!!contrastMaterial().adaptiveContrastRestore,on=>updateMaterial({adaptiveContrastRestore:on}),()=>!materialEditable()||!supportsSelectedDof('adaptiveContrastRestore'));
 restoreContrast.title='Automatically correct contrast using the smallest sufficient change in either direction. Takes precedence over slider-controlled adaptive contrast when both are on.';
 materialSlider('adaptiveContrastThreshold','Boundary threshold',0,100,()=>!!contrastMaterial().edgeSaturationGapConditional||!!contrastMaterial().adaptiveContrastRestore);
 const hueOffsetRow=registerMaterialRow('edgeHueGap',slider(...sceneSliderArgs(acHueBinding(()=>material().edgeHueGap,{commit:updateMaterial,preview:previewMaterial,mixed:()=>mixedMaterial('edgeHueGap')},!origin))));
 const hueCoupleRow=checkbox('',()=>!!selectedValueState(materialValues('backgroundHueCouple').map(Boolean)).value,on=>{cancelEdits();updateMaterial({backgroundHueCouple:on});sync();},()=>!materialEditable(),()=>selectedValueState(materialValues('backgroundHueCouple').map(Boolean)).mixed);
 const hueCouple=hueCoupleRow.querySelector('input')!;
 hueCoupleRow.title='Also apply WB hue offset to Spatial AC window contour glow';
 hueCouple.setAttribute('aria-label',hueCoupleRow.title);
 hueOffsetRow.after(hueCoupleRow);
 syncs.push(()=>{hueCoupleRow.hidden=!supportsSelectedDof('backgroundHueCouple');});

 if(section==='ac'){
  const details=document.createElement('details'),summary=document.createElement('summary'),content=document.createElement('div');
  details.className='ac-pattern-selector';summary.textContent='Pattern selector';content.className='ac-pattern-selector-controls';
  details.append(summary,content);
  let mounted=false,loading=false,localSubscriptions:(()=>void)[]=[];
  const unmount=()=>{
   if(!mounted)return;
   mounted=false;
   for(const stop of localSubscriptions.splice(0))stop();
   content.replaceChildren();
  };
  details.addEventListener('toggle',async()=>{
   if(!details.open){unmount();return;}
   if(mounted||loading)return;
   loading=true;
   try{
    const {patternSelectorControls}=await import('./patternControls.ts');
    if(!details.open)return;
    mounted=true;
    patternSelectorControls(host,content,origin,localSubscriptions,attempt,()=>underlinedCarrierCount());
   }finally{loading=false;}
  });
  body.prepend(details);
  subscriptions.push(unmount);
 }
 const tail=document.createDocumentFragment();tail.append(...tailRows);
 subscriptions.push(host.subscribe(sync));sync();
 return {header:balls.header,tail};
}

