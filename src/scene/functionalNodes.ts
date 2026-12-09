import {addStructure,bind,locate,sameOrigin,type World,type Origin,type Structure,type Vec3,type FunctionalBinding} from '../core/model.ts';
import {acEditableGlowKeys,acReadGlow,intensityDomain,bindACIntensity} from './acIntensity.ts';
const sameDestination=(a:Origin|undefined,b:Origin|undefined)=>a&&b?sameOrigin(a,b):a===b;
export function exposeACIntensity(world:World,destination:Origin|undefined,position:Vec3){
 if(destination&&!locate(world,destination))throw Error('AC destination is unavailable.');
 function ensure(id:FunctionalBinding['id'],label:string,point:Vec3,parent?:Structure){
  let node=world.nodes.find(n=>n.functional?.id===id&&sameDestination(n.functional.destination,destination)&&(!parent||n.parent&&sameOrigin(n.parent,parent.origin)));
  if(!node){
   node=addStructure(world,point);node.label=label;node.functional={id,...(destination?{destination:structuredClone(destination)}:{})};
   if(parent){node.parent=structuredClone(parent.origin);parent.parts.push(bind(node,'follow',world));}
  }
  return node;
 }
 const ac=ensure('ac','AC',position);
 const intensity=ensure('ac.intensity','Intensity',[ac.position[0],ac.position[1]-1,ac.position[2]],ac);
 const proportional=ensure('ac.intensity.proportional','%',[intensity.position[0]-1,intensity.position[1]-1,intensity.position[2]],intensity);
 ensure('ac.intensity.uniform','−',[intensity.position[0]+1,intensity.position[1]-1,intensity.position[2]],intensity);
 ac.collapsed=false;intensity.collapsed=false;
 return proportional.origin;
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
 if(!mode)return node.label;
 const origin=node.functional?.destination,domain=intensityDomain(mode);
 if(origin&&!locate(world,origin))return node.label+' · unavailable';
 return node.label+' '+domain.format(domain.read(acReadGlow(world,origin,acEditableGlowKeys(world,origin))));
}
export function hasFunctionalDegree(node:Structure|undefined){return !!intensityMode(node?.functional);}
