import type {World,Origin} from '../core/model.ts';
import type {IntensityMode} from './acIntensity.ts';

export type ACSpreadTarget='emission'|'texture'|'both';
export type ACSliderModes={intensity:IntensityMode;spread:ACSpreadTarget};
export type ACEditorSettings={global?:ACSliderModes;node?:ACSliderModes};
const defaults:Readonly<ACSliderModes>=Object.freeze({intensity:'proportional',spread:'emission'});
export const acSliderModes=(world:World,origin?:Origin):Readonly<ACSliderModes>=>world.appearance?.acEditor?.[origin?'node':'global']??defaults;
export function setACSliderModes(world:World,delta:Partial<ACSliderModes>,origin?:Origin){
 world.appearance={...world.appearance,acEditor:{...world.appearance?.acEditor,[origin?'node':'global']:{...acSliderModes(world,origin),...delta}}};
}
export function validACEditor(value:unknown):value is ACEditorSettings{
 return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([key,v])=>
  (key==='global'||key==='node')&&!!v&&typeof v==='object'&&Object.keys(v).length===2&&
  (v.intensity==='uniform'||v.intensity==='proportional')&&['emission','texture','both'].includes(v.spread));
}
