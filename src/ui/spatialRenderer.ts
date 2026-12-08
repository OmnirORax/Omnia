import {WebGLRenderer} from 'three';

let shared: {renderer:WebGLRenderer;users:number}|undefined;

/** DOM presentations retain their own stacking contexts and share one GPU context. */
export function acquireSpatialRenderer(onLoss:()=>void){
 const entry=shared??={renderer:new WebGLRenderer({alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false}),users:0};
 const {renderer}=entry;
 renderer.autoClear=false;
 renderer.debug.onShaderError=(gl,program,vertex,fragment)=>{
  const detail=[gl.getProgramInfoLog(program),gl.getShaderInfoLog(vertex),gl.getShaderInfoLog(fragment)].filter(Boolean).join('\n');
  console.error('Spatial paint shader failed',detail);
  throw Error('Spatial paint shader failed: '+detail);
 };
 entry.users++;
 renderer.domElement.addEventListener('webglcontextlost',onLoss);
 let released=false;
 return {renderer,release(){
  if(released)return;
  released=true;
  renderer.domElement.removeEventListener('webglcontextlost',onLoss);
  if(--entry.users)return;
  if(shared===entry)shared=undefined;
  renderer.dispose();renderer.forceContextLoss();
 }};
}
