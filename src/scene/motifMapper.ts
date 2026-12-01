import {MOTIF_TUNING,type MotifCopyMode,type MotifPatch,type MotifPoint,type MotifTuning,type PixelMotifs} from '../properties/pixelMotifs.ts';

/** Rasterize the demo's even-odd source selection for planning and rendering. */
export function rasterMotifRegion(polygon:readonly MotifPoint[],width:number,height:number){
 const region=new Uint8Array(width*height);
 for(let row=0;row<height;row++){
  const y=(row+.5)/height,edges:number[]=[];
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
   const [ax,ay]=polygon[j],[bx,by]=polygon[i];
   if((ay>y)!==(by>y))edges.push(ax+(y-ay)*(bx-ax)/(by-ay));
  }
  edges.sort((a,b)=>a-b);
  for(let i=0;i+1<edges.length;i+=2){
   const left=Math.max(0,Math.ceil(edges[i]*width-.5)),right=Math.min(width,Math.ceil(edges[i+1]*width-.5));
   region.fill(255,row*width+left,row*width+right);
  }
 }
 return region;
}

/** Flood from outside the stamp, leaving enclosed holes reserved along with ink. */
function reserveHoles(ink:Uint8Array,width:number,height:number){
 const outside=new Uint8Array(ink.length),queue=new Int32Array(ink.length);
 let count=0;
 function visit(i:number){if(!ink[i]&&!outside[i]){outside[i]=1;queue[count++]=i;}}
 for(let x=0;x<width;x++){visit(x);visit((height-1)*width+x);}
 for(let y=0;y<height;y++){visit(y*width);visit(y*width+width-1);}
 for(let i=0;i<count;i++){
  const at=queue[i],x=at%width,y=Math.floor(at/width);
  if(x)visit(at-1);
  if(x+1<width)visit(at+1);
  if(y)visit(at-width);
  if(y+1<height)visit(at+width);
 }
 return outside.map(v=>1-v);
}

const GRID=64;
const COPY_SCALES=[.75,.625,.5,.4,.32,.25,.2,.16];
type Stamp={scale:number;width:number;height:number;reserve:readonly (readonly [number,number])[]};

/** Pack scaled stamps into free parts of the visible text field, as in the demo. */
export function packMotifCopies(layout:PixelMotifs,selected:(x:number,y:number)=>boolean,mode:MotifCopyMode,tuning:MotifTuning={}):PixelMotifs{
 const {limit=MOTIF_TUNING.limit.initial,detail=MOTIF_TUNING.detail.initial,uniform=0,spacing}=tuning;
 if(mode==='original'||!limit)return layout;
 const primary=layout.patches[0],source=primary.source,[width,height]=layout.size;
 const primaryScale=primary.scale??1;
 const sourceWidth=Math.max(1,Math.round(source[2]/width*GRID)),sourceHeight=Math.max(1,Math.round(source[3]/height*GRID));
 const ink=new Uint8Array(sourceWidth*sourceHeight);
 for(let i=0;i<ink.length;i++)ink[i]=Number(selected(source[0]+(i%sourceWidth+.5)/sourceWidth*source[2],source[1]+(Math.floor(i/sourceWidth)+.5)/sourceHeight*source[3]));
 const occupied=ink.reduce((count,n)=>count+n,0);
 if(!occupied)return layout;
 const protectedInk=reserveHoles(ink,sourceWidth,sourceHeight);
 function stamp(scale:number,primaryStamp=false):Stamp|undefined{
  const w=Math.ceil(source[2]/width*scale*GRID),h=Math.ceil(source[3]/height*scale*GRID);
  const sample=(x:number,y:number)=>Math.floor(y*sourceHeight/h)*sourceWidth+Math.floor(x*sourceWidth/w);
  if(!primaryStamp){
   let overlap=0,inkCount=0,visible=0;
   for(let y=0;y<h;y++)for(let x=0;x<w;x++)visible+=ink[sample(x+.5,y+.5)];
   for(let y=0;y<sourceHeight;y++)for(let x=0;x<sourceWidth;x++){
    const restored=ink[sample(Math.floor((x+.5)*w/sourceWidth)+.5,Math.floor((y+.5)*h/sourceHeight)+.5)];
    inkCount+=restored;overlap+=ink[y*sourceWidth+x]*restored;
   }
   if(visible<3||200*overlap/(occupied+inkCount)<detail)return;
  }
  const reserve:[number,number][]=[];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(protectedInk[sample(x+.5,y+.5)])reserve.push([x,y]);
  return {scale,width:w,height:h,reserve};
 }
 const target=uniform/100;
 const ratios=mode==='uniform'&&target>0?[...COPY_SCALES,target]:COPY_SCALES;
 const levels=[...new Set(ratios)].map(ratio=>stamp(ratio*primaryScale)).filter((value):value is Stamp=>!!value);
 if(!levels.length)return layout;
 const scales=mode==='uniform'?[levels.reduce((closest,level)=>Math.abs(level.scale/primaryScale-target)<Math.abs(closest.scale/primaryScale-target)?level:closest)]:levels;
 const patches:MotifPatch[]=[primary],used=new Uint8Array(GRID*GRID);
 function occupy(x:number,y:number,s:Stamp){
  const gap=spacing===undefined?1:Math.round(Math.max(s.width,s.height)*spacing/100);
  for(const [dx,dy] of s.reserve)for(let yy=Math.max(0,y+dy-gap);yy<=Math.min(GRID-1,y+dy+gap);yy++){
   const left=Math.max(0,x+dx-gap),right=Math.min(GRID,x+dx+gap+1);
   if(left<right)used.fill(1,yy*GRID+left,yy*GRID+right);
  }
 }
 occupy(Math.round(primary.x/width*GRID),Math.round(primary.y/height*GRID),stamp(primaryScale,true)!);
 while(patches.length<=limit){
  const distance=used.map(value=>value?0:GRID);
  for(let y=0;y<GRID;y++)for(let x=0;x<GRID;x++){
   const i=y*GRID+x;
   distance[i]=Math.min(distance[i],x?distance[i-1]+1:1,y?distance[i-GRID]+1:1);
  }
  for(let y=GRID-1;y>=0;y--)for(let x=GRID-1;x>=0;x--){
   const i=y*GRID+x;
   distance[i]=Math.min(distance[i],x+1<GRID?distance[i+1]+1:1,y+1<GRID?distance[i+GRID]+1:1);
  }
  const candidates:number[]=[];
  for(let y=1;y<GRID;y+=2)for(let x=1;x<GRID;x+=2)if(!used[y*GRID+x])candidates.push(y*GRID+x);
  candidates.sort((a,b)=>distance[b]-distance[a]);
  let placed=false;
  for(const s of scales){
   for(const at of candidates.slice(0,128)){
    const x=Math.min(GRID-s.width,Math.max(0,at%GRID-Math.floor(s.width/2)));
    const y=Math.min(GRID-s.height,Math.max(0,Math.floor(at/GRID)-Math.floor(s.height/2)));
    if(s.reserve.some(([dx,dy])=>used[(y+dy)*GRID+x+dx]))continue;
    patches.push({source,x:x/GRID*width,y:y/GRID*height,scale:s.scale});
    occupy(x,y,s);placed=true;break;
   }
   if(placed)break;
  }
  if(!placed)break;
 }
 return {...layout,patches};
}
