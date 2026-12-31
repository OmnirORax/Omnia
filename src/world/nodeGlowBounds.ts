import * as T from 'three';

/** Conservative bounds in mask pixels. The projection uses the same matrices
 * as the preceding graph draw. Unsupported geometry keeps the full field. */
export function createNodeGlowBounds(){
 const viewProjection=new T.Matrix4(),clip=new T.Matrix4(),box=new T.Box3();
 const regions:T.Vector4[]=[];
 let count=0,width=0,height=0,full=false;
 return {
  begin(camera:T.Camera,w:number,h:number){
   count=0;full=false;width=w;height=h;
   viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  },
  include(object:T.Object3D){
   if(full)return;
   if(!(object instanceof T.Mesh||object instanceof T.Line)||object instanceof T.InstancedMesh||object instanceof T.SkinnedMesh){full=true;return;}
   const sphere=object.geometry.boundingSphere;
   if(!sphere){full=true;return;}
   // The analytic mask vertex shader expands by at most half the radius.
   const radius=1.5*sphere.radius;
   const pad=object instanceof T.Line?2:0;
   clip.multiplyMatrices(viewProjection,object.matrixWorld);
   if(sphere.center.lengthSq()!==0){
    // Binder vertices are in world coordinates. Translate the projection
    // to the local bounding center before testing the eye plane.
    const {x,y,z}=sphere.center,e=clip.elements;
    for(let i=0;i<4;i++)e[12+i]+=x*e[i]+y*e[4+i]+z*e[8+i];
   }
   const m=clip.elements,wExtent=radius*(Math.abs(m[3])+Math.abs(m[7])+Math.abs(m[11]));
   if(m[15]+wExtent<=0)return;
   if(m[15]<=wExtent){full=true;return;}
   box.min.setScalar(-radius);box.max.setScalar(radius);box.applyMatrix4(clip);
   const left=(box.min.x+1)*width/2-pad,bottom=(box.min.y+1)*height/2-pad;
   const right=(box.max.x+1)*width/2+pad,top=(box.max.y+1)*height/2+pad;
   if(left>width||right<0||bottom>height||top<0)return;
   const region=regions[count]??=new T.Vector4();count++;
   region.set(left,bottom,right,top);
  },
  intersects(x:number,y:number,w:number,h:number,padding:number){
   if(full)return true;
   for(let i=0;i<count;i++){
    const r=regions[i];
    if(r.x<=x+w+padding&&r.z>=x-padding&&r.y<=y+h+padding&&r.w>=y-padding)return true;
   }
   return false;
  }
 };
}
