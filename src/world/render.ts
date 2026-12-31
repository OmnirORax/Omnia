import {textPixelRatio} from '../textureGlow.ts';
import * as T from 'three';
import { createWallpaper } from '../scene/wallpaper.ts';
import {createSceneComposite} from './composite.ts';
import { sceneOutputPixelRatio } from '../renderBudget.ts';

/** Wallpaper and shared graph composition, without decorative VFX. */
export function createPipeline(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.PerspectiveCamera,request:()=>void,requestRipple:()=>void=request){
 const wallpaper=createWallpaper(scene,request,renderer,requestRipple),appearance=createSceneComposite(renderer,scene,camera);
 appearance.setWallpaper(wallpaper);
 let width=1,height=1,native=false,lastDpr=devicePixelRatio;
 const gl=renderer.getContext(),limits=gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
 const maxWidth=Math.min(limits[0],renderer.capabilities.maxTextureSize,gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)),maxHeight=Math.min(limits[1],renderer.capabilities.maxTextureSize,gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
 const size=()=>{
  // Wide desktop viewports must reduce render density, not let GL clip the view.
  lastDpr=devicePixelRatio;
  let ratio=Math.min(sceneOutputPixelRatio(width,height,lastDpr,wallpaper.visible),maxWidth/width,maxHeight/height);
  renderer.setDrawingBufferSize(width,height,ratio);
  // Some browser/GPU combinations impose a smaller default framebuffer limit.
  const actual=Math.min(gl.drawingBufferWidth/Math.max(1,renderer.domElement.width),gl.drawingBufferHeight/Math.max(1,renderer.domElement.height));
  if(actual>0&&actual<1){ratio*=actual;renderer.setDrawingBufferSize(width,height,ratio);}
  textPixelRatio.value=renderer.getPixelRatio();wallpaper.resize(width,height);appearance.resize(width,height);
 };
 // A monitor/DPI transition may leave the CSS box unchanged; resize observers alone miss it.
 let resolution:MediaQueryList;
 const monitorChanged=()=>{resolution?.removeEventListener('change',monitorChanged);resolution=matchMedia(`(resolution: ${devicePixelRatio}dppx)`);resolution.addEventListener('change',monitorChanged);request();};
 resolution=matchMedia(`(resolution: ${devicePixelRatio}dppx)`);resolution.addEventListener('change',monitorChanged);
 return {wallpaper,
  renderWallpaperOnly:()=>lastDpr===devicePixelRatio&&native===wallpaper.visible&&appearance.renderWallpaperOnly(),
  refreshTextCenter:appearance.refreshTextCenter,
  setGlowPalette:appearance.setGlowPalette,
  setLabelACActive:appearance.setLabelACActive,
  resize(w:number,h:number){width=Math.max(1,w);height=Math.max(1,h);size();},
  render(){if(native!==wallpaper.visible||lastDpr!==devicePixelRatio){native=wallpaper.visible;size();}appearance.render();},
  dispose(){resolution.removeEventListener('change',monitorChanged);appearance.dispose();wallpaper.dispose();}
 };
}
