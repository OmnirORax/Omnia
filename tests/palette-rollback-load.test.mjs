import test from 'node:test';import assert from 'node:assert/strict';
import {emptyWorld,addStructure,validateWorld} from '../src/core/model.ts';
import {createAutoColors,configureImageV2} from '../src/scene/autoColors.ts';
import {imageV2Palette} from '../src/scene/imageV2Settings.ts';
import {imageColorCombo,comboPalette} from '../src/scene/colorCombo.ts';
const pixels=new Uint8ClampedArray([255,0,0,255,0,0,255,255]);
function fixture(){const world=emptyWorld(),node=addStructure(world,[0,0,0],1);node.text={version:1,content:['Keep **all** document content.']};node.textAppearance={color:'#abcdef',glowColor:'#123456',font:'mono',glow:1.2};world.appearance={text:{color:'#fedcba',glow:.8},imageColors:{default:{enabled:true,manual:['nodeGlow'],mode:'text',palette:{distribution:'pixels',pixelVariationMode:'density'}}}};return world;}
test('legacy rules and caches are discarded at load without changing documents or manual paint',async()=>{
 const input=fixture(),before=structuredClone(input),world=validateWorld(input);let samples=0;
 const auto=createAutoColors({read:()=>world,change:fn=>fn(world),sample:async()=>{samples++;return pixels;},error:error=>{throw error;}});
 try{
  auto.update();await auto.settle();assert.equal(samples,0);
  assert.deepEqual(world.nodes,before.nodes);assert.deepEqual(world.appearance.text,before.appearance.text);
  assert.deepEqual(world.appearance.imageColors.default,{enabled:false,manual:[]});
  configureImageV2(world,undefined,{},true);auto.update();await auto.settle();
  assert.equal(samples,1);assert.equal(world.appearance.text.palette.version,2);assert.deepEqual(world.nodes,before.nodes);
 }finally{auto.dispose();}
});
test('previous V2 saves migrate to AC and retain pattern geometry',()=>{
 const world=fixture(),settings={paleAmount:.4,absolutePixelSaturation:.6,centerImagePixels:true,pixelContourTuning:{width:1.75}};
 const canonical=comboPalette(imageColorCombo(pixels),imageV2Palette(settings));
 const old={...canonical,distribution:'pixels',ink:'pale',pixelGlowMode:'field',pixelContourV2:true,pixelBrightness:1,pixelWaitForIdle:false};delete old.version;
 world.appearance.imageColors.default={enabled:true,useImageV2:true,manual:['textGlow'],imageV2:settings,palette:{distribution:'growing'}};
 world.appearance.text.palette=old;
 const restored=validateWorld(world);
 assert.equal(restored.appearance.imageColors.default.imageV2.uiEmission.enabled,true);
 assert.equal(restored.appearance.imageColors.default.imageV2.centerImagePixels,true);
 assert.deepEqual(restored.appearance.imageColors.default.manual,['textGlow']);
 assert.equal(restored.appearance.text.palette.version,2);
 assert.equal(restored.appearance.text.palette.centerImagePixels,true);
 assert.deepEqual(restored.appearance.text.palette.colors,canonical.colors);
 assert.deepEqual(validateWorld(structuredClone(restored)),restored);
});
test('legacy palette caches never reach active rendering; malformed V2 values still fail',()=>{
 const world=fixture();world.appearance.text.palette={mode:'text',colors:['#ff0000'],distribution:'balanced'};
 world.nodes[0].textAppearance.palette={mode:'text',colors:['#0000ff'],pattern:'bands'};
 const restored=validateWorld(world);assert.equal(restored.appearance.text.palette,undefined);assert.equal(restored.nodes[0].textAppearance.palette,undefined);
 for(const bad of [{paleAmount:1},{absolutePixelSaturation:NaN},{pixelContourTuning:{width:0}},{included:['#ff0000']}]){
  const w=fixture();w.appearance.imageColors.default={enabled:true,manual:[],imageV2:bad};assert.throws(()=>validateWorld(w));
 }
});

test('retiring a V1 rule retains its previously authored inactive V2 settings',()=>{
 const world=fixture(),settings={scale:2,paleAmount:.3};
 world.appearance.imageColors.default={enabled:true,useImageV2:false,manual:['text','node'],imageV2:settings,palette:{distribution:'growing'}};
 const saved=validateWorld(world);
 assert.equal(saved.appearance.imageColors.default.enabled,false);
 assert.equal(saved.appearance.imageColors.default.imageV2.scale,2);
 assert.equal(saved.appearance.imageColors.default.imageV2.uiEmission.enabled,false);
 assert.deepEqual(saved.appearance.imageColors.default.manual,['text']);
});
