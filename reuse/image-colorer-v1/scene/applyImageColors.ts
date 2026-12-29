import {type ImageColorCombo} from './colorCombo.ts';
/** Discarded node-writing delta; the surviving text write is omitted. */
export function createImageColorApplication<World,Origin>(writePaint:(world:World,target:'nodes'|'nodeDefaults',origins:readonly Origin[],patch:{color:string;glowColor:string})=>void){
function applyImageColorCombo(world:World,combo:ImageColorCombo,origin?:Origin){writePaint(world,origin?'nodes':'nodeDefaults',origin?[origin]:[],{color:combo.node,glowColor:combo.nodeGlow});}

return applyImageColorCombo;
}
