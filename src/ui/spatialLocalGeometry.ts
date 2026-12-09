/** Local layout geometry and its independently changing screen placement.
 * The native screen AABB anchors translation; never invert its width/height
 * as though they were an untransformed rectangle. */
const finite=(...values:number[])=>values.every(Number.isFinite);
const px=(value:string)=>/^[-+]?(?:\d+(?:\.\d+)?|\.\d+)px$/.test(value)?parseFloat(value):NaN;
const quantize=(value:number)=>Math.round(value*64)/64;
function angle(value:string){
 const m=/^([-+]?(?:\d+(?:\.\d+)?|\.\d+))(deg|rad|grad|turn)$/.exec(value);
 if(!m)return NaN;
 return Number(m[1])*(m[2]==='deg'?1:m[2]==='rad'?180/Math.PI:m[2]==='grad'?.9:360);
}
function scale(value:string){
 return value.endsWith('%')?Number(value.slice(0,-1))/100:Number(value);
}
/** Only invertible 2D CSS transforms with an ordinary containing box.
 * Do not infer perspective, 3D or CSS zoom from a flattened rectangle. */
export function readSpatialBasis(element:HTMLElement){
 let result=new DOMMatrix();
 for(let node:HTMLElement|null=element;node;node=node.parentElement){
  const style=getComputedStyle(node);
  if(style.perspective!=='none'||style.transformStyle==='preserve-3d'||
     style.zoom&&style.zoom!=='normal'&&Number(style.zoom)!==1)return;
  const transformed=style.transform!=='none'||style.rotate!=='none'||style.scale!=='none'||style.translate!=='none';
  if(transformed){
   if(style.display==='contents'||style.display==='inline'||style.display.startsWith('table-'))return;
   const matrix=style.transform==='none'?new DOMMatrix():new DOMMatrix(style.transform);
   if(!matrix.is2D)return;
   const local=new DOMMatrix();
   if(style.rotate!=='none'){
    const degrees=angle(style.rotate);
    if(!Number.isFinite(degrees))return;
    local.rotateSelf(degrees);
   }
   if(style.scale!=='none'){
    const parts=style.scale.split(/\s+/).map(scale);
    if(parts.length>2||!finite(...parts))return;
    local.scaleSelf(parts[0],parts[1]??parts[0]);
   }
   // Translation and transform-origin are recovered from the native AABB.
   local.multiplySelf(matrix);
   local.e=local.f=0;
   result=local.multiply(result);
  }
  if(node.matches(':is(:popover-open,:modal,:fullscreen)'))break;
 }
 const {a,b,c,d}=result;
 if(!finite(a,b,c,d)||!Number.isFinite(a*d-b*c)||a*d-b*c===0)return;
 return result;
}
export function localBorderSize(style:CSSStyleDeclaration){
 let width=px(style.width),height=px(style.height);
 if(style.boxSizing!=='border-box'){
  width+=px(style.paddingLeft)+px(style.paddingRight)+px(style.borderLeftWidth)+px(style.borderRightWidth);
  height+=px(style.paddingTop)+px(style.paddingBottom)+px(style.borderTopWidth)+px(style.borderBottomWidth);
 }
 if(!finite(width,height)||width<=0||height<=0)return;
 return {width,height};
}
/** Recover the screen origin of a known local border box. */
export function anchorSpatialFrame(rect:DOMRectReadOnly,width:number,height:number,basis:DOMMatrixReadOnly){
 const {a,b,c,d}=basis;
 const expectedWidth=Math.abs(a)*width+Math.abs(c)*height,expectedHeight=Math.abs(b)*width+Math.abs(d)*height;
 // Compare at the renderer's existing 1/64 CSS-pixel layout precision,
 // in local units rather than amplifying that precision limit under scaling.
 const sx=Math.max(Math.abs(a),Math.abs(c)),sy=Math.max(Math.abs(b),Math.abs(d));
 if(!sx||!sy||Math.abs(rect.width-expectedWidth)/sx>1/64||Math.abs(rect.height-expectedHeight)/sy>1/64)return;
 return new DOMMatrix([a,b,c,d,rect.left-Math.min(0,a*width)-Math.min(0,c*height),rect.top-Math.min(0,b*width)-Math.min(0,d*height)]);
}
export function readSpatialFrame(element:HTMLElement){
 const basis=readSpatialBasis(element),size=localBorderSize(getComputedStyle(element));
 if(!basis||!size||element.getClientRects().length!==1)return;
 const frame=anchorSpatialFrame(element.getBoundingClientRect(),size.width,size.height,basis);
 if(frame)return {frame,...size};
}
/** A horizontal single-row text range's collapsed range supplies its local
 * height even where a 45-degree AABB alone loses an independent dimension. */
export function localTextRect(rect:DOMRectReadOnly,caret:DOMRectReadOnly,frame:DOMMatrixReadOnly,inverse:DOMMatrixReadOnly){
 const {a,b,c,d}=frame;
 const height=Math.abs(c)>Math.abs(d)?caret.width/Math.abs(c):caret.height/Math.abs(d);
 const width=Math.abs(a)>Math.abs(b)?(rect.width-Math.abs(c)*height)/Math.abs(a):(rect.height-Math.abs(d)*height)/Math.abs(b);
 const center=inverse.transformPoint({x:rect.left+rect.width/2,y:rect.top+rect.height/2});
 if(!finite(height,width,center.x,center.y)||height<=0||width< -1/64)return;
 const w=Math.max(0,quantize(width)),h=quantize(height);
 // Reject ranges whose native caret and AABB do not describe the same row.
 const sx=Math.max(Math.abs(a),Math.abs(c)),sy=Math.max(Math.abs(b),Math.abs(d));
 if(Math.abs(rect.width-Math.abs(a)*w-Math.abs(c)*h)/sx>1/64||
    Math.abs(rect.height-Math.abs(b)*w-Math.abs(d)*h)/sy>1/64)return;
 return new DOMRect(quantize(center.x-width/2),quantize(center.y-height/2),w,h);
}
