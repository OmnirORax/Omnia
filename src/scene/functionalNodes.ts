import {addStructure,locate,sameOrigin,type World,type Origin,type Structure,type Vec3,type FunctionalBinding} from '../core/model.ts';
import {childNode} from '../core/nodeOperations.ts';
import {creationCell} from '../core/lattice.ts';
import {acEditableGlowCarrierKeys,acReadGlow,intensityDomain,bindACIntensity} from './acIntensity.ts';
const sameDestination=(a:Origin|undefined,b:Origin|undefined)=>a&&b?sameOrigin(a,b):a===b;
/** Functional exposure is ordinary world placement, not a second graph. */
export function exposeACIntensity(world:World,destination:Origin|undefined,position:Vec3,basis:{right:Vec3;up:Vec3}={right:[1,0,0],up:[0,1,0]}){
 if(destination&&!locate(world,destination))throw Error('AC destination is unavailable.');
 const offset=(point:Vec3,x:number,y:number):Vec3=>point.map((n,i)=>n+basis.right[i]*x+basis.up[i]*y) as Vec3;
 function ensure(id:FunctionalBinding['id'],label:string,point:Vec3,parent?:Structure,symbol?:string,legacyOffset?:Vec3){
  let node=world.nodes.find(n=>n.functional?.id===id&&sameDestination(n.functional.destination,destination)&&(!parent||n.parent&&sameOrigin(n.parent,parent.origin)));
  if(!node){
   node=parent?childNode(world,parent.origin,false,point):addStructure(world,point);
   node.label=label;node.functional={id,...(destination?{destination:structuredClone(destination)}:{})};
  }else if(parent&&legacyOffset&&!node.visual&&node.position.every((n,i)=>n===parent!.position[i]+legacyOffset[i])){
   // Repair only the original generated layout; leave authored placements alone.
   node.position=creationCell({...world,nodes:world.nodes.filter(n=>n!==node)},point);
  }
  if(symbol&&!node.visual)node.visual={character:symbol,showText:false};
  return node;
 }
 const ac=ensure('ac','AC',position);
 const intensity=ensure('ac.intensity','Intensity',offset(ac.position,0,-2),ac);
 const proportional=ensure('ac.intensity.proportional','%',offset(intensity.position,-2,-2),intensity,'%',[ -1,-1,0]);
 ensure('ac.intensity.uniform','−',offset(intensity.position,2,-2),intensity,'−',[1,-1,0]);
 ac.collapsed=false;intensity.collapsed=false;
 return proportional.origin;
}
export function acIntensityOrigins(world:World,origin:Origin){
 const leaf=locate(world,origin),parent=leaf?.parent&&locate(world,leaf.parent),root=parent?.parent&&locate(world,parent.parent);
 return [root,parent,...world.nodes.filter(n=>n.parent&&parent&&sameOrigin(n.parent,parent.origin)&&hasFunctionalDegree(n))].filter((n):n is Structure=>!!n).map(n=>n.origin);
}
/** Resolve the same ordinary selection, without losing the committed target on hover exit. */
export function functionalSelection(world:World,committed:readonly Origin[],hovered?:Origin){
 if(committed.length>1)return;
 const node=hovered&&locate(world,hovered);
 if(node)return hasFunctionalDegree(node)?node:undefined;
 const selected=committed[0]&&locate(world,committed[0]);
 return selected&&hasFunctionalDegree(selected)?selected:undefined;
}
function intensityMode(binding:FunctionalBinding|undefined){
 return binding?.id==='ac.intensity.proportional'?'proportional':binding?.id==='ac.intensity.uniform'?'uniform':undefined;
}
export function functionalDegree(world:World,node:Structure){
 const mode=intensityMode(node.functional);
 if(!mode)return;
 return bindACIntensity(world,node.functional?.destination,mode);
}
export function functionalCaption(world:World,node:Structure){
 const mode=intensityMode(node.functional);
 if(!mode)return undefined;
 const origin=node.functional?.destination,domain=intensityDomain(mode);
 if(origin&&!locate(world,origin))return node.label+' · unavailable';
 return node.label+' '+domain.format(domain.read(acReadGlow(world,origin,acEditableGlowCarrierKeys(world,origin))));
}
export function hasFunctionalDegree(node:Structure|undefined){return !!intensityMode(node?.functional);}
