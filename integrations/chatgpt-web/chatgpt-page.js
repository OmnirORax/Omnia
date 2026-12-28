// Operate only the visible public ChatGPT interface, never cookies or private endpoints.
(()=>{
 let active;
 const editable='textarea,[contenteditable="true"],[contenteditable="plaintext-only"]';
 const explicitComposer='#prompt-textarea,[data-testid="prompt-textarea"],[data-testid="composer-input"],#composer-input';
 const composerRegion='form,[data-testid="composer"],[data-testid="chat-composer"],[data-type="unified-composer"]';
 const sendSelector='button[data-testid="send-button"],button[data-testid="composer-send-button"],button[aria-label="Send prompt"],button[aria-label="Send message"],button[aria-label="Send"],button[title="Send"],button[title="Send message"],button[data-testid="composer-submit-button"]:not([aria-label^="Stop"]):not([data-testid="stop-button"]),button#composer-submit-button:not([data-testid="stop-button"]):not([aria-label^="Stop"])';
 const stopSelector='button[data-testid="stop-button"],button[aria-label="Stop generating"],button[aria-label="Stop streaming"],button#composer-submit-button[aria-label^="Stop"]';
 const visible=node=>Boolean(node?.isConnected&&node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden'&&!node.closest('[inert],[aria-hidden="true"]'));
 const usable=node=>visible(node)&&node.matches(editable)&&!node.disabled&&!node.readOnly&&node.getAttribute('aria-disabled')!=='true'&&!node.closest('[role="dialog"],[data-message-author-role],nav,aside,header,[role="navigation"],[role="search"]');
 const unique=nodes=>[...new Set(nodes)];
 const one=nodes=>nodes.length===1?nodes[0]:undefined;
 const visibleMatches=(root,selector)=>[...root.querySelectorAll(selector)].filter(visible);
 function composer(){
  // Prefer known prompt identities (including a wrapper around the actual input).
  const explicit=unique([...document.querySelectorAll(explicitComposer)].flatMap(node=>node.matches(editable)?[node]:[...node.querySelectorAll(editable)]).filter(usable));
  if(explicit.length)return one(explicit);
  // Empty composers can expose voice controls instead of Send. Identify the
  // input independently; require a unique chat-region or semantically chat input.
  const scoped=unique([...document.querySelectorAll(composerRegion)].flatMap(region=>
   [...region.querySelectorAll(editable)].filter(node=>usable(node)&&!unrelatedInput(node))));
  if(scoped.length)return one(scoped);
  const candidates=[...document.querySelectorAll(editable)].filter(node=>usable(node)&&!unrelatedInput(node));
  const named=candidates.filter(node=>/^(ask anything|message chatgpt|message|type a message|send a message|ask chatgpt|write a message|what can i help with)[.!?…]?$/i.test(inputLabel(node)));
  if(named.length)return one(named);
  // A single multiline editor in the conversation's main region is sufficient:
  // pairing is explicit, but generic sidebar/search/document editors are excluded.
  return candidates.length===1&&candidates[0].closest('main,[role="main"]')&&
   (candidates[0].tagName==='TEXTAREA'||candidates[0].getAttribute('role')==='textbox'||document.querySelectorAll('[data-message-author-role]').length>0)?candidates[0]:undefined;
 }
 function inputLabel(node){return node.getAttribute('aria-label')||node.getAttribute('placeholder')||node.getAttribute('data-placeholder')||'';}
 function unrelatedInput(node){return /search|filter|rename|title|canvas|document editor/i.test(inputLabel(node))||node.getAttribute('role')==='searchbox';}
 function sendButton(box){
  const region=box.closest(composerRegion);
  const local=region?visibleMatches(region,sendSelector):[];
  // A replacement composer / ambiguous toolbar is never clicked.
  if(local.length)return one(local);
  const global=visibleMatches(document,sendSelector);
  if(global.length)return composer()===box?one(global):undefined;
  // A genuine submit button is acceptable only inside the same form, not
  // an unidentified toolbar button or a voice/attachment control.
  const form=box.closest('form');
  return form?one(visibleMatches(form,'button[type="submit"],input[type="submit"]').filter(node=>{
   const label=node.getAttribute('aria-label')||node.getAttribute('title')||'';
   return !node.matches(stopSelector)&&(!label||/^(send|submit)( prompt| message)?$/i.test(label));
  })):undefined;
 }
 const generating=()=>visibleMatches(document,stopSelector).length>0;
 const textOf=node=>String(node?.innerText??node?.textContent??'').replace(/\r\n/g,'\n').trim();
 const userMessages=()=>[...document.querySelectorAll('[data-message-author-role="user"]')];
 const allMessages=()=>[...document.querySelectorAll('[data-message-author-role="user"],[data-message-author-role="assistant"]')];
 const messageId=node=>node.getAttribute('data-message-id');
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const report=(job,type,data={})=>chrome.runtime.sendMessage({id:job.id,type,...data}).catch(()=>{});
 const fail=(job,message)=>{if(active===job){active=undefined;void report(job,'error',{message});}};
 function putPrompt(box,prompt){
  box.focus();
  if(box instanceof HTMLTextAreaElement){const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')?.set;setter?.call(box,prompt);box.dispatchEvent(new Event('input',{bubbles:true}));}
  else if(!document.execCommand('insertText',false,prompt))throw Error('Could not insert text into the ChatGPT composer.');
  if((box instanceof HTMLTextAreaElement?box.value:textOf(box)).trim()!==prompt.trim())throw Error('ChatGPT composer did not accept the complete prompt. Nothing was submitted.');
 }
 async function run(job,prompt){
  try{
   let box;
   void report(job,'progress',{message:'Locating the ChatGPT message input…'});
   for(let i=0;i<30&&active===job;i++){box=composer();if(box)break;await pause(250);}
   if(active!==job)return;
   if(!box){
    const inputs=[...document.querySelectorAll(editable)].filter(usable).length;
    const sends=visibleMatches(document,sendSelector).length;
    throw Error('Builder could not uniquely locate the ChatGPT message input (visible editable fields: '+inputs+', send controls: '+sends+'). No prompt was sent. Check the paired tab.');
   }
   if(generating()||(box instanceof HTMLTextAreaElement?box.value.trim():textOf(box)))throw Error('The paired ChatGPT tab is busy or contains a draft. Finish it first.');
   const before=new Set(userMessages()),ids=new Set([...before].map(messageId).filter(Boolean));
   void report(job,'progress',{message:'Inserting the prompt…'});
   putPrompt(box,prompt);
   let button;for(let i=0;i<40&&active===job;i++){if(composer()!==box)throw Error('ChatGPT replaced its message input before submission. Check the paired tab.');button=sendButton(box);if(button&&!button.disabled&&button.getAttribute('aria-disabled')!=='true')break;await pause(100);}
   if(active!==job)return;
   if(!button||button.disabled||button.getAttribute('aria-disabled')==='true')throw Error('Prompt inserted, but no unique enabled ChatGPT Send control was found. The prompt is still a draft in the paired tab; no automatic submission was attempted.');
   if(generating()||(box instanceof HTMLTextAreaElement?box.value:textOf(box)).trim()!==prompt.trim())throw Error('ChatGPT input changed before submission. No prompt was sent.');
   button.click();
   void report(job,'progress',{message:'Prompt submitted; waiting for ChatGPT…'});
   const start=Date.now();let stable='',stableAt=0,lastProgress=0,ourUser;
   while(active===job&&Date.now()-start<20*60_000){
    const now=Date.now();
    if(now-lastProgress>=8000){lastProgress=now;void report(job,'progress',{message:ourUser?'ChatGPT is working…':'Waiting for the submitted turn…'});}
    const messages=allMessages(),lastUser=messages.findLast(node=>node.getAttribute('data-message-author-role')==='user');
    if(!ourUser&&lastUser&&!before.has(lastUser)&&!ids.has(messageId(lastUser))&&textOf(lastUser)===prompt.trim())ourUser=lastUser;
    if(ourUser){
     const stableId=messageId(ourUser);const index=messages.findIndex(node=>node===ourUser||(stableId&&messageId(node)===stableId));
     if(index>=0){
      if(messages.slice(index+1).some(node=>node.getAttribute('data-message-author-role')==='user'))throw Error('Another message was sent in the paired ChatGPT conversation. Result not inserted.');
      const answer=messages.slice(index+1).findLast(node=>node.getAttribute('data-message-author-role')==='assistant');
      const turn=answer?.closest('[data-testid^="conversation-turn-"],article');
      const ready=turn?.querySelector('button[data-testid="copy-turn-action-button"],button[aria-label="Copy"]');
      const result=textOf(answer);
      if(result.length>200_000)throw Error('ChatGPT reply exceeds the document size limit. Read it in the paired tab.');
      if(result&&ready&&!generating()){
       if(result!==stable){stable=result;stableAt=now;}
       else if(now-stableAt>=1500){active=undefined;await report(job,'complete',{text:result});return;}
      }else{stable='';stableAt=0;}
     }
    }else if(now-start>30_000)throw Error('Could not identify the submitted ChatGPT turn. Check the paired tab before retrying.');
    await pause(500);
   }
   if(active===job)throw Error('Builder timed out waiting for completion. Check the actual ChatGPT tab before retrying.');
  }catch(error){fail(job,error instanceof Error?error.message:'Could not operate the ChatGPT interface.');}
 }
 chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(sender.id!==chrome.runtime.id)return;
  if(message?.type==='omnium-cancel'){if(active?.id===message.id)active=undefined;return;}
  if(message?.type!=='omnium-send')return;
  if(active||typeof message.prompt!=='string'||!message.prompt.trim()||message.prompt.length>200_000){respond({accepted:false,error:'ChatGPT bridge is busy or the prompt is invalid.'});return;}
  const job={id:message.id};active=job;respond({accepted:true});void run(job,message.prompt);
 });
})();
