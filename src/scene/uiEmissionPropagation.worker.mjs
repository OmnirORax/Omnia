import {v3Bake} from './uiEmissionPropagationMath.mjs';
self.onmessage=({data:{id,raw,w,h,kind,ratio,settings}})=>{
 try{
  const result=v3Bake(raw,w,h,kind,ratio,settings);
  self.postMessage({id,...result},[result.field.buffer,...(result.uniformField?[result.uniformField.buffer]:[])]);
 }catch(e){self.postMessage({id,error:String(e)});}
};
