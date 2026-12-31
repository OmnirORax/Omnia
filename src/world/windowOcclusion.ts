export type ScreenRect={left:number;top:number;width:number;height:number};
export type ProjectedPoint={x:number;y:number;z:number};

/** True when a projected world-node center is covered by a registered DOM window. */
export function pointCoveredByWindow(point:ProjectedPoint,canvas:ScreenRect,windows:readonly ScreenRect[]){
 if(point.z < -1 || point.z > 1 || canvas.width<=0 || canvas.height<=0)return false;
 const x=canvas.left+(point.x+1)*canvas.width/2;
 const y=canvas.top+(1-point.y)*canvas.height/2;
 return windows.some(window=>window.width>0&&window.height>0&&x>=window.left&&x<=window.left+window.width&&y>=window.top&&y<=window.top+window.height);
}

type Display={visible:boolean};
type WindowNode={layoutVisible:boolean;group:Display};
type WindowConnector={key:string;from:Display;to:Display;line:Display;arrow:Display};

/** Window coverage masks the existing layout. It must never displace a node
 * (which could uncover it again), or recreate a connector on a camera step. */
export function applyWindowCoverage<T extends WindowNode>(nodes:Iterable<T>,covered:(node:T)=>boolean){
 let changed=false,visible=false;
 for(const node of nodes){
  const show=node.layoutVisible&&!covered(node);
  if(node.group.visible!==show){node.group.visible=show;changed=true;}
  visible||=show;
 }
 return {changed,visible};
}

export function syncWindowConnectors(connectors:readonly WindowConnector[],captions:ReadonlyMap<string,{mesh:Display}>){
 for(const edge of connectors){
  const show=edge.from.visible&&edge.to.visible;
  edge.line.visible=edge.arrow.visible=show;
  const caption=captions.get(edge.key);
  if(caption)caption.mesh.visible=show;
 }
}
