import {Transaction,type TransactionSpec} from '@codemirror/state';
import type {EditorView} from '@codemirror/view';

/** A streamed tail belongs to the editor until it is committed as a normal edit.
 * The owning document's streaming state suspends workspace saves and user edits. */
export function createDocumentStreamPreview(target:EditorView,setStreaming:(active:boolean)=>void,transientDispatch:(spec:TransactionSpec)=>void){
  const at=target.state.doc.length,selection=target.state.selection;
  let active=false;
  return {
    begin(prefix:string){
      if(active)return;
      active=true;setStreaming(true);
      transientDispatch({changes:{from:at,insert:prefix},selection:{anchor:at+prefix.length},scrollIntoView:true,annotations:Transaction.addToHistory.of(false)});
    },
    replace(from:number,to:number,insert:string){
      if(!active)return;
      transientDispatch({changes:{from,to,insert},annotations:Transaction.addToHistory.of(false)});
    },
    restore(connected:boolean){
      try{
        if(active&&connected)transientDispatch({changes:{from:at,to:target.state.doc.length},selection,annotations:Transaction.addToHistory.of(false)});
      }finally{active=false;setStreaming(false);}
    },
  };
}
