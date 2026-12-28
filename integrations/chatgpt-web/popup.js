const $=id=>document.getElementById(id);
const send=message=>chrome.runtime.sendMessage(message);
function tabText(tab,label){
 if(!tab)return 'Not paired';
 if(tab.missing)return 'Tab closed. Pair a replacement.';
 if(!tab.valid)return 'Unsupported page. Open '+label+'.';
 const url=new URL(tab.url);
 return (tab.status==='complete'?'Ready':'Loading…')+' · '+url.host+url.pathname;
}
async function refresh(){
 const result=await send({type:'builder-pair-status'});
 if(!result?.ok){$('headline').textContent='Status unavailable';$('detail').textContent=result?.error||'Extension service worker unavailable';$('dot').className='dot bad';return;}
 $('source').textContent=tabText(result.source,'Omnium');
 $('target').textContent=tabText(result.target,'ChatGPT');
 const both=!!result.source?.valid&&!!result.target?.valid;
 const ready=both&&result.source.status==='complete'&&result.target.status==='complete';
 const live=result.live;
 $('dot').className='dot '+(live?'good':both?'wait':'');
 $('headline').textContent=live?'Document link live':ready?'Both tabs paired':both?'Waiting for tabs to finish loading':result.source?.valid?'Waiting for ChatGPT tab':result.target?.valid?'Waiting for Omnium tab':'Pair your two tabs';
 $('detail').textContent=live?'Ready to send and receive messages':ready?'Open the Omnium document and choose Link to ChatGPT':both?'Pairing is saved. No reload needed.':'Click Pair this tab on each supported page, in either order.';
 const [active]=await chrome.tabs.query({active:true,currentWindow:true});
 const isSupported=!!active?.url&&(active.url.startsWith('http://127.0.0.1:')||active.url.startsWith('http://localhost:')||active.url.startsWith('https://chatgpt.com/'));
 $('pair').disabled=!isSupported;
 $('pair').textContent=active?.url?.startsWith('https://chatgpt.com/')?'Pair this ChatGPT tab':'Pair this Omnium tab';
}
$('pair').addEventListener('click',async()=>{
 $('note').textContent='Pairing active tab…';$('pair').disabled=true;
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
 const result=await send({type:'builder-pair-tab',tab});
 $('note').textContent=result?.ok?'Paired. You can now pair or replace the other tab.':result?.error||'Pairing failed.';
 await refresh();
});
$('recheck').addEventListener('click',async()=>{
 $('note').textContent='Rechecking both tabs…';
 const result=await send({type:'builder-recheck'});
 $('note').textContent=result?.ok?'State refreshed.':result?.error||'Recheck failed.';
 await refresh();
});
$('clear').addEventListener('click',async()=>{
 $('note').textContent='Resetting pairing…';
 const result=await send({type:'builder-clear-pair'});
 $('note').textContent=result?.ok?'Pairing cleared. Pair either tab first.':result?.error||'Reset failed.';
 await refresh();
});
refresh().catch(error=>{$('headline').textContent='Extension error';$('detail').textContent=error.message;$('dot').className='dot bad';});
