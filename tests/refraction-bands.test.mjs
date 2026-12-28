import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeRipples,refractionShape,refractionMotion,refractionControlValue,REFRACTION_TIMING_KEYS,REFRACTION_MOTION_KEYS,setRefractionMode,setRefractionValue,setRippleEffectEnabled,setRippleControl,setRippleLinkMode,rippleLinkMode} from '../src/scene/rippleSettings.ts';
import {writeRippleBands,rippleLifetime,sampleRippleMovement,resetEditedRippleCarry,RIPPLE_INSTANCE_STRIDE as stride} from '../src/scene/rippleBands.ts';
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


test('independent refraction owns every shared wave and movement control across reload and mode changes',()=>{
 const p=normalizeRipples({movement:{speed:100,width:20,spacing:40,velocity:.2}}).movement;
 setRefractionMode(p,'independent');
 const original={...p};
 const edits={speed:450,life:2,waves:4,wavelength:60,dissipation:2,width:30,spacing:20,velocity:.8};
 for(const [key,value] of Object.entries(edits)){
  setRefractionValue(p,key,value);
  assert.equal(p[key],original[key],key+' must not change emission');
  assert.equal(refractionControlValue(p,key),value);
 }
 p.spacing=70;p.velocity=.1;p.speed=300;
 assert.deepEqual(refractionMotion(p),{spacing:20,velocity:.8});
 assert.equal(refractionShape(p).speed,450);
 setRefractionMode(p,'linked');
 for(const key of [...REFRACTION_TIMING_KEYS,...REFRACTION_MOTION_KEYS])assert.equal(refractionControlValue(p,key),p[key],key+' follows emission when linked');
 assert.equal(refractionShape(p).width,30,'width is always effect-specific');
 const saved=normalizeRipples(JSON.parse(JSON.stringify({movement:p}))).movement;
 setRefractionMode(saved,'independent');
 for(const [key,value] of Object.entries(edits))assert.equal(refractionControlValue(saved,key),value,key+' restored after relinking and reopening');
 const old=normalizeRipples({movement:{spacing:73,velocity:.6,refractionConfig:{mode:'independent'}}}).movement;
 assert.deepEqual(refractionMotion(old),{spacing:73,velocity:.6},'old independent saves begin with their existing movement values');
 old.spacing=40;assert.equal(refractionMotion(old).spacing,73);
 assert.deepEqual(normalizeRipples({movement:{refractionConfig:{mode:'independent',motion:{spacing:0,velocity:2}}}}).movement.refractionConfig.motion,{spacing:8,velocity:1});
});
test('movement sampling separates emission and refraction and merges coincident linked marks',()=>{
 const p=normalizeRipples({movement:{enabled:true,spacing:20,velocity:0}}).movement;
 const carry={emission:0,refraction:0},marks=[];
 const sample=(distance)=>sampleRippleMovement(distance,0,p,refractionMotion(p),carry,128,(...mark)=>marks.push(mark));
 sample(45);
 assert.deepEqual(marks,[[20,1,1],[40,1,1]],'linked paths share one event per mark');
 setRefractionMode(p,'independent');setRefractionValue(p,'spacing',10);setRefractionValue(p,'velocity',1);
 carry.emission=carry.refraction=0;marks.length=0;sample(45);
 assert.deepEqual(marks,[[10,0,.35],[20,1,.35],[30,0,.35],[40,1,.35]]);
 marks.length=0;sample(15);
 assert.deepEqual(marks,[[5,0,.35],[15,1,.35]],'each stream preserves its own phase between pointer moves');
 p.emission=false;carry.emission=carry.refraction=0;marks.length=0;sample(20);
 assert.deepEqual(marks,[[10,0,.35],[20,0,.35]],'refraction-only motion uses its own settings');
 p.emission=true;p.refraction=false;carry.emission=carry.refraction=0;marks.length=0;sample(20);
 assert.deepEqual(marks,[[20,1,0]]);
});
test('effect-specific movement events render only their own bands and lifetimes',()=>{
 const p=normalizeRipples({movement:{enabled:true,speed:100,life:1,waves:1}}).movement;
 setRefractionMode(p,'independent');setRefractionValue(p,'life',2);setRefractionValue(p,'speed',200);
 const ref=refractionShape(p),data=new Float32Array(stride*10);
 assert.equal(writeRippleBands(data,0,20,20,0,.2,0,p,ref,.5),stride);
 assert.equal(data[3],0);assert.ok(data[5]>0);assert.equal(data[4],40);
 assert.equal(writeRippleBands(data,0,20,20,0,.2,1,p,ref,0),stride);
 assert.ok(data[3]>0);assert.equal(data[5],0);assert.equal(data[2],20);
 assert.equal(rippleLifetime(p,ref,true,false),1);assert.equal(rippleLifetime(p,ref,false,true),2);
 assert.equal(writeRippleBands(data,0,20,20,0,1.5,1,p,ref,0),0);
});

test('panel link choice separates both triggers and both editing directions',()=>{
 const settings=normalizeRipples({movement:{width:12,speed:100},click:{width:24,speed:200}});
 assert.equal(rippleLinkMode(settings),'linked');
 for(const p of [settings.movement,settings.click]){
  const width=p.width;
  assert.equal(setRippleControl(p,'emission','width',width+5),true);
  assert.equal(refractionShape(p).width,width,'emission width never overwrites refraction');
  assert.equal(setRippleControl(p,'refraction','speed',900),false,'linked timing is read-only on refraction');
 }
 setRippleLinkMode(settings,'independent');
 assert.equal(rippleLinkMode(settings),'independent');
 for(const p of [settings.movement,settings.click]){
  const base=p.speed;
  setRippleControl(p,'refraction','speed',450);
  assert.equal(p.speed,base);
  setRippleControl(p,'emission','speed',550);
  assert.equal(refractionShape(p).speed,450);
  setRippleControl(p,'refraction','width',40);
  assert.notEqual(p.width,40);
 }
 setRippleLinkMode(settings,'linked');
 assert.equal(rippleLinkMode(settings),'linked');
 for(const p of [settings.movement,settings.click]){
  assert.equal(refractionShape(p).speed,550);
  assert.equal(refractionShape(p).width,40);
 }
 const restored=normalizeRipples(JSON.parse(JSON.stringify(settings)));
 setRippleLinkMode(restored,'independent');
 for(const p of [restored.movement,restored.click])assert.equal(refractionShape(p).speed,450);
});
test('editing independent movement spacing leaves the companion phase intact',()=>{
 const previous=normalizeRipples({movement:{enabled:true,spacing:40,refractionConfig:{mode:'independent',motion:{spacing:20,velocity:.4}}}}).movement;
 const next=normalizeRipples({movement:previous}).movement,carry={emission:15,refraction:7};
 setRippleControl(next,'refraction','spacing',30);
 assert.equal(resetEditedRippleCarry(previous,next,refractionMotion(previous),refractionMotion(next),carry),false);
 assert.deepEqual(carry,{emission:15,refraction:0});
 carry.refraction=9;setRippleControl(next,'emission','spacing',60);
 resetEditedRippleCarry(previous,next,refractionMotion(next),refractionMotion(next),carry);
 assert.deepEqual(carry,{emission:0,refraction:9});
 carry.emission=11;carry.refraction=9;
 const linked=normalizeRipples({movement:next}).movement;setRefractionMode(linked,'linked');
 resetEditedRippleCarry(next,linked,refractionMotion(next),refractionMotion(linked),carry);
 assert.deepEqual(carry,{emission:11,refraction:11},'relinking merges movement phases again');
});
