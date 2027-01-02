// Fixed 24-unit application icons already have their paths. Keep the SVG as
// the native fallback and draw the same geometry into the shared icon mask.
type DrawIcon=(ctx:CanvasRenderingContext2D,x:number,y:number,width:number,height:number)=>void;
const coverage=new WeakMap<SVGSVGElement,DrawIcon>();
const paths=new Map<string,Path2D>();
export const pathIconCoverage=(svg:SVGSVGElement)=>coverage.get(svg);

export function createPathIcon(data:readonly string[],fillClosed=false,direct=true){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 const parts=data.map(d=>{
  const path=document.createElementNS('http://www.w3.org/2000/svg','path');
  const fill=fillClosed&&d.endsWith('Z');
  path.setAttribute('d',d);
  if(fill){path.style.fill='currentColor';path.style.stroke='none';}
  svg.append(path);
  return {d,fill};
 });
 if(!direct||!parts.length)return svg;
 coverage.set(svg,(ctx,x,y,width,height)=>{
  const size=Math.min(width,height);
  ctx.save();
  ctx.translate(x+(width-size)/2,y+(height-size)/2);
  ctx.scale(size/24,size/24);
  ctx.beginPath();ctx.rect(0,0,24,24);ctx.clip();
  ctx.strokeStyle=ctx.fillStyle='#f00';ctx.lineWidth=1.8;ctx.lineJoin=ctx.lineCap='round';
  for(const {d,fill} of parts){
   let path=paths.get(d);
   if(!path){path=new Path2D(d);paths.set(d,path);}
   if(fill)ctx.fill(path);else ctx.stroke(path);
  }
  ctx.restore();
 });
 return svg;
}
