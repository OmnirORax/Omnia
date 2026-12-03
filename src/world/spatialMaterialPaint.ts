import {DataTexture,Vector2,type Material} from 'three';
import {acquireTextWallpaper,screenSpatialPalette} from '../scene/documentWallpaper.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import type {TextPalette} from '../properties/textPalette.ts';

const empty=new DataTexture(new Uint8Array([0,0,0,0]),1,1);
empty.needsUpdate=true;
const viewport={value:new Vector2(1,1)};
export function bindWorldSpatialViewport(width:number,height:number){viewport.value.set(width,height);}

/** The graph's existing materials sample the same wallpaper attachment as its labels. */
export function createWorldSpatialPaint(){
 let frame:ReturnType<typeof acquireTextWallpaper>|undefined,key='';
 const materials=new WeakMap<Material,{value:number}>();
 const field={get value(){return frame?.colorTextures?.[0]??empty;}};
 const ready={get value(){return frame?.colorTextures?1:0;}};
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
   const before=material.onBeforeCompile,programKey=material.customProgramCacheKey();
   material.onBeforeCompile=(shader,renderer)=>{
    before.call(material,shader,renderer);
    Object.assign(shader.uniforms,{spatialWorldField:field,spatialWorldReady:ready,spatialWorldWeight:weight,spatialWorldViewport:viewport});
    shader.fragmentShader=SCENE_COLOR_SPACE_GLSL+`
uniform sampler2D spatialWorldField;
uniform float spatialWorldReady, spatialWorldWeight;
uniform vec2 spatialWorldViewport;
`+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
if(spatialWorldReady>.5 && spatialWorldWeight>=0.0){
 vec4 fieldSample=texture2D(spatialWorldField,gl_FragCoord.xy/spatialWorldViewport);
 diffuseColor.rgb=mix(diffuseColor.rgb,linearColour(fieldSample.rgb)*spatialWorldWeight,fieldSample.a);
}`);
   };
   material.customProgramCacheKey=()=>programKey+'|world-spatial-fill';
   material.needsUpdate=true;
  },
 };
}
