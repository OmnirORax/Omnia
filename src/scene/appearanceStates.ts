import {DEFAULT_TEXT_FONT} from '../properties/defaultFont.ts';
import {addStructure,locate,type World,type Origin,type Vec3,type Structure} from '../core/model.ts';
import {authoredTextPaint,writePaint} from '../core/appearance.ts';
import {autoColorKey,type AutoColorRule} from './autoColors.ts';
import {snapshotInkFilters} from './presetInkLibrary.ts';
import {sameValue} from '../core/equality.ts';
import {compareStates} from '../composer/runtime/ui/statePatches.ts';
import {validateAppearanceState,appearanceStateTypography,DEFAULT_STATE_FONT,type AppearanceState} from './appearanceStateData.ts';

// Editor inspection is not an authored appearance response. Keep legacy
// fields readable, but never let a capture change the destination's editor.
const diagnosticKeys=['debugPattern','diagnosticContrast','diagnosticContour','diagnosticClassification','diagnosticLinear','diagnosticNative'] as const;
function appearanceRuleConfig(rule:AutoColorRule|null|undefined):AutoColorRule|null{
 if(!rule)return null;
 const {paintLocks:_locks,paintLocksVersion:_locksVersion,...config}=rule;
 if(!config.imageV2)return config;
 const imageV2={...config.imageV2};
 for(const key of diagnosticKeys)delete imageV2[key];
 return {...config,imageV2};
}
function restoreAppearanceRule(saved:AutoColorRule|null,before?:AutoColorRule):AutoColorRule|null{
 const rule=appearanceRuleConfig(saved);if(!rule)return null;
 if(before?.paintLocks!==undefined)rule.paintLocks=before.paintLocks;
 if(before?.paintLocksVersion!==undefined)rule.paintLocksVersion=before.paintLocksVersion;
 if(rule.imageV2&&before?.imageV2)for(const key of diagnosticKeys)
  if(before.imageV2[key]!==undefined)rule.imageV2[key]=before.imageV2[key];
 return rule;
}
export function appearanceStateConfig(state:AppearanceState):AppearanceState{
 return {...state,rule:appearanceRuleConfig(state.rule)};
}
/** Read-only projection for matching; do not clone or serialize large authored assets. */
export function appearanceStateView(world:World,origin?:Origin):AppearanceState{
 if(origin&&!locate(world,origin))throw Error('Appearance destination no longer exists.');
 const current=appearanceRuleConfig(world.appearance?.imageColors?.[autoColorKey(origin)]);
 const filters=current?.imageV2?.inkFilters;
 const rule=current&&filters?{...current,imageV2:{...current.imageV2,inkFilters:snapshotInkFilters(world,filters)}}:current;
 const {font,fontName,fontSize,embolden}=authoredTextPaint(world,origin);
 return {kind:'ac',version:1,rule,typography:{font:font===DEFAULT_TEXT_FONT?DEFAULT_STATE_FONT:font,fontName,fontSize,embolden}};
}
/** Only an actual save owns a detached, validated copy of the projection. */
export function captureAppearanceState(world:World,origin?:Origin):AppearanceState{
 const state=JSON.parse(JSON.stringify(appearanceStateView(world,origin))) as AppearanceState;
 validateAppearanceState(state);
 return state;
}
export function applyAppearanceState(world:World,state:AppearanceState,origin?:Origin){
 if(origin&&!locate(world,origin))throw Error('Appearance destination no longer exists.');
 const saved=structuredClone(state);validateAppearanceState(saved);
 const key=autoColorKey(origin),before=world.appearance?.imageColors?.[key];
 const rule=restoreAppearanceRule(saved.rule,before);
 if(!sameValue(before??null,rule)){
  world.appearance??={};
  const rules={...world.appearance.imageColors};
  if(rule)rules[key]=rule;else delete rules[key];
  world.appearance.imageColors=rules;
 }
 writePaint(world,origin?'nodeText':'text',origin?[origin]:[],appearanceStateTypography(saved.typography),'automatic');
}
/** A node owns its own immutable-by-convention capture; no live link to Main. */
export function saveAppearanceStateNode(world:World,origin:Origin|undefined,position:Vec3):Structure{
 const state=captureAppearanceState(world,origin);
 const existing=world.nodes.find(n=>n.appearanceState&&sameValue(appearanceStateConfig(n.appearanceState),state));
 if(existing)return existing;
 const node=addStructure(world,position);
 node.appearanceState=state;
 node.label='Appearance state';
 return node;
}
export function compareAppearanceStates(nodes:readonly Structure[]){
 return compareStates(nodes.flatMap(node=>node.appearanceState?[appearanceStateConfig(node.appearanceState)]:[]));
}
