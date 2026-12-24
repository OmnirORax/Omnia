export type PaintTile={x:number;y:number;width:number;height:number};

/** Pack separate window outputs without considering their positions on the page. */
export function packWindowPaint(sizes:readonly {width:number;height:number}[],limit:number){
 const width=Math.min(limit,Math.max(1,...sizes.map(size=>size.width),Math.ceil(Math.sqrt(sizes.reduce((a,s)=>a+s.width*s.height,0)))));
 let x=0,y=0,row=0;
 const tiles:PaintTile[]=[];
 for(const size of sizes){
  if(x+size.width>width){y+=row;x=0;row=0;}
  if(size.width>width||y+size.height>limit)return;
  tiles.push({x,y,...size});
  x+=size.width;row=Math.max(row,size.height);
 }
 return {width,height:Math.max(1,y+row),tiles};
}

export function createWindowPaintSurface(root:HTMLElement){
 const canvas=document.createElement('canvas');
 canvas.className='spatial-gpu-window-paint';
 canvas.setAttribute('data-spatial-presentation','');
 canvas.setAttribute('aria-hidden','true');
 canvas.hidden=true;
 const ctx=canvas.getContext('2d');
 if(!ctx)throw Error('Window paint surface unavailable');
 root.prepend(canvas);
 return {
  canvas,
  present(source:HTMLCanvasElement,tile:PaintTile,left:number,top:number){
   if(canvas.width!==tile.width||canvas.height!==tile.height){
    canvas.width=tile.width;canvas.height=tile.height;
   }
   canvas.style.left=`${left}px`;canvas.style.top=`${top}px`;
   ctx.globalCompositeOperation='copy';
   ctx.drawImage(source,tile.x,tile.y,tile.width,tile.height,0,0,tile.width,tile.height);
   canvas.hidden=false;
  },
 };
}

/** Index presentation owners by their DOM scopes. Placement never walks the window's content. */
export function createSpatialPlacementIndex<T extends Element=HTMLElement>(){
 const scopes=new WeakMap<Element,Set<T>>();
 const paths=new Map<T,Element[]>();
 function remove(owner:T){
  for(const scope of paths.get(owner)??[]){
   const members=scopes.get(scope)!;
   members.delete(owner);
   if(!members.size)scopes.delete(scope);
  }
  paths.delete(owner);
 }
 return {
  track(owner:T,stop?:Element){
   const path:Element[]=[];
   for(let scope:Element|null=owner;scope&&scope!==stop;scope=scope.parentElement)path.push(scope);
   const previous=paths.get(owner);
   if(previous?.length===path.length&&path.every((scope,i)=>scope===previous[i]))return;
   remove(owner);
   paths.set(owner,path);
   for(const scope of path){
    let members=scopes.get(scope);
    if(!members){members=new Set();scopes.set(scope,members);}
    members.add(owner);
   }
  },
  remove,
  within(scope:Element){return scopes.get(scope)??[];},
 };
}

/** A dormant overflow declaration is not an independent glyph clip. Check only
 * during owner selection, and keep actual scroll/ellipsis/clipping boundaries. */
export function clipsVisibleGlyphs(style:Pick<CSSStyleDeclaration,'overflowX'|'overflowY'>,
 box:Pick<HTMLElement,'clientWidth'|'clientHeight'|'scrollWidth'|'scrollHeight'>){
 return style.overflowX!=='visible'&&box.scrollWidth>box.clientWidth||
  style.overflowY!=='visible'&&box.scrollHeight>box.clientHeight;
}

/** Keep scroll-owner glyph coverage near its viewport, not its full content.
 * Reuse the same window during small scrolls; padding preserves halo samples. */
export function scrollGlyphWindow(view:PaintTile,pad:number,previous?:PaintTile):PaintTile{
 const marginX=Math.min(128,Math.ceil(view.width/4));
 const marginY=Math.min(128,Math.ceil(view.height/4));
 const width=Math.ceil(view.width)+2*(pad+marginX)+1;
 const height=Math.ceil(view.height)+2*(pad+marginY)+1;
 if(previous&&previous.width===width&&previous.height===height&&
  previous.x<=view.x-pad&&previous.y<=view.y-pad&&
  previous.x+width>=view.x+view.width+pad&&previous.y+height>=view.y+view.height+pad)return previous;
 return {x:Math.floor(view.x)-pad-marginX,y:Math.floor(view.y)-pad-marginY,width,height};
}
