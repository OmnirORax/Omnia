import test from 'node:test';import assert from 'node:assert/strict';
import {DEFAULT_AC_GLOW,DEFAULT_UI_EMISSION} from '../src/properties/uiEmission.ts';
import {worldLabelEmission} from '../src/textureGlow.ts';
import {textSprite,label,updateLabelPaint,disposeLabel} from '../src/world/labels.ts';
function canvasFixture(){const previous=globalThis.document;let advance=8,resolveFont;const fontReady=new Promise(resolve=>resolveFont=resolve);globalThis.document={createElement(){const canvas={width:1,height:1};const ctx={font:'',measureText:text=>({width:text.length*advance}),clearRect(){},fillText(){},getImageData:()=>({data:new Uint8ClampedArray(canvas.width*canvas.height*4)}),putImageData(){}};canvas.getContext=()=>ctx;return canvas;},fonts:{load:()=>fontReady}};return {restore:()=>globalThis.document=previous,fontReady(){advance=18;resolveFont();}};}
test('world text preserves measured font proportions at narrow and wide glyph advances',()=>{const f=canvasFixture();try{const mesh=textSprite('Efficiency significance','#ffffff',false,false,false,'sans',0,'#ffffff',{},true);try{const texture=mesh.material.map.image;assert.ok(Math.abs(mesh.scale.x/mesh.scale.y-texture.width/texture.height)<1e-10);assert.ok(Math.abs(mesh.scale.y-.6)<1e-10);}finally{disposeLabel(mesh);}}finally{f.restore();}});
test('font load replaces texture metrics and preserves authored font-size scale',async()=>{const f=canvasFixture();try{const mesh=label('Efficiency significance',{font:'data:font/ttf;base64,AAEAAA==',fontSize:24});const oldWidth=mesh.scale.x;f.fontReady();await new Promise(resolve=>setImmediate(resolve));try{assert.ok(mesh.scale.x>oldWidth);assert.ok(Math.abs(mesh.scale.x/mesh.scale.y-mesh.material.map.image.width/mesh.material.map.image.height)<1e-10);const scale=mesh.scale.clone();updateLabelPaint(mesh,{font:'data:font/ttf;base64,AAEAAA==',fontSize:24,color:'#ff8800'});assert.deepEqual(mesh.scale,scale);}finally{disposeLabel(mesh);}}finally{f.restore();}});

test('opted-in world labels reuse coverage for AC intensity and spread, with a native manual halo',()=>{
 const f=canvasFixture(),prior=Object.getOwnPropertyDescriptor(globalThis,'location');
 Object.defineProperty(globalThis,'location',{configurable:true,value:{search:'?worldac=preview'}});
 const palette=(spread,stops)=>({version:2,mode:'text',colors:['#ffffff'],uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow:{...DEFAULT_AC_GLOW,spread,stops}}});
 try{const mesh=label('AC label',{glow:.4,glowSpread:5,palette:palette(5,2)}),texture=mesh.material.map,version=texture.version;
  try{
   assert.equal(worldLabelEmission(mesh.material).strength,1);
   updateLabelPaint(mesh,{glow:.4,glowSpread:5,palette:palette(80,4)});
   assert.equal(worldLabelEmission(mesh.material).settings.spread,80);assert.equal(worldLabelEmission(mesh.material).settings.stops,4);assert.equal(mesh.material.map,texture);assert.equal(texture.version,version);
   updateLabelPaint(mesh,{glow:.4,glowSpread:5});assert.equal(worldLabelEmission(mesh.material).settings,undefined);assert.equal(texture.version,version);
   updateLabelPaint(mesh,{glow:1,glowSpread:12});assert.ok(texture.version>version,'manual halo still updates');
  }finally{disposeLabel(mesh);}
 }finally{if(prior)Object.defineProperty(globalThis,'location',prior);else delete globalThis.location;f.restore();}
});
