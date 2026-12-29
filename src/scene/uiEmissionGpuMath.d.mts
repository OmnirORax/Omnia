export const acGpuSeedGLSL:string;
export const acGpuKernelSeedGLSL:string;
export const acGpuButterflyGLSL:string;
export const acGpuCropGLSL:string;
export function acGpuTilePlan(w:number,h:number,radius:number,textureLimit:number):{W:number;H:number;coreW:number;coreH:number};
export function acGpuRoundoffFloor(W:number,H:number,radius:number,kernelMass:number):number;
