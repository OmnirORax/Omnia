import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeRipples} from '../src/scene/rippleSettings.ts';

test('click and movement activation are independent, with click available by default',()=>{
 const defaults=normalizeRipples(undefined);
 assert.equal(defaults.click.enabled,true);
 assert.equal(defaults.movement.enabled,false);
 const explicit=normalizeRipples({movement:{enabled:true},click:{enabled:false}});
 assert.equal(explicit.movement.enabled,true);
 assert.equal(explicit.click.enabled,false);
 assert.deepEqual(normalizeRipples(explicit),explicit);
});
test('wave counts and timings remain bounded on imported settings',()=>{
 const r=normalizeRipples({click:{waves:500,life:0,speed:Infinity}});
 assert.equal(r.click.waves,5);
 assert.equal(r.click.life,.15);
 assert.equal(r.click.speed,340);
});

test('both ripple presets preserve subpixel wave widths and clamp at .1 px',()=>{
 const r=normalizeRipples({movement:{width:0},click:{width:.3}});
 assert.equal(r.movement.width,.1);assert.equal(r.click.width,.3);
 assert.deepEqual(normalizeRipples(r),r);
});
