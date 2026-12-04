import * as THREE from 'three';

/** Cache the upload independently of the producer of Canvas2D coverage. */
export function createSpatialCoverageMask(canvas:HTMLCanvasElement,mipmaps=false,premultiplyAlpha=false){
 function create(){
  const texture=new THREE.CanvasTexture(canvas);
  texture.premultiplyAlpha=premultiplyAlpha;
  texture.magFilter=THREE.LinearFilter;
  texture.minFilter=mipmaps?THREE.LinearMipmapLinearFilter:THREE.LinearFilter;
  texture.generateMipmaps=mipmaps;
  return texture;
 }
 let texture=create(),width=canvas.width,height=canvas.height;
 return {
  get texture(){return texture;},
  upload(){
   // WebGL keeps the original texture storage even after its source resizes.
   if(width!==canvas.width||height!==canvas.height){
    texture.dispose();texture=create();width=canvas.width;height=canvas.height;
   }else texture.needsUpdate=true;
   return texture;
  },
  dispose(){texture.dispose();},
 };
}
