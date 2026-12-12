import {DEFAULT_TEXT_FONT} from '../properties/defaultFont.ts';
import {addStructure,locate,type World,type Origin,type Vec3,type Structure} from '../core/model.ts';
import {authoredTextPaint,writePaint} from '../core/appearance.ts';
import {autoColorKey} from './autoColors.ts';
import {snapshotInkFilters} from './presetInkLibrary.ts';
import {sameValue} from '../core/equality.ts';
import {compareStates} from '../composer/runtime/ui/statePatches.ts';
import {validateAppearanceState,appearanceStateTypography,DEFAULT_STATE_FONT,type AppearanceState} from './appearanceStateData.ts';

/** Capture only the appearance owner, not the whole world or its generated palette. */
export function captureAppearanceState(world:World,origin?:Origin):AppearanceState{
 if(origin&&!locate(world,origin))throw Error('Appearance destination no longer exists.');
 const current=world.appearance?.imageColors?.[autoColorKey(origin)]??null;
 const filters=current?.imageV2?.inkFilters;
 const rule=current&&filters?{...current,imageV2:{...current.imageV2,inkFilters:snapshotInkFilters(world,filters)}}:current;
 const {font,fontName,fontSize,embolden}=authoredTextPaint(world,origin);
 const state=JSON.parse(JSON.stringify({kind:'ac',version:1,rule,typography:{font:font===DEFAULT_TEXT_FONT?DEFAULT_STATE_FONT:font,fontName,fontSize,embolden}})) as AppearanceState;
 validateAppearanceState(state);
 return state;
}
export function applyAppearanceState(world:World,state:AppearanceState,origin?:Origin){
 if(origin&&!locate(world,origin))throw Error('Appearance destination no longer exists.');
 const saved=structuredClone(state);validateAppearanceState(saved);
 const key=autoColorKey(origin),before=world.appearance?.imageColors?.[key];
 if(!sameValue(before??null,saved.rule)){
  world.appearance??={};
  const rules={...world.appearance.imageColors};
  if(saved.rule)rules[key]=saved.rule;else delete rules[key];
  world.appearance.imageColors=rules;
 }
 writePaint(world,origin?'nodeText':'text',origin?[origin]:[],appearanceStateTypography(saved.typography),'automatic');
}
/** A node owns its own immutable-by-convention capture; no live link to Main. */
export function saveAppearanceStateNode(world:World,origin:Origin|undefined,position:Vec3):Structure{
 const state=captureAppearanceState(world,origin);
 const existing=world.nodes.find(n=>n.appearanceState&&sameValue(n.appearanceState,state));
 if(existing)return existing;
 const node=addStructure(world,position);
 node.appearanceState=state;
 node.label='Appearance state';
 return node;
}
export function compareAppearanceStates(nodes:readonly Structure[]){
 return compareStates(nodes.flatMap(node=>node.appearanceState?[node.appearanceState]:[]));
}
