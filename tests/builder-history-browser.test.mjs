import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';

const chrome=[process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>p&&existsSync(p));

test('clearing and reselecting Last 5 imports again on the same Builder link',{skip:!chrome},async()=>{
 const folder=mkdtempSync(join(tmpdir(),'omnium-history-'));
 try{
  const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
   import {editDocument} from './src/text/editor.ts';
   import {emptyWorld} from './src/core/model.ts';
   import {EditorView} from '@codemirror/view';
   import {BUILDER_BRIDGE_REVISION} from './src/text/webBuilder.ts';
   import {builderResponseRanges} from './src/text/builderResponseActions.ts';
   (async()=>{
    let receive,requests=[],binds=0,interrupt=false,checks=[];
    const ready=()=>receive({type:'ready',bridgeRevision:BUILDER_BRIDGE_REVISION});
    window.chrome??={};
    window.chrome.runtime={connect(){return {onMessage:{addListener(cb){receive=cb}},onDisconnect:{addListener(){}},disconnect(){},
     postMessage(m){
      if(m.type==='bind'){binds++;queueMicrotask(ready);}
      if(m.type==='history-check'&&m.mode==='reload'){
       checks.push(m.mode);queueMicrotask(()=>{receive({type:'pending'});ready();});return;
      }
      if(m.type==='history-check'){checks.push(m.mode||'check');queueMicrotask(()=>receive({type:'history-check-result',message:'root reached'}));}
      if(m.type!=='history-import')return;
      requests.push(m.importScope);
      if(interrupt){interrupt=false;queueMicrotask(()=>receive({type:'pending'}));return;}
      const turns=Array.from({length:m.importScope},(_,i)=>({prompt:'P'+i,response:'Answer '+i}));
      queueMicrotask(()=>receive({type:'history-import',scope:m.importScope,turns}));
     }
    }}};
    const world=emptyWorld(),origin={born:1,at:[0,0,0]},node={origin,label:'Test',position:origin.at,color:'#ffffff',parts:[],invariant:false};
    world.nodes.push(node);
    sessionStorage.setItem('omnium.builder-link.1:'+JSON.stringify(origin),'1');
    const panel=editDocument(origin,()=>world,text=>node.text=text,()=>{});
    await Promise.resolve();await Promise.resolve();
    const root=panel.root.querySelector('select[aria-label^="ChatGPT import scope"]').parentElement;
    for(let el=root;el;el=el.parentElement)el.hidden=false;
    const editor=EditorView.findFromDOM(panel.root.querySelector('.cm-editor'));
    const clear=()=>editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:''}});
    const count=()=>builderResponseRanges(editor.state.doc.toString()).length;
    const choose=async(label='Last 5')=>{
     root.querySelector('[role=combobox]').click();
     Array.from(root.querySelectorAll('[role=option]')).find(row=>row.textContent.includes(label)).click();
     await Promise.resolve();
    };
    await choose();const first=count();
    clear();await choose();const second=count();
    await choose();const repeated=count();
    clear();interrupt=true;await choose();ready();await Promise.resolve();
    const before=editor.state.doc;
    await choose('Check direct history');await choose('Reload ChatGPT & check');await Promise.resolve();
    const unchanged=before===editor.state.doc&&root.querySelector('select').value==='5';
    document.body.textContent=JSON.stringify({first,second,repeated,resumed:count(),binds,requests,checks,unchanged});
   })().catch(error=>document.body.textContent=JSON.stringify({error:String(error)}));
  `},define:{'location.origin':'"http://127.0.0.1:5174"','location.hostname':'"127.0.0.1"','import.meta.env.DEV':'true'},
  loader:{'.css':'empty'},bundle:true,write:false,platform:'browser',format:'iife',logLevel:'silent'});
  const html=join(folder,'test.html');
  writeFileSync(join(folder,'test.js'),bundle.outputFiles[0].text);
  writeFileSync(html,'<!doctype html><body><script src="test.js"></script>');
  const dom=execFileSync(chrome,['--headless','--no-sandbox','--disable-dev-shm-usage','--dump-dom','--user-data-dir='+join(folder,'profile'),'file://'+html],{encoding:'utf8',timeout:60000});
  assert.deepEqual(JSON.parse(dom.match(/<body>(\{[^<]*\})/)[1]),{first:5,second:5,repeated:5,resumed:5,binds:1,requests:[5,5,5,5,5],checks:['check','reload','fresh'],unchanged:true});
 }finally{rmSync(folder,{recursive:true,force:true});}
});
