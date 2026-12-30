import {syntaxTree} from '@codemirror/language';
import type {Range} from '@codemirror/state';
import {Decoration,EditorView,ViewPlugin,WidgetType,type ViewUpdate} from '@codemirror/view';

class CodeBlockControls extends WidgetType {
 constructor(readonly language:string){super();}
 eq(other:CodeBlockControls){return this.language===other.language;}
 toDOM(view:EditorView){
  const controls=document.createElement('span');
  controls.className='cm-document-code-controls';
  const label=document.createElement('span');
  label.textContent=this.language||'Code';
  const copy=document.createElement('button');
  copy.type='button';
  copy.textContent='Copy code';
  const status=document.createElement('span');
  status.setAttribute('role','status');
  copy.onclick=async()=>{
   if(!controls.isConnected)return;
   let node=syntaxTree(view.state).resolve(view.posAtDOM(controls),-1);
   while(node.parent&&node.name!=='FencedCode')node=node.parent;
   if(node.name!=='FencedCode'||node.getChildren('CodeMark').length!==2)return;
   const body=node.getChildren('CodeText').map(part=>view.state.sliceDoc(part.from,part.to)).join('');
   status.textContent='';
   try{
    await navigator.clipboard.writeText(body);
    status.textContent='Copied';
   }catch{
    status.textContent='Copy failed';
   }
  };
  controls.append(label,copy,status);
  return controls;
 }
}

function visibleCodeControls(view:EditorView){
 const ranges:Range<Decoration>[]=[];
 const tree=syntaxTree(view.state);
 const doc=view.state.doc;
 const editing=view.state.selection.ranges.map(range=>({
  from:doc.lineAt(range.from).number,to:doc.lineAt(range.to).number,
 }));
 const seen=new Set<number>();
 for(const {from,to} of view.visibleRanges)tree.iterate({from,to,enter(ref){
  if(ref.name!=='FencedCode')return;
  const node=ref.node;
  const [start,end]=node.getChildren('CodeMark');
  if(!start||!end)return false;
  const opening=doc.lineAt(start.from),closing=doc.lineAt(end.from);
  const first=Math.max(opening.number,doc.lineAt(from).number);
  const last=Math.min(closing.number,doc.lineAt(to).number);
  const quotes=new Map(node.getChildren('QuoteMark').map(mark=>[doc.lineAt(mark.from).number,mark.to]));
  // The opening quote mark belongs to the surrounding blockquote, not the fence.
  for(let number=first;number<=last;number++){
   if(seen.has(number))continue;
   seen.add(number);
   const line=doc.line(number);
   const active=editing.some(range=>range.from<=number&&range.to>=number);
   const edge=number===opening.number?' document-code-top':number===closing.number?' document-code-bottom':'';
   ranges.push(Decoration.line({class:'document-code-line'+edge}).range(line.from));
   if(number===opening.number){
    const info=node.getChild('CodeInfo');
    const language=info?view.state.sliceDoc(info.from,info.to).split(/\s/,1)[0]:'';
    const widget=new CodeBlockControls(language==='text'?'Plain text':language==='javascript'?'JavaScript':language);
    if(!active&&info)ranges.push(Decoration.replace({}).range(info.from,info.to));
    ranges.push(Decoration.widget({widget,side:1}).range(line.to));
   }
   const quoteEnd=number===opening.number?start.from:quotes.get(number);
   if(!active&&quoteEnd!==undefined&&quoteEnd>line.from){
    const prefixEnd=number===opening.number?quoteEnd:quoteEnd+(view.state.sliceDoc(quoteEnd,quoteEnd+1)===' '?1:0);
    ranges.push(Decoration.replace({}).range(line.from,prefixEnd));
   }
  }
  return false;
 }});
 return Decoration.set(ranges,true);
}

export const documentCodeBlockControls=[
 ViewPlugin.fromClass(class{
  decorations;
  constructor(view:EditorView){this.decorations=visibleCodeControls(view);}
  update(update:ViewUpdate){
   if(update.docChanged||update.selectionSet||update.viewportChanged||syntaxTree(update.startState)!==syntaxTree(update.state)){
    this.decorations=visibleCodeControls(update.view);
   }
  }
 },{decorations:plugin=>plugin.decorations}),
 EditorView.theme({
  '.cm-line.document-code-line':{background:'#20262f',color:'#f0f3f8','--document-text-color':'#f0f3f8','--document-text-shadow':'none',textShadow:'none',fontFamily:'ui-monospace, monospace',fontSize:'0.92em',paddingInline:'0.8em'},
  '.cm-line.document-code-top':{borderRadius:'8px 8px 0 0',paddingTop:'0.35em'},
  '.cm-line.document-code-bottom':{borderRadius:'0 0 8px 8px'},
  '.cm-document-code-controls':{display:'inline-flex',width:'100%',boxSizing:'border-box',alignItems:'center',gap:'0.55em',fontFamily:'system-ui, sans-serif',paddingBottom:'0.35em'},
  '.cm-document-code-controls button':{marginInlineStart:'auto',font:'inherit',color:'inherit',cursor:'pointer',background:'#303a48',border:'1px solid #667386',borderRadius:'4px',padding:'0.1em 0.45em'},
 }),
];
