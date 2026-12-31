import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const css=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');

test('response gallery thumbnails override the inline-image glyph height cap',()=>{
 assert.match(css,/\.document-content img\s*\{[^}]*max-height:\s*1\.25em/);
 assert.match(css,/\.document-content \.document-response-media img\s*\{[^}]*max-height:\s*120px/);
 assert.match(presentation,/className='document-response-media'/);
 assert.match(presentation,/width:clamp\(120px,calc\(\(100% - 24px\)\/3\),180px\)/);
 assert.match(presentation,/aspect-ratio:4\/3;object-fit:cover/);
});

test('audio and video players use source metadata, native controls and responsive sizing',()=>{
 assert.match(presentation,/type ResponseMediaMetadata=/);
 assert.match(presentation,/media\.controls=true/);
 assert.match(presentation,/media\.preload='none'/);
 assert.match(presentation,/media\.setAttribute\('poster',this\.metadata\.poster\)/);
 assert.match(presentation,/document\.createElement\('track'\)/);
 assert.match(presentation,/width:100%;max-width:100%/);
 assert.match(presentation,/max-height:min\(60vh,32rem\)/);
});

test('provider embeds are captured as responsive, allowlisted iframe players',()=>{
 assert.match(presentation,/kind:'audio'\|'video'\|'embed'/);
 assert.match(presentation,/frame\.src=this\.url/);
 assert.match(presentation,/frame\.referrerPolicy='strict-origin-when-cross-origin'/);
 assert.match(presentation,/frame\.allowFullscreen=true/);
 assert.match(presentation,/aspect-ratio:16\/9/);
 assert.match(presentation,/onError:\(event:any\)=>\{if\(\[100,101,150\]\.includes\(event\.data\)\)fallback\(\);\}/);
 assert.match(presentation,/i\.ytimg\.com\/vi\//);
 assert.match(presentation,/Watch on YouTube/);
});
