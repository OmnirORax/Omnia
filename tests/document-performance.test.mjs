import test from 'node:test';import assert from 'node:assert/strict';
import {EditorState,EditorSelection} from '@codemirror/state';
import {glyphIndexAt,glyphField,sliceSource} from '../src/text/source.ts';
import {lexiconTextWindow} from '../src/text/lexicon.ts';
import {lexiconWindow} from '../src/text/model.ts';
import {emptyWorld,addStructure} from '../src/core/model.ts';
import {createInheritanceReader,inherited} from '../src/core/lattice.ts';
import {documentPresentation} from '../src/text/presentation.ts';
import {markdown} from '@codemirror/lang-markdown';
const decorationPlugin=read=>documentPresentation(read)[2];
test('indexed glyph ranges match a full scan at boundaries and avoid scanning offscreen entries',()=>{const values=Array.from({length:4000},(_,i)=>({at:i*2,part:{glyph:'a'}}));for(const from of [-1,0,1,2000,7998,8000])for(const size of [0,1,10,500]){const to=from+size;assert.deepEqual(values.slice(glyphIndexAt(values,from),glyphIndexAt(values,to)),values.filter(g=>g.at>=from&&g.at<to));}let reads=0;const observed=new Proxy(values,{get(target,key){if(/^\d+$/.test(String(key)))reads++;return Reflect.get(target,key);}});assert.equal(glyphIndexAt(observed,7998),3999);assert.ok(reads<=13);const state=EditorState.create({doc:'x'.repeat(8000),extensions:[glyphField.init(()=>values)]});assert.deepEqual(sliceSource(state,7996,8000).glyphs.map(g=>g.at),[0,2]);});
test('rope lexicon windows match the original full-string rule, including long words and Unicode boundaries',()=>{for(const text of ['abc def\n'.repeat(1000),'x'.repeat(3000),'élève naïve-test 𝛼\n'.repeat(100)]){const doc=EditorState.create({doc:text}).doc;for(let at=0;at<=text.length;at+=31)for(const radius of [0,1,16,256])assert.deepEqual(lexiconTextWindow(doc,at,radius),lexiconWindow(text,at,radius));assert.deepEqual(lexiconTextWindow(doc,doc.length),lexiconWindow(text,text.length));}});
test('batch inheritance matches canonical resolution, refreshes with a fresh pass and detects cycles',()=>{const world=emptyWorld(),a=addStructure(world,[0,0,0],1),b=addStructure(world,[2,0,0],2),c=addStructure(world,[4,0,0],3);b.variantOf=a.origin;c.variantOf=b.origin;a.label='base';a.glow=1;b.label='override';b.overrides=['label'];c.overrides=[];const before=structuredClone(world),read=createInheritanceReader(world);for(const node of [c,b,a])assert.deepEqual(read(node),inherited(node,world));assert.strictEqual(read(c),read(c));assert.deepEqual(world,before);a.glow=2;assert.equal(createInheritanceReader(world)(c).glow,2);a.variantOf=c.origin;assert.throws(()=>createInheritanceReader(world)(c),/Circular/);});
test('document decorations skip offscreen glyphs and preserve active heading-marker visibility',()=>{const state=EditorState.create({doc:'# Heading\ntext\n\ufffc\nother\n\ufffc',selection:EditorSelection.cursor(0),extensions:[markdown(),glyphField.init(()=>[{at:15,part:{glyph:'missing'}},{at:23,part:{glyph:'missing'}}])]}),plugin=decorationPlugin(()=>emptyWorld()),fake={state,dom:new EventTarget(),visibleRanges:[{from:0,to:18}]};const instance=plugin.create(fake);let glyphs=0,marks=0;instance.decorations.between(0,18,(_a,_b,value)=>{if(value.spec.widget)glyphs++;else marks++;});assert.equal(glyphs,1);assert.equal(marks,0);const inactive=state.update({selection:{anchor:10}}).state;const next=plugin.create({...fake,state:inactive});next.decorations.between(0,18,(_a,_b,value)=>{if(!value.spec.widget)marks++;});assert.equal(marks,1);});
test('document glyph widgets refresh changed labels, characters and assets without rebuilding for unrelated edits',()=>{let world=emptyWorld();const node=addStructure(world,[0,0,0],1);node.label='old';node.visual={character:'A'};const part={glyph:JSON.stringify(node.origin)},state=EditorState.create({doc:'\ufffc',extensions:[glyphField.init(()=>[{at:0,part}])]}),fake={state,dom:new EventTarget(),visibleRanges:[{from:0,to:1}]},plugin=decorationPlugin(()=>world),instance=plugin.create(fake);const widget=decorations=>{let result;decorations.between(0,1,(_a,_b,value)=>result=value.spec.widget);return result;};const before=widget(instance.decorations);world=structuredClone(world);world.nodes[0].label='new';world.nodes[0].visual.character='B';const changed=widget(instance.build(fake));assert.equal(before.eq(changed),false);assert.equal(changed.node.label,'new');world=structuredClone(world);world.nodes[0].text={version:1,content:['unrelated']};const same=widget(instance.build(fake));assert.equal(changed.eq(same),true);world=structuredClone(world);world.nodes[0].visual={assetId:'image'};world.assets=[{id:'image',kind:'image',name:'image',dataUrl:'data:image/png;base64,AA=='}];const image=widget(instance.build(fake));assert.equal(image.asset.id,'image');world=structuredClone(world);world.assets[0].dataUrl='data:image/png;base64,BB==';assert.equal(image.eq(widget(instance.build(fake))),false);});

test('text-only document viewport builds do not index or render the world glyph library',()=>{const world=new Proxy(emptyWorld(),{get(target,key){if(key==='nodes'||key==='assets')throw Error('Unneeded world scan');return Reflect.get(target,key);}}),state=EditorState.create({doc:'plain document',extensions:[glyphField]}),plugin=decorationPlugin(()=>world);assert.doesNotThrow(()=>plugin.create({state,dom:new EventTarget(),visibleRanges:[{from:0,to:state.doc.length}]}));});

test('document presentation registers and removes its keyboard and file-link listeners',()=>{
  const state=EditorState.create({doc:'plain document',extensions:[glyphField]}),calls=[];
  const dom={addEventListener(...args){calls.push(['add',...args]);},removeEventListener(...args){calls.push(['remove',...args]);}};
  const instance=decorationPlugin(()=>emptyWorld()).create({state,dom,visibleRanges:[{from:0,to:state.doc.length}]});
  assert.deepEqual(calls,[['add','keydown',instance.openFocusedLink,true],['add','click',instance.openFileLink,true]]);
  instance.destroy();
  assert.deepEqual(calls,[['add','keydown',instance.openFocusedLink,true],['add','click',instance.openFileLink,true],['remove','keydown',instance.openFocusedLink,true],['remove','click',instance.openFileLink,true]]);
});

test('emphasis markers follow the edited span on the same line and disappear on blur',()=>{
 const doc='**one** and *two* and `**literal**`';
 const state=EditorState.create({doc,selection:EditorSelection.cursor(3),extensions:[markdown(),glyphField]});
 const view={state,hasFocus:true,dom:new EventTarget(),visibleRanges:[{from:0,to:doc.length}]};
 const instance=decorationPlugin(()=>emptyWorld()).create(view);
 const hidden=()=>{
   const ranges=[];
   instance.decorations.between(0,doc.length,(from,to)=>{ranges.push([from,to]);});
   return ranges;
 };
 assert.deepEqual(hidden(),[[12,13],[16,17]]);
 view.state=state.update({selection:{anchor:7}}).state;
 instance.update({view,startState:state,state:view.state,transactions:[],selectionSet:true});
 const both=[[0,2],[5,7],[12,13],[16,17]];
 assert.deepEqual(hidden(),both);
 view.state=state;
 instance.update({view,startState:state,state,transactions:[],selectionSet:true});
 assert.deepEqual(hidden(),[[12,13],[16,17]]);
 view.hasFocus=false;
 instance.update({view,startState:state,state,transactions:[],focusChanged:true});
 assert.deepEqual(hidden(),both);
 view.hasFocus=true;
 instance.update({view,startState:state,state,transactions:[],focusChanged:true});
 assert.deepEqual(hidden(),[[12,13],[16,17]]);
});
