// A paired title outlives its editor window, but belongs only to the current workspace.
export function createBuilderTitles(){
  const titles=new Map<string,string>();
  const listeners=new Set<(ids:readonly string[])=>void>();
  function set(id:string,value:string){
    const title=value.trim();
    if((titles.get(id)??'')===title)return;
    if(title)titles.set(id,title);else titles.delete(id);
    for(const notify of listeners)notify([id]);
  }
  return {
    set,
    title:(id:string)=>titles.get(id)??'',
    caption(id:string,name:string){
      const title=titles.get(id);
      if(!title||name.trim()===title)return name;
      return name.trim()?name+'\n'+title:title;
    },
    clear(){const ids=[...titles.keys()];titles.clear();if(ids.length)for(const notify of listeners)notify(ids);},
    subscribe(listener:(ids:readonly string[])=>void){listeners.add(listener);return ()=>listeners.delete(listener);}
  };
}
export const builderTitles=createBuilderTitles();
