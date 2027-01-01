import {isolateHistory} from '@codemirror/commands';
import type {EditorView} from '@codemirror/view';
import {ensureSyntaxTree,syntaxTree,syntaxTreeAvailable} from '@codemirror/language';
import {EditorState,Transaction} from '@codemirror/state';

const key='omnia.document.autocorrect';
export function readAutocorrect(){
  try{return localStorage.getItem(key)==='on';}catch{return false;}
}
let suggest:typeof import('./englishCorrection.ts').englishCorrection|undefined;
async function loadDictionary(){
  try{suggest=(await import('./englishCorrection.ts')).englishCorrection;}
  catch{/* Keep the built-in corrections available offline if the chunk is missing. */}
}
let enabled=readAutocorrect();
if(enabled)void loadDictionary();
export function autocorrectEnabled(){return enabled;}
export function setAutocorrect(on:boolean){
  enabled=on;
  if(on&&!suggest)void loadDictionary();
  try{localStorage.setItem(key,on?'on':'off');}catch{/* Session only. */}
}

const corrections=new Map(Object.entries({
  teh:'the',adn:'and',thier:'their',recieve:'receive',recieved:'received',
  seperate:'separate',definately:'definitely',becuase:'because',wierd:'weird',
  dont:"don't",shouldnt:"shouldn't",havent:"haven't",wasnt:"wasn't",theres:"there's",whats:"what's",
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
  if(!word||!syntaxTreeAvailable(state,at))return tr;
  const insert=correction(word,syntaxTree(state),at);
  if(!insert)return tr;
  return [tr,{sequential:true,changes:{from:at-word.length,to:at,insert},annotations:isolateHistory.of('full')}];
});

function correction(word:string,tree:ReturnType<typeof syntaxTree>,at:number){
  if(!/^[A-Z]?[a-z]+$/.test(word))return;
  const lower=word.toLowerCase();
  for(let node=tree.resolveInner(at,-1);node;node=node.parent!){
    if(/Code|Math|Link|URL|HTML|Image/.test(node.name))return;
  }
  const replacement=corrections.get(lower)??(word===lower?suggest?.(lower):undefined);
  if(!replacement)return;
  return word[0]===word[0].toUpperCase()?replacement[0].toUpperCase()+replacement.slice(1):replacement;
}

// The Systems panel takes focus before its click handler runs.
let target:WeakRef<EditorView>|undefined;
export function rememberCorrectionTarget(view:EditorView){target=new WeakRef(view);}
export async function correctLastSelection(){
  const view=target?.deref();
  if(!view?.dom.isConnected||!view.dom.getClientRects().length||!view.state.selection.ranges.some(r=>!r.empty))
    return 'Select text in a document or prompt first.';
  if(view.state.readOnly||!view.contentDOM.isContentEditable)return 'The selection is read-only.';
  const state=view.state,{ranges}=state.selection;
  const stale=()=>view.state.doc!==state.doc||!view.state.selection.eq(state.selection)||!view.dom.isConnected||!view.dom.getClientRects().length||target?.deref()!==view;
  if(!suggest)await loadDictionary();
  if(stale())return 'Selection changed. Try again.';
  const end=ranges[ranges.length-1].to;
  // Finish parsing offscreen Markdown in short slices. Never apply stale offsets.
  let tree=ensureSyntaxTree(state,end,20);
  for(let i=0;!tree&&i<50;i++){
    await new Promise(resolve=>setTimeout(resolve,0));
    if(stale())return 'Selection changed. Try again.';
    tree=ensureSyntaxTree(state,end,20);
  }
  if(!tree)return 'Could not parse the selection. Try a smaller section.';
  const changes:{from:number;to:number;insert:string}[]=[];
  let scanned=0;
  for(const range of ranges){
    if(range.empty)continue;
    const start=Math.max(0,range.from-1);
    const text=state.sliceDoc(start,Math.min(state.doc.length,range.to+2));
    for(const match of text.matchAll(/(?<![\p{L}\p{N}_'’@./\\-])[A-Za-z]+(?![\p{L}\p{N}_'’@/\\-]|\.[\p{L}\p{N}])/gu)){
      if(++scanned%256===0){
        await new Promise(resolve=>setTimeout(resolve,0));
        if(stale())return 'Selection changed. Try again.';
      }
      const from=start+match.index,to=from+match[0].length;
      if(from<range.from||to>range.to)continue;
      const insert=correction(match[0],tree,to);
      if(insert)changes.push({from,to,insert});
    }
  }
  if(!changes.length)return 'No corrections found.';
  if(view.state.readOnly||!view.contentDOM.isContentEditable)return 'The selection is read-only.';
  const tr=view.state.update({changes,annotations:isolateHistory.of('full'),userEvent:'input.autocorrect'});
  if(!tr.docChanged)return 'Editing is currently locked.';
  view.dispatch(tr);
  view.focus();
  return `Corrected ${changes.length} ${changes.length===1?'word':'words'}.`;
}
