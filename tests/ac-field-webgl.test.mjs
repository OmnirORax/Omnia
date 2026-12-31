import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';

const chrome=[process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>p&&existsSync(p));

test('WebGL AC uses one source field and pattern sampling preserves original source colors',{skip:!chrome,timeout:150000},async()=>{
 const folder=mkdtempSync(join(tmpdir(),'omnium-ac-field-'));
 try{
  const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'js',contents:`
   import * as T from 'three';
   import {createNodeBatches,registerNodeBody} from './src/world/nodeBatches.ts';
   import {createWorldSpatialPaint} from './src/world/spatialMaterialPaint.ts';
   import {SceneGlow} from './src/sceneGlow.ts';
   import {atomicCarrierGeometry,atomicCarrierMaterial} from './src/atomicCarrier.ts';
   import {createWallpaperSampling} from './src/scene/wallpaperSample.ts';
   import {createUiEmissionField,colorFieldTextures} from './src/scene/uiEmissionField.ts';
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
   import {measureGlyphRun,rasterDocumentGlyphMask,configureACSurface,configureGlyphMaterials,configureTextEdge} from './src/text/documentGpuGlow.ts';
   import {sceneSlider} from './src/scene/sceneSlider.ts';
   import {field as propertyField} from './src/ui/fields.ts';
   import {parseSpatialInk} from './src/ui/spatialPaintDiscovery.ts';
   try{
    const renderer=new T.WebGLRenderer({antialias:false});
    renderer.debug.onShaderError=(gl,program,vs,fs)=>{throw Error([gl.getProgramInfoLog(program),gl.getShaderInfoLog(vs),gl.getShaderInfoLog(fs)].join(' '));};
    // The visible sphere must resolve its own silhouette even without MSAA
    // or a glow pass. Compare a 48px node against subpixel ray hits.
    {
     const scene=new T.Scene(),camera=new T.PerspectiveCamera(45,1,.1,100);
     const sphere=new T.Mesh(atomicCarrierGeometry(),atomicCarrierMaterial('white',1,0,0));
     scene.add(sphere);
     const target=new T.WebGLRenderTarget(80,80),pixels=new Uint8Array(80*80*4);
     const f=40*camera.projectionMatrix.elements[5],z=.5*Math.hypot(1,f/24);
     renderer.setClearAlpha(0);
     for(const shift of [0,.37,8.5]){
      sphere.position.set(shift*z/f,0,-z);
      renderer.setRenderTarget(target);renderer.render(scene,camera);renderer.setRenderTarget(null);
      renderer.readRenderTargetPixels(target,0,0,80,80,pixels);
      let error=0;
      for(let y=0;y<80;y++)for(let x=0;x<80;x++){
       let hits=0;
       for(let j=0;j<8;j++)for(let i=0;i<8;i++){
        const u=x+(i+.5)/8-40,v=y+(j+.5)/8-40;
        if(4*z*z*((u-shift)**2+v*v+(v*shift/f)**2)<f*f+u*u+v*v)hits++;
       }
       error+=Math.abs(pixels[(80*y+x)*4+3]/255-hits/64);
      }
      if(error>8)throw Error('Excess sphere coverage error in pixels: '+error);
     }
     renderer.setClearAlpha(1);target.dispose();sphere.material.dispose();sphere.geometry.dispose();
    }
    // A translucent non-node splits two runs. Keep depth order, live paint
    // and AC emission identical as the leading nodes and visibility change.
    {
     const scene=new T.Scene(),camera=new T.PerspectiveCamera(45,1,.1,100);
     const geometry=atomicCarrierGeometry(),spatial=createWorldSpatialPaint(),batches=createNodeBatches();
     const base=new T.WebGLRenderTarget(64,64,{type:T.HalfFloatType}),out=new T.WebGLRenderTarget(64,64);
     const glow=new SceneGlow(scene,camera,0);
     glow.setSize(64,64);glow.configure(.22,.15);glow.setNodeSpread({...DEFAULT_AC_GLOW,spread:8,stops:2},64,64);
     scene.add(new T.AmbientLight(0xffffff,2));
     const nodes=Array.from({length:5},(_,i)=>{
      const m=atomicCarrierMaterial(new T.Color(.2*i,.8-.1*i,.4),.35+.15*i,.12*i,.3*i,.5+.12*i);
      const node=new T.Mesh(geometry,m);
      node.position.set(.19*(i-2),0,-3+.1*i);node.userData.glowIntensity=2;
      if(i!==2){registerNodeBody(node);spatial.apply(m,true,.35*i);spatial.applyGlow(m,true);}
      scene.add(node);return node;
     });
     const capture=batched=>{
      let calls;
      const draw=()=>{
       renderer.setRenderTarget(base);renderer.render(scene,camera);calls=renderer.info.render.calls;
       glow.render(renderer,out,base,0);
      };
      if(batched)batches.render(renderer,scene,camera,draw);else draw();
      const surface=new Uint16Array(64*64*4),mix=new Uint8Array(surface.length);
      renderer.readRenderTargetPixels(base,0,0,64,64,surface);
      renderer.readRenderTargetPixels(out,0,0,64,64,mix);
      return {surface,mix,calls};
     };
     for(const expected of [3,4,3]){
      const a=capture(false),b=capture(true);
      if(a.calls!==5||b.calls!==expected||!a.surface.some(Boolean)||!a.mix.some(Boolean)||
         a.surface.some((v,i)=>v!==b.surface[i])||a.mix.some((v,i)=>v!==b.mix[i]))throw Error('Node batch mismatch '+a.calls+'/'+b.calls);
      nodes[0].position.z=-2.87;nodes[1].scale.setScalar(1.2);nodes[3].material.color.set('red');
      spatial.applyGlow(nodes[4].material,expected===4);
     }
     const reference=capture(true),profile={...DEFAULT_AC_GLOW,spread:8,stops:2};
     glow.setNodeSpread(profile,64,64,false,{...profile,spread:16});
     const split=capture(true);
     if(reference.mix.some((v,i)=>v!==split.mix[i]))throw Error('An empty second field changed node pixels');
     const line=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(-1,.8,-3),new T.Vector3(1,.8,-3)]),
       new T.LineBasicMaterial({transparent:true,depthWrite:false,color:0xff0080}));
     spatial.applyGlow(line.material,true,'binderGlow');scene.add(line);
     const wide=capture(true);
     glow.setNodeSpread(profile,64,64,false,{...profile,spread:2,stops:-4});
     const narrow=capture(true);
     if(!wide.mix.some((v,i)=>v!==narrow.mix[i])||wide.surface.some((v,i)=>v!==narrow.surface[i]))throw Error('Independent binder glow lost or base paint changed');
     scene.remove(line);line.geometry.dispose();line.material.dispose();
     glow.setNodeSpread(profile,64,64,false,profile);
     const restored=capture(true);
     if(reference.mix.some((v,i)=>v!==restored.mix[i]))throw Error('Node pixels changed after field reuse');
     renderer.setRenderTarget(null);glow.dispose();base.dispose();out.dispose();batches.dispose();
     geometry.dispose();for(const node of nodes)node.material.dispose();
    }
    const {uniforms}=createWallpaperSampling();
    const source=new T.DataTexture(new Uint8Array([255,0,0,255,0,255,0,255]),2,1);
    source.needsUpdate=true;uniforms.image.value=source;
    uniforms.imageAspect.value=uniforms.viewportAspect.value=2;
    uniforms.pulseTintLow.value.set(1,1,1);uniforms.imageTintEnabled.value=0;
    uniforms.sceneCorrectionEnabled.value=0;
    const field=createUiEmissionField(renderer,uniforms),target=colorFieldTextures(2,1);
    const frame={pattern:false,debug:false,scale:1,centered:false,layered:false,extent:'finite',pitch:1,fit:false};
    const settings={...DEFAULT_UI_EMISSION,enabled:true};
    const bounds={left:0,top:0,right:1,bottom:1};
    function render(f){field.render(target,settings,f,undefined,2,bounds,undefined,false);}
    function read(index){
     const result=new Uint8Array(8);
     renderer.readRenderTargetPixels(target,0,0,2,1,result,undefined,index);
     return [...result];
    }
    render(frame);const raw=read(0),backdrop=read(1);
    const patternFrame={...frame,pattern:true,motifs:{size:[1,1],patches:[{source:[0,0,1,1],x:0,y:0}]}};
    render(patternFrame);const patterned=read(0);
    render(frame);const restored=read(0),restoredBackdrop=read(1);
    // Pattern geometry samples the same wallpaper source, not a second mapped
    // color canvas. Raw publication is stable while carrier material changes.
    const rawRender=()=>field.render(target,settings,patternFrame,undefined,2,bounds,undefined,false,true);
    rawRender();const untunedSource=read(0),untunedBackdrop=read(1);
    settings.fillGain=.36;settings.fillOffset=.08;settings.saturation=.4;settings.bwCutoff=.17;
    rawRender();
    if([read(0),read(1)].some((v,i)=>v.some((x,j)=>x!==[untunedSource,untunedBackdrop][i][j])))throw Error('Raw fields changed with material parameters');
    render(patternFrame);
    const tuning=acSourceTuning(settings),result=read(0);
    for(let pixel=0;pixel<2;pixel++){
     const expected=acSourceInkRGB(untunedSource.slice(pixel*4,pixel*4+3).map(v=>v/255),tuning);
     if(expected.some((v,c)=>Math.abs(result[pixel*4+c]-v*255)>2))throw Error('Pattern source response differs from the shared AC material: '+result+' vs '+expected);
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
    // Exercise the real glyph compositor: edge DOFs recolor only the inward
    // band of the existing Text mask. No second contour mask or overlay is used.
    // Preserve the original two-pixel compositor result used by the field checks below.
    const baselineMask=new T.DataTexture(new Uint8Array([255,0,0,255,255,0,0,255]),2,1);baselineMask.needsUpdate=true;
    const baselineComposite=createDocumentColorComposite(baselineMask,baselineMask,baselineMask),baselineUniforms=baselineComposite.uniforms;
    baselineUniforms.baseFill.value=target.textures[0];baselineUniforms.baseContour.value=target.textures[1];
    baselineUniforms.maskBounds.value.set(0,0,2,1);baselineUniforms.surface.value.set(0,0,2,1);baselineUniforms.backdropSize.value.set(2,1);
    baselineUniforms.acMode.value=2;baselineUniforms.acCoreLock.value=true;baselineUniforms.acSharp.value=true;
    const baselineQuad=new FullScreenQuad(baselineComposite.material),baselineOutput=new T.WebGLRenderTarget(2,1,{depthBuffer:false});
    renderer.setRenderTarget(baselineOutput);baselineQuad.render(renderer);
    const glyphs=new Uint8Array(8);renderer.readRenderTargetPixels(baselineOutput,0,0,2,1,glyphs);
    baselineQuad.dispose();baselineOutput.dispose();baselineComposite.material.dispose();baselineMask.dispose();
    const edgeMaskBytes=new Uint8Array(3*3*4);
    for(let i=0;i<9;i++)edgeMaskBytes.set([255,0,0,255],i*4);
    const edgeMask=new T.DataTexture(edgeMaskBytes,3,3);edgeMask.needsUpdate=true;
    const edgeSource=new T.DataTexture(new Uint8Array([0,0,255,255]),1,1);edgeSource.needsUpdate=true;
    const edgeComposite=createDocumentColorComposite(edgeMask,edgeMask,edgeMask),eu=edgeComposite.uniforms;
    eu.baseFill.value=edgeSource;eu.baseContour.value=edgeSource;
    eu.maskBounds.value.set(0,0,3,3);eu.surface.value.set(0,0,3,3);eu.backdropSize.value.set(1,1);
    eu.acMode.value=2;eu.acCoreLock.value=true;eu.acSharp.value=true;eu.acReady.value=false;
    eu.acTextEffect.value=0;eu.acNeutralEdges.value=false;eu.acNeutralBlackOnly.value=false;
    const edgeMaterialBase={...acInkMaterial(DEFAULT_UI_EMISSION),edgeHueGap:1/3};
    const edgePalette={uiEmission:DEFAULT_UI_EMISSION,paintTuning:{
     'ordinary:text':{brightness:1,transparency:0},
     'ordinary:textContour':{brightness:1,transparency:0,material:edgeMaterialBase}
    }};
    configureACSurface(eu,DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW,edgePalette.paintTuning['ordinary:text']);
    configureGlyphMaterials(eu,edgePalette,'text');
    eu.acPale.value=0;eu.acPaintBrightness.value=1;eu.acPaintOpacity.value=1;
    configureTextEdge(eu,edgePalette,true,[]);
    eu.acTextEdgeRadius.value=1;
    const edgeQuad=new FullScreenQuad(edgeComposite.material),edgeOutput=new T.WebGLRenderTarget(3,3,{depthBuffer:false});
    const drawEdge=()=>{
     renderer.setRenderTarget(edgeOutput);edgeQuad.render(renderer);
     const bytes=new Uint8Array(3*3*4);renderer.readRenderTargetPixels(edgeOutput,0,0,3,3,bytes);return [...bytes];
    };
    const pixel=(bytes,x,y)=>bytes.slice((y*3+x)*4,(y*3+x)*4+4);
    const edgeBaseline=drawEdge();
    for(let y=0;y<3;y++)for(let x=0;x<3;x++){
     const expected=x===1&&y===1?[0,0,255,255]:[255,0,0,255];
     if(pixel(edgeBaseline,x,y).some((v,i)=>v!==expected[i]))throw Error('Text edge stencil/material: '+JSON.stringify({x,y,actual:pixel(edgeBaseline,x,y),expected}));
    }
    eu.acTextEdgeRadius.value=1;
    if(drawEdge().some((v,i)=>v!==edgeBaseline[i]))throw Error('Text Edge stencil changed without a radius change');
    eu.acTextEdgeRadius.value=2;
    if(pixel(drawEdge(),1,1).some((v,i)=>v!==[255,0,0,255][i]))throw Error('Increasing edge thickness did not include the glyph interior');
    eu.acTextEdgeRadius.value=1;
    // Edge material DOFs affect only the selected glyph edge, never the interior.
    const renderEdgeMaterial=(delta,transparency=0)=>{
     edgePalette.paintTuning['ordinary:textContour']={brightness:1,transparency,material:{...acInkMaterial(DEFAULT_UI_EMISSION),...delta}};
     configureTextEdge(eu,edgePalette,true,[]);
     eu.acTextEdgeRadius.value=1;
     return drawEdge();
    };
    const grayscale=renderEdgeMaterial({saturation:0});
    if(pixel(grayscale,0,1).some((v,i)=>v!==[255,255,255,255][i])||pixel(grayscale,1,1).some((v,i)=>v!==[0,0,255,255][i]))throw Error('Edge saturation changed the Text interior: '+grayscale);
    const black=renderEdgeMaterial({fillGain:0});
    if(pixel(black,0,1).slice(0,3).some(v=>v!==0)||pixel(black,1,1).some((v,i)=>v!==[0,0,255,255][i]))throw Error('Edge gain changed the Text interior: '+black);
    const pale=renderEdgeMaterial({paleAmount:.5});
    if(pixel(pale,0,1).some((v,i)=>Math.abs(v-[128,128,255,255][i])>1)||pixel(pale,1,1).some((v,i)=>v!==[0,0,255,255][i]))throw Error('Edge paling changed the Text interior: '+pale);
    const baseBlue=renderEdgeMaterial({edgeHueGap:0});
    if(pixel(baseBlue,0,1).some((v,i)=>v!==[0,0,255,255][i])||pixel(baseBlue,1,1).some((v,i)=>v!==[0,0,255,255][i]))throw Error('Edge hue reset failed: '+baseBlue);
    const transparent=renderEdgeMaterial({},1);
    for(let y=0;y<3;y++)for(let x=0;x<3;x++)if(pixel(transparent,x,y).some((v,i)=>v!==[0,0,255,255][i]))throw Error('Transparent Text edge did not restore base ink: '+transparent);
    // Legacy B/W classification must not gate the independently activated Text edge.
    edgePalette.paintTuning['ordinary:textContour']={brightness:1,transparency:0,material:edgeMaterialBase};
    configureTextEdge(eu,edgePalette,true,[]);eu.acTextEdgeRadius.value=1;
    eu.acNeutralEdges.value=true;eu.acNeutralThreshold.value=.17;
    for(const blackOnly of [false,true]){
     eu.acNeutralBlackOnly.value=blackOnly;
     if(drawEdge().some((v,i)=>v!==edgeBaseline[i]))throw Error('Legacy B/W restriction leaked into Text edge');
    }
    eu.acNeutralEdges.value=false;eu.acNeutralBlackOnly.value=false;
    edgeQuad.dispose();edgeOutput.dispose();edgeComposite.material.dispose();edgeMask.dispose();edgeSource.dispose();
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
    // White premultiplied emitters have identical RGB and coverage.
    // Compare paired world stages with the ordinary coverage transform,
    // including odd stage counts and an emitter crossing a tile boundary.
    if(supportsACGpu(renderer)){
     const driver=createACGpuPropagation(renderer),w=521,h=37,data=new Uint8Array(w*h*4);
     for(const x of [37,495,496,497,512])data.fill(173,(w*18+x)*4,(w*18+x+1)*4);
     const source=new T.DataTexture(data,w,h);source.needsUpdate=true;
     const sample=kind=>{
      const result=driver.convolve(source,w,h,kind,1,{...DEFAULT_AC_GLOW,cap:false,spread:7});
      const values=new Float32Array(data.length);
      renderer.readRenderTargetPixels(result.target,0,0,w,h,values);
      result.dispose();return values;
     };
     const reference=sample('coverage');
     if(!reference.some(v=>v>0))throw Error('Missing reference coverage');
     for(const kind of ['premultiplied','separate-radiance']){
      const values=sample(kind);
      if(values.some((v,i)=>!Number.isFinite(v)||Math.abs(v-reference[i])>1e-5))throw Error('Packed node propagation differs from coverage: '+kind);
     }
     driver.dispose();source.dispose();
    }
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
    document.body.textContent=JSON.stringify({raw,backdrop,patterned,restored,restoredBackdrop,glyphs:[...glyphs],measured,colors,dropdownResult,fieldChecks});
   }catch(error){document.body.textContent=JSON.stringify({error:String(error),stack:error.stack});}
  `},bundle:true,write:false,platform:'browser',format:'iife',logLevel:'silent'});
  const html=join(folder,'test.html');
  writeFileSync(html,'<!doctype html><style>'+readFileSync('src/ui/dropdown.css','utf8')+'</style><body>pending<script>'+bundle.outputFiles[0].text.replaceAll('</script>','<\\/script>')+'</script>');
  const dom=execFileSync(chrome,['--headless','--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--dump-dom','--user-data-dir='+join(folder,'profile'),'file://'+html],{encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']});
  const result=JSON.parse(dom.match(/<body>(\{[^<]*\})/)[1]);
  assert.equal(result.error,undefined,result.stack??result.error);
  const expected=[255,0,0,255,0,255,0,255];
  assert.deepEqual(result.raw,expected);
  assert.deepEqual(result.backdrop,[255,0,0,0,0,255,0,0]);
  assert.deepEqual(result.patterned,expected,'pattern geometry samples the original wallpaper colors');
  assert.deepEqual(result.restored,expected);
  assert.deepEqual(result.restoredBackdrop,[255,0,0,0,0,255,0,0]);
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
