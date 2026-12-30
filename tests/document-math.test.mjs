import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {markdown} from '@codemirror/lang-markdown';
import katex from 'katex';
import {documentMathSyntax,mathAt} from '../src/text/mathSyntax.ts';
import {documentMathPresentation,enrollDocumentMath,refreshDocumentMath,documentMathPaintReady} from '../src/text/mathPresentation.ts';
import {buildDocumentPaletteDecorations} from '../src/text/palettePresentation.ts';
import {glyphField} from '../src/text/source.ts';
import {markdownHTML} from '../src/text/markdown.ts';

const extensions=[markdown({extensions:[documentMathSyntax]}),documentMathPresentation];
const widgets=state=>{
 const result=[];
 for(const decoration of state.facet(EditorView.decorations)){
  if(typeof decoration==='function')continue;
  decoration.between(0,state.doc.length,(from,to,range)=>{
   if(range.spec.widget)result.push({from,to,source:range.spec.widget.source,display:range.spec.widget.display});
  });
 }
 return result;
};
test('math survives source and selection, without parsing code, currency or incomplete streams',()=>{
 const doc=String.raw`Price $5 and $10. Inline $x_1$ and \(y^2\).

$$\frac{a}{b}$$

\[\begin{aligned}
a&=b\\
c&=d\end{aligned}\]

`+'\x60$x$\x60\n\n\x60\x60\x60tex\n$$x$$\n\x60\x60\x60\n\nUnfinished $z';
 let state=EditorState.create({doc,extensions});
 assert.deepEqual(widgets(state).map(({source,display})=>[source,display]),[
  ['x_1',false],['y^2',false],[String.raw`\frac{a}{b}`,true],
  [String.raw`\begin{aligned}
a&=b\\
c&=d\end{aligned}`,true],
 ]);
 const first=widgets(state)[0];
 state=state.update({selection:{anchor:first.from+1}}).state;
 assert.equal(widgets(state).length,3);
 assert.equal(state.doc.toString(),doc);
 state=state.update({selection:{anchor:0}}).state;
 assert.equal(widgets(state).length,4);
 state=state.update({changes:{from:state.doc.length,insert:'$'}}).state;
 assert.equal(widgets(state).at(-1).source,'z');
});
test('native MathML retains semantics and invalid or unfinished TeX can remain source',()=>{
 const formula=String.raw`\frac{\partial f}{\partial x}=\sqrt{x^2+1}`;
 assert.equal(mathAt('$'+formula+'$',0).source,formula);
 const html=katex.renderToString(formula,{output:'htmlAndMathml',trust:false});
 assert.match(html,/<mfrac>/);assert.match(html,/<msqrt>/);assert.match(html,/delimsizing/);assert.match(html,/class="frac-line"/);assert.match(html,/class="mord sqrt"/);assert.match(html,/class="hide-tail"/);
 assert.match(html,/application\/x-tex/);
 assert.equal(mathAt('$unfinished',0),undefined);
});

test('legacy Builder single-dollar matrices and alignments retain all rows',()=>{
 const matrix=String.raw`$A=\begin{pmatrix}
1&2&3\\
4&5&6\\
7&8&9
\end{pmatrix}$`;
 const aligned=String.raw`$\begin{aligned}
(x+y)^2&=(x+y)(x+y)\\
&=x^2+xy+yx+y^2\\
&=x^2+2xy+y^2
\end{aligned}$`;
 const doc='Matrix\n\n'+matrix+'\n\nDerivation\n\n'+aligned+'\n\nEnd.';
 const state=EditorState.create({doc,extensions});
 assert.deepEqual(widgets(state).map(({source,display})=>[source,display]),[
  [matrix.slice(1,-1),true],[aligned.slice(1,-1),true],
 ]);
 for(const {source} of widgets(state)){const rendered=katex.renderToString(source,{output:'htmlAndMathml',displayMode:true});assert.match(rendered,/<mtable/);assert.match(rendered,/katex-html/);if(source.includes('pmatrix'))assert.match(rendered,/delimsizing/);}
 assert.equal(state.doc.toString(),doc);
 assert.equal(mathAt('$5\nthen $10',0),undefined);
 assert.equal(mathAt('$x\n\nordinary text$',0),undefined);
 assert.equal(mathAt(matrix.slice(0,-1),0),undefined);
});

test('math presentation enrolls visible ordinary glyphs while preserving special math shapes',async()=>{
 const token=(localName,textContent,attrs={},hidden=false)=>{
  const classes=new Set();
  return {localName,textContent,classes,classList:{add:name=>classes.add(name)},getAttribute:name=>attrs[name]??null,closest:()=>hidden?{}:null};
 };
 const variable=token('mi','x'),number=token('mn','2'),operator=token('mo','+'),paren=token('mo','(',{stretchy:'false'}),bold=token('mi','E',{mathvariant:'bold'}),plusMinus=token('mo','±'),minusPlus=token('mo','∓',{stretchy:'false'}),fence=token('mo','(',{fence:'true'}),large=token('mo','∫'),special=token('mi','R',{mathvariant:'double-struck'}),hidden=token('mi','x',{},true);
 enrollDocumentMath({querySelector:()=>null,querySelectorAll:()=>[variable,number,operator,paren,bold,plusMinus,minusPlus,fence,large,special,hidden]});
 assert.deepEqual([...variable.classes],['document-math-variable','cm-image-palette']);
 for(const item of [number,operator,paren,bold])assert.ok(item.classes.has('cm-image-palette'));
 assert.ok(bold.classes.has('document-math-bold'));
 for(const item of [plusMinus,minusPlus,fence,large,special]){assert.ok(item.classes.has('document-math-native'));assert.equal(item.classes.has('cm-image-palette'),false);}
 assert.equal(hidden.classes.size,0);
 let dispatches=0,measures=0;
 const view={dom:{isConnected:true},dispatch:({effects})=>{assert.ok(effects.is(documentMathPaintReady));dispatches++;},requestMeasure:()=>measures++};
 refreshDocumentMath(view);refreshDocumentMath(view);
 await Promise.resolve();
 assert.equal(dispatches,1);assert.equal(measures,1);
});

test('legacy standalone formulas use display layout without changing inline math',()=>{
 const state=EditorState.create({doc:'Heading\n$x^2$\n\nInside $y^2$ prose.',extensions});
 assert.deepEqual(widgets(state).map(({source,display})=>[source,display]),[['x^2',true],['y^2',false]]);
});

test('adjacent prose masks never contain short inline math widgets or their annotations',()=>{
 const doc='**Inline:** The Pythagorean theorem states that $a^2+b^2=c^2$, while Euler\'s identity is $e^{i\\pi}+1=0$.';
 let state=EditorState.create({doc,extensions:[...extensions,glyphField]});
 const paint=(from=0,to=doc.length)=>{
  const runs=[];
  buildDocumentPaletteDecorations(state,[{from,to}]).between(from,to,(a,b,mark)=>{
   if(mark.spec.class==='cm-image-palette')runs.push([a,b,state.sliceDoc(a,b)]);
  });
  return runs;
 };
 const [first,second]=widgets(state);
 assert.deepEqual(paint().map(r=>r[2]),['**Inline:** The Pythagorean theorem states that ',", while Euler's identity is ",'.']);
 assert.deepEqual(paint(first.from+1,second.from+1).map(r=>r[2]),[", while Euler's identity is "]);
 state=state.update({selection:{anchor:first.from+1}}).state;
 assert.deepEqual(paint().map(r=>r[2]),[doc.slice(0,second.from),'.']);
 state=state.update({selection:{anchor:0}}).state;
 assert.deepEqual(paint().map(r=>r[2]),['**Inline:** The Pythagorean theorem states that ',", while Euler's identity is ",'.']);
 const plain=EditorState.create({doc:'Plain text',extensions:[glyphField]});
 assert.equal(buildDocumentPaletteDecorations(plain,[{from:0,to:10}]).size,1);
});

test('visible KaTeX leaf glyphs enroll in document ink',()=>{
 const leaf=(text,insideDelimiter=false)=>{const classes=new Set();return {textContent:text,children:[],classes,classList:{add:name=>classes.add(name)},closest:()=>insideDelimiter?{}:null};};
 const x=leaf('x'),numerator=leaf('2'),radical=leaf('√'),matrixFence=leaf('(',true),html={querySelectorAll:()=>[x,numerator,radical,matrixFence]};
 enrollDocumentMath({querySelector:selector=>selector==='.katex-html'?html:null});
 for(const token of [x,numerator,radical])assert.ok(token.classes.has('cm-image-palette'));
 assert.equal(matrixFence.classes.has('cm-image-palette'),false);
});

test('table-cell math is emitted for the shared native math renderer',()=>{
 const table=['| Concept | Expression |','| --- | --- |','| Derivative | $\\frac{d}{dx}x^n=nx^{n-1}$ |','| Field | $\\nabla\\times\\mathbf{E}$ |'].join(String.fromCharCode(10));
 const source={version:1,content:[table]};
 const html=markdownHTML(source,()=>'',0,true);
 assert.equal((html.match(/data-document-math=/g)||[]).length,2);
 assert.match(html,/node-md-table/);
});
