import {comboPalette,type ImageColorCombo} from './colorCombo.ts';
/** Historical method with its application write owner supplied as a port. */
export function createImageColorApplication<World,Origin>(writePaint:(world:World,target:'nodeText'|'text'|'nodes'|'nodeDefaults',origins:readonly Origin[],patch:{color:string;glowColor:string;palette?:ReturnType<typeof comboPalette>})=>void){
function applyImageColorCombo(world:World,combo:ImageColorCombo,origin?:Origin){writePaint(world,origin?'nodeText':'text',origin?[origin]:[],{color:combo.text,glowColor:combo.textGlow,palette:comboPalette(combo)});writePaint(world,origin?'nodes':'nodeDefaults',origin?[origin]:[],{color:combo.node,glowColor:combo.nodeGlow});}

return applyImageColorCombo;
}
