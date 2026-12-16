import {installHoverPreviewDriver} from './hoverPreviewDriver.ts';
import {flushSync} from 'react-dom';
import {createContext,useContext,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {createHoverPreview,type HoverValue} from './hoverPreview';
const Context=createContext<ReturnType<typeof createHoverPreview>|null>(null);
export const useHoverPreview=()=>useContext(Context);
export function HoverPreviewScope({children}:{children:ReactNode}){
 const [session]=useState(()=>createHoverPreview(()=>!document.documentElement.classList.contains('value-dragging')));
 useLayoutEffect(()=>installHoverPreviewDriver(session),[session]);
 return <Context.Provider value={session}>{children}</Context.Provider>;
}
export function HoverGesture({create,children,enabled=true}:{create:()=>HoverValue|undefined;children:ReactNode;enabled?:boolean}){
 const session=useHoverPreview(),owner=useRef({}),latest=useRef(create);latest.current=create;
 const root=useRef<HTMLSpanElement>(null);
 useLayoutEffect(()=>{
  if(!enabled)return;
  const element=root.current?.closest('.radial-menu-slot')??root.current;if(!element||!session)return;
  const enter=(event:Event)=>{
   const e=event as PointerEvent;if(e.pointerType!=='mouse'||e.buttons||session.owns(owner.current)||element.closest('[data-hover-preview-disabled]'))return;
   flushSync(()=>session.cancel());
   const currentElement=root.current?.closest('.radial-menu-slot')??root.current;if(!currentElement?.isConnected)return;
   const gesture=latest.current();if(!gesture)return;
   session.enter(owner.current,{relative:gesture.relative,surface:currentElement as HTMLElement,start:(x,y)=>{currentElement.setAttribute('data-hover-preview','');gesture.start(x,y);},move:gesture.move,commit:()=>{currentElement.removeAttribute('data-hover-preview');gesture.commit();},cancel:()=>{currentElement.removeAttribute('data-hover-preview');gesture.cancel();}},e.clientX,e.clientY);
  };
  element.addEventListener('pointerenter',enter);
  return()=>{element.removeEventListener('pointerenter',enter);session.release(owner.current);};
 },[session,enabled]);
 return <span ref={root} style={{display:'contents'}}>{children}</span>;
}
