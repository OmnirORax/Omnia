import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyWorld} from '../src/core/model.ts';
import {paintHierarchyKeys,setPaintHierarchyActive} from '../src/scene/autoColors.ts';
import {acReadGlow,acReadMaterial,acBackgroundTransparency,acEditGlowWorld,acApplyAppearance} from '../src/scene/acIntensity.ts';
import {acBackgroundBrightnessBinding,acTransparencyBinding,acSaturationBinding,acHueBinding,acIntensityBinding,acSpreadBinding,acSpreadValues,globalACSliderModes,globalACShortcutBinding} from '../src/scene/acSliderBindings.ts';

const value=n=>typeof n==='function'?n():n;
const domain=b=>[value(b.min),value(b.max),value(b.step),b.integer,b.preferenceId,b.shareRetained];
test('closed-panel chord projections use the AC field domains and fractional readback',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['background','text','icon','glyphGlow']);
 setPaintHierarchyActive(world,undefined,keys,true);
 let preview=world,commits=0;
 const host={read:()=>world,change:edit=>{commits++;edit(world);},preview:next=>{preview=next;},canEdit:()=>true};
 const make=field=>globalACShortcutBinding(field,host),noop={commit(){},preview(){}};
 const transparency=make('transparency'),saturation=make('saturation');
 assert.deepEqual(domain(transparency),domain(acTransparencyBinding(()=>0,noop,true)));
 assert.deepEqual(domain(saturation),domain(acSaturationBinding(()=>0,noop,true)));
 const before=structuredClone(world);
 transparency.preview(37.25);assert.deepEqual(world,before);assert.equal(commits,0);
 assert.equal(acBackgroundTransparency(preview),.3725);
 transparency.preview();assert.equal(preview,world);
 transparency.commit(37.25);assert.equal(transparency.read(),37.25);
 saturation.preview(124.375);assert.equal(acReadMaterial(preview,undefined,['ordinary:text']).saturation,1.24375);
 saturation.commit(124.375);assert.equal(saturation.read(),124.375);
 assert.equal(acReadMaterial(world,undefined,['ordinary:icon']).saturation,1.24375);
 assert.equal(transparency.read(),37.25);assert.equal(commits,2);
});
test('G+H projects text hue offset without changing glow source',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['text','glyphGlow']);
 setPaintHierarchyActive(world,undefined,keys,true);
 let preview=world,commits=0;
 const host={read:()=>world,change:edit=>{commits++;edit(world);},preview:next=>{preview=next;},canEdit:()=>true};
 const hue=globalACShortcutBinding('hue',host),text=['ordinary:text','ordinary:icon'],glyph=['ordinary:glyphGlow'];
 const panel=acHueBinding(()=>acReadMaterial(world,undefined,text).edgeHueGap,{commit(){},preview(){}},true);
 assert.deepEqual(domain(hue),domain(panel));assert.equal(hue.label,'Hue offset %');
 const before=structuredClone(world),glow=structuredClone(acReadGlow(world,undefined,glyph));
 hue.preview(-25.5);assert.deepEqual(world,before);assert.equal(commits,0);
 assert.equal(acReadMaterial(preview,undefined,text).edgeHueGap,-.255);
 hue.preview();assert.equal(preview,world);
 hue.commit(42.5);assert.equal(acReadMaterial(world,undefined,text).edgeHueGap,.425);
 assert.deepEqual(acReadGlow(world,undefined,glyph),glow);assert.equal(hue.read(),42.5);assert.equal(commits,1);
});
test('intensity and spread inherit live modes and preserve independent fields',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['text','glyphGlow']);
 setPaintHierarchyActive(world,undefined,keys,true);
 let preview=world;
 const host={read:()=>world,change:edit=>edit(world),preview:next=>{preview=next;},canEdit:()=>true};
 const glyph=['ordinary:glyphGlow'],glow=()=>acReadGlow(world,undefined,glyph),noop={commit(){},preview(){}};
 const intensity=globalACShortcutBinding('intensity',host),spread=globalACShortcutBinding('spread',host);
 const original={...globalACSliderModes};
 try{
  for(const mode of ['proportional','uniform']){
   globalACSliderModes.intensity=mode;
   const panel=acIntensityBinding(()=>globalACSliderModes.intensity,glow,noop,true).binding;
   assert.deepEqual(domain(intensity),domain(panel));
   assert.equal(intensity.read(),panel.read());
   const n=mode==='uniform'?4.25:1.75,other=mode==='uniform'?'stops':'uniform',before=glow()[other];
   intensity.preview(n);assert.equal(acReadGlow(preview,undefined,glyph)[mode==='uniform'?'uniform':'stops'],n);
   intensity.preview();intensity.commit(n);
   assert.equal(intensity.read(),n);assert.equal(glow()[other],before);
  }
  // With both fields enabled the remembered target is used, otherwise the
  // only enabled field wins, exactly as with the panel's E/T buttons.
  acApplyAppearance(world,acEditGlowWorld(world,undefined,glyph,{textEmissionEnabled:true,textureGlowEnabled:true,spread:25,textureSpread:42},true));
  const profile=glow();
  let current=profile;
  const panel=acSpreadBinding(()=>globalACSliderModes.spread,()=>current,()=>acSpreadValues(current,globalACSliderModes.spread),{commit:delta=>{current={...current,...delta(current)};},preview(){}},true).binding;
  assert.deepEqual(domain(spread),domain(panel));
  globalACSliderModes.spread='texture';assert.equal(panel.read(),42);assert.equal(spread.read(),42);panel.commit(50);spread.commit(50);assert.equal(current.spread,25);assert.equal(current.textureSpread,50);assert.equal(glow().spread,25);assert.equal(glow().textureSpread,50);
  globalACSliderModes.spread='both';assert.equal(spread.mixed(),true);panel.commit(65);spread.commit(65);assert.equal(current.spread,65);assert.equal(current.textureSpread,65);assert.equal(glow().spread,65);assert.equal(glow().textureSpread,65);
  current={...current,textureGlowEnabled:false};acApplyAppearance(world,acEditGlowWorld(world,undefined,glyph,{textureGlowEnabled:false},true));globalACSliderModes.spread='texture';
  assert.equal(panel.read(),65);assert.equal(spread.read(),65);panel.commit(33);spread.commit(33);assert.equal(current.spread,33);assert.equal(current.textureSpread,65);assert.equal(glow().spread,33);assert.equal(glow().textureSpread,65);
 }finally{Object.assign(globalACSliderModes,original);}
});

test('G+D shares the background brightness domain and preview lifecycle',()=>{
 const world=emptyWorld();setPaintHierarchyActive(world,undefined,paintHierarchyKeys('ordinary',['text']),true);
 let preview=world;const host={read:()=>world,change:edit=>edit(world),preview:next=>{preview=next;},canEdit:()=>true};
 const binding=globalACShortcutBinding('backgroundBrightness',host);
 assert.deepEqual(domain(binding),domain(acBackgroundBrightnessBinding(()=>0,{commit(){},preview(){}},true)));
 const before=structuredClone(world);binding.preview(37.25);assert.deepEqual(world,before);assert.equal(preview.appearance.imageColors.default.imageV2.uiEmission.backgroundBrightness,.3725);
 binding.preview();assert.equal(preview,world);binding.commit(37.25);assert.equal(binding.read(),37.25);
});
