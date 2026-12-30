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
  label.textContent=this.language||'Plain text';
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
 const seen=new Set<number>();
 for(const {from,to} of view.visibleRanges)tree.iterate({from,to,enter(ref){
  if(ref.name!=='FencedCode')return;
  const opening=view.state.doc.lineAt(ref.from);
  if(opening.to>=from&&opening.to<=to&&!seen.has(opening.to)){
   seen.add(opening.to);
   const node=ref.node;
   if(node.getChildren('CodeMark').length===2){
    const info=node.getChild('CodeInfo');
    const language=info?view.state.sliceDoc(info.from,info.to).split(/\s/,1)[0]:'';
    ranges.push(Decoration.widget({widget:new CodeBlockControls(language),side:1}).range(opening.to));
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
   if(update.docChanged||update.viewportChanged||syntaxTree(update.startState)!==syntaxTree(update.state)){
    this.decorations=visibleCodeControls(update.view);
   }
  }
 },{decorations:plugin=>plugin.decorations}),
 EditorView.theme({
  '.cm-document-code-controls':{display:'inline-flex',alignItems:'center',gap:'0.45em',marginInlineStart:'0.65em',fontFamily:'system-ui, sans-serif',fontSize:'0.82em'},
  '.cm-document-code-controls button':{font:'inherit',color:'inherit',cursor:'pointer',background:'transparent',border:'1px solid currentColor',borderRadius:'4px',padding:'0 0.35em'},
 }),
];
