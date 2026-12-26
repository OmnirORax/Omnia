import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore,newWebsiteWorld,resetWebsiteSettings} from '../src/core/store.ts';
import {emptyWorld} from '../src/core/model.ts';
import {createPartsFile,fullChoice,inspectPartsFile,preparePartsImport,scenesForChoice,missingAppearanceParts} from '../src/core/transferParts.ts';
import {glyphSmoothing,setGlyphSmoothing} from '../src/scene/glyphSmoothingSettings.ts';
import {editWorldRipples,worldRipples} from '../src/scene/rippleWorldSettings.ts';
import {RIPPLE_CONTROLS,isRefractionControlKey,isRefractionSharedKey,refractionControlValue,setRippleControl,setRippleLinkMode,setRippleEffectEnabled} from '../src/scene/rippleSettings.ts';
import {workspaceFixtures} from './fixtures/workspace-compatibility.mjs';
import {sameValue} from '../src/core/equality.ts';
import {prepareWorkspaceImages} from '../src/core/workspaceImages.ts';

const storage=()=>{const values=new Map();return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};};
const initial=()=>{const world=emptyWorld();world.scene.image=null;return world;};
const appearanceOnly={nodes:[],settings:false,scene:false,appearance:true};
function assertAppearanceApplied(source,destination,actual){
 assert.ok(sameValue(actual.appearance,source.appearance),'AC / appearance');
 for(const field of ['vfx','normalization','presets','autoColorPresets'])assert.ok(sameValue(actual.scene[field],source.scene[field]),'scene '+field);
 assert.ok(sameValue(actual.settings.mouseTrail,source.settings.mouseTrail),'mouse trail');
 for(const field of ['image','prompt','variable','source'])assert.deepEqual(actual.scene[field],destination.scene[field],'unselected scene '+field);
 for(const field of ['latticeScale','names','navigation'])assert.deepEqual(actual.settings[field],destination.settings[field],'unselected world '+field);
 assert.deepEqual(actual.nodes,destination.nodes,'unselected content');
}
function appearanceRoundTrip(source,exportChoice=appearanceOnly){
 const destination=newWebsiteWorld();addStructure(destination,[9,0,0],123);
 destination.scene.prompt='Destination prompt';destination.scene.variable='destination';destination.scene.source='notes';
 const saved=createPartsFile(source,exportChoice);
 const {file,excluded}=inspectPartsFile(JSON.stringify(saved));assert.deepEqual(excluded,[]);
 // The Workspace panel stages a second projection before import. Test both
 // appearance-only files and selecting just Appearance from a complete file.
 const required=scenesForChoice(file,appearanceOnly);assert.equal(required.size,0);
 const selection={...file,world:createPartsFile(file.world,appearanceOnly).world,scenes:[]};
 const imported=preparePartsImport(destination,selection,appearanceOnly,false);
 assertAppearanceApplied(source,destination,imported);
 const disk=storage(),store=createStore(disk,undefined,()=>destination);store.replace(imported);
 assertAppearanceApplied(source,destination,createStore(disk,undefined,initial).world);
 return imported;
}
function roundTrip(store,disk){
 const source=store.world;
 const saved=createPartsFile(source,fullChoice(source));
 const {file,excluded}=inspectPartsFile(JSON.stringify(saved));
 assert.deepEqual(excluded,[]);
 const imported=preparePartsImport(initial(),file,fullChoice(file.world),true);
 const reloaded=createStore(disk,undefined,initial);
 for(const key of ['appearance','scene','settings']){
  assert.deepEqual(JSON.parse(JSON.stringify(imported[key])),JSON.parse(JSON.stringify(source[key])),key+' file import');
  assert.deepEqual(JSON.parse(JSON.stringify(reloaded.world[key])),JSON.parse(JSON.stringify(source[key])),key+' browser reload');
 }
 appearanceRoundTrip(source);
 appearanceRoundTrip(source,fullChoice(source));
 return imported;
}

test('global AC smoothing uses the workspace, survives JSON, reload, undo and redo with its inactive fractional value',()=>{
 const disk=storage(),store=createStore(disk,undefined,initial);
 assert.deepEqual(glyphSmoothing(store.world),{enabled:true,amount:75});
 store.change(world=>setGlyphSmoothing(world,{enabled:false,amount:42.375}));
 assert.deepEqual(glyphSmoothing(roundTrip(store,disk)),{enabled:false,amount:42.375});
 store.undo();assert.deepEqual(glyphSmoothing(store.world),{enabled:true,amount:75});
 store.redo();assert.deepEqual(glyphSmoothing(store.world),{enabled:false,amount:42.375});
});

test('every ripple and refraction numeric control automatically participates in the actual JSON round-trip',()=>{
 const disk=storage(),store=createStore(disk,undefined,initial);
 const triggers=['movement','click'],effects=['emission','refraction'];
 store.change(world=>editWorldRipples(world,r=>{setRippleLinkMode(r,'independent');for(const mode of triggers)for(const effect of effects)setRippleEffectEnabled(r[mode],effect,true);}));
 const expected=[];
 for(const [index,mode] of triggers.entries())for(const effect of effects)for(const {key,min,max} of RIPPLE_CONTROLS){
  if(mode==='click'&&(key==='spacing'||key==='velocity'))continue;
  if(effect==='emission'&&key==='distortion'||effect==='refraction'&&!isRefractionControlKey(key))continue;
  const value=key==='waves'?(effect==='emission'?2:4):min+(max-min)*(effect==='emission'?.23+index*.1:.67+index*.1);
  store.change(world=>editWorldRipples(world,r=>assert.equal(setRippleControl(r[mode],effect,key,value),true)));
  expected.push({mode,effect,key,value});
 }
 const check=world=>{const r=worldRipples(world);for(const {mode,effect,key,value} of expected){
  assert.equal(effect==='refraction'?refractionControlValue(r[mode],key):r[mode][key],value,mode+' '+effect+' '+key);
 }};
 check(roundTrip(store,disk));
 store.change(world=>editWorldRipples(world,r=>{setRippleLinkMode(r,'linked');setRippleEffectEnabled(r.movement,'emission',false);}));
 const linked=roundTrip(store,disk),r=worldRipples(linked);
 assert.equal(r.movement.emission,false);assert.equal(r.movement.refraction,true);
 for(const mode of triggers)for(const {key} of RIPPLE_CONTROLS)if(isRefractionSharedKey(key))assert.equal(refractionControlValue(r[mode],key),r[mode][key]);
 store.change(world=>editWorldRipples(world,r=>setRippleLinkMode(r,'independent')));
 check(roundTrip(store,disk));
});

test('existing authored AC compatibility cases also pass the actual JSON file export and import, not just browser storage',()=>{
 const cases=workspaceFixtures;
 assert.ok(cases.length>20);
 for(const fixture of cases){
  const disk=storage(),store=createStore(disk,undefined,initial);
  store.change(fixture.edit);
  // Fixtures use synthetic scene data; no real media is needed to test settings.
  if(store.world.scene?.image)store.change(w=>{w.scene.image=null;});
  try{roundTrip(store,disk);}catch(error){throw new Error(fixture.id+': '+error.message,{cause:error});}
 }
});

import {AC_INK_NUMERIC_RANGES} from '../src/properties/acSourceInk.ts';
import {INK_TUNING_DOFS,GLOW_TUNING_DOFS,GLOW_VALUE_DOFS,INK_DOF_KEYS,supportsInkDof} from '../src/scene/inkFilterProfiles.ts';
import {PAINT_LEAVES,isGlowLeaf} from '../src/scene/autoColorChannels.ts';
import {configureImageColorRule} from '../src/scene/autoColors.ts';
import {acApplyAppearance,acEditMaterialWorld,acEditGlowWorld} from '../src/scene/acIntensity.ts';
import {captureInkResponse,captureGlowResponse} from '../src/scene/imageV2Settings.ts';
function sampleDof(key,before){
 const range=AC_INK_NUMERIC_RANGES[key]??INK_TUNING_DOFS[key]??GLOW_TUNING_DOFS[key];
 if(range){const [min,max]=Array.isArray(range)?range:[range.min,range.max];const v=min+(max-min)*.37;return v===before?min+(max-min)*.63:v;}
 const definition=GLOW_VALUE_DOFS[key];
 if(definition?.kind==='enum')return definition.values.find(v=>v!==before);
 if(definition?.kind==='nullable-number')return 17.25;
 if(definition?.kind==='boolean'||typeof before==='boolean')return !before;
 if(key==='core')return {mode:'independent',stops:2,uniform:3,level:.4};
 if(key==='neutralFilter')return {cutoff:.41,blackOnly:true,exclude:true};
 if(key==='colorLimit'||key==='textColorLimit')return {enabled:true,saturation:.43,brightness:.61};
 if(key==='color')return '#348bd9';
 throw Error('New AC DOF has no test sample: '+key);
}
test('every advertised AC carrier DOF is editable and retains effective readback after file import',()=>{
 const exercised=new Set();
 for(const leaf of PAINT_LEAVES){
  const disk=storage(),store=createStore(disk,undefined,initial),glow=isGlowLeaf(leaf),carrier=['ordinary:'+leaf];
  store.change(world=>configureImageColorRule(world,undefined,{},true));
  const read=(world,key)=>{const settings=world.appearance.imageColors.default.imageV2;return (glow?captureGlowResponse(settings,'ordinary',leaf,[key]):captureInkResponse(settings,'ordinary',leaf,[key]))[key];};
  const expected=new Map();
  for(const key of INK_DOF_KEYS.filter(key=>supportsInkDof(leaf,key))){
   const sample=sampleDof(key,read(store.world,key));
   const delta=key==='core'?{coreLock:false,coreIndependent:true,coreStops:2,coreUniform:3,coreLevel:.4}:{[key]:sample};
   store.change(world=>acApplyAppearance(world,glow?acEditGlowWorld(world,undefined,carrier,delta,true):acEditMaterialWorld(world,undefined,carrier,delta,true)));
   const actual=read(store.world,key);
   if(typeof sample==='number')assert.ok(Math.abs(actual-sample)<1e-8,leaf+' '+key+' '+actual+' != '+sample);
   else assert.deepEqual(actual,sample,leaf+' '+key);
   expected.set(key,actual);exercised.add(key);
  }
  if(expected.size){const imported=roundTrip(store,disk);for(const [key,value] of expected)assert.deepEqual(read(imported,key),value,leaf+' '+key);}
 }
 assert.deepEqual([...exercised].sort(),[...INK_DOF_KEYS].sort());
});

import {addStructure} from '../src/core/model.ts';
import {rebindScenes} from '../src/core/transfer.ts';
import {acSliderModes,setACSliderModes} from '../src/scene/acEditorSettings.ts';
test('AC modes are workspace-owned and independently retained for the global and node panels',()=>{
 const disk=storage(),store=createStore(disk,undefined,initial),origin={born:1,at:[0,0,0]};
 store.change(world=>{setACSliderModes(world,{intensity:'uniform',spread:'both'});setACSliderModes(world,{spread:'texture'},origin);});
 const restored=roundTrip(store,disk);
 assert.deepEqual(acSliderModes(restored),{intensity:'uniform',spread:'both'});
 assert.deepEqual(acSliderModes(restored,origin),{intensity:'proportional',spread:'texture'});
});
test('node AC rules follow newly assigned origins when importing without replacing content',()=>{
 const source=initial(),node=addStructure(source,[0,0,0],1);
 configureImageColorRule(source,node.origin,{centerImagePixels:true},true);
 const file=createPartsFile(source,fullChoice(source)),restored=preparePartsImport(initial(),file,fullChoice(source),false);
 const key=JSON.stringify(restored.nodes[0].origin);
 assert.notEqual(key,JSON.stringify(node.origin));
 assert.equal(restored.appearance.imageColors[key].imageV2.centerImagePixels,true);
 assert.equal(restored.appearance.imageColors[JSON.stringify(node.origin)],undefined);
});
test('pattern crop remains attached to its source when a legacy image alias is normalized',()=>{
 const world=initial();world.scene.image='old-image';
 configureImageColorRule(world,undefined,{centerImagePixels:true,motifCrop:{image:'old-image',rect:[0,0,.5,.5]}},true);
 const restored=rebindScenes(world,new Map([['old-image','new-image']]));
 assert.equal(restored.scene.image,'new-image');
 assert.equal(restored.appearance.imageColors.default.imageV2.motifCrop.image,'new-image');
});

import {MOTIF_TUNING} from '../src/properties/pixelMotifs.ts';
import {MOUSE_TRAIL_LIMITS} from '../src/properties/mouseTrailSettings.ts';
test('pattern tuning and every trail control survive the full JSON; resetting the workspace restores new defaults',()=>{
 const disk=storage(),store=createStore(disk,undefined,initial);
 const defaults=newWebsiteWorld();
 const defaultSmoothing=glyphSmoothing(defaults),defaultModes=acSliderModes(defaults);
 const motifTuning=Object.fromEntries(Object.entries(MOTIF_TUNING).map(([key,{min,max}])=>[key,Math.round(min+(max-min)*.5)]));
 const trail={enabled:true,...Object.fromEntries(Object.entries(MOUSE_TRAIL_LIMITS).map(([key,[min,max]])=>[key,min+(max-min)*.5]))};
 store.change(world=>{
  configureImageColorRule(world,undefined,{centerImagePixels:true,motifFit:true,scale:1.75,motifTuning,motifCrop:{image:'source',rect:[.1,.2,.3,.4]}},true);
  world.settings.mouseTrail=trail;
  setGlyphSmoothing(world,{enabled:!defaultSmoothing.enabled,amount:defaultSmoothing.amount===20?30:20});
  setACSliderModes(world,{spread:defaultModes.spread==='both'?'texture':'both'});
 });
 const restored=roundTrip(store,disk);
 assert.deepEqual(restored.appearance.imageColors.default.imageV2.motifTuning,motifTuning);
 assert.deepEqual(restored.settings.mouseTrail,trail);
 assert.notDeepEqual(glyphSmoothing(restored),glyphSmoothing(defaults));
 assert.notDeepEqual(acSliderModes(restored),acSliderModes(defaults));
 store.change(resetWebsiteSettings);
 assert.deepEqual(glyphSmoothing(store.world),glyphSmoothing(defaults));
 assert.deepEqual(acSliderModes(store.world),acSliderModes(defaults));
 const reset=roundTrip(store,disk);
 assert.deepEqual(glyphSmoothing(reset),glyphSmoothing(defaults));
 assert.deepEqual(acSliderModes(reset),acSliderModes(defaults));
});

// Actual file path, including the image-preparation step and different source
// and destination wallpapers. Appearance must never request the source image.
test('appearance-only JSON imports visual effects and preset dependencies without changing unrelated destination data',async()=>{
 const source=newWebsiteWorld();
 source.scene.image='unselected-source-image';source.scene.prompt='Source prompt';source.settings.latticeScale=3;
 const fixture=workspaceFixtures.find(f=>f.id==='scene-shared-config-reference');fixture.edit(source);
 editWorldRipples(source,r=>{setRippleLinkMode(r,'independent');setRippleEffectEnabled(r.movement,'refraction',true);setRippleControl(r.movement,'refraction','speed',472.125);setRippleControl(r.click,'refraction','width',44.25);});
 const file=inspectPartsFile(JSON.stringify(createPartsFile(source,appearanceOnly))).file;
 assert.deepEqual(missingAppearanceParts(file),[]);
 assert.equal(file.parts.scene,false);assert.equal(file.parts.settings,false);assert.equal(file.world.scene.image,null);assert.equal(file.scenes.length,0);
 const {file:prepared}=await prepareWorkspaceImages({...file,world:createPartsFile(file.world,appearanceOnly).world});
 const destination=initial();destination.scene.image='destination-image';destination.settings.names='selection';
 const imported=preparePartsImport(destination,prepared,appearanceOnly,false);
 assertAppearanceApplied(source,destination,imported);
});
test('legacy appearance-only JSON cannot restore omitted data and leaves those destination values unchanged',()=>{
 const source=initial(),destination=newWebsiteWorld(),file=createPartsFile(source,appearanceOnly);
 delete file.world.scene;delete file.world.settings;
 const inspected=inspectPartsFile(JSON.stringify(file));assert.deepEqual(inspected.excluded,[]);
 assert.deepEqual(missingAppearanceParts(inspected.file),['scene effects and presets','mouse trail']);
 const imported=preparePartsImport(destination,inspected.file,appearanceOnly,false);
 assert.deepEqual(imported.appearance,source.appearance);assert.deepEqual(imported.scene,destination.scene);assert.deepEqual(imported.settings,destination.settings);
});
