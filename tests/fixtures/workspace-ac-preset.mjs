import {configureImageColorRule} from '../../src/scene/autoColors.ts';
import {captureAutoColorPreset,recoverAutoColorPresets} from '../../src/scene/autoColorPresets.ts';
import {DEFAULT_AC_GLOW} from '../../src/properties/uiEmission.ts';
import {imageV2Palette} from '../../src/scene/imageV2Settings.ts';
import {acInkMaterial} from '../../src/properties/acSourceInk.ts';
import {writePaint} from '../../src/core/appearance.ts';

export function editHierarchicalPreset(world){
 configureImageColorRule(world,undefined,{
  motifCustomColor:'#123456',
  inkFilters:{shared:{},components:{background:{local:{color:'#345678',backgroundAutoColor:true,backgroundAutoExcludeNeutral:true,backgroundRawHue:true}},borderGlow:{local:{clipInterior:true,clipInteriorMode:'spatial'}}}},
  motifGlow:{...DEFAULT_AC_GLOW,stops:5},
  glowProfiles:{'ordinary:glyphGlow':{...DEFAULT_AC_GLOW,stops:4,propagation:'separate'},'motif:borderGlow':{...DEFAULT_AC_GLOW,stops:7}},
  paintTuning:{'ordinary:text':{brightness:.6,transparency:.3,material:{...acInkMaterial(),edgeSaturationGap:.25,edgeSaturationGapConditional:true}}},
 },true);
 const rule=world.appearance.imageColors.default;
 rule.paintLocks=['ordinary:borderGlow'];
 writePaint(world,'text',[],{palette:{...imageV2Palette(rule.imageV2),version:2,mode:'text',colors:['#123456'],weights:[1],dominantChromaticColor:'#123456',backgroundColorCandidates:['#eeeeee','#123456']}},'automatic');
 const preset=captureAutoColorPreset(world,undefined,'image','Hierarchical');
 recoverAutoColorPresets(world,{image:[preset]});
 return preset;
}
