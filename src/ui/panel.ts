import {VIEW_CLOSE,VIEW_GEOMETRY} from './viewHistory.ts';
import {keepDocumentInViewport,windowViewport,trackWindowViewport} from './windowViewport.ts';
import {windowDrag} from './windowDrag.ts';
import {cursorPosition} from '../composer/runtime/ui/cursorPosition.ts';
import {windowResize} from './windowResize.ts';
import {createWindowExpansion,horizontalWindowEdge,otherWindowBounds,newcomerWindowBounds,availableWindowBounds,restoreCollateralExpansion} from './windowExpansion.ts';
import {registerWindow} from './windowDismissal.ts';
import {universalHistory} from '../core/universalHistory.ts';
let panelSequence=0;
function retainedGeometry(initial:string){let value=initial;return {read:()=>value,write:(next:string)=>{value=next;}};}

// Placement needs the mounted DOM, but its history belongs to the opening action.
export function scheduleWindowPlacement(place:()=>void,actionId=universalHistory.currentActionId){
  requestAnimationFrame(()=>universalHistory.transaction(place,actionId));
}

type PlacementBounds=ReturnType<typeof windowViewport>;
const floatingPlacements=new Map<HTMLElement,(bounds:PlacementBounds)=>void>();
export function registerFloatingPlacement(root:HTMLElement,apply:(bounds:PlacementBounds)=>void){
  floatingPlacements.set(root,apply);
  return ()=>{floatingPlacements.delete(root);};
}
export function makeRoomForPanel(root:HTMLElement,desired:PlacementBounds,minimumWidth=desired.width){
  const view=windowViewport();
  const candidates=[...document.querySelectorAll<HTMLElement>('.panel[data-registered-window]'),...floatingPlacements.keys()];
  const others=candidates.filter(other=>other!==root&&!other.contains(root)&&!root.contains(other)&&other.isConnected&&getComputedStyle(other).visibility!=='hidden'&&getComputedStyle(other).display!=='none').map(panel=>({panel,box:panel.getBoundingClientRect()})).filter(({box})=>box.width>0&&box.height>0).sort((a,b)=>a.box.left-b.box.left);
  if(!others.length)return false;
  const bounds=others.map(({box})=>box);
  if(!root.classList?.contains('node-document-panel')&&
    !bounds.some(box=>desired.left<box.left+box.width&&box.left<desired.left+desired.width&&
      desired.top<box.top+box.height&&box.top<desired.top+desired.height))return false;

  const apply=(panel:HTMLElement,box:ReturnType<typeof windowViewport>)=>{
    const floating=floatingPlacements.get(panel);
    if(floating){floating(box);return;}
    const before=panel.style.cssText;
    Object.assign(panel.style,{left:`${box.left}px`,top:`${box.top}px`,right:'auto',width:`${box.width}px`,height:`${box.height}px`,minWidth:'0px',minHeight:'0px',maxWidth:'none',maxHeight:'none'});
    if(before!==panel.style.cssText)panel.dispatchEvent(new Event(VIEW_GEOMETRY));
  };
  const free=availableWindowBounds(view,desired,bounds,{width:Math.min(minimumWidth,view.width),height:Math.min(desired.height,view.height)});
  if(free){
    const width=Math.min(desired.width,free.width),height=Math.min(desired.height,free.height);
    apply(root,{width,height,left:Math.max(free.left,Math.min(desired.left,free.left+free.width-width)),top:Math.max(free.top,Math.min(desired.top,free.top+free.height-height))});
    return true;
  }
  const plan=newcomerWindowBounds(view,desired,bounds);
  if(plan){others.forEach(({panel},i)=>apply(panel,plan.existing[i]));apply(root,plan.newcomer);return true;}
  return false;
}

let frontDocument:HTMLElement|undefined;
export function revealDocumentPanel(root:HTMLElement){
  if(!root.isConnected)return;
  document.documentElement.removeAttribute('data-window-pointer-bypass');
  // A registered document can be behind a sibling or outside the current viewport.
  if(frontDocument!==root){
    frontDocument?.removeAttribute('data-front-document');
    frontDocument=root;
    root.setAttribute('data-front-document','');
  }
  keepDocumentInViewport(root);
}
export function placeDocumentPanel(root:HTMLElement){
  if(!root.isConnected||root.dataset.historyPlacement)return;
  const v=windowViewport(),width=Math.max(1,(v.width-16)/3);
  const desired={left:v.left+(v.width-width)/2,top:v.top,width,height:v.height};
  // A document can use a narrower column down to its normal CSS minimum.
  const minimumWidth=parseFloat(getComputedStyle(root).minWidth)||width;
  if(makeRoomForPanel(root,desired,Math.min(width,minimumWidth)))return;
  Object.assign(root.style,{width:`${width}px`,minWidth:'0px',left:`${desired.left}px`,top:`${v.top}px`,height:'100dvh',right:'auto'});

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
  let suspended=false;
  const attachGeometry=()=>{if(stopGeometry)return;const stopResize=windowResize(root,recordGeometry),stopDrag=windowDrag(root,heading,recordGeometry),stopViewport=trackWindowViewport(root);stopGeometry=()=>{stopViewport();stopDrag();stopResize();stopGeometry=undefined;};};
  const moveHorizontal=(edge:'left'|'right')=>{
    const before=root.style.cssText,rect=root.getBoundingClientRect(),target=horizontalWindowEdge(windowViewport(),rect,edge,otherWindowBounds(root));
    if(Math.abs(target.left-rect.left)<1)return;
    root.style.left=`${target.left}px`;root.style.right='auto';recordGeometry(before);
  };
  const dispose = () => { if (onClose?.() === false) return;if(root.hasAttribute('data-window-screen-cover'))restoreCollateralExpansion();if(frontDocument===root)frontDocument=undefined;if(suspended){root.hidden=false;suspended=false;}stopGeometry?.();root.dispatchEvent(new Event(VIEW_CLOSE));stopWindow();if(stopHistory){stopHistory();universalHistory.register(owner,retainedGeometry(root.style.cssText));}root.remove(); };
  const register=()=>registerWindow(root,dispose,0,true,undefined,moveHorizontal);
  stopWindow=register();
  heading.append(caption); root.append(heading, body); document.body.append(root);
  scheduleWindowPlacement(() => {
    if (!root.isConnected || root.dataset.historyPlacement || root.classList.contains('node-document-panel')) return;
    const box = root.getBoundingClientRect();
    const v=windowViewport();
    const left = Math.max(v.left, Math.min((point?.x??box.left+box.width/2)-box.width/2, v.left+v.width-box.width));
    const top = Math.max(v.top, Math.min((point?.y??box.top+box.height/2)-box.height/2, v.top+v.height-box.height));
    if(makeRoomForPanel(root,{left,top,width:box.width,height:box.height}))return;
    if(!point)return;
    root.style.left = `${left}px`; root.style.top = `${top}px`; root.style.right = 'auto';

  });
  const maximize=document.createElement('button');maximize.textContent='□';maximize.setAttribute('aria-label','Toggle window expansion');
  const toggleExpansion=createWindowExpansion(root,windowViewport,recordGeometry);
  maximize.onclick=toggleExpansion;
  if(chrome==='standard'){
    const close=document.createElement('button');close.textContent='×';close.setAttribute('aria-label','Close');close.onclick=dispose;
    const actions=document.createElement('div');actions.className='panel-window-actions';actions.append(maximize,close);heading.append(actions);
  }else{
    maximize.className='panel-edge-expand';heading.append(maximize);
  }
  root.addEventListener('pointerdown',event=>{
    if(event.target!==root||event.button!==0)return;
    if(chrome==='edge'&&event.clientY<=root.getBoundingClientRect().top+10)heading.onpointerdown?.call(heading,event);
  });
  attachGeometry();

  return { root, body, close: dispose, setTitle(next:string){if(next===title)return;title=next;titleText.data=next;root.setAttribute('aria-label',next);}, setTitleDetail(text:string){const next=text?` ${text}`:'';if(titleDetail.data!==next)titleDetail.data=next;}, suspend(){if(suspended||!root.isConnected)return;if(root.hasAttribute('data-window-screen-cover'))restoreCollateralExpansion();if(frontDocument===root){frontDocument=undefined;root.removeAttribute('data-front-document');}stopWindow();stopWindow=()=>{};stopGeometry?.();root.hidden=true;suspended=true;}, show(){if(suspended){root.hidden=false;suspended=false;stopWindow=register();attachGeometry();}else if(!root.isConnected){document.body.append(root);stopWindow=register();attachGeometry();}} };
}
