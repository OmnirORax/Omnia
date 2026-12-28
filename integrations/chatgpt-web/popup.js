const $=id=>document.getElementById(id);
const send=message=>chrome.runtime.sendMessage(message);
let activeTab,activeKind;
function classify(url){
 try{const u=new URL(url||'');if(u.origin==='http://127.0.0.1:5174')return 'source';if(u.origin==='https://chatgpt.com')return 'target';}catch{}
 return null;
}
function showError(error){
 $('note').textContent=error?.message||String(error)||'Extension action failed.';
 $('dot').className='dot bad';
}
async function refresh(){
 try{
  const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
  activeTab=tab;activeKind=classify(tab?.url);
  const result=await send({type:'builder-pair-status'});
  if(!result?.ok)throw Error(result?.error||'Extension service worker did not return pairing state.');
  const bothReady=!!result.wantSource&&!!result.wantTarget&&result.source?.status==='complete'&&result.target?.status==='complete'&&classify(result.source?.url)==='source'&&classify(result.target?.url)==='target';
  for(const [kind,wanted,tabState] of [['source',result.wantSource,result.source],['target',result.wantTarget,result.target]]){
   $(kind+'Lamp').className='lamp '+(wanted?(bothReady?'ready':'wanted'):'');
   const label=kind==='source'?'Omnium':'ChatGPT';
   $(kind).textContent=!wanted?'Pairing disabled':tabState?.missing?'Waiting for replacement tab':classify(tabState?.url)!==kind?'Waiting for '+label+' tab':'Ready';
   $(kind+'Toggle').textContent=wanted?'Disable':'Enable';
   $(kind+'Toggle').disabled=activeKind!==kind;
   $(kind+'Toggle').title=activeKind===kind?'Change pairing intent for this tab':'Switch to the '+label+' tab to change its pairing intent';
  }
  $('dot').className='dot '+(result.live?'good':bothReady?'good':result.wantSource||result.wantTarget?'wait':'');
  $('headline').textContent=result.live?'Document link live':bothReady?'Both tabs paired and ready':result.wantSource||result.wantTarget?'Pairing intent saved. Waiting…':'Pairing disabled';
  $('detail').textContent=result.live?'Live document synchronization established':bothReady?'Both requested tabs are ready. Open the document connector to establish its live link.':'Enable pairing once on each tab. The extension retains that intent and retries.';
  if(!activeKind)$('note').textContent='Open Omnium at 127.0.0.1:5174 or ChatGPT at chatgpt.com to enable pairing.';
 }catch(error){showError(error);}
}
async function toggle(kind){
 try{
  if(!activeTab||activeKind!==kind)throw Error('Switch to the '+(kind==='source'?'Omnium':'ChatGPT')+' tab first.');
  const button=$(kind+'Toggle');button.disabled=true;button.textContent='Saving…';
  const result=await send({type:'builder-toggle-pair-intent',tab:activeTab});
  if(!result?.ok)throw Error(result?.error||'Could not change pairing intent.');
  const state=result.tabs?.find(x=>x.kind===kind);
  $('note').textContent=state?.wanted?'Pairing intent enabled. Automatic retries are active.':'Pairing intent disabled.';
  await refresh();
 }catch(error){showError(error);await refresh();}
}
$('sourceToggle').addEventListener('click',()=>void toggle('source'));
$('targetToggle').addEventListener('click',()=>void toggle('target'));
$('recheck').addEventListener('click',async()=>{try{const r=await send({type:'builder-recheck'});if(!r?.ok)throw Error(r?.error||'Recheck failed.');await refresh();}catch(e){showError(e);}});
$('clear').addEventListener('click',async()=>{try{const r=await send({type:'builder-clear-pair'});if(!r?.ok)throw Error(r?.error||'Reset failed.');$('note').textContent='Both pairing intents disabled.';await refresh();}catch(e){showError(e);}});
void refresh();
