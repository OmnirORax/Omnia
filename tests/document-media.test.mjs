import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const css=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');

test('response gallery thumbnails override the inline-image glyph height cap',()=>{
 assert.match(css,/\.document-content img\s*\{[^}]*max-height:\s*1\.25em/);
 assert.match(css,/\.document-content \.document-response-media img\s*\{[^}]*max-height:\s*120px/);
 assert.match(presentation,/className='document-response-media'/);
 assert.match(presentation,/width:clamp\(120px,calc\(\(100% - 24px\)\/3\),180px\)/);\n assert.match(presentation,/aspect-ratio:4\/3;object-fit:cover/);
});
