import * as T from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {createACGpuPropagation,type ACGpuField} from '../../src/text/uiEmissionGpuPropagation.ts';
import {createACPreview} from '../../src/text/uiEmissionPreview.ts';
import {createDocumentColorComposite} from '../../src/text/documentColorComposite.ts';
import {acEmissionCompositeGLSL} from '../../src/text/uiEmissionACComposite.ts';
import {uiEmissionMathGLSL,DEFAULT_AC_GLOW} from '../../src/properties/uiEmission.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../../src/scene/pulse.ts';
import type {GraphGlowExperiment} from '../../src/sceneGlow.ts';

/** Opt-in experiment. One source image and one propagation field for the whole graph. */
export function graphAC(renderer:T.WebGLRenderer,mode:'exact'|'preview',spread=12):GraphGlowExperiment{
 const source=new T.WebGLRenderTarget(1,1,{count:2,type:T.HalfFloatType,depthBuffer:false});
 const settings={...DEFAULT_AC_GLOW,spread,stops:0,uniform:0};
 const exact=createACGpuPropagation(renderer),preview=createACPreview(renderer);
 const dummy=new T.CanvasTexture(document.createElement('canvas'));
 const composite=createDocumentColorComposite(dummy,dummy,dummy),u=composite.uniforms;
 const encode=new T.ShaderMaterial({depthTest:false,depthWrite:false,glslVersion:T.GLSL3,
  uniforms:{rgb:{value:null},coverage:{value:null}},
  vertexShader:'out vec2 sampleUv;void main(){sampleUv=position.xy*.5+.5;gl_Position=vec4(position.xy,0,1);}',
  fragmentShader:`precision highp float;uniform sampler2D rgb,coverage;in vec2 sampleUv;
  layout(location=0) out vec4 raw;layout(location=1) out vec4 mask;
  ${SCENE_COLOR_SPACE_GLSL}
  void main(){float a=texture(coverage,sampleUv).r;vec3 light=texture(rgb,sampleUv).rgb;
  raw=vec4(a>0.0?displayColour(light/a):vec3(0),a);mask=vec4(a,0,0,a);}`});
 const mix=new T.ShaderMaterial({depthTest:false,depthWrite:false,
  uniforms:{base:{value:null},halo:{value:null},levels:{value:Array.from({length:12},()=>new T.Vector2())},approx:{value:false}},
  vertexShader:'varying vec2 sampleUv;void main(){sampleUv=position.xy*.5+.5;gl_Position=vec4(position.xy,0,1);}',
  fragmentShader:`uniform sampler2D base,halo;uniform vec2 levels[12];uniform bool approx;varying vec2 sampleUv;
  ${SCENE_COLOR_SPACE_GLSL}${uiEmissionMathGLSL}${acEmissionCompositeGLSL}
  void main(){vec4 b=texture2D(base,sampleUv);vec3 light=vec3(0);
  if(approx){for(int i=0;i<12;i++)light+=textureLod(halo,sampleUv,levels[i].x).rgb*levels[i].y;}
  else light=texture2D(halo,sampleUv).rgb;
  gl_FragColor=vec4(b.rgb+acResponse(light,0.0),b.a);}`});
 const quad=new FullScreenQuad(encode);
 let field:ACGpuField|undefined,revision=0;
 return {
  render(r,target,base,output){
   source.setSize(target.width,target.height);
   encode.uniforms.rgb.value=target.textures[0];encode.uniforms.coverage.value=target.textures[1];
   quad.material=encode;r.setRenderTarget(source);quad.render(r);
   u.mask.value=source.textures[1] as T.CanvasTexture;
   // Preview uses mask.image dimensions as its source extent.
   Object.assign(u.mask.value,{image:{width:source.width,height:source.height}});
   u.emissionFill.value=source.textures[0];u.baseFill.value=source.textures[0];
   u.surface.value.set(0,0,source.width,source.height);u.maskBounds.value.set(0,0,source.width,source.height);
   u.backdropSize.value.set(source.width,source.height);
   if(mode==='exact'){
    field=exact.convolve(source.textures[0],source.width,source.height,'joint',1,settings,field);
    mix.uniforms.halo.value=field.field;
   }else{
    const result=preview.update(settings,1,++revision,u)!;
    mix.uniforms.halo.value=result.halo;mix.uniforms.levels.value=result.levels;
   }
   mix.uniforms.approx.value=mode==='preview';mix.uniforms.base.value=base.texture;
   quad.material=mix;r.setRenderTarget(output);quad.render(r);
  },
  dispose(){field?.dispose();exact.dispose();preview.dispose();source.dispose();encode.dispose();mix.dispose();quad.dispose();dummy.dispose();composite.material.dispose();}
 };
}
