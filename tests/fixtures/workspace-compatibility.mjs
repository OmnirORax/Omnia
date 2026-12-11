import {addStructure} from '../../src/core/model.ts';
import {writePaint} from '../../src/core/appearance.ts';
import {authoredWorkspaceFixtures} from './workspace-appearance.mjs';

import {editHierarchicalPreset} from './workspace-ac-preset.mjs';
import {configureImageColorRule,setPaintHierarchyActive,paintHierarchyKeys,setPaintHierarchyLocked} from '../../src/scene/autoColors.ts';
import {DEFAULT_UI_EMISSION} from '../../src/properties/uiEmission.ts';
import {defaultScene} from '../../src/scene/state.ts';
import {normalizeRipples} from '../../src/scene/rippleSettings.ts';

export const workspaceFixtures=[...authoredWorkspaceFixtures(addStructure,writePaint),{id:'hierarchical-ac-preset',edit:world=>{editHierarchicalPreset(world);}},...['off','contour'].flatMap(textEffect=>['off','outer-stroke','edge-gap'].map(edgeContrast=>({
 id:'core-color-'+textEffect+'-'+edgeContrast,edit:world=>configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,textEffect,edgeContrast,edgeSaturationGap:-1,edgeHueGap:.5,edgeContrastStrength:.4,edgeExcludeBW:true}},true)
}))),...['min','max'].map((boundary,index)=>({
 id:'document-font-size-'+boundary,edit:world=>{
  const node=addStructure(world,[0,0,0],1);
  writePaint(world,'text',[],{fontSize:24,documentFontSize:index?72:6});
  writePaint(world,'nodeText',[node.origin],{documentFontSize:index?6:72});
 }
})),...([false,true].flatMap(neutralBlackOnly=>[false,true].map(neutralNoGlow=>({id:'neutral-effect-'+neutralBlackOnly+'-'+neutralNoGlow,edit:world=>configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,neutralEdgesOnly:true,neutralBlackOnly,neutralNoGlow,bwCutoff:.17,textEffect:'contour'}},true)})))),...[false,true].map(excludeNeutralMotifs=>({id:'exclude-neutral-motifs-'+excludeNeutralMotifs,edit:world=>{configureImageColorRule(world,undefined,{motifMapping:true,excludeNeutralMotifs},true);writePaint(world,'text',[],{palette:{version:2,mode:'text',colors:['#ff0000'],motifMapping:true,excludeNeutralMotifs}});}})),...['ordinary','motif'].map(source=>({id:'ripple-color-'+source,edit:world=>{const keys=paintHierarchyKeys(source,['ripple']);setPaintHierarchyActive(world,undefined,keys,true);setPaintHierarchyLocked(world,undefined,keys,false);configureImageColorRule(world,undefined,{paintTuning:{[source+':ripple']:{brightness:.6,transparency:.25}}});writePaint(world,'text',[],{palette:{version:2,mode:'text',colors:['#34abef'],motifMapping:source==='motif',motifChannels:source==='motif'?['ripple']:[],paintTuning:{[source+':ripple']:{brightness:.6,transparency:.25}}}});}})),...[1,3,11].map(autoMotifCount=>({id:'automatic-motif-count-'+autoMotifCount,edit:world=>{const settings={motifMapping:true,autoMotifColor:true,autoMotifCount};configureImageColorRule(world,undefined,settings,true);writePaint(world,'text',[],{palette:{version:2,mode:'text',colors:['#ff0000'],...settings}});}})),...['count','percent'].flatMap(autoMotifMode=>[1,33,100].map(autoMotifPercent=>({id:'automatic-motif-'+autoMotifMode+'-'+autoMotifPercent,edit:world=>{const settings={motifMapping:true,autoMotifColor:true,autoMotifMode,autoMotifPercent,autoMotifCount:3};configureImageColorRule(world,undefined,settings,true);writePaint(world,'text',[],{palette:{version:2,mode:'text',colors:['#ff0000'],...settings}});}}))),{id:'subpixel-ripple-width',edit:world=>{world.scene??=defaultScene();world.scene.vfx.ripples=normalizeRipples({movement:{width:.1},click:{width:.3}});}}];
