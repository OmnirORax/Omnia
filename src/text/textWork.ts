/** Coalesce geometry/capture notifications without doing work during rendering. */
export function createTextWork(job:()=>void){
 let closed=false,timer:ReturnType<typeof setTimeout>|undefined;
 const cancel=()=>{clearTimeout(timer);timer=undefined;};
 return {
  request(){if(!closed)timer??=setTimeout(()=>{timer=undefined;job();},0);},
  cancel,
  dispose(){closed=true;cancel();},
 };
}
