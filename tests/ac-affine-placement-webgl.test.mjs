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
    const checks=[];
    const wrap=v=>((Math.floor(v)%size)+size)%size;
    for(const [name,origin,basis] of cases){
     const actual=render(affine,origin,basis);
     let mismatches=0;
     for(let row=0;row<size;row++)for(let x=0;x<size;x++){
      const i=4*(row*size+x),lx=x+.5,ly=size-row-.5;
      const sx=wrap(origin[0]+basis[0]*lx+basis[2]*ly),sy=wrap(origin[1]+basis[1]*lx+basis[3]*ly);
      const source=4*((size-1-sy)*size+sx);
      const expected=maskBytes[i]?baseline.subarray(source,source+4):[0,0,0,0];
      for(let channel=0;channel<4;channel++)if(actual[i+channel]!==expected[channel])mismatches++;
     }
     checks.push({name,mismatches});
    }
    document.body.textContent=JSON.stringify({checks,unchangedCoverage:mask.version===version});
   }catch(error){document.body.textContent=JSON.stringify({error:String(error),stack:error.stack});}
  `},bundle:true,write:false,platform:'browser',format:'iife',logLevel:'silent'});
  const html=join(folder,'test.html');
  writeFileSync(html,'<!doctype html><body>pending<script>'+bundle.outputFiles[0].text.replaceAll('</script>','<\\/script>')+'</script>');
  const dom=execFileSync(chrome,['--headless','--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--dump-dom','--user-data-dir='+join(folder,'profile'),'file://'+html],{encoding:'utf8',timeout:45000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']});
  const result=JSON.parse(dom.match(/<body>(\{[^<]*\})/)[1]);
  assert.equal(result.error,undefined,result.stack??result.error);
  assert.equal(result.unchangedCoverage,true);
  assert.equal(result.checks.length,6);
  for(const check of result.checks)assert.equal(check.mismatches,0,JSON.stringify(check));
 }finally{rmSync(folder,{recursive:true,force:true});}
});
