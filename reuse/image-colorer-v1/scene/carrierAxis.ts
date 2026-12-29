import {MOTIF_GRID as GRID} from '../properties/pixelMotifs.ts';
export function carrierAxis(scale:number,inverse:boolean,repeating:boolean){
 const cells=Array.from({length:GRID},()=>[] as number[]);
 if(repeating){
  // Map full cell spans so small periods cannot skip every other local cell.
  const local=(u:number)=>(.5+(u-.5)/scale*(inverse?-1:1))*GRID;
  for(let i=0;i<GRID;i++){
   const a=local(i/GRID),b=local((i+1)/GRID);
   const first=Math.floor(Math.min(a,b)+1e-8),end=Math.ceil(Math.max(a,b)-1e-8);
   for(let j=first;j<Math.min(end,first+GRID);j++)cells[(j%GRID+GRID)%GRID].push(i);
  }
 }else for(let i=0;i<GRID;i++){
  const screen=.5+((i+.5)/GRID-.5)*scale*(inverse?-1:1);
  if(screen>=0&&screen<1)cells[i].push(Math.floor(screen*GRID));
 }
 return cells;
}
