import {glowScaleGLSL} from './glowScale.ts';
import {SPHERE_VISUAL_DEFAULTS} from './properties/sphereVisualDefaults.ts';
import {attachMaterialCoverage,declareGlowDetail,pixelCoverageGLSL} from './materialCoverage.ts';
import {translucentOpacity} from './properties/translucency.ts';
import * as THREE from 'three';
const viewport=new THREE.Vector4();
const surfaceHeight={value:1};
/** One carrier appearance for saved nodes and creation previews. Nearly clear
 * at the centre, with a translucent rim from the actual sphere surface normal. */
export function atomicCarrierGeometry(diameter=1){return new THREE.SphereGeometry(diameter/2,24,16);}
export function atomicCarrierMaterial(color:THREE.ColorRepresentation,opacity=1,translucency:number=SPHERE_VISUAL_DEFAULTS.translucency,glow:number=SPHERE_VISUAL_DEFAULTS.glow,translucencyRadius:number=SPHERE_VISUAL_DEFAULTS.translucencyRadius){
 const material=new THREE.MeshPhongMaterial({color,transparent:true,opacity:atomicCarrierOpacity(opacity,translucency),depthWrite:false});
 // A plain sphere has one rim, not a tightly packed pattern. Its detail is
 // the whole diameter; rim thickness alone must not extinguish a large node.
 declareGlowDetail(material,1);
 // The graph buffer may be smaller than the canvas. Three caches this
 // viewport on the CPU, so this does not query WebGL or read back pixels.
 material.onBeforeRender=renderer=>{surfaceHeight.value=renderer.getCurrentViewport(viewport).w;};
 material.userData.translucency={value:translucency};
 material.userData.edgeGlow={value:glow};
 material.userData.authoredOpacity={value:opacity};
 material.userData.translucencyRadius={value:translucencyRadius};
 attachMaterialCoverage(material,target=>{
  target.onBeforeCompile=shader=>{
   const spread=!!target.userData.nodeSpreadWeight;
   shader.uniforms.carrierTranslucency=material.userData.translucency;shader.uniforms.carrierGlow=material.userData.edgeGlow;
   shader.uniforms.carrierAuthoredOpacity=material.userData.authoredOpacity;shader.uniforms.carrierTranslucencyRadius=material.userData.translucencyRadius;
   shader.vertexShader='varying vec3 carrierViewNormal; varying vec3 carrierViewPosition;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
vec3 carrierNormal = normal;
#ifdef USE_INSTANCING
carrierNormal = mat3(instanceMatrix) * carrierNormal;
#endif
carrierViewNormal = normalize(normalMatrix * carrierNormal);`).replace('#include <project_vertex>','#include <project_vertex>\ncarrierViewPosition = -mvPosition.xyz;');
   const surface=target===material;
   if(surface||spread){
    if(surface)shader.uniforms.nodeMaskHeight=surfaceHeight;
    // Give the rasterizer enough geometry to cover partially hit rim texels. The
    // actual sphere is reconstructed from the view ray, including off-axis.
    shader.vertexShader=`uniform float ${spread?'nodeWeight,':''}nodeMaskHeight; varying vec3 nodeCenter;\n`+shader.vertexShader.replace('#include <project_vertex>',`
     #include <project_vertex>
     nodeCenter=vec3(0.);
     if(${spread?'nodeWeight>=0.0':'isPerspectiveMatrix(projectionMatrix)'}){
      vec3 offset=position;
      #ifdef USE_INSTANCING
       offset=mat3(instanceMatrix)*offset;
      #endif
      offset=mat3(modelViewMatrix)*offset;
      float radius=max(length(offset),1e-6);
      vec3 center=mvPosition.xyz-offset;
      nodeCenter=center/radius;
      float pixel=2.0*abs(center.z)/(nodeMaskHeight*projectionMatrix[1][1]*radius);
      mvPosition.xyz+=offset*min(.5,.015+${surface?'.9':'1.5'}*pixel);
      gl_Position=projectionMatrix*mvPosition;
     }`);
    shader.fragmentShader=(surface?pixelCoverageGLSL:'')+'varying vec3 nodeCenter;\n'+shader.fragmentShader;
   }
   shader.fragmentShader=glowScaleGLSL+'\n'+'uniform float carrierTranslucency; uniform float carrierTranslucencyRadius; uniform float carrierAuthoredOpacity; uniform float carrierGlow; varying vec3 carrierViewNormal; varying vec3 carrierViewPosition;\n'+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`// Projected radial fraction derived from the actual sphere normal, independent of zoom.
float carrierFacing = clamp(abs(dot(normalize(carrierViewNormal),normalize(carrierViewPosition))),0.0,1.0);
${surface||spread?`float maskCoverage=1.0;
if(${spread?'nodeWeight>=0.0':'!isOrthographic'}){
 // Integrate the silhouette over a mask pixel. Sample the optical profile
 // inside the covered interval instead of at a single grazing normal.
 float impact=length(cross(nodeCenter,normalize(carrierViewPosition)));
 vec2 slope=vec2(dFdx(impact),dFdy(impact));
 float pixel=max(length(slope),1e-5);
 float depth=1.0-impact;
 ${surface?`
 // Resolve the visible rim over the covered part of a square pixel.
 // Keep the original radial profile away from the grazing interval.
 maskCoverage=pixelCoverage(depth,slope.x,slope.y);
 float inset=max(depth,max(0.0,depth+.5*pixel)/3.0);`:`
 maskCoverage=smoothstep(-pixel,pixel,depth);
 float overlap=clamp(depth+pixel,0.0,2.0*pixel);
 float inset=max(depth,overlap*overlap/(4.0*pixel));`}
 carrierFacing=sqrt(clamp(inset*(2.0-inset),0.0,1.0));
}`:''}
float carrierEdge = pow(1.0-carrierFacing,3.0);
float carrierRadius = sqrt(max(0.0,1.0-carrierFacing*carrierFacing));
float carrierClearRadius = clamp(carrierTranslucencyRadius,0.0,1.0);
// Radius 1 preserves the historical all-surface transmission exactly.
float carrierShell = carrierClearRadius>=1.0?0.0:smoothstep(carrierClearRadius,1.0,carrierRadius);
float carrierLocalTranslucency = carrierTranslucency*(1.0-carrierShell);
float carrierProfile = mix(pow(1.0-carrierLocalTranslucency,2.15),1.0,carrierEdge);
float carrierPixelSpan=max(abs(dFdx(carrierRadius)),abs(dFdy(carrierRadius)));
float carrierVisibleGlow=carrierGlow*zoomGlowScale(2.0/max(carrierPixelSpan,.00001));
// Native silhouette shaping, not a propagated halo.
float carrierGain = ${spread?'nodeWeight>=0.0?1.0:':''}1.0 + 2.0 * carrierVisibleGlow * carrierEdge;
diffuseColor.a = ${surface||spread?'maskCoverage * ':''}carrierAuthoredOpacity * min((1.0-carrierLocalTranslucency)*carrierProfile * carrierGain,1.0);
${target===material?'outgoingLight *= 1.0 + carrierVisibleGlow * carrierEdge;':''}
#include <opaque_fragment>`);
  };
  target.customProgramCacheKey=()=> target===material?'atomic-surface-aa-v5':'atomic-radial-translucency-v4';
 });return material;
}
export const atomicCarrierOpacity=(opacity:number,translucency:number=SPHERE_VISUAL_DEFAULTS.translucency)=>translucentOpacity(opacity,translucency);
export function updateAtomicCarrier(material:THREE.Material,opacity:number,translucency:number=SPHERE_VISUAL_DEFAULTS.translucency,glow:number=SPHERE_VISUAL_DEFAULTS.glow,translucencyRadius:number=SPHERE_VISUAL_DEFAULTS.translucencyRadius){
 material.userData.edgeGlow.value=glow;material.opacity=atomicCarrierOpacity(opacity,translucency);material.userData.translucency.value=translucency;
 material.userData.authoredOpacity.value=opacity;material.userData.translucencyRadius.value=translucencyRadius;
}
