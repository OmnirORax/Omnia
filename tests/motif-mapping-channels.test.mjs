import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyWorld} from '../src/core/model.ts';
import {AUTO_COLOR_CHANNELS} from '../src/scene/autoColorChannels.ts';
import {configureImageColorRule,configureMotifMapping,motifMappingEnabled,motifMappingChannel,ruleAuto,setMotifMappingChannel} from '../src/scene/autoColors.ts';
import {DEFAULT_UI_EMISSION} from '../src/properties/uiEmission.ts';
import {imageV2Palette,motifMapped} from '../src/scene/imageV2Settings.ts';
const rule=world=>world.appearance?.imageColors?.default;
const mapped=world=>AUTO_COLOR_CHANNELS.filter(channel=>motifMappingChannel(rule(world),channel));
const automatic=world=>AUTO_COLOR_CHANNELS.filter(channel=>ruleAuto(rule(world),channel));

test('each motif channel can activate mapping exclusively from off using AC',()=>{
 for(const channel of AUTO_COLOR_CHANNELS){
  const world=emptyWorld();
  setMotifMappingChannel(world,undefined,channel,true);
  assert.equal(motifMappingEnabled(rule(world)),true);
  assert.deepEqual(mapped(world),[channel]);
  assert.deepEqual(automatic(world),[channel]);
  assert.equal(rule(world).imageV2.uiEmission.enabled,true);
 }
});
test('motif channel switching preserves active AC and restores raw inheritance',()=>{
 const world=emptyWorld();
 const uiEmission={...DEFAULT_UI_EMISSION,enabled:true,fillGain:1.6};
 configureImageColorRule(world,undefined,{uiEmission},true);
 setMotifMappingChannel(world,undefined,'background',true);
 assert.deepEqual(mapped(world),['background']);
 assert.deepEqual(automatic(world),AUTO_COLOR_CHANNELS);
 setMotifMappingChannel(world,undefined,'text',true);
 assert.deepEqual(mapped(world),['text','background']);
 configureMotifMapping(world,undefined,{},false);
 assert.deepEqual(mapped(world),[]);
 assert.deepEqual(automatic(world),AUTO_COLOR_CHANNELS);
 assert.deepEqual(rule(world).imageV2.uiEmission,uiEmission);
 configureMotifMapping(world,undefined,{},true);
 assert.deepEqual(mapped(world),['text','background']);
 assert.equal(motifMapped(imageV2Palette(rule(world).imageV2),'text'),true);
 assert.equal(motifMapped(imageV2Palette(rule(world).imageV2),'textGlow'),false);
});
test('pattern selection is independent of motif classification',()=>{
 const world=emptyWorld();
 configureMotifMapping(world,undefined,{centerImagePixels:true,motifFit:true});
 assert.equal(motifMappingEnabled(rule(world)),false);
 const p=imageV2Palette(rule(world).imageV2);
 assert.equal(p.centerImagePixels,true);assert.equal(p.motifFit,true);
 assert.equal(p.uiEmission.enabled,true);
});
