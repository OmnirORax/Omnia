import test from 'node:test';
import assert from 'node:assert/strict';
import { parser, Table } from '@lezer/markdown';
import { EditorState } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';
import { markdown } from '@codemirror/lang-markdown';
import { glyphField } from '../src/text/source.ts';
import { documentTablePresentation } from '../src/text/presentation.ts';
import { emptyWorld } from '../src/core/model.ts';
import { markdownHTML } from '../src/text/markdown.ts';
import { normalizeText } from '../src/text/model.ts';

const sample='| sadf | ssdf |\n| --- | --- |\n| sxdf | x |';
const render=(source,baseOffset=0)=>markdownHTML(normalizeText([source]),()=>'',baseOffset);

test('GFM parser recognizes pasted Markdown tables and their complete block',()=>{
 const tree=parser.configure(Table).parse(sample);
 let table;
 tree.iterate({enter(node){if(node.name==='Table')table={from:node.from,to:node.to};}});
 assert.ok(table);
 assert.equal(table.from,0);
 assert.equal(table.to,sample.length);
});

test('renders a pasted Markdown table as a semantic HTML table',()=>{
 const html=render(sample);
 assert.match(html,/<table class="node-md-table">/);
 assert.match(html,/<thead><tr><th[^>]*><span class="cm-image-palette">sadf<\/span><\/th><th[^>]*><span class="cm-image-palette">ssdf<\/span><\/th><\/tr><\/thead>/);
 assert.match(html,/<tbody><tr><td[^>]*><span class="cm-image-palette">sxdf<\/span><\/td><td[^>]*><span class="cm-image-palette">x<\/span><\/td><\/tr><\/tbody>/);
 assert.equal((html.match(/<th\b/g)??[]).length,2);
 assert.equal((html.match(/<td\b/g)??[]).length,2);
});

test('supports alignment, escaped pipes and pipes inside inline code',()=>{
 const source='| left | center | right |\n| :--- | :---: | ---: |\n| a\\|b | `c|d` | z |';
 const html=render(source);
 assert.match(html,/style="text-align:left"/);
 assert.match(html,/style="text-align:center"/);
 assert.match(html,/style="text-align:right"/);
 assert.match(html,/class="cm-image-palette">a<\/span>/);
 assert.match(html,/class="cm-image-palette">\|<\/span>/);
 assert.match(html,/<code[^>]*><span class="cm-image-palette">c\|d<\/span><\/code>/);
});

test('supports single-column tables and pads short rows',()=>{
 assert.match(render('| only |\n| --- |\n| value |'),/<td[^>]*><span class="cm-image-palette">value<\/span><\/td>/);
 const html=render('| a | b |\n| --- | --- |\n| x |');
 assert.match(html,/<tr><td[^>]*><span class="cm-image-palette">x<\/span><\/td><td[^>]*><\/td><\/tr>/);
});

test('table text participates in the shared document paint runs',()=>{
 const html=render('| plain | **bold** | emoji |\n| --- | --- | --- |\n| word | **strong** | 🚀 |');
 assert.match(html,/<span class="cm-image-palette">plain<\/span>/);
 assert.match(html,/<strong[^>]*><span class="cm-image-palette">bold<\/span><\/strong>/);
 assert.match(html,/<span class="cm-native-emoji">🚀<\/span>/);
});

test('keeps glyph references inside rendered table cells',()=>{
 const value=normalizeText(['| Name | State |\n| --- | --- |\n| ',{glyph:'glyph-1',word:'Omnic'},' | active |']);
 const html=markdownHTML(value,part=>'<span data-node-glyph="'+part.glyph+'">'+(part.word??'')+'</span>');
 assert.match(html,/<td[^>]*><span data-node-glyph="glyph-1">Omnic<\/span><\/td>/);
});

test('does not turn ordinary pipes or fenced code into tables',()=>{
 assert.doesNotMatch(render('a | b\nplain text'),/<table/);
 assert.doesNotMatch(render('```\n| a | b |\n| --- | --- |\n| c | d |\n```'),/<table/);
});

test('table previews do not scan world glyph data when cells contain no glyphs',()=>{
 const world=new Proxy(emptyWorld(),{get(target,key){if(key==='nodes'||key==='assets')throw Error('Unneeded world scan');return Reflect.get(target,key);}});
 assert.doesNotThrow(()=>EditorState.create({doc:sample,extensions:[glyphField,markdown({extensions:[Table]}),documentTablePresentation(()=>world)]}));
});

test('table cell source positions include the document offset',()=>{
 const html=render(sample,100);
 assert.match(html,/data-node-md-from="102"/);
});

test('discarded full history import cannot move table positions into the next Builder send',()=>{
 const world=emptyWorld(),history='x'.repeat(48436)+'\n\n'+sample;
 const [tables,decorations]=documentTablePresentation(()=>world);
 const empty=EditorState.create({extensions:[glyphField,markdown({extensions:[Table]}),tables,decorations]});
 // Reading a candidate transaction's state does not commit it.
 // The table is beyond CodeMirror's initial parsing budget on busy runners.
 // Publish the completed syntax tree on the candidate branch only.
 const parsed=state=>{
  assert.ok(ensureSyntaxTree(state,state.doc.length,1000),'History did not finish parsing');
  return state.update({}).state;
 };
 const candidate=parsed(empty.update({changes:{from:0,insert:history}}).state);
 const ranges=state=>{
  const result=[];state.field(tables).decorations.between(0,state.doc.length,(from,to)=>{result.push([from,to]);});return result;
 };
 assert.deepEqual(ranges(candidate),[[48438,history.length]]);
 const send='**You**\n1\n\n**Builder**\n';
 const next=empty.update({changes:{from:0,insert:send},selection:{anchor:send.length}}).state;
 assert.equal(next.doc.toString(),send);assert.deepEqual(ranges(next),[]);
 const appended=parsed(candidate.update({changes:{from:history.length,insert:'\n\n'+send}}).state);
 assert.deepEqual(ranges(appended),[[48438,history.length]]);
});

test('filtered history import, clear and streamed send keep table offsets on the correct document',async()=>{
 const {createDocumentStreamPreview}=await import('../src/text/documentStreamPreview.ts');
 const [tables,decorations]=documentTablePresentation(emptyWorld);
 const history='**You**\nquestion\n\n**Builder**\n'+sample+'\n\n';
 const target={state:EditorState.create({extensions:[glyphField,markdown({extensions:[Table]}),tables,decorations,
  EditorState.transactionFilter.of(tr=>{
   if(tr.startState.doc.length||tr.newDoc.length!==history.length)return tr;
   // Like a lexicon annotation, inspect the proposed import before adding
   // a sequential edit. Both candidate and combined state start from empty.
   assert.equal(tr.state.field(tables).decorations.size,1);
   return [tr,{sequential:true,changes:{from:0,insert:'intro\n\n'}}];
  })
 ]})};
 const dispatch=spec=>{target.state=target.state.update(spec).state;};
 dispatch({changes:{from:0,insert:history}});
 assert.equal(target.state.field(tables).decorations.size,1);
 dispatch({changes:{from:0,to:target.state.doc.length}});
 assert.equal(target.state.field(tables).decorations.size,0);
 const preview=createDocumentStreamPreview(target,()=>{},dispatch);
 const prefix='**You**\n1\n\n**Builder**\n';
 preview.begin(prefix);preview.replace(prefix.length,prefix.length,'2');
 assert.equal(target.state.doc.toString(),prefix+'2');
 preview.restore(true);assert.equal(target.state.doc.length,0);
});
