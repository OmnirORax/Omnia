import test from 'node:test';import assert from 'node:assert/strict';
import {extractScenePalette,sampleSceneGrid} from '../src/scene/palette.ts';
import {motifCandidates,imageColorCombo,matchedImageColors,comboPalette} from '../src/scene/colorCombo.ts';
import {validPaletteSettings} from '../src/properties/textPalette.ts';
import {createAutoColors,configureImageV2} from '../src/scene/autoColors.ts';
import {motifMembershipDelta,manualMotifMembership,selectedMotifRanks,rankMotifCandidates} from '../src/scene/motifMembership.ts';
const setMotifMembership=(world,origin,id,selection,candidates)=>{const delta=motifMembershipDelta(id,selection,candidates);if(delta)configureImageV2(world,origin,{motifOverrides:{...world.appearance?.imageColors?.[origin?JSON.stringify(origin):'default']?.imageV2?.motifOverrides,...delta}});};
import {createStore} from '../src/core/store.ts';
import {readPaint} from '../src/core/appearance.ts';
import {validateWorld} from '../src/core/model.ts';
function image(pixel,width=64,height=64){const pixels=new Uint8ClampedArray(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++)pixels.set([...pixel(x,y),255],(y*width+x)*4);return {pixels,width,height};}
const accentImage=()=>image((x,y)=>(x%32>=14&&x%32<18&&y%32>=14&&y%32<18)?[255,0,0]:[70,85,100]);
const source={tones:{background:0,low:0,high:1,darkSupport:true},neutrals:[],accents:[{id:'h0',color:'#ff0000',weight:.6,salience:.3},{id:'h3',color:'#00ff00',weight:.3,salience:.5},{id:'h5',color:'#0000ff',weight:.1,salience:1}]};
test('a small recurring accent outranks a broad uniform tint and membership precedes occupation',()=>{
 const p=extractScenePalette(accentImage()),candidates=motifCandidates(p);assert.equal(candidates[0].id,'h0');assert.ok(candidates[0].weight<.02);assert.equal(candidates[0].enabled,true);assert.equal(candidates[0].occupation,1);const background=candidates.find(c=>c.id==='h5');assert.ok(background.weight>.98);assert.equal(background.enabled,false);assert.equal(background.occupation,undefined);
 const selected=motifCandidates(p,{motifOverrides:{h5:true}});assert.equal(selected[0].occupation,selected[0].weight);assert.equal(selected[1].occupation,selected[1].weight);
});
test('black remains eligible as a structured motif and is not forced into every dark image',()=>{
 const structured=motifCandidates(extractScenePalette(image((x,y)=>(Math.floor(x/4)+Math.floor(y/4))%2?[255,0,0]:[0,0,0])));assert.deepEqual(new Set(structured.filter(c=>c.enabled).map(c=>c.id)),new Set(['h0','n0']));
 const space=motifCandidates(extractScenePalette(image((x,y)=>x%32>=14&&x%32<18&&y%32>=14&&y%32<18?[0,180,255]:[0,0,0])));assert.equal(space.find(c=>c.id==='n0').enabled,false);assert.equal(motifCandidates(extractScenePalette(accentImage()),{motifOverrides:{h5:true}}).find(c=>c.id==='h5').enabled,true);
});
test('occupation inversion reverses share assignments independently of attention order',()=>{
 const normal=motifCandidates(source),inverse=motifCandidates(source,{inverseOccupation:true});assert.deepEqual(normal.map(c=>c.id),['h5','h3','h0']);assert.deepEqual(normal.map(c=>c.occupation),[.1,.3,.6]);assert.deepEqual(inverse.map(c=>c.id),normal.map(c=>c.id));assert.deepEqual(inverse.map(c=>c.occupation),[.6,.3,.1]);
 const selected=motifCandidates(source,{motifOverrides:{h3:false},inverseOccupation:true});assert.equal(selected.find(c=>c.id==='h3').occupation,undefined);assert.ok(Math.abs(selected.find(c=>c.id==='h5').occupation-6/7)<1e-12);
});
test('spatial sampling retains dimensions, bounded storage and the source byte grid',()=>{
 const original=image((x,y)=>[x%256,y%256,0],320,180),sample=sampleSceneGrid(original.pixels,original.width,original.height);assert.ok(sample.width*sample.height<=4096);assert.equal(sample.pixels.length,sample.width*sample.height*4);assert.ok(Math.abs(sample.width/sample.height-320/180)<.05);assert.notEqual(sample.pixels[0],sample.pixels[(sample.width-1)*4]);assert.notEqual(sample.pixels[1],sample.pixels[(sample.height-1)*sample.width*4+1]);
});
test('membership edits persist as deltas, retain inherited rendering and reuse cached spatial evidence',async()=>{
 const store=createStore({getItem:()=>null,setItem(){}});let samples=0,notifications=0;const errors=[],auto=createAutoColors({read:()=>store.world,change:edit=>store.change(edit),sample:async()=>{samples++;return accentImage();},error:e=>errors.push(e)}),stop=auto.subscribe(()=>notifications++);store.subscribe(auto.update);
 store.change(w=>configureImageV2(w,undefined,{},true));await auto.settle();let candidates=auto.motifs(store.world);assert.equal(candidates[0].occupation,1);assert.equal(notifications,1);const initialPalette=readPaint(store.world,'text').palette;
 store.change(w=>setMotifMembership(w,undefined,'h5',true,candidates));await auto.settle();candidates=auto.motifs(store.world);assert.equal(candidates.filter(c=>c.enabled).length,2);assert.equal(samples,1);assert.deepEqual(readPaint(store.world,'text').palette.colors,initialPalette.colors);assert.deepEqual(readPaint(store.world,'text').palette.weights,initialPalette.weights);
 store.change(w=>configureImageV2(w,undefined,{inverseOccupation:true,scale:2}));await auto.settle();const p=readPaint(store.world,'text').palette;assert.equal(p.inverseOccupation,true);assert.equal(p.scale,2);assert.equal(samples,1);
 const saved=JSON.parse(JSON.stringify(store.world));validateWorld(saved);assert.deepEqual(saved.appearance.imageColors.default.imageV2.motifOverrides,{h5:true});assert.deepEqual(errors,[]);
 store.change(w=>setMotifMembership(w,undefined,'h5',false,auto.motifs(store.world)));await auto.settle();assert.equal(auto.motifs(store.world).find(c=>c.id==='h5').enabled,false);assert.throws(()=>store.change(w=>setMotifMembership(w,undefined,'h0',false,auto.motifs(store.world))),/at least one/);stop();auto.dispose();
});
test('shared palette membership validates bounded deltas',()=>{
 for(const bad of [{motifOverrides:{h0:'yes'}},{motifOverrides:['h0']},{motifOverrides:{alien:true}},{inverseOccupation:'yes'},{inverseDistribution:1}])assert.equal(validPaletteSettings(bad),false);
});

test('automatic mapping selects the highest-attention motif independently of occupation',()=>{
 const settings={motifMapping:true},candidates=motifCandidates(source,settings);
 assert.deepEqual(candidates.filter(c=>c.enabled).map(c=>[c.id,c.occupation]),[['h5',1]]);
 assert.deepEqual(motifCandidates(source).filter(c=>c.enabled).map(c=>c.id),['h5','h3','h0']);
 const combo=matchedImageColors({source},settings),ac=matchedImageColors({source},{});
 assert.deepEqual(combo.textPalette,ac.textPalette);assert.deepEqual(combo.textPixelSources,ac.textPixelSources);
 const overrides={h0:true,h5:false};
 const automatic=motifCandidates(source,{...settings,autoMotifColor:true,motifOverrides:overrides});
 assert.deepEqual(automatic.filter(c=>c.enabled).map(c=>c.id),['h5']);
 const explicit=motifCandidates(source,{...settings,autoMotifColor:false,motifOverrides:overrides});
 assert.deepEqual(explicit.filter(c=>c.enabled).map(c=>c.id),['h0']);
 const manual=manualMotifMembership(candidates,{h0:true});
 const additional=motifCandidates(source,{...settings,autoMotifColor:false,motifOverrides:manual});
 assert.deepEqual(additional.filter(c=>c.enabled).map(c=>c.id),['h5','h0']);
 assert.deepEqual(motifCandidates(source,{...settings,autoMotifColor:true,motifOverrides:manual}).filter(c=>c.enabled).map(c=>c.id),['h5']);
 assert.deepEqual(motifCandidates(source,{...settings,autoMotifColor:false,motifOverrides:manual}).filter(c=>c.enabled).map(c=>c.id),['h5','h0']);
 const sampled=extractScenePalette(accentImage());
 for(const autoMotifColor of [undefined,true])assert.deepEqual(motifCandidates(sampled,{...settings,autoMotifColor}).filter(c=>c.enabled).map(c=>c.id),['h0']);
 const sparse={...source,accents:source.accents.map(c=>c.id==='h0'?{...c,salience:0}:c)};
 assert.deepEqual(motifCandidates(sparse,{...settings,autoMotifColor:true}).filter(c=>c.enabled).map(c=>c.id),['h5']);
 const uniform={...source,accents:source.accents.map(c=>({...c,salience:0}))};
 assert.deepEqual(motifCandidates(uniform,{...settings,autoMotifColor:true}).filter(c=>c.enabled).map(c=>c.id),['h0']);
});
test('automatic dominant mapping follows the image and does not persist a selected family',async()=>{
 const store=createStore({getItem:()=>null,setItem(){}}),errors=[];
 const red=image((x,y)=>(x+y)%2?[255,0,0]:[255,0,0]),blue=image((x,y)=>[0,0,255]);
 let samples=0;const auto=createAutoColors({read:()=>store.world,change:edit=>store.change(edit),sample:async()=>++samples===1?red:blue,error:e=>errors.push(e)});
 const stop=store.subscribe(auto.update);
 store.change(w=>configureImageV2(w,undefined,{motifMapping:true},true));await auto.settle();
 assert.deepEqual(readPaint(store.world,'text').palette.colors,['#ff0000']);
 store.change(w=>{w.scene.image='another';});await auto.settle();
 assert.deepEqual(readPaint(store.world,'text').palette.colors,['#0000ff']);
 assert.equal(store.world.appearance.imageColors.default.imageV2.motifOverrides,undefined);
 assert.deepEqual(errors,[]);stop();auto.dispose();
});

test('automatic selection ignores saved manual membership and switching back restores it',async()=>{
 const store=createStore({getItem:()=>null,setItem(){}}),errors=[];
 const auto=createAutoColors({read:()=>store.world,change:edit=>store.change(edit),sample:async()=>accentImage(),error:e=>errors.push(e)});
 const stop=store.subscribe(auto.update);
 const manual={h5:true,h0:false};
 store.change(w=>configureImageV2(w,undefined,{motifMapping:true,autoMotifColor:false,motifOverrides:manual},true));await auto.settle();
 assert.deepEqual(auto.motifs(store.world).filter(c=>c.enabled).map(c=>c.id),['h5']);
 store.change(w=>configureImageV2(w,undefined,{autoMotifColor:true}));await auto.settle();
 assert.deepEqual(auto.motifs(store.world).filter(c=>c.enabled).map(c=>c.id),['h0']);
 assert.deepEqual(store.world.appearance.imageColors.default.imageV2.motifOverrides,manual);
 validateWorld(JSON.parse(JSON.stringify(store.world)));
 store.change(w=>configureImageV2(w,undefined,{autoMotifColor:false}));await auto.settle();
 assert.deepEqual(auto.motifs(store.world).filter(c=>c.enabled).map(c=>c.id),['h5']);
 assert.deepEqual(errors,[]);stop();auto.dispose();
});

test('custom color is an independent manual motif source, retained when auto mode is selected',()=>{
 const settings={motifMapping:true,autoMotifColor:false,motifCustomColor:'#416d93',motifOverrides:{h0:true,h3:true}};
 const manual=matchedImageColors({source},settings),automatic=matchedImageColors({source},{...settings,autoMotifColor:true});
 const ac=matchedImageColors({source},{});
 assert.deepEqual(manual.textPalette,ac.textPalette);
 assert.deepEqual(manual.textPixelSources,ac.textPixelSources);
 assert.deepEqual(automatic.textPalette,ac.textPalette);
 assert.deepEqual(matchedImageColors({source},{...settings,motifCustomColor:undefined}).textPixelSources,ac.textPixelSources);
 assert.ok(validPaletteSettings(settings));
 assert.equal(validPaletteSettings({...settings,motifCustomColor:'red'}),false);
});

test('pre-mode PR108 motif overrides preserve partial membership until explicit auto or manual selection',()=>{
 const settings={motifMapping:true};
 const active=delta=>motifCandidates(source,{...settings,...delta}).filter(c=>c.enabled).map(c=>c.id);
 assert.deepEqual(active({}),['h5']);
 assert.deepEqual(active({motifOverrides:{h5:true,h0:false}}),['h5']);
 assert.deepEqual(active({motifOverrides:{h5:true}}),['h5','h0']);
 assert.deepEqual(active({motifOverrides:{h0:false}}),['h3']);
 assert.deepEqual(active({autoMotifColor:true,motifOverrides:{h5:true,h0:false}}),['h5']);
 assert.deepEqual(active({autoMotifColor:false,motifOverrides:{h5:true}}),['h5']);
});

test('motif swatch order remains image-ranked independently of selection',async()=>{
 const {readFile}=await import('node:fs/promises');
 const swatches=await readFile(new URL('../src/scene/motifSwatches.ts',import.meta.url),'utf8');
 assert.ok(swatches.includes('rankMotifCandidates(candidates)'));
 for(const c of motifCandidates(source,{motifMapping:true})){
  const candidates=motifCandidates(source,{motifMapping:true});
  const delta=motifMembershipDelta(c.id,'only',candidates);
  const isolated=motifCandidates(source,{motifMapping:true,autoMotifColor:false,motifOverrides:delta});
  assert.deepEqual(isolated.toSorted((a,b)=>b.weight-a.weight).map(c=>c.id),['h0','h3','h5']);
 }
});

test('manual motif ranks follow new image occupation and retain gaps',()=>{
 const first=motifCandidates(source,{motifMapping:true,autoMotifColor:false,motifOverrides:{h0:true,h5:true}});
 const ranks=selectedMotifRanks(first);assert.deepEqual(ranks,[1,3]);
 const next={...source,accents:source.accents.map((c,i)=>({...c,weight:[.1,.6,.3][i]}))};
 const chosen=motifCandidates(next,{motifMapping:true,autoMotifColor:false,motifRanks:ranks});
 assert.deepEqual(rankMotifCandidates(chosen).filter(c=>c.enabled).map(c=>c.id),['h3','h0']);
 assert.deepEqual(selectedMotifRanks(motifCandidates({...next,accents:next.accents.slice(0,1)},{motifMapping:true,motifRanks:[3]})),[1]);
 assert.ok(validPaletteSettings({motifRanks:ranks}));
 for(const bad of [[],[0],[1,1],[1.5],[12],['1']])assert.equal(validPaletteSettings({motifRanks:bad}),false);
});


test('neutral exclusion filters the shared swatch and rank pool, with a safe monochrome rendering fallback',()=>{
 const neutrals=[{id:'n0',color:'#000000',weight:.5,salience:1},{id:'n1',color:'#777777',weight:.2,salience:1},{id:'n2',color:'#ffffff',weight:.1,salience:1}];
 const mixed={...source,accents:[{id:'h0',color:'#ff0000',weight:.2,salience:1}],neutrals};
 const settings={motifMapping:true,autoMotifColor:true,excludeNeutralMotifs:true};
 assert.deepEqual(motifCandidates(mixed,settings).map(c=>[c.id,c.enabled]),[['h0',true]]);
 assert.deepEqual(motifCandidates(mixed,{...settings,excludeNeutralMotifs:false}).filter(c=>c.enabled).map(c=>c.id),['n0']);
 const acMixed=matchedImageColors({source:mixed},{});
 assert.deepEqual(matchedImageColors({source:mixed},settings).textPalette,acMixed.textPalette);
 const gray={...mixed,accents:[]};
 assert.deepEqual(motifCandidates(gray,settings),[]);
 const fallback=comboPalette(matchedImageColors({source:gray},settings),settings);
 assert.equal(fallback.motifMapping,false);assert.deepEqual(fallback.colors,matchedImageColors({source:gray},{}).textPalette);
 const custom={...settings,autoMotifColor:false,motifCustomColor:'#ff8800'};
 assert.deepEqual(matchedImageColors({source:gray},custom).textPalette,matchedImageColors({source:gray},{}).textPalette);
 assert.ok(validPaletteSettings(settings));assert.ok(validPaletteSettings({...settings,excludeNeutralMotifs:false}));assert.equal(validPaletteSettings({...settings,excludeNeutralMotifs:'yes'}),false);
});

test('automatic motif count selects top attention ranks and preserves manual occupation ranks',()=>{
 const settings={motifMapping:true,autoMotifColor:true,autoMotifCount:2};
 const active=(p,s)=>motifCandidates(p,s).filter(c=>c.enabled).map(c=>c.id);
 assert.deepEqual(active(source,settings),['h5','h3']);
 assert.deepEqual(active(source,{...settings,autoMotifColor:undefined}),['h5','h3']);
 assert.deepEqual(active(source,{...settings,autoMotifCount:3}),['h5','h3','h0']);
 assert.deepEqual(active(source,{...settings,autoMotifCount:11}),['h5','h3','h0']);
 assert.deepEqual(active(source,{...settings,autoMotifColor:false,motifRanks:[1,3]}),['h5','h0']);
 assert.deepEqual(active(source,{...settings,motifRanks:[1]}),['h5','h3']);
 const neutral={...source,neutrals:[{id:'n0',color:'#000000',weight:.1,salience:2}]};
 assert.deepEqual(active(neutral,settings),['n0','h5']);
 assert.deepEqual(active(neutral,{...settings,excludeNeutralMotifs:true}),['h5','h3']);
 const next={...source,accents:source.accents.map(c=>({...c,salience:c.id==='h0'?2:c.salience}))};
 assert.deepEqual(active(next,settings),['h0','h5']);
 const tied={...source,accents:source.accents.map(c=>({...c,salience:1}))};
 assert.deepEqual(active(tied,settings),['h3','h0'].sort((a,b)=>a.localeCompare(b)));
 const combo=matchedImageColors({source},settings),ac=matchedImageColors({source},{});
 assert.deepEqual(combo.textPalette,ac.textPalette);assert.deepEqual(combo.textPixelSources,ac.textPixelSources);
 assert.ok(Math.abs(combo.textWeights.reduce((a,b)=>a+b,0)-1)<1e-12);
 for(const n of [1,3,11])assert.ok(validPaletteSettings({autoMotifCount:n}));
 for(const n of [0,12,1.5,'3'])assert.equal(validPaletteSettings({autoMotifCount:n}),false);
});

test('automatic percentage adapts to image family count after neutral filtering and preserves count mode',()=>{
 const settings={motifMapping:true,autoMotifColor:true,autoMotifMode:'percent',autoMotifPercent:33,autoMotifCount:2};
 const active=(p,s)=>motifCandidates(p,s).filter(c=>c.enabled).map(c=>c.id);
 const nine={...source,accents:Array.from({length:6},(_,i)=>({id:'h'+i,color:'#ff0000',weight:1/9,salience:9-i})),neutrals:Array.from({length:3},(_,i)=>({id:'n'+i,color:'#888888',weight:1/9,salience:3-i}))};
 assert.deepEqual(active(nine,settings),['h0','h1','h2']);
 assert.deepEqual(active(source,settings),['h5']);
 assert.deepEqual(active(nine,{...settings,excludeNeutralMotifs:true}),['h0','h1']);
 assert.deepEqual(active(nine,{...settings,autoMotifPercent:1}),['h0']);
 assert.equal(active(nine,{...settings,autoMotifPercent:100}).length,9);
 assert.deepEqual(active(nine,{...settings,autoMotifMode:'count'}),['h0','h1']);
 assert.deepEqual(active(source,{...settings,autoMotifColor:false,motifRanks:[1]}),['h0']);
 for(const n of [1,33,100])assert.ok(validPaletteSettings({...settings,autoMotifPercent:n}));
 for(const n of [0,101,2.5,'33'])assert.equal(validPaletteSettings({...settings,autoMotifPercent:n}),false);
 assert.equal(validPaletteSettings({...settings,autoMotifMode:'other'}),false);
});
