import {automaticSurfaceAlpha,paintLeafTuning,editPaintTuning} from '../src/scene/imageV2Settings.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyWorld,addStructure,validateWorld} from '../src/core/model.ts';
import {readPaint,writePaint,paintPreview} from '../src/core/appearance.ts';
import {textStyle,textBorderStyle,updateUIAppearance,nativeACTextPaint} from '../src/ui/appearance.ts';
import {visualProperties} from '../src/properties/visual.ts';
import {acInkMaterial} from '../src/properties/acSourceInk.ts';
import {DEFAULT_AC_GLOW} from '../src/properties/uiEmission.ts';
import * as THREE from 'three';
import {emitterNeutralFilter} from '../src/text/uiEmissionFilter.ts';
import {readFile} from 'node:fs/promises';
import {TARGETS,sharedUIDecoration} from '../src/composer/runtime/appearance/registry.ts';

test('old text channels and background glow retire on import without changing node body or fill settings',()=>{
 const world=emptyWorld(),node=addStructure(world,[0,0,0],1);node.opacity=.4;node.brightness=2;
 world.appearance.text={color:'#204060',glow:2,brightness:0,brightnessEnabled:true,opacity:0,translucency:1};
 node.textAppearance={color:'#102030',brightness:3,opacity:0,translucency:1};
 world.appearance.background={color:'#112233',translucency:.6,glow:1,glowColor:'#abcdef'};
 validateWorld(world);
 for(const paint of [world.appearance.text,node.textAppearance])for(const key of ['brightness','brightnessEnabled','opacity','translucency'])assert.equal(paint[key],undefined);
 assert.deepEqual(world.appearance.background,{color:'#112233',translucency:.6});assert.equal(node.opacity,.4);assert.equal(node.brightness,2);
 assert.equal(readPaint(world,'nodeText',node.origin).color,'#102030');
 validateWorld(JSON.parse(JSON.stringify(world)));
 for(const patch of [{brightness:.5},{brightnessEnabled:true},{opacity:1},{translucency:0}])assert.throws(()=>writePaint(world,'text',[],patch),/Invalid/);
});
test('text controls own UI decoration capabilities while fills and body channels remain independent',()=>{
 assert.ok(!visualProperties(true).some(p=>['brightness','brightnessEnabled','opacity','translucency'].includes(p.key)));
 assert.ok(!visualProperties(false).some(p=>['glow','glowColor'].includes(p.key)));
 for(const target of TARGETS){
  if(target.binding?.text)assert.ok(!target.properties.some(key=>['brightness','brightnessEnabled','opacity','translucency'].includes(key)),target.id);
  if(sharedUIDecoration(target.binding))assert.ok(!target.properties.some(key=>['glow','glowColor'].includes(key)),target.id);
 }
 const world=emptyWorld(),node=addStructure(world,[0,0,0],1),before=JSON.stringify(world);
 const preview=paintPreview(world,'text',[],{color:'#204060',glowColor:'#00aaff',glow:2,glowSpread:10});
 assert.equal(textBorderStyle(preview.appearance.text).borderColor,'#204060');assert.ok(textBorderStyle(preview.appearance.text).boxShadow.includes('#00aaff'));
 assert.equal(JSON.stringify(world),before);assert.equal(node.color,world.nodes[0].color);
});
test('text and UI decoration switch together even when a legacy background has a different glow',()=>{
 const properties=new Map(),rules=[],attributes=new Map();
 globalThis.document={createElement:()=>({dataset:{},textContent:''}),head:{append:element=>rules.push(element)},documentElement:{style:{setProperty:(key,value)=>properties.set(key,value),removeProperty:key=>properties.delete(key),getPropertyValue:key=>properties.get(key)??''},setAttribute:(key,value)=>attributes.set(key,value),toggleAttribute:(key,value)=>attributes.set(key,value)}};
 const background={color:'#112233',translucency:.5,glow:2,glowColor:'#ff0000'};
 updateUIAppearance({text:{color:'#00aaff',glow:0},background});
 assert.equal(properties.get('--visual-text-border-shadow'),'var(--omnium-custom-shadow,0 0 0 transparent)');
 assert.equal(properties.get('--visual-text-textShadow'),'none');assert.equal(properties.get('--visual-background'),'#11223380');
 updateUIAppearance({text:{color:'#204060',glowColor:'#00aaff',glow:2,glowSpread:10},background});
 assert.ok(properties.get('--visual-text-border-shadow').includes('#00aaff'));assert.equal(properties.get('--visual-text-border-color'),'#204060');
 assert.equal(rules.length,1);assert.ok(rules[0].textContent.includes('!important'));assert.ok(rules[0].textContent.includes('.panel'));assert.ok(rules[0].textContent.includes('input'));
 assert.equal(properties.has('--visual-background-glow'),false);
 assert.equal(textStyle({color:'#204060',brightness:0,opacity:0,translucency:1}).color,'#204060ff');
});

test('native AC Text glow inherits its color and brightness unless Text is independent',()=>{
 const settings={enabled:true,backgroundMode:'global',backgroundBrightness:1,backgroundOffset:0,fillGain:1,fillOffset:0,emissionFloor:0,brightnessInheritance:0,paleAmount:0,saturation:1,glow:{...DEFAULT_AC_GLOW,sourceMode:'rgb',stops:0,uniform:.4}};
 const rule={enabled:true,manual:[],imageV2:{uiEmission:settings}};
 const material={...acInkMaterial(),color:'#ff0000'};
 const brightPalette={version:2,mode:'text',colors:['#00ff00'],dominantColor:'#006600',uiEmission:settings,
  paintTuning:{'ordinary:text':{brightness:1,transparency:0,material}}};
 const dimPalette={...brightPalette,paintTuning:{'ordinary:text':{brightness:.5,transparency:0,material}}};
 const bright=nativeACTextPaint({color:'#abcdef'},rule,brightPalette);
 const dim=nativeACTextPaint({color:'#abcdef'},rule,dimPalette);
 assert.equal(bright.glowColor,bright.color);
 assert.equal(dim.glowColor,bright.glowColor);
 assert.ok(dim.glow<bright.glow,'Text brightness must attenuate its inherited glow');
 const zeroPalette={...brightPalette,paintTuning:{'ordinary:text':{brightness:0,transparency:0,material}}};
 assert.equal(nativeACTextPaint({color:'#abcdef'},rule,zeroPalette).glow,0,'zero Text brightness also suppresses uniform glow');
 const independent=nativeACTextPaint({color:'#abcdef'}, {...rule,manual:['text']},brightPalette);
 assert.notEqual(independent.glowColor,bright.glowColor,'manual Text retains the separate glow source');
});

test('coupled document Text emission uses the full Text material; independent emission keeps its own source',()=>{
 const uniforms={
  acTextGlowCoupled:{value:true},
  acFillMaterial:{value:new THREE.Vector4(1,.1,.35,.07)},
  acFillInk:{value:new THREE.Vector4(.2,.3,.25,2)},
  acEmissionMaterial:{value:new THREE.Vector4(1,0,1,.09)},
  acNeutralBlackOnly:{value:false},acNeutralThreshold:{value:.09},acNeutralNoGlow:{value:false},
 };
 const coupled=emitterNeutralFilter({},uniforms);
 assert.deepEqual(coupled.material.toArray(),[1,.1,.35,.07]);
 assert.deepEqual(coupled.inkMaterial.toArray(),[.2,.3,.25,2]);
 assert.equal(coupled.coupled,true);
 const filtered=emitterNeutralFilter({neutralFilter:{cutoff:.2,blackOnly:true,exclude:true}},uniforms);
 assert.equal(filtered.material.w,.2);assert.equal(filtered.blackOnly,true);assert.equal(filtered.exclude,true);
 uniforms.acTextGlowCoupled.value=false;
 const independent=emitterNeutralFilter({},uniforms);
 assert.deepEqual(independent.material.toArray(),[1,0,1,.09]);
 assert.equal(independent.coupled,false);
});

test('document Text propagation and preview apply hue and saturation offsets from the coupled material',async()=>{
 const propagation=await readFile(new URL('../src/text/uiEmissionPropagation.ts',import.meta.url),'utf8');
 const preview=await readFile(new URL('../src/text/uiEmissionPreview.ts',import.meta.url),'utf8');
 for(const shader of [propagation,preview]){
  assert.match(shader,/acMaterialInkGLSL/);
  assert.match(shader,/filter\.inkMaterial\.toArray\(\)/);
 }
 assert.match(propagation,/textCoupled\?acMaterialInk\(rgb,sourceMaterial,inkMaterial/);
 assert.match(preview,/textCoupled\?acMaterialInk\(ink,sourceMaterial,inkMaterial/);
});

test('native Text glow inherits saturation and hue offsets only while Text is coupled',()=>{
 const settings={enabled:true,backgroundMode:'global',backgroundBrightness:1,backgroundOffset:0,fillGain:1,fillOffset:0,emissionFloor:0,brightnessInheritance:0,paleAmount:0,saturation:1,glow:{...DEFAULT_AC_GLOW,sourceMode:'rgb',stops:0,uniform:.4}};
 const rule={enabled:true,manual:[],imageV2:{uiEmission:settings}};
 const paint={color:'#abcdef'};
 const paletteFor=material=>({version:2,mode:'text',colors:['#00ff00'],dominantColor:'#006600',uiEmission:settings,paintTuning:{'ordinary:text':{brightness:1,transparency:0,material}}});
 const material={...acInkMaterial(),color:'#ff0000'};
 const base=nativeACTextPaint(paint,rule,paletteFor(material));
 const desaturated=nativeACTextPaint(paint,rule,paletteFor({...material,saturation:0}));
 const hueShifted=nativeACTextPaint(paint,rule,paletteFor({...material,edgeHueGap:.25}));
 assert.notEqual(desaturated.glowColor,base.glowColor,'Text saturation must reach inherited glow');
 assert.notEqual(hueShifted.glowColor,base.glowColor,'Text hue offset must reach inherited glow');
 const independentRule={...rule,manual:['text']};
 const independent=nativeACTextPaint(paint,independentRule,paletteFor(material));
 const independentEdited=nativeACTextPaint(paint,independentRule,paletteFor({...material,saturation:0,edgeHueGap:.25}));
 assert.equal(independentEdited.glowColor,independent.glowColor,'independent glow must ignore Text material edits');
});

test('native text fallback follows AC fill and glow independently of motif classification',()=>{
 const settings={enabled:true,backgroundMode:'global',backgroundBrightness:1,backgroundOffset:0,fillGain:1,fillOffset:0,emissionFloor:0,brightnessInheritance:0,paleAmount:0,saturation:1};
 const palette={version:2,mode:'text',colors:['#ff0000'],dominantColor:'#006600',uiEmission:settings};
 const rule={enabled:true,manual:[],imageV2:{uiEmission:settings}};
 const paint={color:'#abcdef',glowColor:'#123456',glow:0, palette};
 const raw=nativeACTextPaint(paint,rule,palette);
 assert.equal(raw.color,'#006600');
 assert.equal(raw.glowColor,'#00ff00');
 assert.ok(raw.glow>0);
 const brighter=nativeACTextPaint(paint,rule,{...palette,uiEmission:{...settings,glow:{stops:4}}});
 assert.ok(brighter.glow>raw.glow);
 const mapped=nativeACTextPaint(paint,rule,{...palette,motifMapping:true,motifChannels:['text']});
 assert.equal(mapped.color,'#ff0000');assert.equal(mapped.glowColor,'#ff0000');
 const mappedGlow=nativeACTextPaint(paint,rule,{...palette,motifMapping:true,motifChannels:['textGlow']});
 assert.equal(mappedGlow.color,raw.color);assert.equal(mappedGlow.glowColor,raw.glowColor);
 const noGlow=nativeACTextPaint(paint,rule,{...palette,uiEmission:{...settings,glow:{textEmissionEnabled:false}}});
 assert.equal(noGlow.glow,0);
 const manual=nativeACTextPaint(paint,{...rule,manual:['text','textGlow']},palette);
 assert.equal(manual.color,'#abcdef');assert.equal(manual.glowColor,'#123456');assert.equal(manual.glow,0);
});

 test('compact preview uses its target emission profile and selected source',()=>{
 const uiEmission={enabled:true,backgroundMode:'global',backgroundBrightness:1,backgroundOffset:0,fillGain:1,fillOffset:0,emissionFloor:0,brightnessInheritance:0,paleAmount:0,saturation:1};
 const palette={version:2,mode:'text',colors:['#ff0000'],dominantColor:'#006600',uiEmission};
 const rule={enabled:true,manual:[],imageV2:{uiEmission}};
 const paint={color:'#abcdef',glow:0,palette};
 const ac=nativeACTextPaint(paint,rule,palette,'text',{channel:'border',source:'ordinary',leaf:'borderGlow'});
 const motif=nativeACTextPaint(paint,rule,palette,'text',{channel:'border',source:'motif',leaf:'borderGlow'});
 assert.equal(ac.color,'#006600');assert.equal(motif.color,'#ff0000');
 assert.equal(ac.glowColor,'#00ff00');assert.equal(motif.glowColor,'#ff0000');
});

test('native AC preview uses independent paint brightness and transparency',()=>{
 const uiEmission={enabled:true,backgroundMode:'global',backgroundBrightness:1,backgroundOffset:0,fillGain:1,fillOffset:0,emissionFloor:0,brightnessInheritance:0,paleAmount:0,saturation:1};
 const palette={version:2,mode:'text',colors:['#ff0000'],dominantColor:'#006600',uiEmission,paintTuning:{'ordinary:background':{brightness:.5,transparency:.25}}};
 const rule={enabled:true,manual:[],imageV2:{uiEmission}};
 const p=nativeACTextPaint({color:'#abcdef'},rule,palette,'text',{channel:'background',source:'ordinary'});
 assert.equal(p.color,'#003300');assert.equal(p.opacity,.75);
 const other=nativeACTextPaint({color:'#abcdef'},rule,palette,'text',{channel:'button',source:'ordinary'});
 assert.equal(other.color,'#006600');assert.equal(other.opacity,1);
});

test('automatic button and window fills own opacity independently of native CSS alpha',()=>{
 for(const nativeAlpha of [.01,.12,.5,1]){
  for(const transparency of [0,.5,1]){
   const tuning={brightness:0,transparency};
   assert.equal(automaticSurfaceAlpha(nativeAlpha,tuning),1-transparency);
  }
 }
 assert.equal(automaticSurfaceAlpha(0,{brightness:1,transparency:0}),0);
});
test('AC brightness only attenuates and old saved gains are compatible',()=>{
 const settings={paintTuning:{'ordinary:background':{brightness:2,transparency:0}}};
 assert.equal(paintLeafTuning(settings,'ordinary','background').brightness,1);
 assert.equal(editPaintTuning(settings,['ordinary:background'],{brightness:0})['ordinary:background'].brightness,0);
 assert.deepEqual(editPaintTuning(settings,['ordinary:background'],{brightness:2}),{});
});


test('checkbox ink uses its own AC and motif brightness and transparency, independent of button and text fills',()=>{
 const uiEmission={enabled:true,backgroundMode:'global',backgroundBrightness:1,backgroundOffset:0,fillGain:1,fillOffset:0,emissionFloor:0,brightnessInheritance:0,paleAmount:0,saturation:1};
 const palette={version:2,mode:'text',colors:['#ff0000'],dominantColor:'#006600',uiEmission,paintTuning:{'ordinary:checkbox':{brightness:1,transparency:0},'ordinary:button':{brightness:.25,transparency:.5},'motif:checkbox':{brightness:.5,transparency:.2}}};
 const paint={color:'#abcdef',palette};
 const rule={enabled:true,manual:[],acChannels:['checkbox','button'],imageV2:{uiEmission}};
 const ac=nativeACTextPaint(paint,rule,palette,'checkbox');
 assert.equal(ac.color,'#006600');assert.equal(ac.opacity,1);
 const button=nativeACTextPaint(paint,rule,palette,'text',{channel:'button',source:'ordinary'});
 assert.notEqual(button.color,ac.color);assert.equal(button.opacity,.5);
 const motif={...palette,motifMapping:true,motifChannels:['checkbox']};
 const mapped=nativeACTextPaint(paint,{...rule,acChannels:['button'],imageV2:{uiEmission,motifMapping:true,motifChannels:['checkbox']}},motif,'checkbox');
 assert.ok(['#7f0000','#800000'].includes(mapped.color));assert.equal(mapped.opacity,.8);
 assert.equal(nativeACTextPaint(paint,{...rule,acChannels:['button']},palette,'checkbox').color,'#abcdef');
});
