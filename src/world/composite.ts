import {createNodeBatches} from './nodeBatches.ts';
import {effectiveMotifGlow} from '../scene/imageV2Settings.ts';
import {bindWorldSpatialViewport} from './spatialMaterialPaint.ts';
import {WORLD_TEXT_LAYER,withoutWorldText,renderWorldText,bindWorldText,observeWorldTextCenter} from './textPass.ts';
import {visibleTextCenter} from '../text/visibleTextCenter.ts';
import type {WallpaperComposite} from '../scene/wallpaper.ts';
import {RENDER_BUDGET,budgetPixelRatio,sceneSampleCount} from '../renderBudget.ts';
import * as THREE from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {SceneGlow} from '../sceneGlow.ts';
import {createWorldACGlow,worldACMode,worldACLabelsEnabled,type WorldACMode} from './acGlow.ts';
import {activeUiEmission,activeACGlow} from '../properties/uiEmission.ts';
import {supportsACGpu} from '../text/uiEmissionGpuPropagation.ts';
import {createWorldKernelComparison,worldKernelMode} from './kernelComparison.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import {defaultSettings} from '../composer/runtime/workspaceActions.ts';
/** Shared graph glow and native-resolution wallpaper composition. */
export function createSceneComposite(renderer:THREE.WebGLRenderer,scene:THREE.Scene,camera:THREE.PerspectiveCamera){
 const batches=createNodeBatches();
 const appearance=defaultSettings().appearance;camera.layers.enable(WORLD_TEXT_LAYER);
 scene.background=new THREE.Color(appearance.theme==='neon'?appearance.background:0x101927);
 let composer:EffectComposer|null=null,bloom:SceneGlow|null=null,output:OutputPass|null=null;
 let ac:ReturnType<typeof createWorldACGlow>|undefined,palette:TextPalette|undefined;
 let kernel:ReturnType<typeof createWorldKernelComparison>;
 const search=typeof location==='undefined'?'':location.search,kernelMode=worldKernelMode(search);
 const explicitACMode=worldACMode(search),activeACMode=worldACMode(search,true),includeACLabels=worldACLabelsEnabled(search);
 let graphACActive=false,labelACActive=false,pipelineACMode:WorldACMode|undefined,acSupported:boolean|undefined,acFailed=false;
 const defaultMode=!new URLSearchParams(search).has('worldac');
 let nodeActive=false,binderActive=false,sameWallpaper=true;
 const updateNodeSpread=()=>{
  if(!defaultMode||acFailed||!bloom)return;
  const supported=(nodeActive||binderActive)&&(acSupported??=supportsACGpu(renderer));
  bloom.setNodeSpread(supported&&nodeActive?effectiveMotifGlow(palette,'nodeGlow'):undefined,width,height,!!wallpaper?.visible,
   supported&&binderActive?effectiveMotifGlow(palette,'binderGlow'):undefined,sameWallpaper);
 };
 const selectedACMode=()=>{
  const requested=(graphACActive||includeACLabels&&labelACActive)?activeACMode:explicitACMode;
  return requested&&!acFailed&&(acSupported??=supportsACGpu(renderer))?requested:undefined;
 };
 // Quest's mobile depth resolve can leave the label pass with an invalid
 // sampled depth texture. Use the same graph pass with a direct depth
 // attachment rather than adding an extra draw or changing label occlusion.
 const directDepth=/OculusBrowser|Quest|OmniumQuest/i.test(globalThis.navigator?.userAgent??'');
 let wallpaper:WallpaperComposite|null=null,pipelineWallpaper=false,pipelineGlow=false,width=1,height=1,failed=false,cached=false;
 let cachedDepth:THREE.DepthTexture|null=null;
 const textCenter=observeWorldTextCenter(scene,camera);
 const graphRatio=()=>budgetPixelRatio(width,height,window.devicePixelRatio,RENDER_BUDGET.scenePixels,RENDER_BUDGET.maxSceneDpr);
  const disposeBloom = () => {
    cached=false;cachedDepth=null;
    bloom?.dispose();
    output?.dispose();
    composer?.dispose();
    bloom = null;ac=undefined;kernel=undefined;
    output = null;
    composer = null;
  };
 return {
 setWallpaper(value:WallpaperComposite){wallpaper=value;cached=false;},
    renderWallpaperOnly(){
      if(!cached||!composer||!wallpaper?.visible||failed)return false;
      try{wallpaper.renderComposite(composer.readBuffer.texture,ac?.frame??bloom?.nodeFrame);if(cachedDepth&&!kernel?.haloOnly)renderWorldText(renderer,scene,camera,cachedDepth,!!ac&&includeACLabels);return true;}
      catch(error){cached=false;console.warn('Wallpaper-only composition failed',error);return false;}
    },
    setGlowPalette(value?:TextPalette,activeGraph=false,activeNode=activeGraph,activeBinder=false,sharedSource=true){palette=value;nodeActive=activeNode;binderActive=activeBinder;sameWallpaper=sharedSource;updateNodeSpread();graphACActive=activeGraph&&!!activeACGlow(activeUiEmission(value));cached=false;ac?.configure(palette,width,height);kernel?.configure?.(palette,width,height);},
    setLabelACActive(active:boolean){labelACActive=active;cached=false;},
    refreshTextCenter:textCenter.refresh,
    resize(w: number, h: number) {
      width = w;
      height = h;cached=false;updateNodeSpread();cachedDepth=null;
      ac?.configure(palette,width,height);kernel?.configure?.(palette,width,height);
      textCenter.refresh();
      // Graph AA/glow remain budgeted independently of final wallpaper/text output.
      if (composer) { composer.setPixelRatio(graphRatio()); composer.setSize(w, h); }
    },
    render() {
      cached=false;cachedDepth=null;
      const nativeWallpaper=Boolean(wallpaper?.visible),glow=appearance.theme==='neon'&&appearance.glow>0,mode=glow?selectedACMode():undefined;
      if(composer&&(pipelineWallpaper!==nativeWallpaper||pipelineGlow!==glow||pipelineACMode!==mode))disposeBloom();
      if (!failed) {
        try {
          if (!composer) {
            const target = new THREE.WebGLRenderTarget(width, height, {
              type: THREE.HalfFloatType,
              samples: sceneSampleCount(renderer.capabilities.maxSamples,directDepth),
            });
            target.depthTexture=new THREE.DepthTexture(width,height,THREE.UnsignedIntType);
            composer = new EffectComposer(renderer, target);
            composer.addPass(new RenderPass(scene, camera));
            if(glow){
              if(mode){ac=createWorldACGlow(renderer,mode,nativeWallpaper,includeACLabels);ac.configure(palette,width,height);}
              kernel=kernelMode?createWorldKernelComparison(renderer,kernelMode):undefined;
              kernel?.configure?.(palette,width,height);
              bloom = new SceneGlow(scene, camera, target.samples,ac,kernel);
              bloom.configure(appearance.glow, appearance.glowSpread);updateNodeSpread();composer.addPass(bloom);
            }
            if(!nativeWallpaper){output = new OutputPass();composer.addPass(output);}
            composer.renderToScreen=!nativeWallpaper;
            composer.setPixelRatio(graphRatio());composer.setSize(width, height);
            pipelineWallpaper=nativeWallpaper;pipelineGlow=glow;pipelineACMode=mode;
          }
          const {width:graphWidth,height:graphHeight,depthTexture:depth}=composer.readBuffer;
          bindWorldSpatialViewport(graphWidth,graphHeight);
          const drawGraph=()=>composer!.render();
          const renderGraph=()=>defaultMode&&!kernel&&!ac?batches.render(renderer,scene,camera,drawGraph):drawGraph();
          // Geometry stays fixed while these synchronous passes swap only
          // layers and materials. Recompute once per frame, even during drag.
          const auto=scene.matrixWorldAutoUpdate;
          if(auto&&!renderer.xr?.isPresenting){
            scene.updateMatrixWorld();
            scene.matrixWorldAutoUpdate=false;
          }
          try{
            if(nativeWallpaper&&wallpaper){
              const background=scene.background,clear=renderer.getClearColor(new THREE.Color()),alpha=renderer.getClearAlpha();
              try{
                scene.background=null;renderer.setClearColor(0,0);
                withoutWorldText(camera,()=>wallpaper!.without(renderGraph));
              }finally{scene.background=background;renderer.setClearColor(clear,alpha);}
              // Composite a native-resolution image after graph-only AA/glow. Apply
              // output colour conversion once, in the wallpaper's final shader.
              wallpaper.renderComposite(composer.readBuffer.texture,ac?.frame??bloom?.nodeFrame);
            }else withoutWorldText(camera,renderGraph);
            if(depth&&!kernel?.haloOnly)renderWorldText(renderer,scene,camera,depth,!!ac&&includeACLabels);
          }finally{scene.matrixWorldAutoUpdate=auto;}
          cached=nativeWallpaper;cachedDepth=depth;
          if(ac){const status=ac.profileOverflow?'capacity-fallback':String(ac.activeProfiles);if(renderer.domElement.dataset.worldACFields!==status)renderer.domElement.dataset.worldACFields=status;}
          else if(renderer.domElement.dataset.worldACFields!==undefined)delete renderer.domElement.dataset.worldACFields;
          if(!kernelMode){const status=ac?'ac-'+mode:bloom?.nodeSpreadActive?'node-spread':glow?'legacy':'disabled';if(renderer.domElement.dataset.worldGlowMode!==status)renderer.domElement.dataset.worldGlowMode=status;}
          if(kernelMode){
            // Publish only after a complete frame. Distinguish unsupported
            // hardware and disabled glow from a successful comparison draw.
            const status=kernel?(kernelMode.controls?(kernel.controlsActive?(kernelMode.sources?'sources':'controls'):'controls-no-ac'):kernel.response?'response':'kernel'):glow?'legacy-fallback':'disabled';
            if(renderer.domElement.dataset.worldGlowMode!==status){renderer.domElement.dataset.worldGlowMode=status;console.info('World glow comparison:',status);}
            if(kernel?.diagnostics){const details=JSON.stringify(kernel.diagnostics);if(renderer.domElement.dataset.worldGlowTuning!==details)renderer.domElement.dataset.worldGlowTuning=details;}
          }
          return;
        } catch(error) {
          if(mode||kernelMode||bloom?.nodeSpreadActive)console.warn('World AC rendering failed',error);
          if(kernelMode)renderer.domElement.dataset.worldGlowMode='render-failed';
          // If the device rejects the AC shader or target, retry once through
          // the existing bloom path instead of permanently losing compositing.
          if(mode||bloom?.nodeSpreadActive){acFailed=true;disposeBloom();renderer.setRenderTarget(null);this.render();return;}
          failed = true;disposeBloom();renderer.setRenderTarget(null);
        }
      }
      if(visibleTextCenter.enabled)bindWorldText(renderer);
      const outputSize=renderer.getDrawingBufferSize(new THREE.Vector2());
      bindWorldSpatialViewport(outputSize.x,outputSize.y);
      renderer.render(scene, camera);
    },
 dispose(){batches.dispose();textCenter.dispose();disposeBloom();}
 };
}
