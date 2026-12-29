import {VIEW_CLOSE,VIEW_GEOMETRY} from './viewHistory.ts';
import {windowViewport,trackWindowViewport} from './windowViewport.ts';
import {windowDrag} from './windowDrag.ts';
import {cursorPosition} from '../composer/runtime/ui/cursorPosition.ts';
import {windowResize} from './windowResize.ts';
import {createWindowExpansion,horizontalWindowEdge,otherWindowBounds} from './windowExpansion.ts';
import {registerWindow} from './windowDismissal.ts';
import {universalHistory} from '../core/universalHistory.ts';
let panelSequence=0;
function retainedGeometry(initial:string){let value=initial;return {read:()=>value,write:(next:string)=>{value=next;}};}

export function placeDocumentPanel(root:HTMLElement){
  if(!root.isConnected||root.dataset.historyPlacement)return;
  const margin=8,available=Math.max(1,window.innerWidth-2*margin);
  const existing=Array.from(document.querySelectorAll<HTMLElement>('.node-document-panel')).filter(panel=>panel!==root&&panel.isConnected).map(panel=>({panel,box:panel.getBoundingClientRect()})).sort((a,b)=>a.box.left-b.box.left);
  const width=Math.min(available/4,available/(existing.length+1));
  const total=existing.reduce((sum,item)=>sum+item.box.width,0);
  const scale=total>0?Math.min(1,(available-width)/total):1;
  let left=margin+Math.max(0,(available-(total*scale+width))/2);
  for(const {panel,box} of existing){
    const before=panel.style.cssText,nextWidth=box.width*scale;
    Object.assign(panel.style,{left:`${left}px`,top:'0px',height:'100dvh',right:'auto',width:`${nextWidth}px`,minWidth:'0px'});
    left+=nextWidth;
    if(before!==panel.style.cssText)panel.dispatchEvent(new Event(VIEW_GEOMETRY));
  }
  Object.assign(root.style,{width:`${width}px`,minWidth:'0px',left:`${left}px`,top:'0px',height:'100dvh',right:'auto'});

}

export function panel(title: string, onClose?: () => void | boolean, placement:'cursor'|'default'='cursor',chrome:'standard'|'edge'='standard') {
  const owner=`panel:${++panelSequence}`;
  const point = placement==='cursor'?cursorPosition():undefined;
  const root = document.createElement('section'); root.className = 'panel'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', title);
  root.dataset.inputOwner = '';
  const heading = document.createElement('header'), caption = document.createElement('span'), body = document.createElement('div');
  if(chrome==='edge'){root.classList.add('edge-panel');heading.classList.add('panel-edge');}
  const titleText=document.createTextNode(title),titleDetail=document.createTextNode('');caption.append(titleText,titleDetail); body.className = 'panel-body';
  let stopHistory:(()=>void)|undefined;
  const recordGeometry=(before:string)=>{if(root.dataset.historyWindow){root.dispatchEvent(new Event(VIEW_GEOMETRY));return;}stopHistory??=universalHistory.register(owner,{read:()=>root.style.cssText,write:value=>{root.style.cssText=value;}});universalHistory.record(owner,before,root.style.cssText,['ui'],['omnium',owner]);};
  let stopWindow=()=>{},stopGeometry:(()=>void)|undefined;
  const attachGeometry=()=>{if(stopGeometry)return;const stopResize=windowResize(root,recordGeometry),stopDrag=windowDrag(root,heading,recordGeometry),stopViewport=trackWindowViewport(root);stopGeometry=()=>{stopViewport();stopDrag();stopResize();stopGeometry=undefined;};};
  const moveHorizontal=(edge:'left'|'right')=>{
    const before=root.style.cssText,rect=root.getBoundingClientRect(),target=horizontalWindowEdge(windowViewport(),rect,edge,otherWindowBounds(root));
    if(Math.abs(target.left-rect.left)<1)return;
    root.style.left=`${target.left}px`;root.style.right='auto';recordGeometry(before);
  };
  const dispose = () => { if (onClose?.() === false) return;stopGeometry?.();root.dispatchEvent(new Event(VIEW_CLOSE));stopWindow();if(stopHistory){stopHistory();universalHistory.register(owner,retainedGeometry(root.style.cssText));}root.remove(); };
  const register=()=>registerWindow(root,dispose,0,true,undefined,moveHorizontal);
  stopWindow=register();
  heading.append(caption); root.append(heading, body); document.body.append(root);
  requestAnimationFrame(() => {
    if (!root.isConnected || !point || root.dataset.historyPlacement) return;
    const box = root.getBoundingClientRect();
    const v=windowViewport();
    const left = Math.max(v.left, Math.min(point.x-box.width/2, v.left+v.width-box.width));
    const top = Math.max(v.top, Math.min(point.y-box.height/2, v.top+v.height-box.height));
    root.style.left = `${left}px`; root.style.top = `${top}px`; root.style.right = 'auto';

  });
  const maximize=document.createElement('button');maximize.textContent='□';maximize.setAttribute('aria-label','Toggle window expansion');
  const isDocument=()=>root.classList.contains('node-document-panel');
  maximize.onclick=createWindowExpansion(root,()=>{
    const v=windowViewport(),documentPanel=isDocument(),horizontalMargin=documentPanel?0:8,verticalMargin=documentPanel?0:8;
    return {left:v.left+horizontalMargin,top:v.top+verticalMargin,width:Math.max(1,v.width-2*horizontalMargin),height:Math.max(1,v.height-2*verticalMargin)};
  },recordGeometry,isDocument);
  if(chrome==='standard'){
    const close=document.createElement('button');close.textContent='×';close.setAttribute('aria-label','Close');close.onclick=dispose;
    const actions=document.createElement('div');actions.append(maximize,close);heading.append(actions);
  }else{
    maximize.className='panel-edge-expand';heading.append(maximize);
  }
  root.addEventListener('pointerdown',event=>{
    if(event.target!==root||event.button!==0)return;
    if(chrome==='edge'&&event.clientY<=root.getBoundingClientRect().top+10)heading.onpointerdown?.call(heading,event);
  });
  attachGeometry();

  return { root, body, close: dispose, setTitle(next:string){if(next===title)return;title=next;titleText.data=next;root.setAttribute('aria-label',next);}, setTitleDetail(text:string){const next=text?` ${text}`:'';if(titleDetail.data!==next)titleDetail.data=next;}, show(){if(!root.isConnected){document.body.append(root);stopWindow=register();attachGeometry();}} };
}
