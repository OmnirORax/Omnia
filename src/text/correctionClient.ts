type Result=(string|undefined)[];
let worker:Worker|undefined,id=0,idle:ReturnType<typeof setTimeout>|undefined;
const requests=new Map<number,{resolve:(r:Result)=>void;reject:(e:Error)=>void}>();

function release(){
  worker?.terminate();
  worker=undefined;
  for(const request of requests.values())request.reject(new Error('Autocorrect dictionary unavailable.'));
  requests.clear();
}
function scheduleRelease(){
  clearTimeout(idle);
  if(!requests.size)idle=setTimeout(release,120_000);
}

// Shared by all documents. Index construction and matching stay off the UI thread.
export async function lookupWords(words:string[]):Promise<Result>{
  if(!import.meta.env?.BASE_URL&&typeof Worker==='undefined'){
    return import('./englishCorrection.ts').then(({englishCorrection})=>words.map(englishCorrection));
  }
  if(!worker){
    worker=new Worker(new URL('./correctionWorker.ts',import.meta.url),{type:'module'});
    worker.onmessage=({data}:{data:{id:number;results:Result}})=>{
      requests.get(data.id)?.resolve(data.results);
      requests.delete(data.id);
      scheduleRelease();
    };
    worker.onerror=worker.onmessageerror=release;
  }
  clearTimeout(idle);
  const number=++id;
  return new Promise((resolve,reject)=>{
    requests.set(number,{resolve,reject});
    worker!.postMessage({id:number,words});
  });
}
