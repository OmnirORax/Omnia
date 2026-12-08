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
   import {DEFAULT_UI_EMISSION} from './src/properties/uiEmission.ts';
   import {createDocumentColorComposite} from './src/text/documentColorComposite.ts';
   import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
   import {textSlices} from './src/text/textSlices.ts';
   import {measureGlyphRun,rasterDocumentGlyphMask} from './src/text/documentGpuGlow.ts';
   import {sceneSlider} from './src/scene/sceneSlider.ts';
   import {field as propertyField} from './src/ui/fields.ts';
   import {parseSpatialInk} from './src/ui/spatialPaintDiscovery.ts';
   import {readSvgCoverage,rasterSvgCoverage} from './src/ui/svgCoverage.ts';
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
    // Exercise the real glyph compositor too, not just field publication.
    const mask=new T.DataTexture(new Uint8Array([255,0,0,255,255,0,0,255]),2,1);mask.needsUpdate=true;
    const composite=createDocumentColorComposite(mask,mask,mask),u=composite.uniforms;
    u.baseFill.value=target.textures[0];u.baseContour.value=target.textures[1];
    u.maskBounds.value.set(0,0,2,1);u.surface.value.set(0,0,2,1);u.backdropSize.value.set(2,1);
    u.acMode.value=2;u.acCoreLock.value=true;u.acSharp.value=true;
    const quad=new FullScreenQuad(composite.material),output=new T.WebGLRenderTarget(2,1,{depthBuffer:false});
    renderer.setRenderTarget(output);quad.render(renderer);
    const glyphs=new Uint8Array(8);renderer.readRenderTargetPixels(output,0,0,2,1,glyphs);
    // Wrapped captions, field values and symbols share the same glyph rasterizer.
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
    // A real monochrome SVG shares the document coverage raster, including strokes.
    const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
    icon.setAttribute('aria-hidden','true');icon.setAttribute('viewBox','0 0 20 20');
    icon.style.cssText='display:block;width:40px;height:40px;color:rgb(255,0,0);fill:none;stroke:currentColor;stroke-width:2px;overflow:hidden';
    icon.innerHTML='<rect x="4" y="4" width="12" height="12" rx="2"/><path d="M7 10H13"/>';
    host.append(icon);
    const plan=readSvgCoverage(icon,icon.getBoundingClientRect());
    if(!plan)throw Error('Decorative SVG coverage was rejected: '+getComputedStyle(icon).cssText);
    const maskCanvas=document.createElement('canvas');
    const symbol={element:icon,first:true,stroke:0,x:0,y:0,width:40,height:40,symbol:{key:plan.key,draw:(ctx,x,y,ink)=>rasterSvgCoverage(ctx,plan,x,y,ink)}};
    const svgDrawn=rasterDocumentGlyphMask(maskCanvas,{x:0,y:0,width:40,height:40,runs:[symbol]},1);
    const pixels=maskCanvas.getContext('2d');const alpha=(x,y)=>pixels.getImageData(x,y,1,1).data[3];
    const svgPixels=[alpha(0,0),alpha(8,20),alpha(20,20),alpha(20,12)];
    host.style.marginLeft='30px';const moved=readSvgCoverage(icon,icon.getBoundingClientRect());
    icon.lastElementChild.setAttribute('stroke','blue');const incompatible=readSvgCoverage(icon,icon.getBoundingClientRect());
    const symbols={drawn:svgDrawn,pixels:svgPixels,translationReusesGeometry:plan.key===moved?.key,rejectsMulticolor:!incompatible};
    host.remove();style.remove();
    document.body.textContent=JSON.stringify({raw,rawGlow,mappedRaw,mapped,restored,restoredGlow,glyphs:[...glyphs],measured,colors,symbols,dropdownResult});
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
  assert.deepEqual(result.colors.fill,[1,0,0,0.25]);
  assert.deepEqual(result.colors.border,[0,1,0,0.65]);
  assert.deepEqual(result.colors.clear,[0,0,0,0]);
  assert.deepEqual(result.colors.opaque,[0,0,1,1]);
  assert.deepEqual(result.colors.legacy,[1,0,0,0.25]);
  assert.equal(result.colors.other,undefined);
  assert.deepEqual(result.symbols.drawn,[0]);
  assert.deepEqual(result.symbols.pixels,[0,255,255,0]);
  assert.equal(result.symbols.translationReusesGeometry,true);
  assert.equal(result.symbols.rejectsMulticolor,true);
  assert.deepEqual(result.dropdownResult,{menuText:['Global dimming'],value:'local',removed:true,focus:true});
  assert.ok(result.measured[0].texts.length>1,'fixture must actually wrap the slider caption');
  assert.ok(result.measured[2].texts.length>1,'fixture must actually wrap the dropdown caption');
  for(const item of result.measured)assert.deepEqual(item.drawn,[0],JSON.stringify(item));
  assert.equal(result.measured[0].texts[0].endsWith(' '),false,'invisible line-ending space must not enter the glyph mask');
  assert.deepEqual(result.measured[3].texts,['  Preserved  spaces  '],'visible preserved whitespace must survive');
 }finally{rmSync(folder,{recursive:true,force:true});}
});
