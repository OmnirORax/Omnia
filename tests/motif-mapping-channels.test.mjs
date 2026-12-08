import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyWorld} from '../src/core/model.ts';
import {AUTO_COLOR_CHANNELS} from '../src/scene/autoColorChannels.ts';
import {configureImageColorRule,configureMotifMapping,motifMappingEnabled,ruleAuto,setMotifMappingChannel} from '../src/scene/autoColors.ts';
import {DEFAULT_UI_EMISSION} from '../src/properties/uiEmission.ts';

const rule=world=>world.appearance?.imageColors?.default;
const selected=world=>AUTO_COLOR_CHANNELS.filter(channel=>ruleAuto(rule(world),channel));

test('each motif channel can activate mapping exclusively from off',()=>{
 for(const channel of AUTO_COLOR_CHANNELS){
  const world=emptyWorld();
  setMotifMappingChannel(world,undefined,channel,true);
  assert.equal(motifMappingEnabled(rule(world)),true);
  assert.deepEqual(selected(world),[channel]);
 }
});

test('active motif channels toggle independently and the master still restores its selection',()=>{
 const world=emptyWorld();
 setMotifMappingChannel(world,undefined,'background',true);
 setMotifMappingChannel(world,undefined,'text',true);
 assert.deepEqual(selected(world),['text','background']);
 setMotifMappingChannel(world,undefined,'text',false);
 configureMotifMapping(world,undefined,{},false);
 assert.deepEqual(selected(world),[]);
 configureMotifMapping(world,undefined,{},true);
 assert.deepEqual(selected(world),['background']);
 configureMotifMapping(world,undefined,{},false);
 setMotifMappingChannel(world,undefined,'icon',true);
 assert.deepEqual(selected(world),['icon']);
});

test('selecting a motif channel switches from AC without inheriting its channel selection',()=>{
 const world=emptyWorld();
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true}},true);
 setMotifMappingChannel(world,undefined,'border',true);
 assert.equal(motifMappingEnabled(rule(world)),true);
 assert.deepEqual(selected(world),['border']);
 assert.equal(rule(world).imageV2.uiEmission.enabled,false);
 assert.deepEqual(rule(world).inactiveManual.ac,[]);
});
