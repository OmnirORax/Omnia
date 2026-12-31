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
   if(!(object instanceof T.Mesh)||object instanceof T.InstancedMesh){full=true;return;}
   const sphere=object.geometry.boundingSphere;
   if(!sphere||sphere.center.lengthSq()!==0){full=true;return;}
   // The analytic mask vertex shader expands by at most half the radius.
   const radius=1.5*sphere.radius;
   clip.multiplyMatrices(viewProjection,object.matrixWorld);
   const m=clip.elements,wExtent=radius*(Math.abs(m[3])+Math.abs(m[7])+Math.abs(m[11]));
   if(m[15]+wExtent<=0)return;
   if(m[15]<=wExtent){full=true;return;}
   box.min.setScalar(-radius);box.max.setScalar(radius);box.applyMatrix4(clip);
   if(box.min.x>1||box.max.x< -1||box.min.y>1||box.max.y< -1)return;
   const region=regions[count]??=new T.Vector4();count++;
   region.set((box.min.x+1)*width/2,(box.min.y+1)*height/2,(box.max.x+1)*width/2,(box.max.y+1)*height/2);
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
