const $=id=>document.getElementById(id);
const send=message=>chrome.runtime.sendMessage(message);
let activeTab;
function tabText(tab,wanted,label){
 if(!wanted)return 'Pairing disabled';
 if(!tab)return 'Waiting for the other tab';
 if(tab.missing)return 'Waiting for a replacement tab';
 if(!tab.valid)return 'Waiting for '+label+' page';
 return tab.status==='complete'?'Ready':'Page loading. Auto-retrying…';
}
async function refresh(){
 const result=await send({type:'builder-pair-status'});
 if(!result?.ok){$('headline').textContent='Connection status unavailable';$('detail').textContent=result?.error||'Extension service worker unavailable';$('dot').className='dot bad';return;}
 const bothReady=!!result.wantSource&&!!result.wantTarget&&!!result.source?.valid&&!!result.target?.valid&&result.source.status==='complete'&&result.target.status==='complete';
 for(const [kind,wanted,tab] of [['source',result.wantSource,result.source],['target',result.wantTarget,result.target]]){
  $(kind+'Lamp').className='lamp '+(wanted?(bothReady?'ready':'wanted'):'');
  $(kind).textContent=tabText(tab,wanted,kind==='source'?'Omnium':'ChatGPT');
  $(kind+'Toggle').textContent=wanted?'Disable':'Enable';
 }
 $('dot').className='dot '+(result.live?'good':bothReady?'good':result.wantSource||result.wantTarget?'wait':'');
 $('headline').textContent=result.live?'Document link live':bothReady?'Both tabs paired and ready':result.wantSource||result.wantTarget?'Pairing requested. Auto-connecting…':'Pairing disabled';
 $('detail').textContent=result.live?'Live document synchronization established':bothReady?'Both green circles are filled. Pairing will recover automatically after reloads.':'An outlined green circle means persistent pairing intent. It keeps retrying until ready.';
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});activeTab=tab;
 const origin=(()=>{try{return new URL(tab?.url||'').origin}catch{return ''}})();
 const kind=origin==='http://127.0.0.1:5174'?'source':origin==='https://chatgpt.com'?'target':null;
 for(const k of ['source','target'])$(k+'Toggle').disabled=!kind||kind!==k;
}
async function toggle(kind){
 if(!activeTab)return;
 const origin=(()=>{try{return new URL(activeTab.url).origin}catch{return ''}})();
 const actual=origin==='http://127.0.0.1:5174'?'source':origin==='https://chatgpt.com'?'target':null;
 if(actual!==kind){$('detail').textContent='Switch to the '+(kind==='source'?'Omnium':'ChatGPT')+' tab to change its pairing intent.';return;}
 const button=$(kind+'Toggle');button.disabled=true;
 const result=await send({type:'builder-toggle-pair-intent',tab:activeTab});
 $('note').textContent=result?.ok?(result.tabs?.find(x=>x.kind===kind)?.wanted?'Pairing intent enabled. Automatically retrying.':'Pairing intent disabled.'):result?.error||'Could not change pairing intent.';
 await refresh();
}
$('sourceToggle').addEventListener('click',()=>toggle('source'));
$('targetToggle').addEventListener('click',()=>toggle('target'));
$('recheck').addEventListener('click',async()=>{await send({type:'builder-recheck'});await refresh();});
$('clear').addEventListener('click',async()=>{const r=await send({type:'builder-clear-pair'});$('note').textContent=r?.ok?'Both pairing intents disabled.':'Reset failed.';await refresh();});
refresh().catch(error=>{$('headline').textContent='Extension error';$('detail').textContent=error.message;$('dot').className='dot bad';});
