import test from 'node:test';import assert from 'node:assert/strict';
import {createAutoColors,configureImageV2,configureImageColorRule,ruleAuto,setAutoColorChannel} from '../src/scene/autoColors.ts';
import {imageColorCombo,imageTextPalette,dominantSceneColor,comboPalette,matchedImageColors} from '../src/scene/colorCombo.ts';
import {colorHue,paletteRGB} from '../src/scene/palette.ts';
import {validPaletteSettings,validTextPalette} from '../src/properties/textPalette.ts';
import {validImageV2Settings} from '../src/scene/imageV2Settings.ts';
import {createStore} from '../src/core/store.ts';import {readPaint,writePaint,paintPreview} from '../src/core/appearance.ts';import {validateWorld,addStructure} from '../src/core/model.ts';
import {DEFAULT_UI_EMISSION} from '../src/properties/uiEmission.ts';
import {renderedTextPaint} from '../src/properties/visual.ts';
const sample=[];for(let i=0;i<700;i++)sample.push(20,40,180,255);for(let i=0;i<150;i++)sample.push(255,130,30,255);for(let i=0;i<150;i++)sample.push(160,40,220,255);const pixels=new Uint8ClampedArray(sample);
function fixture(sample=async()=>pixels){const store=createStore({getItem:()=>null,setItem(){}}),errors=[];let calls=0;const controller=createAutoColors({read:()=>store.world,change:edit=>store.change(edit),sample:async id=>{calls++;return sample(id);},error:error=>errors.push(error)});store.subscribe(controller.update);return {store,controller,errors,calls:()=>calls};}
test('auto follows image changes, preserves manual channels/strengths and can restore automatic colors',async()=>{const f=fixture(),{store,controller}=f;
 store.change(world=>configureImageV2(world,undefined,{},true));await controller.settle();assert.equal(f.calls(),1);const glow=readPaint(store.world,'text').glow;
 store.change(world=>writePaint(world,'text',[],{color:'#abcdef'}));await controller.settle();store.change(world=>{world.scene.image='new-image';});await controller.settle();assert.equal(f.calls(),2);assert.equal(readPaint(store.world,'text').color,'#abcdef');assert.equal(readPaint(store.world,'text').glow,glow);
 store.change(world=>configureImageV2(world,undefined,{},true));await controller.settle();assert.notEqual(readPaint(store.world,'text').color,'#abcdef');assert.equal(f.calls(),2);validateWorld(JSON.parse(JSON.stringify(store.world)));controller.dispose();});
test('turning auto off discards pending analysis and never overwrites colors',async()=>{let done;const f=fixture(()=>new Promise(resolve=>done=resolve));f.store.change(world=>configureImageV2(world,undefined,{},true));await new Promise(resolve=>setImmediate(resolve));f.store.change(world=>configureImageV2(world,undefined,{},false));const before=f.store.world;done(pixels);await f.controller.settle();assert.equal(f.store.world,before);f.controller.dispose();});
test('selected image rules affect their node only and preserve unrelated settings',async()=>{const f=fixture();let origin,other;f.store.change(world=>{origin=addStructure(world,[0,0,0],1).origin;other=addStructure(world,[8,0,0],2).origin;configureImageV2(world,origin,{},true);});const before=readPaint(f.store.world,'nodes',other);await f.controller.settle();assert.deepEqual(readPaint(f.store.world,'nodes',other),before);assert.notEqual(readPaint(f.store.world,'nodeText',origin).color,readPaint(f.store.world,'text').color);f.controller.dispose();});

test('manual hover previews do not mark the authored rule as overridden',()=>{const store=createStore({getItem:()=>null,setItem(){}});store.change(world=>configureImageV2(world,undefined,{},true));const preview=paintPreview(store.world,'text',[],{color:'#123456'});assert.deepEqual(store.world.appearance.imageColors.default.manual,[]);assert.deepEqual(preview.appearance.imageColors.default.manual,['text']);});
test('each pale stop remains linked to its glow without forcing glow saturation',async()=>{
 const {extractScenePalette}=await import('../src/scene/palette.ts');const palette=imageTextPalette(extractScenePalette(pixels));assert.ok(palette.length>=1);
 for(const stop of palette){const ink=paletteRGB(stop.text),glow=paletteRGB(stop.textGlow);assert.equal(Math.max(...ink),255);assert.ok(Math.max(...glow)<=255);for(let i=0;i<3;i++)assert.ok(Math.abs(ink[i]-(255*.75+glow[i]*.25))<=1);}
});
test('limited motifs preserve rare vivid accents and meaningful bright neutrals',()=>{
 const source=[];for(const [count,rgb]of [[880,[15,70,220]],[70,[235,235,235]],[45,[240,120,25]],[5,[20,240,20]]])for(let i=0;i<count;i++)source.push(...rgb,255);
 const combo=imageColorCombo(new Uint8ClampedArray(source));assert.ok(combo.textPalette.length>=2);assert.ok(combo.textPalette.includes('#ffffff'));assert.ok(combo.textPalette.some(c=>{const rgb=paletteRGB(c);return rgb[1]>rgb[0]&&rgb[1]>rgb[2];}));assert.ok(combo.textWeights[0]<.5,'attention ranking is independent of majority coverage');assert.ok(combo.textWeights.every(w=>w>0&&w<=1));
});
function scene(parts){return new Uint8ClampedArray(parts.flatMap(([count,rgb])=>Array.from({length:count},()=>[...rgb,255]).flat()));}
test('saturated red details define a dark motif instead of amplifying blue-grey scenery',()=>{
 const combo=imageColorCombo(scene([[850,[40,45,55]],[100,[10,10,10]],[50,[255,0,0]]]));assert.equal(combo.textGlow,'#ff0000');assert.ok(!combo.textPalette.some(c=>{const rgb=paletteRGB(c);return rgb[2]>rgb[0];}));assert.ok(combo.textWeights[0]<.5);
});
test('small vivid green lighting can define a motif over broad muted warm and cool tints',()=>{
 const combo=imageColorCombo(scene([[550,[130,110,110]],[360,[80,100,110]],[60,[240,240,240]],[30,[0,255,90]]]));assert.ok(combo.textPalette.includes('#ffffff'));const rgb=paletteRGB(combo.textGlow);assert.equal(rgb[1],255);assert.equal(rgb[0],0);assert.ok(rgb[2]<150);
});
test('equally recurring multicolor regions remain motif members',()=>{
 const colors=[[150,0,255],[255,0,180],[0,200,255]],width=60,height=30,pixels=new Uint8ClampedArray(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++)pixels.set([...colors[(Math.floor(x/5)+Math.floor(y/5))%3],255],(y*width+x)*4);
 const combo=imageColorCombo({pixels,width,height});assert.equal(combo.textPalette.length,3);assert.ok(combo.textWeights.every(w=>Math.abs(w-1/3)<.01));
});
test('motif complexity admits a fourth rare vivid accent but does not amplify a weak tint',()=>{
 const colors=scene([[400,[255,40,40]],[350,[30,80,255]],[248,[255,190,20]],[2,[20,255,100]]]),rare=imageColorCombo(colors);assert.ok(rare.textPalette.some(c=>{const [r,g,b]=paletteRGB(c);return g>r*2&&g>b;}));assert.ok(rare.textWeights[0]<.01);
 const weak=imageColorCombo(scene([[400,[255,40,40]],[350,[30,80,255]],[248,[255,190,20]],[2,[100,110,100]]]));assert.ok(!weak.textPalette.some(c=>{const [r,g,b]=paletteRGB(c);return g>r&&g>b;}));
});
test('black is restored for a cyan/white motif with dark forms and a bright backdrop',async()=>{
 const {matchedImageColors}=await import('../src/scene/colorCombo.ts'),input=scene([[450,[15,12,24]],[450,[210,225,240]],[100,[0,210,255]]]),combo=matchedImageColors(imageColorCombo(input),{ink:'color'});assert.ok(combo.textPalette.includes('#000000'));assert.ok(combo.textPalette.includes('#000000'));assert.ok(combo.textPalette.includes('#ffffff'));assert.equal(combo.textStrength,.25);const p={mode:'text',colors:combo.textPalette,weights:combo.textWeights,ink:'color',strength:combo.textStrength};
 const f=fixture(async()=>input);f.store.change(w=>configureImageV2(w,undefined,{},true));await f.controller.settle();assert.ok(readPaint(f.store.world,'text').palette.colors.includes('#000000'));validateWorld(JSON.parse(JSON.stringify(f.store.world)));f.controller.dispose();
});
test('warm sparks remain a visible saturated motif alongside a dominant blue scene',async()=>{
 const {matchedImageColors}=await import('../src/scene/colorCombo.ts'),source=imageColorCombo(scene([[850,[15,35,150]],[100,[255,180,80]],[50,[245,245,245]]]));for(const match of ['motif','light','dark']){const combo=matchedImageColors(source,{match,ink:'color'}),warm=combo.textPalette.findIndex(c=>{const [r,g,b]=paletteRGB(c);return r>g&&g>b&&r-b>120;});assert.ok(warm>=0);assert.ok(combo.textWeights[warm]>.1);const rgb=paletteRGB(combo.textPalette[warm]);assert.ok((Math.max(...rgb)-Math.min(...rgb))/255>.65);}
});
test('dark green foliage is retained beside vivid sky instead of losing to brightness alone',async()=>{
 const {matchedImageColors}=await import('../src/scene/colorCombo.ts'),source=imageColorCombo(scene([[700,[15,95,240]],[150,[35,90,15]],[150,[220,220,210]]]));const combo=matchedImageColors(source,{ink:'color',pattern:'generated',seed:42}),green=combo.textPalette.findIndex(c=>{const [r,g,b]=paletteRGB(c);return g>r&&g>b;});assert.ok(green>=0);assert.ok(combo.textWeights[green]>.1);
});

test('Pale amount changes fill while keeping the same resolved image-pixel glow palette',()=>{
 const source=imageColorCombo(scene([[900,[80,102,140]],[100,[110,20,28]]]));
 const settings={ink:'pale',distribution:'pixels',saturation:1.5};
 const plain=imageTextPalette(source.source,{...settings,paleAmount:0});
 const pale=imageTextPalette(source.source,{...settings,paleAmount:.99});
 assert.deepEqual(plain.map(entry=>entry.textGlow),pale.map(entry=>entry.textGlow));
 assert.notDeepEqual(plain.map(entry=>entry.text),pale.map(entry=>entry.text));
});

test('Images V2 preserves its field settings across disable and re-enable',async()=>{
 const {store,controller,errors}=fixture();
 store.change(world=>{
  configureImageV2(world,undefined,{paleAmount:.6,absolutePixelSaturation:.4,pixelContourTuning:{width:1.75}},true);
  writePaint(world,'text',[],{glowColor:'#123456'});
 });
 await controller.settle();
 const v2=readPaint(store.world,'text');
 assert.equal(v2.palette.version,2);
 assert.equal(v2.palette.paleAmount,.6);
 assert.equal(v2.palette.absolutePixelSaturation,.4);
 assert.equal(v2.palette.pixelContourTuning.width,1.75);
 const candidate=paintPreview(store.world,'text',[],{palette:{...v2.palette,pixelContourTuning:{width:.5}}});
 assert.equal(readPaint(candidate,'text').palette.pixelContourTuning.width,.5);
 assert.equal(readPaint(store.world,'text').palette.pixelContourTuning.width,1.75);

 assert.equal(v2.fixedGlow,true);
 assert.equal(v2.glowColor,'#123456');
 for(const key of ['centerImagePixels','pixelContrast','pixelVariationMode'])assert.equal(v2.palette[key],undefined);
 validateWorld(JSON.parse(JSON.stringify(store.world)));
 store.change(world=>configureImageV2(world,undefined,{},false));
 await controller.settle();
 assert.equal(readPaint(store.world,'text').palette,undefined);
 store.change(world=>configureImageV2(world,undefined,{},true));
 await controller.settle();
 assert.equal(readPaint(store.world,'text').palette.paleAmount,.6);
 assert.equal(readPaint(store.world,'text').palette.pixelContourTuning.width,1.75);
 assert.equal(readPaint(store.world,'text').fixedGlow,undefined);
 store.change(world=>configureImageV2(world,undefined,{centerImagePixels:true,motifFit:true,motifCopies:'uniform',motifTuning:{pitch:80}}));
 await controller.settle();
 const fitted=readPaint(store.world,'text').palette;
 assert.equal(fitted.centerImagePixels,true);
 assert.equal(fitted.motifFit,true);
 assert.equal(fitted.motifCopies,'uniform');
 assert.deepEqual(fitted.motifTuning,{pitch:80});
 assert.equal(store.world.appearance.imageColors.default.palette,undefined);
 store.change(world=>configureImageV2(world,undefined,{glowTechnique:'gaussian'}));
 await controller.settle();
 const gaussian=readPaint(store.world,'text');
 assert.equal(gaussian.fieldGlowTechnique,'gaussian');
 assert.deepEqual(gaussian.palette,fitted);
 store.change(world=>configureImageV2(world,undefined,{glowTechnique:'mipmap'}));
 await controller.settle();
 assert.equal(readPaint(store.world,'text').fieldGlowTechnique,'mipmap');
 assert.deepEqual(readPaint(store.world,'text').palette,fitted);
 store.change(world=>configureImageV2(world,undefined,{blackWhiteFlood:false}));
 await controller.settle();
 assert.equal(readPaint(store.world,'text').palette.pixelEndpointFlood,false);
 assert.equal(readPaint(store.world,'text').palette.version,2);
 store.change(world=>configureImageV2(world,undefined,{blackWhiteFlood:true}));
 await controller.settle();
 assert.equal(readPaint(store.world,'text').palette.pixelEndpointFlood,true);
 validateWorld(JSON.parse(JSON.stringify(store.world)));
 store.change(world=>configureImageV2(world,undefined,{},false));
 await controller.settle();
 assert.equal(readPaint(store.world,'text').palette,undefined);
 assert.deepEqual(errors,[]);
 controller.dispose();
});

test('V2 never recolors nodes or authored glow and preserves manual text through image changes',async()=>{
 const {store,controller,errors}=fixture();let origin;
 store.change(world=>{
  origin=addStructure(world,[0,0,0],1).origin;
  writePaint(world,'nodeDefaults',[],{color:'#112233',glowColor:'#445566'});
  writePaint(world,'text',[],{glowColor:'#abcdef',glowSpread:12.5});
  configureImageV2(world,undefined,{},true);
 });
 const nodes=readPaint(store.world,'nodeDefaults'),node=readPaint(store.world,'nodes',origin);
 await controller.settle();
 assert.deepEqual(readPaint(store.world,'nodeDefaults'),nodes);
 assert.deepEqual(readPaint(store.world,'nodes',origin),node);
 assert.equal(readPaint(store.world,'text').glowColor,'#abcdef');
 store.change(world=>writePaint(world,'text',[],{color:'#987654'}));
 store.change(world=>{world.scene.image='next';});await controller.settle();
 assert.equal(readPaint(store.world,'text').color,'#987654');
 assert.equal(readPaint(store.world,'text').palette,undefined);
 store.change(world=>configureImageV2(world,undefined,{},true));await controller.settle();
 assert.equal(readPaint(store.world,'text').palette.version,2);
 assert.equal(readPaint(store.world,'text').glowSpread,12.5);
 assert.deepEqual(errors,[]);controller.dispose();
});

test('a retired rule cannot apply an in-flight V2 analysis or restart it',async()=>{
 let finish;const {store,controller,calls}=fixture(()=>new Promise(resolve=>{finish=resolve;}));
 store.change(world=>configureImageV2(world,undefined,{},true));
 await new Promise(resolve=>setImmediate(resolve));
 store.change(world=>{world.appearance.imageColors.default={enabled:true,manual:[],palette:{distribution:'image',included:['#ff0000']}};});
 const before=JSON.stringify(store.world);finish(pixels);await controller.settle();
 assert.equal(JSON.stringify(store.world),before);assert.equal(calls(),1);
 store.change(world=>{world.scene.image='another';});await controller.settle();
 assert.equal(calls(),1);controller.dispose();
});

test('appearance channels select paint sources independently without replacing authored paint or resampling',async()=>{
 const {store,controller,calls}=fixture();
 const {setAutoColorChannel,ruleAuto}=await import('../src/scene/autoColors.ts');
 store.change(world=>{
  writePaint(world,'text',[],{color:'#123456',glowColor:'#654321'});
  configureImageV2(world,undefined,{},true);
 });
 await controller.settle();
 const stored=store.world.appearance.text.palette;
 assert.notEqual(readPaint(store.world,'text').color,'#123456');
 store.change(world=>setAutoColorChannel(world,undefined,'text',false));
 assert.equal(readPaint(store.world,'text').color,'#123456');
 assert.deepEqual(readPaint(store.world,'text').fieldPalette,stored);
 assert.equal(ruleAuto(store.world.appearance.imageColors.default,'textGlow'),true);
 store.change(world=>{
  setAutoColorChannel(world,undefined,'textGlow',false);
  setAutoColorChannel(world,undefined,'border',false);
 });
 assert.equal(readPaint(store.world,'text').fixedGlow,true);
 assert.equal(readPaint(store.world,'text').glowColor,'#654321');

 store.change(world=>writePaint(world,'background',[],{color:'#335577'}));
 assert.equal(ruleAuto(store.world.appearance.imageColors.default,'background'),false);
 assert.equal(readPaint(store.world,'background').color,'#335577');
 assert.equal(ruleAuto(store.world.appearance.imageColors.default,'button'),true);
 store.change(world=>setAutoColorChannel(world,undefined,'text',true));
 assert.equal(ruleAuto(store.world.appearance.imageColors.default,'textGlow'),false);
 store.change(world=>configureImageV2(world,undefined,{},false));
 await controller.settle();
 assert.deepEqual(store.world.appearance.text.palette,stored);
 assert.equal(readPaint(store.world,'text').color,'#123456');
 assert.equal(calls(),1);
 validateWorld(JSON.parse(JSON.stringify(store.world)));
 controller.dispose();
});


test('selective document contrast is opt-in and retains the legacy Pale setting on reversal',async()=>{
 const {store,controller,calls}=fixture();
 store.change(world=>configureImageV2(world,undefined,{paleAmount:.5},true));await controller.settle();
 assert.equal(readPaint(store.world,'text').palette.selectiveContrast,undefined);
 store.change(world=>configureImageV2(world,undefined,{selectiveContrast:true,selectiveContrastRatio:4.5,selectiveShadow:.7}));await controller.settle();
 const active=readPaint(store.world,'text').palette;
 assert.equal(active.selectiveContrast,true);assert.equal(active.selectiveContrastRatio,4.5);assert.equal(active.paleAmount,.5);assert.equal(active.selectiveShadow,.7);
 store.change(world=>configureImageV2(world,undefined,{paleAmount:0,selectiveShadow:0}));await controller.settle();
 assert.equal(readPaint(store.world,'text').palette.paleAmount,0);
 assert.equal(readPaint(store.world,'text').palette.selectiveShadow,0);
 store.change(world=>configureImageV2(world,undefined,{paleAmount:.5}));await controller.settle();
 validateWorld(JSON.parse(JSON.stringify(store.world)));
 store.change(world=>configureImageV2(world,undefined,{selectiveContrast:false}));await controller.settle();
 const reversed=readPaint(store.world,'text').palette;
 assert.equal(reversed.selectiveContrast,false);assert.equal(reversed.selectiveContrastRatio,4.5);assert.equal(reversed.paleAmount,.5);
 assert.equal(calls(),1);controller.dispose();
 assert.equal(validImageV2Settings({selectiveContrast:true,selectiveContrastRatio:7}),true);
 assert.equal(validImageV2Settings({selectiveContrast:true,selectiveContrastRatio:8}),false);
 assert.equal(validPaletteSettings({selectiveContrastRatio:NaN}),false);
 assert.equal(validPaletteSettings({selectiveShadow:1.1}),false);
 assert.equal(validImageV2Settings({absolutePixelSaturation:2}),true);
 assert.equal(validPaletteSettings({absolutePixelSaturation:2.01}),false);
});

test('Image Pixels diagnostics survive validation and remain independent',async()=>{
 const {store,controller}=fixture();
 const switches={glowAboveFill:true,diagnosticContrast:false,diagnosticContour:false,diagnosticClassification:false,diagnosticLinear:true,diagnosticNative:true};
 store.change(world=>configureImageV2(world,undefined,switches,true));
 await controller.settle();
 const palette=readPaint(store.world,'text').palette;
 for(const [key,value] of Object.entries(switches))assert.equal(palette[key],value);
 validateWorld(JSON.parse(JSON.stringify(store.world)));
 store.change(world=>configureImageV2(world,undefined,{diagnosticContour:true}));
 await controller.settle();
 const next=readPaint(store.world,'text').palette;
 assert.equal(next.diagnosticContour,true);
 for(const key of ['glowAboveFill','diagnosticContrast','diagnosticClassification','diagnosticLinear','diagnosticNative'])assert.equal(next[key],switches[key]);
 controller.dispose();
});

test('native fallback uses actual dominant occupation rather than the first attention-ranked motif',()=>{
 const raw=[];for(const [count,rgb] of [[850,[40,45,55]],[100,[10,10,10]],[50,[255,0,0]]])for(let i=0;i<count;i++)raw.push(...rgb,255);
 const source=imageColorCombo(new Uint8ClampedArray(raw)),dominant=dominantSceneColor(source.source);
 assert.equal(source.textGlow,'#ff0000');assert.notEqual(dominant,source.textGlow);
 for(const inverseOccupation of [false,true]){
  const settings={inverseOccupation},palette=comboPalette(matchedImageColors(source,settings),settings);
  assert.ok(validTextPalette(palette));assert.equal(palette.dominantColor,dominant);
  assert.equal(renderedTextPaint({palette},false).color,dominant);
  assert.equal(renderedTextPaint({palette},false).glowColor,dominant);
  assert.equal(renderedTextPaint({palette,fixedGlow:true,glowColor:'#123456'}).glowColor,'#123456');
 }
});
test('AC and motif channel selections survive mode switches and disabled master toggles',()=>{
 const store=createStore({getItem:()=>null,setItem(){}}),rule=()=>store.world.appearance.imageColors.default;
 store.change(w=>configureImageV2(w,undefined,{},true));
 store.change(w=>setAutoColorChannel(w,undefined,'text',false));
 store.change(w=>configureImageColorRule(w,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true}},true,true));
 assert.equal(ruleAuto(rule(),'text'),true);
 store.change(w=>setAutoColorChannel(w,undefined,'border',false));
 store.change(w=>configureImageColorRule(w,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:false}},false,true));
 assert.equal(rule().enabled,false);assert.equal(ruleAuto(rule(),'text'),false);assert.equal(ruleAuto(rule(),'border'),false);
 store.change(w=>configureImageColorRule(w,undefined,{},true,true));
 assert.equal(ruleAuto(rule(),'text'),false);assert.equal(ruleAuto(rule(),'border'),true);
 store.change(w=>configureImageColorRule(w,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true}},true,true));
 assert.equal(ruleAuto(rule(),'text'),true);assert.equal(ruleAuto(rule(),'border'),false);
 validateWorld(JSON.parse(JSON.stringify(store.world)));
});
