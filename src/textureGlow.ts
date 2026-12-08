import {imagePixelFieldContourGLSL} from './scene/imagePixelColorField.ts';
import {imagePixelInnerEdgeGLSL,pixelContourValue} from './properties/imagePixelContour.ts';
import {acquireTextWallpaper} from './scene/documentWallpaper.ts';
import {visibleTextCenter} from './text/visibleTextCenter.ts';
import {SCENE_COLOR_SPACE_GLSL} from './scene/pulse.ts';
import {activeUiEmission,uiEmissionMathGLSL} from './properties/uiEmission.ts';
import {acCoreSettings,acEmissionCompositeGLSL} from './text/uiEmissionACComposite.ts';
import {TEXT_EMISSION_THRESHOLD} from './properties/textGlow.ts';
import type {TextPalette} from './properties/textPalette.ts';
import * as T from 'three';
import {attachMaterialCoverage,declareGlowDetail} from './materialCoverage.ts';
export const TEXT_STEM_PIXELS=3;
export const textPixelRatio={value:1};
/** One existing RGBA texture stores clean coverage and authored halo coverage.
 * Opaque storage avoids canvas premultiplication corrupting the data channels. */
export function packGlowCoverage(clean:Uint8ClampedArray,halo:Uint8ClampedArray){
 if(clean.length!==halo.length||clean.length%4)throw Error('Mismatched glow coverage');
 for(let i=0;i<halo.length;i+=4){const shadow=halo[i+3];halo[i]=clean[i+3];halo[i+1]=shadow;halo[i+2]=0;halo[i+3]=255;}
}
const wallpaperViewport={value:new T.Vector2(1,1)};
const wallpaperTextBounds={value:new T.Vector4(0,0,1,1)};
export function bindTextWallpaper(width:number,height:number){
 wallpaperViewport.value.set(width,height);
 if(visibleTextCenter.enabled){const {left,top,right,bottom}=visibleTextCenter.bounds;wallpaperTextBounds.value.set(left,1-bottom,right-left,bottom-top);}
}
const emptyPattern=new T.DataTexture(new Uint8Array([255,255,255,255]),1,1);emptyPattern.needsUpdate=true;
type State={acEnabled:{value:boolean};acLocked:{value:boolean};acCap:{value:boolean};acTuning:{value:T.Vector4};imageFrame?:ReturnType<typeof acquireTextWallpaper>;fixedGlow:{value:boolean};manualFill:{value:boolean};contourWidth:{value:number};debug:{value:boolean};detail:{value:number};color:{value:T.Color};paletteKey?:string};
const sizes=new WeakMap<T.Material,State>();
export function updateTextureGlowSize(material:T.MeshBasicMaterial){
 const state=sizes.get(material),image=material.map?.image as {width:number;height:number}|undefined;
 if(state&&image)state.detail.value=TEXT_STEM_PIXELS/Math.max(1,image.height);
}
export function updateTextureGlowColor(material:T.Material,color:T.ColorRepresentation){sizes.get(material)?.color.value.set(color);}
export function updateTextureTextPalette(material:T.Material,palette?:TextPalette,fixedGlow=false,manualFill=false,inactiveFieldPalette?:TextPalette){
 const state=sizes.get(material);if(!state)return;
 const ac=acCoreSettings(activeUiEmission(palette));
 state.acEnabled.value=ac.enabled;state.acLocked.value=ac.locked;state.acCap.value=ac.cap;state.acTuning.value.set(...ac.tuning);
 const retained=!palette&&state.imageFrame&&inactiveFieldPalette?.version===2?inactiveFieldPalette:undefined;
 palette??=retained;
 state.fixedGlow.value=fixedGlow||!!retained;
 state.manualFill.value=manualFill||!!retained;
 state.contourWidth.value=pixelContourValue('width',palette?.pixelContourTuning);
 state.debug.value=!!palette?.debugPattern;
 const key=palette?JSON.stringify(palette):'';if(state.paletteKey===key)return;
 const previous=state.imageFrame;
 state.imageFrame=palette?acquireTextWallpaper(palette,true):undefined;
 if(!!previous!==!!state.imageFrame||!!previous?.colorField!==!!state.imageFrame?.colorField)material.needsUpdate=true;
 previous?.release();state.paletteKey=key;
}
/** Ordinary text and V2 share the original glyph/halo coverage. */
export function packedTextureGlow(material:T.MeshBasicMaterial){
 const state:State={acEnabled:{value:false},acLocked:{value:true},acCap:{value:false},acTuning:{value:new T.Vector4(1,0,0,0)},fixedGlow:{value:false},manualFill:{value:false},contourWidth:{value:1},debug:{value:false},detail:{value:0},color:{value:material.color.clone()}};
 material.addEventListener('dispose',()=>{state.imageFrame?.release();state.imageFrame=undefined;});
 sizes.set(material,state);updateTextureGlowSize(material);declareGlowDetail(material,state.detail);
 attachMaterialCoverage(material,target=>{
  const before=target.onBeforeCompile;
  target.onBeforeCompile=(shader,renderer)=>{
   before.call(target,shader,renderer);
   shader.uniforms.glowInkColor=state.color;
   const imagePixels=target===material&&!!state.imageFrame,field=imagePixels&&state.imageFrame?.colorField;
   if(imagePixels){
    const fieldTexture=(index:number,base=false)=>({get value(){const frame=state.imageFrame;return (base?frame?.baseColorTextures:frame?.colorTextures)?.[index]??frame?.colorTextures?.[index]??emptyPattern;}});
    Object.assign(shader.uniforms,{textACEnabled:state.acEnabled,textACLocked:state.acLocked,textACCap:state.acCap,textACTuning:state.acTuning,textFixedGlow:state.fixedGlow,textManualFill:state.manualFill,textPixelContourWidth:state.contourWidth,textPatternDebug:state.debug,
     wallpaperViewport,wallpaperTextBounds,
     imagePixelFrame:{get value(){return state.imageFrame?.texture.value??emptyPattern;}},
     imagePixelFrameReady:{get value(){const frame=state.imageFrame;return Number(field?!!frame?.colorTextures&&(!frame.layered||!!frame.baseColorTextures):!!frame?.texture.value);}},
     imagePixelCentered:{get value(){return !!state.imageFrame?.centered;}},imagePixelLayered:{get value(){return !!state.imageFrame?.layered;}},
     fieldFill:fieldTexture(0),fieldContour:fieldTexture(1),fieldGlow:fieldTexture(2),
     baseFieldFill:fieldTexture(0,true),baseFieldContour:fieldTexture(1,true),baseFieldGlow:fieldTexture(2,true),
    });
   }
   const coverage=target===material?`
    float clean=coverage.r;
    float halo=max(0.0,coverage.g-clean);
    vec3 ink=diffuseColor.rgb,glow=glowInkColor;
    ${field?`bool localContour=false;
    vec3 contourColour=vec3(0.0);
    vec4 fieldOutline=vec4(0.0);
    if(imagePixelFrameReady>.5&&(!textManualFill||!textFixedGlow)){
     vec2 screenUV=gl_FragCoord.xy/wallpaperViewport;
     vec2 motifUV=imagePixelCentered?(screenUV-wallpaperTextBounds.xy)/wallpaperTextBounds.zw:screenUV;
     bool inside=all(greaterThanEqual(motifUV,vec2(0.0)))&&all(lessThanEqual(motifUV,vec2(1.0)));
     bool useMotif=!imagePixelLayered||inside&&texture2D(fieldFill,motifUV).a>0.0;
     vec3 fieldInk=useMotif?texture2D(fieldFill,motifUV).rgb:texture2D(baseFieldFill,screenUV).rgb;
     fieldOutline=useMotif?texture2D(fieldContour,motifUV):texture2D(baseFieldContour,screenUV);
     localContour=!textACEnabled&&!textManualFill&&imagePixelFieldHasContour(fieldOutline);
     contourColour=fieldOutline.rgb;
     if(!textManualFill)ink=linearColour(fieldInk);
     if(!textFixedGlow){
      vec4 fieldEmission=useMotif?texture2D(fieldGlow,motifUV):texture2D(baseFieldGlow,screenUV);
      glow=linearColour(fieldEmission.rgb)*fieldEmission.a;
     }
    }
    if(textACEnabled&&imagePixelFrameReady>.5&&(!textACLocked||(!textManualFill&&textACTuning.w>0.0)))
     ink=acCoreInk(displayColour(ink),textACLocked,textACTuning.x,textACTuning.y,textACCap,textACTuning.z,textManualFill?0.0:textACTuning.w);
    float innerContour=0.0,fill=1.0;
    if(localContour&&!textPatternDebug){
     vec2 radius=1.5*textPixelContourWidth/vec2(textureSize(map,0));
     vec2 dx=vec2(radius.x,0.0),dy=vec2(0.0,radius.y);
     float left=texture2D(map,vMapUv-dx,-0.5).r,right=texture2D(map,vMapUv+dx,-0.5).r;
     float below=texture2D(map,vMapUv-dy,-0.5).r,above=texture2D(map,vMapUv+dy,-0.5).r;
     float core=min(min(left,right),min(below,above));
     innerContour=imagePixelInnerEdge(clean,core);
     halo*=imagePixelFieldHalo(fieldOutline,clean);
     fill=imagePixelFieldFill(fieldOutline,1.0);
     halo=min(halo,1.0-clean);
    }
    float inkCoverage=clean*fill;`:'float inkCoverage=clean;'}
    halo*=step(${TEXT_EMISSION_THRESHOLD},max(glow.r,max(glow.g,glow.b)));
    float total=inkCoverage+halo${field?'+innerContour':''};
    ${field?`if(innerContour>0.0)
     diffuseColor.rgb=(ink*inkCoverage+linearColour(contourColour)*innerContour+glow*halo)/max(total,.00001);
    else`:''}
    diffuseColor.rgb=(ink*inkCoverage+glow*halo)/max(total,.00001);
    diffuseColor.a*=total;
    ${imagePixels&&!field?`if(imagePixelFrameReady>.5){
     vec2 uv=gl_FragCoord.xy/wallpaperViewport;
     if(imagePixelCentered)uv=(uv-wallpaperTextBounds.xy)/wallpaperTextBounds.zw;
     vec4 pixel=texture2D(imagePixelFrame,uv);
     diffuseColor.rgb=linearColour(pixel.rgb/max(pixel.a,.00001));
     diffuseColor.a=max(diffuseColor.a,0.4*opacity)*pixel.a;
    }`:''}
   `:'diffuseColor.a*=coverage.r;';
   const wallpaperShader=imagePixels?SCENE_COLOR_SPACE_GLSL+uiEmissionMathGLSL+acEmissionCompositeGLSL+`uniform bool textACEnabled,textACLocked,textACCap;uniform vec4 textACTuning;uniform vec2 wallpaperViewport;uniform vec4 wallpaperTextBounds;
    uniform bool imagePixelCentered,imagePixelLayered,textFixedGlow,textPatternDebug,textManualFill;
    uniform float imagePixelFrameReady,textPixelContourWidth;uniform sampler2D imagePixelFrame;
    uniform sampler2D fieldFill,fieldContour,fieldGlow,baseFieldFill,baseFieldContour,baseFieldGlow;`+imagePixelFieldContourGLSL+imagePixelInnerEdgeGLSL:'';
   shader.fragmentShader=wallpaperShader+'uniform vec3 glowInkColor;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
    #ifdef USE_MAP
    vec4 coverage=texture2D(map,vMapUv,${target===material?'-0.5':'0.0'});
    ${coverage}
    #endif
   `);
  };
  target.customProgramCacheKey=()=>target===material?`omnium.packed-text-glow.base.v38.${Number(!!state.imageFrame)}.${Number(!!state.imageFrame?.colorField)}`:'omnium.packed-text-glow.mask.v3';
 });
}
