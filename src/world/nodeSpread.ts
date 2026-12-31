import * as T from 'three';
import {sigmaToMipmapLod} from '../scene/mipmapTextGlow.ts';
import {acHueShift,acHueSourceGLSL,acRawHueStrength,acTextEmissionEnabled,type ACGlowSettings} from '../properties/uiEmission.ts';
import {acEmissionCompositeGLSL} from '../text/uiEmissionACComposite.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';

// Two nested, linearly reconstructed footprints. Only the diffuse light uses
// the small target. Neither sample is used for surface color or opacity.
export function nodeSpreadTuning(spread:number,distribution:number,ratio:number){
 const radius=spread*ratio;
 return [sigmaToMipmapLod(radius/6,9),sigmaToMipmapLod(radius/2,9),
  (distribution+1)/2,Math.min(1,radius)] as const;
}

export function createNodeSpread(){
 const tuning={value:new T.Vector4()},hue={value:new T.Vector2()},cap={value:false};
 const footprint={value:new T.Vector4()},light={value:null as T.Texture|null};
 let active=false;
 return {
  get active(){return active;},
  configure(g:ACGlowSettings|undefined,ratio:number){
   active=!!g&&acTextEmissionEnabled(g)&&g.spread>0;
   if(!g||!active){footprint.value.set(0,0,0,0);return;}
   footprint.value.set(...nodeSpreadTuning(g.spread,g.distribution,ratio));
   tuning.value.set(2**g.stops,g.uniform,g.highlight,g.textAccumulationLimit??1);
   hue.value.set(acRawHueStrength(g),acHueShift(g));cap.value=g.cap;
  },
  bindMix(mix:T.ShaderMaterial,texture:T.Texture,strength:()=>number){
   light.value=texture;
   Object.assign(mix.uniforms,{nodeLight:light,nodeFootprint:footprint,nodeStrength:{get value(){return strength();}}});
   mix.fragmentShader='uniform float nodeStrength;uniform sampler2D nodeLight;uniform vec4 nodeFootprint;\n'+mix.fragmentShader.replace('gl_FragColor=vec4(center.rgb+',`
    if(nodeFootprint.w>0.0){
     vec3 nearLight=textureLod(nodeLight,uv0,nodeFootprint.x).rgb;
     vec3 farLight=textureLod(nodeLight,uv0,nodeFootprint.y).rgb;
     center.rgb+=mix(nearLight,farLight,nodeFootprint.z)*nodeFootprint.w*nodeStrength;
    }
    gl_FragColor=vec4(center.rgb+`);
   mix.needsUpdate=true;
  },
  bindMask(mask:T.Material,atomic:boolean){
   const before=mask.onBeforeCompile,key=mask.customProgramCacheKey(),weight={value:-1};
   if(atomic)mask.userData.nodeSpreadWeight=weight;
   mask.onBeforeCompile=(shader,renderer)=>{
    before.call(mask,shader,renderer);
    const end=shader.fragmentShader.lastIndexOf('}');
    if(!atomic){
     shader.fragmentShader=`layout(location=1) out vec4 nodeEmission;
      ${shader.fragmentShader.slice(0,end)}
      nodeEmission=vec4(0.0,0.0,0.0,gl_FragColor.a);
      ${shader.fragmentShader.slice(end)}`;
     return;
    }
    Object.assign(shader.uniforms,{nodeWeight:weight,nodeTuning:tuning,nodeHue:hue,nodeCap:cap});
    // Namespace the shared AC functions because a spatial mask also binds
    // wallpaper color conversion. A negative weight selects the original mask.
    const math=(SCENE_COLOR_SPACE_GLSL+acHueSourceGLSL+acEmissionCompositeGLSL)
     .replaceAll('displayColour','nodeDisplay').replaceAll('linearColour','nodeLinear')
     .replaceAll('uiPeak','nodePeak');
    shader.fragmentShader=`layout(location=1) out vec4 nodeEmission;
     uniform float nodeWeight;uniform vec4 nodeTuning;uniform vec2 nodeHue;uniform bool nodeCap;
     float nodePeak(vec3 c){return max(c.r,max(c.g,c.b));}
     ${math}
     ${shader.fragmentShader.slice(0,end)}
     nodeEmission=vec4(0.0,0.0,0.0,gl_FragColor.a);
     if(nodeWeight>=0.0){
      vec3 ink=nodeLinear(acHueSource(nodeDisplay(max(gl_FragColor.rgb,vec3(0.0))),nodeHue.x,nodeHue.y));
      vec3 emitted=acSource(ink,nodeTuning.x,nodeTuning.y,nodeCap);
      // Compress before filtering so a high stop setting cannot turn every
      // partially covered source texel into an opaque square.
      nodeEmission.rgb=acResponse(emitted,nodeTuning.z)*nodeWeight*min(1.0,nodeTuning.w);
      gl_FragColor.rgb=vec3(0.0);
     }
     ${shader.fragmentShader.slice(end)}`;
   };
   mask.customProgramCacheKey=()=>key+'|node-spread:'+atomic;
  }
 };
}
