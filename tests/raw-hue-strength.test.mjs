import test from 'node:test';
import assert from 'node:assert/strict';
import {acHueRGB,acRawHueStrength,DEFAULT_AC_GLOW,validACGlow} from '../src/properties/uiEmission.ts';
import {createInkFilter,coupleInkFilter,editLocalInkFilter,resolveGlowFilterTuning,validInkFilterProfiles} from '../src/scene/inkFilterProfiles.ts';
import {captureGlowResponse,editGlowResponses,glowLeafProfile} from '../src/scene/imageV2Settings.ts';

test('raw hue is a continuous saturation effect with unchanged legacy endpoints',()=>{
 const rgb=[.5,.75,1],glow={...DEFAULT_AC_GLOW,sourceMode:'hue'};
 assert.equal(acRawHueStrength(glow),1);
 assert.deepEqual(acHueRGB(rgb,acRawHueStrength(glow)),[0,.5,1]);
 assert.deepEqual(acHueRGB(rgb,acRawHueStrength({...glow,rawHueStrength:.5})),[.25,.625,1]);
 assert.deepEqual(acHueRGB(rgb,acRawHueStrength({...glow,rawHueStrength:0})),rgb);
 assert.deepEqual(acHueRGB([.4,.4,.4],.5),[.4,.4,.4]);
 for(const sourceMode of ['rgb','hueShift'])assert.equal(acRawHueStrength({...glow,sourceMode,rawHueStrength:.5}),0);
 for(const rawHueStrength of [0,.5,1])assert.ok(validACGlow({...glow,rawHueStrength}));
 for(const rawHueStrength of [-.1,1.1,NaN,'0.5'])assert.equal(validACGlow({...glow,rawHueStrength}),false);
});

test('raw hue strength survives carrier edits, source switches and preset links',()=>{
 const initial={glowProfiles:{glyphGlow:{...DEFAULT_AC_GLOW,sourceMode:'hue'}}};
 assert.equal(captureGlowResponse(initial,'ordinary','glyphGlow').rawHueStrength,1);
 const first=editGlowResponses(initial,['ordinary:glyphGlow'],{rawHueStrength:.35});
 const settings=JSON.parse(JSON.stringify({...initial,inkFilters:first.filters,glowProfiles:first.profiles}));
 assert.ok(validInkFilterProfiles(settings.inkFilters));
 assert.ok(Math.abs(glowLeafProfile(settings,'ordinary','glyphGlow').rawHueStrength-.35)<1e-10);
 const switched=editGlowResponses(settings,['ordinary:glyphGlow'],{sourceMode:'rgb'});
 const restored=editGlowResponses({...settings,inkFilters:switched.filters},['ordinary:glyphGlow'],{sourceMode:'hue'});
 assert.ok(Math.abs(acRawHueStrength(glowLeafProfile({...settings,inkFilters:restored.filters},'ordinary','glyphGlow'))-.35)<1e-10);
 const {id,profiles}=createInkFilter(undefined,'Partial raw hue',{sourceMode:'hue',rawHueStrength:.5});
 const linked=coupleInkFilter(profiles,'glyphGlow',id,{});
 assert.equal(resolveGlowFilterTuning(linked,'glyphGlow').rawHueStrength,.5);
 const local=editLocalInkFilter(linked,['glyphGlow'],{rawHueStrength:.25});
 assert.equal(resolveGlowFilterTuning(local,'glyphGlow').rawHueStrength,.25);
});
