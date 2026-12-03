import test from 'node:test';
import assert from 'node:assert/strict';
import {emboldenStrokeEm,textContourScale,MAX_TEXT_CONTOUR_SCALE} from '../src/properties/embolden.ts';
import {rasterDocumentGlyphMask} from '../src/text/documentGpuGlow.ts';
import {createDocumentContour} from '../src/text/documentColorComposite.ts';

test('contours follow native weight and additional bold strength with stable heading proportions',()=>{
 assert.equal(textContourScale(400),1);
 assert.equal(textContourScale(700),1.75);
 let previous=textContourScale(700);
 for(const amount of [1,3,6,10]){
  const stroke=emboldenStrokeEm(amount),scale=textContourScale(700,stroke*16,16);
  assert.ok(scale>previous);previous=scale;
  assert.equal(scale,textContourScale(700,stroke*32,32));
 }
 assert.equal(textContourScale(1000,100),MAX_TEXT_CONTOUR_SCALE);
});

test('mixed glyph masks carry run weights while preserving shaping, stroke and alpha for glow',()=>{
 const draws=[];
 const ctx={scale(){},measureText:()=>({width:20,fontBoundingBoxAscent:12}),
  fillText(text,x,y){draws.push({text,x,y,color:this.fillStyle,font:this.font});},
  strokeText(text){draws.push({text,stroke:this.lineWidth,color:this.strokeStyle});}};
 const canvas={getContext:()=>ctx};
 const normal={element:{},first:true,stroke:0,contourScale:1,text:'plain',font:'400 16px serif',x:0,y:0,width:20,height:16,direction:'ltr',kerning:'auto',letterSpacing:'0px',wordSpacing:'0px'};
 const bold={...normal,first:false,stroke:1,contourScale:2,text:'bold',font:'700 16px serif',x:20};
 const layout={x:0,y:0,width:100,height:20,runs:[normal,bold]};
 assert.deepEqual(rasterDocumentGlyphMask(canvas,layout,2),[0]);
 assert.deepEqual(draws.map(d=>d.color),['rgb(85 255 255)','rgb(170 255 255)','rgb(170 255 255)']);
 assert.equal(draws[1].font,bold.font);assert.equal(draws[2].stroke,1);
 assert.equal(canvas.width,200);assert.equal(canvas.height,40);

});

test('cached erosion uses the original weight mask in both passes and restores renderer state',()=>{
 const original={},calls=[];
 const renderer={getRenderTarget:()=>original,setRenderTarget(target){this.target=target;},render(mesh){
  const {uniforms,fragmentShader}=mesh.material;
  calls.push({weights:uniforms.weights.value,horizontal:uniforms.horizontal.value,shader:fragmentShader});
 }};
 const contour=createDocumentContour(renderer),mask={image:{width:50,height:25}};
 try{
  contour.bake(mask,2);
  assert.deepEqual(calls.map(c=>[c.weights,c.horizontal]),[[mask,true],[mask,false]]);
  const expression=calls[0].shader.match(/float weightedRadius=([^;]+);/)[1]
   .replace('textureLod(weights,vUv,0.0).r','red');
  const radius=new Function('radius','red','clamp',`return ${expression}`);
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  assert.equal(radius(2,1/3,clamp),2);
  assert.equal(radius(2,2/3,clamp),4);
  assert.equal(radius(3,2/3,clamp),6);
  assert.equal(renderer.target,original);
 }finally{contour.dispose();}
});
