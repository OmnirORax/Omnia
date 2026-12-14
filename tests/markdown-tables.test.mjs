import test from 'node:test';
import assert from 'node:assert/strict';
import { parser, Table } from '@lezer/markdown';
import { EditorState } from '@codemirror/state';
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
 assert.match(html,/<thead><tr><th[^>]*>sadf<\/th><th[^>]*>ssdf<\/th><\/tr><\/thead>/);
 assert.match(html,/<tbody><tr><td[^>]*>sxdf<\/td><td[^>]*>x<\/td><\/tr><\/tbody>/);
 assert.equal((html.match(/<th\b/g)??[]).length,2);
 assert.equal((html.match(/<td\b/g)??[]).length,2);
});

test('supports alignment, escaped pipes and pipes inside inline code',()=>{
 const source='| left | center | right |\n| :--- | :---: | ---: |\n| a\\|b | `c|d` | z |';
 const html=render(source);
 assert.match(html,/style="text-align:left"/);
 assert.match(html,/style="text-align:center"/);
 assert.match(html,/style="text-align:right"/);
 assert.match(html,/a<span[^>]*>\|<\/span>b/);
 assert.match(html,/<code[^>]*>c\|d<\/code>/);
});

test('supports single-column tables and pads short rows',()=>{
 assert.match(render('| only |\n| --- |\n| value |'),/<td[^>]*>value<\/td>/);
 const html=render('| a | b |\n| --- | --- |\n| x |');
 assert.match(html,/<tr><td[^>]*>x<\/td><td[^>]*><\/td><\/tr>/);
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
