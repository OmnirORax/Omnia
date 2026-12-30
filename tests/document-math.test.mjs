import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {markdown} from '@codemirror/lang-markdown';
import katex from 'katex';
import {documentMathSyntax,mathAt} from '../src/text/mathSyntax.ts';
import {documentMathPresentation} from '../src/text/mathPresentation.ts';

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
 const html=katex.renderToString(formula,{output:'mathml',trust:false});
 assert.match(html,/<mfrac>/);assert.match(html,/<msqrt>/);
 assert.match(html,/application\/x-tex/);
 assert.equal(mathAt('$unfinished',0),undefined);
});
