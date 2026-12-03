import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorState} from '@codemirror/state';
import {documentPalette,setDocumentPalette,showDocumentPalette} from '../src/text/palettePresentation.ts';
import {glyphField} from '../src/text/source.ts';

const palette={mode:'text',colors:['#ff0000','#0000ff'],distribution:'balanced',progression:'start-end',ink:'color',scale:3};
const mark=()=>({style:{setProperty(k,v){this[k]=v;},removeProperty(k){delete this[k];delete this[k.replace(/-([a-z])/g,(_,c)=>c.toUpperCase())];}}});

test('the GPU field measures wrapped text without scheduling editable span splits',async()=>{
 const state=EditorState.create({doc:'a long wrapped paragraph',extensions:[glyphField.init(()=>[])]});
 const measured=[];
 const view={state,visibleRanges:[{from:0,to:state.doc.length}],requestMeasure:request=>measured.push(request),
  dispatch(){assert.fail('GPU wrap points must stay out of editor state');}};
 const plugin=documentPalette.create(view);
 const gpuLayout={};
 plugin.pixels.watch=()=>{};
 plugin.pixels.read=()=>({point:{left:0,top:0},runs:[],wrapped:true});
 plugin.gpuGlow={mode:'field',read:()=>gpuLayout,
  update:layout=>assert.equal(layout,gpuLayout),dispose(){}};
 try{
  plugin.palette={...palette,distribution:'pixels',pixelWaitForIdle:false};
  plugin.enabled=true;
  plugin.measure(view,true);
  const [request]=measured;
  request.write(request.read(view),view);
  await Promise.resolve();
  assert.equal(measured.length,1);
 }finally{plugin.destroy();}
});
