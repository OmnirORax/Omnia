import type {ConfirmedMathValue} from './operationNumber.ts';
export function positionCursorReadout(output:HTMLElement,point:{x:number;y:number},offset=14,size?:{width:number;height:number}){output.style.left=`${Math.max(4,Math.min(point.x+14,(globalThis.innerWidth??1024)-(size?.width??output.offsetWidth??0)-8))}px`;output.style.top=`${Math.max(4,Math.min(point.y+offset,(globalThis.innerHeight??768)-(size?.height??output.offsetHeight??0)-8))}px`;}
export function formatMathConfiguration(config:ConfirmedMathValue){const number=(n:number)=>Number(n.toPrecision(8)).toString();return config.mode==='value'?(config.equilibrium!==undefined&&config.snap!==undefined?`${number(config.equilibrium)} ${config.count<0?'−':'+'} ${Math.abs(config.count)}×${number(config.snap)} = ${number(config.value)}`:number(config.value)):config.mode==='division'?`${number(config.anchor)}/${config.count} = ${number(config.value)}`:`${number(config.anchor)}${config.mode==='halving'?'/':'×'}2^${config.count} = ${number(config.value)}`;}

let transient:HTMLOutputElement|undefined,transientTimer:ReturnType<typeof setTimeout>|undefined;
/** Short-lived operation feedback, positioned once at the invocation point. */
export function showTransientCursorReadout(message:string,point:{x:number;y:number}){
 if(transientTimer!==undefined)clearTimeout(transientTimer);
 if(!transient?.isConnected){transient=document.createElement('output');transient.className='axis-coordinate';transient.style.zIndex='2147483647';transient.setAttribute('data-spatial-exclude','');document.body.append(transient);}
 transient.textContent=message;positionCursorReadout(transient,point,24);
 transientTimer=setTimeout(()=>{transient?.remove();transient=undefined;transientTimer=undefined;},1000);
}
