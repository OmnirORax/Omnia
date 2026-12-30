import {acPatternTarget,acEmissionResponse,acEmissionLayer,acCoreSettings,limitACEmissionColor,limitACTextureColor} from '../src/text/uiEmissionACComposite.ts';
import {offsetEdgeSV,offsetEdgeHue,coreColorGaps,coreColorDelta,acEdgeContrastGLSL,AC_EDGE_CONTRAST_MODES,acEdgeContrastIndex,acEdgeContrastStrength} from '../src/properties/uiEdgeContrast.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {selectedValueState} from '../src/scene/uiEmissionControls.ts';
import {emitterNeutralFilter} from '../src/text/uiEmissionFilter.ts';
import {acCoupledGlowRGB,acInkMaterial} from '../src/properties/acSourceInk.ts';
import {DEFAULT_UI_EMISSION,uiVisibleColorSource,acBWThreshold,acBlackOnly,acNeutralThreshold,uiBackgroundPeak,uiEmissionPower,validUiEmission,acTextEffectIndex,AC_TEXT_EFFECTS,acHueSourceGLSL,acHueRGB,acRotateHueRGB,acHueShift,AC_HUE_SHIFT,validACGlow,DEFAULT_AC_GLOW,AC_GLOW_STOPS,AC_GLOW_UNIFORM,activeACGlow,AC_EDGE_THICKNESS,AC_CONTRAST_THICKNESS,acEdgeThickness,acContrastThickness,acTextThicknessDelta,acNeutralEdges,acCoreMode,acCoreModeDelta,acCoreIntensity,acCoreLevel,acCoreRadiance,acCoreHighlight,AC_NEAR_TEXT_RADIUS,acNearTextRadius,acTextEmissionEnabled,acTextureGlowEnabled,acTextureSpread,acActiveSpread,acSpreadDelta} from '../src/properties/uiEmission.ts';
import {imageV2Palette,validImageV2Settings} from '../src/scene/imageV2Settings.ts';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);

test('emission color limits scale the starting HSV and hold under accumulation',()=>{
 const start=[.75,.3,.3],limit={enabled:true,saturation:.8,brightness:.8};
 for(const sample of [start,[1,.2,.2]]){
  const [r,g,b]=limitACEmissionColor(sample,start,limit);
  near(r,.6);near(1-g/r,.48);near(g,b);
 }
 const [r,g]=limitACEmissionColor([.25,.1,.1],start,limit);
 near(r,.2);near(1-g/r,.48);
 assert.deepEqual(limitACEmissionColor(start,start,{...limit,enabled:false}),start);
 assert.equal(validACGlow({...DEFAULT_AC_GLOW,colorLimit:limit}),true);
 assert.equal(validACGlow({...DEFAULT_AC_GLOW,colorLimit:{...limit,brightness:1.01}}),false);
});
test('texture color limits act on glow over the backdrop and cap accumulated contributions',()=>{
 const base=[.125,.25,.375],start=[.25,.5,.75];
 const limit={enabled:true,saturation:.8,brightness:.8};
 const bounded=limitACTextureColor(base,start,start,limit);
 const accumulated=limitACTextureColor(base,[.3125,.625,.9375],start,limit);
 const glow=bounded.map((v,i)=>v-base[i]);
 near(Math.max(...glow),.375*.8);
 near(1-Math.min(...glow)/Math.max(...glow),(1-.125/.375)*.8);
 for(let i=0;i<3;i++)near(accumulated[i],bounded[i]);
 assert.deepEqual(limitACTextureColor(base,base,start,limit),base);
 assert.deepEqual(limitACTextureColor(base,start,start,{...limit,brightness:0}),base);
 assert.deepEqual(limitACTextureColor(base,start,start,{...limit,enabled:false}),start);
 const white=[1,1,1];
 assert.deepEqual(limitACTextureColor(white,white,white,limit),white);
});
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
test('AC remains the sole renderer while motif settings are independent',()=>{
 const uiEmission={...DEFAULT_UI_EMISSION,enabled:true};
 const settings={selectiveContrast:true,diagnosticClassification:true,paleAmount:.6,uiEmission};
 assert.ok(validUiEmission(uiEmission));assert.ok(validImageV2Settings(settings));
 assert.equal(validUiEmission({...uiEmission,backgroundBrightness:2}),false);
 assert.equal(validUiEmission({...uiEmission,backgroundMode:'invalid'}),false);
 const ac=imageV2Palette(settings);
 assert.equal(ac.paleAmount,0);assert.equal(ac.selectiveContrast,undefined);assert.equal(ac.diagnosticClassification,undefined);assert.equal(ac.pixelEndpointFlood,false);
 const v2=imageV2Palette({...settings,uiEmission:{...uiEmission,enabled:false}});
 assert.equal(v2.paleAmount,0);assert.equal(v2.selectiveContrast,undefined);assert.equal(v2.diagnosticClassification,undefined);assert.equal(v2.uiEmission.enabled,true);
});

test('AC text relief modes are optional, validated and preserved in palette settings',()=>{
 assert.equal(acTextEffectIndex(),0);
 assert.ok(validUiEmission(DEFAULT_UI_EMISSION));
 for(const [index,[id]] of AC_TEXT_EFFECTS.entries()){
  const uiEmission={...DEFAULT_UI_EMISSION,enabled:true,textEffect:id};
  assert.ok(validUiEmission(uiEmission));
  assert.equal(acTextEffectIndex(id),index);
  assert.equal(imageV2Palette({uiEmission}).uiEmission.textEffect,id);
 }
 assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,textEffect:'unknown'}),false);
});

test('raw hue source removes common white while preserving peak and hue',()=>{
 assert.deepEqual(acHueRGB([.5,.75,1]),[0,.5,1]);
 assert.deepEqual(acHueRGB([.4,.4,.4]),[.4,.4,.4]);
 assert.deepEqual(acHueRGB([0,0,0]),[0,0,0]);
 assert.deepEqual(acHueRGB([1,0,1]),[1,0,1]);
 const raw=[.2,.3,.4],hue=acHueRGB(raw);
 near(Math.max(...hue),Math.max(...raw));
 near(Math.min(...hue),0);
 near((hue[1]-hue[0])/(hue[2]-hue[0]),(raw[1]-raw[0])/(raw[2]-raw[0]));
 assert.ok(validACGlow(DEFAULT_AC_GLOW));
 assert.ok(validACGlow({...DEFAULT_AC_GLOW,sourceMode:'hue'}));
 assert.ok(validACGlow({...DEFAULT_AC_GLOW,sourceMode:'rgb'}));
 assert.equal(validACGlow({...DEFAULT_AC_GLOW,sourceMode:'other'}),false);
});

test('legacy capped AC settings remain readable but resolve to uncapped emission',()=>{
 const uiEmission={...DEFAULT_UI_EMISSION,enabled:true,glow:{...DEFAULT_AC_GLOW,cap:true,stops:4,uniform:2}};
 assert.ok(validUiEmission(uiEmission));
 assert.ok(validImageV2Settings({uiEmission}));
 assert.deepEqual(activeACGlow(uiEmission),{...uiEmission.glow,cap:false});
 assert.equal(uiEmission.glow.cap,true);
});

test('AC contour shape is independent of core protection and retains the existing effect id',()=>{
 for(const coreLock of [false,true]){
  const settings={...DEFAULT_UI_EMISSION,enabled:true,textEffect:'contour',glow:{...DEFAULT_AC_GLOW,coreLock}};
  assert.ok(validUiEmission(settings));
  assert.ok(validImageV2Settings({uiEmission:settings}));
  assert.equal(imageV2Palette({uiEmission:settings}).uiEmission.textEffect,'contour');
  assert.equal(activeACGlow(settings).coreLock,coreLock);
  assert.equal(acTextEffectIndex(settings.textEffect),1);
 }
 assert.ok(validACGlow({...DEFAULT_AC_GLOW,coreLockShape:'contour'}));
 assert.equal(validACGlow({...DEFAULT_AC_GLOW,coreLockShape:'invalid'}),false);
});

test('shared AC edge thickness persists for all text effects, defaults to V2 width, and validates limits',()=>{
 assert.equal(acEdgeThickness(),AC_EDGE_THICKNESS.initial);
 for(const textEffect of ['contour','emboss','imprint']){
  for(const edgeThickness of [AC_EDGE_THICKNESS.min,AC_EDGE_THICKNESS.initial,AC_EDGE_THICKNESS.max]){
   const uiEmission={...DEFAULT_UI_EMISSION,enabled:true,textEffect,edgeThickness};
   assert.ok(validUiEmission(uiEmission));
   assert.ok(validImageV2Settings({uiEmission}));
   assert.equal(acEdgeThickness(imageV2Palette({uiEmission}).uiEmission),edgeThickness);
  }
 }
 for(const edgeThickness of [0,4,NaN,'2'])assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,edgeThickness}),false);
});

test('independent core intensity remains constant as halo gain and uniform intensity change',()=>{
 const coupled={...DEFAULT_AC_GLOW,coreLock:false,stops:3,uniform:1.5};
 assert.equal(acCoreMode(coupled),'coupled');
 assert.deepEqual(acCoreIntensity(coupled),{stops:3,uniform:1.5});
 const independent={...coupled,...acCoreModeDelta(coupled,'independent')};
 assert.equal(acCoreMode(independent),'independent');
 assert.deepEqual(acCoreIntensity(independent),acCoreIntensity(coupled));
 assert.deepEqual(acCoreIntensity({...independent,stops:AC_GLOW_STOPS.max,uniform:AC_GLOW_UNIFORM.max}),{stops:3,uniform:1.5});
 const protectedCore={...independent,...acCoreModeDelta(independent,'protected')};
 assert.equal(acCoreMode(protectedCore),'protected');
 const restored={...protectedCore,...acCoreModeDelta(protectedCore,'independent')};
 assert.deepEqual(acCoreIntensity(restored),{stops:3,uniform:1.5});
 assert.deepEqual(acCoreIntensity({...independent,...acCoreModeDelta(independent,'coupled'),stops:4,uniform:2}),{stops:4,uniform:2});
 assert.ok(validUiEmission({...DEFAULT_UI_EMISSION,enabled:true,glow:independent}));
 assert.ok(validACGlow(DEFAULT_AC_GLOW));
 assert.equal(validACGlow({...independent,coreStops:AC_GLOW_STOPS.max+1}),false);
 assert.equal(validACGlow({...independent,coreUniform:AC_GLOW_UNIFORM.max+1}),false);
 assert.equal(validACGlow({...independent,coreIndependent:'yes'}),false);
 const first={...DEFAULT_AC_GLOW,stops:18,uniform:8};
 assert.deepEqual(acCoreIntensity({...first,...acCoreModeDelta(first,'independent')}),{stops:0,uniform:0});
});

test('carrier saturation and saturation offset reach glow only while core is coupled',()=>{
 const input=()=>({
  acNeutralBlackOnly:{value:false},acNeutralThreshold:{value:.09},acNeutralNoGlow:{value:false},
  acEmissionMaterial:{value:{x:1,y:0,z:1.2,w:.1,clone(){return {...this,clone:this.clone};}}},
  acRawSource:{value:true},acFillMaterial:{value:{z:1.6,w:.2}},
  acCoreOffsets:{value:{x:.25,y:0}},acCoreSaturationConditional:{value:false},acFillBlackOnly:{value:false},acEdgeExcludeBW:{value:true},
 });
 const coupled=emitterNeutralFilter({...DEFAULT_AC_GLOW,coreLock:false},input());
 assert.equal(coupled.coreCoupled,true);assert.equal(coupled.material.z,1.6);
 assert.equal(coupled.saturationOffset,.25);assert.equal(coupled.saturationCutoff,.2);assert.equal(coupled.excludeSaturationBW,true);
 const conditional=input();conditional.acCoreSaturationConditional.value=true;
 const detached=emitterNeutralFilter({...DEFAULT_AC_GLOW,coreLock:false},conditional);
 assert.equal(detached.coreCoupled,true);assert.equal(detached.material.z,1.6);assert.equal(detached.saturationOffset,0);
 const independent=emitterNeutralFilter({...DEFAULT_AC_GLOW,coreLock:false,coreIndependent:true},input());
 assert.equal(independent.coreCoupled,false);assert.equal(independent.material.z,1.2);
 assert.equal(independent.saturationOffset,0);
 const protectedCore=emitterNeutralFilter(DEFAULT_AC_GLOW,input());
 assert.equal(protectedCore.coreCoupled,false);assert.equal(protectedCore.material.z,1.2);
 const nonRaw=input();nonRaw.acRawSource.value=false;
 assert.equal(emitterNeutralFilter({...DEFAULT_AC_GLOW,coreLock:false},nonRaw).coreCoupled,false);
});

test('settled and preview glow samplers share coupled saturation-offset source wiring',async()=>{
 const {readFile}=await import('node:fs/promises');
 const propagation=await readFile(new URL('../src/text/uiEmissionPropagation.ts',import.meta.url),'utf8');
 const preview=await readFile(new URL('../src/text/uiEmissionPreview.ts',import.meta.url),'utf8');
 for(const shader of [propagation,preview]){
  assert.ok(shader.includes('if(coreCoupled&&rawSource&&saturationOffset!=0.0)'));
  assert.ok(shader.includes('acOffsetInk(ink,rgb,vec2(saturationOffset,0.0)'));
 }
 assert.ok(preview.includes('${acEdgeContrastGLSL}'));
 assert.ok(preview.includes('${acMaterialInkGLSL}'));
});

test('fixed glow inherits only carrier saturation and saturation offset',()=>{
 const raw=[.18,.37,.71],material={...acInkMaterial(),saturation:1.6,edgeSaturationGap:.2,edgeHueGap:.4,fillGain:1.8,fillOffset:.5,paleAmount:.8,color:'#ff0000'};
 const inherited=acCoupledGlowRGB(raw,material);
 const sameResponse=acCoupledGlowRGB(raw,{...material,edgeHueGap:0,fillGain:1,fillOffset:0,paleAmount:0,color:null});
 assert.deepEqual(inherited,sameResponse);
 assert.notDeepEqual(inherited,raw);
});

test('core display-range slider spans visible brightness even if captured halo contributions are huge',()=>{
 const g={...DEFAULT_AC_GLOW,coreLock:false,coreIndependent:true,coreStops:18,coreUniform:8,stops:18,uniform:8};
 assert.ok(acCoreLevel(g)>.99);
 for(const level of [0,.25,.5,.76,.9,.99,1]){
  const c={...g,coreLevel:level},r=acCoreRadiance(c),q=r.gain+r.uniform;
  const displayed=q<.76?q:1-.24**2/(q+.24-.76);
  assert.ok(Math.abs(displayed-level)<.000001);
  assert.deepEqual(acCoreRadiance({...c,stops:-4,uniform:0}),r);
  assert.ok(validACGlow(c));
 }
 assert.equal(validACGlow({...g,coreLevel:1.1}),false);
});

test('edge contrast categories are independent of text shape and optional in existing presets',()=>{
 assert.equal(acEdgeContrastIndex(),0);
 assert.equal(acEdgeContrastStrength(),1);
 for(const [edgeContrast] of AC_EDGE_CONTRAST_MODES){
  assert.equal(acEdgeContrastIndex(edgeContrast),edgeContrast==='outer-stroke'?2:0);
  for(const textEffect of ['off','contour','emboss','imprint']){
   const uiEmission={...DEFAULT_UI_EMISSION,enabled:true,textEffect,edgeContrast,edgeContrastStrength:.5};
   assert.ok(validUiEmission(uiEmission));
   assert.ok(validImageV2Settings({uiEmission}));
   assert.equal(imageV2Palette({uiEmission}).uiEmission.edgeContrast,edgeContrast);
   assert.equal(acEdgeContrastStrength(imageV2Palette({uiEmission}).uiEmission),.5);
  }
 }
 assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,edgeContrast:'invalid'}),false);
 for(const edgeContrastStrength of [-1,1.1,NaN])assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,edgeContrastStrength}),false);
});

test('outer stroke is the only separate contrast geometry; retired IDs remain readable',()=>{
 assert.deepEqual(AC_EDGE_CONTRAST_MODES.map(([id])=>id),['off','outer-stroke']);
 for(const id of ['light','multiply','screen','overlay','soft-light','invert','color','material-light','drop-shadow','inner-shadow','inner-glow']){
  assert.ok(validUiEmission({...DEFAULT_UI_EMISSION,edgeContrast:id}));
  assert.equal(acEdgeContrastIndex(id),0);
 }
 assert.equal(acEdgeContrastIndex('edge-gap'),0);
 assert.ok(validUiEmission({...DEFAULT_UI_EMISSION,edgeContrast:'edge-gap'}));
 assert.equal(acEdgeContrastIndex('outer-stroke'),2);
 assert.ok(validUiEmission({...DEFAULT_UI_EMISSION,edgeContrast:'outer-stroke'}));
 assert.ok(!acEdgeContrastGLSL.includes('acEdgeTarget'));
});

test('local background compression is opt-in and its radius is persisted independently of edge thickness',()=>{
 const uiEmission={...DEFAULT_UI_EMISSION,enabled:true,backgroundMode:'local',nearTextRadius:4.25};
 assert.equal(acNearTextRadius(),2);
 assert.ok(validUiEmission(uiEmission));
 assert.ok(validImageV2Settings({uiEmission}));
 assert.equal(acNearTextRadius(imageV2Palette({uiEmission}).uiEmission),4.25);
 for(const radius of [AC_NEAR_TEXT_RADIUS.min,AC_NEAR_TEXT_RADIUS.max])assert.ok(validUiEmission({...uiEmission,nearTextRadius:radius}));
 for(const radius of [-1,13,NaN])assert.equal(validUiEmission({...uiEmission,nearTextRadius:radius}),false);
});

test('emission and texture toggles are independent and migrate legacy modes',()=>{
 assert.equal(acTextEmissionEnabled(DEFAULT_AC_GLOW),true);
 assert.equal(acTextureGlowEnabled(DEFAULT_AC_GLOW),false);
 for(const propagation of ['joint','separate']){
  for(const [auraMode,patternMix,text,texture] of [['emission',1,true,false],['pattern',0,false,true],['mixed',0,true,false],['mixed',.27,true,true],['mixed',1,true,true]]){
   const glow={...DEFAULT_AC_GLOW,propagation,auraMode,patternMix};
   assert.ok(validACGlow(glow));
   assert.equal(acTextEmissionEnabled(glow),text);
   assert.equal(acTextureGlowEnabled(glow),texture);
   for(const textEmissionEnabled of [false,true])for(const textureGlowEnabled of [false,true]){
    const next={...glow,textEmissionEnabled,textureGlowEnabled};
    const settings={...DEFAULT_UI_EMISSION,enabled:true,glow:next};
    assert.ok(validUiEmission(settings));
    assert.ok(validImageV2Settings({uiEmission:settings}));
    const saved=activeACGlow(imageV2Palette({uiEmission:settings}).uiEmission);
    assert.equal(acTextEmissionEnabled(saved),textEmissionEnabled);
    assert.equal(acTextureGlowEnabled(saved),textureGlowEnabled);
   }
  }
 }
 assert.equal(validACGlow({...DEFAULT_AC_GLOW,auraMode:'unknown'}),false);
 for(const patternMix of [-.01,1.01,NaN])assert.equal(validACGlow({...DEFAULT_AC_GLOW,patternMix}),false);
 for(const key of ['textEmissionEnabled','textureGlowEnabled'])assert.equal(validACGlow({...DEFAULT_AC_GLOW,[key]:1}),false);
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
 assert.deepEqual(acPatternTarget(original,base,0),base);
 assert.deepEqual(acPatternTarget([0,0,0],[0,0,0],1),[0,0,0]);
 for(const weight of [.001,.05,.5,1,100]){
  const target=acPatternTarget(original,base,weight);
  assert.ok(Math.max(...target)<=1);
  assert.ok(Math.max(...target)>=Math.max(...base));
  for(let i=0;i<3;i++)assert.ok(Math.abs(target[i]*original[2]-target[2]*original[i])<1e-12);
 }
 const saturated=acPatternTarget(original,base,100);
 assert.deepEqual(saturated,[.125,.5,1]);
});
test('pattern uses original wallpaper and is excluded before contour and edge coloring',async()=>{
 const {readFileSync}=await import('node:fs');
 const shader=readFileSync(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 assert.ok(shader.includes('float patternExterior=1.0-clamp(fillCoverage,0.0,1.0);'));
 assert.ok(shader.includes('acPatternTarget(textureSource,base,max(weight,0.0),acPatternIntensityCoupled?acGain:1.0,acPatternIntensityCoupled?acUniformIntensity:0.0)'));
 assert.ok(shader.includes('auraDelta=(pattern-base)*patternExterior;'));
 assert.ok(shader.indexOf('vec3 illuminated=lit;')<shader.indexOf('if(!independent)lit+=auraDelta;'));
 assert.ok(shader.includes('outColor=over(outColor,acOverlay(displayColour(reference),displayColour(base+auraDelta),0.0));'));
 assert.ok(!shader.includes('light=mix(light,anchored'));
});

test('texture accumulation ceiling is optional, persisted and applied only to the scalar texture field',async()=>{
 const {acCoverageMass}=await import('../src/scene/uiEmissionPropagationMath.mjs');
 const {readFileSync}=await import('node:fs');
 assert.equal(acCoverageMass(0,-1),1);
 assert.ok(acCoverageMass(20,-1)>acCoverageMass(10,-1));
 for(const patternAccumulationLimit of [null,0,.25,5,1000]){
  const glow={...DEFAULT_AC_GLOW,auraMode:'pattern',patternAccumulationLimit};
  const settings={...DEFAULT_UI_EMISSION,enabled:true,glow};
  assert.ok(validACGlow(glow));
  assert.ok(validImageV2Settings({uiEmission:settings}));
  assert.equal(activeACGlow(imageV2Palette({uiEmission:settings}).uiEmission).patternAccumulationLimit,patternAccumulationLimit);
 }
 for(const patternAccumulationLimit of [-1,NaN,Infinity,'5'])assert.equal(validACGlow({...DEFAULT_AC_GLOW,patternAccumulationLimit}),false);
 const shader=readFileSync(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 const cap='if(acPatternAccumulationLimit>=0.0)weight=min(weight,acPatternAccumulationLimit);';
 assert.equal(shader.split(cap).length,2);
 assert.ok(shader.indexOf(cap)>shader.indexOf('if(acReady&&hasGlow&&acTextureGlowEnabled&&patternExterior>0.0)'));
 assert.ok(shader.indexOf(cap)<shader.indexOf('vec3 pattern=acPatternTarget(textureSource,base,max(weight,0.0),acPatternIntensityCoupled?acGain:1.0,acPatternIntensityCoupled?acUniformIntensity:0.0);'));
 const renderer=readFileSync(new URL('../src/text/documentGpuGlow.ts',import.meta.url),'utf8');
 assert.ok(renderer.includes('u.acPatternAccumulationLimit.value=ac?.patternAccumulationLimit??-1;'));
});

test('texture glow defaults to neutral gain and can explicitly couple both intensity controls',async()=>{
 const original=[.1,.2,.4],base=[.05,.1,.2];
 const target=acPatternTarget(original,base,.5);
 for(let i=0;i<3;i++)assert.ok(Math.abs(target[i]-original[i])<1e-12);
 const {readFileSync}=await import('node:fs');
 const shader=readFileSync(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 const block=shader.slice(shader.indexOf('if(acReady&&hasGlow&&acTextureGlowEnabled&&patternExterior>0.0)'),shader.indexOf('// Texture never changes'));
 assert.ok(block.includes('acPatternTarget(textureSource,base,max(weight,0.0),acPatternIntensityCoupled?acGain:1.0,acPatternIntensityCoupled?acUniformIntensity:0.0)'));
 assert.ok(block.includes('acPatternIntensityCoupled?acGain:1.0'));
 assert.ok(block.includes('acPatternIntensityCoupled?acUniformIntensity:0.0'));
 assert.ok(acPatternTarget(original,base,.5,2,0)[2]>target[2]);
 assert.ok(acPatternTarget(original,base,.5,1,.1)[2]>target[2]);
 for(const patternIntensityCoupled of [false,true]){
  const glow={...DEFAULT_AC_GLOW,auraMode:'pattern',patternIntensityCoupled};
  const settings={...DEFAULT_UI_EMISSION,enabled:true,glow};
  assert.ok(validACGlow(glow));
  assert.ok(validImageV2Settings({uiEmission:settings}));
  assert.equal(activeACGlow(imageV2Palette({uiEmission:settings}).uiEmission).patternIntensityCoupled,patternIntensityCoupled);
 }
 assert.equal(validACGlow({...DEFAULT_AC_GLOW,patternIntensityCoupled:1}),false);
 const renderer=readFileSync(new URL('../src/text/documentGpuGlow.ts',import.meta.url),'utf8');
 assert.ok(renderer.includes('u.acPatternIntensityCoupled.value=ac?.patternIntensityCoupled===true;'));
});

test('combined glow keeps the independent emitted layer above the unchanged texture layer',async()=>{
 const emission=acEmissionLayer([.9,.4,.2]),base=[.1,.2,.3],texture=acPatternTarget([.2,.4,.6],base,.5);
 for(let i=0;i<3;i++){
  const combined=emission[i]+(1-emission[3])*texture[i];
  assert.ok(combined<=1);
  near(combined-emission[i],(1-emission[3])*texture[i]);
 }
 const {readFileSync}=await import('node:fs');
 const shader=readFileSync(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 assert.ok(shader.includes('if(acReady&&hasGlow&&acTextEmissionEnabled)'));
 assert.ok(shader.includes('if(acReady&&hasGlow&&acTextureGlowEnabled&&patternExterior>0.0)'));
 assert.ok(!shader.includes('acPatternMix'));
 const propagation=readFileSync(new URL('../src/text/uiEmissionPropagation.ts',import.meta.url),'utf8');
 assert.ok(propagation.includes('patternOnly=texture&&!text'));
 const controls=readFileSync(new URL('../src/scene/uiEmissionControls.ts',import.meta.url),'utf8');
 assert.ok(!controls.includes('Field mix %'));
 assert.ok(controls.includes("checkbox('Text emission'"));
 assert.ok(controls.includes("checkbox('Texture glow'"));
});

test('spread values are independent, legacy shared values migrate without altering the untouched radius',()=>{
 const legacy={...DEFAULT_AC_GLOW,spread:40,textEmissionEnabled:true,textureGlowEnabled:true};
 assert.equal(acTextureSpread(legacy),40);
 const smallEmission={...legacy,...acSpreadDelta(legacy,'emission',10)};
 assert.equal(smallEmission.spread,10);assert.equal(acTextureSpread(smallEmission),40);
 const wideTexture={...smallEmission,...acSpreadDelta(smallEmission,'texture',180)};
 assert.equal(wideTexture.spread,10);assert.equal(acTextureSpread(wideTexture),180);
 assert.equal(acActiveSpread(wideTexture),180);
 assert.equal(acActiveSpread({...wideTexture,textureGlowEnabled:false}),10);
 assert.equal(acActiveSpread({...wideTexture,textEmissionEnabled:false}),180);
 assert.equal(acActiveSpread({...wideTexture,textEmissionEnabled:false,textureGlowEnabled:false}),0);
 const settings={...DEFAULT_UI_EMISSION,enabled:true,glow:wideTexture};
 assert.ok(validImageV2Settings({uiEmission:settings}));
 assert.equal(acTextureSpread(activeACGlow(imageV2Palette({uiEmission:settings}).uiEmission)),180);
 for(const textureSpread of [-1,181,NaN])assert.equal(validACGlow({...legacy,textureSpread}),false);
});
test('independent spreads reuse compatible scalar fields and use independent preview profiles',async()=>{
 const {readFileSync}=await import('node:fs');
 const propagation=readFileSync(new URL('../src/text/uiEmissionPropagation.ts',import.meta.url),'utf8');
 assert.ok(propagation.includes('distinct=textCoverage&&texture&&textureSpread!==s.spread'));
 assert.ok(propagation.includes('textCoverage&&!distinct?g:requestCoverage(anchorCache,textureSettings)'));
 const shader=readFileSync(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 assert.ok(shader.includes('vec2 level=acAnchorLevels[i];'));
 assert.ok(shader.includes('vec2 level=acPreviewLevels[i];'));
 const controls=readFileSync(new URL('../src/scene/uiEmissionControls.ts',import.meta.url),'utf8');
 assert.ok(controls.includes('acCoverageMass(acTextureSpread(g),g.distribution)'));
});

test('expanded glow ranges preserve earlier settings and feed actual uncapped core radiance',()=>{
 const old={...DEFAULT_AC_GLOW,coreLock:false,stops:18,uniform:8};
 const next={...old,stops:AC_GLOW_STOPS.max,uniform:AC_GLOW_UNIFORM.max};
 assert.ok(validACGlow(old));assert.ok(validACGlow(next));
 assert.equal(acCoreRadiance(next).gain,16*acCoreRadiance(old).gain);
 assert.equal(acCoreRadiance(next).uniform,4*acCoreRadiance(old).uniform);
 assert.ok(validACGlow({...next,...acCoreModeDelta(next,'independent')}));
 assert.equal(validACGlow({...next,stops:AC_GLOW_STOPS.max+1}),false);
 assert.equal(validACGlow({...next,uniform:AC_GLOW_UNIFORM.max+1}),false);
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
 assert.equal(AC_EDGE_THICKNESS.min,.1);
 assert.ok(validUiEmission({...DEFAULT_UI_EMISSION,edgeThickness:.1}));
 assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,edgeThickness:.05}),false);
 for(const visibleColorOnly of [false,true])for(const neutralEdgesOnly of [false,true]){
  const settings={...DEFAULT_UI_EMISSION,enabled:true,visibleColorOnly,neutralEdgesOnly};
  assert.ok(validUiEmission(settings));
  assert.equal(acNeutralEdges(settings),neutralEdgesOnly);
  assert.equal(acNeutralEdges(imageV2Palette({uiEmission:settings}).uiEmission),neutralEdgesOnly);
 }
 assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,neutralEdgesOnly:'true'}),false);
});

test('conditional contour cache compatibility includes wallpaper placement in both settled and preview paths',async()=>{
 const {readFile}=await import('node:fs/promises');
 const propagation=await readFile(new URL('../src/text/uiEmissionPropagation.ts',import.meta.url),'utf8');
 const preview=await readFile(new URL('../src/text/uiEmissionPreview.ts',import.meta.url),'utf8');
 assert.ok(propagation.includes('const neutralPosition=neutralMode?[origin.toArray(),extent.toArray(),fieldSize.toArray()]:null;'));
 assert.ok(propagation.includes('const key=JSON.stringify([shape,neutralPosition,kernelKey(settings,ratio)])'));
 assert.ok(propagation.includes('cache.request(key,key,job(\'coverage\''));
 assert.ok(propagation.includes('const compatible=JSON.stringify([shape,source,neutralPosition,kernelKey(s,ratio),sourceKey(s)])'));
 for(const shader of [propagation,preview])assert.ok(shader.includes('excludeNeutral&&filter.source?[fill.uuid,revision]:null'));
 assert.ok(preview.includes('const neutralPosition=neutralMode?['));
 assert.ok(preview.includes('neutralMode?[neutralBackground?.uuid,revision,neutralMode]:null,neutralPosition,contour?.uuid'));
});

test('core color and contour stroke are independent of text shape',()=>{
 const offsets={edgeSaturationGap:.35,edgeHueGap:-.2};
 for(const textEffect of ['off','contour','emboss','imprint'])for(const edgeContrast of ['off','outer-stroke']){
  const settings={...DEFAULT_UI_EMISSION,...offsets,textEffect,edgeContrast,edgeContrastStrength:.4};
  assert.ok(validUiEmission(settings));
  assert.deepEqual(coreColorGaps(settings),[.35,-.2]);
  assert.equal(acEdgeContrastStrength(settings),.4);
 }
});

test('text and contrast thickness are independent and old presets preserve shared appearance',()=>{
 const old={...DEFAULT_UI_EMISSION,edgeThickness:2};
 assert.equal(acContrastThickness(old),2);
 const text={...old,...acTextThicknessDelta(old,.1)};
 assert.equal(acEdgeThickness(text),.1);assert.equal(acContrastThickness(text),2);
 const contrast={...text,edgeContrastThickness:.7};
 assert.equal(acEdgeThickness(contrast),.1);assert.equal(acContrastThickness(contrast),.7);
 assert.ok(validUiEmission(contrast));assert.equal(validUiEmission({...contrast,edgeContrastThickness:0}),false);
});

test('text accumulation limit is independent of texture and survives presets',()=>{
 for(const textAccumulationLimit of [null,0,.2,15]){
  const glow={...DEFAULT_AC_GLOW,textAccumulationLimit,patternAccumulationLimit:3};
  assert.ok(validACGlow(glow));
  const settings={...DEFAULT_UI_EMISSION,enabled:true,glow};
  assert.ok(validUiEmission(settings));
  const restored=activeACGlow(imageV2Palette({uiEmission:settings}).uiEmission);
  assert.equal(restored.textAccumulationLimit,textAccumulationLimit);
  assert.equal(restored.patternAccumulationLimit,3);
 }
 for(const textAccumulationLimit of [-1,NaN,Infinity,'5'])assert.equal(validACGlow({...DEFAULT_AC_GLOW,textAccumulationLimit}),false);
});

test('circular source hue shift preserves saturation and peak, wraps continuously and leaves neutrals unchanged',()=>{
 const nearRGB=(a,b)=>a.forEach((v,i)=>near(v,b[i]));
 nearRGB(acRotateHueRGB([1,0,0],.2),[.8,1,0]);
 nearRGB(acRotateHueRGB([1,0,.6],.2),[1,.6,0]);
 nearRGB(acRotateHueRGB([.8,.2,.2],.5),[.2,.8,.8]);
 for(const rgb of [[.2,.4,.7],[1,.2,.4],[0,1,0],[.4,.4,.4],[0,0,0]]){
  assert.deepEqual(acRotateHueRGB(rgb,0),rgb);
  for(const shift of [.01,.2,.5]){
   const rotated=acRotateHueRGB(rgb,shift);
   near(Math.max(...rotated),Math.max(...rgb));near(Math.min(...rotated),Math.min(...rgb));
   nearRGB(acRotateHueRGB(rotated,1-shift),rgb);
  }
 }
 assert.deepEqual(acRotateHueRGB([.4,.4,.4],.2),[.4,.4,.4]);
 const beforeWrap=acRotateHueRGB([1,0,1e-8],.2),afterWrap=acRotateHueRGB([1,1e-8,0],.2);
 beforeWrap.forEach((v,i)=>assert.ok(Math.abs(v-afterWrap[i])<=3e-8));
 const g={...DEFAULT_AC_GLOW,sourceMode:'hueShift'};
 assert.equal(acHueShift(g),AC_HUE_SHIFT.initial);
 for(const hueShift of [0,.2,.5]){
  const glow={...g,hueShift};assert.ok(validACGlow(glow));
  assert.equal(acHueShift(activeACGlow(imageV2Palette({uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow}}).uiEmission)),hueShift);
  assert.equal(acHueShift({...glow,sourceMode:'rgb'}),0);
 }
 for(const hueShift of [-.01,.51,NaN,'20'])assert.equal(validACGlow({...g,hueShift}),false);
});


test('hue shift retains the original raw hue GLSL overload',()=>{
 assert.match(acHueSourceGLSL,/vec3 acHueSource\(vec3 rgb,bool hueOnly\)/);
 assert.match(acHueSourceGLSL,/vec3 acHueSource\(vec3 rgb,bool hueOnly,float hueShift\)/);
 assert.ok(acHueSourceGLSL.includes('return acHueSource(rgb,hueOnly);'));
});

test('hue shift direction is independent of magnitude and retained at zero',()=>{
 const g={...DEFAULT_AC_GLOW,sourceMode:'hueShift',hueShift:.2,hueShiftReverse:true};
 assert.ok(validACGlow(g));assert.equal(acHueShift(g),-.2);
 const rgb=acRotateHueRGB([1,0,0],acHueShift(g));
 rgb.forEach((v,i)=>near(v,[.8,0,1][i]));
 const zero={...g,hueShift:0};assert.ok(validACGlow(zero));
 assert.equal(acHueShift({...zero,hueShift:.1}),-.1);
 assert.equal(acHueShift({...g,sourceMode:'rgb'}),0);
 const saved=activeACGlow(imageV2Palette({uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow:g}}).uiEmission);
 assert.equal(acHueShift(saved),-.2);
 assert.equal(validACGlow({...g,hueShiftReverse:'true'}),false);
 for(const source of [[.2,.4,.7],[1,.2,.4],[.4,.4,.4]]){
  const rotated=acRotateHueRGB(source,-.2);
  near(Math.max(...rotated),Math.max(...source));near(Math.min(...rotated),Math.min(...source));
  acRotateHueRGB(rotated,.2).forEach((v,i)=>near(v,source[i]));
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

test('standalone emission retains the original black-background response and valid premultiplied alpha',()=>{
 const srgb=v=>v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055;
 for(const strength of [0,1e-8,.01,.76,1,10000])for(const highlight of [0,.5,1]){
  const light=[strength,strength*.5,strength*.2],p=Math.max(...light);
  let expected=light;
  if(p>.76){const n=1-.24*.24/(p+.24-.76),a=highlight*(1-1/(1+.15*(p-n)));expected=light.map(v=>v*n/p*(1-a)+n*a);}
  const emitted=acEmissionResponse(light,highlight);
  emitted.forEach((v,i)=>near(v,expected[i]));
  for(const coverage of [0,.3,1]){
   const layer=acEmissionLayer(emitted.map(srgb),coverage);
   layer.slice(0,3).forEach((v,i)=>{near(v,srgb(expected[i]));assert.ok(v>=0&&v<=layer[3]&&layer[3]<=1);});
   near(layer[3],Math.max(coverage,...layer.slice(0,3)));
  }
 }
 assert.deepEqual(acEmissionLayer(acEmissionResponse([0,0,0])),[0,0,0,0]);
});

test('b/w slider spans actual 0-100% cutoff and migrates legacy relative settings',()=>{
 const s={...DEFAULT_UI_EMISSION,enabled:true,neutralEdgesOnly:true};
 assert.equal(acBWThreshold(s),0);assert.equal(acBWThreshold({...s,visibleColorOnly:true}),.09);
 near(acBWThreshold({...s,bwThreshold:.5}),.09);
 near(acBWThreshold({...s,bwThreshold:1}),.18);
 const rgb=[.2,0,0];
 assert.deepEqual(uiVisibleColorSource(rgb,true,.1),rgb);
 assert.deepEqual(uiVisibleColorSource(rgb,true,.3),[.2,.2,.2]);
 for(const bwCutoff of [0,.01,.5,1]){
  const settings={...s,visibleColorOnly:true,bwThreshold:.5,bwCutoff};
  assert.ok(validUiEmission(settings));
  assert.equal(acBWThreshold(settings),bwCutoff);
  assert.equal(acNeutralThreshold(settings),bwCutoff||.09);
  assert.ok(acNeutralEdges(settings));
  assert.equal(acBWThreshold(imageV2Palette({uiEmission:settings}).uiEmission),bwCutoff);
 }
 for(const source of [[1,0,0],[0,1,1],[.2,.1,.05],[0,0,0]]){
  assert.deepEqual(uiVisibleColorSource(source,true,0),source);
  const peak=Math.max(...source);
  assert.deepEqual(uiVisibleColorSource(source,true,1),[peak,peak,peak]);
 }
 for(const bwCutoff of [-.01,1.01,NaN,'0'])assert.equal(validUiEmission({...s,bwCutoff}),false);
});

test('text emission output is independent of the destination; texture remains a separate optional layer',async()=>{
 const {readFileSync}=await import('node:fs');
 const shader=readFileSync(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 assert.ok(shader.includes('vec3 lit=independent?acResponse(light,acHighlight):base;'));
 assert.ok(shader.includes('outColor=over(vec4(sharpDisplay*a,a),acEmissionLayer(displayColour(lit),effectCoverage));'));
 assert.ok(shader.includes('if(!independent)lit+=auraDelta;'));
 assert.ok(!shader.includes('acLitBackground('));
 assert.ok(!shader.includes('acTextureInHeadroom('));
 const light=acEmissionLayer([.85,.2,.1]);
 for(const base of [[0,0,0],[.1,.3,.2],[.9,.2,.7],[1,1,1]]){
  const final=base.map((v,i)=>light[i]+(1-light[3])*v);
  final.forEach((v,i)=>near(v-base[i]*(1-light[3]),light[i]));
 }
});

test('saves made during the retired inheritance experiment remain loadable without reactivating it',async()=>{
 const {validPreset,validAutoColorPresets}=await import('../src/scene/autoColorPresetData.ts');
 for(const inheritanceMode of ['pixel','average']){
  const settings=JSON.parse(JSON.stringify({uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow:{...DEFAULT_AC_GLOW,inheritanceMode,spread:73,stops:4,sourceMode:'hueShift',hueShift:.2}}}));
  const original=JSON.stringify(settings);
  assert.ok(validImageV2Settings(settings));
  const preset={name:'Existing preset',enabled:true,manual:[],settings,paint:{}};
  assert.ok(validPreset(preset,'image'));
  assert.ok(validAutoColorPresets({image:[preset]}));
  const glow=activeACGlow(imageV2Palette(settings).uiEmission);
  assert.equal('inheritanceMode' in glow,false);
  assert.equal(glow.spread,73);assert.equal(glow.stops,4);assert.equal(glow.sourceMode,'hueShift');assert.equal(glow.hueShift,.2);
  assert.equal(JSON.stringify(settings),original);
 }
 assert.equal(validACGlow({...DEFAULT_AC_GLOW,inheritanceMode:'unknown'}),false);
 assert.equal(validACGlow({...DEFAULT_AC_GLOW,unexpectedField:true}),false);
});

test('protected current snapshots the actual core response and preserves legacy base protection',()=>{
 const coupled={...DEFAULT_AC_GLOW,coreLock:false,stops:2,uniform:1.5,highlight:.4};
 const independent={...coupled,...acCoreModeDelta(coupled,'independent'),coreLevel:.85};
 const settings=g=>({...DEFAULT_UI_EMISSION,enabled:true,glow:g});
 for(const start of [coupled,independent,DEFAULT_AC_GLOW]){
  const frozen={...start,...acCoreModeDelta(start,'protectedCurrent')};
  assert.equal(acCoreMode(frozen),'protectedCurrent');
  assert.deepEqual(acCoreSettings(settings(frozen)),acCoreSettings(settings(start)));
  const changed={...frozen,stops:18,uniform:8,highlight:1,spread:180,distribution:1};
  assert.deepEqual(acCoreSettings(settings(changed)),acCoreSettings(settings(frozen)));
  assert.equal(acCoreHighlight(changed),start.highlight);
  const saved=JSON.parse(JSON.stringify(settings(changed)));
  assert.ok(validUiEmission(saved));
  assert.ok(validImageV2Settings({uiEmission:saved}));
  assert.deepEqual(acCoreSettings(imageV2Palette({uiEmission:saved}).uiEmission),acCoreSettings(settings(frozen)));
  const base={...changed,...acCoreModeDelta(changed,'protected')};
  assert.equal(acCoreMode(base),'protected');assert.equal(base.coreProtected,undefined);
  assert.deepEqual(acCoreSettings(settings(base)).tuning,[1,0,0,DEFAULT_UI_EMISSION.paleAmount]);
  const live={...changed,...acCoreModeDelta(changed,'coupled')};
  assert.equal(acCoreMode(live),'coupled');assert.deepEqual(acCoreRadiance(live),{gain:2**18,uniform:8});
  const restored={...changed,...acCoreModeDelta(changed,'independent')};
  assert.equal(acCoreMode(restored),'independent');assert.equal(restored.coreProtected,undefined);
 }
 for(const coreProtected of [null,{}, {gain:-1,uniform:0,highlight:0},{gain:1,uniform:Infinity,highlight:0},{gain:1,uniform:0,highlight:2}])assert.equal(validACGlow({...DEFAULT_AC_GLOW,coreProtected}),false);
});

test('retired background modes migrate to independent global and near-text brightness',async()=>{
 const {resolveUiEmissionBackground}=await import('../src/properties/uiEmission.ts');
 const old={...DEFAULT_UI_EMISSION,backgroundMode:'local',backgroundBrightness:.4,backgroundOffset:.2};
 const migrated=resolveUiEmissionBackground(old);
 assert.equal(migrated.backgroundBrightness,1);assert.equal(migrated.nearTextBrightness,.4);assert.equal(migrated.backgroundOffset,0);
 assert.equal(resolveUiEmissionBackground(migrated),migrated);
 assert.ok(validUiEmission({...migrated,backgroundBrightness:.6,nearTextBrightness:.3}));
 assert.equal(validUiEmission({...migrated,nearTextBrightness:2}),false);
 const highlights=resolveUiEmissionBackground({...old,backgroundMode:'highlights'});
 assert.equal(highlights.backgroundMode,'global');assert.equal(highlights.backgroundBrightness,.4);assert.equal(highlights.backgroundOffset,0);
});

test('hue wraps and retired brightness and opacity offsets are inert',()=>{
 near(offsetEdgeHue(.98,.2),.18);
 near(offsetEdgeHue(.02,-.2),.82);
 near(offsetEdgeHue(.4,0),.4);
 assert.deepEqual(coreColorGaps(),[0,0]);
 assert.deepEqual(coreColorGaps({edgeContrast:'edge-gap'}),[.2,0]);
 const settings={...DEFAULT_UI_EMISSION,edgeSaturationGap:-.2,edgeHueGap:-.2,edgeOpacityGap:.4,edgeBrightnessGap:-.3};
 assert.ok(validUiEmission(settings));
 assert.deepEqual(coreColorGaps(imageV2Palette({uiEmission:settings}).uiEmission),[-.2,-.2]);
 for(const [key,value] of [['edgeSaturationGap',-1.1],['edgeHueGap',-.51],['edgeOpacityGap',1.1],['edgeBrightnessGap',1.1]])assert.equal(validUiEmission({...settings,[key]:value}),false);
});

test('core color B/W exclusion is independently persisted from text shape',()=>{
 for(const neutralEdgesOnly of [false,true])for(const edgeExcludeBW of [undefined,false,true]){
  const settings={...DEFAULT_UI_EMISSION,edgeContrast:'edge-gap',edgeSaturationGap:.2,neutralEdgesOnly,...(edgeExcludeBW===undefined?{}:{edgeExcludeBW})};
  assert.ok(validUiEmission(settings));
  const saved=imageV2Palette({uiEmission:settings}).uiEmission;
  assert.equal(saved.edgeContrast,'edge-gap');assert.equal(saved.edgeSaturationGap,.2);
  assert.equal(saved.neutralEdgesOnly,neutralEdgesOnly);assert.equal(!!saved.edgeExcludeBW,!!edgeExcludeBW);
 }
 assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,edgeExcludeBW:'true'}),false);
});

test('saturation transfers only overflow into brightness, continuously',()=>{
 const check=(input,expected)=>offsetEdgeSV(...input).forEach((value,i)=>near(value,expected[i]));
 check([.9,.8,.3],[1,.6]);
 check([.1,.8,-.3],[0,1]);
 check([.3,.4,.2],[.5,.4]);
 check([1,1,1],[1,0]);
 for(let s=0;s<=20;s++)for(let v=0;v<=20;v++){
  let previous=[-1,2];
  for(let d=-100;d<=100;d++){
   const a=offsetEdgeSV(s/20,v/20,d/100);
   for(const n of a)assert.ok(n>=0&&n<=1);
   assert.ok(a[0]>=previous[0]-1e-10&&a[1]<=previous[1]+1e-10);
   if(d>-100)for(let i=0;i<2;i++)assert.ok(Math.abs(a[i]-previous[i])<=.0100000001);
   previous=a;
  }
 }
 assert.equal(coreColorGaps({edgeSaturationGap:1})[0],1);
 assert.equal(coreColorGaps({edgeSaturationGap:-1})[0],-1);
});

test('legacy separation strength becomes the effective core offsets on edit',()=>{
 const legacy={...DEFAULT_UI_EMISSION,edgeContrast:'edge-gap',edgeSaturationGap:.8,edgeHueGap:-.4,edgeContrastStrength:.5,edgeContrastThickness:1.5};
 assert.deepEqual(coreColorGaps(legacy),[.4,-.2]);
 const converted={...legacy,...coreColorDelta(legacy)};
 assert.equal(converted.edgeContrast,'off');
 assert.deepEqual(coreColorGaps(converted),[.4,-.2]);
 const changed={...legacy,...coreColorDelta(legacy,{edgeSaturationGap:0})};
 assert.deepEqual(coreColorGaps(changed),[0,-.2]);
 const stroke={...converted,edgeContrast:'outer-stroke',edgeContrastStrength:.1};
 assert.deepEqual(coreColorGaps(stroke),[.4,-.2]);
 assert.ok(validUiEmission(stroke));
 assert.deepEqual(coreColorGaps({edgeContrast:'edge-gap',edgeContrastStrength:0}),[0,0]);
});

test('edge contrast doubles its width independently of text effects',()=>{
 assert.equal(AC_CONTRAST_THICKNESS.max,2*AC_EDGE_THICKNESS.max);
 assert.ok(validUiEmission({...DEFAULT_UI_EMISSION,edgeContrastThickness:6}));
 assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,edgeContrastThickness:6.05}),false);
 assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,edgeThickness:6}),false);
});

test('B/W black-only and no-glow choices are independently preserved in AC settings',()=>{
 for(const neutralEdgesOnly of [false,true])for(const neutralBlackOnly of [false,true])for(const neutralNoGlow of [false,true]){
  const settings={...DEFAULT_UI_EMISSION,enabled:true,neutralEdgesOnly,neutralBlackOnly,neutralNoGlow,bwCutoff:.17};
  assert.ok(validUiEmission(settings));
  const saved=imageV2Palette({uiEmission:settings}).uiEmission;
  assert.equal(saved.neutralBlackOnly,neutralBlackOnly);assert.equal(saved.neutralNoGlow,neutralNoGlow);assert.equal(saved.neutralEdgesOnly,neutralEdgesOnly);
  assert.equal(acBlackOnly(saved),neutralBlackOnly);
 }
 for(const key of ['neutralBlackOnly','neutralNoGlow'])assert.equal(validUiEmission({...DEFAULT_UI_EMISSION,[key]:1}),false);
});

test('black-only B/W detection preserves bright low-chroma ink while retaining the darkness cutoff',()=>{
 const nearWhite=[1,220/255,220/255],gray=[.5,.49,.48],dark=[30/255,0,0];
 for(const source of [nearWhite,gray]){
  const peak=Math.max(...source);
  assert.deepEqual(uiVisibleColorSource(source,true,.17,false),[peak,peak,peak]);
  assert.deepEqual(uiVisibleColorSource(source,true,.17,true),source);
 }
 assert.deepEqual(uiVisibleColorSource(dark,true,.17,true),[dark[0],dark[0],dark[0]]);
 assert.deepEqual(uiVisibleColorSource(dark,true,0,true),dark);
 assert.deepEqual(uiVisibleColorSource(nearWhite,true,1,true),nearWhite);
 assert.equal(acBlackOnly({neutralBlackOnly:true}),true);
 assert.equal(acBlackOnly({neutralEdgesOnly:true,neutralBlackOnly:true}),true);
});


test('multi-carrier AC readback distinguishes mixed primitive and structured values',()=>{
 assert.deepEqual(selectedValueState([4,4]),{value:4,mixed:false});
 assert.deepEqual(selectedValueState([4,7]),{value:4,mixed:true});
 assert.deepEqual(selectedValueState([false,false]),{value:false,mixed:false});
 assert.deepEqual(selectedValueState([false,true]),{value:false,mixed:true});
 assert.deepEqual(selectedValueState([{mode:'independent',level:.5},{mode:'independent',level:.5}]),{value:{mode:'independent',level:.5},mixed:false});
 assert.deepEqual(selectedValueState([{mode:'independent',level:.5},{mode:'coupled'}]),{value:{mode:'independent',level:.5},mixed:true});
});
