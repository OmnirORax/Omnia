import {addStructure} from '../../src/core/model.ts';
import {writePaint} from '../../src/core/appearance.ts';
import {authoredWorkspaceFixtures} from './workspace-appearance.mjs';

import {editHierarchicalPreset} from './workspace-ac-preset.mjs';
import {configureImageColorRule} from '../../src/scene/autoColors.ts';
import {DEFAULT_UI_EMISSION} from '../../src/properties/uiEmission.ts';

export const workspaceFixtures=[...authoredWorkspaceFixtures(addStructure,writePaint),{id:'hierarchical-ac-preset',edit:world=>{editHierarchicalPreset(world);}},...['off','contour'].flatMap(textEffect=>['off','outer-stroke','edge-gap'].map(edgeContrast=>({
 id:'core-color-'+textEffect+'-'+edgeContrast,edit:world=>configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,textEffect,edgeContrast,edgeSaturationGap:-1,edgeHueGap:.5,edgeContrastStrength:.4,edgeExcludeBW:true}},true)
}))),...['min','max'].map((boundary,index)=>({
 id:'document-font-size-'+boundary,edit:world=>{
  const node=addStructure(world,[0,0,0],1);
  writePaint(world,'text',[],{fontSize:24,documentFontSize:index?72:6});
  writePaint(world,'nodeText',[node.origin],{documentFontSize:index?6:72});
 }
}))];
