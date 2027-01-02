// Keeps unread replies across deferred editor disposal, but never across workspaces.
export function createBuilderUnread(){
 const nodes=new Set<string>();
 const icons=new Map<string,(active:boolean)=>void>();
 const listeners=new Set<()=>void>();
 function changed(){for(const notify of listeners)notify();}
 function open(id:string){
  const paint=icons.get(id);
  if(paint){icons.delete(id);paint(false);}
  if(nodes.delete(id))changed();
 }
 function close(id:string){
  if(!icons.has(id))return;
  open(id);
  nodes.add(id);changed();
 }
 function complete(id:string,viewed:boolean,paint?:(active:boolean)=>void){
  if(viewed){open(id);return;}
  if(paint){
   if(icons.get(id)===paint)return;
   open(id);icons.set(id,paint);paint(true);
  }else if(!nodes.has(id)){
   open(id);nodes.add(id);changed();
  }
 }
 return {
  has:(id:string)=>nodes.has(id),open,close,complete,
  clear(){
   for(const paint of icons.values())paint(false);
   icons.clear();
   if(nodes.size){nodes.clear();changed();}
  },
  subscribe(notify:()=>void){listeners.add(notify);return ()=>{listeners.delete(notify);};}
 };
}
export const builderUnread=createBuilderUnread();

// Render-only boost. Keep a visible peak even when the node has no authored glow.
export function unreadNodeGlow(base:number,flash:number){
 return base+Math.max(2,base*3)*flash;
}
