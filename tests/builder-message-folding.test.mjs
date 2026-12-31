import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {builderMessageBodyRange} from '../src/text/builderResponseActions.ts';

const source='**You**\nPrompt text\n\n**Builder**\nFirst reply\n\n**You**\nSecond prompt\n\n**Builder**\nSecond reply';
test('You message folding stops at the paired Builder heading',()=>{
 const from=source.indexOf('**You**');
 const range=builderMessageBodyRange(source,from);
 assert.deepEqual(range,{from:source.indexOf('Prompt text'),to:source.indexOf('**Builder**')});
 assert.equal(source.slice(range.from,range.to).trim(),'Prompt text');
});
test('Builder message folding stops before the next You heading',()=>{
 const from=source.indexOf('**Builder**');
 const range=builderMessageBodyRange(source,from);
 assert.deepEqual(range,{from:source.indexOf('First reply'),to:source.indexOf('**You**',from)});
 assert.equal(source.slice(range.from,range.to).trim(),'First reply');
});
test('the final Builder message can be folded through end of document',()=>{
 const from=source.lastIndexOf('**Builder**');
 const range=builderMessageBodyRange(source,from);
 assert.deepEqual(range,{from:source.indexOf('Second reply'),to:source.length});
});
test('only You and Builder headings are foldable and invalid offsets are ignored',()=>{
 assert.equal(builderMessageBodyRange('**ChatGPT**\nReply',0),undefined);
 assert.equal(builderMessageBodyRange(source,-1),undefined);
 assert.equal(builderMessageBodyRange(source,source.length+1),undefined);
});
test('document presentation wires independent fold controls and per-line hiding',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 const styles=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(presentation,/collapsedMessages=new Set<number>\(\)/);
 assert.match(presentation,/foldable=match\[1\]==='You'\|\|match\[1\]==='Builder'/);
 assert.match(presentation,/Decoration\.line\(\{class:'document-message-collapsed'\}\)\.range\(bodyLine\.from\)/);
 assert.doesNotMatch(presentation,/Decoration\.replace\(\{\}\)\.range\(range\.from,range\.to\)/);
 assert.match(styles,/\.cm-line\.document-message-collapsed \{ display:none !important; \}/);
});
test('fold controls retain role icons and invoke their own toggle callback on native click',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 const styles=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(presentation,/button\.addEventListener\('click',event=>\{event\.preventDefault\(\);event\.stopPropagation\(\);this\.toggle\?\.\(\);\}\)/);
 assert.match(presentation,/this\.view\.dispatch\(\{effects:refreshDocumentGlyphs\.of\(\)\}\)/);
 assert.match(styles,/\.document-chat-role svg \{ display:block; flex:none; width:1\.35em; height:1\.35em;/);
});
