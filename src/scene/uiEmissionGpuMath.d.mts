export const v3GpuSeedGLSL:string;
export const v3GpuKernelSeedGLSL:string;
export const v3GpuButterflyGLSL:string;
export const v3GpuCropGLSL:string;
export function v3GpuTilePlan(w:number,h:number,radius:number,textureLimit:number):{W:number;H:number;coreW:number;coreH:number};
export function v3GpuRoundoffFloor(W:number,H:number,radius:number,kernelMass:number):number;
