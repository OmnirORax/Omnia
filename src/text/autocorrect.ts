import {isolateHistory} from '@codemirror/commands';
import {syntaxTree,syntaxTreeAvailable} from '@codemirror/language';
import {EditorState,Transaction} from '@codemirror/state';

const key='omnia.document.autocorrect';
export function readAutocorrect(){
  try{return localStorage.getItem(key)==='on';}catch{return false;}
}
let enabled=readAutocorrect();
export function autocorrectEnabled(){return enabled;}
export function setAutocorrect(on:boolean){
  enabled=on;
  try{localStorage.setItem(key,on?'on':'off');}catch{/* Session only. */}
}

const corrections=new Map(Object.entries({
  teh:'the',adn:'and',thier:'their',recieve:'receive',recieved:'received',
  seperate:'separate',definately:'definitely',becuase:'because',wierd:'weird',
  doesnt:"doesn't",didnt:"didn't",isnt:"isn't",couldnt:"couldn't",wouldnt:"wouldn't",
}));

// Limit work to one typed boundary. Leave composition, paste, imports and code alone.
export const documentAutocorrect=EditorState.transactionFilter.of(tr=>{
  if(!enabled||tr.annotation(Transaction.userEvent)!=='input.type'||!tr.docChanged)return tr;
  const state=tr.startState,{main,ranges}=state.selection;
  if(ranges.length!==1||!main.empty||tr.newDoc.length!==state.doc.length+1)return tr;
  const at=main.head;
  if(tr.changes.mapPos(at,-1)!==at||tr.changes.mapPos(at,1)!==at+1||
     !/^[ .,!?;:]$/.test(tr.newDoc.sliceString(at,at+1)))return tr;
  if(/[\p{L}\p{N}_]/u.test(state.sliceDoc(at,at+1)))return tr;
  const prefix=state.sliceDoc(Math.max(0,at-24),at);
  const word=/(?:^|[\s(“"])([A-Za-z]+)$/.exec(prefix)?.[1];
  if(!word||!/^([A-Z]?[a-z]+)$/.test(word))return tr;
  const replacement=corrections.get(word.toLowerCase());
  if(!replacement||!syntaxTreeAvailable(state,at))return tr;
  for(let node=syntaxTree(state).resolveInner(at,-1);node;node=node.parent!){
    if(/Code|Math|Link|URL|HTML|Image/.test(node.name))return tr;
  }
  const insert=word[0]===word[0].toUpperCase()?replacement[0].toUpperCase()+replacement.slice(1):replacement;
  return [tr,{sequential:true,changes:{from:at-word.length,to:at,insert},annotations:isolateHistory.of('full')}];
});
