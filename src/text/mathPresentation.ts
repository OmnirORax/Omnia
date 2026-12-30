import {syntaxTree} from '@codemirror/language';
import {StateField,type EditorState,type Range} from '@codemirror/state';
import {Decoration,EditorView,WidgetType,type DecorationSet} from '@codemirror/view';
import {mathAt} from './mathSyntax.ts';

let renderer:Promise<typeof import('katex')>|undefined;
// Shared by editor widgets and rendered table cells.
export function renderDocumentMath(element:HTMLElement,source:string,display:boolean,measure:()=>void){
 element.textContent=source;
 element.title=source;
 // Fetch only when the first formula becomes visible. Native MathML
 // supplies accessible semantics without downloading font bundles.
 (renderer??=import('katex')).then(({default:katex})=>{
  if(!element.isConnected)return;
  try{katex.render(source,element,{displayMode:display,output:'mathml',trust:false,throwOnError:true,maxExpand:1000,maxSize:20});measure();}
  catch{/* Keep readable source for unsupported TeX. */}
 }).catch(()=>{});
}
class MathWidget extends WidgetType{
 readonly source:string;
 readonly display:boolean;
 constructor(source:string,display:boolean){super();this.source=source;this.display=display;}
 eq(other:MathWidget){return this.source===other.source&&this.display===other.display;}
 toDOM(view:EditorView){
  const element=view.dom.ownerDocument.createElement('span');
  element.className='document-math'+(this.display?' document-math-display':'');
  element.textContent=this.source;
  element.title=this.source;
  element.addEventListener('mousedown',event=>{
   if(event.button!==0)return;
   event.preventDefault();
   const pos=view.posAtDOM(element);
   // Place the caret inside the delimiters, revealing the source.
   view.dispatch({selection:{anchor:Math.min(view.state.doc.length,pos+1)}});
   view.focus();
  });
  renderDocumentMath(element,this.source,this.display,()=>view.requestMeasure());
  return element;
 }
}
type Formula={from:number;to:number;source:string;display:boolean};
function formulas(state:EditorState){
 const found:Formula[]=[];
 syntaxTree(state).iterate({enter(node){
  if(node.name==='Table'||node.name==='FencedCode'||node.name==='CodeBlock'||node.name==='InlineCode')return false;
  if(node.name!=='InlineMath'&&node.name!=='DisplayMath')return;
  const raw=state.sliceDoc(node.from,node.to),match=mathAt(raw,0);
  if(match&&match.end===raw.length)found.push({from:node.from,to:node.to,source:match.source,display:match.display});
  return false;
 }});
 return found;
}
function decorate(state:EditorState,values:Formula[]):DecorationSet{
 const ranges:Range<Decoration>[]=[];
 for(const value of values){
  // Entering a formula exposes its original editable LaTeX. Leaving it
  // restores the typeset view; serialization never contains generated HTML.
  if(state.selection.ranges.some(r=>r.empty?r.head>value.from&&r.head<value.to:r.from<value.to&&r.to>value.from))continue;
  const block=value.display&&state.doc.lineAt(value.from).from===value.from&&state.doc.lineAt(value.to).to===value.to;
  ranges.push(Decoration.replace({widget:new MathWidget(value.source,value.display),block}).range(value.from,value.to));
 }
 return Decoration.set(ranges,true);
}
const mathField=StateField.define<{values:Formula[];decorations:DecorationSet}>({
 create(state){const values=formulas(state);return {values,decorations:decorate(state,values)};},
 update(value,tr){
  if(tr.docChanged||syntaxTree(tr.startState)!==syntaxTree(tr.state)){
   const values=formulas(tr.state);return {values,decorations:decorate(tr.state,values)};
  }
  if(tr.selection)return {values:value.values,decorations:decorate(tr.state,value.values)};
  return value;
 },
});
export const documentMathPresentation=[
 mathField,EditorView.decorations.from(mathField,value=>value.decorations),
 EditorView.theme({
  '.document-math':{color:'inherit',fontSize:'inherit',verticalAlign:'baseline'},
  '.document-math-display':{display:'block',textAlign:'center',maxWidth:'100%',overflowX:'auto',paddingBlock:'0.3em'},
 }),
];
