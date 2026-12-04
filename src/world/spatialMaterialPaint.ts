import {DataTexture,Vector2,type Material,type Texture} from 'three';
import {acquireTextWallpaper,screenSpatialPalette} from '../scene/documentWallpaper.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import type {TextPalette} from '../properties/textPalette.ts';

const empty=new DataTexture(new Uint8Array([0,0,0,0]),1,1);
empty.needsUpdate=true;
const viewport={value:new Vector2(1,1)};
export function bindWorldSpatialViewport(width:number,height:number){viewport.value.set(width,height);}

type TextureUniform={readonly value:Texture};
type NumberUniform={readonly value:number};
const emission=new WeakMap<Material,{field:TextureUniform;ready:NumberUniform}>();
const emissionMasks=new WeakMap<Material,{gain:{value:number};state:{source?:{field:TextureUniform;ready:NumberUniform}}}>();
const bloomViewport={value:new Vector2(1,1)};
export function bindWorldSpatialBloomViewport(width:number,height:number){bloomViewport.value.set(width,height);}

export function paintWorldSpatialEmission(original:Material,mask:Material,intensity:number){
 const source=emission.get(original),existing=emissionMasks.get(mask);
 if(existing){existing.gain.value=intensity;existing.state.source=source;return;}
 if(!source)return;
 const gain={value:intensity},state:{source?:typeof source}={source};
 emissionMasks.set(mask,{gain,state});
 bindField(mask,
  {get value(){return state.source?.field.value??empty;}},
  {get value(){return state.source?.ready.value??0;}},
  gain,bloomViewport,true);
}

function bindField(material:Material,field:TextureUniform,ready:NumberUniform,weight:NumberUniform,dimensions:typeof viewport,isEmission=false){
 const before=material.onBeforeCompile,programKey=material.customProgramCacheKey();
 material.onBeforeCompile=(shader,renderer)=>{
  before.call(material,shader,renderer);
  Object.assign(shader.uniforms,{spatialWorldField:field,spatialWorldReady:ready,spatialWorldWeight:weight,spatialWorldViewport:dimensions});
  shader.fragmentShader=SCENE_COLOR_SPACE_GLSL+`
uniform sampler2D spatialWorldField;
uniform float spatialWorldReady, spatialWorldWeight;
uniform vec2 spatialWorldViewport;
`+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
if(spatialWorldReady>.5 && spatialWorldWeight>=0.0){
 vec4 fieldSample=texture2D(spatialWorldField,gl_FragCoord.xy/spatialWorldViewport);
 diffuseColor.rgb=${isEmission?'linearColour(fieldSample.rgb)*fieldSample.a*spatialWorldWeight':'mix(diffuseColor.rgb,linearColour(fieldSample.rgb)*spatialWorldWeight,fieldSample.a)'};
}`);
 };
 material.customProgramCacheKey=()=>programKey+(isEmission?'|world-spatial-emission':'|world-spatial-fill');
 material.needsUpdate=true;
}

/** The graph's existing materials sample the same wallpaper attachment as its labels. */
export function createWorldSpatialPaint(){
 let frame:ReturnType<typeof acquireTextWallpaper>|undefined,key='';
 const materials=new WeakMap<Material,{value:number}>();
 const field={get value(){return frame?.colorTextures?.[0]??empty;}};
 const ready={get value(){return frame?.colorTextures?1:0;}};
 const glowField={get value(){return frame?.colorTextures?.[2]??empty;}};
 const glow={field:glowField,ready};
 return {
  update(palette?:TextPalette){
   const source=screenSpatialPalette(palette),next=JSON.stringify(source)??'';
   if(next===key)return;
   key=next;
   const previous=frame;frame=source&&acquireTextWallpaper(source,true);previous?.release();
  },
  apply(material:Material,automatic:boolean|undefined,brightness=1){
   const current=materials.get(material);
   if(current){current.value=automatic?brightness:-1;return;}
   if(!automatic)return;
   const weight={value:brightness};materials.set(material,weight);
   bindField(material,field,ready,weight,viewport);
  },
  applyGlow(material:Material,automatic:boolean){
   if(automatic)emission.set(material,glow);else emission.delete(material);
  },
 };
}
