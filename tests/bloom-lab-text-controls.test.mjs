import test from 'node:test';
import assert from 'node:assert/strict';
import {createLightTargets} from '../src/scene/bloomLabText.mjs';
const initial={stops:0,uniform:0,spread:20,bias:-1,highlight:0};
test('matching frozen reference at startup; only enabled targets respond',()=>{
 const c=createLightTargets(initial);
 assert.equal(c.get('dot').spread,20);assert.equal(c.get('dot').stops,0);
 assert.equal(c.enabled('text'),true);assert.equal(c.enabled('dot'),false);
 const a={...initial,spread:40,stops:5};c.update(a);
 assert.deepEqual(c.get('text'),a);assert.equal(c.get('dot').spread,20);
 c.enable('text',false,a);c.enable('dot',true,a);
 const b={...a,spread:60,highlight:1};c.update(b);
 assert.deepEqual(c.get('text'),a);assert.deepEqual(c.get('dot'),b);
 c.enable('text',true,b);assert.deepEqual(c.get('text'),b);
 c.enable('dot',false,b);c.enable('text',false,b);c.update(initial);
 assert.deepEqual(c.get('text'),b);assert.deepEqual(c.get('dot'),b);
 c.enable('dot',true,initial);c.enable('text',true,initial);
 assert.deepEqual(c.get('text'),initial);assert.deepEqual(c.get('dot'),initial);
});
test('click sampling copies frozen text settings without altering shared controls',()=>{
 const c=createLightTargets(initial),next={...initial,spread:70};
 c.enable('text',false,initial);c.enable('dot',true,initial);c.update(next);
 c.sampleText(next);assert.equal(c.enabled('dot'),false);assert.deepEqual(c.get('dot'),initial);
 c.update({...next,stops:8});assert.deepEqual(c.get('dot'),initial);
 c.enable('text',true,next);c.enable('dot',true,next);c.sampleText(next);
 assert.equal(c.enabled('dot'),true);assert.deepEqual(c.get('dot'),next);
});

test('source cap follows the target toggles and text sampling',()=>{
 const c=createLightTargets({...initial,cap:false}),next={...initial,cap:true};
 c.update(next);assert.equal(c.get('text').cap,true);assert.equal(c.get('dot').cap,false);
 c.sampleText(next);assert.equal(c.get('dot').cap,true);
 c.update({...next,cap:false});assert.equal(c.get('dot').cap,true);assert.equal(c.get('text').cap,false);
});
