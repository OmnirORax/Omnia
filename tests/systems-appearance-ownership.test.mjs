import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';

/** These are intentionally not authored world appearance: external audio
 * connection, image deletion/recovery, the last prompt copied to clipboard,
 * and isolated demonstration icons. Legacy preset storage is read-only. */
const external=new Set(['systemAudioPreference.ts','imageTrash.ts','library.ts','uiEmissionBallPreviews.ts']);
test('scene and appearance settings must not create parallel browser-storage or history owners',()=>{
 for(const folder of ['scene','properties']){
  const root=new URL('../src/'+folder+'/',import.meta.url);
  for(const entry of readdirSync(root,{withFileTypes:true})){
   if(!entry.isFile()||!/\.(?:[cm]?ts|[cm]?js)$/.test(entry.name)||folder==='scene'&&external.has(entry.name))continue;
   const source=readFileSync(new URL(entry.name,root),'utf8');
   assert.doesNotMatch(source,/\b(?:localStorage|sessionStorage|storage)\s*\.\s*(?:setItem|removeItem|clear)\s*\(/,folder+'/'+entry.name+' must commit authored settings through the world');
   assert.doesNotMatch(source,/\b(?:universalHistory|history)\s*\.\s*register\s*\(/,folder+'/'+entry.name+' must use the existing workspace history owner');
  }
 }
});
