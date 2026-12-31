import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {builderMessageBodyRange} from '../src/text/builderResponseActions.ts';

const source='**You**\nPrompt first row\nPrompt second row\n\n**Builder**\nReply first row\nReply second row\n\n**You**\nSecond prompt first row\nSecond prompt second row\n\n**Builder**\nSecond reply first row\nSecond reply second row';
test('You message folding range starts at the first content row',()=>{
 const range=builderMessageBodyRange(source,source.indexOf('**You**'));
 assert.deepEqual(range,{from:source.indexOf('Prompt first row'),to:source.indexOf('**Builder**')});
});
test('Builder message folding range starts at its first content row and stops at next role',()=>{
 const from=source.indexOf('**Builder**');
 assert.deepEqual(builderMessageBodyRange(source,from),{from:source.indexOf('Reply first row'),to:source.indexOf('**You**',from)});
});
test('the final Builder message folds through end of document',()=>{
 assert.deepEqual(builderMessageBodyRange(source,source.lastIndexOf('**Builder**')),{from:source.indexOf('Second reply first row'),to:source.length});
});
test('a single long paragraph remains foldable for visual-line clamping',()=>{
 const text='**You**\nA very long single paragraph with no newline';
 assert.deepEqual(builderMessageBodyRange(text,0),{from:8,to:text.length});
});
test('only You and Builder headings are foldable and invalid offsets are ignored',()=>{
 assert.equal(builderMessageBodyRange('**ChatGPT**\nFirst row\nSecond row',0),undefined);
 assert.equal(builderMessageBodyRange(source,-1),undefined);
 assert.equal(builderMessageBodyRange(source,source.length+1),undefined);
});
test('collapsed rendering clamps exactly the first visual row and hides later source lines',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 const styles=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(presentation,/document-message-first-row-collapsed/);
 assert.match(presentation,/document-message-collapsed/);
 assert.match(styles,/\.cm-line\.document-message-first-row-collapsed/);
 assert.match(styles,/white-space:nowrap !important/);
 assert.match(styles,/\.cm-line\.document-message-collapsed \{ display:none !important; \}/);
 assert.match(styles,/button\\.document-message-fold[^{]*\\{ all:unset !important/);\n assert.match(styles,/border:0 none transparent !important/);\n assert.match(presentation,/button\\.style\\.setProperty\\(name,value,'important'\\)/);
});
test('Ctrl+Alt+2 is handled on the document host and shares the AI toggle state',()=>{
 const editor=readFileSync(new URL('../src/text/editor.ts',import.meta.url),'utf8');
 assert.match(editor,/event\.ctrlKey&&event\.altKey/);
 assert.match(editor,/event\.code==='Digit2'/);
 assert.match(editor,/setAllDocumentMessagesCollapsed\(editor,!areAllDocumentMessagesCollapsed\(editor\)\)/);
 assert.match(editor,/syncMessageCollapseToggle\(editor\)/);
 assert.doesNotMatch(editor,/key:'Ctrl-Alt-2',run:/);
});
test('individual fold controls still invoke their native click callback',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.match(presentation,/button\.addEventListener\('click',event=>\{event\.preventDefault\(\);event\.stopPropagation\(\);this\.toggle\?\.\(\);\}\)/);
 assert.match(presentation,/setOneMessageCollapsed\.of\(\{from:line\.from,collapsed:!collapsed\}\)/);
});

test('role fold arrow uses the same SVG stroke icon system as the role glyph',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.match(presentation,/arrowPath\.setAttribute\('d',this\.collapsed\?/);
 assert.doesNotMatch(presentation,/button\.textContent=this\.collapsed\?'↑':'↓'/);
});

test('collapse arrow is enrolled as a document palette glyph for AC/GPU paint',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 const painter=readFileSync(new URL('../src/text/imagePixelPresentation.ts',import.meta.url),'utf8');
 const palette=readFileSync(new URL('../src/text/palettePresentation.ts',import.meta.url),'utf8');
 assert.match(presentation,/cm-image-palette document-message-fold-glyph/);
 assert.match(presentation,/arrow\.textContent=this\.collapsed\?'↑':'↓'/);
 assert.match(painter,/querySelectorAll<HTMLElement>\('\.cm-image-palette'\)/);
 assert.match(palette,/createDocumentGpuGlow/);
 assert.doesNotMatch(presentation,/createElementNS\('http:\/\/www\.w3\.org\/2000\/svg','svg'\).*document-message-fold/);
});

test('fold arrow has an independent widget so toggling cannot recreate the role icon',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.match(presentation,/class MessageFoldWidget extends WidgetType/);
 assert.match(presentation,/new ChatRoleWidget\(match\[1\]\)/);
 assert.match(presentation,/new MessageFoldWidget\(match\[1\],collapsed/);
 assert.match(presentation,/eq\(other:ChatRoleWidget\)\{return this\.role===other\.role;\}/);
});

test('Ctrl+Alt+2 capture handler does not swallow ordinary editor shortcuts such as Ctrl+A',()=>{
 const editor=readFileSync(new URL('../src/text/editor.ts',import.meta.url),'utf8');
 const start=editor.indexOf("host.addEventListener('keydown',event => {");
 const end=editor.indexOf("},true);",start);
 const handler=editor.slice(start,end);
 assert.match(handler,/event\.ctrlKey&&event\.altKey/);
 assert.doesNotMatch(handler,/event\.stopPropagation\(\)/);
 assert.match(handler,/event\.stopImmediatePropagation\(\)/);
});

test('table block widgets obey message collapse and return on expand',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.match(presentation,/function documentRangeIsCollapsed\(/);
 assert.match(presentation,/!documentRangeIsCollapsed\(state,entry\.from,entry\.to\)/);
 assert.match(presentation,/collapseChanged=tr\.effects\.some\(effect=>effect\.is\(setOneMessageCollapsed\)\|\|effect\.is\(setAllMessagesCollapsed\)\)/);
 assert.match(presentation,/if\(refresh\|\|collapseChanged\|\|tr\.docChanged/);
});
test('all non-table rich block decorations in the main renderer check collapsed source ranges',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.match(presentation,/if\(isCollapsed\(node\.from,node\.to\)\)return false/);
 assert.match(presentation,/renderedTables\.some\(table=>node\.from>=table\.from&&node\.to<=table\.to\)/);
});
