import * as THREE from 'three';
export function createCorrectionFootprint(uniforms:{image:{value:THREE.Texture|null}},imageCorrectionFootprint:{value:THREE.Vector2}){
 function correctionFootprint(frame:{correctionSmoothness:number;centered:boolean},w:number,h:number,width:number,height:number,bounds:{left:number;top:number;right:number;bottom:number}){
  const texture=uniforms.image.value!;
  const hasMipmaps=(texture.generateMipmaps||texture.mipmaps.length>1)&&
   texture.minFilter!==THREE.LinearFilter&&texture.minFilter!==THREE.NearestFilter;
  imageCorrectionFootprint.value.set(0,0);
  if(frame.correctionSmoothness>0&&hasMipmaps){
   // A logarithmic slider spans one screen pixel to the viewport's short side.
   // Keep at least the existing capture footprint when the frame is smaller.
   const pixels=Math.min(width,height)**frame.correctionSmoothness;
   const spanX=frame.centered?bounds.right-bounds.left:1,spanY=frame.centered?bounds.bottom-bounds.top:1;
   imageCorrectionFootprint.value.set(Math.max(pixels/width,spanX/w),Math.max(pixels/height,spanY/h));
  }
 }
return correctionFootprint;
}
