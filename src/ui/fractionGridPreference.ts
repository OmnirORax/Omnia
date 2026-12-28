/** Browser-local MB4 default, independent of any slider's authored value. */
export const MB4_DENOMINATOR_KEY='omnium.ui.mb4-denominator.v1';
export function readMB4Denominator():number|undefined{
 try{
  const raw=localStorage.getItem(MB4_DENOMINATOR_KEY);
  return raw!==null&&/^[1-9]\d{0,5}$/.test(raw)?Number(raw):undefined;
 }catch{return undefined;}
}
export function saveMB4Denominator(value:number){
 if(!Number.isSafeInteger(value)||value<1||value>999999)return;
 try{localStorage.setItem(MB4_DENOMINATOR_KEY,String(value));}
 catch{/* The current session can still remember the confirmed denominator. */}
}
