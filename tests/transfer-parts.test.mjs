import { sceneReferences } from '../src/core/transfer.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyWorld, addStructure, bind, resolve, validateWorld } from '../src/core/model.ts';
import { subsetWorld, createPartsFile, parsePartsFile, inspectPartsFile, preparePartsImport, fullChoice, availableChoice } from '../src/core/transferParts.ts';
const content = nodes => ({ nodes: nodes.map(n => JSON.stringify(n.origin)), settings: false, scene: false, appearance: false });

test('selected content includes hierarchy, variant, glyph and structural dependencies but omits unrelated nodes', () => {
  const world = emptyWorld(), a = addStructure(world,[0,0,0],1), b = addStructure(world,[1,0,0],2), c = addStructure(world,[2,0,0],3), spare = addStructure(world,[3,0,0],4);
  a.invariant = true; b.parts = [bind(a,'structure',world)]; c.parent = b.origin; c.variantOf = b.origin;
  c.text = { version:1, content:[{glyph:JSON.stringify(a.origin)}] };
  const subset = subsetWorld(world, content([c]));
  assert.deepEqual(subset.nodes.map(n => n.origin), [a,b,c].map(n => n.origin));
  assert.equal(subset.scene, undefined); assert.equal(subset.appearance,undefined); assert.equal(subset.settings,undefined);
  assert.ok(!subset.nodes.some(n => n.origin.born === spare.origin.born)); validateWorld(subset);
});
test('partial files round trip and settings-only imports preserve content and unselected settings', () => {
  const source = emptyWorld(); source.settings.names = 'all'; source.appearance = { background:{color:'#123456'} }; addStructure(source,[0,0,0],1);
  const current = emptyWorld(); addStructure(current,[9,0,0],10);
  const choice = { nodes:[], settings:true, scene:false, appearance:false };
  const file = parsePartsFile(JSON.stringify(createPartsFile(source,choice)));
  const next = preparePartsImport(current,file,availableChoice(file),false);
  assert.deepEqual(next.nodes,current.nodes); assert.deepEqual(next.scene,current.scene); assert.deepEqual(next.appearance,current.appearance); assert.equal(next.settings.names,'all');
  assert.throws(() => preparePartsImport(current,file,choice,true),/complete/);
  assert.throws(() => preparePartsImport(current,file,{...choice,appearance:true},false),/present/);
});
test('adding copies remaps birth anchors, position bindings, glyphs, hierarchy and relationship endpoints together', () => {
  const source = emptyWorld(), a=addStructure(source,[0,0,0],1), b=addStructure(source,[1,0,0],2);
  a.invariant=true; b.parts=[bind(a,'follow',source),bind(a,'position',source),bind(a,'structure',source)]; b.parent=a.origin;
  b.text={version:1,content:[{glyph:JSON.stringify(a.origin)}]};
  source.relationships=[{from:bind(a,'follow',source),to:bind(b,'position',source),kind:'test',label:''}];
  const current=structuredClone(source), file=createPartsFile(source,fullChoice(source));
  const next=preparePartsImport(current,file,availableChoice(file),false), [copyA,copyB]=next.nodes.slice(2);
  assert.equal(next.nodes.length,4); assert.notDeepEqual(copyA.origin,a.origin); assert.equal(copyA.invariant,false);
  assert.deepEqual(copyB.parent,copyA.origin); assert.equal(copyB.text.content[0].glyph,JSON.stringify(copyA.origin));
  assert.equal(resolve(copyB.parts[0],next)[0],copyA); assert.equal(resolve(copyB.parts[1],next)[0],copyA);
  assert.equal(resolve(copyB.parts[2],next)[0],next.nodes[0]);
  assert.equal(resolve(next.relationships[1].to,next)[0],copyB);
  assert.deepEqual(current,source); validateWorld(next);
});
test('replacement restores only selected parts and legacy full backups remain supported', () => {
  const source=emptyWorld(); source.scene.image=null; addStructure(source,[0,0,0],1); source.settings.names='all';
  const current=emptyWorld(); current.appearance={background:{color:'#123456'}};
  const legacy=parsePartsFile(JSON.stringify({format:'omnium-v2-workspace',version:1,world:source,scenes:[]}));
  const choice={...fullChoice(source),appearance:false,scene:false,settings:false};
  const next=preparePartsImport(current,legacy,choice,true);
  assert.deepEqual(next.nodes,source.nodes); assert.deepEqual(next.appearance,current.appearance); assert.deepEqual(next.settings,current.settings);
});
test('malformed choices and unresolved merge references fail without changing either world', () => {
  const source=emptyWorld(), node=addStructure(source,[0,0,0],1); source.scene.image=null; node.parts=[{mode:'follow',origin:{born:99,at:[9,9,9]}}];
  const file=createPartsFile(source,fullChoice(source)), current=emptyWorld(), before=structuredClone(file);
  assert.throws(()=>preparePartsImport(current,file,availableChoice(file),false),/unresolved/);
  assert.deepEqual(file,before); assert.deepEqual(current,emptyWorld());
  assert.throws(()=>parsePartsFile(JSON.stringify({...file,parts:{...file.parts,nodes:['missing']}})),/present/);
  assert.throws(()=>subsetWorld(source,{...fullChoice(source),nodes:[JSON.stringify(node.origin),JSON.stringify(node.origin)]}),/present/);
});
test('node exports retain referenced assets and node images while excluding unselected global media', () => {
  const source=emptyWorld(), a=addStructure(source,[0,0,0],1), b=addStructure(source,[1,0,0],2);
  const image={id:'visual',name:'visual.png',kind:'image',dataUrl:'data:image/png;base64,iVBORw0KGgo='};
  source.assets=[image]; a.visual={assetId:image.id}; a.scene='node-image'; b.scene='other-image'; source.scene.image='global-image';
  const file=createPartsFile(source,content([a]));
  assert.deepEqual(file.world.assets,[image]); assert.equal(file.world.scene,undefined); assert.equal(file.world.nodes.length,1);
  assert.deepEqual([...sceneReferences(file.world)],['node-image']);
  const settings=createPartsFile(source,{nodes:[],settings:false,scene:true,appearance:false});
  assert.deepEqual(settings.world.assets,[]); assert.deepEqual([...sceneReferences(settings.world)],['global-image']);
});

test('manual recovery excludes a rejected category and retains independently valid content',()=>{
 const source=emptyWorld();source.scene.image=null;source.settings.names='all';source.appearance={text:{color:'invalid'}};
 const node=addStructure(source,[0,0,0],1);
 const text=JSON.stringify({format:'omnium-v2-workspace',version:1,world:source,scenes:[]});
 assert.throws(()=>parsePartsFile(text));
 const {file,excluded}=inspectPartsFile(text);
 assert.deepEqual(excluded.map(part=>part.label),['Appearance']);
 assert.deepEqual(availableChoice(file),{nodes:[JSON.stringify(node.origin)],settings:true,scene:true,appearance:false,complete:false});
 assert.deepEqual(file.world.nodes,[node]);assert.equal(file.world.appearance,undefined);
 const choice=availableChoice(file),next=preparePartsImport(emptyWorld(),file,choice,false);
 assert.equal(next.nodes.length,1);assert.equal(next.settings.names,'all');
 assert.throws(()=>preparePartsImport(emptyWorld(),file,choice,true),/complete/);
 assert.equal(JSON.parse(text).world.appearance.text.color,'invalid');
});
test('manual recovery detects silent removal of a historical setting even if the whole file parses',()=>{
 const world=emptyWorld();world.scene.image=null;world.settings.glowDetailProtection=true;
 const text=JSON.stringify({format:'omnium-v2-workspace',version:1,world,scenes:[]});
 assert.equal(parsePartsFile(text).world.settings.glowDetailProtection,undefined);
 const {file,excluded}=inspectPartsFile(text);
 assert.deepEqual(excluded.map(part=>part.label),['World settings']);
 assert.equal(file.parts.settings,false);assert.equal(file.parts.scene,true);assert.equal(file.parts.appearance,true);
});
test('manual recovery never treats a graph with rejected dependencies as valid content',()=>{
 const world=emptyWorld();world.scene.image=null;
 const node=addStructure(world,[0,0,0],1);node.parent={born:99,at:[9,9,9]};
 const {file,excluded}=inspectPartsFile(JSON.stringify({format:'omnium-v2-workspace',version:1,world,scenes:[]}));
 assert.equal(excluded[0].label,'Content (nodes, assets, relationships)');
 assert.deepEqual(file.world.nodes,[]);assert.equal(file.parts.settings,true);
});


test('partial import metadata follows selected settings and content', () => {
  const source=emptyWorld(),first=addStructure(source,[0,0,0],1);
  source.scene.image=null;
  addStructure(source,[2,0,0],2);
  const full=createPartsFile(source,fullChoice(source));
  for(const choice of [
    {nodes:[],settings:true,scene:false,appearance:false},
    {nodes:[],settings:false,scene:true,appearance:false},
    {nodes:[],settings:false,scene:false,appearance:true},
    content([first]),
  ]){
    const selected=createPartsFile(full.world,choice);
    const parsed=parsePartsFile(JSON.stringify(selected));
    assert.deepEqual(availableChoice(parsed),selected.parts);
    const current=emptyWorld();
    addStructure(current,[8,0,0],3);
    const imported=preparePartsImport(current,parsed,choice,false);
    assert.equal(imported.nodes.length,current.nodes.length+choice.nodes.length);
  }
});

function axisWorld(born, id) {
  const world = emptyWorld(), a = addStructure(world,[0,0,0],born), b = addStructure(world,[1,0,0],born+1);
  world.scene.image=null;
  world.axes = [{id,ends:[a.origin,b.origin],members:[a.origin,b.origin],x:[1,0,0],y:[0,1,0],z:[0,0,1]}];
  world.activeAxis = id;
  return validateWorld(world);
}
test('complete replacement of an axis-free save removes the destination axes and active axis', () => {
  const source = emptyWorld(); source.scene.image=null; addStructure(source,[4,0,0],100);
  const current = axisWorld(10,'destination'), before = structuredClone(current);
  const file = parsePartsFile(JSON.stringify(createPartsFile(source,fullChoice(source))));
  assert.equal(file.world.axes,undefined);
  const next = preparePartsImport(current,file,availableChoice(file),true);
  assert.deepEqual(next.nodes,source.nodes);
  assert.equal(next.axes,undefined); assert.equal(next.activeAxis,undefined);
  assert.deepEqual(current,before);
  validateWorld(next);
});
test('full workspace export and replacement preserve source axis frames, not destination frames', () => {
  const source = axisWorld(100,'source'), current = axisWorld(10,'destination');
  const file = parsePartsFile(JSON.stringify(createPartsFile(source,fullChoice(source))));
  assert.deepEqual(file.world.axes,source.axes); assert.equal(file.world.activeAxis,'source');
  const next = preparePartsImport(current,file,availableChoice(file),true);
  assert.deepEqual(next.axes,source.axes); assert.equal(next.activeAxis,'source');
  validateWorld(next);
});
test('partial export excludes incomplete frames; additive and settings imports leave destination axes intact', () => {
  const source = axisWorld(100,'source'), current = axisWorld(10,'destination');
  const partial = createPartsFile(source,content([source.nodes[0]]));
  assert.deepEqual(partial.world.axes,[]); assert.equal(partial.world.activeAxis,undefined);
  assert.equal(partial.world.nodes.length,1);
  for (const choice of [availableChoice(partial),{nodes:[],settings:true,scene:false,appearance:false}]) {
    const file = parsePartsFile(JSON.stringify(createPartsFile(source,choice)));
    const next = preparePartsImport(current,file,availableChoice(file),false);
    assert.deepEqual(next.axes,current.axes); assert.equal(next.activeAxis,'destination');
    validateWorld(next);
  }
});

test('selected replacement keeps unchecked categories and replaces only the chosen graph subset',()=>{
 const source=emptyWorld(),a=addStructure(source,[0,0,0],1);addStructure(source,[2,0,0],2);source.settings.names='all';
 const current=emptyWorld();addStructure(current,[9,0,0],10);current.appearance={background:{color:'#123456'}};
 const choice=content([a]),file=createPartsFile(source,choice);
 const next=preparePartsImport(current,file,choice,'selected');
 assert.deepEqual(next.nodes,[a]);assert.deepEqual(next.settings,current.settings);assert.deepEqual(next.appearance,current.appearance);
 const settings={nodes:[],settings:true,scene:false,appearance:false};
 const updated=preparePartsImport(current,createPartsFile(source,settings),settings,'selected');
 assert.deepEqual(updated.nodes,current.nodes);assert.equal(updated.settings.names,'all');
});
