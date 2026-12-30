import {UI_DECORATION} from '../composer/runtime/appearance/registry.ts';
import {syntaxTree} from '@codemirror/language';
import type {SyntaxNode} from '@lezer/common';
import type {Range,Text} from '@codemirror/state';
import {Decoration,EditorView,ViewPlugin,WidgetType,type ViewUpdate} from '@codemirror/view';

function importedCodeLabel(doc:Text,paragraph:SyntaxNode){
 if(paragraph.name!=='Paragraph')return;
 const line=doc.lineAt(paragraph.to);
 if(line.text!=='Code'||line.to!==paragraph.to)return;
 // The Builder role can share the Markdown paragraph with the label.
 if(line.from===paragraph.from)return line;
 const role=doc.line(line.number-1);
 if(role.from===paragraph.from&&role.text==='**Builder**')return line;
}

// Older captures put a blank line and a standalone multiline code span after the label.
function importedCodeHeader(doc:Text,node:SyntaxNode){
 const paragraph=node.parent,header=paragraph?.prevSibling;
 if(node.name!=='InlineCode'||paragraph?.name!=='Paragraph'||paragraph.from!==node.from||paragraph.to!==node.to||
   !header||
   doc.sliceString(header.to,node.from)!=='\n\n'||doc.lineAt(node.from).number===doc.lineAt(node.to).number)return;
 const [start,end]=node.getChildren('CodeMark');
 if(start&&end&&start.to-start.from===1&&end.to-end.from===1)return importedCodeLabel(doc,header);
}

class CodeBlockControls extends WidgetType {
 constructor(readonly language:string,readonly imported=false){super();}
 eq(other:CodeBlockControls){return this.language===other.language&&this.imported===other.imported;}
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
   const state=view.state,pos=view.posAtDOM(controls);
   let body:string;
   if(this.imported){
    const header=state.doc.lineAt(pos);
    if(header.number+2>state.doc.lines)return;
    const opening=state.doc.line(header.number+2);
    let node=syntaxTree(state).resolve(opening.from,1);
    while(node.parent&&node.name!=='InlineCode')node=node.parent;
    if(importedCodeHeader(state.doc,node)?.from!==header.from)return;
    const [start,end]=node.getChildren('CodeMark');
    body=state.sliceDoc(start.to,end.from);
   }else{
    let node=syntaxTree(state).resolve(pos,-1);
    while(node.parent&&node.name!=='FencedCode')node=node.parent;
    if(node.name!=='FencedCode'||node.getChildren('CodeMark').length!==2)return;
    body=node.getChildren('CodeText').map(part=>state.sliceDoc(part.from,part.to)).join('');
   }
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

function visibleDocumentBlocks(view:EditorView){
 const ranges:Range<Decoration>[]=[];
 const tree=syntaxTree(view.state);
 const doc=view.state.doc;
 const editing=view.state.selection.ranges.map(range=>({
  from:doc.lineAt(range.from).number,to:doc.lineAt(range.to).number,
 }));
 const seen=new Set<string>();
 const active=(number:number)=>view.hasFocus&&editing.some(range=>range.from<=number&&range.to>=number);
 for(const {from,to} of view.visibleRanges)tree.iterate({from,to,enter(ref){
  if(ref.name==='QuoteMark'){
   const line=doc.lineAt(ref.from);
   const key='mark:'+ref.from;
   if(!active(line.number)&&!seen.has(key)){
    seen.add(key);
    const space=view.state.sliceDoc(ref.to,Math.min(ref.to+1,line.to))===' '?1:0;
    ranges.push(Decoration.replace({}).range(ref.from,ref.to+space));
   }
   return;
  }
  let node=ref.node;
  if(ref.name==='Paragraph'&&importedCodeLabel(doc,node)){
   const code=node.nextSibling?.firstChild;
   if(!code||code.name!=='InlineCode')return;
   node=code;
  }
  const imported=node.name==='InlineCode'?importedCodeHeader(doc,node):undefined;
  if(node.name!=='FencedCode'&&node.name!=='Blockquote'&&!imported)return;
  const code=node.name==='FencedCode'||!!imported;
  if(!code){
   for(let parent=node.parent;parent;parent=parent.parent)if(parent.name==='Blockquote')return;
  }
  const [start,end]=code?node.getChildren('CodeMark'):[node,node];
  if(!start||!end)return;
  const opening=imported??doc.lineAt(start.from),closing=doc.lineAt(end.to);
  const first=Math.max(opening.number,doc.lineAt(from).number);
  const last=Math.min(closing.number,doc.lineAt(to).number);
  const block=code?'code':'quote';
  for(let number=first;number<=last;number++){
   const key=block+':'+number;
   if(seen.has(key))continue;
   seen.add(key);
   const line=doc.line(number);
   const edge=(number===opening.number?' document-'+block+'-top':'')+(number===closing.number?' document-'+block+'-bottom':'');
   ranges.push(Decoration.line({class:'document-'+block+'-line'+edge}).range(line.from));
   if(imported&&number===opening.number){
    if(!active(number))ranges.push(Decoration.replace({widget:new CodeBlockControls('',true)}).range(line.from,line.to));
   }else if(code&&number===opening.number){
    const info=node.getChild('CodeInfo');
    const language=info?view.state.sliceDoc(info.from,info.to).split(/\s/,1)[0]:'';
    const widget=new CodeBlockControls(language==='text'?'Plain text':language==='javascript'?'JavaScript':language);
    if(!active(number)&&info)ranges.push(Decoration.replace({}).range(info.from,info.to));
    ranges.push(Decoration.widget({widget,side:1}).range(line.to));
   }
  }
 }});
 return Decoration.set(ranges,true);
}

export const documentBlockPresentation=[
 ViewPlugin.fromClass(class{
  decorations;
  constructor(view:EditorView){this.decorations=visibleDocumentBlocks(view);}
  update(update:ViewUpdate){
   if(update.docChanged||update.selectionSet||update.focusChanged||update.viewportChanged||syntaxTree(update.startState)!==syntaxTree(update.state)){
    this.decorations=visibleDocumentBlocks(update.view);
   }
  }
 },{decorations:plugin=>plugin.decorations}),
 EditorView.theme({
  '.cm-line:is(.document-code-line,.document-quote-line)':{position:'relative',paddingInline:'0.8em'},
  '.cm-line.document-quote-line.document-code-line':{paddingInline:'1.4em'},
  '.cm-line.document-code-line':{fontFamily:'ui-monospace, monospace',fontSize:'0.92em'},
  // Extend the straight sides past each internal seam before clipping.
  // This keeps the shadow from falling off and restarting at every line.
  '.cm-line.document-code-line::after, .cm-line.document-quote-line::before':{
   content:'""',position:'absolute',insetInline:'0',pointerEvents:'none',boxSizing:'border-box',
   '--document-contour-bleed':'3rem','--document-contour-above':'var(--document-contour-bleed)','--document-contour-below':'var(--document-contour-bleed)',
   insetBlockStart:'calc(-1 * var(--document-contour-above))',insetBlockEnd:'calc(-1 * var(--document-contour-below))',
   border:'1px solid '+UI_DECORATION.color,borderBlockWidth:'0',boxShadow:UI_DECORATION.shadow,
   clipPath:'inset(var(--document-contour-above) calc(-1 * var(--document-contour-bleed)) var(--document-contour-below))',
  },
  '.cm-line.document-quote-line.document-code-line::after':{insetInline:'0.45em'},
  '.cm-line.document-code-top::after, .cm-line.document-quote-top::before':{
   '--document-contour-above':'0px',borderBlockStartWidth:'1px',borderStartStartRadius:'8px',borderStartEndRadius:'8px',
   clipPath:'inset(calc(-1 * var(--document-contour-bleed)) calc(-1 * var(--document-contour-bleed)) var(--document-contour-below))',
  },
  '.cm-line.document-code-bottom::after, .cm-line.document-quote-bottom::before':{
   '--document-contour-below':'0px',borderBlockEndWidth:'1px',borderEndStartRadius:'8px',borderEndEndRadius:'8px',
   clipPath:'inset(var(--document-contour-above) calc(-1 * var(--document-contour-bleed)) calc(-1 * var(--document-contour-bleed)))',
  },
  '.cm-line.document-code-top.document-code-bottom::after, .cm-line.document-quote-top.document-quote-bottom::before':{clipPath:'none'},
  '.cm-line.document-code-line span':{backgroundColor:'transparent'},
  '.cm-line:is(.document-code-top,.document-quote-top)':{paddingBlockStart:'0.3em'},
  '.cm-line:is(.document-code-bottom,.document-quote-bottom)':{paddingBlockEnd:'0.3em'},
  '.cm-document-code-controls':{display:'inline-flex',width:'100%',boxSizing:'border-box',alignItems:'center',gap:'0.55em',fontFamily:'system-ui, sans-serif',paddingBottom:'0.35em'},
  '.cm-document-code-controls > span':{color:'var(--visual-text-color,currentColor)',textShadow:'var(--visual-text-textShadow,none)'},
  '.cm-document-code-controls button':{marginInlineStart:'auto',font:'inherit',color:'inherit',cursor:'pointer',background:'transparent',border:'1px solid currentColor',borderRadius:'4px',padding:'0.1em 0.45em'},
 }),
];
