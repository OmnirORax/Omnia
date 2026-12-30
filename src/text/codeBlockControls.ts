import {UI_DECORATION} from '../composer/runtime/appearance/registry.ts';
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
  if(ref.name!=='FencedCode'&&ref.name!=='Blockquote')return;
  const node=ref.node;
  const code=ref.name==='FencedCode';
  if(!code){
   for(let parent=node.parent;parent;parent=parent.parent)if(parent.name==='Blockquote')return;
  }
  const [start,end]=code?node.getChildren('CodeMark'):[node,node];
  if(!start||!end)return;
  const opening=doc.lineAt(start.from),closing=doc.lineAt(end.to);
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
   if(code&&number===opening.number){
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
