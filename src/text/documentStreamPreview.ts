import {Transaction,type TransactionSpec} from '@codemirror/state';
import type {EditorView} from '@codemirror/view';

/** A streamed tail belongs to the editor until it is committed as a normal edit.
 * The owning document's streaming state suspends workspace saves and user edits. */
export function createDocumentStreamPreview(target:EditorView,setStreaming:(active:boolean)=>void,transientDispatch:(spec:TransactionSpec)=>void,range?:{from:number;to:number}){
  const at=range?.from??target.state.doc.length,originalEnd=range?.to??at,selection=target.state.selection;
  const original=range?target.state.doc.sliceString(at,originalEnd):'';
  let active=false,end=originalEnd;
  return {
    begin(prefix:string){
      if(active)return;
      active=true;setStreaming(true);
      transientDispatch({changes:{from:at,to:originalEnd,insert:prefix},selection:{anchor:at+prefix.length},scrollIntoView:true,annotations:Transaction.addToHistory.of(false)});end=at+prefix.length;
    },
    replace(from:number,to:number,insert:string){
      if(!active)return;
      transientDispatch({changes:{from,to,insert},annotations:Transaction.addToHistory.of(false)});end+=insert.length-(to-from);
    },
    restore(connected:boolean){
      try{
        if(active&&connected)transientDispatch({changes:{from:at,to:end,insert:original},selection,annotations:Transaction.addToHistory.of(false)});
      }finally{active=false;setStreaming(false);}
    },
  };
}
