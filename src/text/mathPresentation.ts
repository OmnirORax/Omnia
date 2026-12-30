import 'katex/dist/katex.min.css';
import {syntaxTree} from '@codemirror/language';
import {StateEffect,StateField,type EditorState,type Range} from '@codemirror/state';
import {Decoration,EditorView,WidgetType,type DecorationSet} from '@codemirror/view';
import {mathAt} from './mathSyntax.ts';

let renderer:Promise<typeof import('katex')>|undefined;
// Rendering is asynchronous and may not change the editor's measured height.
// Explicitly invalidate the existing document ink mask when visible math arrives.
export const documentMathPaintReady=StateEffect.define<null>();
const pendingMathPaint=new WeakSet<EditorView>();
export function refreshDocumentMath(view:EditorView){
 if(pendingMathPaint.has(view))return;
 pendingMathPaint.add(view);
 queueMicrotask(()=>{
  pendingMathPaint.delete(view);
  if(!view.dom.isConnected)return;
  view.dispatch({effects:documentMathPaintReady.of(null)});
  view.requestMeasure();
 });
}
// Enroll visible KaTeX glyph runs in the same document ink mask as prose.
// MathML remains alongside the HTML output for accessible semantics, while
// KaTeX's fraction rules and radical overbars receive native math paint.
export function enrollDocumentMath(element:HTMLElement){
 const html=element.querySelector('.katex-html');
 if(html){
  for(const token of html.querySelectorAll('span')){
   if(token.children.length||!(token.textContent??'').trim())continue;
   // KaTeX builds scalable matrix fences from nested delimiter spans. Keep
   // those glyphs in KaTeX's own font/size layout instead of raster-enrolling
   // them as ordinary document text, which collapses the tall parentheses.
   if(token.closest('.delimsizing, .delimcenter, .deliminner, .nulldelimiter, .mopen, .mclose'))continue;
   token.classList.add('cm-image-palette');
  }
  return;
 }
 // Compatibility fallback for MathML-only output and older rendered nodes.
 for(const token of element.querySelectorAll('math :is(mi,mn,mo,mtext)')){
  if(token.closest('annotation,annotation-xml'))continue;
  const variant=token.getAttribute('mathvariant');
  if(variant&&!['normal','bold','italic','bold-italic'].includes(variant)){
   token.classList.add('document-math-native');continue;
  }
  const operator=token.textContent??'';
  const nativeOperator=token.localName==='mo'&&(
   token.getAttribute('fence')==='true'||token.getAttribute('stretchy')==='true'||
   token.getAttribute('largeop')==='true'||/[±∓]/u.test(operator)||
   (token.getAttribute('stretchy')!=='false'&&!/^[+=−×÷<>≤≥≠·,:;!|∈∉∩∪∖]+$/u.test(operator))
  );
  if(nativeOperator){token.classList.add('document-math-native');continue;}
  if(variant==='italic'||variant==='bold-italic'||(token.localName==='mi'&&!variant&&Array.from(operator).length===1))token.classList.add('document-math-variable');
  if(variant==='bold'||variant==='bold-italic')token.classList.add('document-math-bold');
  token.classList.add('cm-image-palette');
 }
}
// Shared by inline formulas, display formulas, and formulas inside table cells.
export function renderDocumentMath(element:HTMLElement,source:string,display:boolean,measure:()=>void){
 element.textContent=source;
 element.title=source;
 element.classList.add('cm-image-palette');
 (renderer??=import('katex')).then(({default:katex})=>{
  if(!element.isConnected)return;
  try{
   katex.render(source,element,{displayMode:display,output:'htmlAndMathml',trust:false,throwOnError:true,maxExpand:1000,maxSize:20});
   element.classList.remove('cm-image-palette');
   element.removeAttribute('data-gpu-glow-glyph');
   enrollDocumentMath(element);
   measure();
  }catch{element.textContent=source;}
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
  renderDocumentMath(element,this.source,this.display,()=>refreshDocumentMath(view));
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
  if(match&&match.end===raw.length){
   // Older imports used single dollars even around standalone display math.
   const standalone=state.doc.lineAt(node.from).from===node.from&&state.doc.lineAt(node.to).to===node.to;
   found.push({from:node.from,to:node.to,source:match.source,display:match.display||standalone});
  }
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
// The same replacement set drives both the widget and surrounding text ink.
export function documentMathReplacements(state:EditorState):DecorationSet{
 return state.field(mathField,false)?.decorations??Decoration.none;
}
export const documentMathPresentation=[
 mathField,EditorView.decorations.from(mathField,value=>value.decorations),
 EditorView.theme({
  '.document-math':{color:'var(--document-text-color, inherit)',fontFamily:'inherit',fontSize:'inherit',textShadow:'var(--document-text-shadow, none)',verticalAlign:'baseline'},
  // Normal inline math follows the exact document ink. Only non-maskable
  // structural glyphs use the native AC approximation supplied by the editor.
  '.document-math math':{fontFamily:'math',fontSize:'inherit',color:'var(--document-text-color, inherit)',textShadow:'var(--document-text-shadow, none)'},
  '.document-math math .document-math-native':{color:'var(--document-math-color, var(--document-text-color, inherit))',textShadow:'var(--document-math-shadow, var(--document-text-shadow, none))'},
  '.document-math .katex-html':{color:'var(--document-text-color, inherit)',textShadow:'var(--document-text-shadow, none)'},
  '.document-math .katex-html .cm-image-palette':{color:'inherit',WebkitTextFillColor:'currentColor',textShadow:'inherit'},
  '.document-math .katex-html .frac-line':{borderBottomColor:'var(--document-math-color, var(--document-text-color, inherit))',boxShadow:'var(--document-math-shadow, var(--document-text-shadow, none))'},
  '.document-math .katex-html .rule':{borderTopColor:'var(--document-math-color, var(--document-text-color, inherit))',boxShadow:'var(--document-math-shadow, var(--document-text-shadow, none))'},
  '.document-math .katex-html .sqrt .root':{color:'var(--document-math-color, var(--document-text-color, inherit))',borderTopColor:'var(--document-math-color, var(--document-text-color, inherit))',boxShadow:'var(--document-math-shadow, var(--document-text-shadow, none))'},
  '.document-math .katex-html .sqrt .root:before':{borderTopColor:'var(--document-math-color, var(--document-text-color, inherit))',boxShadow:'var(--document-math-shadow, var(--document-text-shadow, none))'},
  '.document-math math .cm-image-palette':{fontFamily:'var(--document-math-font, inherit)',textTransform:'none',color:'inherit',WebkitTextFillColor:'currentColor',textShadow:'inherit'},
  '.document-math math .document-math-variable':{fontStyle:'italic'},
  '.document-math math .document-math-bold':{fontWeight:'var(--document-bold-weight, bold)',WebkitTextStroke:'var(--document-bold-stroke, 0em currentColor)', '--document-run-bold-scale':'var(--document-bold-scale, 1)'},
  '.document-math-display':{display:'block',textAlign:'center',maxWidth:'100%',overflowX:'auto',paddingBlock:'0.3em'},
 }),
];
