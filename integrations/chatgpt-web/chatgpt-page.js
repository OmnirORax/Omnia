// Operate only the visible public ChatGPT interface, never cookies or private endpoints.
(()=>{
 let active;
 const composer=()=>document.querySelector('#prompt-textarea, [contenteditable="true"][data-testid="prompt-textarea"]');
 const sendButton=()=>document.querySelector('button[data-testid="send-button"],button[aria-label="Send prompt"]');
 const generating=()=>Boolean(document.querySelector('button[data-testid="stop-button"],button[aria-label="Stop generating"],button[aria-label="Stop streaming"]'));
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
   const box=composer();if(!box)throw Error('Open an authenticated ChatGPT conversation in the paired tab.');
   if(generating()||(box instanceof HTMLTextAreaElement?box.value.trim():textOf(box)))throw Error('The paired ChatGPT tab is busy or contains a draft. Finish it first.');
   const before=new Set(userMessages()),ids=new Set([...before].map(messageId).filter(Boolean));
   putPrompt(box,prompt);
   let button;for(let i=0;i<20&&active===job;i++){button=sendButton();if(button&&!button.disabled&&button.getAttribute('aria-disabled')!=='true')break;await pause(100);}
   if(active!==job)return;
   if(!button||button.disabled||button.getAttribute('aria-disabled')==='true')throw Error('ChatGPT send control is unavailable. Check the draft in the paired tab.');
   button.click();
   const start=Date.now();let stable='',stableAt=0,lastProgress=0,ourUser;
   while(active===job&&Date.now()-start<20*60_000){
    const now=Date.now();
    if(now-lastProgress>=8000){lastProgress=now;void report(job,'progress');}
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
