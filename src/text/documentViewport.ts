import type {EditorView} from '@codemirror/view';

export function observeDocumentViewport(view:EditorView,refresh:()=>void,scroll=refresh){
 view.scrollDOM.addEventListener('scroll',scroll,{passive:true});
 window.addEventListener('resize',refresh);
 const panel=view.dom.closest('.node-document-panel'),observer=new MutationObserver(refresh);
 if(panel)observer.observe(panel,{attributes:true,attributeFilter:['style']});
 return ()=>{observer.disconnect();window.removeEventListener('resize',refresh);view.scrollDOM.removeEventListener('scroll',scroll);};
}
