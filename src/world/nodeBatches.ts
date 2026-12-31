import * as T from 'three';
import {worldSpatialWeight,worldSpatialGlowSource} from './spatialMaterialPaint.ts';

// Only permanent graph bodies opt in. Never batch the picking proxies,
// instanced creation previews, origin markers or world text.
const bodies=new WeakMap<T.Object3D,T.MeshPhongMaterial>();
export function registerNodeBody(body:T.Mesh<T.SphereGeometry,T.MeshPhongMaterial>){
 bodies.set(body,body.material);
}

const stride=9,columns=64;
const vertex=`
#undef USE_INSTANCING
uniform highp sampler2D nodeRows;
uniform int nodeStart;
flat out vec4 spherePaint,sphereOptics;
flat out float sphereFade;
vec4 nodeData(int i){
 int id=nodeStart+gl_InstanceID;
 return texelFetch(nodeRows,ivec2((id%${columns})*${stride}+i,id/${columns}),0);
}
`;
const load=`
 mat4 modelViewMatrix=mat4(nodeData(0),nodeData(1),nodeData(2),nodeData(3));
 vec4 n0=nodeData(4);
 mat3 normalMatrix=mat3(n0.xyz,nodeData(5).xyz,nodeData(6).xyz);
 sphereFade=n0.w;
 spherePaint=nodeData(7);
 sphereOptics=nodeData(8);
`;
const paint=`
 vec3 diffuse=spherePaint.rgb;
 float spatialWorldWeight=spherePaint.w;
 float carrierAuthoredOpacity=sphereOptics.x,carrierTranslucency=sphereOptics.y;
 float carrierTranslucencyRadius=sphereOptics.z,carrierGlow=sphereOptics.w;
 float nodeWeight=sphereFade;
`;

// One set of live uniforms for each leading material. Keep both variants'
// uniform tables identical when a node alternates between a run and a singleton.
const leaders=new WeakMap<T.Material,{nodeRows:{value:T.Texture|null};nodeStart:{value:number};count:number}>();
function leader(material:T.Material){
 let state=leaders.get(material);
 if(state)return state;
 const entry={nodeRows:{value:null as T.Texture|null},nodeStart:{value:0},count:0};
 leaders.set(material,entry);
 const compile=material.onBeforeCompile,key=material.customProgramCacheKey();
 material.customProgramCacheKey=()=>key+'|sphere-runs';
 material.onBeforeCompile=(shader,renderer)=>{
  compile.call(material,shader,renderer);
  shader.uniforms.nodeRows=entry.nodeRows;shader.uniforms.nodeStart=entry.nodeStart;
  if(!shader.instancing)return;
  // Use the CPU-composed view and normal matrices, exactly as for one
  // sphere. Multiplying world transforms in FP32 would move distant rims.
  shader.vertexShader=vertex+shader.vertexShader.replace('void main() {','void main() {'+load);
  shader.fragmentShader='flat in vec4 spherePaint,sphereOptics;flat in float sphereFade;\n'+
   shader.fragmentShader.replace('void main() {','void main() {'+paint);
 };
 material.needsUpdate=true;
 return entry;
}

function eligible(item:T.RenderItem){
 const body=bodies.get(item.object),m=item.material;
 return body&&item.geometry&&item.group===null&&m.depthTest&&!m.depthWrite&&m.side===T.FrontSide&&
  (m===body||m.userData.nodeSpreadWeight?.value>=0);
}

export function createNodeBatches(){
 // Three has already culled and ordered the transparent list. Replace only
 // consecutive draws, leaving every intervening line/arrow in its exact slot.
 let texture:T.DataTexture|undefined,proxy:T.InstancedMesh|undefined;
 const view=new T.Matrix4(),normal=new T.Matrix3();
 function compact(items:T.RenderItem[],camera:T.Camera,limit:number){
  let write=0,used=0;
  for(let i=0;i<items.length;){
   const first=items[i++];items[write++]=first;
   if(!eligible(first))continue;
   const body=bodies.get(first.object)!,source=worldSpatialGlowSource(body);
   const spatial=worldSpatialWeight(first.material)!==undefined;
   const start=i-1;
   while(i<items.length){
    const next=items[i];
    if(next.geometry!==first.geometry||!eligible(next)||worldSpatialGlowSource(bodies.get(next.object)!)!==source||
       (worldSpatialWeight(next.material)!==undefined)!==spatial)break;
    i++;
   }
   if(i-start<2)continue;
   if(!texture||texture.image.height*columns<items.length){
    texture?.dispose();
    const height=Math.min(limit,T.MathUtils.ceilPowerOfTwo(Math.ceil(items.length/columns)));
    texture=new T.DataTexture(new Float32Array(columns*height*stride*4),columns*stride,height,T.RGBAFormat,T.FloatType);
   }
   const data=texture.image.data as Float32Array;
   for(let j=start;j<i;j++){
    const item=items[j],m=item.material as T.MeshBasicMaterial,u=bodies.get(item.object)!.userData;
    const at=used++*stride*4;
    view.multiplyMatrices(camera.matrixWorldInverse,item.object.matrixWorld).toArray(data,at);
    const n=normal.getNormalMatrix(view).elements;
    for(let k=0;k<9;k++)data[at+16+k+Math.floor(k/3)]=n[k];
    data[at+19]=m.userData.nodeSpreadWeight?.value??-1;
    m.color.toArray(data,at+28);data[at+31]=worldSpatialWeight(m)??-1;
    data[at+32]=u.authoredOpacity.value;data[at+33]=u.translucency.value;
    data[at+34]=u.translucencyRadius.value;data[at+35]=u.edgeGlow.value;
   }
   const state=leader(first.material);
   state.nodeRows.value=texture;state.count=i-start;state.nodeStart.value=used-state.count;
   if(!proxy){
    proxy=new T.InstancedMesh(first.geometry!,first.material,0);
    proxy.onBeforeRender=(_renderer,_scene,_camera,_geometry,material)=>{proxy!.count=leaders.get(material)!.count;};
   }
   first.object=proxy;
  }
  items.length=write;
  if(used)texture!.needsUpdate=true;
 }
 return {
  render(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.Camera,draw:()=>void){
   if(!renderer.renderLists||!renderer.sortObjects||renderer.xr?.isPresenting||scene.overrideMaterial)return draw();
   const list=renderer.renderLists.get(scene,0),sort=list.sort,limit=renderer.capabilities.maxTextureSize;
   // Scope the adapter to this graph's two passes. Other render lists,
   // picking, material ownership and the scene hierarchy stay untouched.
   list.sort=(...args)=>{
    sort.apply(list,args);
    if(list.transparent.length>=2&&list.transparent.length<=limit*columns&&columns*stride<=limit)
     compact(list.transparent,camera,limit);
   };
   try{draw();}finally{list.sort=sort;}
  },
  dispose(){texture?.dispose();proxy?.dispose();}
 };
}
