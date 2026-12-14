import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {rasterDocumentGlyphMask,measureGlyphRun} from '../src/text/documentGpuGlow.ts';
import {createDocumentContour,documentContourBoldWeight,documentContourGeometry} from '../src/text/documentColorComposite.ts';
import {createDocumentPaintSession} from '../src/text/paintSession.ts';
import {documentFontScale,fontSizeScale} from '../src/properties/visual.ts';
import {acInkMaterial} from '../src/properties/acSourceInk.ts';
import {INK_VALUE_DOFS,validInkFilterDelta,validInkFilterProfiles,resolveInkFilterTuning} from '../src/scene/inkFilterProfiles.ts';

test('glyph masks keep the native fill and additional bold in separate channels',()=>{
 const draws=[],filledDraws=[];
 const painter=log=>({globalAlpha:1,scale(){},measureText:()=>({width:20,fontBoundingBoxAscent:12}),
  fillText(text,x,y){log.push({text,x,y,alpha:this.globalAlpha,font:this.font,color:this.fillStyle});},
  strokeText(text){log.push({text,stroke:this.lineWidth,alpha:this.globalAlpha,color:this.strokeStyle});}});
 const ctx=painter(draws),filled=painter(filledDraws);
 const canvas={getContext:()=>ctx},filledCanvas={getContext:()=>filled};
 const normal={element:{},first:true,stroke:0,contourStroke:.64,strokeOpacity:0,contourBoldWeight:documentContourBoldWeight(400,0),fontSize:16,text:'plain',font:'400 16px serif',x:0,y:0,width:20,height:16,direction:'ltr',kerning:'auto',letterSpacing:'0px',wordSpacing:'0px'};
 const bold={...normal,first:false,contourBoldWeight:documentContourBoldWeight(700,0),text:'bold',font:'700 16px serif',x:20};
 const stronger={...bold,stroke:1.44,strokeOpacity:.4,contourBoldWeight:documentContourBoldWeight(700,.4),text:'stronger',x:40};
 const layout={x:0,y:0,width:100,height:20,runs:[normal,bold,stronger]};
 assert.deepEqual(rasterDocumentGlyphMask(canvas,layout,2,filledCanvas),[0]);
 assert.deepEqual(draws.map(d=>d.text),['plain','bold','bold','stronger','stronger','stronger']);
 assert.deepEqual(draws.map(d=>d.alpha),[1,1,bold.contourBoldWeight,.4,1,stronger.contourBoldWeight]);
 assert.deepEqual(draws.map(d=>d.color),['#f00','#f00','#0f0','#00f','#f00','#0f0']);
 assert.equal(draws[1].font,bold.font);assert.equal(draws[3].stroke,.64);
 assert.deepEqual(filledDraws.map(d=>d.alpha),[1,1,1,1]);
 assert.equal(filledDraws[3].stroke,1.44);
 assert.equal(canvas.width,200);assert.equal(canvas.height,40);

});

test('both contour passes use the same radius and restore renderer state',()=>{
 const original={},calls=[];
 const renderer={getRenderTarget:()=>original,setRenderTarget(target){this.target=target;},render(mesh){
  const {uniforms}=mesh.material;
  calls.push({glyphs:uniforms.glyphs.value,nativeGlyphs:uniforms.nativeGlyphs.value,radius:uniforms.radius.value,boldWidth:uniforms.boldWidth.value,axis:uniforms.axis.value.toArray()});
 }};
 const contour=createDocumentContour(renderer),mask={image:{width:50,height:25}};
 try{
  contour.bake(mask,1,2);
  assert.equal(calls[0].glyphs,mask);
  assert.deepEqual(calls.map(c=>[c.nativeGlyphs,c.boldWidth]),[[mask,1.64],[mask,1.64]]);
  assert.deepEqual(calls.map(c=>[c.axis,c.radius]),[[[1/50,0],1.4],[[0,1/25],1.4]]);
  assert.equal(renderer.target,original);
 }finally{contour.dispose();}
});

test('Text Edge uses the base glyph mask and a proportional shader radius, without a second contour mask',async()=>{
 const gpu=await readFile(new URL('../src/text/documentGpuGlow.ts',import.meta.url),'utf8');
 const shader=await readFile(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 const ui=await readFile(new URL('../src/ui/spatialUiGlyphs.ts',import.meta.url),'utf8');
 assert.match(shader,/edgeShapeBlockInterior\(geometry,edgeRadius,textShapeCoverage,0\)/);
 assert.doesNotMatch(shader,/acTextEdgeStencil/);
 assert.match(shader,/edgeShapeBlockInterior\(geometry,edgeRadius,textShapeCoverage,0\)/);
 assert.match(shader,/textEdgeInk\(textEdgeSource\)/);
 assert.match(shader,/inkDisplay=mix\(inkDisplay,edgeDisplay,textEdgeCoverage\*acTextEdgeTuning\.y\)/);
 assert.doesNotMatch(shader,/textContourInk|acSeparateContour|acContourCore/);
 assert.doesNotMatch(gpu,/alternateContour|acSeparateContour|acContourCore/);
 assert.match(gpu,/u\.acTextEdgeRadius\.value=edge\?edgeWidth\*textFontScale\*pixelRatio:0/);
 assert.match(gpu,/contourMask\.bake\(mask,contourWidth,pixelRatio\)/);
 assert.match(gpu,/documentFontScale\(parseFloat\(getComputedStyle\(frameHost\)\.fontSize\)\)/);
 assert.match(ui,/fontSizeScale\(paint\)/);
 assert.match(gpu,/if\(legacy&&\(/);
 assert.doesNotMatch(gpu,/if\(\(legacy\|\|edge\)&&\(/);
});


test('document paint session invalidates when Text edge DOFs or thickness change',()=>{
 const material={...acInkMaterial(),saturation:.5};
 const contour={brightness:1,transparency:0,contourWidth:2,material};
 const palette={version:2,mode:'text',colors:['#ffffff'],paintTuning:{'ordinary:textContour':contour}};
 const applied=[],session=createDocumentPaintSession(paint=>applied.push(paint));
 const paint={palette,textContour:true};
 assert.equal(session.render(paint),true);
 const changed={...palette,paintTuning:{...palette.paintTuning,'ordinary:textContour':{...contour,contourWidth:3,material:{...material,saturation:.8}}}};
 assert.equal(session.render({...paint,palette:changed}),true);
 assert.equal(applied.length,2);
});


test('base Text Modification exclude B/W also gates Text Edge modifications',async()=>{
 const shader=await readFile(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 assert.match(shader,/if\(!\(\(acTextEdgeExcludeBW\|\|acEdgeExcludeBW\)&&neutral\)\)ink=adjustCoreColor/);
});

test('font-size resolvers expose the actual scale used by Text Edge',()=>{
 assert.equal(fontSizeScale({fontSize:6}),.5);
 assert.equal(fontSizeScale({fontSize:12}),1);
 assert.equal(fontSizeScale({fontSize:24}),2);
 assert.equal(fontSizeScale({fontSize:20})/fontSizeScale({fontSize:10}),2);
 assert.equal(documentFontScale(20)/documentFontScale(10),2);
 assert.equal(documentFontScale(13),1);
 assert.equal(documentFontScale(26),2);
 const legacy=documentContourGeometry(1);
 assert.equal(legacy.radius,.7);
 assert.equal(legacy.boldWidth,.82);
});

test('glyph runs expose their measured CSS font size',()=>{
 const style={textTransform:'none',fontVariantCaps:'normal',fontFeatureSettings:'normal',fontVariationSettings:'normal',
  webkitTextStrokeWidth:'0px',getPropertyValue:()=>'',fontWeight:'400',fontSize:'24px',fontStyle:'normal',fontFamily:'serif',
  direction:'ltr',fontKerning:'auto',letterSpacing:'normal',wordSpacing:'normal'};
 const glyph=measureGlyphRun({},'sample',{left:0,top:0,width:24,height:24},style,0,0,true);
 assert.equal(glyph.fontSize,24);
});


test('Text Edge uses only the scaled one-pixel boundary selection',async()=>{
 const gpu=await readFile(new URL('../src/text/documentGpuGlow.ts',import.meta.url),'utf8');
 const shader=await readFile(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 const ui=await readFile(new URL('../src/scene/uiEmissionControls.ts',import.meta.url),'utf8');
 assert.match(shader,/if\(acTextEdge&&textShapeCoverage>0\.0\)/);
 assert.match(shader,/float edgeShapeBlockInterior\(vec2 uv,vec2 r,float center,int textEffect\)/);
 assert.match(shader,/edgeShapeBlockInterior\(geometry,edgeRadius,textShapeCoverage,0\)/);
 assert.doesNotMatch(shader,/acTextEdgeMethod|textEdgeHorizontalErosion|textEdgeErodedInterior|MAX_TEXT_EDGE_EROSION_STEPS/);
 assert.doesNotMatch(shader,/edgeShapeNeighbors\(geometry,edgeRadius,textShapeCoverage,0\)\.x/);
 assert.doesNotMatch(gpu,/acTextEdgeMethod|acTextEdgeBoldWidth|contourMethod/);
 assert.doesNotMatch(ui,/Boundary selection|Eight-direction sampling|Historical erosion|contourMethod/);
 assert.equal(INK_VALUE_DOFS.contourMethod,undefined);
});

test('retired Text Edge methods remain readable as inert legacy settings',()=>{
 const legacy={shared:{f1:{name:'Old edge method',delta:{contourMethod:'historical-erosion'}}},components:{textContour:{shared:'f1'}}};
 assert.equal(validInkFilterDelta({contourMethod:'eight-direction'}),true);
 assert.equal(validInkFilterDelta({contourMethod:'historical-erosion'}),true);
 assert.equal(validInkFilterDelta({contourMethod:'unknown'}),false);
 assert.equal(validInkFilterProfiles(legacy),true);
 const resolved=resolveInkFilterTuning(legacy,'textContour');
 assert.equal(Object.hasOwn(resolved??{},'contourMethod'),false);
});

test('document Text emission inherits Text color and brightness without a second field or mask',async()=>{
 const source=await readFile(new URL('../src/text/documentGpuGlow.ts',import.meta.url),'utf8');
 const shader=await readFile(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 const propagation=await readFile(new URL('../src/text/uiEmissionPropagation.ts',import.meta.url),'utf8');
 const preview=await readFile(new URL('../src/text/uiEmissionPreview.ts',import.meta.url),'utf8');
 assert.match(source,/const textGlowCoupled=!paint\.textIndependent&&!paint\.fieldPalette&&!paint\.fixedGlow/);
 assert.match(source,/acMaterialDisplayRGB\(\[0,0,0\],textMaterial,1\)/);
 assert.match(source,/emissionFill\.value=textGlowCoupled\?composite\.baseFill\.value/);
 assert.match(propagation,/const mask=u\.mask\.value,coupled=u\.acTextGlowCoupled\.value&&text/);
 assert.match(propagation,/fixed=u\.fixedGlow\.value\|\|\(coupled&&u\.acTextGlowFixedColor\.value\)/);
 assert.match(preview,/const text=acTextEmissionEnabled\(s\),coupled=u\.acTextGlowCoupled\.value&&text/);
 assert.match(preview,/fixed=u\.fixedGlow\.value\|\|\(coupled&&u\.acTextGlowFixedColor\.value\)/);
 assert.match(shader,/if\(fixedGlow\|\|acTextGlowFixedColor\)/);
 assert.match(shader,/if\(acTextGlowCoupled\)light\*=acPaintBrightness/);
});

test('Text Edge can modify existing composited pixels as an alternative to painting a contour',async()=>{
 const gpu=await readFile(new URL('../src/text/documentGpuGlow.ts',import.meta.url),'utf8');
 const shader=await readFile(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 const ui=await readFile(new URL('../src/scene/uiEmissionControls.ts',import.meta.url),'utf8');
 assert.match(shader,/uniform int acMode,acTextEffect,acEdgeContrast,acTextEdgeApplication/);
 assert.match(shader,/offsetTextEdgePixel\(outColor,vec3\(0\.0\),textEdgeSource\)/);
 assert.match(shader,/vec4 offsetTextEdgePixel\(vec4 layer,vec3 reference,vec3 fallbackInk\)/);
 assert.match(shader,/vec2 offsets=acTextEdgeOffsets\*acTextEdgeTuning\.y/);
 assert.match(shader,/vec3 raw=acTextEdgeHasColor\?acTextEdgeColor:fallbackInk/);
 assert.match(shader,/vec3 source=acRawSource\?acSourceInk\(raw,acTextEdgeMaterial,acTextEdgeBlackOnly\):raw/);
 assert.match(shader,/if\(textEdgeCoverage>0\.0&&acTextEdgeApplication==0\)/);
 assert.match(shader,/if\(textEdgeCoverage>0\.0&&acTextEdgeApplication==1\)/);
 assert.match(shader,/outColor=mix\(outColor,corrected,clamp\(textEdgeCoverage,0\.0,1\.0\)\)/);
 assert.match(gpu,/u\.acTextEdgeApplication\.value=tuning\.contourApplication==='offset'\?1:0/);
 assert.match(ui,/checkbox\('Modify existing pixels'/);
});
