import {parseSpatialInk} from './spatialPaintDiscovery.ts';

type Matrix=readonly [number,number,number,number,number,number];
type Shape={path:Path2D;matrix:Matrix;fill:boolean;stroke:boolean;rule:CanvasFillRule;width:number;cap:CanvasLineCap;join:CanvasLineJoin;miter:number};
export type SvgCoverage={key:string;width:number;height:number;clip:boolean;shapes:Shape[]};
type Bounds=Pick<DOMRect,'left'|'top'|'width'|'height'>;

// Only simple decorative monochrome geometry belongs in the shared glyph mask.
// Native interactive, multicolor, filtered or independently composed diagrams stay native.
function simpleStyle(style:CSSStyleDeclaration){
 return style.opacity==='1'&&style.visibility==='visible'&&style.display!=='none'&&style.filter==='none'&&
  style.clipPath==='none'&&style.maskImage==='none'&&style.mixBlendMode==='normal'&&
  style.animationName==='none'&&style.transitionDuration.split(',').every(t=>parseFloat(t)===0)&&style.getPropertyValue('vector-effect')==='none';
}
function length(node:SVGElement,name:string){
 const value=(node as unknown as Record<string,SVGAnimatedLength>)[name]?.baseVal?.value;
 return Number.isFinite(value)?value:0;
}
function geometry(node:SVGGeometryElement,style:CSSStyleDeclaration):{path:Path2D;key:unknown}|undefined{
 const p=new Path2D(),n=(key:string)=>length(node,key);
 // Geometry CSS can override attributes; use resolved CSS lengths when exposed.
 const v=(key:string)=>{
  const raw=style.getPropertyValue(key);
  if(raw==='auto'||raw==='')return n(key);
  return /^-?(?:\d+(?:\.\d*)?|\.\d+)px$/.test(raw)?parseFloat(raw):NaN;
 };
 switch(node.localName){
  case 'path':{
   const css=style.getPropertyValue('d'),d=css.match(/^path\("([^"]*)"\)$/)?.[1]??(css?'':node.getAttribute('d')??'');
   if(!d)return;
   return {path:new Path2D(d),key:d};
  }
  case 'rect':{
   const x=v('x'),y=v('y'),w=v('width'),h=v('height');
   let rx=v('rx'),ry=v('ry');
   if(style.getPropertyValue('rx')==='auto')rx=ry;
   if(style.getPropertyValue('ry')==='auto')ry=rx;
   if(![x,y,w,h,rx,ry].every(Number.isFinite)||w<=0||h<=0||rx<0||ry<0)return;
   p.roundRect(x,y,w,h,{x:Math.min(rx,w/2),y:Math.min(ry,h/2)});
   return {path:p,key:[x,y,w,h,rx,ry]};
  }
  case 'circle':case 'ellipse':{
   const x=v('cx'),y=v('cy'),rx=v(node.localName==='circle'?'r':'rx'),ry=node.localName==='circle'?rx:v('ry');
   if(![x,y,rx,ry].every(Number.isFinite)||rx<=0||ry<=0)return;
   p.ellipse(x,y,rx,ry,0,0,Math.PI*2);p.closePath();return {path:p,key:[x,y,rx,ry]};
  }
  case 'line':{
   const points=[n('x1'),n('y1'),n('x2'),n('y2')];p.moveTo(points[0],points[1]);p.lineTo(points[2],points[3]);return {path:p,key:points};
  }
  case 'polygon':case 'polyline':{
   const points=(node as SVGPolygonElement).points,coords=Array.from(points,p=>[p.x,p.y]);
   if(!coords.length)return;
   p.moveTo(coords[0][0],coords[0][1]);for(const [x,y] of coords.slice(1))p.lineTo(x,y);
   if(node.localName==='polygon')p.closePath();
   return {path:p,key:coords};
  }
 }
}
/** Local geometry and transforms, independent of wallpaper and screen translation. */
export function readSvgCoverage(svg:SVGSVGElement,rect:Bounds):SvgCoverage|undefined{
 if(svg.getAttribute('aria-hidden')!=='true'||!rect.width||!rect.height)return;
 const root=getComputedStyle(svg);
 if(!simpleStyle(root)||root.position!=='static'&&root.position!=='relative'||root.zIndex!=='auto'||
  root.transform!=='none'||root.rotate!=='none'||root.scale!=='none'||root.translate!=='none'||
  root.backgroundImage!=='none'||parseSpatialInk(root.backgroundColor)?.[3]!==0||
  ['Top','Right','Bottom','Left'].some(side=>parseFloat(root.getPropertyValue('border-'+side.toLowerCase()+'-width'))>0)||
  root.boxShadow!=='none'||parseSpatialInk(root.color)?.[3]!==1||
  ['top','right','bottom','left'].some(side=>parseFloat(root.getPropertyValue('padding-'+side))>0))return;
 // Clip at the native SVG viewport; visible overflow needs a different bounds model.
 const screen=svg.getScreenCTM();
 // Chromium can return a legacy SVGMatrix, which is inherently two-dimensional.
 if(!screen||screen.is2D===false||screen.b!==0||screen.c!==0||screen.a<=0||screen.d<=0)return;
 const clip=root.overflowX!=='visible'&&root.overflowY!=='visible';
 if(!clip)return;
 const shapes:Shape[]=[],keys:unknown[]=[];
 for(const node of svg.children){
  if(!(node instanceof SVGGeometryElement)||node.childElementCount)return;
  const style=getComputedStyle(node);
  if(!simpleStyle(style)||style.color!==root.color||style.getPropertyValue('stroke-dasharray')!=='none'||
   ['marker-start','marker-mid','marker-end'].some(key=>style.getPropertyValue(key)!=='none'))return;
  const fillInk=style.getPropertyValue('fill'),strokeInk=style.getPropertyValue('stroke');
  const fill=fillInk!=='none',stroke=strokeInk!=='none';
  if(fill&&(fillInk!==root.color||style.getPropertyValue('fill-opacity')!=='1')||
   stroke&&(strokeInk!==root.color||style.getPropertyValue('stroke-opacity')!=='1'))return;
  if(!fill&&!stroke)continue;
  const g=geometry(node,style),m=node.getScreenCTM();if(!g||!m||m.is2D===false)return;
  const matrix=[m.a,m.b,m.c,m.d,m.e-rect.left,m.f-rect.top] as const;
  const strokeWidth=style.getPropertyValue('stroke-width');
  const width=stroke?(/^(?:\d+(?:\.\d*)?|\.\d+)px$/.test(strokeWidth)?parseFloat(strokeWidth):NaN):0,miter=Number(style.getPropertyValue('stroke-miterlimit'));
  const cap=style.getPropertyValue('stroke-linecap') as CanvasLineCap,join=style.getPropertyValue('stroke-linejoin') as CanvasLineJoin;
  const rule=style.getPropertyValue('fill-rule') as CanvasFillRule;
  if(!matrix.every(Number.isFinite)||!Number.isFinite(width)||!Number.isFinite(miter)||
   !['butt','round','square'].includes(cap)||!['miter','round','bevel'].includes(join)||
   !['nonzero','evenodd'].includes(rule))return;
  shapes.push({path:g.path,matrix,fill,stroke,rule,width,cap,join,miter});
  keys.push([node.localName,g.key,matrix,fill,stroke,rule,width,cap,join,miter]);
 }
 if(!shapes.length)return;
 return {key:JSON.stringify([rect.width,rect.height,keys]),width:rect.width,height:rect.height,clip,shapes};
}
export function rasterSvgCoverage(ctx:CanvasRenderingContext2D,plan:SvgCoverage,x:number,y:number,ink:string){
 ctx.save();ctx.translate(x,y);
 if(plan.clip){ctx.beginPath();ctx.rect(0,0,plan.width,plan.height);ctx.clip();}
 ctx.fillStyle=ctx.strokeStyle=ink;
 for(const shape of plan.shapes){
  ctx.save();ctx.transform(...shape.matrix);
  if(shape.fill)ctx.fill(shape.path,shape.rule);
  if(shape.stroke&&shape.width>0){
   ctx.lineWidth=shape.width;ctx.lineCap=shape.cap;ctx.lineJoin=shape.join;ctx.miterLimit=shape.miter;ctx.stroke(shape.path);
  }
  ctx.restore();
 }
 ctx.restore();
}
