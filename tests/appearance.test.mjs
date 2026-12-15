import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyWorld,addStructure,validateWorld,specification,locate } from '../src/core/model.ts';
import { readPaint,writePaint,resetPaint,connectorPaint,worldTextPaint,nodeTextPaint } from '../src/core/appearance.ts';
import { inherited } from '../src/core/lattice.ts';
import { childNode,copyNode,detachNode } from '../src/core/nodeOperations.ts';
import { createStore } from '../src/core/store.ts';
import { parseWorkspaceFile } from '../src/core/transfer.ts';
import { visualProperties,paintColor,documentFontPixels,fontSizeScale,DOCUMENT_FONT_SIZE } from '../src/properties/visual.ts';
import { documentBoldScale,documentBoldStroke,emboldenStrokeEm,emboldenStrokeOpacity } from '../src/properties/embolden.ts';
import { textStyle } from '../src/ui/appearance.ts';
import {editWorkspaceAppearance} from './fixtures/workspace-appearance.mjs';

test('connectors share source node defaults, overrides and inherited visual channels',()=>{
 const world=emptyWorld(),parent=addStructure(world,[0,0,0],1),other=addStructure(world,[8,0,0],2),variant=childNode(world,parent.origin,true);
 const authored=structuredClone(world.nodes);
 writePaint(world,'nodeDefaults',[],{color:'#ff0000',brightness:.5,opacity:.75,translucency:.25,glow:.9});
 assert.deepEqual(connectorPaint(world,parent),{color:'#800000',opacity:.5625,glow:.9});
 assert.deepEqual(connectorPaint(world,other),connectorPaint(world,parent));
 assert.deepEqual(world.nodes,authored,'connector appearance never rewrites node data');
 writePaint(world,'nodes',[parent.origin],{color:'#00ff00',opacity:.5,glow:.2});
 assert.deepEqual(connectorPaint(world,parent),{color:'#008000',opacity:.375,glow:.2});
 assert.deepEqual(connectorPaint(world,variant),connectorPaint(world,parent));
 assert.equal(connectorPaint(world,other).color,'#800000');
 resetPaint(world,'nodes',[parent.origin]);assert.deepEqual(connectorPaint(world,parent),connectorPaint(world,other));
 const restored=validateWorld(JSON.parse(JSON.stringify(world)));
 assert.deepEqual(connectorPaint(restored,restored.nodes[0]),connectorPaint(world,parent));
});

test('targets share paint definitions and expose font only for text',()=>{
  const text=visualProperties(true),surface=visualProperties(false);
  assert.equal(text.find(p=>p.key==='color'),surface.find(p=>p.key==='color'));assert.ok(!text.some(p=>['brightness','brightnessEnabled','opacity','translucency'].includes(p.key)));assert.ok(!surface.some(p=>['glow','glowColor'].includes(p.key)));
  assert.ok(text.some(p=>p.key==='font'));assert.ok(text.some(p=>p.key==='fontSize')); assert.ok(text.some(p=>p.key==='embolden'&&p.kind==='number'));assert.ok(!surface.some(p=>p.key==='font'||p.key==='embolden'||p.key==='texture'));
  const world=emptyWorld(),node=addStructure(world,[0,0,0],1);
  for(const target of ['nodes','background'])assert.throws(()=>writePaint(world,target,[node.origin],{font:'serif'}),/Invalid/);
});

test('editing each target keeps independent values, graph identity and text content',()=>{
  const world=emptyWorld(),a=addStructure(world,[0,0,0],1),b=addStructure(world,[5,0,0],2);
  a.text={version:1,content:['Authored **text**']};const content=structuredClone(a.text),origin=structuredClone(a.origin),signature=specification(a,world);
  writePaint(world,'nodes',[a.origin],{color:'#abcdef',translucency:.3,glow:.8});
  writePaint(world,'text',[],{color:'#eeeeee',font:'serif'});
  writePaint(world,'background',[],{color:'#123456',translucency:.5});
  writePaint(world,'nodeText',[a.origin],{font:'mono',glow:.2});
  assert.equal(readPaint(world,'nodes',a.origin).color,'#abcdef');assert.notEqual(b.color,a.color);
  assert.equal(readPaint(world,'nodeText',a.origin).font,'mono');assert.equal(readPaint(world,'nodeText',b.origin).font,'serif');
  assert.equal(readPaint(world,'nodeText',a.origin).color,'#eeeeee');
  assert.equal(paintColor(readPaint(world,'background')),'#12345680');
  assert.deepEqual(a.text,content);assert.deepEqual(a.origin,origin);assert.equal(specification(a,world),signature);validateWorld(world);
});

test('variant text paint inherits, overrides, resets, copies and materializes on detach',()=>{
  const world=emptyWorld(),owner=addStructure(world,[0,0,0],1),variant=childNode(world,owner.origin,true);
  writePaint(world,'nodeText',[owner.origin],{color:'#aabbcc',font:'serif'});
  assert.equal(readPaint(world,'nodeText',variant.origin).font,'serif');
  writePaint(world,'nodeText',[variant.origin],{font:'mono'});
  assert.equal(readPaint(world,'nodeText',owner.origin).font,'serif');assert.equal(readPaint(world,'nodeText',variant.origin).color,'#aabbcc');
  resetPaint(world,'nodeText',[variant.origin]);assert.equal(readPaint(world,'nodeText',variant.origin).font,'serif');
  const copy=copyNode(world,variant,[8,0,0]);assert.deepEqual(copy.textAppearance,inherited(variant,world).textAppearance);
  detachNode(world,variant.origin);writePaint(world,'nodeText',[owner.origin],{font:'system'});
  assert.equal(readPaint(world,'nodeText',variant.origin).font,'serif');validateWorld(world);
});

test('appearance survives save, export, reload and undo without damaging other settings',()=>{
  let saved=null;const store=createStore({getItem:()=>saved,setItem:(_key,value)=>saved=value});let origin;
  store.change(world=>{origin=addStructure(world,[0,0,0],1).origin;});
  store.change(world=>editWorkspaceAppearance(world,origin,writePaint));
  const restored=createStore({getItem:()=>saved,setItem:()=>{}}).world;
  const exported=parseWorkspaceFile(JSON.stringify({format:'omnium-v2-workspace',version:1,world:{...restored,scene:{...restored.scene,image:null}},scenes:[]}));
  assert.deepEqual(exported.world.appearance,store.world.appearance);assert.deepEqual(locate(exported.world,origin).textAppearance,locate(store.world,origin).textAppearance);
  store.undo();assert.equal(locate(store.world,origin).textAppearance,undefined);store.redo();assert.equal(locate(store.world,origin).textAppearance.font,'electric');
  const settings=structuredClone(store.world.settings);store.change(world=>resetPaint(world,'background',[]));assert.deepEqual(store.world.settings,settings);
});

test('invalid paint values cannot be committed or imported',()=>{
  for(const patch of [{color:'red'},{glow:2.1},{glowSpread:21},{font:'url(bad)'},{glow:Infinity},{embolden:-1},{embolden:11},{embolden:'huge'}]){
    const world=emptyWorld();world.appearance={text:patch};assert.throws(()=>validateWorld(world),/Invalid/);
  }
  const world=emptyWorld();assert.throws(()=>writePaint(world,'background',[],{glow:2}),/Invalid/);world.appearance={background:{font:'serif'}};assert.throws(()=>validateWorld(world),/Invalid/);
  world.appearance={background:{embolden:2}};assert.throws(()=>validateWorld(world),/Invalid/);
  const node=addStructure(emptyWorld(),[0,0,0],1);node.textAppearance={glow:NaN};
  const next=emptyWorld();next.nodes=[node];assert.throws(()=>validateWorld(next),/Invalid/);
});

test('forced boldness is an independent reusable text property',()=>{
  assert.equal(documentBoldScale(0),1);
  assert.equal(documentBoldScale(5),1.1);
  assert.equal(documentBoldScale(10),1.2);
  assert.equal(documentBoldScale(0,true),1.08);
  assert.equal(documentBoldScale(10,true),1.2);
  assert.deepEqual(documentBoldStroke(0),{widthEm:0,opacity:0});
  assert.deepEqual(documentBoldStroke(5),{widthEm:.0175,opacity:.25});
  assert.deepEqual(documentBoldStroke(10),{widthEm:.035,opacity:.5});
  assert.equal(emboldenStrokeEm(0),0);
  assert.equal(emboldenStrokeEm(5),.0517);
  assert.equal(emboldenStrokeEm(10),.09);
  assert.equal(emboldenStrokeOpacity(0),0);
  assert.equal(emboldenStrokeOpacity(.25),.01);
  assert.equal(emboldenStrokeOpacity(10),.4);
  assert.equal('WebkitTextStroke' in textStyle({embolden:6}),false);
  const world=emptyWorld(),node=addStructure(world,[0,0,0],1);
  writePaint(world,'text',[],{embolden:5});
  assert.equal(readPaint(world,'nodeText',node.origin).embolden,5);
  writePaint(world,'nodeText',[node.origin],{embolden:8});
  assert.equal(readPaint(world,'nodeText',node.origin).embolden,8);
  assert.equal(readPaint(world,'text').embolden,5);
  validateWorld(world);
  const roundtrip=validateWorld(structuredClone(world));
  assert.equal(readPaint(roundtrip,'nodeText',node.origin).embolden,8);
  resetPaint(world,'nodeText',[node.origin]);
  assert.equal(readPaint(world,'nodeText',node.origin).embolden,5);
});


test('global Nodes paint is a shared default for existing and new nodes with independent overrides',()=>{
 const world=emptyWorld(),a=addStructure(world,[0,0,0],1),b=addStructure(world,[5,0,0],2);
 const original=structuredClone(world.nodes);writePaint(world,'nodeDefaults',[],{color:'#123456',translucency:.2,glow:.8});
 assert.deepEqual(world.nodes,original);assert.deepEqual(readPaint(world,'nodes',a.origin),{color:'#123456',glowColor:'#123456',brightness:1,opacity:1,translucency:.2,translucencyRadius:.76,glow:.8});
 const fresh=addStructure(world,[8,0,0],3);assert.equal(readPaint(world,'nodes',fresh.origin).color,'#123456');
 writePaint(world,'nodes',[b.origin],{color:'#ffb000',glow:.1});assert.equal(readPaint(world,'nodes',b.origin).color,'#ffb000');assert.equal(readPaint(world,'nodes',b.origin).glow,.1);
 writePaint(world,'nodeDefaults',[],{color:'#abcdef',glow:.9});assert.equal(readPaint(world,'nodes',a.origin).color,'#abcdef');assert.equal(readPaint(world,'nodes',b.origin).color,'#ffb000');
 resetPaint(world,'nodes',[b.origin]);assert.equal(readPaint(world,'nodes',b.origin).color,'#abcdef');assert.equal(readPaint(world,'nodes',b.origin).glow,.9);
 resetPaint(world,'nodeDefaults',[]);assert.equal(readPaint(world,'nodes',a.origin).color,'#ffb000');validateWorld(world);
});
test('global Nodes defaults preserve legacy colors and inherited/copied explicit default-color overrides',()=>{
 const world=emptyWorld(),owner=addStructure(world,[0,0,0],1),legacy=addStructure(world,[9,0,0],2);legacy.color='#ffffff';
 writePaint(world,'nodeDefaults',[],{color:'#123456'});writePaint(world,'nodes',[owner.origin],{color:'#ffb000'});
 const variant=childNode(world,owner.origin,true);assert.equal(readPaint(world,'nodes',variant.origin).color,'#ffb000');
 const copy=copyNode(world,variant,[12,0,0]);assert.equal(readPaint(world,'nodes',copy.origin).color,'#ffb000');assert.equal(readPaint(world,'nodes',legacy.origin).color,'#ffffff');
 validateWorld(JSON.parse(JSON.stringify(world)));assert.throws(()=>writePaint(world,'nodeDefaults',[],{font:'serif'}),/Invalid/);
});
test('global Nodes defaults share workspace export and history without rewriting authored nodes',()=>{
 const saved=new Map(),store=createStore({getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)});let origin;
 store.change(world=>{origin=addStructure(world,[0,0,0],1).origin;});
 store.change(world=>writePaint(world,'nodeDefaults',[],{color:'#123456',glow:.7}));
 const restored=validateWorld(JSON.parse(JSON.stringify(store.world)));assert.equal(readPaint(restored,'nodes',origin).color,'#123456');assert.equal(restored.nodes[0].color,'#ffb000');
 store.undo();assert.equal(store.world.appearance.nodes,undefined);store.redo();assert.equal(readPaint(store.world,'nodes',origin).color,'#123456');
});

 test('document font size is independent of UI and world label font size',()=>{
 const world=emptyWorld(),node=addStructure(world,[0,0,0],1);
 const size=()=>documentFontPixels(readPaint(world,'nodeText',node.origin));
 const scale=()=>fontSizeScale(readPaint(world,'text'));
 assert.equal(size(),13);
 writePaint(world,'text',[],{fontSize:24});
 assert.equal(scale(),2);assert.equal(size(),13);
 writePaint(world,'text',[],{documentFontSize:30});
 assert.equal(size(),30);assert.equal(scale(),2);
 writePaint(world,'nodeText',[node.origin],{documentFontSize:18});
 assert.equal(size(),18);assert.equal(readPaint(world,'text').documentFontSize,30);
 assert.equal(documentFontPixels({documentFontSize:18},2),20);
 assert.equal(documentFontPixels({documentFontSize:18},100),DOCUMENT_FONT_SIZE.max);
 assert.equal(documentFontPixels({documentFontSize:18},-100),DOCUMENT_FONT_SIZE.min);
 const restored=validateWorld(JSON.parse(JSON.stringify(world)));
 assert.equal(documentFontPixels(readPaint(restored,'nodeText',node.origin)),18);
 for(const documentFontSize of [5,73,13.5,NaN])assert.throws(()=>writePaint(world,'text',[],{documentFontSize}),/Invalid/);
 const fields=visualProperties(true),i=fields.findIndex(p=>p.key==='fontSize');
 assert.equal(fields[i+1].key,'documentFontSize');assert.equal(fields[i+1].presentation,fields[i].presentation);
});


test('pattern source follows the existing underlined AC text carrier',()=>{
 const world=emptyWorld();
 world.appearance={text:{palette:{centerImagePixels:true,colors:['#00ffff']}},imageColors:{default:{enabled:true,manual:[],imageV2:{},acChannels:['text','textContour','glyphGlow'],paintLocks:[]}}};
 let paint=worldTextPaint(world);
 assert.equal(paint.patternSource,true);
 assert.equal(paint.patternContourSource,true);
 assert.equal(paint.patternGlowSource,true);
 world.appearance.imageColors.default.paintLocks=['ordinary:text'];
 paint=worldTextPaint(world);
 assert.equal(paint.patternSource,undefined,'locking text removes only text fill from pattern application');
 assert.equal(paint.patternContourSource,true,'the contour remains independently selected');
 assert.equal(paint.patternGlowSource,undefined,'the glow follows Text and therefore shares its disabled pattern source');
 world.appearance.imageColors.default.paintLocks=['ordinary:textContour'];
 paint=worldTextPaint(world);
 assert.equal(paint.patternSource,true);
 assert.equal(paint.patternContourSource,undefined,'locking contour removes only contour pattern application');
 world.appearance.imageColors.default.paintLocks=['ordinary:glyphGlow'];
 paint=worldTextPaint(world);
 assert.equal(paint.patternGlowSource,true,'the glow follows the active Text pattern even when its own target is locked');
 world.appearance.imageColors.default.paintLocks=[];
 world.appearance.imageColors.default.manual=['text'];
 paint=worldTextPaint(world);
 assert.equal(paint.textIndependent,true,'manual Text is the existing independent mode');
 assert.equal(paint.patternSource,undefined,'manual text is not an AC pattern carrier');
 assert.equal(paint.patternContourSource,true,'manual text leaves the independent contour carrier selected');
 assert.equal(paint.patternGlowSource,true,'manual text leaves the independent glow carrier selected');
 const node=addStructure(world,[0,0,0],1);
 node.textAppearance={palette:{centerImagePixels:true,colors:['#00ffff']}};
 world.appearance.imageColors.default.manual=[];
 world.appearance.imageColors[JSON.stringify(node.origin)]={enabled:true,inherit:true,manual:[],imageV2:{},paintLocks:['ordinary:text']};
 assert.equal(nodeTextPaint(world,node).patternSource,undefined,'a node-local lock overrides inherited pattern routing');
});
