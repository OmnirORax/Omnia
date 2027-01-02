import {createConnectedChat,setConnectedContextFrozen} from '../../src/text/connectedChat.ts';
import {addStructure} from '../../src/core/model.ts';
import {writePaint} from '../../src/core/appearance.ts';
import {authoredWorkspaceFixtures} from './workspace-appearance.mjs';

import {emptyUILayout} from '../../src/composer/runtime/ui/layout.ts';
import {editHierarchicalPreset} from './workspace-ac-preset.mjs';
import {configureImageColorRule,setPaintHierarchyActive,paintHierarchyKeys,setPaintHierarchyLocked,togglePaintHierarchyEditing} from '../../src/scene/autoColors.ts';
import {DEFAULT_UI_EMISSION,AC_EDGE_THICKNESS,AC_GLOW_MAX_SPREAD,DEFAULT_AC_GLOW} from '../../src/properties/uiEmission.ts';
import {acInkMaterial} from '../../src/properties/acSourceInk.ts';
import {captureAutoColorPreset,captureNamedAppearancePreset,recoverAutoColorPresets,applyAutoColorPreset,autoCarrierPresetName} from '../../src/scene/autoColorPresets.ts';
import {imageV2Palette,editInkResponses,editGlowLeaves,captureGlowResponse} from '../../src/scene/imageV2Settings.ts';
import {createInkFilter,editSharedInkFilter,linkInkFilter,editLocalInkFilter} from '../../src/scene/inkFilterProfiles.ts';
import {defaultScene} from '../../src/scene/state.ts';
import {normalizeRipples} from '../../src/scene/rippleSettings.ts';

export const workspaceFixtures=[...authoredWorkspaceFixtures(addStructure,writePaint),{id:'hierarchical-ac-preset',edit:world=>{editHierarchicalPreset(world);}},...['off','contour'].flatMap(textEffect=>['off','outer-stroke','edge-gap'].map(edgeContrast=>({
 id:'core-color-'+textEffect+'-'+edgeContrast,edit:world=>configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,textEffect,edgeContrast,edgeSaturationGap:-1,edgeHueGap:.5,edgeContrastStrength:.4,edgeExcludeBW:true}},true)
}))),...['min','max'].map((boundary,index)=>({
 id:'document-font-size-'+boundary,edit:world=>{
  const node=addStructure(world,[0,0,0],1);
  writePaint(world,'text',[],{fontSize:24,documentFontSize:index?72:6,boldSizeOffset:index?6:0});
  writePaint(world,'nodeText',[node.origin],{documentFontSize:index?6:72,boldSizeOffset:.5});
 }
})),...([false,true].flatMap(neutralBlackOnly=>[false,true].map(neutralNoGlow=>({id:'neutral-effect-'+neutralBlackOnly+'-'+neutralNoGlow,edit:world=>configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,neutralEdgesOnly:true,neutralBlackOnly,neutralNoGlow,bwCutoff:.17,textEffect:'contour'}},true)})))),...[false,true].map(excludeNeutralMotifs=>({id:'exclude-neutral-motifs-'+excludeNeutralMotifs,edit:world=>{configureImageColorRule(world,undefined,{motifMapping:true,excludeNeutralMotifs},true);writePaint(world,'text',[],{palette:{version:2,mode:'text',colors:['#ff0000'],motifMapping:true,excludeNeutralMotifs}});}})),...['ordinary','motif'].map(source=>({id:'ripple-color-'+source,edit:world=>{const keys=paintHierarchyKeys(source,['ripple']);setPaintHierarchyActive(world,undefined,keys,true);setPaintHierarchyLocked(world,undefined,keys,false);configureImageColorRule(world,undefined,{paintTuning:{[source+':ripple']:{brightness:.6,transparency:.25}}});writePaint(world,'text',[],{palette:{version:2,mode:'text',colors:['#34abef'],motifMapping:source==='motif',motifChannels:source==='motif'?['ripple']:[],paintTuning:{[source+':ripple']:{brightness:.6,transparency:.25}}}});}})),...[1,3,11].map(autoMotifCount=>({id:'automatic-motif-count-'+autoMotifCount,edit:world=>{const settings={motifMapping:true,autoMotifColor:true,autoMotifCount};configureImageColorRule(world,undefined,settings,true);writePaint(world,'text',[],{palette:{version:2,mode:'text',colors:['#ff0000'],...settings}});}})),...['count','percent'].flatMap(autoMotifMode=>[1,33,100].map(autoMotifPercent=>({id:'automatic-motif-mode-'+autoMotifMode+'-'+autoMotifPercent,edit:world=>{const settings={motifMapping:true,autoMotifColor:true,autoMotifMode,autoMotifPercent,autoMotifCount:3};configureImageColorRule(world,undefined,settings,true);writePaint(world,'text',[],{palette:{version:2,mode:'text',colors:['#ff0000'],...settings}});}}))),...['ordinary','motif'].map(source=>({id:'text-contour-'+source,edit:world=>{const keys=paintHierarchyKeys(source,['textContour']);setPaintHierarchyActive(world,undefined,keys,true);setPaintHierarchyLocked(world,undefined,keys,false);configureImageColorRule(world,undefined,{paintTuning:{[source+':textContour']:{brightness:.6,transparency:.25}}});writePaint(world,'text',[],{palette:{version:2,mode:'text',colors:['#34abef'],motifMapping:source==='motif',motifChannels:source==='motif'?['textContour']:[],paintTuning:{[source+':textContour']:{brightness:.6,transparency:.25}}}});}})),...['ordinary','motif'].flatMap(source=>[0,1].map(bound=>({id:'ink-material-'+source+'-'+bound,edit:world=>{const material={...acInkMaterial(),fillGain:bound*2,fillOffset:bound,saturation:bound*2,bwCutoff:bound,neutralBlackOnly:!!bound,paleAmount:bound*.99,edgeSaturationGap:bound?1:-1,edgeHueGap:bound?.5:-.5,edgeExcludeBW:!!bound};const paintTuning={[source+':textContour']:{brightness:.6,transparency:.25,material}};configureImageColorRule(world,undefined,{paintTuning},true);writePaint(world,'text',[],{palette:{version:2,mode:'text',colors:['#34abef'],paintTuning}});}}))),...['ordinary','motif'].flatMap(source=>[AC_EDGE_THICKNESS.min,AC_EDGE_THICKNESS.max].map(contourWidth=>({id:'contour-width-'+source+'-'+contourWidth,edit:world=>{const paintTuning={[source+':textContour']:{brightness:1,transparency:0,contourWidth}};configureImageColorRule(world,undefined,{paintTuning},true);writePaint(world,'text',[],{palette:{version:2,mode:'text',colors:['#34abef'],paintTuning}});}}))),...['ordinary','motif'].flatMap(source=>[0,1].map(cutoff=>({id:'emitter-neutral-'+source+'-'+cutoff,edit:world=>{const glowProfiles={[source+':glyphGlow']:{...DEFAULT_AC_GLOW,neutralFilter:{cutoff,blackOnly:!!cutoff,exclude:!cutoff}}};configureImageColorRule(world,undefined,{glowProfiles},true);writePaint(world,'text',[],{palette:{version:2,mode:'text',colors:['#34abef'],glowProfiles}});}}))),{id:'subpixel-ripple-width',edit:world=>{world.scene??=defaultScene();world.scene.vfx.ripples=normalizeRipples({movement:{width:.1},click:{width:.3}});}},{id:'independent-ripple-refraction',edit:world=>{world.scene??=defaultScene();world.scene.vfx.ripples=normalizeRipples({movement:{width:12,refractionConfig:{mode:'linked',width:30}},click:{refractionConfig:{mode:'independent',width:40,timing:{speed:180,life:2,waves:2,wavelength:60,dissipation:.5}}}});}},{id:'independent-refraction-movement',edit:world=>{world.scene??=defaultScene();world.scene.vfx.ripples=normalizeRipples({movement:{spacing:40,velocity:.2,refractionConfig:{mode:'independent',motion:{spacing:15,velocity:.8}}}});}}];

workspaceFixtures.push(...[0,1].map(bound=>({id:'shared-ink-filters-'+bound,edit:world=>{
 const {id,profiles}=createInkFilter(undefined,'Eye candy');
 const shared=editSharedInkFilter(profiles,id,{fillGain:bound*2,fillOffset:bound,saturation:bound*2,bwCutoff:bound,neutralBlackOnly:!!bound,paleAmount:bound*.99,edgeSaturationGap:bound?1:-1,edgeHueGap:bound?.5:-.5,edgeExcludeBW:!!bound});
 const linked=linkInkFilter(linkInkFilter(shared,['text','textContour'],id),['background']);
 const inkFilters=editLocalInkFilter(editLocalInkFilter(linked,['text'],{edgeSaturationGapConditional:!!bound,adaptiveContrastRestore:true,adaptiveContrastThreshold:bound,textColorLimit:{enabled:true,saturation:1,brightness:0}}),['textContour'],{fillGain:(1-bound)*2,fillOffset:1-bound,saturation:(1-bound)*2,bwCutoff:1-bound,neutralBlackOnly:!bound,paleAmount:(1-bound)*.99,edgeSaturationGap:bound?-1:1,edgeHueGap:bound?-.5:.5,edgeExcludeBW:!bound});
 configureImageColorRule(world,undefined,{inkFilters},true);
 writePaint(world,'text',[],{palette:{...imageV2Palette(world.appearance.imageColors.default.imageV2),version:2,mode:'text',colors:['#34abef']}},'automatic');
 recoverAutoColorPresets(world,{image:[captureAutoColorPreset(world,undefined,'image','Shared filter '+bound)]});
}})));

workspaceFixtures.push(...[0,1].map(bound=>({id:'shared-ink-response-'+bound,edit:world=>{
 const {id,profiles}=createInkFilter(undefined,'Response');
 const shared=editSharedInkFilter(profiles,id,{brightness:bound,transparency:1-bound,contourWidth:bound?AC_EDGE_THICKNESS.max:AC_EDGE_THICKNESS.min});
 const inkFilters=editLocalInkFilter(linkInkFilter(shared,['text','textContour'],id),['textContour'],{brightness:1-bound,transparency:bound,contourWidth:bound?AC_EDGE_THICKNESS.min:AC_EDGE_THICKNESS.max});
 configureImageColorRule(world,undefined,{inkFilters},true);
 writePaint(world,'text',[],{palette:{...imageV2Palette(world.appearance.imageColors.default.imageV2),version:2,mode:'text',colors:['#34abef']}},'automatic');
 recoverAutoColorPresets(world,{image:[captureAutoColorPreset(world,undefined,'image','Response '+bound)]});
}})));

workspaceFixtures.push({id:'captured-carrier-filter',edit:world=>{
 const {id,profiles}=createInkFilter(undefined,'Saved text',{saturation:1,edgeExcludeBW:false,brightness:.6,transparency:0});
 const inkFilters=linkInkFilter(profiles,['text','background'],id);
 configureImageColorRule(world,undefined,{inkFilters},true);
 writePaint(world,'text',[],{palette:{...imageV2Palette(world.appearance.imageColors.default.imageV2),version:2,mode:'text',colors:['#34abef']}},'automatic');
 recoverAutoColorPresets(world,{image:[captureAutoColorPreset(world,undefined,'image','Captured carrier')]});
}});

workspaceFixtures.push({id:'selected-carrier-config-preset',edit:world=>{
 configureImageColorRule(world,undefined,{paintTuning:{'ordinary:text':{brightness:.25,transparency:.8},'ordinary:textContour':{brightness:.7,transparency:.2,contourWidth:AC_EDGE_THICKNESS.max}},glowProfiles:{'ordinary:glyphGlow':{...DEFAULT_AC_GLOW,stops:4}}},true);
 const preset=captureAutoColorPreset(world,undefined,'image','Selected carriers',['text','textContour','glyphGlow']);
 recoverAutoColorPresets(world,{image:[preset]});
 applyAutoColorPreset(world,undefined,'image',preset);
 const settings=world.appearance.imageColors.default.imageV2;
 writePaint(world,'text',[],{palette:{...imageV2Palette(settings),version:2,mode:'text',colors:['#34abef']}},'automatic');
}});

workspaceFixtures.push({id:'unnamed-selected-carrier-preset',edit:world=>{
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,saturation:.8}},true);
 const leaves=['background','button'];
 const preset=captureAutoColorPreset(world,undefined,'image',autoCarrierPresetName(leaves),leaves);
 recoverAutoColorPresets(world,{image:[preset]});
}});

workspaceFixtures.push({id:'composite-carrier-dof-preset',edit:world=>{
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,saturation:.8}},true);
 const preset=captureAutoColorPreset(world,undefined,'image','Composite carrier DOFs',{
  text:['fillGain'],icon:['fillGain'],glyphGlow:['textureSpread'],
 });
 recoverAutoColorPresets(world,{image:[preset]});
}});

workspaceFixtures.push({id:'text-carrier-shape-preset',edit:world=>{
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,textEffect:'contour',edgeThickness:AC_EDGE_THICKNESS.max,neutralEdgesOnly:true}},true);
 const preset=captureAutoColorPreset(world,undefined,'image','Text shape',['text']);
 recoverAutoColorPresets(world,{image:[preset]});
}});
 
workspaceFixtures.push({id:'canonical-carrier-response',edit:world=>{
 configureImageColorRule(world,undefined,{paintTuning:{'ordinary:text':{brightness:.4,transparency:.2}},glowProfiles:{'ordinary:glyphGlow':{...DEFAULT_AC_GLOW,stops:4}}},true);
 const previous=world.appearance.imageColors.default.imageV2;
 configureImageColorRule(world,undefined,{...editInkResponses(previous,['ordinary:text','motif:text'],{saturation:.3}),glowProfiles:editGlowLeaves(previous,['ordinary:glyphGlow','motif:glyphGlow'],{spread:42})},true);
 writePaint(world,'text',[],{palette:{...imageV2Palette(world.appearance.imageColors.default.imageV2),version:2,mode:'text',colors:['#34abef']}},'automatic');
}});

import {createLibraryInkPreset,resolvedInkSettings} from '../../src/scene/presetInkLibrary.ts';
import {acAssignInkFilterWorld,acApplyAppearance,acEditGlowWorld} from '../../src/scene/acIntensity.ts';
workspaceFixtures.push({id:'scene-shared-config-reference',edit:world=>{
 const keys=paintHierarchyKeys('ordinary',['text','textContour','glyphGlow','borderGlow','nodeGlow','binderGlow']);
 configureImageColorRule(world,undefined,{},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const created=createLibraryInkPreset(world,{saturation:0,brightness:1,transparency:0,contourWidth:AC_EDGE_THICKNESS.max,stops:22,spread:180,textureSpread:AC_GLOW_MAX_SPREAD,distribution:1,highlight:1,uniform:32,sourceMode:'hueShift',rawHueStrength:.35,hueShift:.5,hueShiftReverse:true,neutralFilter:{cutoff:1,blackOnly:true,exclude:true},core:{mode:'protectedCurrent',coreLock:false,protected:{gain:.3,uniform:.4,highlight:.5}},sharp:false,textEmissionEnabled:false,textureGlowEnabled:true,patternIntensityCoupled:true,textAccumulationLimit:0,patternAccumulationLimit:0,colorLimit:{enabled:true,saturation:0,brightness:1}});
 acApplyAppearance(world,created.world);
 acApplyAppearance(world,acAssignInkFilterWorld(world,undefined,keys,created.id));
 const second=createLibraryInkPreset(world,{brightness:0,fillGain:2,edgeExcludeBW:true,textureSpread:0,sourceMode:'rgb',hueShift:0,hueShiftReverse:false,neutralFilter:{cutoff:0,blackOnly:false,exclude:false},core:{mode:'independent',stops:.2,uniform:.3,level:.7},sharp:true,textEmissionEnabled:true,textureGlowEnabled:false,patternIntensityCoupled:false,textAccumulationLimit:null,patternAccumulationLimit:null});
 acApplyAppearance(world,second.world);acApplyAppearance(world,acAssignInkFilterWorld(world,undefined,keys,second.id));
 const settings=resolvedInkSettings(world,world.appearance.imageColors.default.imageV2);
 writePaint(world,'text',[],{palette:{...imageV2Palette(settings),version:2,mode:'text',colors:['#34abef']}},'automatic');
}});

workspaceFixtures.push({id:'capture-effective-emitter-dofs',edit:world=>{
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,bwCutoff:.2,neutralNoGlow:true},glowProfiles:{glyphGlow:{...DEFAULT_AC_GLOW,spread:42,auraMode:'pattern'}}},true);
 const keys=paintHierarchyKeys('ordinary',['glyphGlow']);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const current=world.appearance.imageColors.default.imageV2;
 const captured=createLibraryInkPreset(world,captureGlowResponse(current,'ordinary','glyphGlow'));
 acApplyAppearance(world,captured.world);
 const sparse=createLibraryInkPreset(world,{spread:85});acApplyAppearance(world,sparse.world);
 acApplyAppearance(world,acAssignInkFilterWorld(world,undefined,keys,sparse.id));
 const settings=resolvedInkSettings(world,world.appearance.imageColors.default.imageV2);
 writePaint(world,'text',[],{palette:{...imageV2Palette(settings),version:2,mode:'text',colors:['#34abef']}},'automatic');
}});

workspaceFixtures.push({id:'sparse-carrier-dof-snapshot',edit:world=>{
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,saturation:1},glowProfiles:{glyphGlow:{...DEFAULT_AC_GLOW,spread:42}}},true);
 const preset=captureAutoColorPreset(world,undefined,'image','Sparse DOFs',{text:['saturation','brightness'],glyphGlow:['spread','textureGlowEnabled','textAccumulationLimit']});
 recoverAutoColorPresets(world,{image:[preset]});
 const keys=paintHierarchyKeys('ordinary',['text','glyphGlow']);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const shared=createLibraryInkPreset(world,{saturation:.2,brightness:.5,transparency:.4,spread:85,textureSpread:75,textureGlowEnabled:true});
 acApplyAppearance(world,shared.world);acApplyAppearance(world,acAssignInkFilterWorld(world,undefined,keys,shared.id));
 applyAutoColorPreset(world,undefined,'image',preset);
 const settings=resolvedInkSettings(world,world.appearance.imageColors.default.imageV2);
 writePaint(world,'text',[],{palette:{...imageV2Palette(settings),version:2,mode:'text',colors:['#34abef']}},'automatic');
}});

import {saveAppearanceStateNode,applyAppearanceState} from '../../src/scene/appearanceStates.ts';
workspaceFixtures.push({id:'appearance-capture-excludes-editor-state',edit:world=>{
 configureImageColorRule(world,undefined,{motifMapping:true,motifChannels:['background'],repeatMotifs:true,motifTuning:{pitch:90},debugPattern:true,diagnosticContour:true},true);
 const keys=paintHierarchyKeys('ordinary',['text','glyphGlow']);
 setPaintHierarchyLocked(world,undefined,keys,false);
 const node=saveAppearanceStateNode(world,undefined,[1,0,0]);
 setPaintHierarchyLocked(world,undefined,keys,true);
 configureImageColorRule(world,undefined,{repeatMotifs:false,debugPattern:false,diagnosticContour:false},true,true);
 applyAppearanceState(world,node.appearanceState);
}});

workspaceFixtures.push({id:'named-whole-appearance',edit:world=>{
 const absent=captureNamedAppearancePreset(world,undefined,'Absent');
 configureImageColorRule(world,undefined,{motifMapping:true,motifChannels:['background'],autoMotifColor:true,autoMotifCount:3,repeatMotifs:true,motifTuning:{pitch:90}},true);
 const keys=paintHierarchyKeys('ordinary',['text','glyphGlow']);
 setPaintHierarchyActive(world,undefined,keys,true);setPaintHierarchyLocked(world,undefined,keys,false);
 const shared=createLibraryInkPreset(world,{saturation:1.6,spread:43});acApplyAppearance(world,shared.world);acApplyAppearance(world,acAssignInkFilterWorld(world,undefined,keys,shared.id));
 const named=captureNamedAppearancePreset(world,undefined,'Whole appearance');
 recoverAutoColorPresets(world,{image:[absent,named]});
 applyAutoColorPreset(world,undefined,'image',absent);applyAutoColorPreset(world,undefined,'image',named);
}});

workspaceFixtures.push({id:'canonical-first-emitter-edit',edit:world=>{
 configureImageColorRule(world,undefined,{glowProfiles:{
  glyphGlow:{...DEFAULT_AC_GLOW,stops:4,spread:30,textureSpread:12,propagation:'joint'},
  nodeGlow:{...DEFAULT_AC_GLOW,spread:18,textureSpread:88,textureGlowEnabled:true},
 }},true);
 const keys=paintHierarchyKeys('ordinary',['glyphGlow','nodeGlow']);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 acApplyAppearance(world,acEditGlowWorld(world,undefined,keys,{spread:50,textureSpread:27,textureGlowEnabled:false}));
 const settings=resolvedInkSettings(world,world.appearance.imageColors.default.imageV2);
 writePaint(world,'text',[],{palette:{...imageV2Palette(settings),version:2,mode:'text',colors:['#34abef']}},'automatic');
}});

workspaceFixtures.push({id:'sparse-emitter-dof-recall',edit:world=>{
 configureImageColorRule(world,undefined,{glowProfiles:{glyphGlow:{...DEFAULT_AC_GLOW,stops:4,spread:30,textureSpread:12}}},true);
 const keys=paintHierarchyKeys('ordinary',['glyphGlow']);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 acApplyAppearance(world,acEditGlowWorld(world,undefined,keys,{spread:50}));
 const preset=captureAutoColorPreset(world,undefined,'image','Sparse emitter',{glyphGlow:['spread']});
 recoverAutoColorPresets(world,{image:[preset]});
 acApplyAppearance(world,acEditGlowWorld(world,undefined,keys,{spread:70,textureSpread:27}));
 applyAutoColorPreset(world,undefined,'image',preset);
 const settings=resolvedInkSettings(world,world.appearance.imageColors.default.imageV2);
 writePaint(world,'text',[],{palette:{...imageV2Palette(settings),version:2,mode:'text',colors:['#34abef']}},'automatic');
}});

workspaceFixtures.push({id:'workspace-session',edit:world=>{
 world.session={version:1,views:{state:{menu:null,windows:{doc:{kind:'document',instance:7,args:[{born:1,at:[0,0,0]}]},composer:{kind:'composer',instance:8,args:[{born:2,at:[1,0,0]}]}}},poses:{7:'left: 42px; top: 80px;'}},layout:{...emptyUILayout(),hideNames:true},details:{'window:8/composer-panel':{kind:'presets'}},shortcuts:{Omnium:{'world:5':'5'}},selection:[]};
}});

// Synthetic startup-preference boundary: non-neutral global settings survive a round trip.
workspaceFixtures.push({id:'website-startup-preferences-shape',edit:world=>{world.settings={latticeScale:2,names:'all',hideNodesBehindWindows:false,mouseTrail:{enabled:true,fade:2,taper:.5,opacity:.75,lifetime:200,thickness:12}};world.scene??=defaultScene();world.scene.source='label';configureImageColorRule(world,undefined,{paleAmount:.25},true);}});

workspaceFixtures.push({id:'automatic-background-color',edit:world=>{
 const inkFilters={shared:{},components:{background:{local:{color:'#123456',backgroundAutoColor:true,brightness:-.2,transparency:.25}}}};
 configureImageColorRule(world,undefined,{inkFilters},true);
 writePaint(world,'text',[],{palette:{...imageV2Palette(world.appearance.imageColors.default.imageV2),version:2,mode:'text',colors:['#fedcba'],dominantColor:'#abcdef'}},'automatic');
}});


workspaceFixtures.push({id:'native-slider-text-carrier',edit:world=>{
 const keys=paintHierarchyKeys('ordinary',['sliderText','sliderTextGlow']);
 configureImageColorRule(world,undefined,{},false,true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const created=createLibraryInkPreset(world,{color:'#12ab34',brightness:.5,transparency:.3,stops:2,spread:7});
 acApplyAppearance(world,created.world);acApplyAppearance(world,acAssignInkFilterWorld(world,undefined,keys,created.id));
}});

workspaceFixtures.push({id:'connected-ai-documents',edit:world=>{
 const source=addStructure(world,[0,0,0],901),ai=addStructure(world,[1,0,0],902),delta=addStructure(world,[1,-1,0],903);
 source.label='Source';source.text={version:1,content:['hello']};ai.label='AI';delta.label='Delta';
 delta.text={version:1,content:[JSON.stringify({kind:'snapshot',node:JSON.stringify(source.origin),label:'Source',text:'hello',after:0})]};
 (world.relationships??=[]).push({from:{mode:'follow',origin:ai.origin},to:{mode:'follow',origin:delta.origin},label:'',kind:'ai-delta'},{from:{mode:'follow',origin:ai.origin},to:{mode:'follow',origin:source.origin},label:'',kind:'ai-context'});
}});

workspaceFixtures.push({id:'frozen-connected-ai-context',edit:world=>{
 const source=addStructure(world,[8,0,0]);
 const owner=createConnectedChat(world,[source.origin]);
 setConnectedContextFrozen(world,owner,true);
}});


workspaceFixtures.push({id:'node-bound-axis-frame',edit:world=>{
 const a=addStructure(world,[0,0,0],1),b=addStructure(world,[1,0,0],2);
 world.axes=[{id:'fixture-axis',ends:[a.origin,b.origin],members:[a.origin,b.origin],x:[1,0,0],y:[0,1,0],z:[0,0,1]}];
 world.activeAxis='fixture-axis';
}});
