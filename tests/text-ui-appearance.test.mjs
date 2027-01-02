import {automaticSurfaceAlpha,paintLeafTuning,editPaintTuning} from '../src/scene/imageV2Settings.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyWorld,addStructure,validateWorld} from '../src/core/model.ts';
import {readPaint,writePaint,paintPreview} from '../src/core/appearance.ts';
import {textStyle,textBorderStyle,updateUIAppearance,nativeACTextPaint,nativeDocumentTextPaint} from '../src/ui/appearance.ts';
import {DEFAULT_UI_EMISSION,resolveACGlow} from '../src/properties/uiEmission.ts';
import {visualProperties} from '../src/properties/visual.ts';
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
 const uiEmission={...DEFAULT_UI_EMISSION,enabled:true},palette={version:2,mode:'text',colors:['#ff0000'],dominantColor:'#006600',uiEmission};
 const rule={enabled:true,manual:[],acChannels:['glyphGlow','border','borderGlow'],imageV2:{uiEmission}};
 const paint={color:'#abcdef',glow:0,palette};
 updateUIAppearance({text:paint,imageColors:{default:rule}});
 const windowGlow=properties.get('--visual-text-border-shadow');
 assert.match(windowGlow,/color-mix/);
 assert.equal(attributes.get('data-spatial-auto-window-contour-glow'),true);
 assert.equal(properties.get('--visual-button-border-shadow'),'var(--omnium-custom-shadow,0 0 0 transparent)');
 updateUIAppearance({text:{...paint,palette:{...palette,glowProfiles:{borderGlow:{...resolveACGlow(palette.uiEmission.glow),stops:4,spread:20}}}},imageColors:{default:rule}});
 assert.notEqual(properties.get('--visual-text-border-shadow'),windowGlow);
 // Clipping uses the existing native CSS shadow, not a second GPU layer.
 const both={...rule,acChannels:[...rule.acChannels,'buttonBorder','buttonBorderGlow']};
 const clipProfile={...resolveACGlow(palette.uiEmission.glow),stops:4,spread:120};
 const withClip=(clipInterior,clipInteriorMode)=>({...paint,palette:{...palette,glowProfiles:{borderGlow:{...clipProfile,clipInterior,clipInteriorMode}}}});
 updateUIAppearance({text:withClip(false),imageColors:{default:both}});
 const nativeShadow=properties.get('--visual-text-border-shadow'),buttonShadow=properties.get('--visual-button-border-shadow');
 assert.equal(attributes.get('data-spatial-auto-window-contour-glow'),true);
 updateUIAppearance({text:withClip(true),imageColors:{default:both}});
 assert.equal(attributes.get('data-spatial-auto-window-contour-glow'),false);
 assert.equal(attributes.get('data-spatial-auto-button-contour-glow'),true);
 assert.equal(properties.get('--visual-text-border-shadow'),nativeShadow);
 assert.equal(properties.get('--visual-button-border-shadow'),buttonShadow);
 assert.match(nativeShadow,/color-mix/);
 updateUIAppearance({text:withClip(true,'spatial'),imageColors:{default:both}});
 assert.equal(attributes.get('data-spatial-auto-window-contour-glow'),true);
 assert.equal(attributes.get('data-spatial-auto-button-contour-glow'),true);
 updateUIAppearance({text:withClip(false),imageColors:{default:both}});
 assert.equal(attributes.get('data-spatial-auto-window-contour-glow'),true);
 updateUIAppearance({text:paint,imageColors:{default:{...rule,acChannels:['glyphGlow','border']}}});
 assert.equal(properties.get('--visual-text-border-shadow'),'var(--omnium-custom-shadow,0 0 0 transparent)');
 assert.equal(attributes.get('data-spatial-auto-window-contour-glow'),false);
 assert.equal(textStyle({color:'#204060',brightness:0,opacity:0,translucency:1}).color,'#204060ff');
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
 assert.equal(mapped.color,'#ff0000');assert.equal(mapped.glowColor,raw.glowColor);
 const mappedGlow=nativeACTextPaint(paint,rule,{...palette,motifMapping:true,motifChannels:['textGlow']});
 assert.equal(mappedGlow.color,raw.color);assert.equal(mappedGlow.glowColor,'#ff0000');
 const noGlow=nativeACTextPaint(paint,rule,{...palette,uiEmission:{...settings,glow:{textEmissionEnabled:false}}});
 assert.equal(noGlow.glow,0);
 const manual=nativeACTextPaint(paint,{...rule,manual:['text','textGlow']},palette);
 assert.equal(manual.color,'#abcdef');assert.equal(manual.glowColor,'#123456');assert.equal(manual.glow,0);
});

test('native document math shapes use resolved AC paint without overriding manual fill or glow',()=>{
 const uiEmission={enabled:true,backgroundMode:'global',backgroundBrightness:1,backgroundOffset:0,fillGain:1,fillOffset:0,emissionFloor:0,brightnessInheritance:0,paleAmount:0,saturation:1};
 const palette={version:2,mode:'text',colors:['#ff0000'],dominantColor:'#006600',uiEmission};
 const paint={color:'#abcdef',glowColor:'#123456',glow:.2};
 const auto=nativeDocumentTextPaint({...paint,palette});
 assert.equal(auto.color,'#006600');assert.equal(auto.glowColor,'#00ff00');assert.ok(auto.glow>0);
 const manualFill=nativeDocumentTextPaint({...paint,fieldPalette:palette});
 assert.equal(manualFill.color,paint.color);assert.equal(manualFill.glowColor,auto.glowColor);
 const manualGlow=nativeDocumentTextPaint({...paint,palette,fixedGlow:true});
 assert.equal(manualGlow.glowColor,paint.glowColor);assert.equal(manualGlow.glow,paint.glow);
 const disabled=nativeDocumentTextPaint({...paint,inactiveFieldPalette:palette});
 assert.equal(disabled.color,paint.color);assert.equal(disabled.glowColor,paint.glowColor);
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

test('native AC background Auto uses the same fixed input as its manual picker',()=>{
 const uiEmission={...DEFAULT_UI_EMISSION,enabled:true};
 const rule={enabled:true,manual:[],imageV2:{uiEmission}};
 const palette={version:2,mode:'text',colors:['#ff0000'],dominantColor:'#006600',uiEmission,motifMapping:true,motifChannels:['background']};
 const preview={channel:'background',source:'motif'};
 const local={color:'#123456',brightness:-.3,transparency:.25,saturation:.15};
 const withMaterial=local=>({...palette,inkFilters:{shared:{},components:{background:{local}}}});
 const paint={color:'#abcdef'};
 const automatic=nativeACTextPaint(paint,rule,withMaterial({...local,backgroundAutoColor:true}),'text',preview);
 const manual=nativeACTextPaint(paint,rule,withMaterial({...local,color:palette.dominantColor}),'text',preview);
 assert.equal(automatic.color,manual.color);
 assert.equal(automatic.opacity,manual.opacity);
 assert.notEqual(automatic.color,nativeACTextPaint(paint,rule,withMaterial(local),'text',preview).color);
});
