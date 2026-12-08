import {v3PatternTarget,v3TextureInHeadroom,v3LitBackground} from '../src/text/uiEmissionV3Composite.ts';
import {v3EdgeContrastGLSL,V3_EDGE_CONTRAST_MODES,v3EdgeContrastIndex,v3EdgeContrastStrength,v3UsesInnerContour,V3_EDGE_OUTER_STROKE,V3_EDGE_DROP_SHADOW,V3_EDGE_INNER_SHADOW,V3_EDGE_INNER_GLOW} from '../src/properties/uiEdgeContrast.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_UI_EMISSION,uiVisibleColorSource,v3BWThreshold,v3NeutralThreshold,uiBackgroundPeak,uiEmissionPower,validUiEmission,v3TextEffectIndex,V3_TEXT_EFFECTS,v3HueSourceGLSL,v3HueRGB,v3RotateHueRGB,v3HueShift,V3_HUE_SHIFT,validV3Glow,DEFAULT_V3_GLOW,V3_GLOW_STOPS,V3_GLOW_UNIFORM,activeV3Glow,V3_EDGE_THICKNESS,v3EdgeThickness,v3ContrastThickness,v3TextThicknessDelta,v3NeutralEdges,v3CoreMode,v3CoreModeDelta,v3CoreIntensity,v3CoreLevel,v3CoreRadiance,V3_NEAR_TEXT_RADIUS,v3NearTextRadius,v3TextEmissionEnabled,v3TextureGlowEnabled,v3TextureSpread,v3ActiveSpread,v3SpreadDelta} from '../src/properties/uiEmission.ts';
import {imageV2Palette,validImageV2Settings} from '../src/scene/imageV2Settings.ts';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);
test('background modes reserve the same ceiling; compression preserves more midtones',()=>{
 for(const highlights of [false,true]){
  near(uiBackgroundPeak(0,.8,.25,highlights),.2);
  near(uiBackgroundPeak(1,.8,.25,highlights),.8);
  let previous=-1;
  for(let i=0;i<=100;i++){const p=i/100,v=uiBackgroundPeak(p,.8,0,highlights);assert.ok(v>=previous);previous=v;near(uiBackgroundPeak(p,1,0,highlights),p);}
  near(uiBackgroundPeak(0,0,0,highlights),0);
 }
 assert.ok(uiBackgroundPeak(.5,.8,0,true)>uiBackgroundPeak(.5,.8,0,false));
});
test('emission is independent by default and proportional with a controllable floor',()=>{
 near(uiEmissionPower(0,0,0),1);near(uiEmissionPower(.4,0,0),1);
 near(uiEmissionPower(0,.2,1),.2);near(uiEmissionPower(.5,.2,1),.6);near(uiEmissionPower(1,.2,1),1);
});
test('V3 settings validate and leave V2 settings intact on switching',()=>{
 const uiEmission={...DEFAULT_UI_EMISSION,enabled:true};
 const settings={selectiveContrast:true,diagnosticClassification:true,paleAmount:.6,uiEmission};
 assert.ok(validUiEmission(uiEmission));assert.ok(validImageV2Settings(settings));
 assert.equal(validUiEmission({...uiEmission,backgroundBrightness:2}),false);
 assert.equal(validUiEmission({...uiEmission,backgroundMode:'invalid'}),false);
 const v3=imageV2Palette(settings);
 assert.equal(v3.paleAmount,0);assert.equal(v3.selectiveContrast,undefined);assert.equal(v3.diagnosticClassification,undefined);assert.equal(v3.pixelEndpointFlood,false);
 const v2=imageV2Palette({...settings,uiEmission:{...uiEmission,enabled:false}});
 assert.equal(v2.paleAmount,.6);assert.equal(v2.selectiveContrast,true);assert.equal(v2.diagnosticClassification,true);assert.equal(v2.uiEmission,undefined);
});

test('V3 text relief modes are optional, validated and preserved in palette settings',()=>{
 assert.equal(v3TextEffectIndex(),0);
 assert.ok(validUiEmission(DEFAULT_UI_EMISSION));
 for(const [index,[id]] of V3_TEXT_EFFECTS.entries()){
  const uiEmission={...DEFAULT_UI_EMISSION,enabled:true,textEffect:id};
  assert.ok(validUiEmission(uiEmission));
  assert.equal(v3TextEffectIndex(id),index);
  assert.equal(imageV2Palette({uiEmission}).uiEmission.textEffect,id);
 }
 assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,textEffect:'unknown'}),false);
});

test('raw hue source removes common white while preserving peak and hue',()=>{
 assert.deepEqual(v3HueRGB([.5,.75,1]),[0,.5,1]);
 assert.deepEqual(v3HueRGB([.4,.4,.4]),[.4,.4,.4]);
 assert.deepEqual(v3HueRGB([0,0,0]),[0,0,0]);
 assert.deepEqual(v3HueRGB([1,0,1]),[1,0,1]);
 const raw=[.2,.3,.4],hue=v3HueRGB(raw);
 near(Math.max(...hue),Math.max(...raw));
 near(Math.min(...hue),0);
 near((hue[1]-hue[0])/(hue[2]-hue[0]),(raw[1]-raw[0])/(raw[2]-raw[0]));
 assert.ok(validV3Glow(DEFAULT_V3_GLOW));
 assert.ok(validV3Glow({...DEFAULT_V3_GLOW,sourceMode:'hue'}));
 assert.ok(validV3Glow({...DEFAULT_V3_GLOW,sourceMode:'rgb'}));
 assert.equal(validV3Glow({...DEFAULT_V3_GLOW,sourceMode:'other'}),false);
});

test('legacy capped V3 settings remain readable but resolve to uncapped emission',()=>{
 const uiEmission={...DEFAULT_UI_EMISSION,enabled:true,glow:{...DEFAULT_V3_GLOW,cap:true,stops:4,uniform:2}};
 assert.ok(validUiEmission(uiEmission));
 assert.ok(validImageV2Settings({uiEmission}));
 assert.deepEqual(activeV3Glow(uiEmission),{...uiEmission.glow,cap:false});
 assert.equal(uiEmission.glow.cap,true);
});

test('V3 contour shape is independent of core protection and retains the existing effect id',()=>{
 for(const coreLock of [false,true]){
  const settings={...DEFAULT_UI_EMISSION,enabled:true,textEffect:'contour',glow:{...DEFAULT_V3_GLOW,coreLock}};
  assert.ok(validUiEmission(settings));
  assert.ok(validImageV2Settings({uiEmission:settings}));
  assert.equal(imageV2Palette({uiEmission:settings}).uiEmission.textEffect,'contour');
  assert.equal(activeV3Glow(settings).coreLock,coreLock);
  assert.equal(v3TextEffectIndex(settings.textEffect),1);
 }
 assert.ok(validV3Glow({...DEFAULT_V3_GLOW,coreLockShape:'contour'}));
 assert.equal(validV3Glow({...DEFAULT_V3_GLOW,coreLockShape:'invalid'}),false);
});

test('shared V3 edge thickness persists for all text effects, defaults to V2 width, and validates limits',()=>{
 assert.equal(v3EdgeThickness(),V3_EDGE_THICKNESS.initial);
 for(const textEffect of ['contour','emboss','imprint']){
  for(const edgeThickness of [V3_EDGE_THICKNESS.min,V3_EDGE_THICKNESS.initial,V3_EDGE_THICKNESS.max]){
   const uiEmission={...DEFAULT_UI_EMISSION,enabled:true,textEffect,edgeThickness};
   assert.ok(validUiEmission(uiEmission));
   assert.ok(validImageV2Settings({uiEmission}));
   assert.equal(v3EdgeThickness(imageV2Palette({uiEmission}).uiEmission),edgeThickness);
  }
 }
 for(const edgeThickness of [0,4,NaN,'2'])assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,edgeThickness}),false);
});

test('independent core intensity remains constant as halo gain and uniform intensity change',()=>{
 const coupled={...DEFAULT_V3_GLOW,coreLock:false,stops:3,uniform:1.5};
 assert.equal(v3CoreMode(coupled),'coupled');
 assert.deepEqual(v3CoreIntensity(coupled),{stops:3,uniform:1.5});
 const independent={...coupled,...v3CoreModeDelta(coupled,'independent')};
 assert.equal(v3CoreMode(independent),'independent');
 assert.deepEqual(v3CoreIntensity(independent),v3CoreIntensity(coupled));
 assert.deepEqual(v3CoreIntensity({...independent,stops:V3_GLOW_STOPS.max,uniform:V3_GLOW_UNIFORM.max}),{stops:3,uniform:1.5});
 const protectedCore={...independent,...v3CoreModeDelta(independent,'protected')};
 assert.equal(v3CoreMode(protectedCore),'protected');
 const restored={...protectedCore,...v3CoreModeDelta(protectedCore,'independent')};
 assert.deepEqual(v3CoreIntensity(restored),{stops:3,uniform:1.5});
 assert.deepEqual(v3CoreIntensity({...independent,...v3CoreModeDelta(independent,'coupled'),stops:4,uniform:2}),{stops:4,uniform:2});
 assert.ok(validUiEmission({...DEFAULT_UI_EMISSION,enabled:true,glow:independent}));
 assert.ok(validV3Glow(DEFAULT_V3_GLOW));
 assert.equal(validV3Glow({...independent,coreStops:V3_GLOW_STOPS.max+1}),false);
 assert.equal(validV3Glow({...independent,coreUniform:V3_GLOW_UNIFORM.max+1}),false);
 assert.equal(validV3Glow({...independent,coreIndependent:'yes'}),false);
 const first={...DEFAULT_V3_GLOW,stops:18,uniform:8};
 assert.deepEqual(v3CoreIntensity({...first,...v3CoreModeDelta(first,'independent')}),{stops:0,uniform:0});
});

test('core display-range slider spans visible brightness even if captured halo contributions are huge',()=>{
 const g={...DEFAULT_V3_GLOW,coreLock:false,coreIndependent:true,coreStops:18,coreUniform:8,stops:18,uniform:8};
 assert.ok(v3CoreLevel(g)>.99);
 for(const level of [0,.25,.5,.76,.9,.99,1]){
  const c={...g,coreLevel:level},r=v3CoreRadiance(c),q=r.gain+r.uniform;
  const displayed=q<.76?q:1-.24**2/(q+.24-.76);
  assert.ok(Math.abs(displayed-level)<.000001);
  assert.deepEqual(v3CoreRadiance({...c,stops:-4,uniform:0}),r);
  assert.ok(validV3Glow(c));
 }
 assert.equal(validV3Glow({...g,coreLevel:1.1}),false);
});

test('edge contrast categories are independent of text shape and optional in existing presets',()=>{
 assert.equal(v3EdgeContrastIndex(),0);
 assert.equal(v3EdgeContrastStrength(),1);
 for(const [index,[edgeContrast]] of V3_EDGE_CONTRAST_MODES.entries()){
  assert.equal(v3EdgeContrastIndex(edgeContrast),index);
  for(const textEffect of ['off','contour','emboss','imprint']){
   const uiEmission={...DEFAULT_UI_EMISSION,enabled:true,textEffect,edgeContrast,edgeContrastStrength:.5};
   assert.ok(validUiEmission(uiEmission));
   assert.ok(validImageV2Settings({uiEmission}));
   assert.equal(imageV2Palette({uiEmission}).uiEmission.edgeContrast,edgeContrast);
   assert.equal(v3EdgeContrastStrength(imageV2Palette({uiEmission}).uiEmission),.5);
  }
 }
 assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,edgeContrast:'invalid'}),false);
 for(const edgeContrastStrength of [-1,1.1,NaN])assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,edgeContrastStrength}),false);
});

test('contrast categories preserve legacy indices and distinguish spatial effects from inner contour coloring',()=>{
 assert.deepEqual(V3_EDGE_CONTRAST_MODES.slice(0,8).map(([id])=>id),['off','base','exclusion','dark','light','chroma','opponent','difference']);
 assert.equal(new Set(V3_EDGE_CONTRAST_MODES.map(([id])=>id)).size,V3_EDGE_CONTRAST_MODES.length);
 for(const id of ['multiply','screen','overlay','soft-light','invert','color','material-light'])assert.ok(v3UsesInnerContour(v3EdgeContrastIndex(id)));
 for(const index of [0,V3_EDGE_OUTER_STROKE,V3_EDGE_DROP_SHADOW,V3_EDGE_INNER_SHADOW,V3_EDGE_INNER_GLOW])assert.equal(v3UsesInnerContour(index),false);
});

test('local background compression is opt-in and its radius is persisted independently of edge thickness',()=>{
 const uiEmission={...DEFAULT_UI_EMISSION,enabled:true,backgroundMode:'local',nearTextRadius:4.25};
 assert.equal(v3NearTextRadius(),2);
 assert.ok(validUiEmission(uiEmission));
 assert.ok(validImageV2Settings({uiEmission}));
 assert.equal(v3NearTextRadius(imageV2Palette({uiEmission}).uiEmission),4.25);
 for(const radius of [V3_NEAR_TEXT_RADIUS.min,V3_NEAR_TEXT_RADIUS.max])assert.ok(validUiEmission({...uiEmission,nearTextRadius:radius}));
 for(const radius of [-1,13,NaN])assert.equal(validUiEmission({...uiEmission,nearTextRadius:radius}),false);
});

test('emission and texture toggles are independent and migrate legacy modes',()=>{
 assert.equal(v3TextEmissionEnabled(DEFAULT_V3_GLOW),true);
 assert.equal(v3TextureGlowEnabled(DEFAULT_V3_GLOW),false);
 for(const propagation of ['joint','separate']){
  for(const [auraMode,patternMix,text,texture] of [['emission',1,true,false],['pattern',0,false,true],['mixed',0,true,false],['mixed',.27,true,true],['mixed',1,true,true]]){
   const glow={...DEFAULT_V3_GLOW,propagation,auraMode,patternMix};
   assert.ok(validV3Glow(glow));
   assert.equal(v3TextEmissionEnabled(glow),text);
   assert.equal(v3TextureGlowEnabled(glow),texture);
   for(const textEmissionEnabled of [false,true])for(const textureGlowEnabled of [false,true]){
    const next={...glow,textEmissionEnabled,textureGlowEnabled};
    const settings={...DEFAULT_UI_EMISSION,enabled:true,glow:next};
    assert.ok(validUiEmission(settings));
    assert.ok(validImageV2Settings({uiEmission:settings}));
    const saved=activeV3Glow(imageV2Palette({uiEmission:settings}).uiEmission);
    assert.equal(v3TextEmissionEnabled(saved),textEmissionEnabled);
    assert.equal(v3TextureGlowEnabled(saved),textureGlowEnabled);
   }
  }
 }
 assert.equal(validV3Glow({...DEFAULT_V3_GLOW,auraMode:'unknown'}),false);
 for(const patternMix of [-.01,1.01,NaN])assert.equal(validV3Glow({...DEFAULT_V3_GLOW,patternMix}),false);
 for(const key of ['textEmissionEnabled','textureGlowEnabled'])assert.equal(validV3Glow({...DEFAULT_V3_GLOW,[key]:1}),false);
});

test('shared glyph composite fits the WebGL2 minimum fragment sampler budget',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 const shader=source.slice(source.indexOf('export function createDocumentColorComposite'));
 const samplers=[...shader.matchAll(/uniform sampler2D\s+([^;]+);/g)].flatMap(m=>m[1].split(',').map(s=>s.trim()));
 assert.ok(samplers.length<=16,`uses ${samplers.length} fragment samplers: ${samplers.join(', ')}`);
 assert.ok(shader.includes('textureLod(halo,geometry,level.x).a'));
 assert.ok(shader.includes('texture(halo,geometry).r'));
 const renderer=readFileSync(new URL('../src/text/documentGpuGlow.ts',import.meta.url),'utf8');
 assert.ok(renderer.includes('u.halo.value=halo.texture;'));
 assert.ok(renderer.includes('u.halo.value=fields?.anchor??halo.texture;'));
});

test('anchored aura preserves original RGB ratios, saturates proportionally and leaves zero influence unchanged',()=>{
 const original=[.1,.4,.8],base=original.map(c=>c*.5);
 assert.deepEqual(v3PatternTarget(original,base,0),base);
 assert.deepEqual(v3PatternTarget([0,0,0],[0,0,0],1),[0,0,0]);
 for(const weight of [.001,.05,.5,1,100]){
  const target=v3PatternTarget(original,base,weight);
  assert.ok(Math.max(...target)<=1);
  assert.ok(Math.max(...target)>=Math.max(...base));
  for(let i=0;i<3;i++)assert.ok(Math.abs(target[i]*original[2]-target[2]*original[i])<1e-12);
 }
 const saturated=v3PatternTarget(original,base,100);
 assert.deepEqual(saturated,[.125,.5,1]);
});
test('pattern uses original wallpaper and is excluded before contour and edge coloring',async()=>{
 const {readFileSync}=await import('node:fs');
 const shader=readFileSync(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 assert.ok(shader.includes('float patternExterior=1.0-clamp(fillCoverage,0.0,1.0);'));
 assert.ok(shader.includes('v3PatternTarget(textureSource,base,max(weight,0.0),v3PatternIntensityCoupled?v3Gain:1.0,v3PatternIntensityCoupled?v3UniformIntensity:0.0)'));
 assert.ok(shader.includes('auraDelta=(pattern-base)*patternExterior;'));
 assert.ok(shader.indexOf('vec3 illuminated=lit;')<shader.indexOf('lit+=uiPeak(light)>0.0?v3TextureInHeadroom(lit,auraDelta):auraDelta;'));
 assert.ok(!shader.includes('light=mix(light,anchored'));
});

test('texture accumulation ceiling is optional, persisted and applied only to the scalar texture field',async()=>{
 const {v3CoverageMass}=await import('../src/scene/uiEmissionPropagationMath.mjs');
 const {readFileSync}=await import('node:fs');
 assert.equal(v3CoverageMass(0,-1),1);
 assert.ok(v3CoverageMass(20,-1)>v3CoverageMass(10,-1));
 for(const patternAccumulationLimit of [null,0,.25,5,1000]){
  const glow={...DEFAULT_V3_GLOW,auraMode:'pattern',patternAccumulationLimit};
  const settings={...DEFAULT_UI_EMISSION,enabled:true,glow};
  assert.ok(validV3Glow(glow));
  assert.ok(validImageV2Settings({uiEmission:settings}));
  assert.equal(activeV3Glow(imageV2Palette({uiEmission:settings}).uiEmission).patternAccumulationLimit,patternAccumulationLimit);
 }
 for(const patternAccumulationLimit of [-1,NaN,Infinity,'5'])assert.equal(validV3Glow({...DEFAULT_V3_GLOW,patternAccumulationLimit}),false);
 const shader=readFileSync(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 const cap='if(v3PatternAccumulationLimit>=0.0)weight=min(weight,v3PatternAccumulationLimit);';
 assert.equal(shader.split(cap).length,2);
 assert.ok(shader.indexOf(cap)>shader.indexOf('if(v3Ready&&hasGlow&&v3TextureGlowEnabled&&patternExterior>0.0)'));
 assert.ok(shader.indexOf(cap)<shader.indexOf('vec3 pattern=v3PatternTarget(textureSource,base,max(weight,0.0),v3PatternIntensityCoupled?v3Gain:1.0,v3PatternIntensityCoupled?v3UniformIntensity:0.0);'));
 const renderer=readFileSync(new URL('../src/text/documentGpuGlow.ts',import.meta.url),'utf8');
 assert.ok(renderer.includes('u.v3PatternAccumulationLimit.value=v3?.patternAccumulationLimit??-1;'));
});

test('texture glow defaults to neutral gain and can explicitly couple both intensity controls',async()=>{
 const original=[.1,.2,.4],base=[.05,.1,.2];
 const target=v3PatternTarget(original,base,.5);
 for(let i=0;i<3;i++)assert.ok(Math.abs(target[i]-original[i])<1e-12);
 const {readFileSync}=await import('node:fs');
 const shader=readFileSync(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 const block=shader.slice(shader.indexOf('if(v3Ready&&hasGlow&&v3TextureGlowEnabled&&patternExterior>0.0)'),shader.indexOf('// Texture never changes'));
 assert.ok(block.includes('v3PatternTarget(textureSource,base,max(weight,0.0),v3PatternIntensityCoupled?v3Gain:1.0,v3PatternIntensityCoupled?v3UniformIntensity:0.0)'));
 assert.ok(block.includes('v3PatternIntensityCoupled?v3Gain:1.0'));
 assert.ok(block.includes('v3PatternIntensityCoupled?v3UniformIntensity:0.0'));
 assert.ok(v3PatternTarget(original,base,.5,2,0)[2]>target[2]);
 assert.ok(v3PatternTarget(original,base,.5,1,.1)[2]>target[2]);
 for(const patternIntensityCoupled of [false,true]){
  const glow={...DEFAULT_V3_GLOW,auraMode:'pattern',patternIntensityCoupled};
  const settings={...DEFAULT_UI_EMISSION,enabled:true,glow};
  assert.ok(validV3Glow(glow));
  assert.ok(validImageV2Settings({uiEmission:settings}));
  assert.equal(activeV3Glow(imageV2Palette({uiEmission:settings}).uiEmission).patternIntensityCoupled,patternIntensityCoupled);
 }
 assert.equal(validV3Glow({...DEFAULT_V3_GLOW,patternIntensityCoupled:1}),false);
 const renderer=readFileSync(new URL('../src/text/documentGpuGlow.ts',import.meta.url),'utf8');
 assert.ok(renderer.includes('u.v3PatternIntensityCoupled.value=v3?.patternIntensityCoupled===true;'));
});

test('combined glow preserves full text emission and limits only texture to available headroom',async()=>{
 const lit=[.9,.4,.2],delta=[.2,.1,.05];
 const added=v3TextureInHeadroom(lit,delta);
 for(let i=0;i<3;i++){assert.ok(Math.abs(added[i]-delta[i]*.5)<1e-12);assert.ok(lit[i]+added[i]<=1);}
 assert.deepEqual(v3TextureInHeadroom([1,.2,.3],delta),[0,0,0]);
 assert.deepEqual(v3TextureInHeadroom([.1,.1,.1],delta),delta);
 const {readFileSync}=await import('node:fs');
 const shader=readFileSync(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 assert.ok(shader.includes('if(v3Ready&&hasGlow&&v3TextEmissionEnabled)'));
 assert.ok(shader.includes('if(v3Ready&&hasGlow&&v3TextureGlowEnabled&&patternExterior>0.0)'));
 assert.ok(!shader.includes('v3PatternMix'));
 const propagation=readFileSync(new URL('../src/text/uiEmissionPropagation.ts',import.meta.url),'utf8');
 assert.ok(propagation.includes('patternOnly=texture&&!text'));
 const controls=readFileSync(new URL('../src/scene/uiEmissionControls.ts',import.meta.url),'utf8');
 assert.ok(!controls.includes('Field mix %'));
 assert.ok(controls.includes("checkbox('Text emission'"));
 assert.ok(controls.includes("checkbox('Texture glow'"));
});

test('spread values are independent, legacy shared values migrate without altering the untouched radius',()=>{
 const legacy={...DEFAULT_V3_GLOW,spread:40,textEmissionEnabled:true,textureGlowEnabled:true};
 assert.equal(v3TextureSpread(legacy),40);
 const smallEmission={...legacy,...v3SpreadDelta(legacy,'emission',10)};
 assert.equal(smallEmission.spread,10);assert.equal(v3TextureSpread(smallEmission),40);
 const wideTexture={...smallEmission,...v3SpreadDelta(smallEmission,'texture',180)};
 assert.equal(wideTexture.spread,10);assert.equal(v3TextureSpread(wideTexture),180);
 assert.equal(v3ActiveSpread(wideTexture),180);
 assert.equal(v3ActiveSpread({...wideTexture,textureGlowEnabled:false}),10);
 assert.equal(v3ActiveSpread({...wideTexture,textEmissionEnabled:false}),180);
 assert.equal(v3ActiveSpread({...wideTexture,textEmissionEnabled:false,textureGlowEnabled:false}),0);
 const settings={...DEFAULT_UI_EMISSION,enabled:true,glow:wideTexture};
 assert.ok(validImageV2Settings({uiEmission:settings}));
 assert.equal(v3TextureSpread(activeV3Glow(imageV2Palette({uiEmission:settings}).uiEmission)),180);
 for(const textureSpread of [-1,181,NaN])assert.equal(validV3Glow({...legacy,textureSpread}),false);
});
test('independent spreads reuse compatible scalar fields and use independent preview profiles',async()=>{
 const {readFileSync}=await import('node:fs');
 const propagation=readFileSync(new URL('../src/text/uiEmissionPropagation.ts',import.meta.url),'utf8');
 assert.ok(propagation.includes('distinct=textCoverage&&texture&&textureSpread!==s.spread'));
 assert.ok(propagation.includes('textCoverage&&!distinct?g:requestCoverage(anchorCache,textureSettings)'));
 const shader=readFileSync(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 assert.ok(shader.includes('vec2 level=v3AnchorLevels[i];'));
 assert.ok(shader.includes('vec2 level=v3PreviewLevels[i];'));
 const controls=readFileSync(new URL('../src/scene/uiEmissionControls.ts',import.meta.url),'utf8');
 assert.ok(controls.includes('v3CoverageMass(v3TextureSpread(g),g.distribution)'));
});

test('expanded glow ranges preserve earlier settings and feed actual uncapped core radiance',()=>{
 const old={...DEFAULT_V3_GLOW,coreLock:false,stops:18,uniform:8};
 const next={...old,stops:V3_GLOW_STOPS.max,uniform:V3_GLOW_UNIFORM.max};
 assert.ok(validV3Glow(old));assert.ok(validV3Glow(next));
 assert.equal(v3CoreRadiance(next).gain,16*v3CoreRadiance(old).gain);
 assert.equal(v3CoreRadiance(next).uniform,4*v3CoreRadiance(old).uniform);
 assert.ok(validV3Glow({...next,...v3CoreModeDelta(next,'independent')}));
 assert.equal(validV3Glow({...next,stops:V3_GLOW_STOPS.max+1}),false);
 assert.equal(validV3Glow({...next,uniform:V3_GLOW_UNIFORM.max+1}),false);
});

test('optional visible-color inheritance uses actual normalized eligibility without palette quantization',()=>{
 const rgb=(...channels)=>channels.map(v=>v/255);
 for(const source of [rgb(0,0,0),rgb(10,0,0),rgb(5,10,15),rgb(20,5,0),rgb(100,96,92)]){
  const peak=Math.max(...source);
  assert.deepEqual(uiVisibleColorSource(source,true),[peak,peak,peak]);
  assert.deepEqual(uiVisibleColorSource(source,false),source);
 }
 for(const source of [rgb(24,0,0),rgb(30,5,0),rgb(100,95,90),rgb(150,0,0),rgb(80,40,20)])assert.deepEqual(uiVisibleColorSource(source,true),source);
 assert.ok(validUiEmission({...DEFAULT_UI_EMISSION,visibleColorOnly:true}));
 assert.ok(validUiEmission(DEFAULT_UI_EMISSION));
 assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,visibleColorOnly:'true'}),false);
});

test('canonical edge width reaches .1 and neutral-only edges are independent',()=>{
 assert.equal(V3_EDGE_THICKNESS.min,.1);
 assert.ok(validUiEmission({...DEFAULT_UI_EMISSION,edgeThickness:.1}));
 assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,edgeThickness:.05}),false);
 for(const visibleColorOnly of [false,true])for(const neutralEdgesOnly of [false,true]){
  const settings={...DEFAULT_UI_EMISSION,enabled:true,visibleColorOnly,neutralEdgesOnly};
  assert.ok(validUiEmission(settings));
  assert.equal(v3NeutralEdges(settings),neutralEdgesOnly);
  assert.equal(v3NeutralEdges(imageV2Palette({uiEmission:settings}).uiEmission),neutralEdgesOnly);
 }
 assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,neutralEdgesOnly:'true'}),false);
});

test('conditional contour cache compatibility includes wallpaper placement in both settled and preview paths',async()=>{
 const {readFile}=await import('node:fs/promises');
 const propagation=await readFile(new URL('../src/text/uiEmissionPropagation.ts',import.meta.url),'utf8');
 const preview=await readFile(new URL('../src/text/uiEmissionPreview.ts',import.meta.url),'utf8');
 assert.ok(propagation.includes('const neutralPosition=neutralBackground?[origin.toArray(),extent.toArray(),fieldSize.toArray()]:null;'));
 assert.ok(propagation.includes('const key=JSON.stringify([shape,neutralPosition,kernelKey(settings,ratio)])'));
 assert.ok(propagation.includes('cache.request(key,key,job(\'coverage\''));
 assert.ok(propagation.includes('const compatible=JSON.stringify([shape,source,neutralPosition,kernelKey(s,ratio),sourceKey(s)])'));
 assert.ok(preview.includes('const neutralPosition=neutralBackground?['));
 assert.ok(preview.includes('neutralBackground?[neutralBackground.uuid,revision,u.v3NeutralThreshold.value]:null,neutralPosition,contour?.uuid'));
});

test('neutral-only text effect does not restrict independent edge contrast',async()=>{
 const {readFile}=await import('node:fs/promises');
 const shader=await readFile(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 assert.ok(shader.includes('int textEffect=edgeAllowed?v3TextEffect:0;'));
 assert.ok(!shader.includes('contrastEdge=contrastEdge&&edgeAllowed'));
 assert.ok(!shader.includes('colorEdge=colorEdge&&edgeAllowed'));
 assert.ok(shader.includes('edgeShapeNeighbors(geometry,radius,fillCoverage,textEffect)'));
 assert.ok(shader.includes('if(textEffect!=1)return reliefCoverage(uv);'));
});

test('text and contrast thickness are independent and old presets preserve shared appearance',()=>{
 const old={...DEFAULT_UI_EMISSION,edgeThickness:2};
 assert.equal(v3ContrastThickness(old),2);
 const text={...old,...v3TextThicknessDelta(old,.1)};
 assert.equal(v3EdgeThickness(text),.1);assert.equal(v3ContrastThickness(text),2);
 const contrast={...text,edgeContrastThickness:.7};
 assert.equal(v3EdgeThickness(contrast),.1);assert.equal(v3ContrastThickness(contrast),.7);
 assert.ok(validUiEmission(contrast));assert.equal(validUiEmission({...contrast,edgeContrastThickness:0}),false);
});

test('text accumulation limit is independent of texture and survives presets',()=>{
 for(const textAccumulationLimit of [null,0,.2,15]){
  const glow={...DEFAULT_V3_GLOW,textAccumulationLimit,patternAccumulationLimit:3};
  assert.ok(validV3Glow(glow));
  const settings={...DEFAULT_UI_EMISSION,enabled:true,glow};
  assert.ok(validUiEmission(settings));
  const restored=activeV3Glow(imageV2Palette({uiEmission:settings}).uiEmission);
  assert.equal(restored.textAccumulationLimit,textAccumulationLimit);
  assert.equal(restored.patternAccumulationLimit,3);
 }
 for(const textAccumulationLimit of [-1,NaN,Infinity,'5'])assert.equal(validV3Glow({...DEFAULT_V3_GLOW,textAccumulationLimit}),false);
});

test('circular source hue shift preserves saturation and peak, wraps continuously and leaves neutrals unchanged',()=>{
 const nearRGB=(a,b)=>a.forEach((v,i)=>near(v,b[i]));
 nearRGB(v3RotateHueRGB([1,0,0],.2),[.8,1,0]);
 nearRGB(v3RotateHueRGB([1,0,.6],.2),[1,.6,0]);
 nearRGB(v3RotateHueRGB([.8,.2,.2],.5),[.2,.8,.8]);
 for(const rgb of [[.2,.4,.7],[1,.2,.4],[0,1,0],[.4,.4,.4],[0,0,0]]){
  assert.deepEqual(v3RotateHueRGB(rgb,0),rgb);
  for(const shift of [.01,.2,.5]){
   const rotated=v3RotateHueRGB(rgb,shift);
   near(Math.max(...rotated),Math.max(...rgb));near(Math.min(...rotated),Math.min(...rgb));
   nearRGB(v3RotateHueRGB(rotated,1-shift),rgb);
  }
 }
 assert.deepEqual(v3RotateHueRGB([.4,.4,.4],.2),[.4,.4,.4]);
 const beforeWrap=v3RotateHueRGB([1,0,1e-8],.2),afterWrap=v3RotateHueRGB([1,1e-8,0],.2);
 beforeWrap.forEach((v,i)=>assert.ok(Math.abs(v-afterWrap[i])<=3e-8));
 const g={...DEFAULT_V3_GLOW,sourceMode:'hueShift'};
 assert.equal(v3HueShift(g),V3_HUE_SHIFT.initial);
 for(const hueShift of [0,.2,.5]){
  const glow={...g,hueShift};assert.ok(validV3Glow(glow));
  assert.equal(v3HueShift(activeV3Glow(imageV2Palette({uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow}}).uiEmission)),hueShift);
  assert.equal(v3HueShift({...glow,sourceMode:'rgb'}),0);
 }
 for(const hueShift of [-.01,.51,NaN,'20'])assert.equal(validV3Glow({...g,hueShift}),false);
});


test('hue shift retains the original GLSL overload required by independent edge contrast',()=>{
 assert.ok(v3EdgeContrastGLSL.includes('v3HueSource(c,true)'));
 assert.match(v3HueSourceGLSL,/vec3 v3HueSource\(vec3 rgb,bool hueOnly\)/);
 assert.match(v3HueSourceGLSL,/vec3 v3HueSource\(vec3 rgb,bool hueOnly,float hueShift\)/);
 assert.ok(v3HueSourceGLSL.includes('return v3HueSource(rgb,hueOnly);'));
});

test('hue shift direction is independent of magnitude and retained at zero',()=>{
 const g={...DEFAULT_V3_GLOW,sourceMode:'hueShift',hueShift:.2,hueShiftReverse:true};
 assert.ok(validV3Glow(g));assert.equal(v3HueShift(g),-.2);
 const rgb=v3RotateHueRGB([1,0,0],v3HueShift(g));
 rgb.forEach((v,i)=>near(v,[.8,0,1][i]));
 const zero={...g,hueShift:0};assert.ok(validV3Glow(zero));
 assert.equal(v3HueShift({...zero,hueShift:.1}),-.1);
 assert.equal(v3HueShift({...g,sourceMode:'rgb'}),0);
 const saved=activeV3Glow(imageV2Palette({uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow:g}}).uiEmission);
 assert.equal(v3HueShift(saved),-.2);
 assert.equal(validV3Glow({...g,hueShiftReverse:'true'}),false);
 for(const source of [[.2,.4,.7],[1,.2,.4],[.4,.4,.4]]){
  const rotated=v3RotateHueRGB(source,-.2);
  near(Math.max(...rotated),Math.max(...source));near(Math.min(...rotated),Math.min(...source));
  v3RotateHueRGB(rotated,.2).forEach((v,i)=>near(v,source[i]));
 }
});

test('canonical relaxed eligibility leaves legacy palette thresholds unchanged',async()=>{
 const {isChromaticPixel}=await import('../src/scene/palette.ts');
 const {uiVisibleChromaticGLSL}=await import('../src/properties/uiEmission.ts');
 for(const source of [[16,0,0],[100,95,90]]){
  assert.equal(isChromaticPixel(source),false);
  assert.equal(isChromaticPixel(source,.5),true);
 }
 assert.ok(uiVisibleChromaticGLSL.includes('hi>=threshold'));
 assert.ok(uiVisibleChromaticGLSL.includes('hi-lo>=hi*threshold'));
});

test('text emission is continuous at zero and cannot darken any backdrop channel',()=>{
 for(const base of [[1,1,1],[.98,.9,.8],[.9,.9,.9],[.76,.2,.3],[0,0,0]])for(const highlight of [0,.5,1]){
  assert.deepEqual(v3LitBackground(base,[0,0,0],highlight),base);
  for(const strength of [1e-8,1e-6,.01,1,10000]){
   const lit=v3LitBackground(base,[strength,strength*.5,strength*.2],highlight);
   assert.ok(lit.every((v,i)=>v>=base[i]-1e-12));
   assert.ok(Math.max(...lit)<=1+1e-12);
   if(strength===1e-8)lit.forEach((v,i)=>assert.ok(Math.abs(v-base[i])<=3e-8));
  }
  if(base.every(v=>v===base[0]))for(const strength of [1e-8,1e-6,.01,1,10000]){
   const lit=v3LitBackground(base,[strength,strength,strength],highlight);
   assert.ok(lit.every(v=>v>=base[0]-1e-12));
  }
 }
 // Keep the existing response except where it would subtract backdrop light.
 const base=[.1,.2,.3];
 for(const strength of [0,.01,1,10000])for(const highlight of [0,.5,1]){
  const light=[strength,strength*.5,strength*.1],rgb=base.map((v,i)=>v+light[i]),p=Math.max(...rgb);
  let expected=rgb;
  if(p>=.76){const n=1-.24*.24/(p+.24-.76),a=highlight*(1-1/(1+.15*(p-n)));expected=rgb.map(v=>v*n/p*(1-a)+n*a);}
  v3LitBackground(base,light,highlight).forEach((v,i)=>near(v,Math.max(base[i],expected[i])));
 }
});

test('b/w slider spans actual 0-100% cutoff and migrates legacy relative settings',()=>{
 const s={...DEFAULT_UI_EMISSION,enabled:true,neutralEdgesOnly:true};
 assert.equal(v3BWThreshold(s),0);assert.equal(v3BWThreshold({...s,visibleColorOnly:true}),.09);
 near(v3BWThreshold({...s,bwThreshold:.5}),.09);
 near(v3BWThreshold({...s,bwThreshold:1}),.18);
 const rgb=[.2,0,0];
 assert.deepEqual(uiVisibleColorSource(rgb,true,.1),rgb);
 assert.deepEqual(uiVisibleColorSource(rgb,true,.3),[.2,.2,.2]);
 for(const bwCutoff of [0,.01,.5,1]){
  const settings={...s,visibleColorOnly:true,bwThreshold:.5,bwCutoff};
  assert.ok(validUiEmission(settings));
  assert.equal(v3BWThreshold(settings),bwCutoff);
  assert.equal(v3NeutralThreshold(settings),bwCutoff||.09);
  assert.ok(v3NeutralEdges(settings));
  assert.equal(v3BWThreshold(imageV2Palette({uiEmission:settings}).uiEmission),bwCutoff);
 }
 for(const source of [[1,0,0],[0,1,1],[.2,.1,.05],[0,0,0]]){
  assert.deepEqual(uiVisibleColorSource(source,true,0),source);
  const peak=Math.max(...source);
  assert.deepEqual(uiVisibleColorSource(source,true,1),[peak,peak,peak]);
 }
 for(const bwCutoff of [-.01,1.01,NaN,'0'])assert.equal(validUiEmission({...s,bwCutoff}),false);
});

test('strong red emission preserves bright warm wallpaper channels without changing positive increments or peak',()=>{
 const linear=c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
 const base=[251,221,205].map(c=>linear(c/255)),light=[2,.01,.005];
 const rgb=base.map((v,i)=>v+light[i]),p=Math.max(...rgb),start=Math.max(.76,Math.max(...base)),room=1-start,excess=p-start,n=start+room*excess/(room+excess);
 for(const highlight of [0,.5,1]){
  const a=highlight*(1-1/(1+.15*(p-n))),old=rgb.map(v=>v*n/p*(1-a)+n*a),lit=v3LitBackground(base,light,highlight);
  lit.forEach((v,i)=>near(v,Math.max(base[i],old[i])));
  near(Math.max(...lit),Math.max(...old));
 }
 assert.ok(rgb[1]*n/p<base[1]&&rgb[2]*n/p<base[2]);
 assert.ok(v3LitBackground(base,light)[0]>base[0]);
 near(v3LitBackground(base,light)[1],base[1]);
 near(v3LitBackground(base,light)[2],base[2]);
});

test('saves made during the retired inheritance experiment remain loadable without reactivating it',async()=>{
 const {validPreset,validAutoColorPresets}=await import('../src/scene/autoColorPresetData.ts');
 for(const inheritanceMode of ['pixel','average']){
  const settings=JSON.parse(JSON.stringify({uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow:{...DEFAULT_V3_GLOW,inheritanceMode,spread:73,stops:4,sourceMode:'hueShift',hueShift:.2}}}));
  const original=JSON.stringify(settings);
  assert.ok(validImageV2Settings(settings));
  const preset={name:'Existing preset',enabled:true,manual:[],settings,paint:{}};
  assert.ok(validPreset(preset,'image'));
  assert.ok(validAutoColorPresets({image:[preset]}));
  const glow=activeV3Glow(imageV2Palette(settings).uiEmission);
  assert.equal('inheritanceMode' in glow,false);
  assert.equal(glow.spread,73);assert.equal(glow.stops,4);assert.equal(glow.sourceMode,'hueShift');assert.equal(glow.hueShift,.2);
  assert.equal(JSON.stringify(settings),original);
 }
 assert.equal(validV3Glow({...DEFAULT_V3_GLOW,inheritanceMode:'unknown'}),false);
 assert.equal(validV3Glow({...DEFAULT_V3_GLOW,unexpectedField:true}),false);
});
