export function acKernel(spread:number,distribution:number,ratio:number,kind:'joint'|'coverage'|'color'):{radius:number;values:Float32Array};
export function acCoverageMass(spread:number,distribution:number):number;
export function acTextAccumulationScale(spread:number,distribution:number,limit?:number|null):number;

export function acTrailProfile(distribution:number,samples:number):Float32Array;
