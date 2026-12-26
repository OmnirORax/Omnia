import test from 'node:test';
import assert from 'node:assert/strict';
import {isImportedFont,importFont} from '../src/properties/importedFont.ts';
import {validatePaint,fontOptions} from '../src/properties/visual.ts';
import {emptyWorld,addStructure,validateWorld} from '../src/core/model.ts';
import {createStore,resetWebsiteSettings} from '../src/core/store.ts';
import {writePaint,readPaint,resetPaint} from '../src/core/appearance.ts';
import {parseWorkspaceFile} from '../src/core/transfer.ts';
import {privateSnapshot} from '../src/backend/workspaceSnapshot.ts';
import {DEFAULT_TEXT_FONT} from '../src/properties/defaultFont.ts';
import {captureAutoColorPreset,applyAutoColorPreset} from '../src/scene/autoColorPresets.ts';
test('embedded fonts survive saved worlds and reject URLs or oversized data',()=>{
 const font='data:font/woff2;base64,d09GMg==';assert.equal(isImportedFont(font),true);validatePaint({font},true);
 const world=emptyWorld();world.appearance.text={font};const saved=JSON.stringify(world);assert.equal(createStore({getItem:()=>saved,setItem:()=>{}}).world.appearance.text.font,font);
 for(const font of ['https://example.com/font.woff2','data:text/html;base64,AAAA','data:font/woff2;base64,'+'A'.repeat(700000)])assert.throws(()=>validatePaint({font},true));
 assert.throws(()=>validatePaint({font},false));
});
test('font import rejects invalid signatures and oversized files before decoding',async()=>{
 await assert.rejects(importFont(new File(['bad'],'bad.woff2')),/Choose a WOFF/);
 await assert.rejects(importFont(new File([new Uint8Array(512*1024+1)],'huge.woff2')),/512 KiB/);
});

const first='data:font/woff2;base64,d09GMg==',second='data:font/woff;base64,d09GRg==';
test('imported choices survive switching, reload, reset, undo, local and private workspace transfer',()=>{
 let saved=null;const storage={getItem:()=>saved,setItem:(_,value)=>{saved=value;}};
 const store=createStore(storage);
 store.change(world=>writePaint(world,'text',[],{font:first,fontName:'First'}));
 store.change(world=>writePaint(world,'text',[],{font:second,fontName:'Second'}));
 store.change(world=>writePaint(world,'text',[],{font:'serif'}));
 const restored=createStore(storage),world=restored.world;
 const choices=()=>fontOptions(readPaint(restored.world,'text'),restored.world.appearance.importedFonts);
 assert.equal(world.appearance.text.font,'serif');assert.ok(choices().some(p=>p.id===DEFAULT_TEXT_FONT));
 assert.deepEqual(choices().filter(p=>[first,second].includes(p.id)),[{id:first,label:'First'},{id:second,label:'Second'}]);
 restored.change(world=>writePaint(world,'text',[],{font:first}));assert.equal(restored.world.appearance.text.fontName,'First');
 restored.undo();assert.equal(restored.world.appearance.text.font,'serif');restored.redo();
 restored.change(world=>resetPaint(world,'text',[]));assert.equal(choices().filter(p=>[first,second].includes(p.id)).length,2);
 restored.change(resetWebsiteSettings);assert.equal(choices().filter(p=>[first,second].includes(p.id)).length,2);
 const portable=structuredClone(restored.world);portable.scene.image=null;
 const file=parseWorkspaceFile(JSON.stringify({format:'omnium-v2-workspace',version:1,world:portable,scenes:[]}));
 assert.deepEqual(file.world.appearance.importedFonts,portable.appearance.importedFonts);
 const snapshot=privateSnapshot(JSON.parse(JSON.stringify({format:'omnium-v2-private-workspace',version:1,world:portable,images:[]})));
 assert.deepEqual(snapshot.world.appearance.importedFonts,portable.appearance.importedFonts);
});
test('legacy embedded font survives first switch, and node and preset imports use the same library',()=>{
 const world=emptyWorld();world.appearance.text={font:first,fontName:'Legacy'};
 writePaint(world,'text',[],{font:'system'});assert.deepEqual(world.appearance.importedFonts,[{id:first,label:'Legacy'}]);
 const node=addStructure(world,[0,0,0],1);writePaint(world,'nodeText',[node.origin],{font:second,fontName:'Node font'});
 resetPaint(world,'nodeText',[node.origin]);assert.equal(world.appearance.importedFonts.length,2);
 writePaint(world,'text',[],{font:second});const preset=captureAutoColorPreset(world,undefined,'image','Font preset');
 writePaint(world,'text',[],{font:'sans'});applyAutoColorPreset(world,undefined,'image',preset);
 assert.equal(world.appearance.text.font,second);assert.equal(world.appearance.text.fontName,'Node font');assert.equal(world.appearance.importedFonts.length,2);
 validateWorld(world);
});
test('invalid and duplicated font entries cannot enter workspace saves',()=>{
 for(const library of [[{id:'https://example.com/font',label:'bad'}],[{id:first,label:''}],[{id:first,label:'First'},{id:first,label:'Duplicate'}]]){
  const world=emptyWorld();world.appearance.importedFonts=library;assert.throws(()=>validateWorld(world),/Invalid imported font library/);
 }
});
