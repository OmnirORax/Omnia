import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {createGaussianTextGlow} from './gaussianTextGlow.ts';
import {createMipmapTextGlow,mipmapGlowVertex} from './mipmapTextGlow.ts';
import {colorFieldTextures} from './imagePixelColorField.ts';
import {SCENE_COLOR_SPACE_GLSL} from './pulse.ts';
import {uiEmissionMathGLSL} from '../properties/uiEmission.ts';
import {uiEmissionV4MathGLSL,V4_RADIANCE_SCALE,v4GlowWeights} from '../properties/uiEmissionV4.ts';

// Dev-only isolated comparison. No import from the app entry, no animation loop,
// no persistence or changes to V3/V4. The actual existing kernels are reused.
const W=720,H=400;
const byId=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const status=byId<HTMLDivElement>('status');
function canvas(){const c=document.createElement('canvas');c.width=W;c.height=H;return c;}
function init(){
 const renderer=new THREE.WebGLRenderer({antialias:false,alpha:false});
 renderer.setPixelRatio(1);renderer.setSize(W,H,false);
 renderer.toneMapping=THREE.ACESFilmicToneMapping;
 renderer.outputColorSpace=THREE.SRGBColorSpace;
 const maskCanvas=canvas(),colorCanvas=canvas();
 const maskCtx=maskCanvas.getContext('2d')!,colorCtx=colorCanvas.getContext('2d')!;
 const mask=new THREE.CanvasTexture(maskCanvas),color=new THREE.CanvasTexture(colorCanvas);
 mask.colorSpace=color.colorSpace=THREE.NoColorSpace;
 mask.generateMipmaps=true;mask.minFilter=THREE.LinearMipmapLinearFilter;mask.magFilter=THREE.LinearFilter;
 color.generateMipmaps=false;color.minFilter=color.magFilter=THREE.LinearFilter;
 const targets:THREE.WebGLRenderTarget[]=[];
 function target(hdr=false){
  const t=new THREE.WebGLRenderTarget(W,H,{depthBuffer:false,type:hdr?THREE.HalfFloatType:THREE.UnsignedByteType,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter});
  targets.push(t);return t;
 }
 const field=colorFieldTextures(W,H);targets.push(field);
 for(const tex of field.textures)tex.minFilter=tex.magFilter=THREE.LinearFilter;
 const mipHalo=target(),gaussHalo=target(),gaussColor=target();
 const source=target(true),maskInput=target(true),colorInput=target(true),jointInput=target(true);
 const joint=target(true),splitMask=target(true),splitColor=target(true),white=target(true),native=target(true),scratch=target(true);
 const mip=createMipmapTextGlow(renderer),gaussian=createGaussianTextGlow(renderer);
 const bloom=new UnrealBloomPass(new THREE.Vector2(W,H),1,.2,-1);
 const output=new OutputPass();output.renderToScreen=true;
 const quad=new FullScreenQuad(null);
 const materials:THREE.RawShaderMaterial[]=[];
 function shader(fragment:string,uniforms:Record<string,THREE.IUniform>){
  const mat=new THREE.RawShaderMaterial({uniforms,glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,
   depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false,
   fragmentShader:'precision highp float;precision highp sampler2D;in vec2 vUv;\n'+fragment});
  materials.push(mat);return mat;
 }
 function draw(mat:THREE.RawShaderMaterial,destination:THREE.WebGLRenderTarget|null){
  quad.material=mat;renderer.setRenderTarget(destination);quad.render(renderer);
 }
 const math=SCENE_COLOR_SPACE_GLSL+uiEmissionMathGLSL+uiEmissionV4MathGLSL;
 const fieldMaterial=shader(math+`
  uniform sampler2D image;uniform float intensity;
  layout(location=0) out vec4 fillField;
  layout(location=1) out vec4 backdropField;
  layout(location=2) out vec4 emissionField;
  void main(){
   vec3 rgb=linearColour(texture(image,vUv).rgb);
   vec3 radiance=v4Source(rgb,intensity);
   fillField=vec4(displayColour(v4Output(radiance,false)),1.0);
   backdropField=vec4(0.0);
   emissionField=vec4(radiance/${V4_RADIANCE_SCALE}.0,1.0);
  }`,{image:{value:color},intensity:{value:1}});
 const sourceMaterial=shader(math+`
  uniform sampler2D ink,mask;uniform int kind;out vec4 outColor;
  void main(){
   vec3 r=texture(ink,vUv).rgb*${V4_RADIANCE_SCALE}.0;
   float m=texture(mask,vUv).r;
   outColor=vec4(kind==0?r:(kind==1?vec3(m):(kind==2?r*m:vec3(1.0))),1.0);
  }`,{ink:{value:field.textures[2]},mask:{value:mask},kind:{value:0}});
 const copy=shader('uniform sampler2D inputTex;out vec4 outColor;void main(){outColor=vec4(texture(inputTex,vUv).rgb,1.0);}',{inputTex:{value:source.texture}});
 const difference=shader('uniform sampler2D a,b;out vec4 outColor;void main(){outColor=vec4(max(texture(a,vUv).rgb-texture(b,vUv).rgb,vec3(0.0)),1.0);}',{a:{value:source.texture},b:{value:source.texture}});
 const display=shader(math+`
  uniform sampler2D mask,fill,ink,coverage,blurredColor,joint,splitMask,splitColor,white;
  uniform vec3 weights;uniform float gate;uniform int mode;uniform bool additive;
  out vec4 outColor;
  void main(){
   float m=texture(mask,vUv).r;
   vec3 r=texture(ink,vUv).rgb*${V4_RADIANCE_SCALE}.0;
   vec3 light;
   if(mode==0){
    light=texture(blurredColor,vUv).rgb*${V4_RADIANCE_SCALE}.0*dot(texture(coverage,vUv).rgb,weights);
   }else{
    // Calibrate the actual pass on constant white: a common normalization
    // removes gain differences, without assuming its internal kernel weights.
    float k=max(texture(white,vec2(.5)).r,1e-6);
    light=mode==1?texture(joint,vUv).rgb*(gate/k):
     texture(splitColor,vUv).rgb*texture(splitMask,vUv).r*(gate/(k*k));
   }
   vec3 rgb=additive?displayColour(v4Output(r*m+light,false)):
    mix(displayColour(v4Output(light,false)),texture(fill,vUv).rgb,m);
   outColor=vec4(rgb,1.0);
  }`,{
   mask:{value:mask},fill:{value:field.textures[0]},ink:{value:field.textures[2]},coverage:{value:mipHalo.texture},
   blurredColor:{value:gaussColor.texture},joint:{value:joint.texture},splitMask:{value:splitMask.texture},
   splitColor:{value:splitColor.texture},white:{value:white.texture},weights:{value:new THREE.Vector3()},gate:{value:1},mode:{value:0},additive:{value:false}
  });
 const labels=['1 · V4 / mipmap coverage','2 · V4 / Gaussian coverage','3 · Unreal / actual colored geometry','4 · Unreal / separated color and geometry','5 · Stock UnrealBloomPass + ACES output'];
 const previews=labels.map(label=>{
  const figure=document.createElement('figure'),caption=document.createElement('figcaption'),c=canvas();
  caption.textContent=label;figure.append(caption,c);byId('panels').append(figure);return c.getContext('2d')!;
 });
 let image:HTMLImageElement|undefined;
 const range=(id:string)=>byId<HTMLInputElement>(id).valueAsNumber;
 const selection=(id:string)=>byId<HTMLSelectElement>(id).value;
 function paintMask(size:number){
  maskCtx.fillStyle='black';maskCtx.fillRect(0,0,W,H);maskCtx.fillStyle='white';maskCtx.textBaseline='top';
  maskCtx.font='bold 54px system-ui';maskCtx.fillText('Aa',26,15);
  maskCtx.font=`bold ${size}px system-ui`;
  const line=Math.round(size*1.35);
  maskCtx.fillText('A luminous source retains its shape.',26,86);
  maskCtx.fillText('Edges, counters, gaps and neighboring colors.',26,86+line);
  for(let y=86+line*3;y+size<H-20;y+=line)
   maskCtx.fillText('abcdefghijklmnopqrstuvwxyz 0123456789',26,y);
  mask.needsUpdate=true;
 }
 function paintColor(){
  const kind=selection('source');
  colorCtx.fillStyle=kind==='warm'?'#ff2108':'#00a4ff';colorCtx.fillRect(0,0,W,H);
  if(kind==='pattern'){
   const gradient=colorCtx.createLinearGradient(0,0,W,H);
   ['#ff2500','#ffbe00','#24e77d','#007bff','#bb15ff','#ff1180'].forEach((c,i)=>gradient.addColorStop(i/5,c));
   colorCtx.fillStyle=gradient;colorCtx.fillRect(0,0,W,H);
   colorCtx.fillStyle='#111a40';
   for(let x=45;x<W;x+=122)colorCtx.fillRect(x,0,24,H);
   colorCtx.strokeStyle='#ffffff';colorCtx.lineWidth=3;
   for(let y=20;y<H;y+=55){colorCtx.beginPath();colorCtx.moveTo(0,y);colorCtx.lineTo(W,y+80);colorCtx.stroke();}
  }else if(kind==='image'&&image){
   const scale=Math.max(W/image.naturalWidth,H/image.naturalHeight);
   const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
   colorCtx.drawImage(image,(W-w)/2,(H-h)/2,w,h);
  }
  color.needsUpdate=true;
 }
 function copyTo(input:THREE.Texture,destination:THREE.WebGLRenderTarget){copy.uniforms.inputTex.value=input;draw(copy,destination);}
 function makeInput(kind:number,destination:THREE.WebGLRenderTarget){sourceMaterial.uniforms.kind.value=kind;draw(sourceMaterial,destination);}
 function filter(input:THREE.WebGLRenderTarget,destination:THREE.WebGLRenderTarget){
  // Stock pass writes input+bloom back into readBuffer. Subtract the unchanged
  // source to isolate its contribution; use half float to retain HDR.
  copyTo(input.texture,scratch);
  bloom.render(renderer,destination,scratch,0,false);
  difference.uniforms.a.value=scratch.texture;difference.uniforms.b.value=input.texture;
  draw(difference,destination);
 }
 function snapshot(i:number){previews[i].drawImage(renderer.domElement,0,0);}
 function render(){
  const intensity=range('intensity'),spread=range('spread'),radius=range('radius'),strength=range('strength'),size=range('fontSize');
  for(const id of ['intensity','spread','radius','strength','fontSize'])byId<HTMLOutputElement>(id+'Value').value=String(range(id));
  paintMask(size);paintColor();
  fieldMaterial.uniforms.intensity.value=intensity;draw(fieldMaterial,field);
  mip.bakeCoverage(mask,mipHalo,{glow:1,spread,pixelRatio:1});
  gaussian.bake(mask,gaussHalo,spread,1);
  gaussian.bakeColor(field,gaussColor,spread,W,H,false,undefined,true);
  makeInput(0,colorInput);makeInput(1,maskInput);makeInput(2,jointInput);makeInput(3,source);
  bloom.radius=radius;bloom.threshold=-1;bloom.strength=1;
  filter(source,white);filter(jointInput,joint);filter(maskInput,splitMask);filter(colorInput,splitColor);
  const u=display.uniforms;u.weights.value.set(...v4GlowWeights(intensity,spread));u.gate.value=Math.min(1,intensity);
  u.additive.value=selection('composite')==='add';
  u.mode.value=0;u.coverage.value=mipHalo.texture;draw(display,null);snapshot(0);
  u.coverage.value=gaussHalo.texture;draw(display,null);snapshot(1);
  u.mode.value=1;draw(display,null);snapshot(2);
  u.mode.value=2;draw(display,null);snapshot(3);
  // Unmodified reference bloom composition and standard Three.js tone mapping.
  copyTo(jointInput.texture,native);
  bloom.strength=strength;bloom.threshold=0;
  bloom.render(renderer,scratch,native,0,false);
  output.render(renderer,scratch,native,0,false);snapshot(4);
  status.textContent='Rendered on demand; no app rendering or continuous animation.';
 }
 let scheduled=false;
 function schedule(){
  if(scheduled)return;scheduled=true;
  requestAnimationFrame(()=>{scheduled=false;try{render();}catch(e){status.textContent=String(e);console.error(e);}});
 }
 for(const id of ['source','intensity','spread','radius','strength','composite','fontSize'])byId(id).addEventListener('input',schedule);
 byId<HTMLInputElement>('image').addEventListener('change',()=>{
  const file=byId<HTMLInputElement>('image').files?.[0];if(!file)return;
  const url=URL.createObjectURL(file),img=new Image();
  img.onload=()=>{URL.revokeObjectURL(url);image=img;byId<HTMLSelectElement>('source').value='image';schedule();};
  img.onerror=()=>{URL.revokeObjectURL(url);status.textContent='Could not decode image.';};img.src=url;
 });
 window.addEventListener('pagehide',()=>{
  for(const t of targets)t.dispose();for(const m of materials)m.dispose();
  mask.dispose();color.dispose();mip.dispose();gaussian.dispose();bloom.dispose();output.dispose();quad.dispose();renderer.dispose();
 },{once:true});
 schedule();
}
try{init();}catch(e){status.textContent=String(e);console.error(e);}
