// Two seconds at up to 512 sampled frames/second, independent of pointer polling rate.
// One expired predecessor is retained only to trim the first live segment.
export const MOUSE_TRAIL_CAPACITY=1024;
export function createMouseTrailHistory(capacity=MOUSE_TRAIL_CAPACITY){
 const xs=new Float32Array(capacity),ys=new Float32Array(capacity),times=new Float64Array(capacity);
 let start=0,count=0;
 const index=(i:number)=>(start+i)%capacity;
 const bounds={left:0,top:0,right:0,bottom:0,segments:0};
 function drop(){start=(start+1)%capacity;count--;}
 return {
  get count(){return count;},
  clear(){start=count=0;},
  append(x:number,y:number,time:number){
   x=Math.fround(x);y=Math.fround(y);
   if(count){const last=index(count-1);if(xs[last]===x&&ys[last]===y)return false;}
   if(count===capacity)drop();
   const i=index(count++);xs[i]=x;ys[i]=y;times[i]=time;return true;
  },
  prune(now:number,lifetime:number){
   const cutoff=now-lifetime;
   if(count&&times[index(count-1)]<=cutoff){start=count=0;return;}
   while(count>1&&times[index(1)]<=cutoff)drop();
  },
  write(endpoints:Float32Array,ages:Float32Array,now:number,lifetime:number){
   const cutoff=now-lifetime;
   bounds.left=bounds.top=Infinity;bounds.right=bounds.bottom=-Infinity;
   const segments=count?Math.max(1,count-1):0;bounds.segments=segments;
   for(let j=0;j<segments;j++){
    const a=index(j),b=index(Math.min(j+1,count-1));
    let x=xs[a],y=ys[a],t=times[a];
    const bx=xs[b],by=ys[b],bt=times[b];
    if(t<cutoff&&bt>t){const f=(cutoff-t)/(bt-t);x+=(bx-x)*f;y+=(by-y)*f;t=cutoff;}
    const i=4*j,k=2*j;
    endpoints[i]=x;endpoints[i+1]=y;endpoints[i+2]=bx;endpoints[i+3]=by;
    ages[k]=Math.max(0,Math.min(1,(now-t)/lifetime));ages[k+1]=Math.max(0,Math.min(1,(now-bt)/lifetime));
    bounds.left=Math.min(bounds.left,x,bx);bounds.top=Math.min(bounds.top,y,by);
    bounds.right=Math.max(bounds.right,x,bx);bounds.bottom=Math.max(bounds.bottom,y,by);
   }
   return bounds;
  },
 };
}

// A non-overlapping straight strip, plus the outer sector at each turn and
// two endpoint caps. Every vertex carries its emitting center and temporal age.
// The sector polygons circumscribe their arcs; the fragment shader cuts the
// actual radial profile. No full-size disk is drawn at every sample.
export const MOUSE_TRAIL_VERTEX_STRIDE=5;
export const MOUSE_TRAIL_MAX_VERTICES=MOUSE_TRAIL_CAPACITY*18+12;
export function createMouseTrailRibbon(vertices:Float32Array){
 let count=0;
 function vertex(x:number,y:number,cx:number,cy:number,age:number){
  const i=count++*MOUSE_TRAIL_VERTEX_STRIDE;
  vertices[i]=x;vertices[i+1]=y;vertices[i+2]=cx;vertices[i+3]=cy;vertices[i+4]=age;
 }
 // Quad with a constant emitter center, used for caps and turn wedges.
 function patch(cx:number,cy:number,age:number,x0:number,y0:number,x1:number,y1:number,x2:number,y2:number,x3:number,y3:number){
  vertex(x0,y0,cx,cy,age);vertex(x1,y1,cx,cy,age);vertex(x2,y2,cx,cy,age);
  vertex(x0,y0,cx,cy,age);vertex(x2,y2,cx,cy,age);vertex(x3,y3,cx,cy,age);
 }
 function sector(cx:number,cy:number,age:number,r:number,ax:number,ay:number,bx:number,by:number){
  // Each sector spans at most 90 degrees. Intersect the two tangent
  // lines, so its quad fully covers the circular arc without a radial fan.
  const scale=r/(1+ax*bx+ay*by);
  patch(cx,cy,age,cx,cy,cx+r*ax,cy+r*ay,cx+scale*(ax+bx),cy+scale*(ay+by),cx+r*bx,cy+r*by);
 }
 return function build(endpoints:Float32Array,ages:Float32Array,segments:number,radius:number,spread:number,taper:number,padding:number){
  count=0;
  let previousX=0,previousY=0,lastX=0,lastY=0,lastAge=0,lastR=0,hasSegment=false;
  for(let i=0;i<segments;i++){
   const j=i*4,k=i*2,x=endpoints[j],y=endpoints[j+1],bx=endpoints[j+2],by=endpoints[j+3];
   const a=ages[k],b=ages[k+1],ra=radius*(1-taper*a)+spread+padding,rb=radius*(1-taper*b)+spread+padding;
   const dx=bx-x,dy=by-y,len=Math.hypot(dx,dy);
   if(!len){
    if(segments===1)patch(x,y,a,x-ra,y-ra,x+ra,y-ra,x+ra,y+ra,x-ra,y+ra);
    continue;
   }
   const tx=dx/len,ty=dy/len,nx=-ty,ny=tx;
   if(!hasSegment){
    // Start cap: exactly one half-disk's bounding rectangle.
    patch(x,y,a,x+nx*ra,y+ny*ra,x-nx*ra,y-ny*ra,x-(nx+tx)*ra,y-(ny+ty)*ra,x+(nx-tx)*ra,y+(ny-ty)*ra);
   }else{
    const cross=previousX*ty-previousY*tx,dot=previousX*tx+previousY*ty;
    if(cross!==0||dot<0){
     const sign=cross>=0?-1:1,ax=-previousY*sign,ay=previousX*sign,ex=nx*sign,ey=ny*sign;
     if(dot>=0)sector(x,y,a,ra,ax,ay,ex,ey);
     else{
      const mx=ax+ex,my=ay+ey,m=Math.hypot(mx,my);
      // The exact reversal has no normal bisector; the old forward
      // direction is the exterior of its semicircular joint.
      const ux=m?mx/m:previousX,uy=m?my/m:previousY;
      sector(x,y,a,ra,ax,ay,ux,uy);sector(x,y,a,ra,ux,uy,ex,ey);
     }
    }
   }
   vertex(x+nx*ra,y+ny*ra,x,y,a);vertex(x-nx*ra,y-ny*ra,x,y,a);vertex(bx+nx*rb,by+ny*rb,bx,by,b);
   vertex(bx+nx*rb,by+ny*rb,bx,by,b);vertex(x-nx*ra,y-ny*ra,x,y,a);vertex(bx-nx*rb,by-ny*rb,bx,by,b);
   previousX=tx;previousY=ty;lastX=bx;lastY=by;lastAge=b;lastR=rb;hasSegment=true;
  }
  if(hasSegment){
   const x=lastX,y=lastY,r=lastR,tx=previousX,ty=previousY,nx=-ty,ny=tx;
   patch(x,y,lastAge,x+nx*r,y+ny*r,x-nx*r,y-ny*r,x+(tx-nx)*r,y+(ty-ny)*r,x+(tx+nx)*r,y+(ty+ny)*r);
  }
  return count;
 };
}
