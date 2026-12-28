import {DEFAULT_TEXT_FONT} from '../properties/defaultFont.ts';
import type {AutoColorRule} from './autoColors.ts';
import {inkBindingIds,libraryInkId} from './inkFilterProfiles.ts';
import {validateAppearance,validatePaint,type Paint} from '../properties/visual.ts';

/** Saved authored AC/M configuration; derived wallpaper pixels and UI sessions
 * never enter this payload. Node origin supplies identity. */
export type AppearanceState={kind:'ac';version:1;rule:AutoColorRule|null;typography:Pick<Paint,'font'|'fontName'|'fontSize'|'embolden'>};
// The bundled font is already part of the application, not snapshot payload.
export const DEFAULT_STATE_FONT='builtin:default';
export function appearanceStateTypography(typography:AppearanceState['typography']):Paint{
 return {...typography,font:typography.font===DEFAULT_STATE_FONT?DEFAULT_TEXT_FONT:typography.font,fontName:typography.fontName};
}
export function validateAppearanceState(value:unknown):asserts value is AppearanceState{
 const s=value as AppearanceState;
 if(!s||typeof s!=='object'||Array.isArray(s)||s.kind!=='ac'||s.version!==1||!Object.hasOwn(s,'rule')||Object.keys(s).some(k=>!['kind','version','rule','typography'].includes(k))||
  !s.typography||typeof s.typography!=='object'||Array.isArray(s.typography)||Object.keys(s.typography).some(k=>!['font','fontName','fontSize','embolden'].includes(k)))throw Error('Invalid saved appearance state.');
 if(s.rule!==null){
  if(!s.rule||typeof s.rule!=='object'||Array.isArray(s.rule)||Object.keys(s.rule).some(k=>!['enabled','inherit','manual','inactiveManual','imageV2','acChannels','paintLocks','paintLocksVersion'].includes(k)))throw Error('Invalid saved appearance rule.');
  validateAppearance({imageColors:{default:s.rule}});
  const profiles=s.rule.imageV2?.inkFilters;
  if(profiles&&(Object.keys(profiles.shared).some(libraryInkId)||Object.values(profiles.components).flatMap(inkBindingIds).some(libraryInkId)))throw Error('Saved appearance state must be independent of workspace preset references.');
 }
 validatePaint(appearanceStateTypography(s.typography),true);
}
