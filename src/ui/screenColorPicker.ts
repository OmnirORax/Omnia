/** Use the browser's native screen sampler: no screenshot, readback or
 * application pointer listener. It must open synchronously on user activation. */
type ScreenEyeDropper=new()=>{open:()=>Promise<{sRGBHex:string}>};
export function createScreenColorPicker(read=()=> (globalThis as typeof globalThis&{EyeDropper?:ScreenEyeDropper}).EyeDropper){
 let active=false;
 return async (commit:(color:string)=>void,feedback:(message:string)=>void)=>{
  if(active)return;
  const EyeDropper=read();
  if(!EyeDropper){feedback('Screen color picking requires a browser with EyeDropper support.');return;}
  active=true;
  try{
   const {sRGBHex}=await new EyeDropper().open();
   if(/^#[0-9a-f]{6}$/i.test(sRGBHex))commit(sRGBHex.toLowerCase());
   else feedback('The screen picker returned an invalid color.');
  }catch(error){
   if(!(error instanceof Error&&error.name==='AbortError'))feedback(error instanceof Error?error.message:String(error));
  }finally{active=false;}
 };
}
