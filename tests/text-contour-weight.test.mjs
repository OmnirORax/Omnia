import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {rasterDocumentGlyphMask,measureGlyphRun,configureGlyphMaterials} from '../src/text/documentGpuGlow.ts';
import {createDocumentContour,documentContourBoldWeight,documentContourGeometry,createDocumentColorComposite} from '../src/text/documentColorComposite.ts';
import {createDocumentPaintSession} from '../src/text/paintSession.ts';
import {documentFontScale,fontSizeScale} from '../src/properties/visual.ts';
import {acInkMaterial} from '../src/properties/acSourceInk.ts';
import {connectedGlyphRegions} from '../src/text/glyphRegionContrast.ts';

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

test('table border geometry enters the shared document glyph coverage mask',()=>{
 const rectangles=[];
 const context={scale(){},fillRect(...rect){rectangles.push(rect);}};
 const canvas={getContext:()=>context};
 const layout={x:2,y:3,width:40,height:20,runs:[],shapes:[{elements:[],x:7,y:9,width:1,height:12}]};
 assert.deepEqual(rasterDocumentGlyphMask(canvas,layout,2),[]);
 assert.deepEqual(rectangles,[[5,6,1,12]]);
 assert.equal(canvas.width,80);assert.equal(canvas.height,40);
});

test('SVG matrix fence paths rasterize into the shared AC coverage mask',()=>{
 const calls=[];
 const context={scale(){},save(){},restore(){},setTransform(...matrix){calls.push({type:'transform',matrix});},
  fill(path){calls.push({type:'fill',path:path.value,color:this.fillStyle});}};
 const canvas={getContext:()=>context};
 const owner={};
 const previous=globalThis.Path2D;
 globalThis.Path2D=class{constructor(value){this.value=value;}};
 try{
  const layout={x:4,y:6,width:80,height:50,runs:[],vectors:[{
   owner,d:'M0 0 L2 0 L2 20 Z',a:1,b:0,c:0,dY:1,e:12,f:18,x:12,y:18,width:2,height:20,
  }]};
  assert.deepEqual(rasterDocumentGlyphMask(canvas,layout,2),[]);
  assert.deepEqual(calls,[
   {type:'transform',matrix:[2,0,0,2,16,24]},
   {type:'fill',path:'M0 0 L2 0 L2 20 Z',color:'#f00'},
  ]);
 }finally{if(previous===undefined)delete globalThis.Path2D;else globalThis.Path2D=previous;}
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


test('minimal contrast activates independently and takes precedence when both toggles are on',()=>{
 const {material,uniforms:u}=createDocumentColorComposite(null,null,null);
 try{
  for(const [original,minimal] of [[false,false],[true,false],[false,true],[true,true]]){
   const ink={...acInkMaterial(),edgeSaturationGap:.41,edgeSaturationGapConditional:original,adaptiveContrastRestore:minimal};
   const palette={version:2,mode:'text',colors:['#ffffff'],paintTuning:{'ordinary:text':{brightness:1,transparency:0,material:ink}}};
   configureGlyphMaterials(u,palette,'text');
   assert.equal(u.acCoreSaturationConditional.value,original||minimal);
   assert.equal(u.acRegionRestore.value,minimal);
   assert.equal(u.acCoreOffsets.value.x,minimal?0:.41);
  }
 }finally{material.dispose();}
});

test('adaptive contrast applies one boundary-derived offset to the complete connected glyph',async()=>{
 const shader=await readFile(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 const gpu=await readFile(new URL('../src/text/documentGpuGlow.ts',import.meta.url),'utf8');
 assert.match(shader,/applyRegionContrast\(ink,fill\.rgb,preserveBW,geometry\)/);
 assert.match(shader,/applyRegionContrast\(inkDisplay,fill\.rgb,preserveBW,geometry\)/);
 assert.match(shader,/sampleEmission\(outside,exteriorUV,emissionMass\)/);
 assert.match(shader,/if\(abs\(candidate\)>abs\(delta\)\)delta=candidate/);
 assert.match(shader,/if\(candidate!=0\.0\)failed\+\+/);
 assert.match(shader,/encodeRegionDelta\(failed>0&&float\(failed\)>=float\(count\)\*acRegionThreshold\?delta:0\.0\)/);
 assert.match(gpu,/u\.acRegionRestore\.value\|\|u\.acCoreOffsets\.value\.x!==0/);
 assert.match(shader,/acRegionRestore\|\|acCoreOffsets\.x!=0\.0/);
 assert.match(gpu,/u\.acRegionThreshold\.value=tuning\.adaptiveContrastThreshold\?\?\.5/);
 assert.match(shader,/hsv\.yz=offsetEdgeSV\(hsv\.yz,ds\)/);
 assert.match(gpu,/regionContrast\?\?=createGlyphRegionContrast/);
 assert.match(gpu,/regionContrast\?\.dispose\(\);regionContrast=undefined/);
});

test('text color limits configure the ink independently of emission',()=>{
 const {material,uniforms:u}=createDocumentColorComposite(null,null,null);
 try{
  const ink={...acInkMaterial(),textColorLimit:{enabled:true,saturation:.6,brightness:.8}};
  const palette={version:2,mode:'text',colors:['#ffffff'],paintTuning:{'ordinary:text':{brightness:1,transparency:0,material:ink}}};
  u.acGlowColorLimit.value.set(.9,.7);
  configureGlyphMaterials(u,palette,'text');
  assert.deepEqual(u.acTextColorLimit.value.toArray(),[.6,.8]);
  assert.deepEqual(u.acGlowColorLimit.value.toArray(),[.9,.7]);
  configureGlyphMaterials(u,palette,'text',false);
  assert.deepEqual(u.acTextColorLimit.value.toArray(),[-1,1]);
 }finally{material.dispose();}
});

test('magic-wand glyph selection retains the whole island and only true exterior contacts',()=>{
 const width=9,height=5,mask=Uint8Array.from([
  0,0,0,0,0,0,0,0,0,
  0,1,1,1,0,0,1,0,0,
  0,1,1,1,0,0,0,1,0,
  0,1,1,1,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
 ]);
 const {labels,ranges,boundaries}=connectedGlyphRegions(mask,width,height);
 assert.equal(ranges.length,4);
 assert.equal(labels[2*width+2],labels[width+1]);
 assert.equal(labels[width+6],labels[2*width+7]);
 assert.notEqual(labels[width+1],labels[width+6]);
 assert.equal(labels[0],0);
 assert.deepEqual(ranges,[0,12,12,8]);
 for(let i=0;i<boundaries.length;i+=2){
  const [inside,outside]=boundaries.slice(i,i+2);
  assert.equal(mask[inside],1);assert.equal(mask[outside],0);
  assert.equal(Math.abs(inside%width-outside%width)+Math.abs(Math.floor(inside/width)-Math.floor(outside/width)),1);
 }
});

test('Text Edge uses the base glyph mask and a proportional shader radius, without a second contour mask',async()=>{
 const gpu=await readFile(new URL('../src/text/documentGpuGlow.ts',import.meta.url),'utf8');
 const shader=await readFile(new URL('../src/text/documentColorComposite.ts',import.meta.url),'utf8');
 const ui=await readFile(new URL('../src/ui/spatialUiGlyphs.ts',import.meta.url),'utf8');
 assert.match(shader,/edgeShapeNeighbors\(geometry,edgeRadius,textShapeCoverage,0\)/);
 assert.doesNotMatch(shader,/acTextEdgeStencil/);
 assert.match(shader,/edgeShapeNeighbors\(geometry,edgeRadius,textShapeCoverage,0\)/);
 assert.match(shader,/textEdgeInk\(textEdgeSource\)/);
 assert.match(shader,/inkDisplay=mix\(inkDisplay,edgeDisplay,textEdgeCoverage\*acTextEdgeTuning\.y\)/);
 assert.doesNotMatch(shader,/textContourInk|acSeparateContour|acContourCore/);
 assert.doesNotMatch(gpu,/alternateContour|acSeparateContour|acContourCore/);
 assert.match(gpu,/u\.acTextEdgeRadius\.value=edge\?edgeWidth\*textFontScale\*pixelRatio:0/);
 assert.match(gpu,/contourMask\.bake\(mask,contourWidth,pixelRatio,!u\.clipWindowGlow\.value\)/);
 assert.match(gpu,/documentFontScale\(parseFloat\(getComputedStyle\(frameHost\)\.fontSize\)\)/);
 assert.match(ui,/surface\.render\(ratio,ac,field\.baseRevision,width,acContrastThickness\(emission\),documentFontScale\(paint\.fontSize\?\?FONT_SIZE\.initial\)\)/);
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

test('authored bold thickens native glyph coverage while global UI ink stays separate',()=>{
 const style={textTransform:'none',fontVariantCaps:'normal',fontFeatureSettings:'normal',fontVariationSettings:'normal',
  webkitTextStrokeWidth:'1.12px',getPropertyValue:key=>key==='--document-run-bold-weight'?'normal':'1',
  fontWeight:'400',fontSize:'16px',fontStyle:'normal',fontFamily:'sample',direction:'ltr',fontKerning:'auto',letterSpacing:'normal',wordSpacing:'normal'};
 const rect={left:0,top:0,width:20,height:16};
 const bold=measureGlyphRun({},'abcd',rect,style,0,0,true);
 const zero={...style,fontSize:'17px',webkitTextStrokeWidth:'0px',getPropertyValue:key=>key==='--document-run-bold-weight'?'normal':'0'};
 const plain={...zero,getPropertyValue:()=>''};
 const element={};
 assert.deepEqual(measureGlyphRun(element,'abcd',rect,zero,0,0,true),measureGlyphRun(element,'abcd',rect,plain,0,0,true));
 const ui=measureGlyphRun({},'abcd',rect,{...style,getPropertyValue:()=>'',webkitTextStrokeWidth:'0px'},0,0,true,8);
 const strokes=[];
 const context={scale(){},measureText:()=>({width:20,fontBoundingBoxAscent:12}),fillText(){},
  strokeText(){strokes.push([this.strokeStyle,this.lineWidth,this.globalAlpha]);}};
 rasterDocumentGlyphMask({getContext:()=>context},{x:0,y:0,width:40,height:20,runs:[bold,ui]},1);
 assert.deepEqual(strokes[0],['#f00',1.12,1]);
 assert.equal(strokes[1][0],'#00f');
 assert.equal(bold.width,ui.width);
});
