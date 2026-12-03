import test from 'node:test';import assert from 'node:assert/strict';
import {EditorState} from '@codemirror/state';
import {documentPalette,showDocumentPalette,createDocumentPalettePaint} from '../src/text/palettePresentation.ts';
import {glyphField,toSource} from '../src/text/source.ts';
import {documentPixelGlowBatches,paintDocumentPixelGlowBatches} from '../src/text/documentPixelGlow.ts';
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

test('Image Pixels accepts either glow mode and preserves saves predating the selector',()=>{
 assert.equal(validPaletteSettings({distribution:'pixels'}),true);
 assert.equal(validPaletteSettings({distribution:'pixels',pixelGlowMode:'svg'}),true);
 assert.equal(validPaletteSettings({distribution:'pixels',pixelGlowMode:'mipmap'}),true);
 assert.equal(validPaletteSettings({distribution:'pixels',pixelGlowMode:'unknown'}),false);
});

test('pixel glow batches use stable line boundaries without nesting adjacent groups',()=>{
 const {doc}=EditorState.create({doc:Array.from({length:22},(_,index)=>`Row ${index}`).join('\n')});
 const ranges=(from,to)=>{
  const batches=documentPixelGlowBatches({state:{doc},viewport:{from,to}}),result=[];
  for(let range=batches.iter();range.value;range.next())result.push([range.from,range.to]);
  return result;
 };
 const expected=[[doc.line(7).from,doc.line(12).to],[doc.line(13).from,doc.line(18).to]];
 assert.deepEqual(ranges(doc.line(8).from,doc.line(13).to),expected);
 assert.deepEqual(ranges(doc.line(10).from,doc.line(18).to),expected);
});

test('pixel glow batches yield to unpositioned fragments and native editor content',()=>{
 const span=(positioned=true)=>({
  nodeType:1,tagName:'SPAN',className:'cm-image-palette',childElementCount:0,hasAttribute:()=>positioned,
 });
 const line=(...childNodes)=>({className:'cm-line',childNodes});
 const group={children:[line(span()),line(span())],toggleAttribute(_name,value){this.batched=value;}};
 const update=()=>paintDocumentPixelGlowBatches({querySelectorAll:()=>[group]});
 update();assert.equal(group.batched,true);
 group.children[1]=line(span(false));
 update();assert.equal(group.batched,false);
 group.children[1]=line(span(),{...span(),className:'cm-native-emoji'});
 update();assert.equal(group.batched,false);
 group.children[1]=line(span(),{nodeType:3,textContent:'unpainted'});
 update();assert.equal(group.batched,false);
 group.children[1]=line(span());
 update();assert.equal(group.batched,true);
});

test('document gradients decorate visible text runs, exclude glyphs, and disappear outside within-text mode',()=>{
 const source=toSource({version:1,content:['abc ',{glyph:'x',word:'glyph'},' def\nsecond line\nhidden']});let state=EditorState.create({doc:source.text,extensions:[glyphField.init(()=>source.glyphs)]});const view={state,visibleRanges:[{from:0,to:state.doc.line(2).to}]},plugin=documentPalette.create(view),tr=state.update({effects:showDocumentPalette.of(true)});view.state=tr.state;plugin.update({view,transactions:[tr],docChanged:false,viewportChanged:false});const spans=[];plugin.decorations.between(0,view.state.doc.length,(from,to)=>spans.push([from,to]));assert.equal(spans.length,3);assert.ok(spans.every(([from,to])=>to<=view.visibleRanges[0].to&&!(from<=4&&to>4)));
 const off=view.state.update({effects:showDocumentPalette.of(false)});view.state=off.state;plugin.update({view,transactions:[off]});assert.equal(plugin.decorations.size,0);
});
test('one reusable document filter derives full-saturation glow and reuses unchanged strength/spread',()=>{
 const old=globalThis.document;let created=0;class Element{children=[];style={setProperty(k,v){this[k]=v;},removeProperty(k){delete this[k];}};attrs={};toggleAttribute(k,v){if(v)this.attrs[k]='';else delete this.attrs[k];}setAttribute(k,v){this.attrs[k]=v;}append(n){this.children.push(n);n.parent=this;}replaceChildren(){this.children=[];}remove(){this.parent.children=this.parent.children.filter(n=>n!==this);}}
 const body=new Element();globalThis.document={body,createElementNS:()=>{created++;return new Element();}};
 try{const host=new Element(),paint={palette:{mode:'text',colors:['#ff0000','#0000ff']},glow:1,glowSpread:6},sink=createDocumentPalettePaint(host);assert.equal(sink.render(paint),true);assert.equal(body.children.length,1);assert.match(host.style['--document-palette-gradient'],/in srgb/);const first=created;sink.render({...paint,fontSize:18});assert.equal(created,first);const transfer=body.children[0].children[0].children[0];assert.equal(transfer.children[0].attrs.slope,'4');assert.equal(transfer.children[0].attrs.intercept,'-3');assert.equal(sink.render({...paint,palette:undefined}),true);assert.equal(host.style['--document-palette-gradient'],undefined);sink.dispose();assert.equal(body.children.length,0);
 }finally{globalThis.document=old;}
});
test('native emoji clusters are outside gradient/filter spans through edits and viewport changes',()=>{
 const emojis=['😀','👩🏽‍💻','🇸🇪','1️⃣','❤️','🏳️‍🌈'];const text='before '+emojis.join(' text ')+' after\nhidden 😀',state=EditorState.create({doc:text,extensions:[glyphField.init(()=>[])]}),view={state,visibleRanges:[{from:0,to:state.doc.line(1).to}]},plugin=documentPalette.create(view);
 function update(tr,viewportChanged=false){view.state=tr.state;plugin.update({view,transactions:[tr],docChanged:tr.docChanged,viewportChanged});const gradients=[],native=[];plugin.decorations.between(0,view.state.doc.length,(from,to,mark)=>(mark.spec.class==='cm-native-emoji'?native:gradients).push([from,to]));return {gradients,native};}
 const check=({gradients,native})=>{assert.equal(native.length,emojis.length);for(const [from,to]of native){assert.ok(emojis.includes(view.state.sliceDoc(from,to)));assert.ok(!gradients.some(([a,b])=>a<to&&b>from));assert.ok(to<=view.visibleRanges[0].to);}assert.ok(gradients.length>0);};
 check(update(view.state.update({effects:showDocumentPalette.of(true)})));view.visibleRanges[0].to++;check(update(view.state.update({changes:{from:0,insert:'x'}})));view.visibleRanges=[{from:view.state.doc.line(2).from,to:view.state.doc.length}];const scrolled=update(view.state.update({}),true);assert.equal(scrolled.native.length,1);assert.equal(view.state.sliceDoc(...scrolled.native[0]),'😀');
 const off=update(view.state.update({effects:showDocumentPalette.of(false)}));assert.deepEqual(off,{gradients:[],native:[]});
});
test('colored text changes the shared glow filter transfer without changing the glow profile',()=>{
 const old=globalThis.document;class Element{children=[];style={setProperty(){},removeProperty(){}};attrs={};toggleAttribute(k,v){if(v)this.attrs[k]='';else delete this.attrs[k];}setAttribute(k,v){this.attrs[k]=v;}append(n){this.children.push(n);}replaceChildren(){this.children=[];}remove(){}}
 const body=new Element();globalThis.document={body,createElementNS:()=>new Element()};try{const sink=createDocumentPalettePaint(new Element()),paint={palette:{mode:'text',colors:['#ff0000','#000000'],ink:'color'},glow:1};sink.render(paint);const transfer=body.children[0].children[0].children[0];assert.equal(transfer.children[0].attrs.slope,'1');assert.equal(transfer.children[0].attrs.intercept,'0');const filter=body.children[0].children[0],matrix=filter.children.find(n=>n.attrs.result==='glowEnergy').attrs.values.split(' ').map(Number),alpha=(r,g,b)=>Math.max(0,Math.min(1,matrix[15]*r+matrix[16]*g+matrix[17]*b));assert.equal(alpha(0,0,0),0);assert.equal(alpha(1,0,0),1);assert.equal(alpha(0,0,1),1);assert.ok(filter.children.some(n=>n.attrs.result==='luminousGlow'&&n.attrs.operator==='in'&&n.attrs.in2==='glowColor'));sink.dispose();}finally{globalThis.document=old;}
});
