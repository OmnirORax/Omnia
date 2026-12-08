import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import * as THREE from 'three';
import {AxisWheelDrawing} from '../../src/composer/runtime/ui/AxisWheelDrawing.tsx';
import {DEFAULT_AC_GLOW, DEFAULT_UI_EMISSION} from '../../src/properties/uiEmission.ts';
import {createDocumentWallpaper} from '../../src/scene/documentWallpaper.ts';
import {createWallpaperSampling} from '../../src/scene/wallpaperSample.ts';
import type {AutoColorRule} from '../../src/scene/autoColors.ts';
import type {TextPalette} from '../../src/properties/textPalette.ts';
import {createSpatialPaintDiscovery} from '../../src/ui/spatialPaintDiscovery.ts';
import {snapshotSvgCoverage} from '../../src/ui/nativeSvgCoverage.ts';
import {createSpatialNativeInk} from '../../src/ui/spatialNativeInk.ts';
import '../../src/ui/spatialGpuChrome.css';

const frame = () => new Promise(requestAnimationFrame);
const assert = (condition: unknown, detail: unknown) => {if (!condition) throw Error(JSON.stringify(detail));};

async function productionEnrollment() {
 const owner = document.createElement('section');
 owner.style.cssText = 'position:fixed;left:8px;top:8px;width:280px;height:220px;color:#2453d2;font:16px sans-serif';
 const iconHost = document.createElement('div'), label = document.createElement('span');
 iconHost.style.cssText = 'position:absolute;left:24px;top:36px;width:140px;height:140px';
 label.textContent = 'Shared text before and after the SVG';
 owner.append(label,iconHost);
 document.body.append(owner);
 const root = createRoot(iconHost);
 flushSync(()=>root.render(<AxisWheelDrawing areas={[true,false,false,true]} rays={[
  {id:'x',kind:'axis',point:{x:1,y:0},selected:true},
  {id:'y',kind:'axis',point:{x:0,y:1},selected:false},
 ]}/>));
 const svg = iconHost.querySelector('svg')!;
 const renderer = new THREE.WebGLRenderer();
 const {uniforms} = createWallpaperSampling();
 const image = new THREE.DataTexture(new Uint8Array([48,178,224,255]),1,1);
 image.needsUpdate = true;
 uniforms.image.value = image;
 uniforms.imageAspect.value = innerWidth/innerHeight;
 uniforms.pulseTintLow.value.set(1,1,1);
 uniforms.imageTintEnabled.value=0;
 const wallpaper=createDocumentWallpaper(renderer,uniforms);
 wallpaper.resize(innerWidth,innerHeight);
 const discovery=createSpatialPaintDiscovery();
 const ink=createSpatialNativeInk(discovery);
 const uiEmission={...DEFAULT_UI_EMISSION,enabled:true,glow:{...DEFAULT_AC_GLOW,spread:0}};
 const palette:TextPalette={version:2,mode:'text',colors:['#30b2e0'],uiEmission};
 const update=(manual:AutoColorRule['manual'])=>ink.update({enabled:true,manual,imageV2:{uiEmission}},palette,{glow:0});
 const active=()=>svg.hasAttribute('data-spatial-gpu-svg');
 async function until(predicate:()=>boolean) {
  for(let i=0;i<120&&!predicate();i++)await frame();
  assert(predicate(), {metrics:ink.metrics, paint:[...discovery.elements].filter(entry=>entry.element===svg)
   .map(entry=>entry.parts.map(part=>ink.report(entry,part))), pane:owner.innerHTML.slice(0,1200)});
 }
 async function move() {
  owner.style.translate='0px 0px';
  // Settle the initial placement and presentation callbacks before the movement sample.
  for(let i=0;i<4;i++)await frame();
  const prior=ink.metrics;
  for(let i=0;i<12;i++){
   owner.style.translate=`${i+1}px 0px`;
   await frame();
   await frame();
  }
  const after=ink.metrics;
  owner.style.removeProperty('translate');
  await frame();
  await frame();
  return {
   measurements:after.measurements-prior.measurements, rasters:after.rasters-prior.rasters,
   snapshots:after.svg.snapshots-prior.svg.snapshots, decodes:after.svg.decodes-prior.svg.decodes,
   copies:after.copies-prior.copies,
  };
 }
 try {
  update(['icon']);
  discovery.start();
  await until(()=>label.hasAttribute('data-spatial-gpu-glyph'));
  assert(!active(),'Manual icons are still native.');
  assert(snapshotSvgCoverage(svg,280,280,2).reason?.includes('non-scaling'),'Unsupported stroke scaling stays native.');
  const textMovement=await move();
  update([]);
  assert(!active(),'Native SVG stays visible while decode is pending.');
  await until(active);
  const surfaces=owner.querySelectorAll<HTMLCanvasElement>('.spatial-ui-glyph-paint');
  assert(surfaces.length===1,'SVG and text use one pane surface.');
  const surface=surfaces[0], output=surface.getBoundingClientRect(), symbol=svg.getBoundingClientRect();
  const rgba=surface.getContext('2d')!.getImageData(Math.round(symbol.left-output.left),Math.round(symbol.top-output.top),140,140).data;
  const colored=rgba.some((alpha,index)=>index%4===3&&alpha>30&&rgba[index-1]>rgba[index-3]);
  assert(colored&&getComputedStyle(svg).opacity==='0','The shared compositor presents the SVG pixels before concealing native ink.');
  const mixedMovement=await move();
  assert(JSON.stringify(textMovement)===JSON.stringify(mixedMovement),{textMovement,mixedMovement});
  assert(!mixedMovement.snapshots&&!mixedMovement.rasters&&mixedMovement.copies>0,mixedMovement);
  const local=ink.metrics;
  iconHost.style.left='29px';
  await until(()=>ink.metrics.rasters>local.rasters);
  assert(ink.metrics.svg.decodes===local.svg.decodes,'Movement within a pane reuses the decoded bitmap.');

  const unchanged=ink.metrics.svg;
  svg.setAttribute('data-benchmark-state','unrelated');
  await until(()=>active()&&ink.metrics.svg.snapshots>unchanged.snapshots);
  assert(ink.metrics.svg.decodes===unchanged.decodes,'Unchanged resolved coverage must reuse the bitmap.');
  const hue=ink.metrics.svg;
  svg.style.color='#137a4c';
  await until(()=>active()&&ink.metrics.svg.snapshots>hue.snapshots);
  assert(ink.metrics.svg.decodes===hue.decodes,'A pure hue change must reuse coverage.');
  const old=ink.metrics.svg.decodes;
  const circle=svg.querySelector('circle')!;
  circle.setAttribute('r','.7');
  await until(()=>active()&&ink.metrics.svg.decodes>old);
  const decodesAfterGeometry=ink.metrics.svg.decodes;
  circle.style.stroke='red';
  await until(()=>!active());
  await until(()=>[...discovery.elements].some(entry=>entry.element===svg&&entry.parts.some(part=>
   ink.report(entry,part)?.reason.includes('independently colored'))));
  assert(label.hasAttribute('data-spatial-gpu-glyph'),'Native SVG fallback leaves text coverage active.');
  circle.style.removeProperty('stroke');
  await until(active);
  update(['text']);
  await until(()=>!active());
  assert(label.hasAttribute('data-spatial-gpu-glyph'),'Automatic glow still owns the text batch.');
  update(['text','textGlow']);
  await until(active);
  assert(!label.hasAttribute('data-spatial-gpu-glyph'),'Icon color can enroll while text and glow remain manual.');
  update(['icon']);
  await until(()=>!active());
  return {textMovement,mixedMovement,decodesAfterGeometry,retainedNativeColors:true,independentManualChannels:true};
 } finally {
  discovery.stop();
  root.unmount();
  owner.remove();
  wallpaper.dispose();
  image.dispose();
  renderer.dispose();
 }
}
Object.assign(window,{productionEnrollment});
