import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorState} from '@codemirror/state';
import {documentPalette,setDocumentPalette,showDocumentPalette} from '../src/text/palettePresentation.ts';
import {glyphField} from '../src/text/source.ts';

const palette={mode:'text',colors:['#ff0000','#0000ff'],distribution:'balanced',progression:'start-end',ink:'color',scale:3};
const mark=()=>({style:{setProperty(k,v){this[k]=v;},removeProperty(k){delete this[k];delete this[k.replace(/-([a-z])/g,(_,c)=>c.toUpperCase())];}}});

test('cursor/focus redraws reattach start-end paint to replacement spans without changing settings',()=>{
 const previousDocument=globalThis.document;
 globalThis.document={createElement:()=>({getContext:()=>({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){}}),toDataURL:()=> 'data:image/png;base64,pattern'})};
 const state=EditorState.create({doc:'abc\ndef',extensions:[glyphField.init(()=>[])]}),measures=[];
 const view={state,visibleRanges:[{from:0,to:7}],requestMeasure:measure=>measures.push(measure)},plugin=documentPalette.create(view);
 let element=mark(),reads=0;
 plugin.stream.read=()=>{reads++;return {total:60,marks:[{element,start:30,end:60,width:30}]};};
 function update(spec={},flags={}){
  const tr=view.state.update(spec);view.state=tr.state;
  plugin.update({view,transactions:[tr],docChanged:tr.docChanged,viewportChanged:false,geometryChanged:false,selectionSet:!!tr.selection,focusChanged:false,...flags});
 }
 function flush(){while(measures.length){const measure=measures.shift();measure.write(measure.read(view));}}
 try{
  update({effects:[setDocumentPalette.of(palette),showDocumentPalette.of(true)]});flush();
  const expected=element.style.backgroundImage;assert.ok(expected);assert.equal(element.style.backgroundPosition,'-30px 0px');
  // The editor's selection-dependent formatting redraw replaces the painted span.
  const previous=element;element=mark();update({selection:{anchor:5}});
  assert.equal(measures.length,1,'selection-only updates must schedule repaint after DOM reconciliation');
  flush();assert.equal(element.style.backgroundImage,expected);assert.equal(previous.style.backgroundImage,undefined);
  assert.equal(element.style.backgroundSize,'180px 100%');assert.equal(plugin.palette,palette);
  element=mark();update({}, {focusChanged:true});flush();assert.equal(element.style.backgroundImage,expected);
  // Repeated cursor changes coalesce into one read of the final mounted DOM.
  element=mark();update({selection:{anchor:1}});update({selection:{anchor:6}});assert.equal(measures.length,1);
  flush();assert.equal(element.style.backgroundImage,expected);assert.equal(reads,4);
  update();assert.equal(measures.length,0,'unrelated updates need no extra geometry work');
  update({effects:showDocumentPalette.of(false)});update({selection:{anchor:2}});assert.equal(measures.length,0);
 }finally{plugin.destroy();globalThis.document=previousDocument;}
});

test('selection changes invalidate cached ink-row element references without discarding raster caches',()=>{
 const state=EditorState.create({doc:'abc',extensions:[glyphField.init(()=>[])]}),measures=[];
 const view={state,visibleRanges:[{from:0,to:3}],requestMeasure:measure=>measures.push(measure)},plugin=documentPalette.create(view);
 const p={...palette,progression:'ink-serpentine'};
 let tr=state.update({effects:[setDocumentPalette.of(p),showDocumentPalette.of(true)]});view.state=tr.state;
 plugin.update({view,transactions:[tr]});measures.shift().write([]);plugin.dirty=false;
 const raster=plugin.ink;let invalidated=0;plugin.ink.invalidate=()=>invalidated++;
 tr=view.state.update({selection:{anchor:2}});view.state=tr.state;
 plugin.update({view,transactions:[tr],selectionSet:true,geometryChanged:false});
 assert.equal(measures.length,1);assert.equal(plugin.dirty,true,'row references/geometry must be read after redraw');
 assert.equal(plugin.ink,raster);assert.equal(invalidated,0,'unchanged glyph rows reuse their existing raster cache');
 plugin.destroy();assert.deepEqual(measures[0].read(view),[]);measures[0].write([]);
});

for(const mode of ['image','pixels'])test(`${mode} document coordinates are reapplied after cursor and focus redraws`,()=>{
 const state=EditorState.create({doc:'abc',extensions:[glyphField.init(()=>[])]}),measures=[];
 const view={state,visibleRanges:[{from:0,to:3}],requestMeasure:m=>measures.push(m)},plugin=documentPalette.create(view);
 let painted=0;
 if(mode==='pixels'){
  plugin.pixels.watch=()=>{};plugin.pixels.read=()=>({point:{left:0,top:0},cuts:[],runs:[]});plugin.pixels.render=()=>painted++;
 }else{plugin.field.read=()=>[];plugin.field.render=()=>painted++;}
 const p={...palette,progression:'start-end',distribution:mode,...(mode==='image'?{field:{width:2,height:1,cells:[0,1]}}:{})};
 function update(spec={},flags={}){
  const tr=view.state.update(spec);view.state=tr.state;plugin.update({view,transactions:[tr],selectionSet:!!tr.selection,...flags});
 }
 function flush(){
  assert.equal(measures.length,1);const m=measures.shift();m.write(m.read(view));
 }
 try{
  update({effects:[setDocumentPalette.of(p),showDocumentPalette.of(true)]});flush();
  update({selection:{anchor:2}});
  update({}, {focusChanged:true});flush();
  assert.equal(painted,2);assert.equal(plugin.palette,p);
 }finally{plugin.destroy();}
});

test('cached Image Pixels bind newly mounted spans during a held click and scroll',()=>{
 const previousWindow=globalThis.window;
 globalThis.window=new EventTarget();
 const state=EditorState.create({doc:'first\nsecond',extensions:[glyphField.init(()=>[])]}),measures=[];
 const view={state,visibleRanges:[{from:0,to:5}],requestMeasure:measure=>measures.push(measure)};
 const plugin=documentPalette.create(view);
 let mounted={},painted;
 plugin.pixels.watch=()=>{};
 plugin.pixels.read=()=>({point:{left:0,top:0},cuts:[],runs:[{element:mounted,x:0,y:0}]});
 plugin.pixels.render=(_view,layout)=>{painted=layout.runs[0].element;};
 function update(spec={},flags={}){
  const tr=view.state.update(spec);view.state=tr.state;plugin.update({view,transactions:[tr],selectionSet:!!tr.selection,...flags});
 }
 function flush(){
  assert.equal(measures.length,1);
  const measure=measures.shift();measure.write(measure.read(view),view);
  assert.equal(painted,mounted);
 }
 try{
  update({effects:[setDocumentPalette.of({...palette,distribution:'pixels',pixelWaitForIdle:true}),showDocumentPalette.of(true)]});
  assert.equal(measures.length,1,'initial coordinates use the layout pass');
  flush();
  window.dispatchEvent(Object.assign(new Event('pointerdown'),{pointerId:1}));
  mounted={};
  update({selection:{anchor:2}});
  assert.equal(measures.length,1,'a click queues measurements even while the pointer is held');
  view.visibleRanges=[{from:6,to:12}];mounted={};
  update({}, {viewportChanged:true});
  flush();
  mounted={};
  update({selection:{anchor:8}});
  flush();
 }finally{plugin.destroy();globalThis.window=previousWindow;}
});

test('the GPU field measures wrapped text without scheduling editable span splits',async()=>{
 const state=EditorState.create({doc:'a long wrapped paragraph',extensions:[glyphField.init(()=>[])]});
 const measured=[];
 const view={state,visibleRanges:[{from:0,to:state.doc.length}],requestMeasure:request=>measured.push(request),
  dispatch(){assert.fail('GPU wrap points must stay out of editor state');}};
 const plugin=documentPalette.create(view);
 const gpuLayout={};
 plugin.pixels.watch=()=>{};
 plugin.pixels.read=(_view,splitWrapped,includeWrapped)=>{
  assert.equal(splitWrapped,false);
  assert.equal(includeWrapped,true);
  return {point:{left:0,top:0},cuts:[0,8],runs:[],wrapped:true};
 };
 plugin.gpuGlow={mode:'field',read:()=>gpuLayout,
  update:layout=>assert.equal(layout,gpuLayout),dispose(){}};
 try{
  plugin.palette={...palette,distribution:'pixels',pixelWaitForIdle:false};
  plugin.enabled=true;
  plugin.measure(view,true);
  const [request]=measured;
  request.write(request.read(view),view);
  await Promise.resolve();
  assert.deepEqual(plugin.cuts,[]);
 }finally{plugin.destroy();}
});

test('typing keeps wrap cuts for untouched Image Pixels lines',()=>{
 const state=EditorState.create({doc:'first line\nsecond line\nthird line',extensions:[glyphField.init(()=>[])]});
 const view={state,visibleRanges:[{from:0,to:state.doc.length}],requestMeasure(){}},plugin=documentPalette.create(view);
 plugin.pixels.watch=()=>{};
 try{
  const setup=state.update({effects:[setDocumentPalette.of({...palette,distribution:'pixels'}),showDocumentPalette.of(true)]});
  view.state=setup.state;plugin.update({view,transactions:[setup]});
  plugin.cuts=[5,17,28];
  const edit=view.state.update({changes:{from:15,insert:'++'}});
  view.state=edit.state;view.visibleRanges=[{from:0,to:edit.state.doc.length}];
  plugin.update({view,startState:edit.startState,changes:edit.changes,docChanged:true,transactions:[edit]});
  assert.deepEqual(plugin.cuts,[5,30]);
  const starts=[];
  plugin.decorations.between(0,view.state.doc.length,from=>starts.push(from));
  assert.deepEqual(starts,[0,5,11,25,30]);
 }finally{plugin.destroy();}
});

test('Wait for idle holds the cached image through scroll and measures after scrolling stops',async()=>{
 const previousWindow=globalThis.window;
 const {TEXT_QUIET_MS}=await import('../src/text/idleTextWork.ts');
 globalThis.window=new EventTarget();
 const state=EditorState.create({doc:'a long wrapped paragraph',extensions:[glyphField.init(()=>[])]}),measures=[];
 const view={state,visibleRanges:[{from:0,to:state.doc.length}],requestMeasure:measure=>measures.push(measure)};
 const plugin=documentPalette.create(view);
 const pixelPalette={...palette,distribution:'pixels',pixelWaitForIdle:true};
 const reads=[];
 let deferScroll;
 plugin.pixels.watch=(_view,defer)=>{deferScroll=defer;};
 plugin.pixels.read=(_view,splitWrapped)=>{
  reads.push(splitWrapped);
  return {point:{left:0,top:0},cuts:[],runs:[],wrapped:true};
 };
 plugin.pixels.render=()=>{};
 function update(spec={},flags={}){
  const tr=view.state.update(spec);view.state=tr.state;view.visibleRanges=[{from:0,to:tr.state.doc.length}];
  plugin.update({view,startState:tr.startState,changes:tr.changes,docChanged:tr.docChanged,transactions:[tr],...flags});
 }
 function flush(){
  assert.equal(measures.length,1);
  const measure=measures.shift();measure.write(measure.read(view),view);
 }
 const pointer=type=>Object.assign(new Event(type),{pointerId:1});
 try{
  update({effects:[setDocumentPalette.of(pixelPalette),showDocumentPalette.of(true)]});flush();
  window.dispatchEvent(pointer('pointerdown'));
  update({changes:{from:5,insert:'!'}},{selectionSet:true});
  update({},{geometryChanged:true,viewportChanged:true});
  assert.equal(measures.length,0,'typing and the resulting geometry changes do not remeasure immediately');
  window.dispatchEvent(new Event('keydown'));
  await new Promise(resolve=>setTimeout(resolve,TEXT_QUIET_MS+15));
  assert.equal(measures.length,0,'input still blocks the idle job');
  update({selection:{anchor:2}},{selectionSet:true});flush();
  assert.deepEqual(reads,[false,false],'a click can still position cached pixels before scrolling');
  assert.equal(deferScroll(),true);
  update({},{viewportChanged:true,viewportMoved:true});
  assert.equal(measures.length,0,'scrolling does not scan newly mounted spans or move the image');
  window.dispatchEvent(pointer('pointerup'));
  await new Promise(resolve=>setTimeout(resolve,TEXT_QUIET_MS/2));
  assert.equal(deferScroll(),true);
  update({},{viewportChanged:true,viewportMoved:true});
  await new Promise(resolve=>setTimeout(resolve,TEXT_QUIET_MS*3/4));
  assert.equal(measures.length,0,'continued scroll extends the idle deadline');
  await new Promise(resolve=>setTimeout(resolve,TEXT_QUIET_MS+30));
  flush();
  assert.equal(reads.at(-1),true,'wrapped spans are split after activity settles');
  update({effects:setDocumentPalette.of({...pixelPalette,pixelWaitForIdle:false})});flush();
  assert.equal(deferScroll(),false,'the live path still updates the image origin');
  update({changes:{from:6,insert:'!'}});flush();
  assert.deepEqual(reads.slice(-2),[true,true],'disabling the toggle restores immediate wrap measurement');
 }finally{plugin.destroy();globalThis.window=previousWindow;}
});
