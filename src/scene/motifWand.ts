type WandAction='replace'|'add'|'subtract';

/** Match in sRGB and flood through four-connected pixels within the picker scope. */
export function selectMotifWand(
 pixels:Uint8ClampedArray,width:number,height:number,scope:Uint8Array,seed:number,
 tolerance:number,contiguous:boolean,action:WandAction,previous?:Uint8Array,
){
 if(!scope[seed]||pixels[seed*4+3]<13)return previous;
 const result=action==='replace'?new Uint8Array(scope.length):previous?.slice()??(
  action==='subtract'?scope.slice():new Uint8Array(scope.length)
 );
 for(let i=0;i<result.length;i++)if(!scope[i])result[i]=0;
 const start=seed*4,r=pixels[start],g=pixels[start+1],b=pixels[start+2];
 const limit=3*(255*tolerance/100)**2,value=action==='subtract'?0:255;
 function matches(i:number){
  if(!scope[i])return false;
  const at=i*4;
  return pixels[at+3]>=13&&(pixels[at]-r)**2+(pixels[at+1]-g)**2+(pixels[at+2]-b)**2<=limit;
 }
 if(!contiguous){
  for(let i=0;i<result.length;i++)if(matches(i))result[i]=value;
  return result;
 }
 const seen=new Uint8Array(result.length),queue=new Int32Array(result.length);
 let count=0;
 function visit(i:number){
  if(seen[i])return;
  seen[i]=1;
  if(matches(i)){queue[count++]=i;result[i]=value;}
 }
 visit(seed);
 for(let i=0;i<count;i++){
  const at=queue[i],x=at%width,y=Math.floor(at/width);
  if(x>0)visit(at-1);
  if(x+1<width)visit(at+1);
  if(y>0)visit(at-width);
  if(y+1<height)visit(at+width);
 }
 return result;
}
