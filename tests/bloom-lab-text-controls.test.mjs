import test from 'node:test';
import assert from 'node:assert/strict';
import {createLightTargets} from '../src/scene/bloomLabText.mjs';
const initial={stops:0,uniform:0,spread:20,bias:-1,highlight:0,cap:false};
test('three independent memories restore slider positions and apply only to enabled targets',()=>{
 const c=createLightTargets(initial);
 assert.equal(c.mode(),'text');assert.deepEqual(c.values(),initial);
 const a={...initial,spread:40,stops:5};c.update(a);
 assert.deepEqual(c.get('text'),a);assert.deepEqual(c.get('dot'),initial);
 c.enable('text',false);assert.equal(c.mode(),'none');
 assert.deepEqual(c.enable('dot',true),initial);
 const b={...initial,spread:60,highlight:1};c.update(b);
 assert.deepEqual(c.get('text'),a);assert.deepEqual(c.get('dot'),b);
 assert.deepEqual(c.enable('text',true),initial);assert.equal(c.mode(),'shared');
 const both={...initial,spread:90,uniform:2,cap:true};c.update(both);
 assert.deepEqual(c.get('text'),both);assert.deepEqual(c.get('dot'),both);
 assert.deepEqual(c.enable('dot',false),a);assert.deepEqual(c.get('text'),a);assert.deepEqual(c.get('dot'),both);
 assert.deepEqual(c.enable('dot',true),both);
 assert.deepEqual(c.enable('text',false),b);assert.deepEqual(c.get('dot'),b);assert.deepEqual(c.get('text'),both);
 assert.deepEqual(c.enable('text',true),both);
});
test('both frozen ignores slider changes without losing any saved values',()=>{
 const c=createLightTargets(initial),a={...initial,spread:50};c.update(a);c.enable('text',false);
 c.update({...initial,spread:180});
 assert.deepEqual(c.values(),a);assert.deepEqual(c.get('text'),a);assert.deepEqual(c.get('dot'),initial);
 assert.deepEqual(c.enable('text',true),a);
});
test('sampling updates the dot-only preset, not text or shared memory',()=>{
 const c=createLightTargets(initial),a={...initial,spread:70,cap:true},b={...initial,spread:30};
 c.update(a);c.enable('text',false);c.enable('dot',true);c.update(b);
 assert.deepEqual(c.sampleText(),a);assert.deepEqual(c.get('dot'),a);assert.equal(c.mode(),'dot');
 c.enable('text',true);assert.deepEqual(c.values(),initial);
 c.enable('dot',false);assert.deepEqual(c.values(),a);
 c.sampleText();assert.deepEqual(c.get('dot'),a);
 c.enable('text',false);assert.deepEqual(c.enable('dot',true),a);
});
test('shared mode sampling leaves solo presets unchanged',()=>{
 const c=createLightTargets(initial),a={...initial,spread:50};
 c.update(a);c.enable('dot',true);c.update({...initial,spread:100});c.sampleText();
 assert.deepEqual(c.enable('dot',false),a);
});
