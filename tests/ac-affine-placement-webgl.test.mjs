import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';

const chrome=[process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>p&&existsSync(p));

test('AC affine placement inherits destination colors without changing source coverage',{skip:!chrome,timeout:60000},async()=>{
 const folder=mkdtempSync(join(tmpdir(),'omnium-ac-placement-'));
 try{
  const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'js',contents:`
   import * as T from 'three';
   import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
   import {createDocumentColorComposite} from './src/text/documentColorComposite.ts';
   import {createACGlyphPropagation} from './src/text/uiEmissionPropagation.ts';
   import {createACPreview} from './src/text/uiEmissionPreview.ts';
   import {DEFAULT_AC_GLOW} from './src/properties/uiEmission.ts';
   import {mipmapGlowVertex} from './src/scene/mipmapTextGlow.ts';
   import {readSpatialFrame} from './src/ui/spatialLocalGeometry.ts';
   import {textSlices,localTextSlices} from './src/text/textSlices.ts';
   try{
    const renderer=new T.WebGLRenderer({antialias:false});
    renderer.debug.onShaderError=(gl,program,vs,fs)=>{throw Error([gl.getProgramInfoLog(program),gl.getShaderInfoLog(vs),gl.getShaderInfoLog(fs)].join(' '));};
    const size=4;
    const fieldBytes=new Uint8Array(size*size*4),maskBytes=new Uint8Array(size*size*4);
    for(let i=0;i<size*size;i++){
     fieldBytes.set([17*i,255-17*i,((i*7)%16)*17,255],i*4);
     maskBytes.set([i%3===0?0:255,0,0,255],i*4);
    }
    const texture=bytes=>{const t=new T.DataTexture(bytes,size,size);t.needsUpdate=true;return t;};
    const field=texture(fieldBytes),full=texture(new Uint8Array(size*size*4).fill(255)),mask=texture(maskBytes);
    const plain=createDocumentColorComposite(full,full,full),affine=createDocumentColorComposite(mask,mask,mask,true);
    const output=new T.WebGLRenderTarget(size,size,{depthBuffer:false});
    function render(composite,origin,basis){
     const u=composite.uniforms;
     u.baseFill.value=field;u.baseContour.value=field;
     u.maskBounds.value.set(0,0,size,size);u.surface.value.set(...origin,size,size);u.backdropSize.value.set(size,size);
     u.screenBasis.value.set(...basis);
     u.acMode.value=2;u.acCoreLock.value=true;u.acSharp.value=true;
     const quad=new FullScreenQuad(composite.material);
     renderer.setRenderTarget(output);quad.render(renderer);
     const bytes=new Uint8Array(size*size*4);renderer.readRenderTargetPixels(output,0,0,size,size,bytes);quad.dispose();
     return bytes;
    }
    const baseline=render(plain,[0,0],[1,0,0,1]),version=mask.version;
    if(!baseline.every((v,i)=>v===fieldBytes[i]))throw Error('Identity reference does not match the known screen field');
    const cases=[
     ['identity',[0,0],[1,0,0,1]],
     ['translation',[1,2],[1,0,0,1]],
     ['rotation',[4,0],[0,1,-1,0]],
     ['reflection',[4,0],[-1,0,0,1]],
     ['nonuniform scale',[.5,.125],[2,0,0,.5]],
     ['rotation and scale',[4.125,.5],[0,2,-.5,0]],
    ];
    // Test the actual source sampler and preview with zero propagation radius:
    // this isolates inherited source coordinates from the unresolved FFT behavior.
    const settings={...DEFAULT_AC_GLOW,spread:0,cap:false};
    const copyMaterial=new T.RawShaderMaterial({glslVersion:T.GLSL3,vertexShader:mipmapGlowVertex,
     uniforms:{source:{value:null}},depthTest:false,depthWrite:false,blending:T.NoBlending,
     fragmentShader:'precision highp float;precision highp sampler2D;uniform sampler2D source;out vec4 outColor;void main(){outColor=texelFetch(source,ivec2(gl_FragCoord.xy),0);}'});
    const copyQuad=new FullScreenQuad(copyMaterial);
    function readSource(texture){
     copyMaterial.uniforms.source.value=texture;
     renderer.setRenderTarget(output);copyQuad.render(renderer);
     const bytes=new Uint8Array(size*size*4);renderer.readRenderTargetPixels(output,0,0,size,size,bytes);return bytes;
    }
    function sourceFields(composite,origin,basis,offset){
     const u=composite.uniforms;
     u.surface.value.set(origin[0]-basis[0]*offset[0]-basis[2]*offset[1],origin[1]-basis[1]*offset[0]-basis[3]*offset[1],size,size);
     u.maskBounds.value.set(...offset,size,size);u.screenBasis.value.set(...basis);
     u.baseFill.value=field;u.baseContour.value=field;u.emissionFill.value=field;u.backdropSize.value.set(size,size);
     const exact=createACGlyphPropagation(renderer,()=>{}),preview=createACPreview(renderer);
     const final=exact.update(settings,1,1,u,false);
     if(!final?.halo||final.levels)throw Error('Exact GPU source field unavailable');
     const approx=preview.update(settings,1,1,u);
     const result=[readSource(final.halo),readSource(approx.halo)];
     renderer.setRenderTarget(null);exact.dispose();preview.dispose();return result;
    }
    const sourceReference=sourceFields(plain,[0,0],[1,0,0,1],[0,0]);
    const checks=[];
    const wrap=v=>((Math.floor(v)%size)+size)%size;
    for(const [name,origin,basis] of cases){
     const actual=render(affine,origin,basis);
     const sources=sourceFields(affine,origin,basis,[2,-1]);
     let mismatches=0,sourceMismatches=0;
     for(let row=0;row<size;row++)for(let x=0;x<size;x++){
      const i=4*(row*size+x),lx=x+.5,ly=size-row-.5;
      const sx=wrap(origin[0]+basis[0]*lx+basis[2]*ly),sy=wrap(origin[1]+basis[1]*lx+basis[3]*ly);
      const source=4*((size-1-sy)*size+sx);
      const expected=maskBytes[i]?baseline.subarray(source,source+4):[0,0,0,0];
      for(let channel=0;channel<4;channel++){
       if(actual[i+channel]!==expected[channel])mismatches++;
       for(let f=0;f<sources.length;f++){
        const expectedSource=maskBytes[i]?sourceReference[f][source+channel]:0;
        if(sources[f][i+channel]!==expectedSource)sourceMismatches++;
       }
      }
     }
     checks.push({name,mismatches,sourceMismatches});
    }
    const outer=document.createElement('div'),target=document.createElement('div');
    outer.style.cssText='position:absolute;left:120.25px;top:80.5px;width:220.5px;height:135.25px;overflow:auto;transform-origin:20% 65%;border:3px solid';
    target.style.cssText='margin:15.25px 20.5px;width:101.25px;height:155.5px;border:2px solid;padding:4.25px;box-sizing:border-box;font:17px Arial;line-height:24px;transform-origin:80% 10%';
    target.textContent='One two three four five six seven eight';
    outer.append(target);document.body.append(outer);outer.scrollTop=13;
    const original=readSpatialFrame(target);
    if(!original)throw Error('Missing local border frame');
    const round=n=>Math.round(n*64)/64;
    const canonical=[...textSlices(target,true)].map(({text,rect})=>[text,round(rect.left-original.frame.e),round(rect.top-original.frame.f),round(rect.width),round(rect.height)]);
    const localChecks=[];
    for(const [name,outerTransform,innerTransform,rotate,scale] of [
     ['translation','none','translate(21.25px,-13.5px)','none','none'],
     ['45deg','none','rotate(45deg)','none','none'],
     ['90deg','none','rotate(90deg)','none','none'],
     ['nested','rotate(23deg) scale(.8,1.3)','rotate(32deg) scale(1.7,.6)','-11deg','1.2 .9'],
     ['reflection','rotate(23deg) scale(.8,1.3)','scale(-1,1) rotate(45deg)','-11deg','1.2 .9']
    ]){
     outer.style.transform=outerTransform;target.style.transform=innerTransform;target.style.rotate=rotate;target.style.scale=scale;
     const local=readSpatialFrame(target),slices=local&&localTextSlices(target,local.frame,true);
     const measured=slices?.map(({text,rect})=>[text,rect.left,rect.top,rect.width,rect.height]);
     localChecks.push({name,pass:JSON.stringify(measured)===JSON.stringify(canonical),measured,canonical});
    }
    target.style.transform='scale(0)';target.style.scale='none';target.style.rotate='none';
    const singularRejected=!readSpatialFrame(target);
    outer.remove();
    document.body.textContent=JSON.stringify({checks,unchangedCoverage:mask.version===version,localChecks,singularRejected});
   }catch(error){document.body.textContent=JSON.stringify({error:String(error),stack:error.stack});}
  `},bundle:true,write:false,platform:'browser',format:'iife',logLevel:'silent'});
  const html=join(folder,'test.html');
  writeFileSync(html,'<!doctype html><body>pending<script>'+bundle.outputFiles[0].text.replaceAll('</script>','<\\/script>')+'</script>');
  const dom=execFileSync(chrome,['--headless','--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--dump-dom','--user-data-dir='+join(folder,'profile'),'file://'+html],{encoding:'utf8',timeout:45000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']});
  const result=JSON.parse(dom.match(/<body>(\{[^<]*\})/)[1]);
  assert.equal(result.error,undefined,result.stack??result.error);
  assert.equal(result.unchangedCoverage,true);
  assert.equal(result.checks.length,6);
  assert.equal(result.localChecks.length,5);
  for(const check of result.localChecks)assert.equal(check.pass,true,JSON.stringify(check));
  assert.equal(result.singularRejected,true);
  for(const check of result.checks){assert.equal(check.mismatches,0,JSON.stringify(check));assert.equal(check.sourceMismatches,0,JSON.stringify(check));}
 }finally{rmSync(folder,{recursive:true,force:true});}
});
