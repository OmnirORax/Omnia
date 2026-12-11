import {viewHistory} from './viewHistory.ts';
import {UIHistoryScope,useNavigationState} from './useNavigationState.tsx';
import {createRoot} from 'react-dom/client';
import {useRef,useSyncExternalStore} from 'react';
import {ComposerRuntime} from '../composer/runtime/host.tsx';
import {PropertyTree} from '../composer/runtime/appearance/PropertyTreeView.tsx';
import {PropertyEditor} from '../composer/runtime/appearance/Controls.tsx';
import {NODE_BODY,NODE_VISUAL_PROPERTIES,type NodePaint} from '../properties/nodeVisuals.ts';
import {readPaint,writePaint,resetPaint} from '../core/appearance.ts';
import {locate,type Origin,type World} from '../core/model.ts';
import '../composer/runtime/host.css';

/** The actual V1 editor, bound to V2's existing global/local body properties. */
export function nodeVisualEditor(root:HTMLElement,host:{read:()=>World;subscribe:(fn:()=>void)=>()=>void;change:(edit:(world:World)=>void,group?:string)=>void;error:(message:string)=>void;preview?:(patch?:NodePaint)=>void},target:'nodes'|'nodeDefaults',origins:readonly Origin[]){
 const react=createRoot(root),historyScope=`menu:${viewHistory.state.menu?.instance??'node-body'}`,scope=`node-body:${target}:${origins.map(origin=>JSON.stringify(origin)).join(',')}`;
 function View(){
  const world=useSyncExternalStore(host.subscribe,host.read),[property,setProperty]=useNavigationState('body-property','color');
  const before=useRef(new Map<string,string|number|boolean>()),paint=readPaint(world,target,origins[0]);
  const write=(id:string,value:string|number|boolean,preview=false)=>{
   try{if(preview&&host.preview&&NODE_VISUAL_PROPERTIES.find(p=>p.id===id)?.kind==='color'){host.preview({[id]:value});return;}if(preview&&!before.current.has(id))before.current.set(id,paint[id as Exclude<keyof NodePaint,'palette'>]!);if(!preview)before.current.delete(id);
    host.change(world=>writePaint(world,target,origins,{[id]:value}),`${scope}:${id}`);
   }catch(error){host.error(String(error));}
  };
  const cancel=(id:string)=>{if(host.preview&&NODE_VISUAL_PROPERTIES.find(p=>p.id===id)?.kind==='color'){host.preview();return;}const value=before.current.get(id);if(value!==undefined){before.current.delete(id);write(id,value);}};
  const available=NODE_VISUAL_PROPERTIES.map(p=>p.id),exists=target==='nodeDefaults'||origins.some(origin=>!!locate(world,origin));
  return <ComposerRuntime historyScope={historyScope}><PropertyTree transient scope={scope} selected={property} onSelect={setProperty} available={available} editable={exists?available:[]}
   renderEditor={id=><PropertyEditor property={id} previewTargets={[NODE_BODY]} value={paint[id as Exclude<keyof NodePaint,'palette'>]!} disabled={!exists}
    onPreview={value=>write(id,value,true)} onCommit={value=>write(id,value)} onCancelPreview={()=>cancel(id)}/>}/>
   <button type="button" onClick={()=>host.change(world=>resetPaint(world,target,origins))}>Reset</button>
  </ComposerRuntime>;
 }
 react.render(<UIHistoryScope.Provider value={historyScope}><View/></UIHistoryScope.Provider>);return()=>react.unmount();
}
