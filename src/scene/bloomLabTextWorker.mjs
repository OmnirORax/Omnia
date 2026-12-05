import {createTextConvolver} from './bloomLabTextMath.mjs';
const engine=createTextConvolver();
let sourceKey,source,uniformSource,kernelKey,kernel;
self.onmessage=({data:j})=>{
 const start=performance.now();
 try{
  if(j.sourceKey!==sourceKey){sourceKey=j.sourceKey;source=j.source;uniformSource=null;}
  if(j.uniformSource)uniformSource=j.uniformSource;
  if(j.kernelKey!==kernelKey){kernelKey=j.kernelKey;kernel=j.kernel;}
  const result=engine.compute({...j,source,uniformSource,kernel});
  const field=result.field.slice(),uniformField=result.uniformField?.slice()??null;
  self.postMessage({id:j.id,field,uniformField,builds:result.builds,ms:performance.now()-start},[field.buffer,...(uniformField?[uniformField.buffer]:[])]);
 }catch(e){self.postMessage({id:j.id,error:String(e)});}
};