import test from 'node:test';import assert from 'node:assert/strict';
import {EditorState} from '@codemirror/state';
import {documentPalette,showDocumentPalette,createDocumentPalettePaint} from '../src/text/palettePresentation.ts';
import {glyphField,toSource} from '../src/text/source.ts';
import {mipmapGlowParameters,sigmaToMipmapLod} from '../src/scene/mipmapTextGlow.ts';
import {textGlowLayers} from '../src/properties/textGlow.ts';
import {validPaletteSettings} from '../src/properties/textPalette.ts';

test('mipmap glow shares SVG layer opacity and scales the footprint in target pixels',()=>{
 const glow=1.5,spread=6;
 const css=mipmapGlowParameters({glow,spread},640,480);
 const half=mipmapGlowParameters({glow,spread,pixelRatio:.5},320,240);
 const layers=textGlowLayers(glow,spread);
 assert.deepEqual(css.opacity,layers.map(layer=>layer.opacity));
 assert.deepEqual(half.opacity,css.opacity);
 assert.deepEqual(half.lod,layers.map(layer=>sigmaToMipmapLod(layer.blur*.25,8)));
 assert.ok(half.lod.every((lod,index)=>lod<css.lod[index]));
 assert.deepEqual(mipmapGlowParameters({glow:0,spread},640,480).opacity,[0,0,0]);
 assert.deepEqual(mipmapGlowParameters({glow,spread},1,1).lod,[0,0,0]);
});

test('document gradients decorate visible text runs, exclude glyphs, and disappear outside within-text mode',()=>{
 const source=toSource({version:1,content:['abc ',{glyph:'x',word:'glyph'},' def\nsecond line\nhidden']});let state=EditorState.create({doc:source.text,extensions:[glyphField.init(()=>source.glyphs)]});const view={state,visibleRanges:[{from:0,to:state.doc.line(2).to}]},plugin=documentPalette.create(view),tr=state.update({effects:showDocumentPalette.of(true)});view.state=tr.state;plugin.update({view,transactions:[tr],docChanged:false,viewportChanged:false});const spans=[];plugin.decorations.between(0,view.state.doc.length,(from,to)=>spans.push([from,to]));assert.equal(spans.length,3);assert.ok(spans.every(([from,to])=>to<=view.visibleRanges[0].to&&!(from<=4&&to>4)));
 const off=view.state.update({effects:showDocumentPalette.of(false)});view.state=off.state;plugin.update({view,transactions:[off]});assert.equal(plugin.decorations.size,0);
});
test('native emoji clusters are outside gradient/filter spans through edits and viewport changes',()=>{
 const emojis=['😀','👩🏽‍💻','🇸🇪','1️⃣','❤️','🏳️‍🌈'];const text='before '+emojis.join(' text ')+' after\nhidden 😀',state=EditorState.create({doc:text,extensions:[glyphField.init(()=>[])]}),view={state,visibleRanges:[{from:0,to:state.doc.line(1).to}]},plugin=documentPalette.create(view);
 function update(tr,viewportChanged=false){view.state=tr.state;plugin.update({view,transactions:[tr],docChanged:tr.docChanged,viewportChanged});const gradients=[],native=[];plugin.decorations.between(0,view.state.doc.length,(from,to,mark)=>(mark.spec.class==='cm-native-emoji'?native:gradients).push([from,to]));return {gradients,native};}
 const check=({gradients,native})=>{assert.equal(native.length,emojis.length);for(const [from,to]of native){assert.ok(emojis.includes(view.state.sliceDoc(from,to)));assert.ok(!gradients.some(([a,b])=>a<to&&b>from));assert.ok(to<=view.visibleRanges[0].to);}assert.ok(gradients.length>0);};
 check(update(view.state.update({effects:showDocumentPalette.of(true)})));view.visibleRanges[0].to++;check(update(view.state.update({changes:{from:0,insert:'x'}})));view.visibleRanges=[{from:view.state.doc.line(2).from,to:view.state.doc.length}];const scrolled=update(view.state.update({}),true);assert.equal(scrolled.native.length,1);assert.equal(view.state.sliceDoc(...scrolled.native[0]),'😀');
 const off=update(view.state.update({effects:showDocumentPalette.of(false)}));assert.deepEqual(off,{gradients:[],native:[]});
});