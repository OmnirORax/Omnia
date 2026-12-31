import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {builderMessageBodyRange} from '../src/text/builderResponseActions.ts';

const source='**You**\nPrompt first row\nPrompt second row\n\n**Builder**\nReply first row\nReply second row\n\n**You**\nSecond prompt first row\nSecond prompt second row\n\n**Builder**\nSecond reply first row\nSecond reply second row';
test('You message folding always preserves its first content row',()=>{
 const from=source.indexOf('**You**');
 const range=builderMessageBodyRange(source,from);
 assert.deepEqual(range,{from:source.indexOf('Prompt second row'),to:source.indexOf('**Builder**')});
 assert.equal(source.slice(range.from,range.to).trim(),'Prompt second row');
 assert.ok(source.slice(source.indexOf('Prompt first row'),range.from).includes('Prompt first row'));
});
test('Builder message folding preserves its first row and stops before next You heading',()=>{
 const from=source.indexOf('**Builder**');
 const range=builderMessageBodyRange(source,from);
 assert.deepEqual(range,{from:source.indexOf('Reply second row'),to:source.indexOf('**You**',from)});
 assert.equal(source.slice(range.from,range.to).trim(),'Reply second row');
});
test('the final Builder message can fold its later rows through end of document',()=>{
 const from=source.lastIndexOf('**Builder**');
 const range=builderMessageBodyRange(source,from);
 assert.deepEqual(range,{from:source.indexOf('Second reply second row'),to:source.length});
});
test('a single-row message remains visible and is not marked foldable',()=>{
 assert.equal(builderMessageBodyRange('**You**\nOnly row',0),undefined);
 assert.equal(builderMessageBodyRange('**Builder**\nOnly row\n\n**You**\nNext',0),undefined);
});
test('only You and Builder headings are foldable and invalid offsets are ignored',()=>{
 assert.equal(builderMessageBodyRange('**ChatGPT**\nFirst row\nSecond row',0),undefined);
 assert.equal(builderMessageBodyRange(source,-1),undefined);
 assert.equal(builderMessageBodyRange(source,source.length+1),undefined);
});
test('document presentation exposes shared collapse state and per-line hiding',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 const styles=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(presentation,/documentMessageCollapseState=StateField\.define/);
 assert.match(presentation,/setAllMessagesCollapsed=StateEffect\.define<boolean>\(\)/);
 assert.match(presentation,/Decoration\.line\(\{class:'document-message-collapsed'\}\)\.range\(bodyLine\.from\)/);
 assert.match(styles,/\.cm-line\.document-message-collapsed \{ display:none !important; \}/);
});
test('AI controls and Ctrl+Alt+2 use the same all-message toggle',()=>{
 const editor=readFileSync(new URL('../src/text/editor.ts',import.meta.url),'utf8');
 assert.match(editor,/messageCollapseToggle=makeButton\(''\)/);
 assert.match(editor,/setIcon\(messageCollapseToggle,collapsed\?'Messages collapsed':'Messages expanded',collapsed\?'Expand all messages':'Collapse all messages'\)/);
 assert.match(editor,/'Messages collapsed':\[[^\n]*'M20 18V6','M16.5 9.5 20 6l3.5 3.5'/);
 assert.match(editor,/document-message-collapse-toggle/);
 assert.match(editor,/'Messages expanded':\[[^\n]*'M20 6v12','M16.5 14.5 20 18l3.5-3.5'/);
 assert.match(editor,/'Messages expanded':\[/);
 assert.match(editor,/'Messages collapsed':\[/);
 assert.doesNotMatch(editor,/Messages: (?:expanded|collapsed)/);
 assert.match(editor,/setAllDocumentMessagesCollapsed\(editor,!areAllDocumentMessagesCollapsed\(editor\)\)/);
 assert.match(editor,/key:'Ctrl-Alt-2',run:/);
 assert.match(editor,/Collapse \/ expand all messages/);
});
test('individual fold controls still invoke their native click callback',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.match(presentation,/button\.addEventListener\('click',event=>\{event\.preventDefault\(\);event\.stopPropagation\(\);this\.toggle\?\.\(\);\}\)/);
 assert.match(presentation,/setOneMessageCollapsed\.of\(\{from:line\.from,collapsed:!collapsed\}\)/);
});
