import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const [apk, target] = process.argv.slice(2);
if (!apk || !target) throw new Error('Usage: quest-update-page.mjs <apk> <output>');
const bytes = await readFile(apk);
if (!bytes.length) throw new Error('Empty APK');
await mkdir(join(target, 'assets'), { recursive: true });
const sha256 = createHash('sha256').update(bytes).digest('hex');
const parts = [];
let direct = null;
if (bytes.length <= 25 * 1024 * 1024) {
  direct = 'omnium-quest.apk';
  await writeFile(join(target, direct), bytes);
} else {
  const partSize = 8 * 1024 * 1024;
  for (let offset = 0; offset < bytes.length; offset += partSize) {
    const name = 'assets/apk-' + sha256.slice(0, 12) + '-' + parts.length + '.bin';
    await writeFile(join(target, name), bytes.subarray(offset, offset + partSize));
    parts.push(name);
  }
}
const stable = process.env.STABLE_SIGNING === 'true';
const revision = process.env.QUEST_BUILD_REVISION ?? process.env.GITHUB_SHA ?? '';
const shortRevision = /^[a-f0-9]{7,40}$/.test(revision) ? revision.slice(0, 7) : 'local';
await writeFile(join(target, 'manifest.json'), JSON.stringify({ sha256, size: bytes.length, direct, parts, stable, revision }));
await writeFile(join(target, '_headers'), `/*
  Cache-Control: private, no-store
  X-Content-Type-Options: nosniff
/omnium-quest.apk
  Content-Type: application/vnd.android.package-archive
  Content-Disposition: attachment; filename="omnium-quest.apk"
`);
await writeFile(join(target, 'index.html'), `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Omnium Quest Updates</title><style>
body{font:18px system-ui;background:#101622;color:#ecf2ff;max-width:560px;margin:12vh auto;padding:24px}
a,button{display:inline-block;font:inherit;color:#fff;background:#2459a7;padding:15px 20px;border:0;border-radius:10px;text-decoration:none}
button:disabled{opacity:.6}p{line-height:1.55}small{color:#b4c5dc}
</style><h1>Omnium Quest</h1>
<p>Download the latest development APK and open it from Files to install.</p>
<p><small>${stable ? 'Permanent Omnium Quest package · signed for in-place updates.' : 'Temporary debug signature: if Android refuses the update, the current probe may need to be removed first. Do not remove an app containing unsynced data.'} · build ${shortRevision} · ${(bytes.length/1048576).toFixed(1)} MiB</small></p>
${direct ? '<a href="' + direct + '" download>Download APK</a>' : '<button id="download">Download APK</button>'}
<p id="status" role="status"></p><script src="assets/download.js" defer></script></html>`);
await writeFile(join(target, 'assets/download.js'), `const button=document.getElementById('download');
if(button)button.onclick=async()=>{
  button.disabled=true;const status=document.getElementById('status');
  try {
    const response=await fetch('manifest.json',{cache:'no-store'});
    if(!response.ok)throw Error('Manifest unavailable');
    const manifest=await response.json();const buffers=[];
    for(const part of manifest.parts){
      const response=await fetch(part,{cache:'no-store'});
      if(!response.ok)throw Error('Download failed');
      buffers.push(await response.arrayBuffer());status.textContent='Downloaded '+buffers.length+' / '+manifest.parts.length+' parts';
    }
    const blob=new Blob(buffers,{type:'application/vnd.android.package-archive'});
    if(blob.size!==manifest.size)throw Error('Size verification failed');
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
    if(hash!==manifest.sha256)throw Error('Checksum verification failed');
    const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='omnium-quest.apk';
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    status.textContent='APK ready. Open it from Files.';
  }catch(e){status.textContent=e.message;button.disabled=false}
};`);
console.log('Prepared APK download', bytes.length, 'bytes', direct ? 'direct' : parts.length + ' parts');
