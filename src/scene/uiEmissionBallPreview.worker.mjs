import {createEmissionBallRenderer} from './uiEmissionBallPreview.mjs';
const render=createEmissionBallRenderer();
let sent=new Map();
self.onmessage=({data})=>{
 try{
  const images=render(data.settings,data.rows,data.live),next=new Map();
  const changed=images.filter(i=>{next.set(i.id,i.key);return sent.get(i.id)!==i.key;});
  // Copy only changed output pixels. Retain the renderer's cached arrays.
  const result=changed.map(i=>({id:i.id,pixels:i.pixels.slice()}));
  sent=next;self.postMessage({id:data.id,images:result},result.map(i=>i.pixels.buffer));
 }catch(e){self.postMessage({id:data.id,error:String(e)});}
};
