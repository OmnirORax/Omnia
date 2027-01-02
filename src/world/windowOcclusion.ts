export type ScreenRect={left:number;top:number;width:number;height:number};
export type ProjectedPoint={x:number;y:number;z:number};

/** True when a projected world-node center is covered by a registered DOM window. */
export function pointCoveredByWindow(point:ProjectedPoint,canvas:ScreenRect,windows:readonly ScreenRect[]){
 if(point.z < -1 || point.z > 1 || canvas.width<=0 || canvas.height<=0)return false;
 const x=canvas.left+(point.x+1)*canvas.width/2;
 const y=canvas.top+(1-point.y)*canvas.height/2;
 return windows.some(window=>window.width>0&&window.height>0&&x>=window.left&&x<=window.left+window.width&&y>=window.top&&y<=window.top+window.height);
}

// Skip DOM measurements and projection entirely while window hiding is disabled.
export function refreshOccludedNodes(current:Set<string>,enabled=true,collect:()=>Set<string>){
 if(!enabled){
  if(!current.size)return false;
  current.clear();
  return true;
 }
 const next=collect();
 if(next.size===current.size&&[...next].every(id=>current.has(id)))return false;
 current.clear();for(const id of next)current.add(id);
 return true;
}
