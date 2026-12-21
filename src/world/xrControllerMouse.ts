/** WebXR xr-standard button indices, translated to DOM mouse button numbers.
 * Additional face buttons follow the Meta Touch profile (A/X, B/Y). */
export const XR_MOUSE_BUTTONS = [[0,0],[1,2],[3,1],[4,3],[5,4]] as const;
export type XRMouseButton=0|1|2|3|4;
export const mouseMask=(button:XRMouseButton)=>[1,4,2,8,16][button];
export function xrMouseButtons(gamepad:Pick<Gamepad,'mapping'|'buttons'>|null|undefined){
 return gamepad&&String(gamepad.mapping)==='xr-standard'?XR_MOUSE_BUTTONS.filter(([index])=>gamepad.buttons[index]?.pressed).map(([,button])=>button):[];
}
/** One mouse gesture at a time; don't reinterpret a held button after release. */
export function createXRMouseEdges(){
 let previous:XRMouseButton[]=[],held:XRMouseButton|undefined;
 return {
  reset(buttons:XRMouseButton[]=[]){previous=[...buttons];held=undefined;},
  update(buttons:XRMouseButton[]){
   const released=held!==undefined&&!buttons.includes(held)?held:undefined;
   if(released!==undefined)held=undefined;
   const pressed=held===undefined?buttons.find(button=>!previous.includes(button)):undefined;
   if(pressed!==undefined)held=pressed;
   previous=[...buttons];return {pressed,released,held};
  },
 };
}
