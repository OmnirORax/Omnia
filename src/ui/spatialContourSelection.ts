/** Keep a contour in the GPU presentation when either its automatic ink or its independently enabled AC halo needs it. */
export function shouldPresentContour(autoFill:boolean,alpha:number,glow:boolean){
 return glow||autoFill&&alpha>0;
}
