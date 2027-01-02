import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseFileArtifactTitle,parseResponseTextAppearance,fileArtifactIcon} from '../src/text/fileArtifacts.ts';

const encode=value=>'omnium-file:'+encodeURIComponent(JSON.stringify(value));

test('file artifact metadata round-trips identity, filename, MIME type and size',()=>{
 const value={id:'/backend-api/files/file-123/download',name:'analysis report.pdf',kind:'file',mimeType:'application/pdf',size:2048};
 assert.deepEqual(parseFileArtifactTitle(encode(value)),value);
});

test('file artifact metadata preserves a native ChatGPT action without inventing a URL',()=>{
 const value={id:'action-123',name:'report.pdf',kind:'file',action:true};
 assert.deepEqual(parseFileArtifactTitle(encode(value)),value);
 assert.equal(parseFileArtifactTitle(encode({...value,action:'yes'})),undefined);
});

test('file artifact metadata permits unknown MIME and unknown size without inventing values',()=>{
 assert.deepEqual(parseFileArtifactTitle(encode({id:'file-1',name:'output.bin',kind:'artifact'})),{id:'file-1',name:'output.bin',kind:'artifact'});
});

test('file artifact metadata rejects malformed, unsafe or oversized fields',()=>{
 for(const value of [
  {id:'',name:'file.pdf'},
  {id:'file',name:'../secret.pdf'},
  {id:'file',name:'folder\\\\secret.pdf'},
  {id:'file',name:'file.pdf',mimeType:'application/pdf\\\\n<script>'},
  {id:'file',name:'file.pdf',size:-1},
  {id:'file',name:'file.pdf',size:1.5},
  {id:'file',name:'file.pdf',kind:'unknown'},
  {id:'x'.repeat(2049),name:'file.pdf'},
  {id:'file',name:'x'.repeat(256)},
 ])assert.equal(parseFileArtifactTitle(encode(value)),undefined);
 assert.equal(parseFileArtifactTitle('omnium-file:not-json'),undefined);
 assert.equal(parseFileArtifactTitle('ordinary link title'),undefined);
});

test('Builder serializes only durable HTTPS download links as file artifacts',()=>{
 const page=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 assert.ok(page.includes("anchor?.hasAttribute('download')"));
 assert.ok(page.includes("url.protocol!=='https:'"));
 assert.ok(page.includes("!(action&&url.protocol==='omnium-file-action:')"));
 assert.ok(page.includes("'omnium-file:'+encodeURIComponent(JSON.stringify(metadata))"));
 assert.ok(page.includes(`if(tag==='A'||node.matches('[role="link"]')){`));
 assert.ok(page.includes('const file=fileArtifactMarkdown(node)'));

});

test('document presentation restores file metadata and keeps native download navigation',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.ok(presentation.includes("parseFileArtifactTitle(title)"));
 assert.ok(presentation.includes("'data-document-file':'true'"));
 assert.ok(presentation.includes("'data-artifact-kind':file.kind"));
 assert.ok(presentation.includes("if(anchor.dataset.fileAction==='true')"));
 assert.ok(presentation.includes("activateBuilderFile(id,context.documentId)"));
 assert.ok(presentation.includes("addEventListener('click',this.openFileLink,true)"));
 assert.ok(presentation.includes("removeEventListener('click',this.openFileLink,true)"));
 assert.ok(presentation.includes("if(anchor.dataset.documentFile==='true')return false"));
 assert.ok(presentation.includes("document-file-artifact"));
});

test('Builder checks file metadata on attachment controls before filtering ordinary controls',()=>{
 const page=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 const branch=page.slice(page.indexOf('function markdown(node)'),page.indexOf('function contentText'));
 assert.ok(branch.includes("node.matches('button,[role=\"button\"]')&&layoutVisible(node)"));
 assert.ok(branch.includes('const file=fileArtifactMarkdown(node)'));
 assert.ok(branch.includes("if(file)return file"));
 assert.ok(page.includes("String(root.innerText||root.textContent||'')"));
});

test('Builder associates native download controls with filenames in paragraph-based file lists',()=>{
 const page=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 const branch=page.slice(page.indexOf('function fileArtifactMarkdown'),page.indexOf('function citationMarkdown'));
 assert.ok(branch.includes("const context=node.closest('p,[role=\"listitem\"],li')"));
 assert.ok(branch.includes("const rowText=normalized((row||resourceRow||context)?.innerText"));
 assert.ok(branch.includes("rowName||previewName||actionName||propValue"));
 assert.ok(branch.includes('const nativeDownloadAction=(node.matches(\'[role="link"]\')'));
});

test('Builder prefers native download controls when React exposes only a generic URL',()=>{
 const page=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 const branch=page.slice(page.indexOf('function fileArtifactMarkdown'),page.indexOf('function citationMarkdown'));
 assert.ok(branch.includes('const nativeDownloadAction=(node.matches(\'[role="link"]\')'));
 assert.ok(branch.includes('const durableFileUrl=Boolean(url&&('));
 assert.ok(branch.includes('if(nativeDownloadAction&&!fileId&&!durableFileUrl)'));
 assert.ok(page.includes("type==='omnium-file-action'"));
});

test('Builder recovers file cards from stable IDs when ChatGPT exposes no anchor URL',()=>{
 const page=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 assert.ok(page.includes("new URL('/backend-api/files/'+encodeURIComponent(fileId)+'/download',location.origin)"));
 assert.ok(page.includes("new URL('#',location.href)"));
 assert.ok(page.includes("type==='omnium-file-action'"));
 assert.ok(page.includes("data-file-id],[data-file-name]"));
 assert.ok(page.includes("const file=fileArtifactMarkdown(node)"));
});

test('Document presentation accepts only validated sandbox file destinations',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 const start=presentation.indexOf('function documentLink('),end=presentation.indexOf('function documentLinkElement',start);
 const branch=presentation.slice(start,end);
 assert.ok(branch.includes("parsed.protocol==='sandbox:'"));
 assert.ok(branch.includes("Boolean(file)"));
 assert.ok(branch.includes("parsed.pathname.startsWith('/mnt/data/')"));
 assert.ok(branch.includes("!parsed.search&&!parsed.hash"));
 assert.ok(branch.includes("part==='..'"));
});

test('Builder preserves sandbox download links and associates them with table rows',()=>{
 const page=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 const branch=page.slice(page.indexOf('function fileArtifactMarkdown'),page.indexOf('function citationMarkdown'));
 assert.ok(branch.includes("node.closest('tr,[role=\"row\"]')"));
 assert.ok(branch.includes("attr('data-d-href')||attr('data-d-url')"));
 assert.ok(branch.includes("raw.match(/^sandbox:\\/mnt\\/data\\/([A-Za-z0-9._/-]+)$/i)"));
 assert.ok(branch.includes("url.protocol==='sandbox:'"));
 assert.ok(branch.includes("part==='..'"));
});

test('Builder recovers native attachment URLs and metadata from React props',()=>{
 const page=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 const branch=page.slice(page.indexOf('function fileArtifactMarkdown'),page.indexOf('function citationMarkdown'));
 assert.ok(branch.includes("indexOf('__reactProps')===0"));
 assert.ok(branch.includes("['downloadUrl','download_url','url','href','fileUrl','file_url']"));
 assert.ok(branch.includes("['fileId','file_id','attachmentId','attachment_id','artifactId','artifact_id']"));
 assert.ok(branch.includes("['fileName','file_name','filename','name']"));
 assert.ok(branch.includes("['mimeType','mime_type','contentType','content_type']"));
 assert.ok(branch.includes("['size','fileSize','file_size','bytes']"));
 assert.ok(!branch.includes('onClick('));
});

test('Builder reads bounded React Fiber props for native file download links',()=>{
 const page=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 const branch=page.slice(page.indexOf('function fileArtifactMarkdown'),page.indexOf('function citationMarkdown'));
 assert.ok(branch.includes("indexOf('__reactFiber')===0"));
 assert.ok(branch.includes('fiber.memoizedProps'));
 assert.ok(branch.includes('fiber.pendingProps'));
 assert.ok(branch.includes('fiber.return'));
 assert.ok(branch.includes('depth<6'));
 assert.ok(!branch.includes('onClick('));
});

test('Builder file diagnostics are bounded to public controls on the correlated response',()=>{
 const page=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
 const branch=page.slice(page.indexOf('function fileDomDiagnostics(root)'),page.indexOf('function fileArtifactMarkdown'));
 assert.ok(branch.includes('root.querySelectorAll(selector)'));
 assert.ok(branch.includes('.slice(0,20)'));
 assert.ok(!branch.includes('outerHTML'));
 assert.ok(!branch.includes('__react'));
 assert.ok(page.includes("message:'LIVE DIAG file-dom response '"));
});

test('file outputs preserve inline/card presentation and safe file-type accents',()=>{
 const file={id:'a',name:'report.pdf',action:true,presentation:'card',iconColor:'rgb(220, 30, 50)'};
 assert.deepEqual(parseFileArtifactTitle(encode(file)),file);
 assert.deepEqual(fileArtifactIcon(file),{label:'PDF',color:file.iconColor});
 assert.equal(fileArtifactIcon({id:'b',name:'dataset.xlsx'}).label,'XLS');
 assert.equal(fileArtifactIcon({id:'c',name:'document.docx'}).label,'DOC');
 assert.equal(parseFileArtifactTitle(encode({...file,iconColor:'red;position:fixed'})),undefined);
 assert.equal(parseFileArtifactTitle(encode({...file,presentation:'unknown'})),undefined);
});
test('semantic appearance marker accepts only bounded colors and no arbitrary styles',()=>{
 const style=value=>'omnium-style:'+encodeURIComponent(JSON.stringify(value));
 const value={color:'rgb(34, 197, 94)',background:'rgba(34, 197, 94, 0.15)',badge:true};
 assert.deepEqual(parseResponseTextAppearance(style(value)),value);
 assert.equal(parseResponseTextAppearance(style({color:'red;position:fixed'})),undefined);
 assert.equal(parseResponseTextAppearance(style({background:'url(https://example.com)'})),undefined);
 assert.equal(parseResponseTextAppearance(style({badge:true})),undefined);
});

test('native file cards keep filenames in document text and render vector icons independently',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.ok(presentation.includes("Decoration.mark({tagName:'a',class:'document-external-link document-file-artifact document-file-'+link.file.presentation"));
 assert.ok(presentation.includes("if(link.from>node.from)ranges.push(Decoration.replace({}).range(node.from,link.from))"));
 assert.ok(presentation.includes("if(link.to<node.to)ranges.push(Decoration.replace({}).range(link.to,node.to))"));
 assert.ok(presentation.includes("for(const escape of node.node.getChildren('Escape'))"));
 assert.ok(presentation.includes('function fileCardIconData(file:FileArtifactMetadata)'));
 assert.ok(presentation.includes("backgroundImage:'var(--document-file-icon)'"));
 assert.ok(presentation.includes("fontWeight:'inherit',overflowWrap:'anywhere'"));
 assert.ok(!presentation.includes('DocumentFileWidget'));
 assert.ok(!presentation.includes('document-file-card-name'));
});
