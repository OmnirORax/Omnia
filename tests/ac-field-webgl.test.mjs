import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';

const chrome=[process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>p&&existsSync(p));

test('WebGL AC raw and mapped fields emit actual source pixels, including after switching off mapping',{skip:!chrome,timeout:60000},async()=>{
 const folder=mkdtempSync(join(tmpdir(),'omnium-ac-field-'));
 try{
  const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'js',contents:`
   import * as T from 'three';
   import {createWallpaperSampling} from './src/scene/wallpaperSample.ts';
   import {createUiEmissionField,colorFieldTextures} from './src/scene/uiEmissionField.ts';
   import {acquireImagePixelInk} from './src/properties/imagePixelInk.ts';
   import {DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW} from './src/properties/uiEmission.ts';
   import {acSourceInkRGB,acSourceTuning,acInkMaterial} from './src/properties/acSourceInk.ts';
   import {createACGpuPropagation,supportsACGpu} from './src/text/uiEmissionGpuPropagation.ts';
   import {mipmapGlowVertex} from './src/scene/mipmapTextGlow.ts';
   import {acKernel} from './src/scene/uiEmissionPropagationMath.mjs';
   import {acGpuTilePlan,acGpuRoundoffFloor} from './src/scene/uiEmissionGpuMath.mjs';
   import {createDocumentColorComposite} from './src/text/documentColorComposite.ts';
   import {createSpatialGeometryBatch} from './src/text/spatialGeometryBatch.ts';
   import {createACPreview} from './src/text/uiEmissionPreview.ts';
   import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
   import {textSlices} from './src/text/textSlices.ts';
   import {measureGlyphRun,rasterDocumentGlyphMask,configureACSurface,configureGlyphMaterials,configureTextContour} from './src/text/documentGpuGlow.ts';
   import {sceneSlider} from './src/scene/sceneSlider.ts';
   import {field as propertyField} from './src/ui/fields.ts';
   import {parseSpatialInk} from './src/ui/spatialPaintDiscovery.ts';
   try{
    const renderer=new T.WebGLRenderer({antialias:false});
    renderer.debug.onShaderError=(gl,program,vs,fs)=>{throw Error([gl.getProgramInfoLog(program),gl.getShaderInfoLog(vs),gl.getShaderInfoLog(fs)].join(' '));};
    const {uniforms}=createWallpaperSampling();
    const source=new T.DataTexture(new Uint8Array([255,0,0,255,0,255,0,255]),2,1);
    source.needsUpdate=true;uniforms.image.value=source;
    uniforms.imageAspect.value=uniforms.viewportAspect.value=2;
    uniforms.pulseTintLow.value.set(1,1,1);uniforms.imageTintEnabled.value=0;
    uniforms.sceneCorrectionEnabled.value=0;
    const field=createUiEmissionField(renderer,uniforms),target=colorFieldTextures(2,1);
    const frame={mapped:false,pattern:false,debug:false,scale:1,centered:false,layered:false,extent:'finite',pitch:1,fit:false};
    const settings={...DEFAULT_UI_EMISSION,enabled:true};
    const bounds={left:0,top:0,right:1,bottom:1};
    function render(f){field.render(target,settings,f,undefined,2,bounds,undefined,false);}
    function read(index){
     const result=new Uint8Array(8);
     renderer.readRenderTargetPixels(target,0,0,2,1,result,undefined,index);
     return [...result];
    }
    render(frame);const raw=read(0),rawGlow=read(2);
    const ink=acquireImagePixelInk({version:2,mode:'text',colors:['#0000ff'],pixelSources:['#0000ff']});
    render({...frame,mapped:true,ink});const mappedRaw=read(0),mapped=read(2);
    render(frame);const restored=read(0),restoredGlow=read(2);
    // The same attachments can publish independent raw sources without changing
    // backdrop or motif geometry. A material operation must not invalidate them.
    const mappedFrame={...frame,mapped:true,ink};
    const rawRender=()=>field.render(target,settings,mappedFrame,undefined,2,bounds,undefined,false,true);
    rawRender();const untunedOrdinary=read(0),untunedMapped=read(2),untunedBackdrop=read(1);
    settings.fillGain=.36;settings.fillOffset=.08;settings.saturation=.4;settings.bwCutoff=.17;
    rawRender();
    if([read(0),read(1),read(2)].some((v,i)=>v.some((x,j)=>x!==[untunedOrdinary,untunedBackdrop,untunedMapped][i][j])))throw Error('Raw fields changed with material parameters');
    render(mappedFrame);
    const tuning=acSourceTuning(settings);
    for(const [index,original] of [[0,untunedOrdinary],[2,untunedMapped]]){
     const result=read(index);
     for(let pixel=0;pixel<2;pixel++){
      const expected=acSourceInkRGB(original.slice(pixel*4,pixel*4+3).map(v=>v/255),tuning);
      if(expected.some((v,c)=>Math.abs(result[pixel*4+c]-v*255)>2))throw Error('Cached and local source response differ: '+result+' vs '+expected);
     }
    }
    const bitmapMaterial={...acInkMaterial(DEFAULT_UI_EMISSION),saturation:0,paleAmount:.2};
    field.render(target,settings,frame,undefined,2,bounds,undefined,false,false,{material:bitmapMaterial,brightness:.5});
    const bitmapInk=read(0);
    if(bitmapInk.some((v,i)=>Math.abs(v-(i%4===3?255:128))>1))throw Error('Native bitmap material: '+bitmapInk);
    settings.fillGain=1;settings.fillOffset=0;settings.saturation=1;delete settings.bwCutoff;render(frame);
    // Real color-field regression: near-white retains chroma only in black-only mode.
    const detectionSource=new T.DataTexture(new Uint8Array([255,220,220,255,30,0,0,255]),2,1);detectionSource.colorSpace=T.SRGBColorSpace;detectionSource.needsUpdate=true;
    uniforms.image.value=detectionSource;
    settings.bwCutoff=.17;settings.neutralEdgesOnly=false;settings.neutralBlackOnly=false;
    render(frame);const bwInk=read(0);
    settings.neutralBlackOnly=true;render(frame);const blackInk=read(0);
    if(bwInk[0]!==bwInk[1]||bwInk[1]!==bwInk[2]||blackInk[0]-blackInk[1]<20||blackInk[1]!==blackInk[2])throw Error('Black-only bright ink: '+[...bwInk,...blackInk]);
    if(blackInk[4]!==blackInk[5]||blackInk[5]!==blackInk[6]||blackInk.slice(4).some((v,i)=>v!==bwInk[i+4]))throw Error('Black-only dark ink: '+[...bwInk,...blackInk]);
    delete settings.bwCutoff;delete settings.neutralEdgesOnly;delete settings.neutralBlackOnly;
    uniforms.image.value=source;render(frame);detectionSource.dispose();
    // Exercise the real glyph compositor too, not just field publication.
    const mask=new T.DataTexture(new Uint8Array([255,0,0,255,255,0,0,255]),2,1);mask.needsUpdate=true;
    const composite=createDocumentColorComposite(mask,mask,mask),u=composite.uniforms;
    u.baseFill.value=target.textures[0];u.baseContour.value=target.textures[1];
    u.maskBounds.value.set(0,0,2,1);u.surface.value.set(0,0,2,1);u.backdropSize.value.set(2,1);
    u.acMode.value=2;u.acCoreLock.value=true;u.acSharp.value=true;
    const quad=new FullScreenQuad(composite.material),output=new T.WebGLRenderTarget(2,1,{depthBuffer:false});
    renderer.setRenderTarget(output);quad.render(renderer);
    const glyphs=new Uint8Array(8);renderer.readRenderTargetPixels(output,0,0,2,1,glyphs);
    // Recolor only the existing inward ring. The original fill and its alpha remain intact.
    const inset=new T.DataTexture(new Uint8Array([0,0,0,255,255,0,0,255]),2,1);inset.needsUpdate=true;
    const edgeInk=new T.DataTexture(new Uint8Array([0,0,255,255,0,0,255,255]),2,1);edgeInk.needsUpdate=true;
    u.core.value=inset;
    const contourFields=[target.textures[0],target.textures[1],edgeInk],contourSettings={motifMapping:true,motifChannels:['textContour']};
    const drawContour=()=>{renderer.setRenderTarget(output);quad.render(renderer);const bytes=new Uint8Array(8);renderer.readRenderTargetPixels(output,0,0,2,1,bytes);return [...bytes];};
    configureTextContour(u,contourSettings,true,contourFields);
    const recolored=drawContour();
    if(recolored[0]!==0||recolored[1]!==0||recolored[2]!==255||recolored[3]!==glyphs[3]||recolored.slice(4).some((v,i)=>v!==glyphs[i+4]))throw Error('Contour altered interior or coverage: '+recolored);
    // Legacy text-effect restriction must not suppress the new colored inward edge.
    u.acNeutralEdges.value=true;u.acNeutralThreshold.value=.17;
    for(const blackOnly of [false,true]){
     u.acNeutralBlackOnly.value=blackOnly;
     if(drawContour().some((v,i)=>v!==recolored[i]))throw Error('Legacy B/W restriction leaked into independent contour');
    }
    u.acNeutralEdges.value=false;u.acNeutralBlackOnly.value=false;
    // A second radius may share the same glyph geometry but select a different
    // inward coverage. The legacy core still belongs to the old shape effect.
    u.acSeparateContour.value=true;u.acContourCore.value=mask;
    if(drawContour().some((v,i)=>v!==glyphs[i]))throw Error('Independent zero-width contour changed fill');
    u.acContourCore.value=inset;
    if(drawContour().some((v,i)=>v!==recolored[i]))throw Error('Separate contour coverage lost ink');
    u.acSeparateContour.value=false;
    configureTextContour(u,{...contourSettings,paintTuning:{'motif:textContour':{brightness:0,transparency:0}}},true,contourFields);
    const dark=drawContour();
    if(dark[0]||dark[1]||dark[2]||dark[3]!==glyphs[3]||dark.slice(4).some((v,i)=>v!==glyphs[i+4]))throw Error('Contour brightness: '+dark);
    configureTextContour(u,contourSettings,false,contourFields);
    if(drawContour().some((v,i)=>v!==glyphs[i]))throw Error('Disabled contour did not restore original fill');
    configureTextContour(u,{...contourSettings,paintTuning:{'motif:textContour':{brightness:1,transparency:1}}},true,contourFields);
    if(drawContour().some((v,i)=>v!==glyphs[i]))throw Error('Transparent contour did not restore original fill');
    // Real raw-source material evaluation: the same texture is sampled by
    // both regions; changing the contour profile cannot recolor the interior.
    const materialBase=acInkMaterial(DEFAULT_UI_EMISSION);
    const renderMaterial=(delta,fillTransparency=0)=>{
     const palette={...contourSettings,uiEmission:DEFAULT_UI_EMISSION,paintTuning:{
      'ordinary:text':{brightness:1,transparency:fillTransparency},
      'motif:textContour':{brightness:1,transparency:0,material:{...materialBase,...delta}}}};
     configureACSurface(u,DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW,palette.paintTuning['ordinary:text']);
     configureGlyphMaterials(u,palette,'text');
     configureTextContour(u,palette,true,contourFields);
     return drawContour();
    };
    const baselineMaterial=renderMaterial({});
    if(baselineMaterial[2]!==255||baselineMaterial[3]!==255)throw Error('Raw contour baseline: '+baselineMaterial);
    for(const [delta,expected] of [
     [{saturation:0},[255,255,255]],
     [{fillGain:0},[0,0,0]],
     [{paleAmount:.5},[128,128,255]],
     [{edgeSaturationGap:-1},[255,255,255]],
     [{edgeHueGap:1/3},[255,0,0]],
     [{bwCutoff:1},[255,255,255]],
     [{bwCutoff:1,neutralBlackOnly:true},[0,0,255]],
    ]){
     const result=renderMaterial(delta);
     if(expected.some((v,i)=>Math.abs(result[i]-v)>1)||result.slice(3).some((v,i)=>v!==baselineMaterial[i+3]))throw Error('Independent material: '+JSON.stringify(delta)+' '+result);
    }
    const transparentFill=renderMaterial({},1);
    if(transparentFill[2]!==255||transparentFill[3]!==255||transparentFill[7]!==0)throw Error('Base fill opacity leaked into contour: '+transparentFill);
    edgeInk.image.data.set([0,0,128,255,0,0,128,255]);edgeInk.needsUpdate=true;
    const lifted=renderMaterial({fillOffset:.2}),liftExpected=acSourceInkRGB([0,0,128/255],{...materialBase,fillOffset:.2});
    if(liftExpected.some((v,i)=>Math.abs(lifted[i]-v*255)>1)||lifted.slice(3).some((v,i)=>v!==baselineMaterial[i+3]))throw Error('Independent black lift: '+lifted);
    // Two profiles use one instanced draw, one source and the same mask atlas.
    const boxBatch=createSpatialGeometryBatch(renderer),boxTarget=new T.WebGLRenderTarget(16,8,{depthBuffer:false});
    const boxShape={width:8,height:8,radii:[0,0,0,0],border:0};
    const boxItems=[{shape:boxShape,x:0,y:0,alpha:1,brightness:1,materialSlot:0},{shape:boxShape,x:8,y:0,alpha:1,brightness:1,materialSlot:1}];
    const blue=new T.DataTexture(new Uint8Array([0,0,255,255]),1,1);blue.needsUpdate=true;
    boxBatch.setField(blue,blue,16,8);
    const boxRead=profile=>{
     boxBatch.setMaterials(acSourceTuning(DEFAULT_UI_EMISSION),[profile,undefined]);
     if(!boxBatch.setGeometry(boxItems))throw Error('Box packing failed');
     renderer.setRenderTarget(boxTarget);boxBatch.render(16,8);
     const pixels=new Uint8Array(64);renderer.readRenderTargetPixels(boxTarget,0,4,16,1,pixels);
     return [[...pixels.slice(16,20)],[...pixels.slice(48,52)]];
    };
    const boxBefore=boxRead(undefined),bakes=boxBatch.metrics.bakes;
    const boxAfter=boxRead({...materialBase,saturation:0});
    if(boxBefore.some(p=>p.join(',')!=='0,0,255,255')||boxAfter[0].join(',')!=='255,255,255,255'||boxAfter[1].join(',')!=='0,0,255,255'||boxBatch.metrics.bakes!==bakes)throw Error('Independent box material or cached coverage: '+JSON.stringify([boxBefore,boxAfter]));
    boxBatch.dispose();boxTarget.dispose();blue.dispose();
    u.acRawSource.value=false;u.acPaintOpacity.value=1;configureTextContour(u,contourSettings,false,contourFields);
    u.core.value=mask;inset.dispose();edgeInk.dispose();
    // Verify actual pre-propagation emitter alpha, including uniform light.
    const neutralSource=new T.DataTexture(new Uint8Array([0,0,0,255,255,255,255,255,255,0,0,255]),3,1);neutralSource.needsUpdate=true;
    const neutralMask=new T.DataTexture(new Uint8Array([255,0,0,255,255,0,0,255,255,0,0,255]),3,1);neutralMask.needsUpdate=true;
    const neutralComposite=createDocumentColorComposite(neutralMask,neutralMask,neutralMask),nu=neutralComposite.uniforms;
    nu.baseFill.value=neutralSource;nu.baseContour.value=neutralSource;nu.maskBounds.value.set(0,0,3,1);nu.surface.value.set(0,0,3,1);nu.backdropSize.value.set(3,1);nu.acNeutralThreshold.value=.17;nu.acNeutralEdges.value=true;
    const probe=createACPreview(renderer),probeTarget=new T.WebGLRenderTarget(3,1,{depthBuffer:false}),probeMaterial=new T.RawShaderMaterial({glslVersion:T.GLSL3,vertexShader:mipmapGlowVertex,depthTest:false,depthWrite:false,uniforms:{source:{value:null}},fragmentShader:'precision highp float;uniform sampler2D source;out vec4 outColor;void main(){outColor=texelFetch(source,ivec2(gl_FragCoord.xy),0);}'}),probeQuad=new FullScreenQuad(probeMaterial);
    for(const contourOnly of [false,true])for(const blackOnly of [false,true])for(const noGlow of [false,true]){
     configureACSurface(nu,{...DEFAULT_UI_EMISSION,bwCutoff:.17,neutralEdgesOnly:contourOnly,neutralBlackOnly:blackOnly,neutralNoGlow:noGlow},DEFAULT_AC_GLOW);
     if(nu.acNeutralEdges.value!==contourOnly||nu.acNeutralBlackOnly.value!==blackOnly||nu.acNeutralNoGlow.value!==noGlow)throw Error('Independent B/W controls not configured');
     const light=probe.update({...DEFAULT_AC_GLOW,uniform:1},1,0,nu);
     for(const source of [light.halo,light.uniform]){
      probeMaterial.uniforms.source.value=source;renderer.setRenderTarget(probeTarget);probeQuad.render(renderer);
      const bytes=new Uint8Array(12);renderer.readRenderTargetPixels(probeTarget,0,0,3,1,bytes);
      const expected=noGlow?[0,blackOnly?255:0,255]:[255,255,255];
      if(expected.some((v,i)=>bytes[4*i+3]!==v))throw Error('Neutral emitter alpha: '+[blackOnly,noGlow,...bytes]);
     }
    }
    // The emitter's own B/W profile must not inherit the legacy shape classifier.
    configureACSurface(nu,{...DEFAULT_UI_EMISSION,bwCutoff:1,neutralEdgesOnly:true,neutralBlackOnly:false,neutralNoGlow:true},DEFAULT_AC_GLOW);
    for(const blackOnly of [false,true])for(const exclude of [false,true]){
     const light=probe.update({...DEFAULT_AC_GLOW,uniform:1,neutralFilter:{cutoff:.17,blackOnly,exclude}},1,0,nu);
     probeMaterial.uniforms.source.value=light.halo;renderer.setRenderTarget(probeTarget);probeQuad.render(renderer);
     const bytes=new Uint8Array(12);renderer.readRenderTargetPixels(probeTarget,0,0,3,1,bytes);
     const expected=exclude?[0,blackOnly?255:0,255]:[255,255,255];
     if(expected.some((v,i)=>bytes[4*i+3]!==v))throw Error('Profile B/W filter: '+bytes);
    }
    renderer.setRenderTarget(null);probe.dispose();probeTarget.dispose();probeQuad.dispose();probeMaterial.dispose();neutralComposite.material.dispose();neutralSource.dispose();neutralMask.dispose();
    const fieldChecks=[];
    if(${process.env.AC_INDEPENDENT_FIELDS==='1'}){
    // Opt-in diagnostic until GPU numerical equivalence is established.
    // Independent emitters can retain their propagated fields while placement changes.
    // Compare a GPU sum of those cached fields to the existing joint propagation.
    if(!supportsACGpu(renderer))throw Error('AC GPU propagation unavailable in WebGL fixture');
    const propagation=createACGpuPropagation(renderer),size=17,w=32,h=30;
    function emitter(rgb){
     const pixels=new Uint8Array(size*size*4);
     for(let y=7;y<=8;y++)for(let x=7;x<=8;x++)pixels.set([...rgb,x===7?255:128],4*(y*size+x));
     return pixels;
    }
    function upload(bytes,width,height){const t=new T.DataTexture(bytes,width,height);t.needsUpdate=true;return t;}
    const red=emitter([255,32,0]),blue=emitter([0,64,255]);
    const redSource=upload(red,size,size),blueSource=upload(blue,size,size);
    const mergeUniforms={first:{value:null},second:{value:null},firstOffset:{value:new T.Vector2()},secondOffset:{value:new T.Vector2()}};
    // Diagnostic only: this is not a new production rendering path.
    const mergeMaterial=new T.RawShaderMaterial({glslVersion:T.GLSL3,vertexShader:mipmapGlowVertex,depthTest:false,depthWrite:false,blending:T.NoBlending,uniforms:mergeUniforms,fragmentShader:[
     'precision highp float;precision highp sampler2D;',
     'uniform sampler2D first,second;uniform vec2 firstOffset,secondOffset;out vec4 outColor;',
     'vec4 readAt(sampler2D source,ivec2 p){return any(lessThan(p,ivec2(0)))||any(greaterThanEqual(p,textureSize(source,0)))?vec4(0):texelFetch(source,p,0);}',
     'void main(){ivec2 p=ivec2(gl_FragCoord.xy);outColor=readAt(first,p-ivec2(firstOffset))+readAt(second,p-ivec2(secondOffset));}'
    ].join('')});
    const mergeQuad=new FullScreenQuad(mergeMaterial),merged=new T.WebGLRenderTarget(w,h,{type:T.FloatType,depthBuffer:false});
    function readFloat(rt,index=0){const bytes=new Float32Array(w*h*4);renderer.readRenderTargetPixels(rt,0,0,w,h,bytes,undefined,index);return bytes;}
    for(const cap of [false,true]){
     const glow={...DEFAULT_AC_GLOW,spread:5,distribution:-.5,stops:1,uniform:.2,cap};
     const stationary=propagation.convolve(redSource,size,size,'joint',1,glow),moving=propagation.convolve(blueSource,size,size,'joint',1,glow);
     const a=[3,5];
     const kernel=acKernel(glow.spread,glow.distribution,1,'joint');
     const mass=kernel.values.reduce((sum,v)=>sum+v,0);
     function floor(width,height){const plan=acGpuTilePlan(width,height,kernel.radius,renderer.capabilities.maxTextureSize);return acGpuRoundoffFloor(plan.W,plan.H,kernel.radius,mass);}
     // A separately truncated contribution may survive when the sources are
     // convolved together. Bound this difference by the existing FFT floors.
     const precisionBudget=2*floor(size,size)+floor(w,h);
     for(const b of [[8,5],[9,7]]){
      const together=new Uint8Array(w*h*4);
      for(const [src,pos] of [[red,a],[blue,b]])for(let y=0;y<size;y++)for(let x=0;x<size;x++){
       const i=4*(y*size+x);if(src[i+3])together.set(src.subarray(i,i+4),4*((y+pos[1])*w+x+pos[0]));
      }
      const source=upload(together,w,h),reference=propagation.convolve(source,w,h,'joint',1,glow);
      mergeUniforms.firstOffset.value.set(...a);mergeUniforms.secondOffset.value.set(...b);
      let maxError=0,maxExcess=0,overlap=0;
      for(const [index,first,second] of [[0,stationary.field,moving.field],...(!cap?[[1,stationary.uniform,moving.uniform]]:[])]){
       mergeUniforms.first.value=first;mergeUniforms.second.value=second;
       renderer.setRenderTarget(merged);mergeQuad.render(renderer);
       const actual=readFloat(merged),expected=readFloat(reference.target,index);
       // Main alpha is propagated coverage mass. Uniform-source alpha is merely
       // an opaque storage sentinel (the compositor reads only uniform RGB).
       for(let i=0;i<actual.length;i++){
        if(index===1&&i%4===3)continue;
        const error=Math.abs(actual[i]-expected[i]);
        maxError=Math.max(maxError,error);
        maxExcess=Math.max(maxExcess,error-precisionBudget-2e-5*Math.max(1,Math.abs(expected[i])));
       }
       if(index===0)for(let i=0;i<actual.length;i+=4)if(actual[i]>.01&&actual[i+2]>.01)overlap++;
      }
      fieldChecks.push({cap,position:b,maxError,maxExcess,precisionBudget,overlap});reference.dispose();source.dispose();
     }
     stationary.dispose();moving.dispose();
    }
    renderer.setRenderTarget(null);redSource.dispose();blueSource.dispose();merged.dispose();mergeQuad.dispose();mergeMaterial.dispose();propagation.dispose();
    }
    // Wrapped captions and field values share the same glyph rasterizer.
    const host=document.createElement('div');
    host.style.cssText='width:240px;font:11px system-ui;';
    document.body.append(host);
    const style=document.createElement('style');style.textContent='label{display:flex;align-items:center;justify-content:space-between;gap:8px}label input{width:7em;min-width:0;margin-inline-start:auto}label > .omnium-dropdown{flex:0 0 115px}output{font-size:10px;padding:5px 2px}';document.head.append(style);
    const subscriptions=[],syncs=[];
    const slider=sceneSlider(host,subscriptions,fn=>fn(),syncs,()=>{},()=>false);
    const sliderRow=slider('Background brightness %',0,100,()=>100,()=>{});
    for(const sync of syncs)sync();
    const fieldView=propertyField({kind:'select',key:'background',label:'Background compression mode',options:[
     {id:'global',label:'Global dimming'},{id:'local',label:'Near-text compression'}]},'global');
    const dropdown=fieldView.row,trigger=dropdown.querySelector('[role=combobox]');
    host.append(dropdown);
    trigger.click();
    const menu=dropdown.querySelector('[role=listbox]');
    const option=menu.querySelector('[role=option]');
    const menuText=[...textSlices(option.firstElementChild,true)].map(slice=>slice.text);
    for(const key of ['ArrowDown','Enter'])trigger.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
    const dropdownResult={menuText,value:fieldView.value(),removed:!menu.isConnected,focus:document.activeElement===trigger};
    const pre=document.createElement('div');pre.style.cssText='white-space:pre';pre.textContent='  Preserved  spaces  ';host.append(pre);
    const items=[sliderRow,sliderRow.querySelector('output'),dropdown.firstElementChild,pre,trigger.firstElementChild,trigger.lastElementChild];
    const measured=[];
    for(const element of items){
     const parts=[...textSlices(element,true)].filter(p=>p.text.trim());
     const runs=parts.map((p,i)=>measureGlyphRun(element,p.text,p.rect,getComputedStyle(element),0,0,i===0));
     if(runs.some(r=>!r))throw Error('Glyph measurement rejected '+element.textContent);
     const canvas=document.createElement('canvas'),drawn=rasterDocumentGlyphMask(canvas,{x:0,y:0,width:innerWidth,height:innerHeight,runs},1);
     measured.push({texts:parts.map(p=>p.text),drawn});
    }
    // Chromium serializes Composer's color-mix fills and borders as color(srgb ...).
    const swatch=document.createElement('div');host.append(swatch);
    swatch.style.backgroundColor='color-mix(in srgb, rgb(255, 0, 0) 25%, transparent)';
    swatch.style.border='1px solid color-mix(in srgb, rgb(0, 255, 0) 65%, transparent)';
    const swatchStyle=getComputedStyle(swatch);
    const colors={fill:parseSpatialInk(swatchStyle.backgroundColor),border:parseSpatialInk(swatchStyle.borderTopColor),
     clear:parseSpatialInk('color(srgb 0 0 0 / 0)'),opaque:parseSpatialInk('color(srgb 0 0 1)'),
     legacy:parseSpatialInk('rgba(255, 0, 0, 0.25)'),other:parseSpatialInk('color(display-p3 1 0 0)')};
    host.remove();style.remove();
    document.body.textContent=JSON.stringify({raw,rawGlow,mappedRaw,mapped,restored,restoredGlow,glyphs:[...glyphs],measured,colors,dropdownResult,fieldChecks});
   }catch(error){document.body.textContent=JSON.stringify({error:String(error),stack:error.stack});}
  `},bundle:true,write:false,platform:'browser',format:'iife',logLevel:'silent'});
  const html=join(folder,'test.html');
  writeFileSync(html,'<!doctype html><style>'+readFileSync('src/ui/dropdown.css','utf8')+'</style><body>pending<script>'+bundle.outputFiles[0].text.replaceAll('</script>','<\\/script>')+'</script>');
  const dom=execFileSync(chrome,['--headless','--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--dump-dom','--user-data-dir='+join(folder,'profile'),'file://'+html],{encoding:'utf8',timeout:45000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']});
  const result=JSON.parse(dom.match(/<body>(\{[^<]*\})/)[1]);
  assert.equal(result.error,undefined,result.stack??result.error);
  const expected=[255,0,0,255,0,255,0,255];
  assert.deepEqual(result.raw,expected);
  assert.deepEqual(result.rawGlow,expected);
  assert.deepEqual(result.mappedRaw,expected,'mapping must never modify the raw attachment');
  assert.notDeepEqual(result.mapped,expected,'mapping must affect its own attachment');
  assert.deepEqual(result.restored,expected);
  assert.deepEqual(result.restoredGlow,expected);
  assert.deepEqual(result.glyphs,expected);
  if(process.env.AC_INDEPENDENT_FIELDS==='1'){
   assert.equal(result.fieldChecks.length,4);
   console.log('Independent GPU fields:',JSON.stringify(result.fieldChecks));
   for(const check of result.fieldChecks){
    assert.equal(check.maxExcess,0,JSON.stringify(check));
    assert.ok(check.overlap>0,'fixture halos must overlap');
   }
  }
  assert.deepEqual(result.colors.fill,[1,0,0,0.25]);
  assert.deepEqual(result.colors.border,[0,1,0,0.65]);
  assert.deepEqual(result.colors.clear,[0,0,0,0]);
  assert.deepEqual(result.colors.opaque,[0,0,1,1]);
  assert.deepEqual(result.colors.legacy,[1,0,0,0.25]);
  assert.equal(result.colors.other,undefined);
  assert.deepEqual(result.dropdownResult,{menuText:['Global dimming'],value:'local',removed:true,focus:true});
  assert.ok(result.measured[0].texts.length>1,'fixture must actually wrap the slider caption');
  assert.ok(result.measured[2].texts.length>1,'fixture must actually wrap the dropdown caption');
  for(const item of result.measured)assert.deepEqual(item.drawn,[0],JSON.stringify(item));
  assert.equal(result.measured[0].texts[0].endsWith(' '),false,'invisible line-ending space must not enter the glyph mask');
  assert.deepEqual(result.measured[3].texts,['  Preserved  spaces  '],'visible preserved whitespace must survive');
 }finally{rmSync(folder,{recursive:true,force:true});}
});
