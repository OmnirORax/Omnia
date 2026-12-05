import {createTextConvolver,previewSource,previewKernel,expandPreview} from './bloomLabTextMath.mjs';
const engine=createTextConvolver(),previewEngine=createTextConvolver();
let reducedKey,reduced,reducedUniform,reducedKernelKey,reducedKernel;
let sourceKey,source,uniformSource,kernelKey,kernel;
self.onmessage=({data:j})=>{
 const start=performance.now();
 try{
  if(j.sourceKey!==sourceKey){sourceKey=j.sourceKey;source=j.source;uniformSource=null;}
  if(j.uniformSource)uniformSource=j.uniformSource;
  if(j.kernelKey!==kernelKey){kernelKey=j.kernelKey;kernel=j.kernel;}
  const scale=j.preview&&kernel.radius>8?3:1;
  let result,field,uniformField;
  if(scale===1){
   result=engine.compute({...j,source,uniformSource,kernel});
   field=result.field.slice();uniformField=result.uniformField?.slice()??null;
  }else{
   if(reducedKey!==sourceKey){reduced=previewSource(source,j.w,j.h,scale);reducedUniform=null;reducedKey=sourceKey;}
   if(j.needUniform&&!reducedUniform)reducedUniform=previewSource(uniformSource,j.w,j.h,scale).source;
   if(reducedKernelKey!==kernelKey){reducedKernel=previewKernel(kernel,scale);reducedKernelKey=kernelKey;}
   result=previewEngine.compute({...j,...reduced,uniformSource:reducedUniform,kernel:reducedKernel,maxRadius:61});
   field=expandPreview(result.field,reduced.w,reduced.h,j.w,j.h,scale);
   uniformField=result.uniformField?expandPreview(result.uniformField,reduced.w,reduced.h,j.w,j.h,scale):null;
  }
  self.postMessage({id:j.id,field,uniformField,builds:result.builds,ms:performance.now()-start},[field.buffer,...(uniformField?[uniformField.buffer]:[])]);
 }catch(e){self.postMessage({id:j.id,error:String(e)});}
};