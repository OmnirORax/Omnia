import {englishCorrection} from './englishCorrection.ts';

self.onmessage=({data}:{data:{id:number;words:string[]}})=>{
  self.postMessage({id:data.id,results:data.words.map(englishCorrection)});
};
