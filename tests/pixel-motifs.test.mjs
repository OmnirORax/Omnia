import test from 'node:test';
import assert from 'node:assert/strict';
import {PALETTE_FAMILIES} from '../src/scene/palette.ts';
import {comboPalette,imageColorCombo,matchedImageColors,imageTextPalette,acImageTextPalette,motifCandidates,cropColorSettings} from '../src/scene/colorCombo.ts';
import {validPaletteSettings,validTextPalette} from '../src/properties/textPalette.ts';
import {acquireImagePixelInk} from '../src/properties/imagePixelInk.ts';
import {emptyWorld} from '../src/core/model.ts';
import {configureImageV2,createAutoColors} from '../src/scene/autoColors.ts';
import {readPaint} from '../src/core/appearance.ts';
import {buildPixelMotifs} from '../src/scene/pixelMotifs.ts';
import {encodeMotifInk,layoutMotifField,packMotifCopies} from '../src/scene/motifMapper.ts';
import {rasterTextCarrier} from '../src/text/visibleTextCenter.ts';

const width=24,height=12;
function sample(){
 const pixels=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const green=x>=2&&x<=4&&y>=2&&y<=4||x>=15&&x<=17&&y>=7&&y<=8;
  const blue=x>=6&&x<=7&&y>=2&&y<=4;
  pixels.set(green?[0,200,0,255]:blue?[0,60,250,255]:[250,0,0,255],(y*width+x)*4);
 }
 return {pixels,width,height};
}
const settings={repeatMotifs:true,motifOverrides:{h0:false,h3:true,h5:true}};
const family=id=>PALETTE_FAMILIES.indexOf(id);

test('neighboring accents stay in one unscaled source patch and distant shapes stay separate',()=>{
 const combo=imageColorCombo(sample());
 const motifs=matchedImageColors(combo,settings,'scene-a').textPixelMotifs;
 assert.equal(motifs.patches.length,2);
 assert.deepEqual(motifs.patches.map(patch=>patch.source),[[1/width,1/height,8/width,5/height],[14/width,6/height,5/width,4/height]]);
 assert.equal(motifs.owners[family('h0')],-1);
 assert.notEqual(motifs.owners[family('h3')],motifs.owners[family('h5')]);
 assert.ok(motifs.size[0]<1&&motifs.size[1]<1);
 const next=matchedImageColors(combo,{...settings,scale:.5,paleAmount:.99},'scene-a');
 assert.equal(next.textPixelMotifs,motifs,'scale and Pale reuse the extracted layout');
});

test('center on text uses one extent for the selected shapes inside the picked crop',()=>{
 const combo=imageColorCombo(sample()),centered={...settings,centerImagePixels:true,repeatMotifs:false,motifTuning:{limit:0}};
 const motifs=matchedImageColors(combo,centered,'scene-a').textPixelMotifs;
 assert.equal(motifs.patches.length,1);
 assert.deepEqual(motifs.patches[0].source,[2/width,2/height,16/width,7/height]);
 const rect=[.3,.2,.4,.5],picked={...centered,motifCrop:{image:'scene-a',rect}};
 const [x,y,w,h]=matchedImageColors(combo,picked,'scene-a').textPixelMotifs.patches[0].source;
 assert.ok(x>=rect[0]&&y>=rect[1]&&x+w<=rect[0]+rect[2]&&y+h<=rect[1]+rect[3]);
 assert.equal(validPaletteSettings({centerImagePixels:'true'}),false);
 assert.equal(validTextPalette(comboPalette(matchedImageColors(combo,centered,'scene-a'),centered)),true);
});

test('removing a swatch moves the source midpoint even when the surviving pixels reach the same edges',()=>{
 const red=[255,0,0,255],green=[0,255,0,255],blue=[0,0,255,255];
 const combo=imageColorCombo({width:8,height:1,pixels:new Uint8ClampedArray([...green,...green,...green,...red,...blue,...blue,...blue,...green])});
 const centered=(includeBlue,rect)=>matchedImageColors(combo,{
  ...settings,repeatMotifs:false,centerImagePixels:true,motifOverrides:{...settings.motifOverrides,h5:includeBlue},
  motifCrop:rect?{image:'scene-a',rect}:undefined,
 },'scene-a').textPixelMotifs;
 const center=({size,patches:[patch]})=>patch.source[0]+size[0]/2-patch.x;
 const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-10,`${actual} should match ${expected}`);
 const original=centered(true),remaining=centered(false);
 assert.deepEqual(original.patches[0].source,remaining.patches[0].source);
 close(center(original),28.5/56);
 close(center(remaining),.375);
 const crop=[.125,0,.75,1];
 close(center(centered(true,crop)),.5125);
 close(center(centered(false,crop)),.25);
});

test('a lasso keeps only the selected source region and is specific to its image',()=>{
 const combo=imageColorCombo(sample());
 const polygon=[[.5,.5],[.85,.5],[.85,.92],[.5,.92]];
 const centered={...settings,repeatMotifs:false,centerImagePixels:true,motifCrop:{image:'scene-a',rect:[.5,.5,.35,.42],polygon}};
 const resolved=matchedImageColors(combo,centered,'scene-a');
 assert.deepEqual(resolved.textPixelMotifs.polygon,polygon);
 assert.ok(resolved.textPixelMotifs.patches[0].source[0]>=.5);
 assert.equal(resolved.textPixelMotifs.fill,undefined,'there is no replacement map for disabled families');
 assert.equal(matchedImageColors(combo,centered,'scene-b').textPixelMotifs.polygon,undefined);
 assert.ok(validTextPalette(comboPalette(resolved,centered)));
 assert.equal(validPaletteSettings({...centered,motifCopies:'random'}),false);
});

test('crop auto swatches select the foreground independently of the underlying Image Pixels swatches',()=>{
 const combo=imageColorCombo(sample());
 const configured={...settings,repeatMotifs:false,centerImagePixels:true,motifTuning:{limit:0},
  motifOverrides:{h0:false,h3:false,h5:true},motifCrop:{image:'scene-a',rect:[0,0,1,1],swatches:['h0','h3']}};
 const resolve=settings=>comboPalette(matchedImageColors(combo,settings,'scene-a'),settings);
 const first=resolve(configured);
 assert.deepEqual(first.pixelSources,acImageTextPalette(combo.source).map(c=>c.source));
 assert.deepEqual(new Set(first.pixelMotifs.inkPalette.pixelSources),new Set(['#fa0000','#00c800']));
 assert.equal(first.pixelMotifs.owners[family('h5')],-1);
 assert.ok(first.pixelMotifs.owners[family('h0')]>=0&&first.pixelMotifs.owners[family('h3')]>=0);
 assert.ok(validTextPalette(JSON.parse(JSON.stringify(first))));
 const next=resolve({...configured,motifOverrides:{h0:true,h3:true,h5:false}});
 assert.deepEqual(next.pixelSources,first.pixelSources);
 assert.deepEqual(next.pixelMotifs,first.pixelMotifs,'the same colors may be enabled in both layers');
 const other=matchedImageColors(combo,configured,'scene-b');
 assert.equal(other.textPixelMotifs.inkPalette,undefined);
 assert.equal(validPaletteSettings({...configured,motifCrop:{...configured.motifCrop,swatches:['h0','h0']}}),false);
});

test('adaptive and uniform copies keep a ring motif intact and leave its hole protected',()=>{
 const primary={source:[0,0,1,1],x:.5,y:.5},layout={size:[2,2],patches:[primary]};
 const ring=(x,y)=>{const radius=Math.hypot(x-.5,y-.5);return radius>=.3&&radius<.48;};
 for(const mode of ['adaptive','uniform']){
  const packed=packMotifCopies(layout,ring,mode),copies=packed.patches.slice(1);
  assert.equal(packed.patches[0],primary);
  assert.ok(copies.length>0&&copies.length<=7);
  if(mode==='uniform')assert.equal(new Set(copies.map(copy=>copy.scale)).size,1);
  for(const copy of copies){
   assert.equal(copy.source,primary.source);
   assert.ok(copy.scale<1&&copy.x+copy.scale<=2&&copy.y+copy.scale<=2);
   for(let j=0;j<64;j++)for(let i=0;i<64;i++){
    const x=(i+.5)/32,y=(j+.5)/32;
    if(Math.hypot(x-1,y-1)>=.28)continue;
    const u=(x-copy.x)/copy.scale,v=(y-copy.y)/copy.scale;
    assert.ok(!ring(u,v),'copy ink must not enter the protected hole');
   }
  }
 }
});

test('copy tuning controls placement count, spacing, fidelity and uniform scale',()=>{
 const layout={size:[2,2],patches:[{source:[0,0,1,1],x:.5,y:.5}]};
 const ring=(x,y)=>{const radius=Math.hypot(x-.5,y-.5);return radius>=.3&&radius<.48;};
 const copies=(mode,tuning)=>packMotifCopies(layout,ring,mode,tuning).patches.slice(1);
 assert.equal(copies('adaptive',{limit:1}).length,1);
 assert.equal(copies('adaptive',{limit:0}).length,0);
 assert.ok(copies('adaptive',{spacing:50}).length<copies('adaptive',{spacing:0}).length);
 assert.ok(copies('adaptive',{detail:0}).length>copies('adaptive',{detail:100}).length);
 const uniform=copies('uniform',{uniform:30,limit:2});
 assert.equal(uniform.length,2);
 assert.ok(uniform.every(patch=>patch.scale===.3));
});

test('whole carrier only fits copies on occupied regions of the shared text bounds',()=>{
 const primary={source:[0,0,1,1],x:.5,y:.5};
 const layout={size:[2,2],patches:[primary]};
 const ring=(x,y)=>{const radius=Math.hypot(x-.5,y-.5);return radius>=.3&&radius<.48;};
 const motif={...layout,inkMask:encodeMotifInk(layout,ring)};
 const bounds={left:0,top:0,right:1,bottom:1},strip={...bounds,bottom:.25};
 const carrier=(regions,scale=1,extent='finite')=>layoutMotifField(motif,{
  screen:rasterTextCarrier(bounds,regions),mode:'adaptive',tuning:{spacing:0},scale,extent,
 });
 const unrestricted=packMotifCopies(layout,ring,'adaptive',{spacing:0});
 const restricted=carrier([strip]);
 assert.ok(restricted.patches.length>1);
 assert.ok(unrestricted.patches.some(patch=>patch.y>=.5&&patch!==primary));
 assert.ok(restricted.patches.slice(1).every(patch=>patch.y+patch.scale<=.5));
 assert.deepEqual(carrier([]).patches,[primary]);
 assert.ok(carrier([bounds],.5,'xy').patches.length>1,'repeating aligns all grid cells');
});

test('proportional fit leaves open space for copies of a dense wide crop',()=>{
 const primary={source:[0,0,.8,.08],x:0,y:0};
 const layout={size:[.8,.08],patches:[primary]};
 const motif={...layout,inkMask:encodeMotifInk(layout,()=>true)};
 const options={mode:'adaptive',tuning:{spacing:0},scale:1,extent:'finite'};
 const centered=layoutMotifField(motif,options);
 assert.deepEqual(centered.patches,[primary],'legacy centering still fills both axes');
 // A square text field over a 2:1 image uses twice as many normalized source
 // units on y as x, preserving equal screen size per source pixel.
 const fitted=layoutMotifField(motif,{...options,aspect:.5});
 assert.deepEqual(fitted.size,[.8,1.6]);
 assert.equal(fitted.patches[0].y+primary.source[3]/2,.8);
 assert.ok(fitted.patches.length>1);
 assert.ok(fitted.patches.slice(1).every(patch=>patch.y+patch.scale*.08<=.76||patch.y>=.84));
});

test('the motif lookup preserves enabled pixels and gives adjacent colors the removed pixels',()=>{
 const combo=matchedImageColors(imageColorCombo(sample()),settings,'scene-a'),palette=comboPalette(combo,settings);
 const ink=acquireImagePixelInk(palette);
 try{
  const {width,data}=ink.texture.image;
  const texel=(row,hue)=>[...data.slice((row*width+hue)*4,(row*width+hue)*4+4)];
  assert.equal(texel(0,0)[3],255);
  assert.equal(texel(2,0)[3],0);
  assert.deepEqual(texel(2,120).slice(0,3),[0,255,0]);
  const blue=texel(2,225);assert.ok(blue[2]>blue[1]&&blue[2]>blue[0]&&blue[3]===255);
  const selected=texel(4,family('h3'));assert.deepEqual(selected,[0,255,0,255]);
  const lookup=(x,y)=>data[6*width*4+y*palette.pixelMotifs.fill.width+x];
  assert.equal(lookup(1,3),family('h3'),'removed red beside green takes green');
  assert.equal(lookup(8,3),family('h5'),'the same removed red beside blue takes blue');
 }finally{ink.release();}
});

test('projection keeps surviving cells fixed and stretches inside a crop from its own accents',()=>{
 const red=family('h0'),green=family('h3'),blue=family('h5');
 const owners=PALETTE_FAMILIES.map(id=>id==='h3'?0:id==='h5'?1:-1);
 const spatial={width:2,height:5,cells:Uint8Array.of(green,red,red,red,red,green,red,red,blue,blue),families:PALETTE_FAMILIES};
 const projected=buildPixelMotifs(spatial,owners).fill;
 assert.equal(projected.families[0],String(green));
 assert.equal(projected.families[8],String(blue));
 assert.equal(projected.families[6],String(blue),'the gap is closer to blue along this tall image');
 const cropped=buildPixelMotifs(spatial,owners,'scene-a',[0,0,1,.75]);
 assert.ok([...cropped.fill.families].every(id=>id===String(green)));
});

test('a single surviving accent fills the whole motif and manual crops are specific to an image',()=>{
 const combo=imageColorCombo(sample());
 const solo={...settings,motifOverrides:{...settings.motifOverrides,h5:false}};
 assert.equal(matchedImageColors(combo,solo,'scene-a').textPixelMotifs.patches.length,2);
 const colored=matchedImageColors(combo,{...solo,ink:'color'},'scene-a').textPixelMotifs;
 assert.ok([...colored.fill.families].every(id=>id===String(family('h3'))));
 const rect=[.3,.4,.15,.2],manual={...settings,motifCrop:{image:'scene-a',rect}};
 const result=matchedImageColors(combo,manual,'scene-a').textPixelMotifs;
 assert.deepEqual(result.size,rect.slice(2));
 assert.deepEqual(result.patches,[{source:rect,x:0,y:0}]);
 assert.equal(matchedImageColors(combo,manual,'scene-b').textPixelMotifs.patches.length,2);
 assert.equal(validPaletteSettings({...manual,motifCrop:{image:'scene-a',rect:[.9,.2,.3,.1]}}),false);
});

test('automatic colors apply and persist the bounded layout through the normal text paint path',async()=>{
 const world=emptyWorld(),controller=createAutoColors({read:()=>world,change:edit=>edit(world),sample:async()=>sample(),error:error=>{throw error;}});
 try{
  configureImageV2(world,undefined,settings,true);controller.update();await controller.settle();
  const paint=readPaint(world,'text'),restored=JSON.parse(JSON.stringify(paint.palette));
  assert.equal(restored.pixelMotifs.patches.length,2);
  assert.ok(validTextPalette(restored));
  configureImageV2(world,undefined,{repeatMotifs:false});controller.update();await controller.settle();
  assert.equal(readPaint(world,'text').palette.pixelMotifs,undefined);
 }finally{controller.dispose();}
});

test('pattern layout and palette share the selected family order for both base and crop',()=>{
 const combo=imageColorCombo(sample());
 const config={...settings,motifMapping:true,autoMotifColor:false,inverseOccupation:true,motifCrop:{image:'scene-a',rect:[0,0,1,1],swatches:['h0','h3']}};
 for(const options of [config,{...config,centerImagePixels:true},{...config,motifCrop:undefined}]){
  const next=matchedImageColors(combo,options,'scene-a');
  const base=acImageTextPalette(combo.source,options);
  assert.deepEqual(next.textPixelSources,base.map(c=>c.source));
  assert.deepEqual(next.textWeights,base.map(c=>c.weight));
  const selected=options.motifCrop?cropColorSettings(options,options.motifCrop.swatches):options;
  const members=motifCandidates(combo.source,selected).filter(c=>c.enabled);
  assert.deepEqual(next.textPixelMotifs.owners,PALETTE_FAMILIES.map(id=>members.findIndex(c=>c.id===id)));
  if(options.motifCrop){
   const crop=imageTextPalette(combo.source,selected);
   assert.deepEqual(next.textPixelMotifs.inkPalette.pixelSources,crop.map(c=>c.source));
   assert.deepEqual(next.textPixelMotifs.inkPalette.weights,crop.map(c=>c.weight));
  }
 }
});

test('excluded neutral swatches remain absent from geometry even when the render palette falls back',()=>{
 const combo=imageColorCombo({width:2,height:1,pixels:new Uint8ClampedArray([0,0,0,255,255,255,255,255])});
 const options={excludeNeutralMotifs:true,motifMapping:true,repeatMotifs:true,centerImagePixels:true};
 const next=matchedImageColors(combo,options,'gray');
 assert.ok(next.textPalette.length);
 assert.ok(next.textPixelMotifs.owners.every(id=>id===-1));
 assert.equal(comboPalette(next,options).motifMapping,false);
});

test('layout extraction reuses resolved geometry across crop swatch order and appearance edits',()=>{
 const combo=imageColorCombo(sample());
 const config={...settings,centerImagePixels:true,repeatMotifs:false,motifTuning:{limit:0,pitch:90},motifCrop:{image:'scene-a',rect:[0,0,1,1],swatches:['h0','h3']}};
 const first=matchedImageColors(combo,config,'scene-a').textPixelMotifs;
 const reordered=matchedImageColors(combo,{...config,paleAmount:.7,motifTuning:{...config.motifTuning,pitch:70},motifCrop:{...config.motifCrop,swatches:['h3','h0']}},'scene-a').textPixelMotifs;
 assert.equal(reordered.patches,first.patches,'identical resolved geometry should reuse the extracted layout');
 assert.deepEqual(reordered.owners,first.owners);
 const changed=matchedImageColors(combo,{...config,motifCrop:{...config.motifCrop,rect:[0,0,.4,.4]}},'scene-a').textPixelMotifs;
 assert.notEqual(changed.patches,first.patches,'a changed crop must still extract new geometry');
 const repeated={...config,centerImagePixels:false,repeatMotifs:true};
 const a=matchedImageColors(combo,repeated,'scene-a').textPixelMotifs;
 const b=matchedImageColors(combo,{...repeated,motifCrop:{...repeated.motifCrop,swatches:['h3','h0']}},'scene-a').textPixelMotifs;
 assert.equal(a.patches,b.patches);
});
