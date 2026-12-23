import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeRipples,refractionShape,setRefractionMode,setRefractionValue,setRippleEffectEnabled} from '../src/scene/rippleSettings.ts';
import {writeRippleBands,rippleLifetime,RIPPLE_INSTANCE_STRIDE as stride} from '../src/scene/rippleBands.ts';
test('linked refraction shares timing; independent mode retains its width and timing across switches',()=>{
 const p=normalizeRipples({click:{speed:100,width:20}}).click;
 assert.equal(p.refractionConfig,undefined);assert.equal(refractionShape(p).width,20);
 setRefractionValue(p,'width',40);p.speed=200;assert.equal(refractionShape(p).speed,200);assert.equal(refractionShape(p).width,40);
 setRefractionMode(p,'independent');setRefractionValue(p,'speed',400);setRefractionValue(p,'life',2);p.speed=300;
 assert.equal(refractionShape(p).speed,400);assert.equal(refractionShape(p).life,2);
 setRefractionMode(p,'linked');assert.equal(refractionShape(p).speed,300);
 setRefractionMode(p,'independent');assert.equal(refractionShape(p).speed,400);
 const saved=normalizeRipples({click:p});assert.deepEqual(normalizeRipples(saved),saved);
 assert.equal(normalizeRipples({click:{refractionConfig:{mode:'independent',width:-2,timing:{waves:999}}}}).click.refractionConfig.width,.1);
 assert.equal(normalizeRipples({click:{refractionConfig:{mode:'independent',timing:{waves:999}}}}).click.refractionConfig.timing.waves,5);
});
test('refraction and emission activate independently without turning on the other effect',()=>{
 const p=normalizeRipples(undefined).movement;setRippleEffectEnabled(p,'refraction',true);
 assert.equal(p.enabled,true);assert.equal(p.emission,false);setRippleEffectEnabled(p,'emission',true);
 assert.equal(p.refraction,true);setRippleEffectEnabled(p,'refraction',false);assert.equal(p.enabled,true);
 setRippleEffectEnabled(p,'emission',false);assert.equal(p.enabled,false);
});
test('linked waves share one band; independent radii split only when disjoint and preserve each lifetime',()=>{
 const p=normalizeRipples({click:{speed:100,life:1,width:10,spread:0,waves:1}}).click;
 const data=new Float32Array(stride*10);
 const pack=age=>writeRippleBands(data,0,20,20,1,age,1,p,refractionShape(p));
 assert.equal(pack(.2),stride);
 assert.equal(data[2],20);assert.equal(data[4],20);assert.equal(data[6],13);assert.equal(data[7],27);
 setRefractionMode(p,'independent');setRefractionValue(p,'speed',400);setRefractionValue(p,'life',2);
 assert.equal(pack(.01),stride,'overlap combines both effects');
 assert.equal(pack(.2),stride*2,'disjoint rings do not rasterize the empty gap');assert.equal(data[2],20);assert.equal(data[4],80);
 assert.equal(data[7],27);assert.equal(data[stride+6],73);
 assert.equal(rippleLifetime(p,refractionShape(p)),2);assert.equal(pack(1.5),stride);assert.equal(data[3],0);assert.ok(data[5]>0);
 p.refraction=false;assert.equal(pack(1.5),0);
});
