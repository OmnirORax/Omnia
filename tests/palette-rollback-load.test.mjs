import test from 'node:test';import assert from 'node:assert/strict';
import {emptyWorld,addStructure,validateWorld} from '../src/core/model.ts';
import {createStore} from '../src/core/store.ts';
import {createAutoColors,configureImageV2} from '../src/scene/autoColors.ts';
const colors=['#ff0000','#ff8800','#ffff00','#00ff00','#00ffff','#0000ff','#8800ff','#ff00ff','#000000'];
const settings=()=>({motif:true,motifSelection:{'0':true,'8':false},inverseDistribution:true,inverseOccupation:true,scale:.5,ink:'pale',saturation:.8,included:['#ff0000','#0000ff']});
const cache=()=>({...settings(),mode:'text',colors,weights:colors.map(()=>1/9),strength:.25,available:11,motifField:{cells:'0'.repeat(256),frequency:.2,orientation:0,blend:false},motifSwatches:[]});
function fixture(withCache=true){const world=emptyWorld(),node=addStructure(world,[0,0,0],1);node.label='Keep this node';node.text={version:1,content:['Keep my **document**\n\nAnd its spacing.']};world.appearance={imageColors:{default:{enabled:true,manual:[],mode:'text',palette:settings()},[JSON.stringify(node.origin)]:{enabled:true,manual:['text'],mode:'text',palette:settings()}},text:{color:'#ffdddd',glowColor:'#ff0000',glow:.8,font:'serif',fontSize:18,...(withCache?{palette:cache()}:{})}};node.textAppearance={color:'#abcdef',glowColor:'#123456',glow:1.2,glowSpread:8,font:'mono',fontSize:16,...(withCache?{palette:cache()}:{})};return world;}
const retired=['motif','motifSelection','inverseDistribution','inverseOccupation','motifField','motifSwatches'];
test('a rework save with fractional scale loads without entering paused-save recovery',()=>{
 const original=JSON.stringify(fixture(false)),saved=new Map([['omnium.v2.world.2',original]]),writes=[],store=createStore({getItem:k=>saved.get(k)??null,setItem:(k,v)=>{writes.push(k);saved.set(k,v);}});assert.equal(store.message,'');assert.equal(store.world.nodes.length,1);assert.equal(store.world.appearance.imageColors.default.palette.scale,1);assert.deepEqual(writes,[]);assert.equal(saved.get('omnium.v2.world.2'),original);
 store.change(w=>{w.nodes[0].label='Saved again';});assert.equal(store.message,'');assert.equal(writes.length,1);const loaded=createStore({getItem:k=>saved.get(k)??null,setItem(){}});assert.equal(loaded.message,'');assert.equal(loaded.world.nodes[0].label,'Saved again');
});
test('global and node rework caches are retired while documents, manual channels and supported settings survive',()=>{
 const original=fixture(),world=validateWorld(structuredClone(original));assert.deepEqual(world.nodes[0].text,original.nodes[0].text);assert.deepEqual(world.nodes[0].origin,original.nodes[0].origin);assert.deepEqual(world.scene,original.scene);const {palette:_node,...nodePaint}=original.nodes[0].textAppearance,{palette:_global,...globalPaint}=original.appearance.text;assert.deepEqual(world.nodes[0].textAppearance,nodePaint);assert.deepEqual(world.appearance.text,globalPaint);
 for(const rule of Object.values(world.appearance.imageColors)){assert.equal(rule.palette.scale,1);assert.equal(rule.palette.ink,'pale');assert.equal(rule.palette.saturation,.8);assert.deepEqual(rule.palette.included,['#ff0000','#0000ff']);for(const key of retired)assert.equal(rule.palette[key],undefined);}assert.deepEqual(world.appearance.imageColors[JSON.stringify(world.nodes[0].origin)].manual,['text']);assert.equal(original.appearance.text.palette.available,11);assert.deepEqual(validateWorld(structuredClone(world)),world);
});
test('ordinary invalid settings and malformed authoring data still fail validation',()=>{
 for(const scale of [.009,-1,NaN,5000]){const w=fixture(false);w.appearance.imageColors.default.palette.scale=scale;assert.throws(()=>validateWorld(w),/Invalid image colour rule/);}const unmarked=fixture(false);delete unmarked.appearance.imageColors.default.palette.motif;assert.equal(validateWorld(unmarked).appearance.imageColors.default.palette.scale,.5);const bad=fixture();bad.nodes[0].textAppearance.fontSize=-1;assert.throws(()=>validateWorld(bad),/Invalid visual properties/);const invalid=fixture();invalid.appearance.imageColors.default.palette.included=['not a color'];assert.throws(()=>validateWorld(invalid),/Invalid image colour rule/);
});
test('retired color rules stay dormant on load; opting into V2 preserves documents and local paint',async()=>{
 const original=fixture(),json=JSON.stringify(original),store=createStore({getItem:k=>k==='omnium.v2.world.2'?json:null,setItem(){}}),errors=[];
 let samples=0;
 const controller=createAutoColors({read:()=>store.world,change:fn=>store.change(fn),sample:async()=>{samples++;return new Uint8ClampedArray([255,0,0,255,255,0,0,255,0,0,255,255]);},error:e=>errors.push(e)});
 assert.equal(store.message,'');store.subscribe(controller.update);
 const loaded=JSON.stringify(store.world);controller.update();await controller.settle();
 assert.equal(samples,0);assert.equal(JSON.stringify(store.world),loaded);
 store.change(world=>configureImageV2(world,undefined,{},true));await controller.settle();
 assert.equal(samples,1);assert.deepEqual(errors,[]);assert.equal(store.message,'');
 assert.equal(store.world.appearance.text.palette.pixelGlowMode,'field');
 assert.equal(store.world.nodes[0].textAppearance.color,'#abcdef');
 assert.deepEqual(store.world.nodes[0].text,original.nodes[0].text);
 validateWorld(structuredClone(store.world));controller.dispose();
});
