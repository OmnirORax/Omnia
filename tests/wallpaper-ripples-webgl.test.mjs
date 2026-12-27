import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';

const chrome=[process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>p&&existsSync(p));

test('wallpaper click and movement ripples compile and change pixels with sampled and fixed ink',{skip:!chrome,timeout:60000},async()=>{
 const folder=mkdtempSync(join(tmpdir(),'omnium-ripple-'));
 try{
  const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'js',contents:`
   import * as T from 'three';
   import {createWallpaper} from './src/scene/wallpaper.ts';
   import {normalizeSceneVfx} from './src/scene/vfx.ts';
   import {acInkMaterial} from './src/properties/acSourceInk.ts';
   try{
    let now=1000,warmup;
    window.requestIdleCallback=callback=>{warmup=callback;return 1;};
    window.cancelIdleCallback=()=>{warmup=undefined;};
    Object.defineProperty(performance,'now',{configurable:true,value:()=>now});
    const renderer=new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});
    renderer.debug.onShaderError=(gl,program,vs,fs)=>{throw Error([gl.getProgramInfoLog(program),gl.getShaderInfoLog(vs),gl.getShaderInfoLog(fs)].join(' '));};
    renderer.setPixelRatio(1);renderer.setSize(64,64);document.body.append(renderer.domElement);
    const wallpaper=createWallpaper(new T.Scene(),()=>{},renderer,()=>{});
    const source=document.createElement('canvas');source.width=source.height=64;
    const context=source.getContext('2d');context.fillStyle='#802020';context.fillRect(0,0,64,64);
    void wallpaper.setSource(source);wallpaper.resize(64,64);
    if(!wallpaper.visible)throw Error('Wallpaper fixture did not load');
    const transparent=new T.DataTexture(new Uint8Array([0,0,0,0]),1,1);transparent.needsUpdate=true;
    const settings=(movement,click)=>{
     const shape={speed:100,life:1,width:10,waves:1,spread:0,stops:2,velocity:0,spacing:8,refraction:false,emission:true};
     wallpaper.configure(normalizeSceneVfx({waves:false,ripples:{movement:{...shape,enabled:movement},click:{...shape,enabled:click}}}));
    };
    const readPixels=()=>{
     const gl=renderer.getContext(),pixels=new Uint8Array(64*64*4);
     gl.readPixels(0,0,64,64,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;
    };
    const draw=()=>{wallpaper.renderComposite(transparent);return readPixels();};
    const pointer=(type,x,y)=>{
     const rect=renderer.domElement.getBoundingClientRect();
     window.dispatchEvent(new PointerEvent(type,{pointerType:'mouse',clientX:rect.left+x,clientY:rect.top+y}));
    };
    const changed=(a,b)=>a.some((v,i)=>i%4!==3&&Math.abs(v-b[i])>3);
    const material={...acInkMaterial(),color:null,fillGain:1,fillOffset:0,saturation:1,bwCutoff:0,paleAmount:0,edgeSaturationGap:0,edgeHueGap:0};
    wallpaper.configureRippleInk({brightness:1,transparency:0,material});
    settings(false,true);
    const baseline=draw(),geometries=renderer.info.memory.geometries,textures=renderer.info.memory.textures;
    if(!warmup)throw Error('Click ripple warmup was not scheduled');
    warmup();
    if(renderer.info.memory.geometries<=geometries||renderer.info.memory.textures<=textures)throw Error('Ripple GPU resources stayed cold');
    if(changed(readPixels(),baseline)||wallpaper.rippleMetrics().draws)throw Error('Ripple warmup changed the wallpaper');
    pointer('pointerdown',32,32);now+=200;
    const clicked=draw(),click=wallpaper.rippleMetrics();
    if(click.clicks!==1||click.activeWaves!==1||!changed(clicked,baseline))throw Error('Click ripple did not render: '+JSON.stringify(click));
    // A material color overrides motif ink and is evaluated only once; it must
    // change the actual emission to green rather than using the sampled red.
    wallpaper.configureRippleInk({color:'#0000ff',brightness:1,transparency:0,material:{...material,color:'#00ff00'}});
    const fixed=draw();
    if(!fixed.some((v,i)=>i%4===1&&v>baseline[i]+30&&v>fixed[i+1]+30))throw Error('Fixed ripple material color was not applied');
    settings(false,false);settings(true,false);
    wallpaper.configureRippleInk({brightness:1,transparency:0,material});
    now+=100;pointer('pointermove',8,32);now+=100;pointer('pointermove',48,32);now+=100;
    const moved=draw(),movement=wallpaper.rippleMetrics();
    if(!movement.activeWaves||!changed(moved,baseline))throw Error('Movement ripple did not render: '+JSON.stringify(movement));
    // Refraction must actually resample a patterned wallpaper without emission.
    settings(false,false);
    for(let i=0;i<64;i+=8){context.fillStyle=i%16===0?'#ffffff':'#111111';context.fillRect(i,0,8,64);}
    void wallpaper.setSource(source);
    const patterned=draw();
    for(const mode of ['linked','independent']){
     settings(false,false);
     const refractionConfig={mode,width:28,timing:{speed:100,life:1,waves:1,wavelength:32,dissipation:1}};
     wallpaper.configure(normalizeSceneVfx({waves:false,ripples:{movement:{enabled:false},click:{enabled:true,emission:false,refraction:true,speed:100,life:1,waves:1,distortion:50,refractionConfig}}}));
     pointer('pointerdown',32,32);now+=200;
     if(!changed(draw(),patterned))throw Error('Refraction did not distort wallpaper in '+mode+' mode');
    }
    // Refraction must never overwrite or recolor the emission footprint,
    // even when a newer refraction event crosses an older emission ring.
    for(const mode of ['linked','independent']){
     settings(false,false);
     const shape={enabled:true,emission:true,refraction:false,speed:100,life:1,waves:1,width:10,spread:0,stops:2,distortion:50,refractionConfig:{mode,width:28,timing:{speed:100,life:1,waves:1,wavelength:32,dissipation:1}}};
     const configure=refraction=>wallpaper.configure(normalizeSceneVfx({waves:false,ripples:{movement:{enabled:false},click:{...shape,refraction}}}));
     configure(false);pointer('pointerdown',32,32);now+=200;
     const emissionOnly=draw();
     settings(false,false);configure(true);pointer('pointerdown',32,32);now+=200;
     const combined=draw();
     let protectedPixels=0,warpedPixels=0;
     for(let i=0;i<combined.length;i+=4){
      const differs=(a,b)=>[0,1,2].some(c=>Math.abs(a[i+c]-b[i+c])>3);
      if(differs(emissionOnly,patterned)){
       protectedPixels++;
       if(differs(combined,emissionOnly))throw Error('Refraction changed emission pixels in '+mode);
      }else if(differs(combined,patterned))warpedPixels++;
     }
     if(!protectedPixels||!warpedPixels)throw Error('Missing emission or refraction in '+mode);
    }
    // Independent movement spacing must actually create its own events,
    // not merely store a separate number in the settings panel.
    settings(false,false);
    wallpaper.configure(normalizeSceneVfx({waves:false,ripples:{movement:{enabled:true,emission:true,refraction:true,speed:100,life:1,waves:1,spacing:40,velocity:0,refractionConfig:{mode:'independent',motion:{spacing:10,velocity:1}}},click:{enabled:false}}}));
    now+=100;pointer('pointermove',8,32);now+=100;pointer('pointermove',48,32);now+=200;draw();
    const independentMovement=wallpaper.rippleMetrics();
    if(independentMovement.activeEvents!==4)throw Error('Independent refraction movement did not use its own spacing: '+JSON.stringify(independentMovement));
    wallpaper.dispose();transparent.dispose();renderer.dispose();renderer.domElement.remove();
    document.body.textContent=JSON.stringify({clicks:click.clicks,movementWaves:movement.activeWaves});
   }catch(error){document.body.textContent=JSON.stringify({error:String(error),stack:error.stack});}
  `},bundle:true,write:false,platform:'browser',format:'iife',logLevel:'silent'});
  const html=join(folder,'test.html');
  writeFileSync(html,'<!doctype html><body>pending<script>'+bundle.outputFiles[0].text.replaceAll('</script>','<\\/script>')+'</script>');
  const dom=execFileSync(chrome,['--headless','--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--dump-dom','--user-data-dir='+join(folder,'profile'),'file://'+html],{encoding:'utf8',timeout:45000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']});
  const result=JSON.parse(dom.match(/<body>(\{[^<]*\})/)[1]);
  assert.equal(result.error,undefined,result.stack??result.error);
  assert.equal(result.clicks,1);
  assert.ok(result.movementWaves>0);
 }finally{rmSync(folder,{recursive:true,force:true});}
});

