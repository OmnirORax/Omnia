// Use the linked UI for actions. The explicit history check can also read the linked conversation.
(()=>{
 // Manifest injection and recovery injection share one listener per active
 // extension context. A reload can invalidate the previous context.
 if(globalThis.__omniumBuilderPageListener&&chrome.runtime.onMessage.hasListener?.(globalThis.__omniumBuilderPageListener))return;
 const PAGE_BRIDGE_REVISION='shared-turn-session-20270101-v97';
 let active,sync,activityJob,lastCompletedTurn;
 // Preserve the explicit one-use reload marker through pagehide.
 let checkingReload=false;
 globalThis.window?.addEventListener?.('pagehide',()=>{
  try{
   if(!checkingReload&&sync&&!sync.detached&&sync.path===location.pathname&&chrome.runtime.id)
    sessionStorage.setItem('omnium-history-reload',String(Date.now()));
  }catch{}
 });
 const activityControlIds=new WeakMap();let activityControlSequence=0;
 const activityControlById=new Map();
 const activityControlLabelsById=new Map();
 const activityControlRootsById=new Map();
 const fileActionNodes=new Map();
 const fileActionIds=new WeakMap();
 const editable='textarea,[contenteditable="true"],[contenteditable="plaintext-only"]';
 const explicitComposer='#prompt-textarea,[data-testid="prompt-textarea"],[data-testid="composer-input"],#composer-input';
 const composerRegion='form,[data-testid="composer"],[data-testid="chat-composer"],[data-type="unified-composer"]';
 const sendSelector='button[data-testid="send-button"],button[data-testid="composer-send-button"],button[aria-label="Send prompt"],button[aria-label="Send message"],button[aria-label="Send"],button[title="Send"],button[title="Send message"],button[data-testid="composer-submit-button"]:not([aria-label^="Stop"]):not([data-testid="stop-button"]),button#composer-submit-button:not([data-testid="stop-button"]):not([aria-label^="Stop"])';
 const stopSelector='button[aria-label="Stop"],button[data-testid="stop-button"],button[aria-label="Stop generating"],button[aria-label="Stop streaming"],button#composer-submit-button[aria-label^="Stop"]';
 const visible=node=>Boolean(node?.isConnected&&node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden'&&!node.closest('[inert],[aria-hidden="true"]'));
 const usable=node=>visible(node)&&node.matches(editable)&&!node.disabled&&!node.readOnly&&node.getAttribute('aria-disabled')!=='true'&&!node.closest('[role="dialog"],[data-message-author-role],nav,aside,header,[role="navigation"],[role="search"]');
 const unique=nodes=>[...new Set(nodes)];
 const one=nodes=>nodes.length===1?nodes[0]:undefined;
 const visibleMatches=(root,selector)=>[...root.querySelectorAll(selector)].filter(visible);
 // Read only the public account Usage control, not conversation widgets.
 function nativeUsage(){
  const selector='button[aria-label*="Usage"],button[aria-label*="usage"],[role="button"][aria-label*="usage" i],button[data-testid*="usage"],button[aria-description*="weekly" i]';
  const button=one(visibleMatches(document,selector).filter(node=>!node.closest('main,[role="main"],[data-message-author-role],article,pre,code')));
  if(!button)return null;
  const descriptions=(button.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean).map(id=>document.getElementById(id)?.textContent);
  const values={};
  for(const text of [button.getAttribute('aria-description'),button.getAttribute('aria-label'),button.getAttribute('title'),...descriptions,button.textContent]){
   if(!text)continue;
   for(const match of text.matchAll(/\b(5[\s‑–-]*(?:hours?|hrs?|h)|weekly|week|7[\s‑–-]*days?)\b(?:\s+(?:usage|limit|window|remaining))?\s*[:·–—-]?\s*(\d{1,3})\s*%\s*(left|remaining|used)\b/gi)){
    const key=match[1].startsWith('5')?'fiveHour':'weekly';
    const remaining=match[3].toLowerCase()==='used'?100-Number(match[2]):Number(match[2]);
    if(remaining<0||remaining>100||key in values&&values[key]!==remaining)return null;
    values[key]=remaining;
   }
  }
  return 'fiveHour' in values&&'weekly' in values?values:null;
 }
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
 const sendLabel=node=>(node.getAttribute('aria-label')||node.getAttribute('title')||'').trim();
 const sendAction=/^(send|submit)( (prompt|message))?(?:\s*\((?:ctrl\+|cmd\+)?(?:enter|return)\))?$/i;
 const sendDisabled=node=>node.disabled||node.hasAttribute('disabled')||node.getAttribute('aria-disabled')==='true';
 function sendButton(box,diagnostic){
  const region=box.closest(composerRegion);
  const localSelector=sendSelector+',button[aria-label^="Send" i],button[title^="Send" i]';
  const isSend=node=>!node.matches(stopSelector)&&(!sendLabel(node)||sendAction.test(sendLabel(node)));
  const resolve=(buttons,scope)=>{
   const enabled=buttons.filter(node=>!sendDisabled(node));
   if(diagnostic)Object.assign(diagnostic,{scope,matches:buttons.length,enabled:enabled.length,
    gate:!buttons.length?'unrecognized':!enabled.length?'disabled':enabled.length>1?'ambiguous':'ready'});
   // Preserve the single disabled control for idle detection, never submission.
   return one(enabled)||one(buttons);
  };
  const local=region?visibleMatches(region,localSelector).filter(isSend):[];
  if(local.length)return resolve(local,'composer');
  const global=visibleMatches(document,sendSelector).filter(node=>isSend(node)&&!node.closest(contentSelector+','+wrapperSelector));
  if(global.length)return composer()===box?resolve(global,'page'):undefined;
  const form=box.closest('form');
  return resolve(form?visibleMatches(form,'button[type="submit"],input[type="submit"]').filter(isSend):[],'form');
 }
 function sendFailure(expected){
  const box=composer();
  if(!box)return 'gate=composer missing or ambiguous';
  const actual=draftKey(draftText(box)),detail={};
  sendButton(box,detail);
  const region=box.closest(composerRegion);
  const buttons=region?visibleMatches(region,'button,input[type="submit"]'):[];
  // Never include draft text, attachment names or unrelated toolbar labels.
  const controls=buttons.filter(node=>node.matches(sendSelector+',button[type="submit"],input[type="submit"]')||
   /^(send|submit|voice|start voice|stop)\b/i.test(sendLabel(node))).slice(0,5).map(node=>{
    const label=sendLabel(node),id=node.getAttribute('data-testid')||node.id||'';
    const action=sendAction.test(label)?label:label.match(/^(send|submit|voice|start voice|stop)\b/i)?.[0];
    return {id:/^(composer-)?(send|submit|stop)-button$/.test(id)?id:'',label:action||(label?'other':''),disabled:Boolean(sendDisabled(node))};
   });
  return 'gate='+(actual!==expected?'draft':detail.gate)+', draft='+(actual===expected?'exact':actual?'changed':'empty')+
   ', scope='+detail.scope+', matches='+detail.matches+', enabled='+detail.enabled+', buttons='+buttons.length+', controls='+JSON.stringify(controls);
 }
 // One native Stop resolver owns both state and activation.
 const isComposerStop=button=>button.matches(stopSelector)||/^(stop|stop generating|stop streaming)$/i.test(sendLabel(button));
 function composerStops(){
  const box=composer(),region=box?.closest(composerRegion);
  const local=region?visibleMatches(region,'button').filter(isComposerStop):[];
  return local.length?local:visibleMatches(document,stopSelector).filter(node=>!node.closest(contentSelector+','+wrapperSelector));
 }
 const generating=()=>composerStops().length>0;
 // Native composer mode is a second independent completion signal. A
 // response widget labelled Stop/Send is not part of this composer.
 const startVoiceLabel=/^(start voice(?: mode)?|voice mode|start voice chat)$/i;
 function composerIdle(){
  const box=composer(),region=box?.closest(composerRegion);
  if(!box||!region)return false;
  const send=sendButton(box);
  return Boolean(send&&region.contains(send)||visibleMatches(region,'button').some(node=>
   startVoiceLabel.test(sendLabel(node))));
 }
 const textOf=node=>String(node?.innerText??node?.textContent??'').replace(/\r\n/g,'\n').trim();
 // A turn can expose its author on the message itself, on an outer turn
 // container, or via a visible/accessibility heading. Keep one ordered record
 // per turn and prefer the inner content rather than sidebar or action text.
 const roleAttrs=['data-message-author-role','data-message-role','data-author-role','data-role','data-turn','data-turn-role','data-turn-type','data-message-type','data-author'];
 const roleSelector=roleAttrs.flatMap(attr=>['user','assistant','human','model'].map(role=>'['+attr+'="'+role+'"]')).join(',');
 const actionWrapperSelector='[data-testid^="conversation-turn-"],[data-testid^="chat-turn-"],[data-turn-id],article,[role="article"]';
 const wrapperSelector=actionWrapperSelector+', [data-testid="user-message"],[data-testid="assistant-message"],[data-testid="chat-message-user"],[data-testid="chat-message-assistant"],[data-testid="message-user"],[data-testid="message-assistant"],[data-testid="conversation-user-message"],[data-testid="conversation-assistant-message"],[data-message-id]';
 const turnSelector=roleSelector+','+wrapperSelector;
 const explicitCopySelector='button[data-testid="copy-turn-action-button"],button[data-testid="copy-response-button"],button[aria-label="Copy response"],button[aria-label="Copy message"],button[title="Copy response"]';
 const copySelector=explicitCopySelector+',button[aria-label="Copy"]';
 // The current public action row uses --actions-opacity even without a
 // toolbar role. Treat the row as the boundary, not just its Copy button.
 const nativeTurnToolbarSelector='[data-testid="turn-actions"],[data-testid="response-actions"],[class*="opacity-(--actions-opacity)"],[class*="opacity-[var(--actions-opacity)]"]';
 const nativeTurnToolbar=node=>node?.closest(nativeTurnToolbarSelector);
 const userToolbarAction='button[aria-label="Share prompt"],button[aria-label="Edit prompt"],button[aria-label="Edit message"],button[data-testid="edit-message-button"]';
 const userToolbar=row=>Boolean(row?.querySelector(userToolbarAction));
 const contentSelector='[data-message-content],[data-testid="message-content"],[data-testid="user-message-content"],[data-testid="assistant-message-content"],[data-testid="message-body"],.markdown,.prose,[class*="markdown"]';
 // A generic Copy inside a known message body is a content action, not a turn boundary.
 const turnCopyCandidate=node=>node.matches(copySelector)&&!node.closest('pre,code,nav,aside,header,[role="dialog"],[role="menu"]')&&(node.matches(explicitCopySelector)||!node.closest(contentSelector+',form,[role="tabpanel"]'));
 // An editable field in a reply (e.g. a textarea in a native form) is not the chat composer.
 // Retain the actual submitted editor; recognize explicit replacements and chat send/stop regions.
 function composerBoundaryEditors(root,strict=true){
  const fields=[...(root.matches?.(editable)&&visible(root)?[root]:[]),...visibleMatches(root,editable)];
  if(!fields.length)return fields;
  const known=active?.promptEditor?.isConnected?active.promptEditor:composer();
  return fields.filter(field=>{
   if(field===known||field.closest(explicitComposer+',[data-testid="composer"],[data-testid="chat-composer"],[data-type="unified-composer"]'))return true;
   const region=field.closest(composerRegion);
   if(region&&visibleMatches(region,sendSelector+','+stopSelector).length)return true;
   // Without a known composer, retain the conservative boundary rather than reading unrelated drafts.
   return strict&&!known;
  });
 }
 const editActionSelector='button[aria-label="Edit message"],button[aria-label="Edit prompt"],button[title="Edit message"],button[data-testid="edit-message-button"]';
 const replyActionSelector='button[aria-label="Copy response"],button[title="Copy response"],button[data-testid="copy-turn-action-button"],button[data-testid="copy-response-button"],button[aria-label="Good response"],button[aria-label="Bad response"]';
 const normalized=value=>String(value??'').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/\s+/g,' ').trim();
 // Report only a small vocabulary of public, rendered service statuses.
 // Never inspect expandable panels, hidden text, or invoke native controls.
 const publicStatusLabels=new Map([
  ['searching the web','Searching the web'],['browsing the web','Browsing the web'],
  ['running code','Running code'],['analyzing data','Analyzing data'],
  ['reading files','Reading files'],['creating image','Creating image'],['generating image','Generating image'],
  ['working','Working'],['thinking','Thinking'],['analyzing','Analyzing'],['reasoning','Reasoning'],['used github and searched the web','Used GitHub and searched the web']
 ]);
 function knownPublicActivity(label){
  const key=normalized(label).replace(/[.…]+$/,'').toLowerCase();
  const elapsed=key.match(/^worked for (\d{1,4})(s|m)(?:$|\s)/);
  const websiteCount=key.match(/^(?:searched|visited|opened|searching) (\d{1,4}) websites?(?:$|\s)/);
  const exact=publicStatusLabels.get(key);
  return exact||(elapsed?'Worked for '+elapsed[1]+elapsed[2]:websiteCount?(key.startsWith('searching ')?'Searching ':'Searched ')+websiteCount[1]+' websites':
   /^inspecting pull request \d{1,9} commit history(?:$|\s)/.test(key)?'Inspecting pull request commit history':'');
 }
 function publicToolSummary(value){
  const label=normalized(value);
  return knownPublicActivity(label)||(label.length<=180&&/^(?:inspect(?:ing|ed)|fetch(?:ing|ed)|review(?:ing|ed)|search(?:ing|ed)|read(?:ing)?|retriev(?:ing|ed)|list(?:ing|ed)|check(?:ing|ed)|summariz(?:ing|ed)|quer(?:ying|ied))\b/i.test(label)&&/\b(?:repository|repositories|pull request|github|supabase|browser tabs?|websites?|files?|commit|database|security issues?)\b/i.test(label)?label:'');
 }
 // Only use this broader vocabulary on a native public tool header/status.
 // Do not infer activity from arbitrary response text or expanded content.
 function liveToolHeaderLabel(node){
  const lines=String(node.innerText||'').split(/\n+/).map(normalized).filter(Boolean);
  const label=[...new Set(lines)].join(' ');
  return publicToolSummary(label)||(label.length<=180&&/^(?:search(?:ing|ed)?|brows(?:ing|ed)|research(?:ing|ed)|find(?:ing)?|look(?:ing)? up|open(?:ing|ed)|visit(?:ing|ed)|fetch(?:ing|ed)|retriev(?:ing|ed)|inspect(?:ing|ed)|review(?:ing|ed)|read(?:ing)?|learn(?:ing)?|check(?:ing|ed)|list(?:ing|ed)|run(?:ning)?|us(?:ing|ed)|quer(?:ying|ied)|compar(?:ing|ed)|load(?:ing|ed)|analyz(?:ing|ed)|work(?:ing|ed))\b/i.test(label)?label:'');
 }
 const publicActivityControlSelector='button,[role="button"]';
 const activityDisclosureSelector='summary,[aria-expanded],[aria-controls],[data-state][tabindex]';
 function isActivityDisclosure(node){
  if(!node?.matches?.('button,[role="button"],summary,[aria-expanded],[aria-controls],[data-state][tabindex]'))return false;
  if(node.matches('summary,[aria-expanded],[aria-controls],[data-state][tabindex]'))return true;
  const label=normalized(node.innerText||node.textContent);
  if(knownPublicActivity(label)||knownPublicActivity(node.getAttribute('aria-label')))return true;
  // The completed tool-history header is a plain button without ARIA
  // disclosure metadata or a stable wrapper class. Match its observed
  // semantic label instead of relying on a class that the page never adds.
  return Boolean(node.matches('button,[role="button"]')&&
   /^searched the web(?:,| and ) used\b/i.test(label));
 }
 function publicActivityCandidates(){
  
  const root=document.body;
  if(!root)return [];
  const excludedRegion='form,nav,aside,header,footer,[role="navigation"],[role="toolbar"],[role="dialog"],[role="menu"],[hidden],.sr-only,[contenteditable="true"],textarea';
  const candidates=[],seen=new Set();
  // ChatGPT renders the activity label inside a button, but the disclosure
  // affordance may be a nested/sibling control and the button may omit
  // aria-expanded. Anchor on the exact allowlisted label, then retain only its
  // nearest visible interactive ancestor. Never enumerate generic action buttons.
  // Native controls are sparse even when a long answer adds hundreds of
  // ordinary DOM nodes. Scan the controls themselves without a trailing-node
  // cutoff; keep the bounded leaf fallback for animated/nested labels.
  const nativeControls=[...root.querySelectorAll(publicActivityControlSelector)];
  const recentLeaves=[...root.querySelectorAll('[role="status"],span,div')].slice(-300);
  for(const leaf of [...nativeControls,...recentLeaves]){
   if(!visible(leaf)||leaf.closest(excludedRegion)||leaf.querySelector('button,[role="button"]'))continue;
   const label=knownPublicActivity(leaf.innerText||leaf.textContent)||(leaf.matches(publicActivityControlSelector)?knownPublicActivity(leaf.getAttribute('aria-label')):'');
   if(!label)continue;
   const node=leaf.closest(publicActivityControlSelector);
   if(!node&&leaf.closest(contentSelector))continue;
   if(!node||seen.has(node)||!visible(node)||node.closest(excludedRegion))continue;
   const nodeLabel=knownPublicActivity(node.innerText||node.textContent)||knownPublicActivity(node.getAttribute('aria-label'));
   if(nodeLabel!==label&&!normalized(node.innerText||node.textContent).toLowerCase().startsWith(normalized(label).toLowerCase()))continue;
   seen.add(node);
   let id=activityControlIds.get(node);if(!id){id='activity-'+(++activityControlSequence);activityControlIds.set(node,id);}
   activityControlById.set(id,node);activityControlLabelsById.set(id,normalized(node.innerText||node.textContent).slice(0,500));candidates.push({node,label,control:true,id});
  }
  // Some layouts expose the status itself as a non-button role=status. Keep
  // reporting it for diagnostics, but never make it remotely clickable.
  for(const node of [...root.querySelectorAll('[role="status"]')].slice(-60)){
   if(!visible(node)||node.closest(excludedRegion)||node.closest(contentSelector))continue;
   const label=knownPublicActivity(node.innerText||node.textContent)||liveToolHeaderLabel(node);
   if(!label||candidates.some(item=>item.node===node))continue;
   candidates.push({node,label,control:false,id:''});
  }
  // The actual live tool header can be a plain span/div instead of a
  // disclosure. Search the sparse native tool groups directly, not the last
  // N ordinary response nodes and not the completed-history serializer.
  for(const group of root.querySelectorAll('.chatgpt-dil-tool-group')){
   const headers=[...group.querySelectorAll('[role="status"],[class*="group/activity-header"]')];
   // Some integrations render a single public title without either marker.
   if(!headers.length&&!group.querySelector('button,[role="button"],a[href]'))headers.push(group);
   for(const node of headers){
    if(!visible(node)||node.closest(excludedRegion)||node.closest(contentSelector)||node.querySelector(publicActivityControlSelector))continue;
    const label=liveToolHeaderLabel(node);
    if(!label||candidates.some(item=>item.node===node||item.label===label&&(item.node.contains(node)||node.contains(item.node))))continue;
    const control=node.closest(publicActivityControlSelector);
    if(control){
     if(!visible(control)||seen.has(control))continue;
     // A generic tool header is clickable only with actual disclosure metadata.
     if(control.getAttribute('aria-expanded')!==null||control.getAttribute('aria-controls')||control.getAttribute('data-state')==='open'||control.getAttribute('data-state')==='closed'){
      let id=activityControlIds.get(control);if(!id){id='activity-'+(++activityControlSequence);activityControlIds.set(control,id);}
      seen.add(control);activityControlById.set(id,control);activityControlLabelsById.set(id,label);candidates.push({node:control,label,control:true,id});continue;
     }
    }
    candidates.push({node,label,control:false,id:''});
   }
  }
  return candidates;
 }
 function publicActivityStatus(promptNode,beforeActivity){
  if(!visible(promptNode))return;
  const headers=[],statuses=[],priorLabels=new Set(beforeActivity.values());
  const conversationRoot=promptNode.closest('main,[role="main"]');
  for(const candidate of publicActivityCandidates()){
   const {node,label,control}=candidate;
   if(node.contains(promptNode)||promptNode.contains(node)||beforeActivity.has(node))continue;
   // The unmarked website layout may have no main element. A freshly mounted
   // native control following the exact prompt remains current even if its
   // label was also used in a prior turn. Prior DOM nodes are excluded above.
   if(!(promptNode.compareDocumentPosition(node)&4)&&(conversationRoot?.contains(node)||priorLabels.has(label)))continue;
   (control?headers:statuses).push(candidate);
  }
  const matches=headers.length?headers:statuses;
  if(!headers.length&&statuses.length>1){
   const toolStatuses=statuses.filter(item=>item.node.closest('.chatgpt-dil-tool-group'));
   if(toolStatuses.length)return toolStatuses.at(-1);
  }
  if(matches.length===1)return matches[0];
  if(matches.length>1){
   const ranked=matches.map(candidate=>{
    const region=findActivityRegion(candidate.node,candidate.label);
    const nested=matches.filter(other=>other!==candidate&&candidate.node.contains(other.node)).length;
    const size=region?normalized(region.innerText||region.textContent).length:0;
    const outer=/^Worked for \d{1,4}[sm]$/.test(candidate.label)?100000:0;
    return {candidate,score:outer+nested*10000+size};
   }).sort((a,b)=>b.score-a.score);
   if(ranked[0].score>ranked[1].score)return ranked[0].candidate;
  }
  return undefined;
 }

 function findActivityRegion(node,label){
  const excluded='form,nav,aside,header,footer,[role="navigation"],[role="toolbar"],[role="dialog"],[role="menu"],[hidden],.sr-only,[contenteditable="true"],textarea';
  const assistantBoundary='h4,h5,h6,[role="heading"]';
  if(node&&isActivityDisclosure(node)){
   if(node.getAttribute('aria-expanded')==='false'||node.getAttribute('data-state')==='closed')return node;
   // Observed tool rows keep the native button and its panel in the same
   // immediate wrapper, including when that panel is empty or unmounted.
   // Never climb to the conversation just because the row is collapsed.
   if(node.closest('.chatgpt-dil-tool-group')&&node.parentElement&&visible(node.parentElement))return node.parentElement;
  }
  // Pick the smallest wrapper that contains this disclosure and its sibling
  // activity panel. Counting arbitrary message action buttons made this climb
  // to the whole turn, mixing activity, prompt and answer into one raw block.
  for(let region=node?.parentElement,depth=0;region&&depth<9;region=region.parentElement,depth++){
   if(region.matches('main,[role="main"],body'))break;
   if(!visible(region)||region.closest(excluded))continue;
   if([...region.querySelectorAll(assistantBoundary)].some(item=>/^(chatgpt said|assistant|assistant response):?$/i.test(normalized(item.textContent||item.innerText))))continue;
   const text=normalized(region.innerText||region.textContent);
   if(text.length>50000)continue;
   const branch=[...region.children].find(child=>child===node||child.contains(node));
   if(!branch)continue;
   const siblings=[...region.children].filter(child=>child!==branch&&visible(child)&&!child.matches(excluded));
   if(siblings.some(child=>normalized(child.innerText||child.textContent).length>0))return region;
  }
  // Some activity controls have no sibling panel until expanded. Keep the
  // narrowest small wrapper rather than falling back to the assistant turn.
  let region=node;
  for(let depth=0;region&&depth<4;depth++,region=region.parentElement){
   if(region.matches('main,[role="main"],body'))break;
   if(!visible(region)||region.closest(excluded))continue;
   if([...region.querySelectorAll(assistantBoundary)].some(item=>/^(chatgpt said|assistant|assistant response):?$/i.test(normalized(item.textContent||item.innerText))))continue;
   const text=normalized(region.innerText||region.textContent);
   if(text.length>label.length+2&&text.length<=50000)return region;
  }
  if(visible(node)&&isActivityDisclosure(node))return node;
 }
 function nativeActivityExpansion(node,panels=[]){
  const aria=node.getAttribute('aria-expanded'),state=node.getAttribute('data-state');
  if(aria==='true'||aria==='false')return aria==='true';
  if(state==='open'||state==='closed')return state==='open';
  if(node.tagName==='DETAILS')return Boolean(node.open);
  if(node.tagName==='SUMMARY'&&node.parentElement?.tagName==='DETAILS')return Boolean(node.parentElement.open);
  return panels.length>0;
 }
 function serializeActivityTree(root,activityAnchor){
   // The discovery/control path is unchanged. Bound only serialization:
   // a shared turn wrapper can gain prompt and reply rows while it is live.
   if(!root)return null;
   const controlSelector='button,[role="button"],summary,[aria-expanded],[aria-controls]';
   const anchor=activityAnchor&&root.contains(activityAnchor)?activityAnchor:
    [root,...root.querySelectorAll(controlSelector)].find(node=>visible(node)&&isActivityDisclosure(node)&&Boolean(knownPublicActivity(node.innerText||node.textContent)));
   if(!anchor)return null;
   const begins=(node,pattern)=>pattern.test(normalized(node.innerText))||pattern.test(normalized(node.textContent));
   const after=(left,right)=>left!==right&&!left.contains?.(right)&&!right.contains?.(left)&&Boolean(left.compareDocumentPosition?.(right)&4);
   const answerPrefix=/^(chatgpt said|assistant response)\s*:/i,promptPrefix=/^(you said|your message)\s*:/i;
   const headingSelector='h4,h5,h6,[role="heading"]';
   const answerBoundary=[...root.querySelectorAll(headingSelector+',div,article,section')].find(node=>after(anchor,node)&&
    (begins(node,answerPrefix)||node.matches(headingSelector)&&/^(chatgpt said|assistant response):?$/i.test(normalized(node.textContent||node.innerText))));
   const excludedMessage=node=>{
    const element=node.nodeType===3?node.parentElement:node;
    if(!element)return false;
    if(element!==root&&!element.contains(anchor)&&begins(element,promptPrefix))return true;
    if(!answerBoundary)return false;
    // Do not discard an ancestor also containing activity. Descend into it
    // and stop at the heading or the following answer branches instead.
    if(element===answerBoundary||answerBoundary.contains(element))return true;
    return after(answerBoundary,node.nodeType===3&&node.compareDocumentPosition?node:element);
   };
   let count=0;const excluded='form,nav,aside,header,footer,[role="navigation"],[role="toolbar"],[role="dialog"],[role="menu"],[hidden],.sr-only,[contenteditable="true"],textarea';
   const disclosureSelector=activityDisclosureSelector,consumedPanels=new WeakSet();
   const rendered=node=>{
    if(!node?.isConnected||node.closest('[inert],[aria-hidden="true"],[hidden]'))return false;
    for(let current=node;current;current=current.parentElement){
     const style=getComputedStyle(current);
     if(style.display==='none'||style.visibility==='hidden'||style.visibility==='collapse')return false;
     // A display:contents wrapper has no box, but its children can be visible.
     if(current===node&&style.display!=='contents'&&[...current.getClientRects()].every(rect=>rect.width===0||rect.height===0))return false;
     if(current===root)break;
    }
    return true;
   };
   const panelHasContent=node=>rendered(node)&&!node.matches(excluded)&&!excludedMessage(node)&&Boolean(normalized(node.innerText));
   // ChatGPT's disclosure button and its revealed panel are often sibling
   // branches, not descendants of the button and not connected by aria-controls.
   // Associate only the nearest wrapper containing exactly one disclosure,
   // so nested activity stays nested and unrelated turn text stays outside.
   function controlledPanels(control){
    const targetId=control.getAttribute('aria-controls');
    if(targetId){const target=document.getElementById(targetId);if(target&&root.contains(target)&&rendered(target)&&!excludedMessage(target))return [target];}
    for(let parent=control.parentElement,depth=0;parent&&root.contains(parent)&&depth<7;parent=parent.parentElement,depth++){
     const branches=[...parent.children],index=branches.findIndex(branch=>branch===control||branch.contains(control));
     if(index<0)continue;
     // The native header row contains an empty spacer. It is not the
     // disclosed panel: continue to the next ancestor until an actual visible
     // activity branch is found, stopping at the separate assistant answer.
     const following=[];
     for(const branch of branches.slice(index+1)){
      if(excludedMessage(branch))break;
      if(panelHasContent(branch))following.push(branch);
     }
     if(!following.length)continue;
     // A panel can itself contain nested disclosure controls. Counting every
     // descendant button made the old "exactly one control" test reject that
     // panel and flatten all of its contents beside the parent row.
     const findDisclosure=branch=>isActivityDisclosure(branch)?branch:[...branch.querySelectorAll('button,[role="button"],summary,[aria-expanded],[aria-controls],[data-state][tabindex]')].find(isActivityDisclosure);
     const first=following[0],firstControl=findDisclosure(first);
     if(firstControl&&normalized(first.innerText||first.textContent)===normalized(firstControl.innerText||firstControl.textContent))continue;
     const panels=[];
     for(const branch of following){
      const nextControl=findDisclosure(branch);
      if(nextControl&&normalized(branch.innerText||branch.textContent)===normalized(nextControl.innerText||nextControl.textContent))break;
      panels.push(branch);
     }
     if(panels.length)return panels;
    }
    return [];
   }
   function elapsedRows(control){
    if(!answerBoundary||control.getAttribute('aria-expanded')!=='true'||!/^Worked for \d{1,4}[sm]$/.test(knownPublicActivity(control.innerText)))return [];
    for(let parent=control.parentElement,depth=0;parent&&root.contains(parent)&&depth<7;parent=parent.parentElement,depth++){
     const branches=[...parent.children],index=branches.findIndex(branch=>branch===control||branch.contains(control)),header=branches[index];
     if(!header||typeof header.className!=='string'||!header.className.trim())continue;
     const rows=[];
     for(const row of branches.slice(index+1)){
      if(excludedMessage(row))break;
      if(row.className!==header.className)continue;
      const label=publicToolSummary(row.innerText);
      if(!label||!row.isConnected||[...row.getClientRects()].every(rect=>rect.width===0||rect.height===0)||getComputedStyle(row).visibility==='hidden'||getComputedStyle(row).display==='none')continue;
      rows.push({row,label});
     }
     if(rows.length)return rows;
    }
    return [];
   }
   // Some completed search panels expose their visible source-chip labels via
   // innerText even when their deeply wrapped chip nodes are not serializable.
   // Read only the associated native website panel, never the outer turn.
   function websitePanelLabels(control,panel,label){
    if(!/^(?:Searching|Searched) \d+ websites?$/.test(label)||excludedMessage(panel)||!rendered(panel))return [];
    const group=control.closest('.chatgpt-dil-tool-group');
    if(!control.parentElement?.contains(panel)&&!group?.contains(panel))return [];
    const text=normalized(panel.innerText);
    if(!text)return [];
    const hosts=[...text.matchAll(/(?:^|\s)((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63})(?=\s|$)/gi)].map(match=>match[1]);
    const result=[...new Set(hosts)].slice(0,100).map(host=>({kind:'text',label:host}));
    const more=text.match(/(?:^|\s)(\d{1,4} more)$/i);
    if(result.length&&more)result.push({kind:'text',label:more[1]});
    return result;
   }
   function walk(node,depth){
    if(!node||depth>16||count>=480||consumedPanels.has(node)||excludedMessage(node))return null;
    if(node.nodeType===3){const value=(node.nodeValue||'').replace(/\s+/g,' ').trim();if(!value)return null;count++;return {kind:'text',label:value.slice(0,2000)};}
    if(node.nodeType!==1||!rendered(node)||node.matches(excluded))return null;
    const element=node;
    // Message boundaries are applied recursively rather than dropping an
    // entire wrapper which also contains legitimate activity. never serialize that answer as part of activity.
    const control=isActivityDisclosure(element),anchor=element.matches('a[href]');
    if(control){
     const label=(element===activityAnchor&&element.closest('.chatgpt-dil-tool-group')?liveToolHeaderLabel(element):'')||(knownPublicActivity(element.innerText||element.textContent)||knownPublicActivity(element.getAttribute('aria-label'))||normalized(element.innerText||element.textContent)).slice(0,500);if(!label)return null;
     let id=activityControlIds.get(element);if(!id){id='activity-'+(++activityControlSequence);activityControlIds.set(element,id);}activityControlById.set(id,element);activityControlLabelsById.set(id,label);activityControlRootsById.set(id,root);count++;
     const nativeRows=elapsedRows(element);
     const panels=nativeRows.length?nativeRows.map(entry=>entry.row):controlledPanels(element);
     const expanded=nativeActivityExpansion(element,panels);
     const children=[];
     if(expanded){for(const panel of panels){
      const content=walk(panel,depth+1);
      if(content){if(content.kind==='group')children.push(...content.children);else children.push(content);}
      else{const entry=nativeRows.find(item=>item.row===panel);if(entry)children.push({kind:'text',label:entry.label});}
      // Do not infer sources from the header or previous snapshots. Fill only
      // labels actually displayed in this local, expanded native panel.
      const sources=websitePanelLabels(element,panel,label);
      const current=JSON.stringify(children).toLowerCase();
      for(const source of sources)if(!current.includes(source.label.toLowerCase()))children.push(source);
     }}
     for(const panel of panels)consumedPanels.add(panel);
     return {kind:'control',id,label,expanded,children};
    }
    if(anchor){const label=normalized(element.innerText||element.textContent).slice(0,2000);if(label){count++;let host='';try{host=new URL(element.href).hostname.replace(/^www\./,'');}catch{}return {kind:'link',label,host};}}
    const children=[...element.childNodes].map(child=>walk(child,depth+1)).filter(Boolean);
    // Never restore a filtered subtree through aggregate innerText/textContent.
    if(!children.length)return null;
    if(children.length===1)return children[0];
    count++;return {kind:'group',label:'',children};
   }
   return walk(root,0);
  }
  function explicitRole(node){
  for(const attr of roleAttrs){
   const value=node.getAttribute(attr);
   if(value==='user'||value==='human')return 'user';
   if(value==='assistant'||value==='model')return 'assistant';
  }
  const testId=node.getAttribute('data-testid');
  if(['user-message','chat-message-user','message-user','conversation-user-message'].includes(testId))return 'user';
  if(['assistant-message','chat-message-assistant','message-assistant','conversation-assistant-message'].includes(testId))return 'assistant';
 }
 // Screen-reader headings can include a second display name after the
 // spoken label. Only accept that same author, never arbitrary trailing prose.
 function headingRole(value){
  const label=normalized(value);
  if(/^you said(?:\s*:\s*(?:you)?)?$/i.test(label))return 'user';
  if(/^chatgpt said(?:\s*:\s*(?:chatgpt)?)?$/i.test(label))return 'assistant';
 }
 function turnRole(node){
  const direct=explicitRole(node);if(direct)return direct;
  const roles=unique([...node.querySelectorAll(turnSelector)].map(explicitRole).filter(Boolean));
  if(roles.length===1)return roles[0];
  if(roles.length>1)return;
  const heading=node.querySelector('h4,h5,h6,[role="heading"]');
  const label=normalized(node.getAttribute('aria-label')||heading?.textContent||heading?.innerText);
  const author=headingRole(label);if(author)return author;
  if(/^(you|user|your message):?$/i.test(label))return 'user';
  if(/^(chatgpt|assistant|assistant response):?$/i.test(label))return 'assistant';
  if(node.querySelector('button[aria-label="Edit message"],button[data-testid="edit-message-button"]'))return 'user';
  if(node.querySelector('button[aria-label="Copy response"],button[data-testid="copy-turn-action-button"],button[aria-label="Good response"],button[aria-label="Bad response"]'))return 'assistant';
 }
 function turnContent(node,role,history=false){
  const inner=[...node.querySelectorAll(turnSelector)].find(n=>explicitRole(n)===role);
  const scope=inner||node;
  // A role marker can belong to just the first fragment; preserve sibling
  // rendered output within the same recognized historical assistant turn.
  if(history&&role==='assistant'&&inner&&node!==inner&&
   [...node.querySelectorAll(contentSelector+',img,audio,video,iframe,'+responseWidgetSelector)].some(part=>!inner.contains(part)&&!part.contains(inner)&&layoutVisible(part)&&(!part.matches(responseWidgetSelector)||!nativeReplyChrome(part))))return node;
  const body=scope.querySelector(contentSelector);
  if(role==='assistant'&&body&&[...scope.querySelectorAll('img,audio,video,iframe')].some(media=>!body.contains(media)&&visible(media)))return scope;
  if(history&&role==='assistant'&&body){
   // A rich author-owned turn can interleave markdown and native widgets.
   const outside=part=>!body.contains(part)&&!part.contains(body)&&layoutVisible(part);
   if([...scope.querySelectorAll(contentSelector+',img,audio,video,iframe,'+responseWidgetSelector)].some(part=>outside(part)&&(!part.matches(responseWidgetSelector)||!nativeReplyChrome(part))))return scope;
  }
  return body||scope;
 }
 function turnText(record,role){
  let value=role==='assistant'?replyContentText(record.content):textOf(record.content);
  return value.replace(role==='user'?/^(you said|your message):\s*/i:/^(chatgpt said|assistant response):\s*/i,'').trim();
 }
 function readTurns(prompt,history=false){
  const nodes=[...document.querySelectorAll(turnSelector)].filter(history?layoutVisible:visible);
  const records=[],selected=new Set();
  for(const node of nodes){
   let parent=node.parentElement;let nested=false;
   while(parent){if(selected.has(parent)){nested=true;break;}parent=parent.parentElement;}
   if(nested)continue;
   let role=turnRole(node);
   // Only an actual turn container with the complete matching prompt may
   // stand in for a missing author marker. Snapshot these before submission too.
   if(!role&&prompt&&node.matches(actionWrapperSelector)&&normalized(textOf(node.querySelector(contentSelector)||node))===normalized(prompt))role='user';
   if(!role)continue;
   // Nested role markers belong to their outer turn, if recognized.
   const content=turnContent(node,role,history);
   const id=content.getAttribute('data-message-id')||node.getAttribute('data-message-id')||node.getAttribute('data-turn-id')||node.getAttribute('data-testid')?.match(/^conversation-turn-.+/)?.[0];
   // In real DOM nested nodes are represented by their established outer turn.
   selected.add(node);records.push({node,content,role,id});
  }
  // Some layouts omit turn attributes entirely. A message-level Edit or
  // response action paired with a single message body supplies an independent
  // structural signal. Never fall back to a random last text block.
  for(const [selector,role] of [[editActionSelector,'user'],[replyActionSelector,'assistant']]){
   for(const action of (history?visibleMatches(document,selector):visibleMatches(document,selector).slice(-12))){
    let scope=action.parentElement;
    for(let depth=0;scope&&depth<8;depth++,scope=scope.parentElement){
     if(scope.matches('main,body,html,[role="main"],nav,aside')||(history&&role==='assistant'?composerBoundaryEditors(scope,false).length:scope.querySelector(editable)))break;
     if(records.some(r=>r.node.contains?.(scope)||scope.contains?.(r.node)))break;
     const bodies=visibleMatches(scope,contentSelector).filter(body=>!body.contains?.(action));
     if(history&&role==='assistant'){
      // A response toolbar can own multiple visible content regions, including
      // native forms. Never climb across a distinct user boundary.
      if(visibleMatches(scope,editActionSelector).length||visibleMatches(scope,roleSelector).some(node=>explicitRole(node)==='user'))break;
      if(!bodies.length)continue;
      if(bodies.some(body=>!(body.compareDocumentPosition(action)&4)))break;
      const content=turnContent(scope,role,true);
      records.push({node:scope,content,role,id:content.getAttribute('data-message-id')||scope.getAttribute('data-turn-id'),action});
      break;
     }
     if(bodies.length>1)break;
     if(bodies.length!==1)continue;
     const content=bodies[0];
     records.push({node:scope,content,role,id:content.getAttribute('data-message-id')||scope.getAttribute('data-turn-id'),action});
     break;
    }
   }
  }
  if(records.some(r=>r.action))records.sort((a,b)=>a.node===b.node?0:(a.node.compareDocumentPosition(b.node)&4)?-1:1);
  return records;
 }
 function matchesPrompt(record,prompt,attachments=[]){
  const expected=normalized(prompt),actual=normalized(turnText(record,'user'));
  if(!expected){
    if(!attachments.length)return false;
    const names=attachments.every(file=>[record.node,...record.node.querySelectorAll('[title],[aria-label],[alt]')].some(node=>normalized([textOf(node),node.getAttribute('title'),node.getAttribute('aria-label'),node.getAttribute('alt')].filter(Boolean).join(' ')).includes(normalized(file.name))));
    return names||(!actual&&attachments.every(file=>(file.type||file.data||'').match(/^(?:data:)?image\//i))&&visibleMatches(record.node,'img').length>=attachments.length);
   }
   if(actual===expected||attachments.length&&actual.includes(expected))return true;
  // Some turn wrappers include a heading/edit toolbar, but a message-content
  // descendant can still independently match the full rendered prompt.
  return [...record.content.querySelectorAll('p,div,span')].some(node=>
   visible(node)&&normalized(textOf(node))===expected);
 }
 function completedCopy(record){
  const {node,content}=record;
  const wrapper=record.action?node:node.closest(actionWrapperSelector)||node;
  // Exact response-level actions are safe even when the response is nested.
  const explicit='button[data-testid="copy-turn-action-button"],button[data-testid="copy-response-button"],button[aria-label="Copy response"],button[aria-label="Copy message"],button[title="Copy response"]';
  const exact=visibleMatches(wrapper,explicit);
  if(exact.length||visibleMatches(wrapper,directRetrySelector).some(button=>!button.closest(contentSelector))||visibleMatches(wrapper,'button[aria-label="Good response"],button[aria-label="Bad response"],button[data-testid="good-response-turn-action-button"],button[data-testid="bad-response-turn-action-button"]').length)return true;
  // A generic copy button inside the message may belong to a code block.
  return visibleMatches(wrapper,'button[aria-label="Copy"]').some(button=>!button.closest('pre,code')&&(!content.contains?.(button)||button.closest('[data-testid="turn-actions"],[data-testid="response-actions"]')));
 }
 function turnDiagnostics(prompt,turns=readTurns(prompt)){
  const users=turns.filter(r=>r.role==='user');
  return 'user: '+users.length+', matching: '+users.filter(r=>matchesPrompt(r,prompt)).length+', assistant: '+turns.filter(r=>r.role==='assistant').length+', containers: '+visibleMatches(document,wrapperSelector).length+', copy: '+visibleMatches(document,copySelector).length+', edit: '+visibleMatches(document,editActionSelector).length;
 }

 // Fallback for an unmarked conversation: correlate the new exact prompt leaf
 // and the prompt's own message action. Do not copy the page, use the
 // clipboard, or guess from an arbitrary last text block.
 const nonMessage='nav,aside,header,footer,[role="navigation"],[role="dialog"],[role="menu"],button,pre,code,'+editable;
 function plainPromptLeaves(prompt,scope){
  const expected=normalized(prompt),root=scope||document.body;
  if(!root||!expected)return [];
  const walker=document.createTreeWalker(root,4),matches=new Set();
  for(let i=0,text;i<15000&&(text=walker.nextNode());i++){
   const fragment=normalized(text.nodeValue);
   if(!fragment||!expected.startsWith(fragment))continue;
   for(let node=text.parentElement,depth=0;node&&node!==root&&depth<7;node=node.parentElement,depth++){
    if(node.matches('main,[role="main"]')||node.closest(nonMessage))break;
    if(matches.has(node))break;
    if(visible(node)&&normalized(textOf(node))===expected){matches.add(node);break;}
   }
  }
  return [...matches].filter(node=>![...matches].some(other=>other!==node&&node.contains(other)));
 }

 // Extract the visible message body without throwing away an entire content
 // branch merely because it contains code-block Copy or other inline controls.
 // Preserve direct DOM text nodes, which can occur alongside an action toolbar.
 const chromeOnly='nav,aside,header,footer,[role="navigation"],[role="dialog"],[role="menu"],[role="toolbar"],[role="tooltip"],[role="status"],button,[role="button"],'+editable;
 const assistantActionSelector=replyActionSelector+',button[aria-label="Like"],button[aria-label="Dislike"],button[aria-label="Thumbs up"],button[aria-label="Thumbs down"],button[aria-label="Read aloud"],button[aria-label="Regenerate response"],button[aria-label="Try again"],button[aria-label="Good answer"],button[aria-label="Bad answer"]';
 // Generic actions in a native response toolbar are not reply widgets.
 function nativeReplyChrome(node){
  if(nativeTurnToolbar(node))return true;
  if(node.matches('button[aria-label="Share prompt"]')&&!node.closest(contentSelector+',form,[role="group"],[role="tabpanel"]'))return true;
  if(node.matches(assistantActionSelector+','+explicitCopySelector+','+editActionSelector))return true;
  if(node.matches(directRetrySelector+',button[aria-label="Share"]')&&!node.closest(contentSelector+',form,[role="group"],[role="tabpanel"]'))return true;
  if(node.closest('[role="toolbar"],[data-testid="turn-actions"],[data-testid="response-actions"]'))return true;
  const parent=node.parentElement;
  return Boolean(parent&&node.matches('button[aria-label="Copy"],button[aria-label="More actions"],button[aria-label="More"]')&&!node.closest(contentSelector+',form,[role="group"],[role="tabpanel"]')&&!parent.querySelector(contentSelector)&&parent.querySelector(assistantActionSelector));
 }
 const layoutVisible=node=>visible(node)||Boolean(node?.isConnected&&!node.closest('[inert],[aria-hidden="true"]')&&getComputedStyle(node).visibility!=='hidden'&&getComputedStyle(node).display==='contents');
 // Serialize the selected response's semantic DOM, not the entire page.
 // Block boundaries and inline whitespace are handled independently; code
 // whitespace stays untouched. Plain layouts retain the existing fallback.
 const citationSelector='[data-testid="webpage-citation"],[data-testid="citation-link"],[data-citation]';
 const mathSelector='.katex-display,.katex,math';
 const popupWidgetSelector='span[role="button"][type="button"][aria-haspopup="dialog"][aria-expanded][data-state]';
 const inputWidgetSelector='textarea,input:not([type]),input[type="text"],input[type="search"],input[type="number"],input[type="password"],input[type="email"],input[type="url"],input[type="tel"],input[type="date"],input[type="time"],input[type="datetime-local"],input[type="month"],input[type="week"]';
 const actionWidgetSelector='button,[role="button"],[role="tab"],summary,input[type="button"],input[type="submit"],input[type="reset"]';
 const responseWidgetSelector=inputWidgetSelector+','+actionWidgetSelector+','+popupWidgetSelector+',input[type="checkbox"],input[type="radio"],input[type="range"],select,button[aria-haspopup="listbox"],[role="checkbox"],[role="radio"],[role="switch"],[role="slider"],[role="combobox"]';
 // Synchronous scope, set only while serializing an already correlated reply branch.
 let responseWidgetScope;
 function replyContentText(node){
  const previous=responseWidgetScope;
  if(node.nodeType===11&&node.host){
   responseWidgetScope=node;
   try{return [...node.childNodes].map(markdown).filter(Boolean).join('\n\n');}finally{responseWidgetScope=previous;}
  }
  responseWidgetScope=node.nodeType===1?node:undefined;
  try{return contentText(node);}finally{responseWidgetScope=previous;}
 }
 const responseWidgetIds=new WeakMap();let responseWidgetSequence=0;
 const capturedWidgets=new Map(),liveWidgets=new Map();let widgetActionRunning=false;
 const widgetIdPattern=/^widget-[a-z0-9-]{1,100}$/;
 function disabledWidget(node){
  return node.disabled===true||Boolean(node.closest('[disabled],[aria-disabled="true"],[data-disabled],[inert]'))||
   node.matches('[role="slider"]')&&node.tagName!=='INPUT'&&(node.getAttribute('tabindex')===null||Number(node.getAttribute('tabindex'))<0);
 }
 // Keep only structural public identities and the exact correlated reply
 // boundary. A rerender can replace a thumb/button or the whole body.
 function widgetIdentity(state){
  return JSON.stringify([state.kind,state.label,['choice','action','input'].includes(state.kind)?state.variant:state.kind==='slider'?[state.min,state.max]:null]);
 }
 function scopedWidgets(root){
  if(!root?.isConnected||!layoutVisible(root.nodeType===11?root.host:root))return [];
  const previous=responseWidgetScope;responseWidgetScope=root;
  try{
   return [ ...(root.matches?.(responseWidgetSelector)?[root]:[]),...root.querySelectorAll(responseWidgetSelector)]
    .flatMap(node=>{const state=responseWidget(node,false);return state?[{node,state,key:widgetIdentity(state)}]:[];});
  }finally{responseWidgetScope=previous;}
 }
 function replyWidgetAnchor(root){
  const anchors=[];let node=root,path=[];
  for(let depth=0;depth<4&&node?.parentElement;depth++){
   const parent=node.parentElement;
   if(parent.matches('html,body,main,[role="main"],nav,aside,header,footer'))break;
   const index=[...parent.children].indexOf(node);if(index<0)break;
   path=[index,...path];anchors.push({parent,path:[...path],tag:root.tagName,
    previous:parent.children[index-1],next:parent.children[index+1],branch:node,count:parent.children.length});
   node=parent;
  }
  return anchors;
 }
 function markerSnapshots(text){
  const snapshots=new Map();
  for(const match of text.matchAll(/<omnium-widget:(widget-[a-z0-9-]+)> "omnium-widget:([^"]+)"/g)){
   try{const state=JSON.parse(decodeURIComponent(match[2]));if(state?.version===1&&state.id===match[1])snapshots.set(match[1],state);}catch{}
  }
  return snapshots;
 }
 function rememberReplyWidgets(job,text,replyRoots=[]){
  const snapshots=markerSnapshots(text);
  // Prefer the final correlated reply roots; an earlier streaming node is
  // never used to bind an ID to some other response with the same label.
  const roots=unique([...replyRoots,...[...capturedWidgets.values()].map(entry=>entry.root)].filter(root=>root?.isConnected));
  const records=roots.map(root=>({root,widgets:scopedWidgets(root),anchors:replyWidgetAnchor(root)}));
  const canonical=records.filter(record=>replyRoots.includes(record.root));
  const ordered=canonical.flatMap(record=>record.widgets.map((widget,index)=>({record,widget,index})));
  const orderedMatch=ordered.length===snapshots.size&&ordered.every((item,i)=>item.widget.key===widgetIdentity([...snapshots.values()][i]));
  let ordinal=0;
  for(const [id,snapshot] of snapshots){
   const captured=capturedWidgets.get(id),fallback=orderedMatch?ordered[ordinal]:undefined;ordinal++;
   // Find exact original DOM identity or the same ID observed in final scope.
   const record=records.find(record=>record.widgets.some(widget=>widget.node===captured?.node||widget.state.id===id))||fallback?.record;
   if(!record)continue;
   let index=record.widgets.findIndex(widget=>widget.node===captured?.node||widget.state.id===id);
   if(index<0&&fallback?.record===record)index=fallback.index;
   if(index<0||record.widgets[index].key!==widgetIdentity(snapshot))continue;
   const widget=record.widgets[index];
   responseWidgetIds.set(widget.node,id);
   liveWidgets.set(id,{node:widget.node,root:record.root,anchors:record.anchors,keys:record.widgets.map(w=>w.key),index,key:widget.key,path:conversation(),jobId:job.id,rebound:0});
  }
  capturedWidgets.clear();
  for(const [id,entry] of liveWidgets)if(entry.path!==conversation())liveWidgets.delete(id);
  while(liveWidgets.size>300)liveWidgets.delete(liveWidgets.keys().next().value);
  return {serialized:snapshots.size,bound:[...snapshots.keys()].filter(id=>liveWidgets.has(id)||remoteWidgets.has(id)).length,registry:liveWidgets.size,roots:records.length,session:responseWidgetSession,bridgeRevision:PAGE_BRIDGE_REVISION};
 }
 function sameWidgetKeys(widgets,keys){return widgets.length===keys.length&&widgets.every((widget,i)=>widget.key===keys[i]);}
 function recoverWidgetRoot(entry){
  if(!sandboxAttached(entry.root))return;
  const frame=visualizationFrames.get(entry.root);
  if(frame&&(!visible(frame)||visualizationFrame(frame)?.body!==entry.root))return;
  if(entry.root?.isConnected)return entry.root;
  for(const anchor of entry.anchors){
   if(!anchor.parent.isConnected)continue;
   // If a sibling recorded at capture is still present, the original
   // branch must remain between those same siblings.
   const slot=anchor.path[0],children=[...anchor.parent.children];
   if(anchor.branch?.isConnected&&children[slot]!==anchor.branch)continue;
   if(!anchor.branch?.isConnected&&!anchor.previous?.isConnected&&!anchor.next?.isConnected&&!(anchor.count===1&&children.length===1))continue;
   if(anchor.previous?.isConnected&&children[slot-1]!==anchor.previous)continue;
   if(anchor.next?.isConnected&&children[slot+1]!==anchor.next)continue;
   let candidate=anchor.parent;
   for(const index of anchor.path){candidate=candidate?.children[index];if(!candidate)break;}
   if(candidate?.tagName===anchor.tag&&sameWidgetKeys(scopedWidgets(candidate),entry.keys))return candidate;
  }
 }
 function liveWidgetState(id,entry){
  if(!entry||entry.path!==conversation())return;
  const root=recoverWidgetRoot(entry);
  if(!root)return;
  if(root===entry.root&&entry.node?.isConnected&&root.contains(entry.node)){
   const previous=responseWidgetScope;responseWidgetScope=root;
   try{const state=responseWidget(entry.node,false);if(state?.id===id){
     const key=widgetIdentity(state);
     if(key===entry.key)return state;
     // A live action may change its own accessible label, e.g. Show → Hide.
     const previous=JSON.parse(entry.key);
     if(['action','input'].includes(state.kind)&&previous[0]===state.kind&&previous[2]===state.variant){entry.key=key;entry.keys[entry.index]=key;return state;}
    }}finally{responseWidgetScope=previous;}
  }
  // Read-only copy fallbacks are transient. A later copy can mount an
  // identically labelled field beside a completely different button.
  if(entry.node?.readOnly&&sandboxOrigin(globalThis.location?.origin))return;
  const widgets=scopedWidgets(root);
  let candidate=widgets.find(widget=>widget.node===entry.node&&widget.key===entry.key);
  if(!candidate){
   // A replacement may be recovered only inside this exact reply body.
   // Preserve ordinal identity when the full sequence is unchanged; do not
   // guess among duplicate labels or scan the entire conversation.
   if(sameWidgetKeys(widgets,entry.keys))candidate=widgets[entry.index];
   else{
    const matches=widgets.filter(widget=>widget.key===entry.key);
    if(matches.length===1&&entry.keys.filter(key=>key===entry.key).length===1)candidate=matches[0];
   }
  }
  if(!candidate||candidate.key!==entry.key)return;
  const otherId=responseWidgetIds.get(candidate.node);
  if(otherId!==id&&liveWidgets.has(otherId))return;
  if(candidate.node!==entry.node||root!==entry.root){entry.rebound++;entry.node=candidate.node;entry.root=root;}
  responseWidgetIds.set(candidate.node,id);
  return {...candidate.state,id};
 }
 function widgetStates(ids){
  return ids.flatMap(id=>{const state=liveWidgetState(id,liveWidgets.get(id));return state?[state]:[];});
 }
 function widgetActionDiagnostic(entry,before,requested,current){
  const node=entry?.node;
  return {id:before?.id,kind:before?.kind,before:before?.kind==='choice'?before.checked:before?.value,requested,
   confirmed:current?.kind==='choice'?current.checked:current?.value,aria:node?.getAttribute('aria-checked')??node?.getAttribute('aria-valuenow'),
   state:node?.getAttribute('data-state'),indicator:node?.querySelector('[data-state]')?.getAttribute('data-state'),connected:!!node?.isConnected,visible:visible(node),rebound:entry?.rebound};
 }
 const sliderEqual=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));
 function sendSliderKey(node,key){
  node.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true}));
 }
 async function moveResponseSlider(entry,id,before,target,stillCurrent){
  const node=entry.node;
  if(node.tagName==='INPUT'){
   const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
   if(!setter)return;
   setter.call(node,String(target));
   node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));
   await pause(100);return liveWidgetState(id,entry);
  }
  // Accessible custom sliders normally handle Arrow keys on their focusable
  // thumb. Learn the actual increment from observable state, never invent a
  // provider step or manipulate hidden component state.
  let current=before;
  if(sliderEqual(target,before.min)||sliderEqual(target,before.max)){
   sendSliderKey(node,sliderEqual(target,before.min)?'Home':'End');
   await pause(75);const endpoint=liveWidgetState(id,entry);
   if(endpoint?.kind==='slider'&&sliderEqual(endpoint.value,target))return endpoint;
   if(endpoint?.kind==='slider')current=endpoint;
  }
  for(let i=0;i<100&&stillCurrent();i++){
   if(sliderEqual(current.value,target))return current;
   const previous=current,up=target>previous.value;
   sendSliderKey(entry.node,up?'ArrowRight':'ArrowLeft');
   await pause(40);
   current=liveWidgetState(id,entry);
   if(current?.kind!=='slider'||current.disabled)return;
   if(sliderEqual(previous.value,current.value))return i?current:undefined;
   if(up?current.value>=target:current.value<=target){
    // A nonzero request must move at least one actual source step. Only
    // round back when doing so would not erase the entire gesture.
    if(Math.abs(previous.value-target)<Math.abs(current.value-target)&&!sliderEqual(previous.value,before.value)){
     sendSliderKey(entry.node,up?'ArrowLeft':'ArrowRight');await pause(60);
     current=liveWidgetState(id,entry);
    }
    return current;
   }
   if(up?current.value<previous.value:current.value>previous.value)return;
  }
  return current;
 }
 // Dropdowns can render their options in a portal outside the reply.
 // Only use a popup referenced by this trigger, or a uniquely newly opened
 // popup; never select from another visible menu or an unrelated reply.
 const dropdownPopupSelector='[role="listbox"],[role="dialog"],[role="menu"]';
 const dropdownOptionSelector='[role="option"],[role="menuitemradio"],[role="radio"]';
 const dropdownPopups=()=>visibleMatches(document,dropdownPopupSelector);
 function linkedDropdownPopup(node,previous){
  const ids=(node.getAttribute('aria-controls')||node.getAttribute('aria-owns')||'').split(/\s+/).filter(Boolean);
  const controlled=unique(ids.map(id=>document.getElementById?.(id)).filter(visible));
  if(controlled.length===1)return controlled[0];
  if(controlled.length>1)return;
  const candidates=dropdownPopups().filter(popup=>!previous.has(popup)||node.contains(popup));
  const outer=candidates.filter(popup=>!candidates.some(other=>other!==popup&&other.contains(popup)));
  return outer.length===1?outer[0]:undefined;
 }
 function dropdownRows(root,before,native=false){
  let nodes=Array.from(root.querySelectorAll(native?'option':dropdownOptionSelector)).filter(node=>native||visible(node));
  // Some custom dialog selectors expose plain buttons rather than options.
  // Require a uniquely identifiable current option before accepting that set.
  if(!native&&!nodes.length){
   const buttons=visibleMatches(root,'button,[role="button"]').filter(node=>!node.getAttribute('aria-haspopup')&&!node.getAttribute('aria-expanded')&&widgetString(node.textContent)&&!/^(close|cancel|back|done|search|clear)$/i.test(widgetString(node.textContent)));
   if(buttons.filter(node=>widgetString(node.textContent)===before.value).length===1)nodes=buttons;
  }
  if(!nodes.length||nodes.length>40)return [];
  const rows=nodes.map(node=>{
   const label=widgetString(node.textContent||node.getAttribute('aria-label'));
   const value=widgetString(native?node.value??node.getAttribute('value')??label:node.getAttribute('data-value')??node.getAttribute('value')??label);
   return {node,option:{label,value,selected:native?(typeof node.selected==='boolean'?node.selected:node.getAttribute('selected')!==null):node.getAttribute('aria-selected')==='true'||node.getAttribute('aria-checked')==='true'||label===before.value,disabled:disabledWidget(node)}};
  });
  if(rows.some(row=>!row.option.label)||new Set(rows.map(row=>row.option.value)).size!==rows.length)return [];
  return rows;
 }
 function dropdownOpenState(node,previous){
  return node?.getAttribute('aria-expanded')==='true'||node?.getAttribute('data-state')==='open'||Boolean(linkedDropdownPopup(node,previous));
 }
 function dispatchDropdownKey(node,key){
  if(typeof KeyboardEvent!=='function')return false;
  const code=key===' '?'Space':key;
  node.focus?.({preventScroll:true});
  for(const type of ['keydown','keyup'])node.dispatchEvent(new KeyboardEvent(type,{key,code,bubbles:true,cancelable:true,composed:true}));
  return true;
 }
 // Custom triggers need not implement HTMLElement.click() as an activation.
 // Exercise their public keyboard and pointer handlers, stopping as soon as
 // this particular popup opens (never double-toggle an open control).
 // Observe actual DOM transitions immediately instead of waiting out a
 // fixed delay after every successful click. Timers are only failure fallbacks.
 async function waitDropdownCondition(check,timeout){
  if(check())return true;
  const root=document.documentElement||document.body;
  if(typeof MutationObserver!=='function'||!root){await pause(timeout);return Boolean(check());}
  return new Promise(resolve=>{
   let done=false,timer,interval,observer;
   const finish=value=>{if(done)return;done=true;clearTimeout(timer);clearInterval(interval);observer?.disconnect();resolve(value);};
   observer=new MutationObserver(()=>{if(check())finish(true);});
   observer.observe(root,{subtree:true,childList:true,attributes:true,characterData:true});
   timer=setTimeout(()=>finish(Boolean(check())),timeout);
   interval=setInterval(()=>{if(check())finish(true);},40);
   if(check())finish(true);
  });
 }
 // Prefer the method confirmed to work on this control last time.
 const dropdownActivationMethods=new Map();
 function dropdownProfile(node){return [node.tagName,node.getAttribute('role'),node.getAttribute('aria-haspopup'),node.className||''].join('|');}
 async function openResponseDropdown(entry,previous,stillCurrent,attempts){
  const node=entry.node,profile=dropdownProfile(node);
  const opened=()=>dropdownOpenState(entry.node,previous);
  const observe=async name=>{const open=await waitDropdownCondition(opened,90);attempts.push({method:name,open,expanded:entry.node.getAttribute('aria-expanded'),state:entry.node.getAttribute('data-state')});if(open){entry.dropdownOpenMethod=name;dropdownActivationMethods.set(profile,name);}return open;};
  if(opened())return true;
  const methods=unique([entry.dropdownOpenMethod||dropdownActivationMethods.get(profile),'click','key:Enter','pointerdown','mousedown','mouse-click','key: ','key:ArrowDown'].filter(Boolean));
  const rect=node.getBoundingClientRect?.(),coords={clientX:rect?rect.left+rect.width/2:0,clientY:rect?rect.top+rect.height/2:0};
  const common={...coords,button:0,bubbles:true,cancelable:true,composed:true};
  for(const method of methods){
   if(!stillCurrent()||!node.isConnected)return false;
   if(method==='click')clickReplyControl(entry,node);
   else if(method.startsWith('key:')){if(!dispatchDropdownKey(node,method.slice(4)))continue;}
   else if(method==='pointerdown'){
    if(typeof PointerEvent!=='function')continue;
    node.dispatchEvent(new PointerEvent('pointerdown',{...common,pointerId:1,pointerType:'mouse',isPrimary:true,buttons:1}));
    const success=await observe(method);
    if(node.isConnected)node.dispatchEvent(new PointerEvent('pointerup',{...common,pointerId:1,pointerType:'mouse',isPrimary:true,buttons:0}));
    if(success||await observe(method))return true;continue;
   }else if(method==='mousedown'){
    if(typeof MouseEvent!=='function')continue;
    node.dispatchEvent(new MouseEvent('mousedown',{...common,buttons:1,detail:1}));
    const success=await observe(method);
    if(node.isConnected)node.dispatchEvent(new MouseEvent('mouseup',{...common,buttons:0,detail:1}));
    if(success||await observe(method))return true;continue;
   }else if(method==='mouse-click'){
    if(typeof MouseEvent!=='function')continue;
    clickReplyControl(entry,node,false,new MouseEvent('click',{...common,detail:1}));
   }
   if(await observe(method))return true;
  }
  return opened();
 }
 async function closeResponseDropdown(entry,popup,previous,stillCurrent){
  const closed=()=>!dropdownOpenState(entry.node,previous);
  if(!stillCurrent()||!entry.node.isConnected||closed())return;
  for(const method of unique([entry.dropdownCloseMethod,'popup-escape','trigger-escape','click'].filter(Boolean))){
   if(!stillCurrent()||closed())return;
   if(method==='popup-escape'){if(!popup||!dispatchDropdownKey(popup,'Escape'))continue;}
   else if(method==='trigger-escape'){if(!dispatchDropdownKey(entry.node,'Escape'))continue;}
   else clickReplyControl(entry);
   if(await waitDropdownCondition(closed,75)){entry.dropdownCloseMethod=method;return;}
  }
 }
 function observedDropdownValue(entry,id){
  const current=liveWidgetState(id,entry);
  if(current?.kind==='dropdown')return current.value;
  // Some modal portals hide the trigger from accessibility while open.
  // Read only the original, still connected trigger's visible public value.
  if(entry.node?.isConnected&&entry.root?.contains(entry.node)){
   const adapter=responseWidgetAdapters.find(candidate=>candidate.kind==='dropdown');
   return adapter?.read(entry.node)?.value;
  }
 }
 function dispatchDropdownOptionPointer(entry,node,mouseOnly=false){
  const rect=node.getBoundingClientRect?.(),coords={clientX:rect?rect.left+rect.width/2:0,clientY:rect?rect.top+rect.height/2:0};
  const hit=rect&&document.elementFromPoint?.(coords.clientX,coords.clientY);
  const target=hit&&node.contains(hit)?hit:node;
  const common={...coords,button:0,bubbles:true,cancelable:true,composed:true,detail:1};
  if(mouseOnly&&typeof MouseEvent==='function'){
   target.dispatchEvent(new MouseEvent('mousedown',{...common,buttons:1}));
   if(target.isConnected)target.dispatchEvent(new MouseEvent('mouseup',{...common,buttons:0}));
   if(target.isConnected)clickReplyControl(entry,target,false,new MouseEvent('click',{...common,buttons:0}));
   return true;
  }
  if(!mouseOnly&&typeof PointerEvent==='function'){
   target.dispatchEvent(new PointerEvent('pointerdown',{...common,pointerId:1,pointerType:'mouse',isPrimary:true,buttons:1}));
   if(target.isConnected)target.dispatchEvent(new PointerEvent('pointerup',{...common,pointerId:1,pointerType:'mouse',isPrimary:true,buttons:0}));
   return true;
  }
  return false;
 }
 async function waitDropdownRows(entry,before,previous,stillCurrent){
  let popup,rows=[];
  await waitDropdownCondition(()=>{
   if(!stillCurrent())return true;
   popup=linkedDropdownPopup(entry.node,previous);
   if(popup)rows=dropdownRows(popup,before);
   return Boolean(rows.length);
  },1500);
  return {popup,rows};
 }
 async function chooseResponseDropdownOption(entry,id,before,value,popup,previous,stillCurrent,attempts){
  let lastPopup=popup,lastPrevious=previous;
  for(const method of unique([entry.dropdownOptionMethod,'click','key:Enter','pointer','mouse','key:Space'].filter(Boolean))){
   if(!stillCurrent())break;
   // If a non-selecting activation dismissed the popup, reopen the same
   // registered control and resolve the same option anew, never reuse a stale node.
   if(!dropdownOpenState(entry.node,lastPrevious)||!visible(lastPopup)){
    lastPrevious=new Set(dropdownPopups());
    if(!await openResponseDropdown(entry,lastPrevious,stillCurrent,[]))break;
    const discovered=await waitDropdownRows(entry,before,lastPrevious,stillCurrent);
    lastPopup=discovered.popup;if(!lastPopup)break;
   }
   const row=dropdownRows(lastPopup,before).find(candidate=>candidate.option.value===value);
   if(!row||row.option.disabled)break;
   if(observedDropdownValue(entry,id)===row.option.label)return {confirmed:true,popup:lastPopup,previous:lastPrevious};
   let dispatched=true;
   if(method==='click')clickReplyControl(entry,row.node);
   else if(method.startsWith('key:'))dispatched=dispatchDropdownKey(row.node,method==='key:Space'?' ':'Enter');
   else dispatched=dispatchDropdownOptionPointer(entry,row.node,method==='mouse');
   if(!dispatched)continue;
   let current;
   await waitDropdownCondition(()=>{current=observedDropdownValue(entry,id);return current!==undefined&&current!==before.value||!stillCurrent();},350);
   if(current===row.option.label){entry.dropdownOptionMethod=method;attempts.push({method,value:current,open:dropdownOpenState(entry.node,lastPrevious)});return {confirmed:true,popup:lastPopup,previous:lastPrevious};}
   attempts.push({method,value:current,open:dropdownOpenState(entry.node,lastPrevious),tag:row.node.tagName,role:row.node.getAttribute('role')});
   if(current!==undefined&&current!==before.value)break;
  }
  return {confirmed:false,popup:lastPopup,previous:lastPrevious};
 }
 async function dropdownWidgetAction(entry,id,before,message,stillCurrent){
  const native=entry.node.tagName==='SELECT',opening=message.action==='open-options';
  let popup,opened=false,rows=[],previous=new Set(),attempts=[],selectionAttempts=[];
  const fail=(error,diagnostic={})=>({accepted:false,error,diagnostic:{kind:'dropdown',action:message.action,...diagnostic}});
  try{
   if(native)rows=dropdownRows(entry.node,before,true);
   else{
    previous=new Set(dropdownPopups());const alreadyOpen=dropdownOpenState(entry.node,previous);
    if(!alreadyOpen){opened=true;await openResponseDropdown(entry,previous,stillCurrent,attempts);}
    ({popup,rows}=await waitDropdownRows(entry,before,previous,stillCurrent));
   }
   if(!stillCurrent())return fail('The linked reply changed while opening the dropdown.');
   if(!rows.length)return fail('Could not uniquely discover this dropdown’s options.',{expanded:entry.node.getAttribute('aria-expanded'),state:entry.node.getAttribute('data-state'),controls:entry.node.getAttribute('aria-controls'),attempts,popup:popup?.getAttribute('role'),candidates:popup?unique([...popup.querySelectorAll('button,[role],[data-value]')]).filter(visible).slice(0,20).map(node=>({tag:node.tagName,role:node.getAttribute('role'),label:widgetString(node.textContent),state:node.getAttribute('data-state')})):[]});
   if(opening)return {accepted:true,states:[{...before,options:rows.map(row=>row.option),optionsKnown:true}]};
   const row=rows.find(item=>item.option.value===message.value);
   if(!row||row.option.disabled)return fail('The requested dropdown option is unavailable.');
   if(native){
    if(before.multiple&&typeof message.checked!=='boolean')return fail('Missing option selection state.');
    if(before.multiple?row.option.selected!==message.checked:!row.option.selected){
     if(before.multiple)row.node.selected=message.checked;
     else{
      const setter=typeof HTMLSelectElement!=='undefined'&&Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value')?.set;
      if(setter)setter.call(entry.node,row.option.value);else entry.node.value=row.option.value;
     }
     entry.node.dispatchEvent(new Event('input',{bubbles:true}));entry.node.dispatchEvent(new Event('change',{bubbles:true}));
    }
   }else if(before.value!==row.option.label){
    const result=await chooseResponseDropdownOption(entry,id,before,message.value,popup,previous,stillCurrent,selectionAttempts);
    popup=result.popup;previous=result.previous;
    if(!result.confirmed)return fail('ChatGPT did not confirm the requested dropdown selection.',{...widgetActionDiagnostic(entry,before,message.value,liveWidgetState(id,entry)),selectionAttempts});
   }
   if(!native&&opened){await closeResponseDropdown(entry,popup,previous,stillCurrent);opened=false;}
   let confirmations=0;
   for(let i=0;i<16&&stillCurrent();i++){
    const current=liveWidgetState(id,entry);
    const correct=current?.kind==='dropdown'&&(before.multiple?
     current.multiple&&current.options.find(option=>option.value===message.value)?.selected===message.checked:
     current.value===row.option.label);
    confirmations=correct?confirmations+1:0;
    if(confirmations>=2){
     const ids=[...liveWidgets].filter(([,other])=>other.jobId===entry.jobId).map(([otherId])=>otherId);
     return {accepted:true,states:widgetStates(ids),diagnostic:{...widgetActionDiagnostic(entry,before,message.value,current),openMethod:entry.dropdownOpenMethod,choiceMethod:entry.dropdownOptionMethod}};
    }
    await pause(25);
   }
   return fail('ChatGPT did not confirm the requested dropdown selection.',{...widgetActionDiagnostic(entry,before,message.value,liveWidgetState(id,entry)),selectionAttempts});
  }finally{
   // Restore the source popup after our read, without touching unrelated UI.
   if(opened)await closeResponseDropdown(entry,popup,previous,stillCurrent);
  }
 }
 // Refresh dependent prose and newly mounted controls only after an explicit
 // widget action. No extra whole-reply serialization in the polling hot path.
 async function activateResponseWidget(message){
  const entry=liveWidgets.get(message.widgetId);
  let before;
  try{if(entry&&message.action!=='open-options'&&sync?.id===message.binding&&sync.path===conversation()&&message.path===conversation()&&!active&&!generating()&&!widgetActionRunning){
   const root=recoverWidgetRoot(entry);
   if(root&&root.textContent.length<=100000){before=replyBody(replyContentText(root));if(before.length>160000)before=undefined;}
  }}catch{before=undefined;}
  const result=await performResponseWidgetAction(message);
  try{if(before&&result.accepted&&sync?.id===message.binding&&conversation()===entry.path&&!active&&!generating()){
   const root=recoverWidgetRoot(entry);
   if(root&&root.textContent.length<=100000){
    // Rebind existing stable identities before assigning IDs to new controls.
    widgetStates([...liveWidgets].filter(([,other])=>other.jobId===entry.jobId).map(([id])=>id));
    const after=replyBody(replyContentText(root));
    if(after!==before&&after.length<=160000){
     rememberReplyWidgets({id:entry.jobId},after,[root]);
     result.content={before,after};
    }
   }
  }}catch{/* Optional content refresh must not fail the dispatched action. */}
  if(before!==undefined&&!active)capturedWidgets.clear();
  return result;
 }
 // A sandbox without allow-forms rejects native submission before validation
 // or submit listeners run. Preserve the click and local form logic only.
 function clickReplyControl(entry,source=entry.node,submit=false,mouseEvent){
  const click=()=>mouseEvent?source.dispatchEvent(mouseEvent):source.click();
  const node=source.closest('button,input'),form=node?.form;
  if(!form||node.type!=='submit'||!(sandboxOrigin(globalThis.location?.origin)||visualizationFrames.has(entry.root)))return click();
  const view=node.ownerDocument.defaultView;
  let pending=false;
  const cancelNative=event=>{
   if(event.composedPath()[0]!==source||event.defaultPrevented)return;
   event.preventDefault();
   pending=submit;
  };
  // Run after the playground's own click handlers, respecting cancellation.
  const root=node.getRootNode();
  const target=root.nodeType===11?root:view;
  target.addEventListener('click',cancelNative);
  try{click();}finally{target.removeEventListener('click',cancelNative);}
  if(!pending||!node.isConnected||node.form!==form||node.disabled||node.type!=='submit')return;
  if(!form.noValidate&&!node.formNoValidate&&!view.HTMLFormElement.prototype.reportValidity.call(form))return;
  form.dispatchEvent(new view.SubmitEvent('submit',{submitter:node,bubbles:true,cancelable:true}));
 }
 async function performResponseWidgetAction(message){
  if(!sync||sync.id!==message.binding||sync.path!==conversation()||message.path!==conversation()||active||generating()||widgetActionRunning)return {accepted:false,error:'The original linked reply must be idle and available.'};
  const id=message.widgetId;if(typeof id!=='string'||!widgetIdPattern.test(id))return {accepted:false,error:'Invalid widget identity.'};
  const entry=liveWidgets.get(id),before=liveWidgetState(id,entry);
  const choice=before?.kind==='choice'&&message.action==='select'&&typeof message.checked==='boolean'&&!(before.variant==='radio'&&!message.checked);
  const slider=before?.kind==='slider'&&message.action==='set-value'&&typeof message.value==='number'&&Number.isFinite(message.value)&&message.value>=before.min&&message.value<=before.max;
  const click=before?.kind==='action'&&!before.busy&&message.action==='activate';
  const edit=before?.kind==='input'&&message.action==='edit-text'&&typeof message.value==='string'&&message.value.length<=4096;
  const dropdown=before?.kind==='dropdown'&&(message.action==='open-options'||message.action==='choose-option'&&typeof message.value==='string'&&message.value.length<=240);
  if(!before||before.disabled||(!choice&&!slider&&!dropdown&&!click&&!edit)){
   const reason=!entry?'not-registered':!before?'stale-node':before.disabled?'source-disabled':'unsupported-action';
   return {accepted:false,error:'Widget '+reason+'.',diagnostic:{reason,requestedId:id,session:responseWidgetSession,registry:liveWidgets.size,entry:!!entry,rootConnected:!!entry?.root?.isConnected,nodeConnected:!!entry?.node?.isConnected,rebound:entry?.rebound,kind:before?.kind,action:message.action}};
  }
  const requested=choice?message.checked:edit&&before.variant==='password'?'[redacted]':message.value;
  const stillCurrent=()=>sync?.id===message.binding&&conversation()===entry.path&&!active&&!generating();
  let current=before;widgetActionRunning=true;
  try{
   if(dropdown)return await dropdownWidgetAction(entry,id,before,message,stillCurrent);
   if(click){
    // Dispatch exactly once. An arbitrary action need not expose observable
    // confirmation (copy, external open, etc.); never retry side effects.
    clickReplyControl(entry,entry.node,true);
    await pause(120);
    const current=liveWidgetState(id,entry);
    if(before.selected!==undefined&&current?.selected===before.selected&&before.variant==='disclosure'&&stillCurrent()){
     // Some disclosures update asynchronously; allow a bounded observation.
     await pause(200);
    }
    const ids=[...liveWidgets].filter(([,other])=>other.jobId===entry.jobId).map(([otherId])=>otherId);
    return {accepted:true,states:widgetStates(ids).concat(liveWidgetState(id,entry)?[]:[before]),diagnostic:{id,kind:before.kind,dispatched:true}};
   }
   if(edit){
    const node=entry.node;
    const proto=node.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
    const setter=Object.getOwnPropertyDescriptor(proto,'value')?.set;
    if(!setter)return {accepted:false,error:'The source input is unavailable.'};
    setter.call(node,message.value);
    node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));
    await pause(120);
    const current=liveWidgetState(id,entry);
    // Passwords are never read back, serialized, or written to diagnostics.
    if(!stillCurrent()||current?.kind!=='input'||before.variant!=='password'&&String(entry.node.value)!==message.value)
     return {accepted:false,error:'ChatGPT did not confirm the input.'};
    const ids=[...liveWidgets].filter(([,other])=>other.jobId===entry.jobId).map(([otherId])=>otherId);
    return {accepted:true,states:widgetStates(ids),diagnostic:{id,kind:before.kind,confirmed:true}};
   }
   if(choice&&before.checked!==message.checked)clickReplyControl(entry);
   if(slider&&!sliderEqual(before.value,message.value)){
    current=await moveResponseSlider(entry,id,before,message.value,stillCurrent);
    if(!current||current.kind!=='slider')return {accepted:false,error:'The source slider did not respond to its public keyboard controls.',diagnostic:widgetActionDiagnostic(entry,before,requested,liveWidgetState(id,entry))};
   }
   // Do not accept a transient optimistic aria mutation. Require two
   // successive observations, including the visible indicator when exposed.
   let confirmations=0,previousSignature='';
   for(let i=0;i<16;i++){
    if(!stillCurrent())return {accepted:false,error:'The reply changed during the widget action.',diagnostic:widgetActionDiagnostic(entry,before,requested,current)};
    const sampled=liveWidgetState(id,entry);
    const indicator=entry.node.getAttribute('data-state');
    const correct=choice?sampled?.kind==='choice'&&sampled.checked===message.checked&&(!['checked','unchecked'].includes(indicator)||indicator===(message.checked?'checked':'unchecked')):sampled?.kind==='slider'&&sliderEqual(sampled.value,current.value);
    const signature=JSON.stringify(sampled);
    confirmations=correct?(signature===previousSignature?confirmations+1:1):0;previousSignature=signature;
    if(confirmations>=3){
     const ids=[...liveWidgets].filter(([,other])=>other.jobId===entry.jobId).map(([otherId])=>otherId);
     return {accepted:true,states:widgetStates(ids),diagnostic:widgetActionDiagnostic(entry,before,requested,sampled)};
    }
    await pause(100);
   }
   return {accepted:false,error:'ChatGPT did not confirm a stable widget state.',diagnostic:widgetActionDiagnostic(entry,before,requested,liveWidgetState(id,entry))};
  }finally{widgetActionRunning=false;}
 }
 const responseWidgetSession=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
 const widgetString=value=>normalized(String(value??'')).slice(0,240);
 const widgetNumber=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))?Number(value):undefined;
 function widgetLabel(node,fallback){
  const labelledBy=(node.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean).map(id=>document.getElementById?.(id)).filter(visible).map(label=>label.textContent).join(' ');
  const htmlLabel=[...(node.labels||[])].filter(visible).map(label=>label.textContent).join(' ');
  return widgetString(node.getAttribute('aria-label')||labelledBy||htmlLabel||node.closest('label')?.textContent||node.textContent?.trim()&&node.matches('button,[role="tab"]')&&fallback||node.getAttribute('title')||fallback)||fallback;
 }
 const responseWidgetAdapters=[
  {kind:'choice',selector:'input[type="checkbox"],input[type="radio"],[role="checkbox"],[role="radio"],[role="switch"]',read(node){
   const variant=node.getAttribute('role')||node.getAttribute('type');
   if(!['checkbox','radio','switch'].includes(variant))return;
   const aria=node.getAttribute('aria-checked');
   if(node.tagName!=='INPUT'&&!['true','false','mixed'].includes(aria))return;
   const checked=node.indeterminate===true||aria==='mixed'?'mixed':aria==='true'?true:aria==='false'?false:typeof node.checked==='boolean'?node.checked:node.getAttribute('checked')!==null;
   return {variant,checked};
  }},
  {kind:'slider',selector:'input[type="range"],[role="slider"]',read(node){
   const native=node.tagName==='INPUT';
   const min=widgetNumber(node.getAttribute('aria-valuemin')??node.getAttribute('min'))??0;
   const max=widgetNumber(node.getAttribute('aria-valuemax')??node.getAttribute('max'))??100;
   const value=widgetNumber(node.getAttribute('aria-valuenow')??(native?(node.value??node.getAttribute('value')):null));
   const step=widgetNumber(node.getAttribute('step'))??(native&&node.getAttribute('step')!=='any'?1:undefined);
   if(value===undefined||min>max||value<min||value>max)return;
   return {min,max,value,...(step!==undefined&&step>0?{step}:{}),...(node.getAttribute('aria-valuetext')?{valueText:widgetString(node.getAttribute('aria-valuetext'))}:{})};
  }},
  {kind:'dropdown',selector:popupWidgetSelector+',select,[role="combobox"],button[aria-haspopup="listbox"]',read(node){
   const native=node.tagName==='SELECT',multiple=native&&node.multiple;
   if(!native&&node.getAttribute('aria-multiselectable')==='true'||node.matches('input,textarea,[contenteditable="true"]'))return;
   const options=[...node.querySelectorAll(native?'option':'[role="option"]')].filter(option=>native||visible(option)).slice(0,40).map(option=>({
    label:widgetString(option.textContent),value:widgetString(option.value??option.getAttribute('value')??option.getAttribute('data-value')??option.textContent),
    selected:typeof option.selected==='boolean'?option.selected:option.getAttribute('aria-selected')==='true'||option.getAttribute('selected')!==null,
    disabled:option.disabled===true||option.getAttribute('disabled')!==null||option.getAttribute('aria-disabled')==='true'
   }));
   if(multiple){
    if(!options.length||node.querySelectorAll('option').length>40||new Set(options.map(o=>o.value)).size!==options.length)return;
    return {multiple:true,value:widgetString(options.filter(o=>o.selected).map(o=>o.label).join(', ')),options,optionsKnown:true};
   }
   const selected=options.find(option=>option.selected)||(native?options.find(option=>option.value===node.value):undefined);
   const value=widgetString(selected?.label??(native?node.value:node.getAttribute('aria-valuetext')||node.textContent));
   return {value,options,optionsKnown:native&&node.querySelectorAll('option').length<=40};
  }},
  {kind:'input',selector:inputWidgetSelector,read(node){
   const variant=node.tagName==='TEXTAREA'?'textarea':(node.getAttribute('type')||'text').toLowerCase();
   // Keep credentials out of document snapshots; password edits are transient.
   const secret=variant==='password'||/^(?:current-password|new-password|one-time-code|cc-)/i.test(node.getAttribute('autocomplete')||'');
   const value=secret?'':String(node.value??node.getAttribute('value')??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'').slice(0,4096);
   const attrs={};for(const key of ['min','max','step']){const attr=node.getAttribute(key);if(attr!==null)attrs[key]=widgetString(attr);}
   return {...(node.readOnly===true||node.hasAttribute('readonly')?{readOnly:true}:{}),variant:secret?'password':variant,value,placeholder:widgetString(node.getAttribute('placeholder')),required:node.required===true||node.getAttribute('aria-required')==='true'||node.hasAttribute('required'),invalid:node.getAttribute('aria-invalid')==='true'||Boolean(node.validity&&!node.validity.valid),...attrs};
  }},
  {kind:'action',selector:actionWidgetSelector,read(node){
   const role=node.getAttribute('role'),expanded=node.getAttribute('aria-expanded'),pressed=node.getAttribute('aria-pressed'),selected=node.getAttribute('aria-selected');
   const details=node.tagName==='SUMMARY'?node.closest('details'):null;
   const variant=details||['true','false'].includes(expanded)?'disclosure':role==='tab'?'tab':['true','false'].includes(pressed)?'toggle':'button';
   const state=details?details.hasAttribute('open'):variant==='disclosure'?expanded==='true':variant==='tab'?selected==='true':variant==='toggle'?pressed==='true':undefined;
   const tooltip=widgetString(node.getAttribute('data-tooltip')||node.getAttribute('title'));
   // The accessible name identifies the action. Its visible symbol can differ.
   const face=node.getAttribute('aria-label')?normalized(node.textContent):'';
   const symbol=/^[\p{S}\p{P}\uFE0F]{1,8}$/u.test(face)?face:
    !face&&node.hasAttribute('aria-label')&&node.querySelector('[data-lucide="pin"],[class~="lucide-pin"]')?'📌':'';
   return {variant,...(symbol?{symbol}:{}),...(tooltip?{tooltip}:{}),busy:node.getAttribute('aria-busy')==='true'||node.getAttribute('data-loading')==='true',...(state!==undefined?{selected:state}:{})};
  }}
 ];
 function responseWidget(node,remember=true){
  if(!node.matches(responseWidgetSelector)||!visible(node))return;
  // Only controls in a recognizable reply body; never conversation chrome,
  // composer inputs, source/file controls, activity controls or Markdown tasks.
  const body=responseWidgetScope?.contains(node)?responseWidgetScope:node.closest(contentSelector)||node.closest('[data-message-author-role="assistant"]');
  const sandboxTab=node.matches('[role="tab"]')&&sandboxOrigin(globalThis.location?.origin)&&node.closest('[role="tablist"]');
  if(!body||(!sandboxTab&&node.closest('nav'))||node.closest('[data-message-author-role="user"],[data-turn="user"],aside,header,footer,[role="toolbar"],[role="menu"],[role="dialog"],pre,code,'+citationSelector+',[data-file-id],[data-file-name]'))return;
  if(node.matches('input[type="checkbox"]')&&node.closest('li')&&(node.parentElement===node.closest('li')||node.closest('.task-list-item')))return;
  const adapter=responseWidgetAdapters.find(candidate=>node.matches(candidate.selector));
  if(!adapter)return;
  if((adapter.kind==='action'||adapter.kind==='input')&&(
   adapter.kind==='action'&&nativeReplyChrome(node)||
   node.matches(assistantActionSelector+','+explicitCopySelector+',button[aria-label="Copy code"],button[title="Copy code"],button[data-testid="copy-code-button"],button[aria-label="Download file"],'+editActionSelector)||
   node.closest('[data-testid="composer"],[data-testid="chat-composer"],[data-type="unified-composer"],[data-testid*="file" i],[data-testid*="artifact" i],'+resourceRowSelector)||
   adapter.kind==='input'&&node.matches('#prompt-textarea,[data-testid="prompt-textarea"]')||
   adapter.kind==='action'&&mediaButton(node)||
   adapter.kind==='action'&&node.matches(codeCopySelector)&&[node.parentElement,node.parentElement?.parentElement].some(parent=>{const code=parent?.querySelector('pre,code');return code&&codeHeader(parent,code)!==undefined;})
  ))return;
  if(adapter.kind==='action'&&node.querySelector(responseWidgetSelector))return;
  const state=adapter.read(node);if(!state)return;
  let id=responseWidgetIds.get(node);
  if(!id){id='widget-'+responseWidgetSession+'-'+(++responseWidgetSequence);responseWidgetIds.set(node,id);}
  if(remember&&responseWidgetScope?.contains(node)){capturedWidgets.set(id,{node,root:body});while(capturedWidgets.size>400)capturedWidgets.delete(capturedWidgets.keys().next().value);}
  const fallback=adapter.kind==='choice'?state.variant:adapter.kind==='slider'?'Slider':adapter.kind==='dropdown'?'Dropdown':adapter.kind==='input'?(state.placeholder||state.variant):widgetString(node.textContent||node.getAttribute('value')||node.querySelector('svg title')?.textContent)||'Button';
  return {version:1,id,kind:adapter.kind,label:widgetLabel(node,fallback),disabled:disabledWidget(node)||adapter.kind==='input'&&(node.readOnly===true||node.hasAttribute('readonly')),...state};
 }
 function responseWidgetMarkdown(node){
  const widget=responseWidget(node);if(!widget)return;
  const value=widget.kind==='action'?(widget.busy?'Loading':widget.variant==='disclosure'?(widget.selected?'Expanded':'Collapsed'):widget.selected!==undefined?(widget.selected?'Selected':'Not selected'):'Action'):widget.kind==='input'?(widget.placeholder||'Input'):widget.kind==='choice'?(widget.checked==='mixed'?'Mixed':widget.checked?'On':'Off'):widget.kind==='slider'?(widget.valueText||String(widget.value)):(widget.value||'No selection');
  const label=mdEscape(widget.label+' · '+value).replace(/[\[\]]/g,'\\$&');
  return '['+label+'](<omnium-widget:'+widget.id+'> "omnium-widget:'+encodeURIComponent(JSON.stringify(widget)).replace(/"/g,'%22')+'")';
 }
 // Only enter ChatGPT visualization frames, never arbitrary embedded pages.
 // Only the isolated extension worker sees this request. No page messages
 // or HTML cross the frame boundary.
 const remoteFrames=new WeakMap(),remoteWidgets=new Map();
 const sandboxOrigin=origin=>/^https:\/\/(?:codex?-)?inline-visualization-[a-z0-9-]+\.web-sandbox\.oaiusercontent\.com$/.test(origin);
 function remoteRoute(frame){
  if(!frame?.leaf||!sandboxOrigin(frame.info.origin)||!visible(frame.node)||!visible(frame.leaf))return;
  try{
   const indices=[];
   let current=frame.leaf.contentWindow;
   while(current&&current!==window&&indices.length<4){
    const parent=current.parent;
    let i=0;
    while(i<parent.length&&i<1024&&parent.frames[i]!==current)i++;
    if(i===parent.length||i>=1024)return;
    indices.unshift(i);current=parent;
   }
   if(current===window&&indices.length)return {indices,origin:frame.info.origin,path:conversation()};
  }catch{}
 }
 function storeRemoteText(entry,text){
  entry.text=text;
  for(const [id,value] of remoteWidgets)if(value===entry)remoteWidgets.delete(id);
  for(const id of markerSnapshots(text).keys())remoteWidgets.set(id,entry);
  while(remoteWidgets.size>300)remoteWidgets.delete(remoteWidgets.keys().next().value);
 }
 async function collectRemoteFrames(roots,seen=new WeakSet(),historyRead){
  const frames=unique(roots.flatMap(root=>root?.matches?.('iframe')?[root]:[...(root?.querySelectorAll?.('iframe')||[])]))
   .map(visualizationFrame).filter(frame=>frame?.leaf&&!seen.has(frame.leaf)&&sandboxOrigin(frame.info.origin));
  if(!frames.length)return false;
  const capture=async frame=>{
   const route=remoteRoute(frame);
   if(!route)return;
   const {node,leaf}=frame;
   seen.add(leaf);
   const old=remoteFrames.get(leaf);if(old)storeRemoteText(old,"");
   const entry={node,leaf,...route,status:'unavailable',owner:frameOwner(node)};
   remoteFrames.set(leaf,entry);
   try{
    const reply=await chrome.runtime.sendMessage({type:'omnium-visualization-request',operation:'read',...route});
    if(remoteFrames.get(leaf)!==entry||conversation()!==route.path||visualizationFrame(node)?.leaf!==leaf)return;
    entry.probe=reply?.probe;
    if(!reply?.text||typeof reply.text!=='string'||reply.text.length>160000||!reply.documentId){entry.status=reply?.error||'empty';return;}
    entry.documentId=reply.documentId;entry.status='captured';entry.bound=reply.bound;
    storeRemoteText(entry,reply.text);
    watchFrameLoad(entry);
   }catch{entry.status='disconnected';}
  };
  // Only explicit imports traverse multiple batches. Keep the live capture
  // limit and stop between batches on navigation or the import deadline.
  for(let i=0;i<frames.length;i+=8){
   if(i&&!historyRead)break;
   if(historyRead&&!historyRead.valid()){historyRead.partial=true;break;}
   const batch=frames.slice(i,i+8);
   await Promise.all(batch.map(capture));
   if(historyRead){
    // A lazy frame may have a route before the sandbox script is reachable.
    const retry=batch.filter(({leaf})=>['frame-missing','disconnected','empty','nested-empty'].includes(remoteFrames.get(leaf)?.status));
    if(retry.length&&historyRead.valid()){
     await pause(250);
     if(historyRead.valid())await Promise.all(retry.filter(({node,leaf})=>visualizationFrame(node)?.leaf===leaf).map(capture));
    }
   }
   if(historyRead)for(const {leaf} of batch){
    historyRead.attempted++;
    if(remoteFrames.get(leaf)?.text)historyRead.captured++;
    else historyRead.partial=true;
   }
  }
  return true;
 }
 function frameOwner(node){
  const turn=node.closest('[data-message-id],[data-turn-id]');
  return turn?.getAttribute('data-message-id')||turn?.getAttribute('data-turn-id')||node.closest(actionWrapperSelector)||node.parentElement;
 }
 function markFrameReloaded(event){const entry=remoteFrames.get(event.currentTarget);if(entry)entry.reloaded=true;}
 function watchFrameLoad(entry){
  entry.leaf.addEventListener?.('load',markFrameReloaded,{once:true});
 }
 // Preserve the imported IDs in Omnium while the replacement sandbox uses
 // its own session IDs. Only rewrite validated marker metadata, never prose.
 function importedFrameText(text,aliases){
  if(!aliases)return text;
  return text.replace(/<omnium-widget:(widget-[a-z0-9-]+)> "omnium-widget:([^"]+)"/g,(marker,id,json)=>{
   const original=aliases.get(id);if(!original)return marker;
   const state=JSON.parse(decodeURIComponent(json));
   if(state.id!==id)return marker;
   state.id=original;
   return '<omnium-widget:'+original+'> "omnium-widget:'+encodeURIComponent(JSON.stringify(state))+'"';
  });
 }
 async function recoverRemoteFrame(entry,payload){
  if(!entry.owner||!entry.text||conversation()!==entry.path)return;
  const candidates=[...document.querySelectorAll('iframe')].filter(node=>frameOwner(node)===entry.owner&&visible(node))
   .map(visualizationFrame).filter(frame=>frame?.info.origin===entry.origin);
  const frame=one(candidates),route=remoteRoute(frame);
  if(!route)return;
  const reply=await chrome.runtime.sendMessage({type:'omnium-visualization-request',operation:'read',...route});
  if(!reply?.documentId||typeof reply.text!=='string'||reply.text.length>160000||!reply.bound||
     historyResponseIdentity(reply.text)!==historyResponseIdentity(entry.text))return;
  const prior=[...markerSnapshots(entry.text).values()],fresh=[...markerSnapshots(reply.text).values()];
  if(prior.length!==fresh.length||!prior.every((state,i)=>widgetIdentity(state)===widgetIdentity(fresh[i])))return;
  const aliases=new Map(fresh.map((state,i)=>[state.id,prior[i].id]));
  const verified=visualizationFrame(frame.node),current=remoteRoute(verified);
  if(!current||verified.leaf!==frame.leaf||current.origin!==route.origin||current.path!==entry.path||String(current.indices)!==String(route.indices)||
     frameOwner(frame.node)!==entry.owner||remoteWidgets.get(payload.widgetId)!==entry||
     sync?.id!==payload.binding||active||generating())return;
  if(entry.leaf!==frame.leaf)remoteFrames.delete(entry.leaf);
  Object.assign(entry,current,{node:frame.node,leaf:frame.leaf,documentId:reply.documentId,reloaded:false,aliases,
   targets:new Map([...aliases].map(([fresh,original])=>[original,fresh]))});
  remoteFrames.set(frame.leaf,entry);
  watchFrameLoad(entry);
  return current;
 }
 async function remoteOperation(entry,operation,payload){
  const stale={accepted:false,error:'The original interactive output is unavailable. Import it again.'};
  try{
   const frame=visualizationFrame(entry.node);
   let route=remoteRoute(frame);
   if(!route||route.path!==entry.path||route.origin!==entry.origin||frame.leaf!==entry.leaf||remoteFrames.get(entry.leaf)!==entry||entry.reloaded){
    // Reconnect only before an explicit action. Never replay a dispatched click.
    if(operation!=='action'||!(route=await recoverRemoteFrame(entry,payload)))return stale;
   }
   const {aliases,targets,documentId}=entry;
   if(targets)payload=operation==='action'?{...payload,widgetId:targets.get(payload.widgetId)||payload.widgetId}:
    {ids:payload.ids.map(id=>targets.get(id)||id)};
   const reply=await chrome.runtime.sendMessage({type:'omnium-visualization-request',...route,operation,documentId,payload});
   if(reply?.documentId!==documentId||entry.documentId!==documentId||conversation()!==entry.path)return stale;
   if(!reply.accepted)return reply;
   if(aliases){
    if(reply.states)reply.states=reply.states.map(state=>({...state,id:aliases.get(state.id)||state.id}));
    if(reply.content)reply.content={before:importedFrameText(reply.content.before,aliases),after:importedFrameText(reply.content.after,aliases)};
   }
   if(reply.content?.before===entry.text&&reply.content.after)storeRemoteText(entry,reply.content.after);
   return reply;
  }catch{return stale;}
 }
 // A sandbox can paint its output under an open shadow root or a local
 // frame. Keep the actual nodes for actions. Never follow external embeds.
 const sandboxParents=new WeakMap();
 function sandboxAttached(root){
  while(sandboxParents.has(root)){
   const {parent,frame}=sandboxParents.get(root);
   if(frame&&(!visible(frame)||readVisualizationDocument(frame,true).body!==root))return false;
   if(!frame&&(!layoutVisible(root.host)||root.host.shadowRoot!==root))return false;
   root=parent;
  }
  return true;
 }
 function sandboxSnapshot(attempt){
  const probe={attempt,ready:document.readyState,roots:0,shadows:0,frames:[],controls:0,tags:[]};
  const roots=[],parts=[];
  const visit=(root,depth)=>{
   if(!root||depth>4||probe.roots>=16)return;
   probe.roots++;
   const controls=root.querySelectorAll(responseWidgetSelector);
   probe.controls+=controls.length;
   const text=replyBody(replyContentText(root));
   if(text){parts.push(text);roots.push(root);}
   // Bound traversal on large generated documents. Only public structure,
   // never text, URLs, attributes or values, goes into the diagnostic.
   let remaining=1500;
   const scan=node=>{
    if(--remaining<0)return;
    if(probe.tags.length<12)probe.tags.push(/^[A-Z0-9]{1,15}$/.test(node.tagName)?node.tagName:'other');
    if(node.shadowRoot&&layoutVisible(node)){
     probe.shadows++;sandboxParents.set(node.shadowRoot,{parent:root});visit(node.shadowRoot,depth+1);
    }
    if(node.tagName==='IFRAME'&&visible(node)&&probe.frames.length<4){
     const {body,info}=readVisualizationDocument(node,true);
     probe.frames.push([info.source,info.access,info.ready]);
     if(body){sandboxParents.set(body,{parent:root,frame:node});visit(body,depth+1);}
    }
    for(const child of node.children){if(!remaining)break;scan(child);}
   };
   for(const child of root.children){if(!remaining)break;scan(child);}
  };
  if(document.body){
   probe.visible=layoutVisible(document.body);
   probe.renderedChars=(document.body.innerText||'').trim().length;
   visit(document.body,0);
  }
  return {probe,roots,text:parts.join('\n\n')};
 }
 async function readSandbox(){
  // A loading label, hidden template or empty shell is not a ready signal.
  // Wait for serialized controls, with a bounded fallback for prose-only output.
  for(let attempt=0;;attempt++){
   capturedWidgets.clear();
   const {probe,roots,text}=sandboxSnapshot(attempt);
   if(text.length>160000)return {error:'oversize',probe};
   if(!text.includes('<omnium-widget:')&&attempt<(text?5:20)){await pause(150);continue;}
   if(!text)return {error:probe.frames.length?'nested-empty':probe.renderedChars||probe.controls?'unserialized':'empty',probe};
   sync={id:responseWidgetSession,path:conversation()};
   const {bound}=rememberReplyWidgets({id:responseWidgetSession},text,roots);
   trackSandbox(roots,text);
   return {text,bound,probe};
  }
 }
 // Track only the already captured sandbox. Polling reads control values as
 // before; reserialize dependent output only after a public DOM change/edit.
 let sandboxView;
 function trackSandbox(roots,text){
  sandboxView?.observer?.disconnect();
  const view=sandboxView={roots,text,states:markerSnapshots(text),dirty:false};
  if(typeof MutationObserver!=='undefined'){
   view.observer=new MutationObserver(()=>{view.dirty=true;});
   for(const root of roots)view.observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,
    attributeFilter:['aria-valuenow','aria-valuemax','aria-valuemin','hidden','open','aria-expanded','aria-pressed','aria-selected','aria-hidden','disabled']});
  }
 }
 function updateSandbox(result,force=false){
  const view=sandboxView;
  if(!view||!result.accepted||widgetActionRunning)return result;
  const changed=result.states?.some(state=>{
   const prev=view.states.get(state.id);
   return !prev||state.multiple&&state.options.some((option,i)=>option.selected!==prev.options?.[i]?.selected)||prev.value!==state.value||prev.checked!==state.checked||prev.selected!==state.selected||prev.label!==state.label;
  });
  if(!force&&!view.dirty&&!changed)return result;
  if(view.roots.some(root=>!root.isConnected||!sandboxAttached(root)))return result;
  try{
   const after=view.roots.map(root=>replyBody(replyContentText(root))).filter(Boolean).join('\n\n');
   view.dirty=false;
   if(!after||after===view.text||after.length>160000)return result;
   rememberReplyWidgets({id:responseWidgetSession},after,view.roots);
   result.content={before:view.text,after};
   const states=markerSnapshots(after);
   for(const id of view.states.keys())if(!states.has(id))liveWidgets.delete(id);
   view.text=after;view.states=states;
  }finally{capturedWidgets.clear();}
  return result;
 }
 function frameReceiver(message,sender,respond){
  if(sender.id!==chrome.runtime.id||message?.type!=='omnium-visualization'||message.origin!==location.origin||!Array.isArray(message.indices))return;
  let current=top;
  for(const i of message.indices)current=current?.frames[i];
  if(current!==window)return;
  if(message.operation==='read'){
   void readSandbox().then(respond,()=>respond({error:'serialization'}));return true;
  }
  if(!sync||sync.path!==conversation())return;
  const payload=message.payload;
  if(message.operation==='refresh'&&Array.isArray(payload?.ids)){if(widgetActionRunning){respond({accepted:false});return;}
   respond(updateSandbox({accepted:true,states:widgetStates(payload.ids.slice(0,150))}));return;}
  if(message.operation==='action'){
   void performResponseWidgetAction({...payload,binding:sync.id,path:sync.path})
    .then(result=>updateSandbox(result,payload.action!=='open-options')).then(respond,()=>respond({accepted:false}));return true;
  }
 }
 const visualizationFrames=new WeakMap();
 function visualizationFrame(node){
  if(node.tagName!=='IFRAME')return;
  // Older replies can retain the sandbox without the current layout wrapper.
  // Never use a generic iframe as a readable shell outside that wrapper.
  if(!node.closest('[class*="visualize-paint-gutter"]')){
   const src=node.getAttribute('src')||'';
   if(globalThis.location?.origin!=='https://chatgpt.com'||!/^https:\/\//i.test(src)||node.hasAttribute('srcdoc'))return;
   try{if(!sandboxOrigin(new URL(src).origin))return;}catch{return;}
  }
  // Follow only unambiguous display shells. Keep the original outer node
  // so action recovery verifies the entire chain after a frame remount.
  const wrappers=[];
  let leaf=node,frame=readVisualizationDocument(node);
  while(frame.body&&wrappers.length<3){
   const body=frame.body,child=body.querySelector('iframe');
   if(!child||!visible(child)||body.querySelectorAll('iframe').length!==1||
      body.querySelector(responseWidgetSelector)||(body.innerText||'').trim())break;
   wrappers.push(frame.info);
   leaf=child;frame=readVisualizationDocument(child,true);
  }
  if(wrappers.length)frame.info.wrappers=wrappers;
  const remote=remoteFrames.get(leaf);
  if(remote&&remote.path===conversation()&&remote.origin===frame.info.origin){
   frame.info.relay=remote.status;frame.info.probe=remote.probe;frame.info.bound=remote.bound;
   if(remote.text)frame.text=remote.text;
  }
  return {...frame,node,leaf};
 }
 function readVisualizationDocument(node,nested=false){
  const src=node.getAttribute('src')||'';
  const info={source:node.hasAttribute('srcdoc')?'srcdoc':src?(/^([a-z]+):/i.exec(src)?.[1]||'relative'):'blank',
   sandboxed:node.hasAttribute('sandbox'),allowSameOrigin:node.hasAttribute('sandbox')?
    node.getAttribute('sandbox').split(/\s+/).includes('allow-same-origin'):undefined,access:'unavailable'};
  try{
   if(/^https?:/i.test(src))info.origin=new URL(src).origin;
   const doc=node.contentDocument;
   if(!doc)return {info};
   // A navigated site inside a visualization is not part of the playground.
   if(nested&&doc.URL&&!/^(?:about:(?:blank|srcdoc)(?:[?#]|$)|blob:)/i.test(doc.URL)){
    // document.open/write on a source-less frame can inherit the writer's
    // HTTPS URL. Only accept that shell inside the authorized sandbox.
    if(info.source!=='blank'||!sandboxOrigin(location.origin)||new URL(doc.URL).origin!==location.origin){
     info.access='external';return {info};
    }
    info.inherited=true;
   }
   info.ready=doc.readyState;
   const body=doc.body;
   info.access=body?.childNodes.length?'readable':'empty';
   return {info,body};
  }catch{info.access='blocked';return {info};}
 }
 const framePlaceholder='(Interactive visualization)',frameLoading='(Interactive visualization loading)';
 function frameDiagnostics(node){
  const frame=visualizationFrame(node);
  if(!frame?.body)return frame?.info;
  const {body,info}=frame;
  const controls=body.querySelectorAll(responseWidgetSelector);
  const tags=[];
  let shadows=0;
  // Inspect a small structural sample only. Never log frame text or values.
  const sample=(root,depth)=>{
   for(const child of root.children){
    if(tags.length>=24)break;
    tags.push(child.tagName);
    if(child.shadowRoot)shadows++;
    if(depth<4)sample(child,depth+1);
   }
  };
  sample(body,0);
  return {...info,bodyVisible:layoutVisible(body),tags,shadows,innerControls:controls.length,
   visibleSample:Array.prototype.slice.call(controls,0,20).filter(visible).length,
   nestedFrames:body.querySelectorAll('iframe').length,renderedChars:(body.innerText||'').trim().length};
 }
 function visualizationMarkdown(frame){
  if(frame.text)return frame.text;
  if(frame.info.relay==='permission')return '(Interactive output off · Import → Interactive outputs…)';
  if(!frame.body||frame.info.access!=='readable')return frame.info.access==='empty'?
   frameLoading:'(Interactive visualization unavailable in Omnium)';
  const body=frame.body;
  visualizationFrames.set(body,frame.node);
  const text=replyContentText(body).trim();
  return text||mdEscape((body.innerText||'').trim())||framePlaceholder;
 }
 // Report the same narrow reply roots used by the serializer, including
 // public semantics of controls we cannot yet recognize. No clicks, private
 // component state, input text, HTML dumps, or whole-page scans.
 const widgetDiagnosticSelector='button,input,select,textarea,iframe,[role],[aria-checked],[aria-valuenow],[aria-haspopup],[data-state],[tabindex]';
 function publishWidgetDiagnostics(job,roots,text,route){
  const valid=unique(roots.filter(root=>root?.nodeType===1&&layoutVisible(root)));
  if(!valid.length)return;
  const nodes=unique(valid.flatMap(root=>[...(root.matches(widgetDiagnosticSelector)?[root]:[]),...root.querySelectorAll(widgetDiagnosticSelector)]));
  const candidates=nodes.filter(node=>visible(node)||node.matches(responseWidgetSelector)).slice(0,40);
  const controls=candidates.map(node=>{
   const attrs=diagnosticAttributes(node);
   const root=valid.find(root=>root.contains(node));
   const previous=responseWidgetScope;responseWidgetScope=root;
   let recognized;try{recognized=responseWidget(node,false)?.kind||null;}finally{responseWidgetScope=previous;}
   return {tag:node.tagName,attrs,frame:frameDiagnostics(node),visible:visible(node),matched:node.matches(responseWidgetSelector),recognized,
    text:node.matches('input,textarea')?'':widgetString(node.textContent).slice(0,90),
    className:String(node.className||'').slice(0,120),parent:node.parentElement?.tagName,parentClass:String(node.parentElement?.className||'').slice(0,120),shadow:!!node.shadowRoot};
  });
  const snapshot=JSON.stringify({route,roots:valid.slice(0,8).map(root=>({tag:root.tagName,className:String(root.className||'').slice(0,120),shadow:!!root.shadowRoot})),candidates:nodes.length,matched:nodes.filter(node=>node.matches(responseWidgetSelector)).length,serialized:(text.match(/<omnium-widget:/g)||[]).length,controls});
  if(snapshot===job.widgetDiagnostic)return;
  job.widgetDiagnostic=snapshot;
  void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG widget-dom '+snapshot.slice(0,16000)});
 }
 // Exact resource row tokens exclude descendant hover/focus variants.
 // Preserve explicit semantic color without importing the source application's CSS.
 const colorValue=value=>{
  const color=String(value||'').trim();
  return /^(?:#[0-9a-f]{3,8}|(?:rgba?|oklch|oklab|color)\([a-z0-9.%+\-\s,/]+\))$/i.test(color)&&color.length<=100?color:'';
 };
 function chromaticColor(color){
  if(/^rgba?\(/i.test(color)){const nums=color.match(/-?\d+(?:\.\d+)?/g)?.map(Number)||[];return nums.length>=3&&Math.max(...nums.slice(0,3))-Math.min(...nums.slice(0,3))>=12&&(nums[3]===undefined||nums[3]>0);}
  if(/^oklch\(/i.test(color)){const nums=color.match(/-?\d+(?:\.\d+)?/g)?.map(Number)||[];return nums[1]>=0.025;}
  if(/^oklab\(/i.test(color)){const nums=color.match(/-?\d+(?:\.\d+)?/g)?.map(Number)||[];return Math.hypot(nums[1]||0,nums[2]||0)>=0.025;}
  if(/^color\(/i.test(color)){const nums=color.replace(/^color\([a-z0-9-]+\s+/i,'').match(/-?\d+(?:\.\d+)?/g)?.map(Number)||[];return nums.length>=3&&Math.max(...nums.slice(0,3))-Math.min(...nums.slice(0,3))>=0.045;}
  if(/^#[0-9a-f]{6}$/i.test(color)){const nums=color.slice(1).match(/../g).map(s=>parseInt(s,16));return Math.max(...nums)-Math.min(...nums)>=12;}
  return false;
 }
 function coloredTextMarkdown(node,value){
  // Restrict markers to leaf inline text, never nest a link or other control.
  if(!node.matches('span,strong,b,em,i,small,mark,p')||node.querySelector('a,button,input,[role="link"],[role="button"],pre,code,img,svg,strong,b,em,i')||value.includes('omnium-style:')||!value.trim()||value.length>1000)return value;
  const style=getComputedStyle(node),parent=node.parentElement&&getComputedStyle(node.parentElement);
  const color=colorValue(style.color),background=colorValue(style.backgroundColor);
  const badge=chromaticColor(background)||Boolean(chromaticColor(color)&&background&&background!=='rgba(0, 0, 0, 0)'&&background!=='rgb(0 0 0 / 0)'&&parseFloat(style.borderRadius)>0);
  const explicit=chromaticColor(color)&&color!==colorValue(parent?.color);
  if(!badge&&!explicit)return value;
  const body=value.trim().replace(/(?<!\\)[\[\]]/g,ch=>'\\'+ch);
  const metadata={...(color?{color}:{}),...(badge&&background?{background}:{}),...(badge?{badge:true}:{})};
  return value.slice(0,value.indexOf(value.trim()))+'['+body+'](<#> "omnium-style:'+encodeURIComponent(JSON.stringify(metadata))+'")'+value.slice(value.indexOf(value.trim())+value.trim().length);
 }
 const resourceRowSelector='[class~="group/resource-row"],[class~="group/resource-card"]';
 const mediaSelector='img,audio,video,iframe';
 // Only a visible media-bearing button is response content; arbitrary
 // toolbars, navigation and other controls remain excluded.
 const mediaButton=node=>node.matches('button,[role="button"]')&&[...node.querySelectorAll(mediaSelector)].some(layoutVisible);
 const hasReplyMedia=node=>node.matches(mediaSelector)&&layoutVisible(node)||[...node.querySelectorAll(mediaSelector)].some(layoutVisible);
 const semanticSelector='span[style],span[class],mark,small,[data-testid*="badge" i],h1,h2,h3,h4,h5,h6,strong,b,em,i,s,del,strike,a,[role="link"],button[aria-label="Download file"],[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i],pre,code,ul,ol,li,blockquote,table,hr,br,img,audio,video,iframe,'+mathSelector+','+citationSelector+','+responseWidgetSelector;
 const blockTag=/^(DETAILS|DIV|P|SECTION|ARTICLE|H[1-6]|PRE|UL|OL|LI|BLOCKQUOTE|TABLE|HR)$/;
 const excluded=node=>!layoutVisible(node)||node.matches(chromeOnly+',script,style,svg,button,input,[aria-hidden="true"],[hidden],.sr-only');
 const mdEscape=value=>value.replace(/([\\`*_~])/g,'\\$1');
 // Merge equivalent formatting at inline sibling boundaries, including
 // transparent spans around individual rich-text runs. Text nodes escape
 // literal delimiters, and code/math/link bodies are serialized atomically.
 function appendInline(left,right){
  if(!left||!right)return left+right;
  for(const marker of ['**','~~','*']){
   const ch=marker[0],n=marker.length,at=left.length-n;
   if(!left.endsWith(marker)||!right.startsWith(marker)||left[at-1]===ch||right[n]===ch||left[at-1]==='\\')continue;
   let before=left.slice(0,at),after=right.slice(n);
   // A literal escaped underscore split into its own formatted span is
   // safe unescaped when joining two alphanumeric parts of the same word.
   if(/[\p{L}\p{N}]\\_$/u.test(before.slice(-4))&&/^[\p{L}\p{N}]/u.test(after))before=before.slice(0,-2)+'_';
   if(/[\p{L}\p{N}]$/u.test(before.slice(-2))&&/^\\_[\p{L}\p{N}]/u.test(after))after=after.slice(1);
   return before+after;
  }
  return left+right;
 }
 const rawText=node=>node.nodeType===3?String(node.nodeValue??''):node.nodeType===1&&!excluded(node)?[...node.childNodes].map(rawText).join(''):'';
 const tick='\x60';
 const codeCopySelector='button[aria-label="Copy code"],button[title="Copy code"],button[data-testid="copy-code-button"],button[aria-label="Copy"],button[title="Copy"]';
 function codeHeader(container,body){
  const [header,content]=container.children;
  if(container.children.length!==2||!content.contains(body)||header.querySelector('pre,code')||
    !(header.matches(codeCopySelector)||header.querySelector(codeCopySelector)))return;
  return normalized([...header.childNodes].map(rawText).join(''));
 }
 function codeBody(branch){
  let node=branch;
  while(node){
   if(node.matches('pre,code'))return node;
   if(!node.matches('div,section')||node.children.length!==1)return;
   node=node.children[0];
  }
 }
 function fencedCode(pre,header){
  const code=pre.querySelector('code')||pre;
  const body=rawText(code).replace(/\r\n/g,'\n');
  const fence=tick.repeat(Math.max(3,...(body.match(/`+/g)||[]).map(run=>run.length+1)));
  const explicit=(code.getAttribute('class')||'').match(/(?:^|\s)language-([\w+#.-]+)/)?.[1]||code.getAttribute('data-language')||pre.getAttribute('data-language');
  const label=header??(code!==pre?codeHeader(pre,code):undefined);
  const language=explicit||(/^plain text$/i.test(label||'')?'text':/^code$/i.test(label||'')?'':label);
  return fence+(/^[\w+#.-]+$/.test(language||'')?language.toLowerCase():'')+'\n'+body+(body.endsWith('\n')?'':'\n')+fence;
 }

 function fileDomDiagnostics(root){
  const selector='[role="link"],button[aria-label="Download file"],button[aria-label^="Open preview of "]';
  const nodes=[...(root.matches(selector)?[root]:[]),...root.querySelectorAll(selector)].slice(0,20);
  return nodes.map(node=>({tag:node.tagName,label:normalized(node.getAttribute('aria-label')||node.textContent).slice(0,150),
   row:!!node.closest(resourceRowSelector),visible:layoutVisible(node)}));
 }
 const nativeFileSelector='[role="link"],button[aria-label="Download file"]';
 function fileControlName(node){
  const row=node.closest(resourceRowSelector),preview=row?.querySelector('button[aria-label^="Open preview of "]');
  return preview?.getAttribute('aria-label')?.replace(/^Open preview of\s+/i,'')||
   normalized(node.closest('p,[role="listitem"],li,tr,[role="row"]')?.innerText||node.closest('p,[role="listitem"],li,tr,[role="row"]')?.textContent||'').match(/[A-Za-z0-9_.-]+\.(?:pdf|xlsx?|docx?|pptx?|zip|csv|txt|json)\b/i)?.[0]||'';
 }
 function rememberFileAction(node,name){
  let id=fileActionIds.get(node);
  if(!id){id=crypto.randomUUID();fileActionIds.set(node,id);}
  const scopes=unique([node.closest(resourceRowSelector),node.closest('p,[role="listitem"],li,tr,[role="row"]'),node.closest(contentSelector),node.closest(actionWrapperSelector)].filter(Boolean));
  fileActionNodes.set(id,{node,name,label:normalized(node.getAttribute('aria-label')||node.innerText||node.textContent),scopes,path:conversation()});
  while(fileActionNodes.size>200)fileActionNodes.delete(fileActionNodes.keys().next().value);
 }
 function resolveFileAction(entry){
  if(!entry||entry.path!==conversation())return;
  const matches=node=>visible(node)&&node.matches(nativeFileSelector)&&!node.disabled&&node.getAttribute('aria-disabled')!=='true'&&
   normalized(node.getAttribute('aria-label')||node.innerText||node.textContent)===entry.label&&fileControlName(node)===entry.name;
  if(matches(entry.node))return entry.node;
  for(const scope of entry.scopes){
   if(!scope.isConnected)continue;
   const candidates=[...scope.querySelectorAll(nativeFileSelector)].filter(matches);
   if(candidates.length===1)return candidates[0];
   if(candidates.length>1)return;
  }
 }
 function fileArtifactMarkdown(node){
  const markedCard=node.closest('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')||
   (node.matches('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')?node:null);
  const row=node.closest('tr,[role="row"]');
  // Native resource cards keep the filename on the preview control and the
  // download action on a separate button within the same resource row.
  const resourceRow=node.closest(resourceRowSelector);
  const context=node.closest('p,[role="listitem"],li');
  const rowText=normalized((row||resourceRow||context)?.innerText||(row||resourceRow||context)?.textContent||'');
  const rowName=String(row?.querySelector('td,[role="cell"]')?.innerText||'').trim();
  const card=markedCard||resourceRow||(/\.(?:pdf|xlsx?|docx?|pptx?|zip)(?:\b|$)/i.test(rowText)&&/download/i.test(rowText)?row:null);
  const root=card||node;
  const anchor=node.matches('a[href],[role="link"][href]')?node:root.querySelector('a[href],[role="link"][href]');
  const attr=name=>node.getAttribute(name)||card?.getAttribute(name)||root.getAttribute(name)||
   root.querySelector('['+name+']')?.getAttribute(name)||'';
  // Native file cards may keep metadata in React props instead of DOM attributes.
  // Read only bounded named fields; never inspect or invoke event handlers.
  const reactProps=target=>{
   if(!target)return [];
   const sources=[];
   const key=Object.keys(target).find(name=>name.indexOf('__reactProps')===0);
   const value=key&&target[key];
   if(value&&typeof value==='object')sources.push(value);
   // React 19 may keep host props on the Fiber rather than the DOM expando.
   // Read bounded memoized/pending props only; never inspect or invoke handlers.
   const fiberKey=Object.keys(target).find(name=>name.indexOf('__reactFiber')===0||name.indexOf('__reactInternalInstance')===0);
   let fiber=fiberKey&&target[fiberKey];
   for(let depth=0;fiber&&depth<6;depth++,fiber=fiber.return){
    for(const candidate of [fiber.memoizedProps,fiber.pendingProps]){
     if(candidate&&typeof candidate==='object'&&!sources.includes(candidate))sources.push(candidate);
    }
   }
   return sources;
  };
  const propTargets=[node,card,root].filter(Boolean);
  for(let parent=node.parentElement,depth=0;parent&&depth<4;parent=parent.parentElement,depth++)propTargets.push(parent);
  const metadataSources=propTargets.flatMap(reactProps);
  for(const source of [...metadataSources])for(const [key,value] of Object.entries(source))
   if(/file|artifact|attachment|document/i.test(key)&&value&&typeof value==='object')metadataSources.push(value);
  const propValue=names=>{
   for(const source of metadataSources)for(const name of names){
    const value=source[name];
    if(typeof value==='string'&&value.trim())return value.trim();
    if(typeof value==='number'&&Number.isSafeInteger(value)&&value>=0)return String(value);
   }
   return '';
  };
  const raw=anchor?.getAttribute('href')||attr('data-download-url')||attr('data-url')||attr('data-href')||
   attr('data-d-href')||attr('data-d-url')||
   propValue(['downloadUrl','download_url','url','href','fileUrl','file_url'])||'';
  const fileId=attr('data-file-id')||attr('data-id')||propValue(['fileId','file_id','attachmentId','attachment_id','artifactId','artifact_id']);
  let url;
  try{
   if(/^sandbox:/i.test(raw)){
    // Sandbox downloads are host-managed file references, not web URLs.
    // Accept only files inside the generated /mnt/data directory.
    const match=raw.match(/^sandbox:\/mnt\/data\/([A-Za-z0-9._/-]+)$/i);
    if(!match||match[1].split('/').some(part=>!part||part==='.'||part==='..'))return '';
    url=new URL(raw);
   }else if(raw)url=new URL(raw,location.href);
   // ChatGPT sometimes exposes the file identity on its card and keeps the
   // actual download action in an event handler rather than an anchor. The
   // authenticated backend download route is stable across page reloads.
   if((!url||url.protocol==='blob:'||url.protocol==='data:')&&fileId)
    url=new URL('/backend-api/files/'+encodeURIComponent(fileId)+'/download',location.origin);
  }catch{return '';}
  let action=false;
  const preview=node.closest(resourceRowSelector)?.querySelector('button[aria-label^="Open preview of "]');
  const previewName=preview?.getAttribute('aria-label')?.replace(/^Open preview of\s+/i,'')||'';
  const actionName=rowName||previewName||rowText.match(/[A-Za-z0-9_.-]+\.(?:pdf|xlsx?|docx?|pptx?|zip|csv|txt|json)\b/i)?.[0]||'';
  const actionLabel=normalized(node.getAttribute('aria-label')||node.innerText||node.textContent);
  const nativeDownloadAction=(node.matches('[role="link"]')&&/^download(?:\s+(?:pdf|excel|xlsx|docx|word))?$/i.test(actionLabel)||node.matches('button[aria-label="Download file"]'))&&
   /\.(?:pdf|xlsx?|docx?|pptx?|zip|csv|txt|json)$/i.test(actionName);
  // A generic React URL prop can point at the conversation, not the download.
  // Prefer the live native control unless the URL is a durable file destination.
  const durableFileUrl=Boolean(url&&(
   url.protocol==='sandbox:'||
   (url.protocol==='https:'&&(
    url.hostname==='files.oaiusercontent.com'||
    /\/backend-api\/files\//i.test(url.pathname)||
    /\.(?:pdf|xlsx?|docx?|pptx?|zip|csv|txt|json)$/i.test(url.pathname)||
    anchor?.hasAttribute('download')
   ))
  ));
  if(nativeDownloadAction&&!fileId&&!durableFileUrl){
   url=undefined;
   rememberFileAction(node,actionName);
   url=new URL('#',location.href);action=true;
  }
  if(!action&&!url&&!fileId&&node.matches('[role="link"]')){
   if(nativeDownloadAction){
    rememberFileAction(node,actionName);
    url=new URL('#',location.href);action=true;
   }
  }
  if(!url||(url.protocol!=='https:'&&url.protocol!=='sandbox:'&&!(action&&url.protocol==='omnium-file-action:')))return '';
  if(url.protocol==='sandbox:'&&(url.search||url.hash||!url.pathname.startsWith('/mnt/data/')))return '';
  if(action&&!fileActionIds.get(node))return '';
  const knownExtensions=new Set(['pdf','txt','md','csv','json','doc','docx','xls','xlsx','ppt','pptx','zip','html','xml','rtf','odt','ods','odp']);
  const cardText=String(root.innerText||root.textContent||'');
  const visibleName=node.getAttribute('download')||attr('data-file-name')||attr('data-filename')||
   rowName||previewName||actionName||propValue(['fileName','file_name','filename','name'])||cardText.match(/[A-Za-z0-9_.-]+\.(?:pdf|xlsx?|docx?|pptx?|zip|csv|txt|json)\b/i)?.[0]||node.getAttribute('title')||node.getAttribute('aria-label')||'';
  const fromPath=url.pathname.split('/').filter(Boolean).at(-1)||'download';
  let decodedPath=fromPath;
  try{decodedPath=decodeURIComponent(fromPath);}catch{}
  const name=String(visibleName||decodedPath).split(/[\\/]/).at(-1).replace(/[\0-\x1f\x7f]/g,'').trim().slice(0,255)||'download';
  const extension=(name.match(/\.([a-z0-9]{1,12})$/i)||[])[1]?.toLowerCase();
  const download=url.protocol==='sandbox:'||Boolean(card)||Boolean(fileId)||Boolean(anchor?.hasAttribute('download'))||
   node.matches('[data-testid*="download" i],[aria-label*="download" i],[title*="download" i]')||
   knownExtensions.has(extension)||url.pathname.includes('/backend-api/files/')||url.hostname==='files.oaiusercontent.com';
  if(!download)return '';
  const known={pdf:'application/pdf',txt:'text/plain',md:'text/markdown',csv:'text/csv',json:'application/json',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',doc:'application/msword',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',xls:'application/vnd.ms-excel',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',ppt:'application/vnd.ms-powerpoint',zip:'application/zip',html:'text/html',xml:'application/xml'};
  const mimeType=attr('data-mime-type')||attr('data-content-type')||attr('data-file-type')||propValue(['mimeType','mime_type','contentType','content_type'])||known[extension]||'';
  const rawSize=attr('data-file-size')||attr('data-size')||attr('data-bytes')||propValue(['size','fileSize','file_size','bytes']);
  const size=rawSize&&/^\d+$/.test(rawSize)?Number(rawSize):undefined;
  const id=fileId||url.origin+url.pathname;
  const kind=card&&/artifact/i.test(card.getAttribute('data-testid')||'')?'artifact':'file';
  const presentation=resourceRow?'card':node.matches('[role="link"],a')?'inline':undefined;
  const icon=resourceRow&&preview?.querySelector('svg');
  const iconColor=icon?colorValue(getComputedStyle(icon).color):'';
  const metadata={id:action?fileActionIds.get(node):id,name,kind,...(presentation?{presentation}:{}),...(chromaticColor(iconColor)?{iconColor}:{}),...(action?{action:true}:{}),...(mimeType.includes('/')?{mimeType}:{}),...(Number.isSafeInteger(size)&&size>=0?{size}:{})};
  const marker='omnium-file:'+encodeURIComponent(JSON.stringify(metadata));
  const displayName=presentation==='inline'?(normalized(node.innerText||node.textContent)||actionLabel||name):name;
  const label=mdEscape(displayName).replace(/\\_/g,'_').replace(/[\[\]]/g,ch=>'\\'+ch);
  return '['+label+'](<'+(action?'#':url.href).replace(/[<>\s]/g,ch=>encodeURIComponent(ch))+'> "'+marker+'")';
 }
 function citationMarkdown(node){
  const anchors=node.matches('a[href]')?[node]:[...node.querySelectorAll('a[href]')];
  const links=[];
  for(const anchor of anchors){
   if(excluded(anchor))continue;
   let url;
   try{url=new URL(anchor.getAttribute('href'));}catch{continue;}
   if(url.protocol!=='https:'&&url.protocol!=='http:')continue;
   const label=normalized(rawText(anchor))||url.hostname;
   const title=normalized(anchor.getAttribute('title')||anchor.getAttribute('aria-label')||label);
   const safeLabel=mdEscape(label).replace(/[\[\]]/g,'\\$&');
   const safeTitle=title.slice(0,240).replace(/[\\"]/g,'\\$&');
   links.push('['+safeLabel+'](<'+url.href.replace(/[<>\s]/g,char=>encodeURIComponent(char))+'> "omnium-citation:'+safeTitle+'")');
  }
  return links.join(' ');
 }
 function joinResponseBlocks(parts){
  const cardBlock=part=>part.trim().split('\n').every(line=>/\]\(<[^>]+> "omnium-file:[^"]*%22presentation%22%3A%22card%22[^"]*"\)$/.test(line));
  const imageBlock=part=>{const value=part.trim();return value.startsWith('![')&&value.includes('](<https://')&&/"omnium-media:(?:image|embed)(?::[^"]+)?"\)$/.test(value);};
  return parts.reduce((out,part,index)=>out+(index?(imageBlock(parts[index-1])&&imageBlock(part)?' ':cardBlock(parts[index-1])&&cardBlock(part)?'\n':'\n\n'):'')+part,'');
 }
 function markdown(node){
  if(node.nodeType===3)return mdEscape(String(node.nodeValue??'').replace(/[\t\r\n ]+/g,' '));
  if(node.nodeType!==1)return '';
  if(nativeTurnToolbar(node))return '';
  if(node.matches(resourceRowSelector)){
   const files=[...node.querySelectorAll('button[aria-label="Download file"]')].map(fileArtifactMarkdown).filter(Boolean);
   if(files.length)return '\n\n'+files.join('\n')+'\n\n';
  }
  if(node.nodeType===1&&node.matches('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')){
   const file=fileArtifactMarkdown(node);
   if(file)return file;
  }
  const widget=responseWidgetMarkdown(node);if(widget)return widget;
  if(node.tagName==='LABEL'){
   const linked=node.control;
   if(linked&&!node.contains(linked)&&responseWidgetScope?.contains(linked)){const state=responseWidget(linked);if(state?.kind==='choice'&&widgetString(node.textContent)===state.label)return '';}
   const choices=[...node.querySelectorAll('input[type="checkbox"],input[type="radio"],[role="checkbox"],[role="radio"],[role="switch"]')];
   if(choices.length===1){const state=responseWidget(choices[0]);if(state&&widgetString(node.textContent)===state.label)return responseWidgetMarkdown(choices[0]);}
  }
  if(excluded(node)&&!(node.matches('nav[role="tablist"],div[role="status"],span[role="status"]')&&sandboxOrigin(globalThis.location?.origin)&&visible(node)&&!node.matches('[hidden],.sr-only'))){
   if(node.matches('button,[role="button"]')&&layoutVisible(node)){
    const file=fileArtifactMarkdown(node);
    if(file)return file;
    return [...node.querySelectorAll('img,audio,video,iframe')].map(markdown).filter(Boolean).join('\n\n');
   }
   return '';
  }
  if(node.matches(citationSelector)){
   const citation=citationMarkdown(node);
   if(citation)return citation;
  }
  const tag=node.tagName.toUpperCase();
  const children=()=>[...node.childNodes].reduce((value,child)=>appendInline(value,markdown(child)),'');
  const blocks=()=>{
   const out=[];let inline='';
   const flush=()=>{if(inline.trim())out.push(inline.trim());inline='';};
   const nodes=[...node.childNodes];
   for(let index=0;index<nodes.length;index++){
    const child=nodes[index];
    const next=nodes[index+1];
    // Some layouts put the visible generic label beside a bare CODE element
    // and mount the copy actions elsewhere. The label and multiline body
    // together identify a code block even without a PRE or a local toolbar.
    if(child.nodeType===1&&next?.nodeType===1&&child.matches('div,span')&&
      !child.querySelector('pre,code')&&!excluded(child)){
     const label=normalized(rawText(child));
     if(/^(code|plain text)$/i.test(label)){
      const code=codeBody(next);
      if(code&&!excluded(code)&&(code.tagName==='PRE'||/[\r\n]/.test(rawText(code)))){
       flush();out.push(fencedCode(code,label));index++;continue;
      }
     }
    }
    if(child.nodeType===1&&(blockTag.test(child.tagName.toUpperCase())||child.matches(resourceRowSelector)||child.matches('.katex-display')||child.matches('math[display="block"]'))){flush();const value=markdown(child);if(value.trim())out.push(value.trim());}
    else inline=appendInline(inline,markdown(child));
   }
   flush();return joinResponseBlocks(out);
  };
  const wrap=marker=>{
   const value=coloredTextMarkdown(node,children().replace(/([\p{L}\p{N}])\\_(?=[\p{L}\p{N}])/gu,'$1_'));
   const body=value.trim();return body?value.slice(0,value.indexOf(body))+marker+body+marker+value.slice(value.indexOf(body)+body.length):value;
  };
  // Encode presentation only for the linked visualization, never import its HTML.
  if(responseWidgetScope&&sandboxOrigin(globalThis.location?.origin)){
   if(tag==='DETAILS'){
    const summary=[...node.children].find(child=>child.tagName==='SUMMARY');
    const header=summary?markdown(summary):'';
    if(!node.hasAttribute('open'))return header;
    const body=[...node.childNodes].filter(child=>child!==summary).map(child=>child.tagName==='DETAILS'?'\n\n'+markdown(child)+'\n\n':markdown(child)).join('').trim();
    return header+(body?'\n\n'+body.split('\n').map(line=>line?'[](omnium-surface:indent)'+line:line).join('\n'):'');
   }
   if(node.matches('[role="progressbar"]')&&node.hasAttribute('aria-valuenow')){
    const min=Number(node.getAttribute('aria-valuemin')??0),max=Number(node.getAttribute('aria-valuemax')??100),value=Number(node.getAttribute('aria-valuenow'));
    if(Number.isFinite(value)&&Number.isFinite(max-min)&&max>min){
     const percent=Math.round(100*Math.max(0,Math.min(1,(value-min)/(max-min))));
     return '['+percent+'%](omnium-surface:progress-'+percent+')';
    }
   }
   if(tag==='DIV'&&node.matches('[class~="card"]')){
    const body=blocks().trim();
    if(body&&!body.includes('```'))return '[](omnium-surface:card)'+body.replace(/\n+/g,' · ');
    return body;
   }
   if(node.matches('[role="tablist"]'))return [...node.children].map(markdown).filter(Boolean).join(' ');
  }
  if(/^H[1-6]$/.test(tag))return '#'.repeat(Number(tag[1]))+' '+children().trim();
  if(tag==='STRONG'||tag==='B')return wrap('**');
  if(tag==='EM'||tag==='I')return wrap('*');
  if(tag==='S'||tag==='DEL'||tag==='STRIKE')return wrap('~~');
  if(tag==='BR')return '  \n';
  if(tag==='HR')return '---';
  if(tag==='A'||node.matches('[role="link"]')){
   const file=fileArtifactMarkdown(node);
   if(file)return file;
   if(node.querySelector('img,audio,video'))return children();
   const value=children(),label=value.trim(),href=node.getAttribute('href')||'';
   return /^(https?:\/\/|mailto:)/i.test(href)&&label?value.slice(0,value.indexOf(label))+'['+label+']('+href.replace(/[\s()]/g,ch=>encodeURIComponent(ch))+')'+value.slice(value.indexOf(label)+label.length):value;
  }
  if(tag==='IFRAME'){
   if(responseWidgetScope&&!visualizationFrames.has(responseWidgetScope)){
    const frame=visualizationFrame(node);
    if(frame)return '\n\n'+visualizationMarkdown(frame)+'\n\n';
   }
   const allowedHosts=new Set(['youtube.com','www.youtube.com','youtube-nocookie.com','www.youtube-nocookie.com','player.vimeo.com','www.dailymotion.com','player.twitch.tv']);
   try{
    const url=new URL(node.getAttribute('src')||'',location.href),host=url.hostname.toLowerCase();
    if(url.protocol!=='https:'||!allowedHosts.has(host))return '';
    const provider=host.includes('youtube')?'youtube':host.includes('vimeo')?'vimeo':host.includes('dailymotion')?'dailymotion':'twitch';
    const metadata={version:1,kind:'embed',provider,width:Number(node.getAttribute('width'))>0?Number(node.getAttribute('width')):undefined,height:Number(node.getAttribute('height'))>0?Number(node.getAttribute('height')):undefined,allowFullscreen:node.hasAttribute('allowfullscreen')};
    const label=mdEscape((node.getAttribute('title')||'Embedded video').replace(/\s+/g,' ')).replace(/[\[\]]/g,ch=>'\\'+ch);
    return '!['+label+'](<'+url.href.replace(/[<>\s]/g,ch=>encodeURIComponent(ch))+'> "omnium-media:embed:'+encodeURIComponent(JSON.stringify(metadata))+'")';
   }catch{return '';}
  }
  if(['IMG','AUDIO','VIDEO'].includes(tag)){
   const kind=tag==='IMG'?'image':tag.toLowerCase();
   const label=node.getAttribute('alt')||node.getAttribute('aria-label')||kind;
   // The actual selected source is preferred; lazy/native source children
   // may supply a usable URL before the media element starts playback.
   const safeMediaUrl=value=>{try{const url=new URL(value,location.href);return url.protocol==='https:'&&!url.username&&!url.password?url.href:undefined;}catch{}};
   const sourceNodes=[...node.querySelectorAll('source[src]')];
   const sources=[node.currentSrc,node.getAttribute('src'),...sourceNodes.map(source=>source.getAttribute('src'))]
    .map((source,index)=>{const url=source&&safeMediaUrl(source);if(!url)return undefined;const type=index>1?sourceNodes[index-2]?.getAttribute('type'):undefined;return {url,...(type?{type}:{})};})
    .filter((source,index,all)=>source&&all.findIndex(item=>item?.url===source.url)===index);
   if(sources.length){
    const poster=kind==='video'?safeMediaUrl(node.getAttribute('poster')):undefined;
    const metadata={version:1,kind,sources,...(poster?{poster}:{}),
     tracks:[...node.querySelectorAll('track[src]')].flatMap(track=>{const src=safeMediaUrl(track.getAttribute('src'));return src?[{src,...(track.getAttribute('kind')?{kind:track.getAttribute('kind')}:{ }),...(track.getAttribute('srclang')?{srclang:track.getAttribute('srclang')}:{ }),...(track.getAttribute('label')?{label:track.getAttribute('label')}:{ }),...(track.hasAttribute('default')?{default:true}:{})}]:[];}),
     ...(Number(node.getAttribute('width'))>0?{width:Number(node.getAttribute('width'))}:{}),...(Number(node.getAttribute('height'))>0?{height:Number(node.getAttribute('height'))}:{})};
    const title=kind==='image'?'omnium-media:image':'omnium-media:'+kind+':'+encodeURIComponent(JSON.stringify(metadata));
    return '!['+mdEscape(label.replace(/\s+/g,' ')).replace(/[\[\]]/g,ch=>'\\'+ch)+'](<'+sources[0].url.replace(/[<>\s]/g,ch=>encodeURIComponent(ch))+'> "'+title+'")';
   }
   return mdEscape(label);
  }
  if(node.matches(mathSelector)){
   const annotation=node.querySelector('annotation[encoding="application/x-tex"]');
   const tex=annotation?.textContent??(annotation?rawText(annotation):'');
   if(tex){
    const display=node.matches('.katex-display,math[display="block"]')||Boolean(node.querySelector('math[display="block"]'))||(/\r?\n/.test(tex)&&/\\begin\{[a-zA-Z*]+\}/.test(tex));
    return display?'$$'+tex+'$$':'$'+tex+'$';
   }
   // Source may be absent from an unfinished/alternate public layout.
   // Preserve the visible math rather than duplicating hidden MathML.
   if(node.matches('math'))return mdEscape(rawText(node));
  }
  if(tag==='PRE')return fencedCode(node);
  if((tag==='DIV'||tag==='SECTION')&&node.children.length===2){
   const [heading,content]=node.children;
   if(heading.querySelector(codeCopySelector)){
    const code=codeBody(content);
    const header=code?codeHeader(node,code):undefined;
    if(code&&header!==undefined)return fencedCode(code,header);
   }
  }
  if(tag==='CODE'){
   const body=rawText(node).replace(/\r\n/g,'\n');
   const fence=tick.repeat(Math.max(1,...(body.match(/`+/g)||[]).map(run=>run.length+1)));
   return fence+(body.startsWith(tick)||body.endsWith(tick)?' '+body+' ':body)+fence;
  }
  if(tag==='UL'||tag==='OL'){
   const start=Number(node.getAttribute('start')||1);
   return [...node.children].filter(child=>child.tagName==='LI'&&!excluded(child)).map((item,i)=>{
    const marker=tag==='OL'?(start+i)+'. ':'- ';
    const parts=[];let inline='';
    const flush=()=>{if(inline.trim())parts.push(inline.trim());inline='';};
    for(const child of item.childNodes){
     if(child.nodeType===1&&['UL','OL','P','DIV','PRE','BLOCKQUOTE'].includes(child.tagName)){flush();const value=markdown(child);if(value.trim())parts.push(value.trim());}
     else inline=appendInline(inline,markdown(child));
    }
    flush();
    const check=item.querySelector('input[type="checkbox"]');
    const body=(check&&!responseWidget(check)?(check.checked||check.getAttribute('checked')!==null?'[x] ':'[ ] '):'')+parts.join('\n');
    return marker+body.replace(/\n/g,'\n'+' '.repeat(marker.length));
   }).join('\n');
  }
  if(tag==='BLOCKQUOTE')return blocks().split('\n').map(line=>'> '+line).join('\n');
  if(tag==='TABLE'){
   const rows=[...node.querySelectorAll('tr')].filter(row=>!excluded(row)).map(row=>[...row.children].filter(cell=>['TH','TD'].includes(cell.tagName)).map(cell=>childrenForCell(cell)));
   if(!rows.length)return '';
   const width=Math.max(...rows.map(row=>row.length));
   if(!width)return '';
   const line=row=>'| '+Array.from({length:width},(_,i)=>row[i]||'').join(' | ')+' |';
   return [line(rows[0]),line(Array(width).fill('---')),...rows.slice(1).map(line)].join('\n');
  }
  if(tag==='BODY')return blocks();
  if(blockTag.test(tag))return coloredTextMarkdown(node,blocks());
  return coloredTextMarkdown(node,children());
 }
 function childrenForCell(cell){return markdown(cell).trim().replace(/\|/g,'\\|').replace(/\n+/g,' ');}
 function contentText(node,formatted=true){
  if(node.nodeType===3)return String(node.nodeValue??'');
  if(!layoutVisible(node)||nativeTurnToolbar(node))return '';
  if(formatted&&node.matches(responseWidgetSelector)){const widget=responseWidgetMarkdown(node);if(widget)return widget;}
  if(node.matches(chromeOnly))return formatted?markdown(node):'';
  if(formatted&&(node.tagName==='BODY'||node.matches(semanticSelector)||node.querySelector(semanticSelector)))return markdown(node);
  // Fast path: normal rendered prose. Recursion is limited to the small
  // selected response branch, and only needed to remove nested controls.
  if(visible(node)&&!node.querySelector(chromeOnly))return textOf(node);
  return [...node.childNodes].map(child=>contentText(child,formatted)).filter(t=>t.trim()).join('\n');
 }
 // During generation ChatGPT can render the assistant body before its turn
 // receives the response toolbar/author markers used by readTurns(). Capture
 // only the first visible message body after the exact correlated user turn.
 function streamingAssistantTextAfter(userRecord,captureUnique){
  if(!userRecord?.node?.isConnected)return '';
  // Do not wait for ChatGPT to add a turn wrapper, author marker or action
  // toolbar. The rendered message body itself is enough to observe streaming.
  // Anchor it to the exact submitted user turn and inspect only later visible
  // message-content nodes, in document order.
  const afterUser=node=>node!==userRecord.node&&!userRecord.node.contains(node)&&!node.contains(userRecord.node)&&
   Boolean(userRecord.node.compareDocumentPosition(node)&4);
  const candidates=visibleMatches(document,contentSelector).filter(node=>
   afterUser(node)&&!node.closest('nav,aside,header,footer,[role="navigation"],[role="dialog"],[role="menu"],[role="toolbar"],form,[data-testid="composer"],[data-testid="chat-composer"]'));
  for(const content of candidates){
   const value=replyContentText(content).trim();
   if(value){if(captureUnique){const roots=candidates.filter(node=>!candidates.some(other=>other!==node&&other.contains(node)));if(roots.length===1)captureUnique(roots[0]);}return value;}
  }
  // Alternate layouts may expose the message body only inside a turn wrapper.
  const following=visibleMatches(document,actionWrapperSelector).filter(node=>
   afterUser(node)&&turnRole(node)!=='user');
  for(const node of following){
   const content=node.matches(contentSelector)?node:node.querySelector(contentSelector);
   if(!content||content.contains(userRecord.node))continue;
   const value=replyContentText(content).trim();
   if(value)return value;
  }
  return '';
 }

 function precedingText(row,copy){
  const parts=[];
  for(let child=copy;child&&child!==row;child=child.parentElement){
   const container=child.parentElement;if(!container)break;
   // Direct text children matter as much as preceding element siblings.
   const siblings=[...container.childNodes],earlier=siblings.slice(0,siblings.indexOf(child));
   if(container.matches('[role="toolbar"]'))continue;
   const text=joinResponseBlocks(earlier.map(child=>replyContentText(child)).filter(t=>t.trim()));
   if(text)parts.unshift(text);
  }
  return joinResponseBlocks(parts).trim();
 }

 // Some layouts put the rendered response in a shared presentation branch
 // with the prompt, then render the response's toolbar separately. Use the
 // two newly observed empty action rows as boundaries, not a whole-page read.
 function contentBetween(from,to,mediaRoots,innerCopies,trustedHistory=false,plain=false,authorRole){
  // Edit/Share next to the user's Copy belong to the same action row,
  // not to the response interval.
  const fromRow=from.matches(copySelector+','+editActionSelector+','+userToolbarAction)&&nativeTurnToolbar(from);
  const toRow=to.matches(copySelector+','+editActionSelector+','+userToolbarAction)&&nativeTurnToolbar(to);
  if(fromRow&&!fromRow.contains(to))from=fromRow;
  if(toRow&&!toRow.contains(from))to=toRow;
  if(!(from.compareDocumentPosition(to)&4)||from.contains(to)||to.contains(from))return;
  const chain=node=>{const out=[];for(let i=0;node&&i<64;i++,node=node.parentElement)out.push(node);return out;};
  const left=chain(from),right=chain(to),common=left.find(node=>right.includes(node));
  if(!common||common.matches('html,body,nav,aside,header,[role="dialog"]'))return;
  const li=left.indexOf(common),ri=right.indexOf(common);
  if(!li||!ri)return;
  const after=node=>{const siblings=[...node.parentElement.childNodes];return siblings.slice(siblings.indexOf(node)+1);};
  const before=node=>{const siblings=[...node.parentElement.childNodes];return siblings.slice(0,siblings.indexOf(node));};
  const branches=[];
  for(let i=0;i<li-1;i++)branches.push(...after(left[i]));
  const middle=[...common.childNodes],a=middle.indexOf(left[li-1]),b=middle.indexOf(right[ri-1]);
  if(a<0||b<=a)return;
  branches.push(...middle.slice(a+1,b));
  for(let i=ri-2;i>=0;i--)branches.push(...before(right[i]));
  // Only a narrow, unambiguous text interval with no competing message
  // actions or editable input is eligible. Never read an entire transcript.
  if(branches.length>(trustedHistory?512:128))return;
  const parts=[];
  for(const branch of branches){
   if(branch.nodeType===1){
    if(!layoutVisible(branch))continue;
    if(branch.matches(nativeTurnToolbarSelector)){
     // Author headings already establish the interval. Its own action
     // row is not a second turn; an opposite-author row still is.
     if(authorRole&&userToolbar(branch)===(authorRole==='user'))continue;
     return;
    }
    if(branch.matches('h1,h2,h3,h4,h5,h6,[role="heading"]')&&!branch.closest(contentSelector)&&(authorRole?headingRole(textOf(branch)):headingRole(textOf(branch))==='user'))return;
    const competingRole=authorRole==='user'?'assistant':'user';
    if(composerBoundaryEditors(branch,!trustedHistory).length||branch.matches(roleSelector)&&explicitRole(branch)===competingRole||visibleMatches(branch,roleSelector).some(node=>explicitRole(node)===competingRole))return;
    if(!authorRole&&(turnCopyCandidate(branch)&&!innerCopies?.has(branch)||visibleMatches(branch,copySelector).some(copy=>turnCopyCandidate(copy)&&!innerCopies?.has(copy))))return;
    if(authorRole!=='user'&&(branch.matches(editActionSelector)||visibleMatches(branch,editActionSelector).length))return;
    if(authorRole==='user'&&(branch.matches(assistantOnlyActions)||visibleMatches(branch,assistantOnlyActions).length))return;
    if(branch.matches(chromeOnly)&&!(mediaRoots&&(branch.matches(responseWidgetSelector)||mediaButton(branch))))continue;
   }
   if(mediaRoots&&branch.nodeType===1)mediaRoots.push(branch);
   const text=(mediaRoots?replyContentText(branch):contentText(branch,!plain)).trim();
   if(text)parts.push(text);
  }
  return parts;
 }
 // A separate generated-file group is a continuation of the same reply,
 // not a second message body. Never relax the interval for arbitrary prose.
 const fileOnlyPart=text=>Boolean(text)&&text.split(/\n+/).every(line=>/^\[[^\n]+\]\(<[^>\n]+> "omnium-file:[^"\n]+"\)$/.test(line.trim()));
 // A media-only sibling is also an output continuation, even before prose.
 // Keep the existing single-body restriction for all other content.
 const mediaOnlyPart=text=>Boolean(text)&&/^(?:!\[(?:\\.|[^\]\n])*\]\(<[^>\n]+> "omnium-media:(?:image|audio|video|embed)(?::[^"]+)?"\)\s*)+$/.test(text.trim());
 function nativeBoundedReply(promptLeaf,copies){
  const following=copies.filter(copy=>Boolean(promptLeaf.compareDocumentPosition(copy)&4));
  const first=following.find(copy=>userToolbar(nativeTurnToolbar(copy)));
  if(!first)return;
  const before=contentBetween(promptLeaf,first,undefined,undefined,false,true);
  const samePrompt=part=>normalized(part).replace(/^(you said|your message):\s*/i,'')===normalized(textOf(promptLeaf));
  if(!before||before.some(part=>!samePrompt(part)))return;
  const start=nativeTurnToolbar(first);
  const after=following.filter(copy=>!start.contains(copy)&&Boolean(first.compareDocumentPosition(copy)&4));
  const target=after.find(copy=>nativeTurnToolbar(copy));
  if(!target||userToolbar(nativeTurnToolbar(target))||!historyStrongCopy(target))return;
  const between=after.filter(copy=>Boolean(copy.compareDocumentPosition(target)&4));
  const roots=[],parts=contentBetween(first,target,roots,new Set(between),true);
  if(!parts?.length)return;
  return {node:nativeTurnToolbar(target),copy:target,promptBoundary:start,text:replyBody(joinResponseBlocks(parts)),mediaRoots:roots};
 }
 // A standalone native work-duration disclosure precedes the answer in
 // some layouts. Keep its widget, but do not count it as competing prose.
 const workDisclosurePart=part=>part?.startsWith('[Worked for ')&&part.length<4096&&
  historyResponseIdentity(part)==='\u0000native-work-duration\u0000';
 const singleReplyParts=parts=>{
  if(!parts?.length)return false;
  const nonMedia=parts.filter((part,i)=>!mediaOnlyPart(part)&&!(i===0&&parts.length>1&&workDisclosurePart(part)));
  return nonMedia.length<=1||nonMedia.slice(1).every(fileOnlyPart);
 };
 // Rich fragments are continuations only inside a historical action-bounded
 // interval. Keep the existing rejection of arbitrary competing prose.
 const richReplyParts=parts=>Boolean(parts?.length)&&parts.some(part=>part.includes('<omnium-widget:'));
 function replyBody(text){return text.replace(/^ChatGPT said:[ \t]*(?:\r?\n|$)/,'').trim();}
 function adjacentReply(promptLeaf,beforeCopies,historical=false){
  const candidates=[],emptyActions=[];let interval='',between=0,newCopies=0,adjacentRows=0,gapBlocked=0,tailBlocked=0,multipleBlocked=0,emptyRows=0,scopeBlocked=0,editableBlocked=0,layoutBlocked=0;
  const eligibleCopies=visibleMatches(document,copySelector).filter(turnCopyCandidate);
  const copiesAfter=historical?eligibleCopies.filter(copy=>!beforeCopies.has(copy)&&Boolean(promptLeaf.compareDocumentPosition(copy)&4)).slice(0,2):eligibleCopies.slice(-24);
  for(const copy of copiesAfter){
   if(beforeCopies.has(copy)||!(promptLeaf.compareDocumentPosition(copy)&4))continue;
   newCopies++;
   // Some prompt actions are nested directly inside the exact prompt leaf.
   // That is a user boundary, not a missing or competing response row.
   if(promptLeaf.contains(copy)){adjacentRows++;emptyRows++;emptyActions.push(copy);continue;}
   let row=promptLeaf,foundScope=false;
   // Chat rendering can nest the exact prompt in many presentation wrappers.
   // Stop at the document boundary, not at an arbitrary eight ancestors.
   for(let depth=0;row?.parentElement&&depth<64;depth++,row=row.parentElement){
    const parent=row.parentElement;
    if(parent.matches('html,body,nav,aside,[role="dialog"]'))break;
    if(!parent.contains(copy)||row.contains(copy))continue;
    foundScope=true;
    const siblings=[...parent.children],after=siblings.slice(siblings.indexOf(row)+1);
    const reply=after.find(node=>node.contains(copy));
    if(!reply||!layoutVisible(reply)){layoutBlocked++;break;}
    // Hidden input templates are not a competing composer. A visible composer
    // following the Copy action is also outside the response text boundary.
    if(composerBoundaryEditors(reply).some(node=>node.contains(copy)||!(copy.compareDocumentPosition(node)&4))){editableBlocked++;break;}
    const gap=after.slice(0,after.indexOf(reply)).filter(node=>layoutVisible(node)&&(contentText(node,false).trim()||hasReplyMedia(node)||historical&&(node.matches(responseWidgetSelector)||node.querySelector(responseWidgetSelector))));
    const tail=after.slice(after.indexOf(reply)+1).filter(node=>layoutVisible(node)&&!node.matches('footer,nav,aside,button')&&!composerBoundaryEditors(node).length&&contentText(node,false).trim());
    // An intervening visible body is normally ambiguous. The sole exception
    // is a single copy-free content sibling directly preceding an explicitly
    // assistant-specific toolbar (e.g. response feedback or read-aloud).
    const copies=(reply.matches(copySelector)?[reply]:visibleMatches(reply,copySelector)).filter(turnCopyCandidate);
    if(copies[0]!==copy){multipleBlocked++;break;}
    // Multiple affordances in the very same toolbar do not create multiple turns.
    if(copies.length>1&&!copies.every(other=>other.parentElement===copy.parentElement)){multipleBlocked++;break;}
    if(tail.length&&!historical){tailBlocked++;break;}
    let result=precedingText(reply,copy);
    if(gap.length){
     const specific=copy.matches(assistantActionSelector)||visibleMatches(reply,assistantActionSelector).length>0;
     if(!specific||gap.some(node=>composerBoundaryEditors(node).length||visibleMatches(node,copySelector).some(turnCopyCandidate)||visibleMatches(node,editActionSelector).length||node.matches(roleSelector)&&explicitRole(node)==='user'||visibleMatches(node,roleSelector).some(leaf=>explicitRole(leaf)==='user'))){gapBlocked++;break;}
     const parts=gap.map(node=>replyContentText(node).trim()).filter(Boolean);
     const combined=[...parts,...(result?[result]:[])];
     if(!(historical&&richReplyParts(combined))&&(!singleReplyParts(combined)||result&&!fileOnlyPart(result)&&!mediaOnlyPart(result)&&!parts.every(mediaOnlyPart))){gapBlocked++;break;}
     result=[...parts,...(result?[result]:[])].join('\n\n');
    }
    adjacentRows++;
    if(result&&normalized(result)!==normalized(textOf(promptLeaf)))candidates.push({node:reply,copy,text:result,mediaRoots:[...gap,reply]});
    else {emptyRows++;emptyActions.push(copy);}
    break;
   }
   if(!foundScope)scopeBlocked++;
  }
  // Independently identified native action rows may enclose several
  // prose/widget fragments and intrinsic Copy controls.
  const bounded=nativeBoundedReply(promptLeaf,eligibleCopies.filter(copy=>!beforeCopies.has(copy)));
  if(bounded)return {answer:bounded,newCopies,adjacentRows,readable:1,gapBlocked,tailBlocked,multipleBlocked,emptyRows,scopeBlocked,editableBlocked,layoutBlocked,between:bounded.mediaRoots.length};
  // This fallback only activates in the observed two-empty-row case.
  // The first Copy must follow the exact prompt with no other text between;
  // the second must follow a single, distinct visible body.
  if(!candidates.length&&newCopies===2&&emptyActions.length===2){
   const [first,second]=emptyActions;
   const mediaRoots=[];const before=contentBetween(promptLeaf,first),body=contentBetween(first,second,mediaRoots);
   between=body?.length??0;
   // Some ChatGPT layouts repeat the user text in a presentation wrapper
   // between its body and its own Copy action. Permit that one exact prompt
   // echo, but never arbitrary intervening prose. The interval between the
   // two newly-created actions must still contain one distinct reply body.
   const promptText=normalized(textOf(promptLeaf));
   const userText=part=>normalized(part).replace(/^(you said|your message):\s*/i,'');
   const promptOnlyGap=before===undefined?(promptLeaf.contains(first)||first.contains(promptLeaf)||(()=>{const owner=promptAtCopy(first);return owner&&(owner.leaf===promptLeaf||owner.row.contains(promptLeaf))&&normalized(owner.prompt)===promptText;})()):Array.isArray(before)&&before.every(part=>!userText(part)||userText(part)===promptText);
   if(promptOnlyGap&&(singleReplyParts(body)||historical&&richReplyParts(body)))candidates.push({node:second.parentElement,copy:second,promptBoundary:first,text:body.join('\n\n'),mediaRoots});
   else if(!historical){
    // Describe rejected boundaries without logging prompt or reply text.
    const kinds=body?.slice(0,6).map(part=>(workDisclosurePart(part)?'work':mediaOnlyPart(part)?'media':
     fileOnlyPart(part)?'file':part.includes('<omnium-widget:')?'widget':'text')+'('+part.length+')');
    const frames=mediaRoots.slice(0,8).map(root=>root.matches('iframe')?root:root.querySelector('iframe')).filter(Boolean);
    interval=', promptGap: '+(promptOnlyGap?'ok':'mismatch')+', parts: '+(kinds?.join('+')||'none')+
     ', frames: '+(frames.map(frame=>visualizationFrame(frame)?.info.access||'other').join('+')||'none');
   }
  }
  return {answer:one(candidates),newCopies,adjacentRows,readable:candidates.length,gapBlocked,tailBlocked,multipleBlocked,emptyRows,scopeBlocked,editableBlocked,layoutBlocked,between,interval};
 }
 // The response toolbar is not yet present while plain-layout text streams.
 // Anchor the preview to the unique new prompt action, and inspect only its
 // following sibling interval inside the conversation. Completion still
 // is anchored to the exact prompt row, independent of response actions.
 let plainStreamStatus='not-run',plainStreamNode=null;
 function plainStreamingText(promptLeaf,beforeCopies){
  plainStreamNode=null;plainStreamStatus='no-unique-body';
  const copies=visibleMatches(document,copySelector).filter(copy=>
   !beforeCopies.has(copy)&&turnCopyCandidate(copy)&&
   Boolean(promptLeaf.compareDocumentPosition(copy)&4));
  // Some ChatGPT layouts expose several new generic Copy controls while the
  // assistant is still streaming. In that case, fall back to the first
  // visible message-body node after the exact submitted prompt, never to a
  // page-wide text scrape.
  if(copies.length!==1||contentBetween(promptLeaf,copies[0])?.length!==0){
   const fallback=streamingAssistantTextAfter({node:promptLeaf},node=>{if(!copies.length||copies.some(copy=>Boolean(copy.compareDocumentPosition(node)&4)))plainStreamNode=node;});
   if(fallback&&plainStreamNode){plainStreamStatus='body-found-after-prompt; chars='+fallback.length;return replyBody(fallback);}
   return '';
  }
  const parts=[];let examined=0;
  for(let node=nativeTurnToolbar(copies[0])||copies[0],depth=0;node?.parentElement&&depth<32;node=node.parentElement,depth++){
   const parent=node.parentElement;
   if(parent.matches('html,body,nav,aside,header,[role="dialog"]'))break;
   const siblings=[...parent.childNodes];
   for(const branch of siblings.slice(siblings.indexOf(node)+1)){
    if(++examined>128)return '';
    if(branch.nodeType===1){
     if(!layoutVisible(branch))continue;
     // Stop at the actual composer, not at an editable widget within the response.
     if(composerBoundaryEditors(branch).length)return singleReplyParts(parts)?parts.join('\n\n'):'';
     if(nativeTurnToolbar(branch)||branch.matches(chromeOnly)&&!branch.matches(responseWidgetSelector)&&!mediaButton(branch))continue;
     if(visibleMatches(branch,copySelector).some(turnCopyCandidate))return '';
    }
    const value=replyContentText(branch).trim();
    if(value){if(!singleReplyParts([...parts,value]))return '';if(!parts.length)plainStreamNode=branch.nodeType===1?branch:branch.parentElement;parts.push(value);}
   }
   if(parent.matches('main,[role="main"]'))break;
  }
  const result=singleReplyParts(parts)&&normalized(parts[0])!==normalized(textOf(promptLeaf))?replyBody(parts.join('\n\n')):'';
  if(result)plainStreamStatus='body-found; chars='+result.length;
  return result;
 }
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const conversation=()=>location.pathname;
 let renamingChat=false;
 function conversationRow(path){
  const id=path.replace(/\/$/,'').split('/').pop();
  return one(visibleMatches(document,'nav a[href*="/c/"],aside a[href*="/c/"],[role="navigation"] a[href*="/c/"]').filter(a=>{
   const url=new URL(a.href);
   return url.origin===location.origin&&url.pathname.replace(/\/$/,'').endsWith('/c/'+id);
  }));
 }
 // Only a committed edit on the paired page can rename a workspace node.
 // A tab title alone can also be generated by ChatGPT or reflect loading state.
 const pendingTitleEdits=new WeakSet();
 async function captureTitleEdit(event){
  const input=event.target;
  if(!event.isTrusted||renamingChat||!sync||sync.detached||event.isComposing||
     (event.type==='keydown'&&event.key!=='Enter')||input?.tagName!=='INPUT'||pendingTitleEdits.has(input))return;
  const session=sync,path=session.path,title=input.value.trim();
  if(!conversationIdPath(path)||conversation()!==path||!title||title.length>200||title===document.title||
     !input.matches('input:not([type]),input[type="text"]')||
     !input.closest('nav,aside,[role="navigation"],[role="dialog"],header,#page-header')||
     input.closest('[role="search"],[data-message-author-role],form[data-type="unified-composer"]'))return;
  const owner=input.closest('a[href*="/c/"]');
  if(owner&&owner!==conversationRow(path))return;
  pendingTitleEdits.add(input);
  try{
   for(let i=0;i<24;i++){
    await pause(75);
    if(sync!==session||session.path!==path||conversation()!==path||renamingChat)return;
    if(visible(input))continue;
    const link=conversationRow(path);
    if(document.title!==title&&link?.innerText?.trim()!==title&&link?.textContent?.trim()!==title)continue;
    await chrome.runtime.sendMessage({type:'omnium-title-edited',binding:session.id,path,title}).catch(()=>{});
    return;
   }
  }finally{pendingTitleEdits.delete(input);}
 }
 async function renameChat({binding,path,title}){
  if(renamingChat)throw Error('A chat rename is already in progress.');
  if(!conversationIdPath(path))throw Error('Save a conversation before renaming it.');
  const check=()=>{
   if(!sync||sync.id!==binding||sync.path!==path||conversation()!==path)throw Error('ChatGPT conversation changed during rename.');
  };
  check();
  const wait=async read=>{
   for(let i=0;i<24;i++){check();const result=read();if(result)return result;await pause(75);}
  };
  const row=()=>conversationRow(path);
  const menus=()=>visibleMatches(document,'[role="menu"]');
  if(menus().length)throw Error('Close the open ChatGPT menu and retry.');
  renamingChat=true;
  try{
   const link=row(),container=link?.closest('li')||link;
   const priorTitles=[document.title,link?.innerText?.trim(),link?.textContent?.trim()].filter(Boolean);
   const trigger=(container&&one(visibleMatches(container,'button[aria-haspopup="menu"],button[data-testid$="-options"],button[aria-label*="conversation options" i]')))||
    one(visibleMatches(document,':is(header,#page-header) button:is([data-testid="conversation-options-button"],[aria-label="Open conversation options" i],[aria-label="Chat options" i])'));
   const fields='input:not([type]),input[type="text"]';
   const old=new Set(document.querySelectorAll(fields));
   if(trigger){
    trigger.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerType:'mouse',button:0,buttons:1,isPrimary:true}));
    await pause(100);check();
    if(!menus().length&&trigger.getAttribute('aria-expanded')!=='true')trigger.click();
    const menu=await wait(()=>one(menus()));
    const action=menu&&one(visibleMatches(menu,'[role="menuitem"],button').filter(item=>/^rename(?: chat| conversation)?$/i.test(item.textContent.trim())));
    if(!action){
     menu?.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
     throw Error('ChatGPT Rename unavailable. Show the chat in the sidebar and retry.');
    }
    action.click();
   }else if(link)link.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}));
   else throw Error('Show the linked chat in the ChatGPT sidebar and retry.');
   const input=await wait(()=>one(visibleMatches(document,fields).filter(node=>!old.has(node)&&!node.disabled&&!node.readOnly&&
    (container?.contains(node)||priorTitles.includes(node.value)&&node.closest('[role="dialog"],header,#page-header,nav,aside,[role="navigation"]'))&&
    !node.closest('[data-message-author-role],form[data-type="unified-composer"],[role="search"]'))));
   if(!input)throw Error('Could not identify the ChatGPT title editor.');
   check();
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,title);
   input.dispatchEvent(new Event('input',{bubbles:true}));
   await pause(40);check();
   if(!input.isConnected||input.value!==title)throw Error('ChatGPT did not accept the title.');
   input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}));
   if(!await wait(()=>!visible(input)&&(document.title===title||row()?.innerText?.trim()===title||row()?.textContent.trim()===title)))
    throw Error('Could not confirm the rename. Check the linked ChatGPT tab.');
  }finally{renamingChat=false;}
 }
 const conversationIdPath=path=>typeof path==='string'&&/\/c\/[^/]+\/?$/.test(path);
 function followFirstTurn(job){
  const path=conversation();
  if(job.path==='/'&&conversationIdPath(path)){
   job.path=path;
   // Outbound jobs use a separate task port but share the same page binding.
   if(sync?.path==='/')sync.path=path;
  }
  return path;
 }
 // The correlated response itself is the authority for pairing the inline
 // download label with its native card. Never search another reply by filename.
 function prepareFileOutput(text){
  if(!text.includes('omnium-file:'))return text;
  const marker=/\]\(<([^>\n]+)> "omnium-file:([^"\n]+)"\)/g;
  const parse=encoded=>{try{return JSON.parse(decodeURIComponent(encoded));}catch{return undefined;}};
  const cards=new Map();
  for(const match of text.matchAll(marker)){
   const file=parse(match[2]),entry=file&&fileActionNodes.get(file.id);
   if(file?.presentation!=='card'||!file.action||!entry||entry.path!==conversation()||entry.name!==file.name)continue;
   const ids=cards.get(file.name)||new Set();ids.add(file.id);cards.set(file.name,ids);
  }
  text=text.replace(marker,(original,_href,encoded)=>{
   const file=parse(encoded),ids=file&&cards.get(file.name);
   if(file?.presentation!=='inline'||ids?.size!==1)return original;
   // The native row download is the working action even when the inline
   // control is a nonfunctional sandbox URL or a synthetic link click.
   const id=[...ids][0];
   return '](<#> "omnium-file:'+encodeURIComponent(JSON.stringify({...file,id,action:true}))+'")';
  });
  const cardLine=line=>/^\[[^\n]+\]\(<[^>\n]+> "omnium-file:[^"\n]*%22presentation%22%3A%22card%22[^"\n]*"\)$/.test(line.trim());
  const lines=text.split('\n'),out=[];
  for(let i=0;i<lines.length;i++){
   if(!lines[i].trim()&&out.length&&cardLine(out.at(-1))){
    let next=i+1;while(next<lines.length&&!lines[next].trim())next++;
    if(next<lines.length&&cardLine(lines[next])){i=next-1;continue;}
   }
   out.push(lines[i]);
  }
  return out.join('\n');
 }
 const report=(job,type,data={})=>{
  if(typeof data.text==='string'&&(type==='complete'||data.phase==='delta')){data={...data,text:prepareFileOutput(data.text)};if(data.phase==='delta')job.lastText=data.text;}
  const path=followFirstTurn(job);
  if(type==='complete'&&typeof data.text==='string')lastCompletedTurn={id:job.id,path,prompt:job.prompt||'[Attachment submitted]',text:data.text};
  const binding=job.binding;
  if(binding&&data.phase==='identified'&&!job.confirmed){job.confirmed=true;data={...data,prompt:job.prompt};}
  // Extension reloads invalidate existing content-script contexts. The
  // sendMessage call may then throw synchronously before returning a Promise.
  try{return chrome.runtime.sendMessage({id:job.id,type,path,...(binding?{binding}:{}),...data}).catch(()=>{});}
  catch{return Promise.resolve();}
 };
 const fail=(job,message)=>{if(active===job){active=undefined;void report(job,'error',{message});}};
  const validBuilderAttachments=files=>Array.isArray(files)&&files.every(file=>file&&typeof file.name==='string'&&file.name.length>0&&file.name.length<=255&&!file.name.includes('/')&&typeof file.type==='string'&&file.type.includes('/')&&Number.isSafeInteger(file.size)&&file.size>=0&&file.size<=(file.type.startsWith('image/')?20*1024*1024:/\.csv$/i.test(file.name)?50*1024*1024:512*1024*1024));
 function attachmentCandidates(box,files){
  const region=box.closest(composerRegion)||box.closest('form')||document.body;
  const local=[...region.querySelectorAll('input[type="file"]')];
  const all=unique([...local,...document.querySelectorAll('input[type="file"]')]);
  const matches=all.filter(input=>input.isConnected&&!input.disabled&&(files.length===1||input.multiple)&&files.every(file=>{
   const accept=(input.getAttribute('accept')||'').toLowerCase().trim();
   if(!accept)return true;
   const mime=(file.type||file.data?.slice(5,file.data.indexOf(';'))||'').toLowerCase();
   const ext='.'+(file.name.split('.').pop()||'').toLowerCase();
   return accept.split(',').map(value=>value.trim()).some(value=>value===mime||value===ext||value.endsWith('/*')&&mime.startsWith(value.slice(0,-1)));
  }));
  const preferred=matches.filter(input=>local.includes(input));
  return preferred.length?preferred:matches;
 }
 function attachmentInput(box,files){
  const candidates=attachmentCandidates(box,files);
  const general=candidates.filter(input=>input.multiple&&!(input.getAttribute('accept')||'').trim());
  return one(general)||one(candidates);
 }
 function locateAttachmentInput(box,files){
  const input=attachmentInput(box,files);
  if(input)return input;
  const region=box.closest(composerRegion)||box.closest('form')||document.body;
  const summary={fileInputs:[...document.querySelectorAll('input[type="file"]')].slice(0,8).map(input=>({accept:input.getAttribute('accept')||'',multiple:input.multiple,disabled:input.disabled,connected:input.isConnected,insideComposer:region.contains(input)}))};
  throw Error('Could not identify ChatGPT’s native file input. No prompt was sent. DOM diagnostics: '+JSON.stringify(summary));
 }
 function attachmentLabels(box){
  const region=box.closest(composerRegion)||box.closest('form')||document.body;
  // The text-first flow may mention a filename in the prompt itself. Never
  // count editable draft text (or enclosing nodes that repeat it) as upload evidence.
  const nodes=[...region.querySelectorAll('*')].filter(node=>!node.contains(box)&&!box.contains(node));
  return nodes.map(node=>[node.innerText,node.textContent,node.getAttribute('aria-label'),node.getAttribute('title'),node.getAttribute('data-testid'),node.getAttribute('data-state')].filter(Boolean).join(' ')).join(' ');
 }
 function attachmentNamesPresent(box,files){
  const labels=attachmentLabels(box);
  return !/uploading|upload in progress|processing upload/i.test(labels)&&files.every(file=>normalized(labels).includes(normalized(file.name)));
 }
 function attachmentChipCount(box){
  const region=box.closest(composerRegion);
  const buttons=(region||document.body).querySelectorAll('button[aria-label*="Remove"],button[title*="Remove"]');
  // Without a form, chips can be siblings of the editor wrapper. Keep
  // those guards while excluding unrelated controls inside past turns.
  return region?buttons.length:[...buttons].filter(node=>!node.closest(turnSelector)).length;
 }
 async function uploadAttachments(box,files,job){
  if(!files.length)return;
  const existing=files.filter(file=>!attachmentNamesPresent(box,[file]));
  if(!existing.length)return current=>attachmentNamesPresent(current,files);
  const input=locateAttachmentInput(box,existing);
  const initialChipCount=attachmentChipCount(box);
  let transfer;
  try{transfer=new DataTransfer();}catch{throw Error('This browser does not expose the native file-transfer control needed for ChatGPT uploads.');}
  for(const file of existing){
   const type=file.type||/^data:([^;,]+)/.exec(file.data||'')?.[1];if(!type)throw Error('Attachment '+file.name+' has no file type.');
   const chunks=file.parts||(()=>{const match=/^data:[^;,]+(?:;charset=[^;,]+)?;base64,([A-Za-z0-9+/]*={0,2})$/.exec(file.data||'');if(!match)throw Error('Attachment '+file.name+' did not finish transferring.');const encoded=match[1],out=[];for(let offset=0;offset<encoded.length;offset+=256*1024)out.push(encoded.slice(offset,offset+256*1024));return out;})();
   const parts=chunks.map(chunk=>{const binary=atob(chunk),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);return bytes;});
   transfer.items.add(new File(parts,file.name,{type}));
  }
  try{input.files=transfer.files;}catch{throw Error('ChatGPT rejected the selected files. No prompt was sent.');}
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.dispatchEvent(new Event('change',{bubbles:true}));
  void report(job,'progress',{message:'Uploading '+existing.length+' attachment'+(existing.length===1?'':'s')+' to ChatGPT…'});
  const ready=current=>attachmentNamesPresent(current,files)||(!/uploading|upload in progress|processing upload/i.test(attachmentLabels(current))&&attachmentChipCount(current)>=initialChipCount+existing.length);
  for(let i=0;i<240&&active===job;i++){
   const current=composer();
   if(current&&ready(current))return ready;
   await pause(250);
  }
  throw Error('ChatGPT did not confirm that every attachment finished uploading. The prompt was not sent; check the paired tab.');
 }
 // Read logical lines, not innerText's extra spacing between paragraphs.
 // Marks (e.g. highlighted links) can split a line into many inline nodes.
 // Predictions can be rendered inside the editor as non-editable decorations.
 // Never infer that ordinary editable text is a prediction from its appearance.
 function predictionDecoration(node){
  if(!node.matches('span,div')||node.querySelector('[contenteditable="true"],[contenteditable="plaintext-only"],input,textarea,img,a,button'))return false;
  const widget=node.matches('.ProseMirror-widget');
  const inert=node.getAttribute('contenteditable')==='false';
  const hidden=node.getAttribute('aria-hidden')==='true';
  const marked=node.matches('[data-ghost-text],[data-testid="ghost-text"],[data-testid="composer-suggestion"],.ghost-text,.inline-suggestion');
  return (marked&&(inert||hidden&&widget))||(widget&&inert&&hidden);
 }
 function draftText(box,ignorePredictions=false){
  if(box instanceof HTMLTextAreaElement)return box.value;
  if(!box.children.length)return textOf(box);
  function read(parent){
   const lines=[];
   let inline='';
   for(const child of parent.childNodes){
    if(child.nodeType===3){inline+=child.nodeValue;continue;}
    if(child.nodeType===8)continue;
    if(child.nodeType!==1)return;
    if(ignorePredictions&&predictionDecoration(child))continue;
    const tag=child.tagName;
    if(tag==='BR'){
     if(!child.matches('.ProseMirror-trailingBreak')&&parent.childNodes.length>1)inline+='\n';
     continue;
    }
    const block=tag==='P'||tag==='DIV';
    // A decorated link or editor separator must not switch the entire
    // composer to innerText (which doubles paragraph boundaries).
    if(tag==='IMG'&&child.matches('.ProseMirror-separator'))continue;
    if(!block&&!/^(SPAN|A|STRONG|B|EM|I|U|S|DEL|CODE|MARK|SUB|SUP|WBR)$/.test(tag)){
     if(typeof child.innerText!=='string')return;
     inline+=child.innerText;continue;
    }
    const value=read(child);
    if(value===undefined)return;
    if(block){
     if(inline)lines.push(inline);
     inline='';lines.push(value);
    }else inline+=value;
   }
   if(inline)lines.push(inline);
   return lines.join('\n');
  }
  return read(box)??textOf(box);
 }
 // Never collapse internal spacing or line breaks when verifying code.
 const draftKey=value=>value.replace(/\r\n?/g,'\n').replace(/\u00a0/g,' ').trim();
 function draftMismatch(expected,actual,box){
  let i=0;while(i<expected.length&&expected[i]===actual[i])i++;
  const kind=ch=>ch===undefined?'end':ch==='\n'?'newline':/\s/.test(ch)?'space':/\p{Cf}/u.test(ch)?'format':'text';
  return 'editor '+box.tagName+', expected '+expected.length+', read '+actual.length+', first difference '+i+' ('+kind(expected[i])+' vs '+kind(actual[i])+')';
 }
 async function putPrompt(job,box,prompt){
  box.focus();
  if(box instanceof HTMLTextAreaElement){
   const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')?.set;
   setter?.call(box,prompt);
   box.dispatchEvent(new Event('input',{bubbles:true}));
  }else{
   // Replace the entire editing host, not the current caret selection. This
   // also deliberately clears stale text for attachment-only requests.
   if(!document.execCommand('selectAll',false,null)||!document.execCommand('delete',false,null))throw Error('Could not replace the existing ChatGPT draft safely.');
   // Give a rich editor its native plain-text paste transaction for
   // multiline drafts. No system clipboard access or synthetic HTML.
   let handled=false;
   if(prompt.includes('\n')&&box.matches('.ProseMirror')&&typeof ClipboardEvent!=='undefined'&&typeof DataTransfer!=='undefined'){
    const data=new DataTransfer();data.setData('text/plain',prompt);
    handled=!box.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}))||Boolean(draftText(box));
   }
   if(prompt&&!handled&&!document.execCommand('insertText',false,prompt))throw Error('Could not insert text into the ChatGPT composer.');
  }
  const expected=draftKey(prompt);
  // Only retry reads. A remounted editor is handled by readyDraft.
  for(let i=0;box.isConnected&&active===job;i++){
   const actual=draftKey(draftText(box));
   if(actual===expected)return;
   if(i===5)throw Error('ChatGPT composer did not accept the complete replacement prompt ('+draftMismatch(expected,actual,box)+'). Nothing was submitted.');
   await pause(80);
  }
 }
 // Establish the ordinary text draft before touching file input. With files
 // present, Send can be enabled even when the editor's visible text has not
 // reached ChatGPT's submit state. Never insert or repair text after upload.
 async function readyDraft(job,prompt,box,{settleMs=0,filesReady,originalDraft}={}){
  let stableAt,stableBox,stableButton,replaced=false;
  const expected=draftKey(prompt);
  for(let i=0;i<60&&active===job;i++){
   if(generating())throw Error('ChatGPT started generating before the prompt could be submitted. No second message was sent.');
   const current=composer();
   if(current){
    const changed=current!==box;box=current;
    const draft=draftKey(draftText(box));
    // Hydration can remount the editor with the previous unsent draft.
    // Replace once before uploading, never after files have enabled Send.
    if(job.path!==conversation())throw Error('The paired ChatGPT conversation changed before submission.');
    if(!filesReady&&!replaced&&expected&&draft!==expected&&(changed||draft===originalDraft)){
     replaced=true;stableAt=undefined;
     await putPrompt(job,box,prompt);continue;
    }
    if(draft&&draft!==expected)throw Error('ChatGPT composer contains a different draft ('+draftMismatch(expected,draft,box)+'). Nothing was submitted.');
    const button=sendButton(box);
    if(draft===expected&&button&&!sendDisabled(button)&&(!filesReady||filesReady(box))){
     if(stableBox!==box||stableButton!==button||stableAt===undefined){stableAt=Date.now();stableBox=box;stableButton=button;}
     if(Date.now()-stableAt>=settleMs)return {box,button};
    }else stableAt=undefined;
   }else stableAt=undefined;
   await pause(100);
  }
  if(active!==job)return;
  throw Error(filesReady?'ChatGPT did not retain the complete text and attachments in a stable, sendable draft. Nothing was submitted; check the paired tab.':'Prompt inserted, but no unique enabled ChatGPT Send control was found for the complete text draft ('+sendFailure(expected)+'). Nothing was submitted; check the paired tab.');
 }
 // Resolve a completed response using both sides of the document turn.
 // Never fall back to the latest toolbar for a supplied historical target.
 const directRetrySelector='button[aria-label="Retry" i],button[aria-label="Try again" i],button[aria-label="Regenerate response" i],button[aria-label="Regenerate" i],button[data-testid="regenerate-response-button"]';
 const sameResponse=(a,b)=>normalized(prepareFileOutput(a))===normalized(b);
 function responseScope(match){
  return match.copy?.closest(actionWrapperSelector)||match.node?.closest(actionWrapperSelector)||match.node||match.copy?.parentElement;
 }
 function openSentUpload({binding,path,prompt,name}){
  if(!sync||sync.id!==binding||sync.detached||sync.path!==path||conversation()!==path)return {accepted:false,error:'Link the original ChatGPT conversation first.'};
  if(typeof name!=='string'||!name.trim()||name.length>255||typeof prompt!=='string'||prompt.length>200000)return {accepted:false};
  const candidates=new Set(),downloads=new Set();
  for(const user of readTurns(prompt)){
   if(user.role!=='user'||(prompt&&!matchesPrompt(user,prompt)))continue;
   const scope=user.node.closest(actionWrapperSelector)||user.node;
   if(scope.querySelector('[data-message-author-role="assistant"]'))continue;
   for(const node of visibleMatches(scope,'button,[role="button"],[role="link"],a[download],img')){
    if(node.disabled||node.getAttribute('aria-disabled')==='true'||node.closest('pre,code'))continue;
    const label=normalized(node.getAttribute('aria-label'));
    const filename=normalized(name);
    const preview=label==='Open preview of '+filename||label==='Open '+filename;
    const image=node.tagName==='IMG'&&[node.alt,node.getAttribute('alt'),node.title].some(text=>normalized(text)===filename);
    const download=label==='Download file'&&normalized(fileControlName(node))===filename;
    const named=[node.getAttribute('data-file-name'),node.getAttribute('download'),node.title,node.textContent].some(text=>normalized(text)===filename);
    if(!preview&&!image&&!download&&!(named&&(node.matches('a[download],[role="link"]')||node.closest('[data-file-id],[data-file-name],[data-testid*="attachment"]'))))continue;
    if(download||node.matches('a[download]')){downloads.add(node);continue;}
    candidates.add(image?node.closest('button,[role="button"]')||node:node);
   }
  }
  const action=one([...(candidates.size?candidates:downloads)]);
  if(!action)return {accepted:false,error:'Could not uniquely locate this upload. Show the original message in the linked ChatGPT tab and retry.'};
  action.click();
  return {accepted:true,preview:!action.matches('a[download],button[aria-label="Download file"]')};
 }
 function findResponseTarget(prompt,response,forRetry=false){
  if(typeof prompt!=='string'||!prompt.trim()||prompt.length>200000||typeof response!=='string'||!response.trim()||response.length>200000)return;
  const turns=readTurns(prompt),matches=[];
  for(let i=0;i<turns.length;i++){
   const user=turns[i];if(user.role!=='user'||!matchesPrompt(user,prompt,[]))continue;
   const next=turns.findIndex((turn,j)=>j>i&&turn.role==='user');
   const answer=turns.slice(i+1,next<0?undefined:next).findLast(turn=>turn.role==='assistant');
   if(!answer||!sameResponse(turnText(answer,'assistant'),response))continue;
   const scope=answer.node.closest(actionWrapperSelector)||answer.node;
   const copies=visibleMatches(scope,copySelector).filter(turnCopyCandidate);
   const direct=forRetry?one(visibleMatches(scope,directRetrySelector).filter(node=>!node.closest(contentSelector))):undefined;
   // The exact prompt/response pair is the identity. Copy controls are
   // optional UI affordances and may be duplicated by code blocks or layouts.
   matches.push({user,leaf:user.node,old:turnText(answer,'assistant'),copy:copies.length===1?copies[0]:undefined,answer,direct,scope});
  }
  if(matches.length)return one(matches);
  // Plain layouts may expose the response body without a unique Copy
  // toolbar. Match the exact body in the DOM interval after the exact prompt.
  const plain=[];
  for(const leaf of plainPromptLeaves(prompt)){
   if(turns.some(turn=>turn.role==='assistant'&&turn.node.contains(leaf)))continue;
   const match=adjacentReply(leaf,new Set(),true).answer;
   if(match&&sameResponse(replyBody(match.text),response)){
    const scope=responseScope(match),direct=forRetry&&scope?one(visibleMatches(scope,directRetrySelector).filter(node=>!node.closest(contentSelector))):undefined;
    plain.push({leaf,copy:match.copy,old:replyBody(match.text),answer:{node:match.node,content:match.mediaRoots?.[0]||match.node},scope,direct});
    continue;
   }
   const following=visibleMatches(document,contentSelector).filter(node=>
    node!==leaf&&!leaf.contains(node)&&!node.contains(leaf)&&Boolean(leaf.compareDocumentPosition(node)&4)&&
    !node.closest('nav,aside,header,footer,[role="navigation"],[role="dialog"],[role="menu"],[role="toolbar"],form,[data-testid="composer"],[data-testid="chat-composer"]'));
   const exact=following.filter(node=>sameResponse(replyContentText(node),response));
   const body=one(exact.filter(node=>!exact.some(other=>other!==node&&other.contains(node))));
   if(body&&following[0]&&(following[0]===body||body.contains(following[0]))){
    const scope=body.closest(actionWrapperSelector)||body.parentElement;
    if(scope&&!scope.matches('main,body,html,[role="main"]')&&!scope.contains(leaf)){
     const direct=forRetry?one(visibleMatches(scope,directRetrySelector).filter(node=>!node.closest(contentSelector))):undefined;
     plain.push({leaf,old:response,answer:{node:scope,content:body},scope,direct});
    }
   }
  }
  return one(plain);
 }
 function responseMoreActions(controls,last){
  const describe=node=>({label:node.getAttribute('aria-label')||'',title:node.getAttribute('title')||'',testid:node.getAttribute('data-testid')||'',popup:node.getAttribute('aria-haspopup')||'',state:node.getAttribute('data-state')||''});
  const exact=controls.filter(node=>node!==last&&/^more actions$/i.test((node.getAttribute('aria-label')||node.getAttribute('title')||'').trim()));
  return exact.length?exact:controls.filter(node=>node!==last&&/more|ellipsis|overflow/i.test(Object.values(describe(node)).join(' ')));
 }
 let branchActionRunning=false;
 async function branchNativeResponse(message){
  if(branchActionRunning||active||generating()||widgetActionRunning)throw Error('Wait for ChatGPT to finish its current action.');
  if(!sync||sync.id!==message.binding||sync.path!==conversation()||message.path!==conversation())throw Error('The original ChatGPT conversation is not linked.');
  branchActionRunning=true;
  const stillLinked=()=>sync?.id===message.binding&&sync.path===message.path&&conversation()===message.path&&!active&&!generating();
  try{
   const target=findResponseTarget(message.prompt,message.response);
   if(!target?.scope)throw Error('Could not uniquely match this Builder response in the linked ChatGPT conversation.');
   const isBranch=node=>/^(branch in new chat|branch into new chat|branch in a new chat)$/i.test(normalized(node.getAttribute('aria-label')||node.getAttribute('title')||node.innerText||node.textContent));
   const controls=visibleMatches(target.scope,'button,[role="button"]').filter(node=>!node.closest(contentSelector+',pre,code,form,[role="menu"]'));
   const direct=controls.filter(isBranch);
   if(direct.length>1)throw Error('Multiple Branch controls exist for this response.');
   if(direct.length===1){if(!stillLinked())throw Error('The linked response changed.');if(direct[0].disabled||direct[0].getAttribute('aria-disabled')==='true')throw Error('Native Branch is disabled.');direct[0].click();return;}
   const menu=one(responseMoreActions(controls,target.copy));
   if(!menu)throw Error('Could not uniquely locate the selected response More menu.');
   const menuItems=()=>visibleMatches(document,'[role="menuitem"],[role="menu"] button');
   const previous=new Set(menuItems());
   menu.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerType:'mouse',button:0,buttons:1,isPrimary:true}));
   await pause(150);
   if(!stillLinked())throw Error('The linked response changed.');
   if(!menuItems().some(node=>!previous.has(node))&&menu.getAttribute('data-state')!=='open'&&menu.getAttribute('aria-expanded')!=='true')menu.click();
   for(let i=0;i<30&&stillLinked();i++){
    const items=menuItems().filter(node=>!previous.has(node)&&isBranch(node));
    if(items.length>1)throw Error('Multiple native Branch menu items found.');
    if(items.length===1){
     const item=items[0];
     if(item.disabled||item.getAttribute('aria-disabled')==='true')throw Error('Native Branch is disabled.');
     item.click();return;
    }
    await pause(100);
   }
   throw Error('Native Branch in new chat menu item unavailable.');
  }finally{branchActionRunning=false;}
 }
 async function retryNative(job,prompt){
  try{
   if(generating())throw Error('ChatGPT is still generating.');
   if(job.path&&job.path!==conversation())throw Error('The paired ChatGPT conversation changed.');
   const turns=readTurns(prompt),snapshot=beforeTurn(prompt);
   let user,leaf,old,last,direct,scope;
   if(job.response!==undefined){
    const target=findResponseTarget(prompt,job.response,true);
    if(!target)throw Error('Could not uniquely match this Builder response in the linked ChatGPT conversation.');
    ({user,leaf,old,copy:last,direct,scope}=target);
    // Keep only this response and its prompt action eligible, not other
    // previously completed response toolbars.
    snapshot.beforeCopies.delete(last);
    if(!user){
     const first=visibleMatches(document,copySelector).filter(turnCopyCandidate).find(copy=>Boolean(leaf.compareDocumentPosition(copy)&4));
     if(first)snapshot.beforeCopies.delete(first);
    }
    snapshot.targetedRetry=true;
   }else{
    user=turns.filter(t=>t.role==='user').at(-1);leaf=user?.node||plainPromptLeaves(prompt).at(-1);
    if(!leaf||user&&!matchesPrompt(user,prompt,[]))throw Error('Latest paired prompt does not match the document.');
    const copies=visibleMatches(document,copySelector).filter(node=>!node.closest('pre,code')&&(leaf.compareDocumentPosition(node)&4));
    for(const copy of copies)snapshot.beforeCopies.delete(copy);
    old=user?turnText(turns.filter(t=>t.role==='assistant').at(-1),'assistant'):adjacentReply(leaf,snapshot.beforeCopies).answer?.text;
    last=copies.at(-1);
   }
   job.promptEditor=composer();
   if(!old||!last&&!direct&&!scope)throw Error('Could not identify the existing response to retry.');
   if(direct){
    snapshot.retryUser=user;snapshot.retryLeaf=user?undefined:leaf;snapshot.retryOld=old;
    direct.click();void report(job,'progress',{phase:'identified',message:'Native ChatGPT Retry clicked; waiting for replacement…'});
    await waitForReply(job,prompt,snapshot);return;
   }
   let menu;
   for(let root=scope||last?.parentElement,depth=0;root&&depth<(scope?1:6)&&!menu;root=root.parentElement,depth++){
    const controls=[...root.querySelectorAll('button,[role="button"]')].filter(visible);
    if(!scope&&controls.filter(node=>node.matches(copySelector)).length!==1)break;
    const describe=node=>({label:node.getAttribute('aria-label')||'',title:node.getAttribute('title')||'',testid:node.getAttribute('data-testid')||'',popup:node.getAttribute('aria-haspopup')||'',state:node.getAttribute('data-state')||''});
    if(controls.length>=3)void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG retry toolbar '+JSON.stringify(controls.map(describe))});
    const directControl=one(controls.filter(node=>node!==last&&node.matches(directRetrySelector)));
    if(directControl){
     snapshot.retryUser=user;snapshot.retryLeaf=user?undefined:leaf;snapshot.retryOld=old;
     directControl.click();void report(job,'progress',{phase:'identified',message:'Native ChatGPT Retry clicked; waiting for replacement…'});
     await waitForReply(job,prompt,snapshot);return;
    }
    const matches=responseMoreActions(controls,last);
    if(matches.length===1&&(scope||controls.length>=3))menu=matches[0];
    await report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG retry candidates='+matches.length+'; selected='+Boolean(menu)});
   }
   if(!menu)throw Error('Could not uniquely locate the selected response More menu.');
   const diag=message=>report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG retry '+message});
   await diag('More actions selected');
   menu.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerType:'mouse',button:0,buttons:1,isPrimary:true}));
   await pause(150);
   if(menu.getAttribute('data-state')!=='open'&&menu.getAttribute('aria-expanded')!=='true')menu.click();
   let retry,lastMenu='';
   for(let i=0;i<30&&active===job;i++){
    const items=[...document.querySelectorAll('[role="menuitem"],[role="menu"] button')].filter(visible);
    const signature=JSON.stringify({state:menu.getAttribute('data-state'),expanded:menu.getAttribute('aria-expanded'),items:items.map(node=>({text:normalized(node.innerText||node.textContent),label:node.getAttribute('aria-label')}))});
    if(signature!==lastMenu){lastMenu=signature;await diag('menu '+signature);}
    const matches=items.filter(node=>/^(retry|try again|regenerate(?: response)?)$/i.test(normalized(node.innerText||node.textContent))||/^(retry|try again|regenerate(?: response)?)$/i.test(node.getAttribute('aria-label')||''));
    if(matches.length===1){retry=matches[0];break;}await pause(100);
   }
   if(!retry||active!==job){await diag('Retry item unavailable');throw Error('Native Retry menu item unavailable.');}
   await diag('Retry item selected');
   snapshot.retryUser=user;snapshot.retryLeaf=user?undefined:leaf;snapshot.retryOld=old;
   retry.click();
   void report(job,'progress',{phase:'identified',message:'Native ChatGPT Retry clicked; waiting for replacement…'});
   await waitForReply(job,prompt,snapshot);
  }catch(error){fail(job,error instanceof Error?error.message:String(error));}
 }
 async function sendFollowUp({id,binding,path,prompt}){
  const linked=()=>binding&&sync?.id===binding&&!sync.detached&&sync.path===path&&conversation()===path;
  // Recover a missed website start on explicit send, using the existing capture.
  if(!active&&!id&&linked()&&generating())adoptInFlightTurn(true);
  const job=active,box=composer();
  const current=()=>job&&active===job&&conversation()===path&&
   (binding?linked()&&(!id||job.id===id)&&(job.binding===binding||(!job.binding&&id===job.id)):id&&job.id===id);
  if(!current()||!generating()||job.sendingFollowUp||job.stopRequested)throw Error('ChatGPT is no longer working on this turn.');
  if(!box||draftText(box).trim()||attachmentChipCount(box))throw Error('Clear the ChatGPT draft or attachments before sending a follow-up.');
  job.sendingFollowUp=true;
  try{
   await putPrompt(job,box,prompt);
   const exact=()=>current()&&composer()===box&&draftKey(draftText(box))===draftKey(prompt)&&!attachmentChipCount(box);
   const region=box.closest(composerRegion);
   const controls=()=>region?visibleMatches(region,'button').filter(node=>!isComposerStop(node)&&
    (sendAction.test(sendLabel(node))||/^(steer|send now|send follow[- ]?up|send message now|send to (?:agent|chatgpt))$/i.test(sendLabel(node))||
     !sendLabel(node)&&node.matches(sendSelector))):[];
   let button;
   for(let i=0;i<12;i++){
    await pause(60);
    if(!exact())throw Error('ChatGPT draft or conversation changed. Follow-up not sent.');
    const candidates=controls();
    button=one(candidates.filter(node=>!sendDisabled(node)));
    if(button)break;
    if(i===11&&candidates.length)throw Error('No unique enabled follow-up control. Check the ChatGPT draft.');
   }
   const snapshot=beforeTurn(prompt);
   if(!exact()||button&&(!button.isConnected||isComposerStop(button)||sendDisabled(button)))throw Error('Follow-up changed before submission.');
   // Some working composers only expose Stop and handle Enter in the editor.
   if(button)button.click();
   else box.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true}));
   for(let i=0;i<40&&current();i++){
    await pause(75);
    if(!current())break;
    const live=composer();
    if(live&&!draftText(live).trim()){
     job.followUp={prompt,snapshot,until:Date.now()+5000,nextScan:0};
     return job.id;
    }
   }
   throw Error('Follow-up unconfirmed. Check ChatGPT before retrying.');
  }finally{job.sendingFollowUp=false;}
 }
 async function run(job,prompt,attachments=[]){
  try{
   job.path??=conversation();
   if(job.path!==conversation())throw Error('The paired ChatGPT conversation changed before submission.');
   let box;
   void report(job,'progress',{message:'Locating the ChatGPT message input…'});
   for(let i=0;i<30&&active===job;i++){box=composer();if(box)break;await pause(250);}
   if(active!==job)return;
   if(!box){
    const inputs=[...document.querySelectorAll(editable)].filter(usable).length;
    const sends=visibleMatches(document,sendSelector).length;
    throw Error('Builder could not uniquely locate the ChatGPT message input (visible editable fields: '+inputs+', send controls: '+sends+'). No prompt was sent. Check the paired tab.');
   }
   const isGenerating=generating();
   if(isGenerating)throw Error('ChatGPT is still generating in the paired tab. Wait for its response to finish, then retry.');
   const existingDraft=draftText(box);
   const hasDraft=Boolean(existingDraft.trim());
   const sameDraft=hasDraft&&draftKey(existingDraft)===draftKey(prompt);
   const snapshot=beforeTurn(prompt);
   if(sameDraft)void report(job,'progress',{message:'Found the exact prompt already in the ChatGPT composer; resuming without duplicating it…'});
   else if(hasDraft||prompt.trim()){
    void report(job,'progress',{message:hasDraft?'Replacing the existing ChatGPT draft…':'Inserting the prompt…'});
    await putPrompt(job,box,prompt);
    if(active!==job)return;
   }
   // A mixed request must first pass the same enabled-Send gate as a text-only
   // turn, before file selection can independently enable that control.
   let finished,filesReady;
   if(prompt.trim()){
    const textReady=await readyDraft(job,prompt,box,{settleMs:attachments.length?800:0,originalDraft:draftKey(existingDraft)});
    if(!textReady||active!==job)return;
    box=textReady.box;
    finished=textReady;
   }
   if(attachments.length){
    void report(job,'progress',{message:'Preparing native ChatGPT file uploads…'});
    filesReady=await uploadAttachments(box,attachments,job);
    if(active!==job)return;
    // Recheck the text and all attachment evidence together. Do not repair a
    // disappearing draft by inserting text into an already file-enabled input.
    finished=await readyDraft(job,prompt,box,{settleMs:500,filesReady});
   }
   if(!finished||active!==job)return;
   const {button}=finished;
   box=finished.box;
   if(composer()!==box||generating()||draftKey(draftText(box))!==draftKey(prompt)||sendButton(box)!==button||sendDisabled(button)||(filesReady&&!filesReady(box)))throw Error('ChatGPT draft changed just before submission. Nothing was submitted.');
   job.promptEditor=box;
   button.click();
   void report(job,'progress',{message:'Prompt submitted; waiting for ChatGPT…',phase:'submitted'});
   await waitForReply(job,prompt,snapshot,attachments);
  }catch(error){fail(job,error instanceof Error?error.message:'Could not operate the ChatGPT interface.');}
 }
 function beforeTurn(prompt){
  const before=readTurns(prompt).filter(r=>r.role==='user'),beforeNodes=new Set(before.map(r=>r.node)),ids=new Set(before.map(r=>r.id).filter(Boolean));
  const beforePlain=plainPromptLeaves(prompt),plainBeforeNodes=new Set(beforePlain);
  let beforeActivity=new Map(),activitySnapshotFailed=false;
  try{beforeActivity=new Map(publicActivityCandidates().map(({node,label})=>[node,label]));}catch{activitySnapshotFailed=true;}
  return {before,beforeNodes,ids,beforePlain,plainBeforeNodes,beforeCopies:new Set(visibleMatches(document,copySelector)),beforeActivity,activitySnapshotFailed,allowPlainFallback:true};
 }
 async function waitForReply(job,prompt,snapshot,attachments=[]){
  // ChatGPT's idle composer and exact turn anchor are stronger completion
  // signals than a long generic quiet period. Keep the composer-idle guard
  // conservative because transient Stop-button gaps can precede more tokens.
  const REPLY_POLL_MS=100;
  let observer,activitySnapshotTimer,wakeReply,observedStops=[];
  try{
   const {before,beforeNodes,ids,beforePlain,plainBeforeNodes,beforeCopies,beforeActivity,allowPlainFallback}=snapshot;
   const start=Date.now();let sawGenerating=Boolean(snapshot.adopted),idleSince=0,previewRoot,previewSince=0,streamed='',lastProgress=0,ourUser,plainUser,plainCount=0,plainEvidenceAt=0,replyStatus='Waiting for a correlated response…',lastReplyStatus='',unreadableSignature='',unreadableAt=0;
   ourUser=snapshot.adoptedUser||snapshot.retryUser;plainUser=snapshot.adoptedLeaf||snapshot.retryLeaf;if(plainUser)plainEvidenceAt=Date.now();
   plainStreamNode=null;plainStreamStatus='not-run';
   void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG page=waiting-for-turn; match=none'});
   let reportedMatch='none',lastPublicActivityAt=-Infinity,reportedPublicActivity,reportedActivitySignature='',reportedActivityRegionSignature='',reportedActivityTreeSignature='',pageMutations=0,responseMutations=0,characterMutations=0,childMutations=0,lastMutationAt=0,lastDiagnosticAt=0,plainStreamMutations=0,plainStreamTextMutations=0,plainStreamChildMutations=0,plainStreamLastMutationAt=0,plainStreamCaptureAt=0;
   const clearActivityTree=()=>{
    const hadActivity=Boolean(reportedActivityTreeSignature||reportedActivitySignature||job.activityRoot);
    reportedActivityTreeSignature='';reportedActivitySignature='';job.activityRoot=undefined;job.activityId=undefined;job.activityLabel=undefined;
    if(hadActivity)void report(job,'progress',{phase:'activity-clear'});
   };
   let activityCaptureFailed=Boolean(snapshot.activitySnapshotFailed);
   const guardActivity=callback=>{
    if(activityCaptureFailed)return;
    try{return callback();}catch(error){
     activityCaptureFailed=true;
     // Tool activity is supplementary: never let it fail a submitted turn.
     clearActivityTree();
     void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG activity-capture disabled; error='+String(error?.message||error).slice(0,200)});
    }
   };
   if(activityCaptureFailed)void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG activity-capture disabled; initial activity snapshot failed'});
   const publishActivityTree=()=>guardActivity(()=>{
    if(active!==job&&activityJob!==job)return;
    const activity=publicActivityStatus(ourUser?.node||plainUser,beforeActivity);
    const root=activity&&(activity.control?findActivityRegion(activity.node,activity.label):activity.node);
    if(!root||!visible(root)||job.completed&&!activity.control){clearActivityTree();return;}
    const tree=activity.control?serializeActivityTree(root,activity.node):{kind:'text',label:activity.label};
    if(!tree){clearActivityTree();return;}
    job.activityRoot=root;job.activityId=activity.id;job.activityLabel=activity.label;
    const signature=JSON.stringify(tree);
    if(signature.length<=50000&&signature!==reportedActivityTreeSignature){
     reportedActivityTreeSignature=signature;
     void report(job,'progress',{phase:'activity-tree',activityId:activity.id||'public-status',label:activity.label,tree});
     const controls=[];const countControls=node=>{if(node.kind==='control')controls.push({label:node.label,expanded:Boolean(node.expanded),children:node.children?.length||0});for(const child of node.children||[])countControls(child);};countControls(tree);
     void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG activity-tree-shape root='+tree.kind+'; expanded='+Boolean(tree.expanded)+'; children='+(tree.children?.length||0)+'; chars='+signature.length+'; controls='+JSON.stringify(controls.slice(0,12))});
    }
   });
   job.publishActivityTree=publishActivityTree;
   // A loaded document can still be an empty shell. Poll only those frames,
   // then re-correlate the turn once so final text and bindings use live nodes.
   let checkedFrames=false,checkedRemote=false;
   const framePending=node=>{
    if(!node.isConnected)return false;
    const frame=visualizationFrame(node);
    if(!frame)return false;
    if(!frame.body)return frame.info.access==='empty';
    return !layoutVisible(frame.body)||(!(frame.body.innerText||'').trim()&&!frame.body.querySelector(responseWidgetSelector));
   };
   const waitForFrames=async(result,roots)=>{
    if(!job.stopRequested&&!checkedRemote&&result.includes('(Interactive visualization unavailable')){
     checkedRemote=true;
     if(await collectRemoteFrames(roots))return true;
    }
    if(checkedFrames||job.stopRequested||!result.includes(framePlaceholder)&&!result.includes(frameLoading))return false;
    checkedFrames=true;
    const pending=unique(roots.flatMap(root=>root?.matches?.('iframe')?[root]:[...(root?.querySelectorAll?.('iframe')||[])]))
     .filter(framePending).slice(0,8);
    if(!pending.length)return false;
    for(let i=0;i<20&&active===job&&!job.stopRequested;i++){
     await pause(100);
     if(!pending.some(framePending))break;
    }
    return true;
   };
   // When the submit was missed we may first see only the streaming
   // preview. Stop can disappear before that same preview gains its frame.
   let busyPreview='';
   const awaitingFinal=(text,now)=>snapshot.recovered&&!job.stopRequested&&text===busyPreview&&now-idleSince<5000;
   const completeReply=async(result,roots)=>{
    try{const summary=rememberReplyWidgets(job,result,roots);void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG widget-bind '+JSON.stringify(summary)});}
    catch(error){void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG widget-bind failed: '+String(error?.message||error).slice(0,200)});}
    job.completed=true;activityJob=job;publishActivityTree();
    // Prepare the terminal payload while this job is still active; an
    // exception must reach fail() instead of leaving the task port waiting.
    const delivery=report(job,'complete',{text:result});active=undefined;await delivery;
   };
   const scheduleActivityTree=()=>{if(activityCaptureFailed||activitySnapshotTimer!==undefined)return;activitySnapshotTimer=setTimeout(()=>{activitySnapshotTimer=undefined;publishActivityTree();},120);};
   const inResponseContent=node=>{
    let element=node?.nodeType===1?node:node?.parentElement;
    if(!element)return false;
    if(element.matches?.(contentSelector)||element.closest?.(contentSelector))return true;
    // React often mutates a text node's immediate parent while the semantic
    // response body is a nearby ancestor/sibling. Count only mutations within
    // a message/turn-shaped region, not arbitrary page chrome.
    return Boolean(element.closest?.('[data-message-author-role="assistant"],[data-turn="assistant"],article[data-turn="assistant"],section[data-turn="assistant"],[data-testid^="conversation-turn-"],[data-testid^="chat-turn-"]'));
   };
   if(typeof MutationObserver!=='undefined'&&document.body){
    observer=new MutationObserver(records=>{
     let streamBranchChanged=false;
     for(const record of records){
      pageMutations++;lastMutationAt=Date.now();
      if(record.type==='characterData')characterMutations++;
      if(record.type==='childList')childMutations++;
      if(inResponseContent(record.target)||[...record.addedNodes].some(inResponseContent))responseMutations++;
      const target=record.target?.nodeType===1?record.target:record.target?.parentElement;
      if(plainStreamNode&&target&&(plainStreamNode===target||plainStreamNode.contains(target))){
       plainStreamMutations++;plainStreamLastMutationAt=Date.now();streamBranchChanged=true;
       if(record.type==='characterData')plainStreamTextMutations++;
       if(record.type==='childList')plainStreamChildMutations++;
      }
      else if(plainUser)streamBranchChanged=true;
     }
     if(!job.completed&&wakeReply&&observedStops.length&&records.some(record=>{
      const target=record.target;return observedStops.some(stop=>target===stop||[...(record.removedNodes||[])].some(node=>node===stop||node.contains?.(stop)));
     }))wakeReply();
     const activityRoot=job.activityRoot;
     if(job.completed||activityRoot&&records.some(record=>{const target=record.target?.nodeType===1?record.target:record.target?.parentElement;return target&&(activityRoot===target||activityRoot.contains(target)||target.contains?.(activityRoot)||[...record.addedNodes].some(node=>node===activityRoot||activityRoot.contains(node)||node.contains?.(activityRoot)));}))scheduleActivityTree();
     if(!job.completed&&streamBranchChanged&&job.binding&&plainUser&&visible(plainUser)){
      const preview=plainStreamingText(plainUser,beforeCopies);
      if(preview&&preview!==streamed&&preview.length<=200_000){
       streamed=preview;plainStreamCaptureAt=Date.now();
       void report(job,'progress',{phase:'delta',text:preview});
      }
     }
    });
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-expanded','aria-hidden','aria-label','data-testid','disabled','aria-disabled','data-state','hidden','open','class','style']});job.observer=observer;
   }
   while(active===job&&Date.now()-start<20*60_000){
    const path=followFirstTurn(job);
    if(job.path&&path!==job.path)throw Error('Paired ChatGPT conversation changed. Sync stopped.');
    if(job.binding&&(!sync||sync.id!==job.binding||path!==sync.path))throw Error('Paired ChatGPT conversation changed. Sync stopped.');
    // Typing can temporarily replace Stop with Send. Hold completion until
    // this single submission resolves, then follow only its exact new row.
    if(job.sendingFollowUp){await pause(50);continue;}
    if(job.followUp&&Date.now()>job.followUp.until)job.followUp=undefined;
    const messages=readTurns(job.followUp?.prompt||prompt),users=messages.filter(r=>r.role==='user'),lastUser=users.at(-1);
    if(job.followUp){
     const {prompt:text,snapshot:prior}=job.followUp;
     const user=lastUser;
     const fresh=user&&!prior.beforeNodes.has(user.node)&&(user.id?!prior.ids.has(user.id):true)&&matchesPrompt(user,text);
     const scan=!fresh&&!ourUser&&Date.now()>=job.followUp.nextScan;
     if(scan)job.followUp.nextScan=Date.now()+500;
     const leaf=scan&&one(plainPromptLeaves(text).filter(node=>!prior.plainBeforeNodes.has(node)));
     if(fresh||leaf){
      ourUser=fresh?user:undefined;plainUser=leaf||undefined;plainEvidenceAt=Date.now();
      prompt=text;attachments=[];job.followUp=undefined;plainStreamNode=null;
      beforeCopies.clear();for(const copy of prior.beforeCopies)beforeCopies.add(copy);
     }
    }
    observedStops=composerStops();const now=Date.now(),busy=observedStops.length>0;
    if(busy){sawGenerating=true;idleSince=0;}
    else if(sawGenerating){idleSince||=now;}
    else idleSince=0;
    if(busy){previewRoot=undefined;previewSince=0;}
    if(snapshot.adoptedLeaf&&plainUser&&lastUser&&(lastUser.node===plainUser||lastUser.node.contains(plainUser))&&matchesPrompt(lastUser,prompt,attachments)){ourUser=lastUser;plainUser=undefined;}
    if(!ourUser&&lastUser&&!beforeNodes.has(lastUser.node)&&
     (lastUser.id?!ids.has(lastUser.id):users.length>before.length)&&matchesPrompt(lastUser,prompt,attachments)){
     ourUser=lastUser;
     void report(job,'progress',{message:'ChatGPT turn identified; waiting for reply…',phase:'identified'});
    }
    if(!ourUser&&allowPlainFallback&&(!lastUser||beforeNodes.has(lastUser.node)||lastUser.id&&ids.has(lastUser.id))){
     if(!plainUser){
      const leaves=plainPromptLeaves(prompt);plainCount=leaves.length;
      const fresh=leaves.filter(node=>!plainBeforeNodes.has(node));
      if(leaves.length>beforePlain.length&&fresh.length&&fresh.at(-1)===leaves.at(-1)&&(!lastUser||Boolean(lastUser.node.compareDocumentPosition(fresh.at(-1))&4)&&!lastUser.node.contains(fresh.at(-1)))){
       // Repeated presentation copies of the prompt are not separate submissions.
        // Prefer the unique leaf whose own action bounds a correlated reply.
        const correlated=fresh.length>1?fresh.filter(leaf=>Boolean(adjacentReply(leaf,beforeCopies).answer)):fresh;
        plainUser=one(correlated)||fresh.at(-1);plainEvidenceAt=now;
       void report(job,'progress',{message:'Exact submitted prompt located; waiting for reply…',phase:'identified'});
      }
     }
    }
    const matchKind=ourUser?'marked':plainUser?'plain':'none';
    if(matchKind!==reportedMatch){
     reportedMatch=matchKind;
     void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG page=turn-match; match='+matchKind});
    }
    if(!activityCaptureFailed&&(ourUser||plainUser)&&now-lastPublicActivityAt>=1000){
     lastPublicActivityAt=now;
     guardActivity(()=>{
     const activity=publicActivityStatus(ourUser?.node||plainUser,beforeActivity),status=activity?.label||'';
     if(status!==reportedPublicActivity){
      reportedPublicActivity=status;
      const samples=[...document.querySelectorAll('button,[role="button"],[role="status"]')].filter(visible).slice(-100).map(node=>normalized(node.innerText||node.textContent)).filter(text=>/work|search|website|visit|browse/i.test(text)).slice(-8);
      void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG public-activity='+(status||'none')});
      if(samples.length)void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG activity-samples candidates='+publicActivityCandidates().length+'; text='+JSON.stringify(samples)});
     }
     if(activity?.control){
      const node=activity.node,region=findActivityRegion(node,status),tree=region&&serializeActivityTree(region,node);
      const findControl=value=>value?.id===activity.id?value:(value?.children||[]).map(findControl).find(Boolean);
      const expanded=Boolean(findControl(tree)?.expanded??nativeActivityExpansion(node));
      const disclosureEvidence=node.getAttribute('aria-expanded')!==null||Boolean(node.getAttribute('aria-controls'))||node.getAttribute('data-state')!==null||Boolean(knownPublicActivity(node.innerText||node.textContent));
      const signature=activity.id+'|'+status+'|'+expanded+'|'+disclosureEvidence;
      if(signature!==reportedActivitySignature){
       reportedActivitySignature=signature;
       const attr=name=>node.getAttribute(name)||'';
       const nestedControls=node.querySelectorAll('button,[role="button"]').length;
       const diagnostic='LIVE DIAG activity-control tag='+node.tagName.toLowerCase()+'; role='+attr('role')+'; aria-expanded='+(attr('aria-expanded')||'missing')+'; aria-controls='+(attr('aria-controls')||'missing')+'; data-state='+(attr('data-state')||'missing')+'; aria-label='+(attr('aria-label')||'missing')+'; testid='+(attr('data-testid')||'missing')+'; nestedControls='+nestedControls+'; disclosureEvidence='+(disclosureEvidence?'yes':'no');
       void report(job,'progress',{phase:'diagnostic',message:diagnostic});
       if(disclosureEvidence)void report(job,'progress',{phase:'activity',activityId:activity.id,label:status,expanded,toggleable:true,disclosureEvidence});
      }
     }
     const activityRegion=activity?(activity.control?findActivityRegion(activity.node,status):activity.node):undefined;
     if(activityRegion){
      const controls=[...activityRegion.querySelectorAll('button,[role="button"],[aria-expanded],[aria-controls],[data-state],[tabindex]')].filter(visible).slice(0,24).map(node=>({tag:node.tagName.toLowerCase(),role:node.getAttribute('role')||'',expanded:node.getAttribute('aria-expanded')||'',controls:node.getAttribute('aria-controls')||'',state:node.getAttribute('data-state')||'',tabindex:node.getAttribute('tabindex')||'',label:normalized(node.innerText||node.textContent).slice(0,180),className:String(node.className||'').slice(0,160)}));
      const direct=[...activityRegion.children].slice(0,12).map(node=>({tag:node.tagName.toLowerCase(),role:node.getAttribute('role')||'',label:normalized(node.innerText||node.textContent).slice(0,180),className:String(node.className||'').slice(0,160)}));
      const ancestors=[];let ancestor=activity.node;
      for(let depth=0;ancestor&&depth<9;depth++,ancestor=ancestor.parentElement){
       const text=normalized(ancestor.innerText||ancestor.textContent);
       ancestors.push({depth,tag:ancestor.tagName.toLowerCase(),role:ancestor.getAttribute('role')||'',label:text.slice(0,260),textLength:text.length,childCount:ancestor.children.length,controls:[...ancestor.querySelectorAll('button,[role="button"],[aria-expanded],[aria-controls],[data-state],[tabindex]')].filter(visible).slice(0,8).map(control=>({tag:control.tagName.toLowerCase(),role:control.getAttribute('role')||'',label:normalized(control.innerText||control.textContent).slice(0,140),expanded:control.getAttribute('aria-expanded')||'',state:control.getAttribute('data-state')||''})),className:String(ancestor.className||'').slice(0,180)});
      }
      const snapshot=JSON.stringify({tag:activityRegion.tagName.toLowerCase(),role:activityRegion.getAttribute('role')||'',className:String(activityRegion.className||'').slice(0,200),controls,direct,ancestors});
      if(snapshot!==reportedActivityRegionSignature){reportedActivityRegionSignature=snapshot;void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG activity-region '+snapshot.slice(0,7000)});}
      publishActivityTree();
     }else{
      clearActivityTree();reportedActivityRegionSignature='';
     }
     });
    }
    if(!ourUser&&!plainUser&&now-lastProgress>=5000){lastProgress=now;void report(job,'progress',{message:'Waiting for submitted turn ('+turnDiagnostics(prompt,messages)+', exact prompt: '+plainCount+')…',phase:'submitted'});}
    if(ourUser){
     const index=messages.findIndex(r=>r.role==='user'&&(r.node===ourUser.node||(ourUser.id&&r.id===ourUser.id)));
     if(index>=0){
      const nextUser=messages.findIndex((r,i)=>i>index&&r.role==='user');
      if(nextUser>=0&&(!snapshot.targetedRetry||messages.slice(nextUser).some(r=>r.role==='user'&&!beforeNodes.has(r.node)&&(!r.id||!ids.has(r.id)))))throw Error('Another message was sent in the paired ChatGPT conversation. Result not inserted.');
      const answer=messages.slice(index+1,nextUser<0?undefined:nextUser).findLast(r=>r.role==='assistant');
      const ready=!!answer;
      if(answer){
       const fileDiagnostics=JSON.stringify(fileDomDiagnostics(answer.node));
       if(fileDiagnostics!==job.fileDiagnostic){job.fileDiagnostic=fileDiagnostics;void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG file-dom '+fileDiagnostics});}
       const media=[...answer.node.querySelectorAll('img,audio,video,iframe,[role="img"],canvas')].slice(0,20).map(node=>{
        const source=node.currentSrc||node.getAttribute('src')||'';
        return {tag:node.tagName,source:source?(/^[a-z][a-z0-9+.-]*:/i.exec(source)?.[0]||'relative'):'missing',srcset:!!node.getAttribute('srcset'),lazy:!!node.getAttribute('data-src'),visible:visible(node),inBody:answer.content.contains(node),button:!!node.closest('button,[role="button"]'),width:node.naturalWidth||node.clientWidth||0};
       });
       const signature=JSON.stringify(media);
       if(signature!==job.mediaDiagnostic){job.mediaDiagnostic=signature;void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG media '+signature});}
      }
      let bodyRoot;const result=answer?turnText(answer,'assistant'):streamingAssistantTextAfter(ourUser,root=>{bodyRoot=root;});
      if(snapshot.recovered&&busy)busyPreview=result;
      if(answer)publishWidgetDiagnostics(job,[answer.content],result,'marked');
      replyStatus='Waiting for reply (message: '+(answer?1:0)+', completed controls: '+(ready?1:0)+', generating: '+(busy?'yes':'no')+')…';
      if(result&&result!==streamed){streamed=result;void report(job,'progress',{phase:'delta',text:result});}
      if(result.length>200_000)throw Error('ChatGPT reply exceeds the document size limit. Read it in the paired tab.');
      // The native Stop control disappearing is the completion signal.
      // Capture the correlated assistant turn immediately; no Copy toolbar
      // or elapsed-time stability window is required.
      if(result&&(answer||bodyRoot)&&!busy&&(!awaitingFinal(result,now)||answer&&completedCopy(answer))&&(sawGenerating&&Boolean(composer())||answer&&completedCopy(answer))&&(!snapshot.retryOld||result!==snapshot.retryOld||sawGenerating&&Boolean(snapshot.targetedRetry))){
       const roots=[answer?.content||bodyRoot];
       if(await waitForFrames(result,roots))continue;
       await completeReply(result,roots);return;
      }
       if(!busy&&!sawGenerating&&answer&&now-start>=5000&&!completedCopy(answer))throw Error('ChatGPT response was found, but completion could not be confirmed. Read the paired tab.');
     }
    }else if(plainUser&&users.every(user=>Boolean(user.node.compareDocumentPosition(plainUser)&4)&&!user.node.contains(plainUser))){
     const match=visible(plainUser)?adjacentReply(plainUser,beforeCopies,Boolean(snapshot.targetedRetry)):{answer:undefined,newCopies:0,adjacentRows:0,readable:0,gapBlocked:0,tailBlocked:0,multipleBlocked:0,emptyRows:0,scopeBlocked:0,editableBlocked:0,layoutBlocked:0,between:0};
     const preview=visible(plainUser)&&!match.answer&&!snapshot.targetedRetry?plainStreamingText(plainUser,beforeCopies):'';
     const fileRoot=match.answer?.node||plainStreamNode;
     if(fileRoot&&fileRoot.nodeType===1){
      const fileDiagnostics=JSON.stringify(fileDomDiagnostics(fileRoot));
      if(fileDiagnostics!==job.fileDiagnostic){job.fileDiagnostic=fileDiagnostics;void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG file-dom response '+fileDiagnostics.slice(0,12000)});}
     }
     if(match.answer){
      const roots=match.answer.mediaRoots||[match.answer.node];
      const media=roots.flatMap(root=>[...(root.matches('img,audio,video,iframe,[role="img"],canvas')?[root]:[]),...root.querySelectorAll('img,audio,video,iframe,[role="img"],canvas')]).slice(0,20).map(node=>{
       const source=node.currentSrc||node.getAttribute('src')||'';
       return {tag:node.tagName,source:source?(/^[a-z][a-z0-9+.-]*:/i.exec(source)?.[0]||'relative'):'missing',srcset:!!node.getAttribute('srcset'),lazy:!!node.getAttribute('data-src'),visible:visible(node),button:!!node.closest('button,[role="button"]'),width:node.naturalWidth||node.clientWidth||0};
      });
      const signature=JSON.stringify(media);
      if(signature!==job.mediaDiagnostic){job.mediaDiagnostic=signature;void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG media plain '+signature+'; serialized='+match.answer.text.includes('omnium-media:')});}
     }
     // A stream preview can be a transient status while Stop is being
     // replaced. Only the correlated final row can complete immediately.
     const result=replyBody(match.answer?.text||(!busy&&preview?preview:''));
     if(result||busy||preview&&preview!==streamed)plainEvidenceAt=now;
     if(preview.length>200_000)throw Error('ChatGPT reply exceeds the document size limit. Read it in the paired tab.');
     const replySnapshot=result||preview;
     publishWidgetDiagnostics(job,match.answer?(match.answer.mediaRoots||[match.answer.node]):[plainStreamNode],replySnapshot,match.answer?'plain-final':'plain-stream');
     if(snapshot.recovered&&busy)busyPreview=replySnapshot;
     if(replySnapshot&&replySnapshot!==streamed){streamed=replySnapshot;plainStreamCaptureAt=now;void report(job,'progress',{phase:'delta',text:replySnapshot});}
     const detail='plainStream: '+plainStreamStatus+', new Copy: '+match.newCopies+', adjacent: '+match.adjacentRows+', readable: '+match.readable+', empty: '+match.emptyRows+', gap: '+match.gapBlocked+', tail: '+match.tailBlocked+', multiple: '+match.multipleBlocked+', scope: '+match.scopeBlocked+', editor: '+match.editableBlocked+', layout: '+match.layoutBlocked+', between: '+match.between+(match.interval||'')+', generating: '+(busy?'yes':'no');
     replyStatus='Prompt identified; waiting for reply ('+detail+')…';
     // Report changed counts immediately. If multiple new Copy controls have
     // appeared and nothing is generating or readable, fail quickly once the
     // structural evidence is stable; never automatically resend.
     if(!result&&!busy&&match.newCopies>=2){
      if(detail!==unreadableSignature){unreadableSignature=detail;unreadableAt=now;}
     }else{unreadableSignature='';unreadableAt=0;}
     if(!busy&&result&&!sawGenerating&&!match.answer&&now-start>=5000)throw Error('Builder located the submitted prompt, but could not associate a completed response. Read the reply in the paired tab.');
     if(!result&&(idleSince&&now-idleSince>=15000||now-plainEvidenceAt>45_000||(unreadableAt&&now-unreadableAt>=5000)))throw Error('Builder located the submitted prompt, but could not associate its response body ('+detail+'). Received text was retained; read the reply in the paired tab.');
     if(result.length>200_000)throw Error('ChatGPT reply exceeds the document size limit. Read it in the paired tab.');
     let settledPreview=false;
     if(!busy&&!match.answer&&result&&sawGenerating&&plainStreamNode&&composer()){
      const semantic=plainStreamNode.matches(contentSelector)||Boolean(plainStreamNode.querySelector(contentSelector));
      const activityOnly=!semantic&&publicStatusLabels.has(normalized(result).replace(/[.…]+$/,'').toLowerCase());
      const idle=composerIdle();
      if(previewRoot!==plainStreamNode||!previewSince||plainStreamCaptureAt>previewSince){
       previewRoot=plainStreamNode;previewSince=now;
       void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG widget-preview '+JSON.stringify({chars:result.length,semantic,activityOnly,idle})});
      }
      // Do not mistake a bare activity label for the reply. A genuine
      // answer with that same text can still finish via a body or toolbar.
      settledPreview=!activityOnly&&!awaitingFinal(result,now)&&now-previewSince>=(idle&&semantic?400:1200);
     }else{previewRoot=undefined;previewSince=0;}
     if(result&&!busy&&(match.answer||settledPreview||job.stopRequested)&&(!snapshot.retryOld||result!==snapshot.retryOld||sawGenerating&&Boolean(snapshot.targetedRetry))){
      {
       // Keep the exact user leaf pinned when the submitted turn first appears.
       // Reply content can echo a short prompt, including inside widgets.
       // Ignore matches in the independently action-correlated reply, but
       // reject a removed/changed prompt or later matching leaf outside it.
       const replyRoots=(match.answer?(match.answer.mediaRoots||[match.answer.node]):[plainStreamNode]).filter(Boolean);
       const boundary=match.answer?.promptBoundary;
        const leaves=plainPromptLeaves(prompt).filter(node=>!replyRoots.some(root=>root===node||root.contains(node))&&
         !(boundary&&node!==plainUser&&Boolean(plainUser.compareDocumentPosition(node)&4)&&Boolean(node.compareDocumentPosition(boundary)&4)));
       if(!visible(plainUser)||normalized(textOf(plainUser))!==normalized(prompt)||(!snapshot.retryLeaf&&!snapshot.adoptedLeaf&&plainBeforeNodes.has(plainUser))||(!snapshot.targetedRetry&&leaves.at(-1)!==plainUser)){
        void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG widget-correlation '+JSON.stringify({pinned:visible(plainUser),exact:normalized(textOf(plainUser))===normalized(prompt),latest:leaves.at(-1)===plainUser,remaining:leaves.length,roots:replyRoots.length})});
        throw Error('Builder found ambiguous prompt text. Read the reply in the paired tab.');
       }
       if(await waitForFrames(result,replyRoots))continue;
       await completeReply(result,replyRoots);return;
      }
     }
    }else if(plainUser&&messages.length)throw Error('ChatGPT conversation changed while matching an unmarked turn. Read the reply in the paired tab.');
    else if(now-start>20_000)throw Error('Prompt was submitted, but Builder could not identify its new turn ('+turnDiagnostics(prompt)+', exact prompt: '+plainCount+'). Do not resend until you check the paired tab.');
    if((ourUser||plainUser)&&(replyStatus!==lastReplyStatus||now-lastProgress>=5000)){lastReplyStatus=replyStatus;lastProgress=now;void report(job,'progress',{message:replyStatus,phase:'identified'});}
    if(job.binding&&now-lastDiagnosticAt>=1000){
     lastDiagnosticAt=now;
     const candidates=visibleMatches(document,contentSelector);
     const candidateChars=candidates.reduce((n,node)=>n+textOf(node).length,0);
     const detail='LIVE DIAG t='+(now-start)+'ms; generating='+(generating()?'yes':'no')+'; userMatched='+(ourUser?'yes':plainUser?'plain':'no')+'; pageMutations='+pageMutations+'; responseMutations='+responseMutations+'; textMutations='+characterMutations+'; childMutations='+childMutations+'; responseNodes='+candidates.length+'; responseChars='+candidateChars+'; extractedChars='+(streamed.length)+'; plainStream='+plainStreamStatus+'; streamNodeChars='+(plainStreamNode?textOf(plainStreamNode).length:0)+'; streamNodeMutations='+plainStreamMutations+'; streamNodeTextMutations='+plainStreamTextMutations+'; streamNodeChildMutations='+plainStreamChildMutations+'; streamNodeLastMutationAgo='+(plainStreamLastMutationAt?now-plainStreamLastMutationAt:'never')+'ms; lastCaptureAgo='+(plainStreamCaptureAt?now-plainStreamCaptureAt:'never')+'ms; lastMutationAgo='+(lastMutationAt?now-lastMutationAt:'never')+'ms';
     void report(job,'progress',{message:detail,phase:'diagnostic'});
    }
    // Never leave an identified turn permanently busy after the native
    // composer has returned to its idle controls. Normal completion wins
    // above; if the final DOM cannot be correlated, retain streamed text.
    if(job.stopRequested&&!busy&&idleSince&&Boolean(composer())&&job.lastText){await completeReply(job.lastText,[]);return;}
    if(idleSince&&now-idleSince>=15000)throw Error('ChatGPT finished, but Builder could not finalize its response. Received text was retained; use Current to recover the completed turn.');
    await new Promise(resolve=>{
     const done=()=>{clearTimeout(timer);wakeReply=undefined;resolve();};
     const timer=setTimeout(done,REPLY_POLL_MS);wakeReply=done;
    });
   }
   observer?.disconnect();
   if(active===job)throw Error('Builder timed out waiting for completion. Check the actual ChatGPT tab before retrying.');
  }catch(error){observer?.disconnect();clearTimeout(activitySnapshotTimer);if(activityJob===job)activityJob=undefined;fail(job,error instanceof Error?error.message:'Could not operate the ChatGPT interface.');}
 }
 // Linking to an ongoing native response is an observation, not a submission.
 // Pin a rendered user turn and keep only its current response interval.
 const assistantOnlyActions=assistantActionSelector.split(',').filter(selector=>!copySelector.split(',').includes(selector)).join(',');
 function promptAtCopy(copy){
  if(!copy||/copy response/i.test([copy.getAttribute('aria-label'),copy.getAttribute('title')].join(' ')))return;
  const edit=copy.matches(editActionSelector);
  for(let row=copy.parentElement,depth=0;row&&depth<32;row=row.parentElement,depth++){
   if(row.matches('main,body,html,[role="main"],nav,aside')||composerBoundaryEditors(row).length)break;
   const copies=visibleMatches(row,copySelector).filter(turnCopyCandidate);
   if(copies.length>1||(!edit&&copies.length!==1)||visibleMatches(row,assistantOnlyActions).length)break;
   if(row.closest(roleSelector)&&explicitRole(row.closest(roleSelector))==='assistant')break;
   const prompt=precedingText(row,copy).trim();
   if(!prompt||prompt.length>200000)continue;
   const leaves=plainPromptLeaves(prompt,row).filter(node=>row.contains(node));
   // The public turn action identifies its own row even if a fragmented
   // multiline prompt is not a single searchable text leaf.
   const leaf=one(leaves)||[...row.querySelectorAll(contentSelector)].find(node=>visible(node)&&normalized(textOf(node))===normalized(prompt));
   if(leaf)return {prompt:textOf(leaf)||prompt,leaf,row};
   // A rendered row's complete plain text can identify a direct-text prompt.
   if(normalized(textOf(row))===normalized(prompt))return {prompt:textOf(row),leaf:row,row};
  }
 }
 function inFlightTurn(){
  const turns=readTurns(),user=turns.findLast(turn=>turn.role==='user');
  if(user){
   const following=turns.slice(turns.indexOf(user)+1);
   if(following.length<=1&&following.every(turn=>turn.role==='assistant')){
    const prompt=turnText(user,'user');
    if(prompt&&prompt.length<=200000&&(!following.length||generating()||!completedCopy(following[0]))){
     const snapshot=beforeTurn(prompt);snapshot.adoptedUser=user;
     return {prompt,snapshot,anchor:user.node};
    }
   }
  }
  const copies=visibleMatches(document,copySelector).filter(turnCopyCandidate),edits=visibleMatches(document,editActionSelector);
  const candidates=[...copies,...edits].sort((a,b)=>a===b?0:a.compareDocumentPosition(b)&4?-1:1);
  for(const action of candidates.reverse()){
   if(turns.some(turn=>turn.role==='assistant'&&turn.node.contains(action)))continue;
   const candidate=promptAtCopy(action);if(!candidate)continue;
   const {prompt,leaf,row}=candidate;
   // Do not mistake a previous generic assistant Copy for the new prompt.
   const later=copies.filter(copy=>!row.contains(copy)&&Boolean(action.compareDocumentPosition(copy)&4));
   if(later.length)continue;
   const snapshot=beforeTurn(prompt);snapshot.adoptedLeaf=leaf;
   for(const own of copies.filter(copy=>row.contains(copy)))snapshot.beforeCopies.delete(own);
   const preview=plainStreamingText(leaf,snapshot.beforeCopies);
   if(preview||action.matches(editActionSelector)||copies.at(-1)===action&&copies.length%2===1)return {prompt,snapshot,anchor:leaf};
  }
 }
 // Historical layouts without author attributes still expose the public
 // "You said:" heading. Each heading starts a new user turn, independently
 // of how many Copy widgets happen to be mounted inside the answer.
 const historyBefore=(a,b)=>a!==b&&Boolean(a.compareDocumentPosition(b)&4);
 function historyHeadings(role='user'){
  const label=role==='user'?'You said:':'ChatGPT said:';
  const matches=node=>headingRole(textOf(node))===role;
  const semantic=visibleMatches(document,'h1,h2,h3,h4,h5,h6,[role="heading"]').filter(matches);
  const nodes=unique([...semantic,...(role==='assistant'&&semantic.length?[]:plainPromptLeaves(label))]);
  return nodes.filter(node=>!node.closest(nonMessage)&&(!node.closest(contentSelector)||node.closest(roleSelector)&&explicitRole(node.closest(roleSelector))===role)&&!nodes.some(other=>other!==node&&node.contains(other))).sort((a,b)=>historyBefore(a,b)?-1:1);
 }
 // Author headings are independent of whether the web UI has mounted its
 // hover-only action controls. Use the actual idle composer as the final
 // boundary when there is no later heading or completed response toolbar.
 function historyEndBoundary(){
  const box=composer();
  return box&&(box.closest(composerRegion)||box);
 }
 function headingPair(heading,next,assistants,copies,endBoundary){
  const before=contentBetween(heading,assistants[0],undefined,undefined,true,true,'user');
  const prompt=before?.join('\n\n').trim();
  if(!prompt)return;
  const roots=[],parts=[];
  for(let i=0;i<assistants.length;i++){
   const assistant=assistants[i],end=assistants[i+1]||next;
   const afterCopies=copies.filter(copy=>historyBefore(assistant,copy)&&(!end||historyBefore(copy,end)));
   const target=afterCopies.filter(historyStrongCopy).at(-1)||end||endBoundary;
   if(!target||!historyBefore(assistant,target))return;
   const fragments=contentBetween(assistant,target,roots,undefined,true,false,'assistant');
   if(!fragments)return;
   parts.push(...fragments);
  }
  if(!parts.length)return;
  return {anchor:heading,prompt,text:replyBody(joinResponseBlocks(parts)),roots};
 }
 function historyStrongCopy(copy){
  const row=nativeTurnToolbar(copy);
  if(row&&!userToolbar(row))return true;
  if(copy.matches(explicitCopySelector))return true;
  // Buttons may be wrapped individually; find the toolbar without climbing
  // past another Copy's ownership boundary.
  for(let parent=copy.parentElement,depth=0;parent&&depth<5;parent=parent.parentElement,depth++){
   if(parent.matches('main,body,html,[role="main"]')||visibleMatches(parent,copySelector).filter(turnCopyCandidate).some(other=>other!==copy))break;
   if(visibleMatches(parent,assistantOnlyActions).length)return true;
  }
  return false;
 }
 function headingHistoryPairs(headings,assistantHeadings,copies,userActions,pairs,records,busy,stats){
  const endBoundary=busy?undefined:historyEndBoundary();
  for(let i=0;i<headings.length;i++){
   const heading=headings[i],next=headings[i+1];
   if(pairs.some(pair=>pair.anchor.contains(heading))||busy&&!next)continue;
   const interval=copies.filter(copy=>historyBefore(heading,copy)&&(!next||historyBefore(copy,next)));
   const assistant=assistantHeadings.filter(node=>historyBefore(heading,node)&&(!next||historyBefore(node,next)));
   if(assistant.length){
    const pair=headingPair(heading,next,assistant,copies,endBoundary);
    if(pair){
     const existing=pairs.find(item=>historyBefore(heading,item.anchor)&&(!next||historyBefore(item.anchor,next)));
     if(existing){if(normalized(existing.prompt)===normalized(pair.prompt)){pair.key=existing.key;pairs[pairs.indexOf(existing)]=pair;}}
     else pairs.push(pair);
     stats.authorPairs++;continue;
    }
    stats.authorMiss++;
   }
   // An Edit or Share prompt action can identify the user side even when
   // the user Copy was not mounted. Never use an assistant Copy as the
   // beginning of the reply merely because it was the first one found.
   const ownActions=userActions.filter(action=>historyBefore(heading,action)&&(!next||historyBefore(action,next)));
   const userCopies=interval.filter(copy=>userToolbar(nativeTurnToolbar(copy)));
   const explicitUser=[...ownActions,...userCopies].sort((a,b)=>historyBefore(a,b)?-1:1)[0];
   const first=explicitUser||interval[0];
   if(!first){stats.headingMiss++;continue;}
   const owner=promptAtCopy(first);
   if(!owner&&!explicitUser&&historyStrongCopy(first)){stats.headingMiss++;continue;}
   const promptParts=contentBetween(heading,first,undefined,undefined,Boolean(explicitUser),true,explicitUser?'user':undefined);
   const prompt=String((explicitUser&&promptParts?.join('\n\n'))||owner?.prompt||promptParts?.join('\n\n')||'').replace(/^you said:\s*/i,'').trim();
   if(promptParts?.length&&normalized(promptParts.join(' '))!==normalized(prompt)&&!promptParts.every(part=>normalized(part)===normalized(prompt))){stats.headingMiss++;continue;}
   if(!prompt){stats.headingMiss++;continue;}
   const anchor=owner?.leaf||heading;
   if(pairs.some(pair=>pair.anchor.contains(anchor)||anchor.contains(pair.anchor))||records.some(record=>record.role==='assistant'&&record.node.contains(anchor)))continue;
   // The final response toolbar, not any internal widget's Copy, ends this
   // turn. A following user heading is a second independent boundary.
   const firstRow=nativeTurnToolbar(first);
   const rest=interval.filter(copy=>historyBefore(first,copy)&&!firstRow?.contains(copy)),strong=rest.filter(historyStrongCopy);
   const target=strong.at(-1)||(explicitUser?(next||endBoundary):undefined)||rest.at(-1)||next;
   if(!target){stats.headingMiss++;continue;}
   const roots=[],inner=new Set(rest.filter(copy=>copy!==target));
   let parts=contentBetween(first,target,roots,inner,true,false,explicitUser?'assistant':undefined);
   if(!explicitUser&&!strong.length&&next&&target!==next){
    // If the last generic Copy was itself a widget, retain the text after it
    // through the next user heading rather than truncating the reply there.
    const extraRoots=[],extra=contentBetween(target,next,extraRoots,new Set(),true);
    if(extra?.some(part=>part.trim())){
     const allRoots=[],all=contentBetween(first,next,allRoots,new Set(rest),true);
     if(all?.length){parts=all;roots.splice(0,roots.length,...allRoots);}
    }
   }
   if(!parts?.length){stats.headingMiss++;continue;}
   pairs.push({anchor,prompt,text:replyBody(joinResponseBlocks(parts)),roots});
   stats.headingPairs++;
  }
 }
 // Collect only completed, author/action-correlated turns. The live turn is
 // reserved separately, so a partially generated message never imports twice.
 function importConversation(scope,busy,frameRoots){
  if(scope==='live'||scope===undefined)return [];
  const limit=scope==='all'?Infinity:Math.max(0,Number(scope)-(busy?1:0));
  if(!limit)return [];
  const records=readTurns(undefined,true),pairs=[],stats={users:records.filter(turn=>turn.role==='user').length,assistants:records.filter(turn=>turn.role==='assistant').length,headings:0,headingPairs:0,headingMiss:0,assistantHeadings:0,authorPairs:0,authorMiss:0,empty:0,oversize:0,serializationError:0};
  for(let index=0;index<records.length;index++){
   const user=records[index];
   if(user.role!=='user')continue;
   let end=index+1;while(records[end]?.role==='assistant')end++;
   const answers=records.slice(index+1,end);
   if(!answers.length||busy&&end===records.length&&!completedCopy(answers.at(-1)))continue;
   pairs.push({anchor:user.node,key:user.id&&answers.at(-1).id?user.id+':'+answers.at(-1).id:undefined,prompt:turnText(user,'user'),answers,roots:answers.map(answer=>answer.content)});
  }
  // A real Edit anchor and a unique assistant-specific toolbar bound the
  // reply even when the response contains its own generic Copy widgets.
  // Never apply this exception across another Edit or explicit user turn.
  const copies=visibleMatches(document,copySelector).filter(turnCopyCandidate),edits=visibleMatches(document,editActionSelector);
  const headings=historyHeadings(),assistantHeadings=historyHeadings('assistant');stats.headings=headings.length;stats.assistantHeadings=assistantHeadings.length;
  headingHistoryPairs(headings,assistantHeadings,copies,unique([...edits,...visibleMatches(document,'button[aria-label="Share prompt"]')]),pairs,records,busy,stats);
  const strongCopy=historyStrongCopy;
  for(const copy of copies){
   if(!userToolbar(nativeTurnToolbar(copy)))continue;
   // If author detection already paired a partial body, the independently
   // bounded native interval is better evidence of its complete extent.
   const owner=pairs.find(pair=>pair.anchor.contains(copy));
   const leaf=owner&&one(plainPromptLeaves(owner.prompt,owner.anchor));
   const candidate=leaf?{leaf,prompt:owner.prompt}:promptAtCopy(copy);
   if(!candidate)continue;
   const existing=owner||pairs.find(pair=>pair.anchor.contains(candidate.leaf)||candidate.leaf.contains(pair.anchor));
   if(existing&&normalized(existing.prompt)!==normalized(candidate.prompt))continue;
   const match=nativeBoundedReply(candidate.leaf,copies);
   if(match){
    const pair={anchor:existing?.anchor||candidate.leaf,key:existing?.key,prompt:candidate.prompt,text:match.text,roots:match.mediaRoots};
    if(existing)pairs[pairs.indexOf(existing)]=pair;else pairs.push(pair);
   }
  }
  for(let i=0;i<edits.length;i++){
   const edit=edits[i],candidate=promptAtCopy(edit);if(!candidate)continue;
   if(pairs.some(pair=>pair.anchor.contains(candidate.leaf)||candidate.leaf.contains(pair.anchor)))continue;
   if(records.some(record=>record.role==='assistant'&&record.node.contains(candidate.leaf)))continue;
   const next=edits[i+1],eligible=copies.filter(copy=>Boolean(edit.compareDocumentPosition(copy)&4)&&(!next||Boolean(copy.compareDocumentPosition(next)&4))&&!candidate.row.contains(copy));
   const own=copies.filter(copy=>candidate.row.contains(copy));
   const strong=eligible.filter(strongCopy);
   if(strong.length===1){
    const target=strong[0],start=[edit,...own].sort((a,b)=>a===b?0:a.compareDocumentPosition(b)&4?-1:1).at(-1);
    const roots=[],inner=new Set(eligible.filter(copy=>copy!==target&&!strongCopy(copy)));
    const parts=contentBetween(start,target,roots,inner);
    if(richReplyParts(parts)){
     pairs.push({anchor:candidate.leaf,prompt:candidate.prompt,text:joinResponseBlocks(parts),roots});continue;
    }
   }
   if(eligible.length!==1)continue;
   const match=adjacentReply(candidate.leaf,new Set(copies.filter(copy=>!own.includes(copy)&&copy!==eligible[0])),true).answer;
   if(match?.copy!==eligible[0])continue;
   pairs.push({anchor:candidate.leaf,prompt:candidate.prompt,text:match.text,roots:match.mediaRoots||[match.node]});
  }
  // In a completely unmarked layout use consecutive Copy boundaries, with
  // a structurally correlated reply for each pair. A gap is not a license
  // to shift the pairing by one and import assistant text as a user message.
  {
   for(let index=0;index+1<copies.length;index+=2){
    const first=copies[index],second=copies[index+1];
    // A heading-owned interval has already been resolved (or explicitly
    // reported incomplete). Do not reinterpret its widget controls as turns.
    if(headings.some(heading=>historyBefore(heading,first)))continue;
    const candidate=promptAtCopy(first);
    if(!candidate)continue;
    if(pairs.some(pair=>pair.anchor.contains(candidate.leaf)||candidate.leaf.contains(pair.anchor)))continue;
    if(records.some(record=>record.role==='assistant'&&record.node.contains(candidate.leaf)))continue;
    const excludedCopies=new Set(copies.filter(copy=>copy!==first&&copy!==second));
    const match=adjacentReply(candidate.leaf,excludedCopies,true).answer;
    if(!match||match.copy!==second)continue;
    pairs.push({anchor:candidate.leaf,prompt:candidate.prompt,text:match.text,roots:match.mediaRoots||[match.node]});
   }
  }
  // Distinguish heading discovery from successful pairing across all
  // fallback routes. Only public boundary counts, not prompt content.
  stats.unpairedHeadings=0;stats.intervals=headings.map((heading,index)=>{
   const next=headings[index+1],inside=node=>historyBefore(heading,node)&&(!next||historyBefore(node,next));
   const matched=pairs.some(pair=>pair.anchor.contains(heading)||pair.anchor===heading||inside(pair.anchor));
   if(!matched&&(!busy||next))stats.unpairedHeadings++;
   return [assistantHeadings.filter(inside).length,copies.filter(inside).length,edits.filter(inside).length,matched?1:0];
  }).slice(-20);
  pairs.sort((a,b)=>a.anchor===b.anchor?0:a.anchor.compareDocumentPosition(b.anchor)&4?-1:1);
  const selected=pairs.slice(-limit),out=[];out.stats=stats;
  for(const pair of selected){
   const prompt=pair.prompt?.trim();let response;
   try{response=prepareFileOutput(pair.answers?joinResponseBlocks(pair.answers.map(answer=>turnText(answer,'assistant')).filter(Boolean)):pair.text||'');}catch{stats.serializationError++;out.incomplete=true;continue;}
   if(!prompt||!response.trim()){stats.empty++;out.incomplete=true;continue;}
   if(prompt.length>200000||response.length>200000){stats.oversize++;out.incomplete=true;continue;}
   if(frameRoots)for(const root of pair.roots||[])if(root?.matches?.('iframe')||root?.querySelector?.('iframe'))frameRoots.push(root);
   try{rememberReplyWidgets({id:'import-'+crypto.randomUUID()},response,pair.roots);}catch{}
   out.push({prompt,response,...(pair.key?{key:pair.key}:{})});
  }
  if(stats.unpairedHeadings)out.incomplete=true;
  return out;
 }
 // ChatGPT often keeps the entire conversation mounted, but very long
 // conversations may virtualize older turns. Visit the public scroll region
 // only for an explicit history import, preserving the user's scroll position.
 // Public widget identities survive a remount; their generated IDs and
 // current UI state do not. Use the same structural reply identity as the
 // document reconciliation for unmarked virtualized conversation windows.
 function historyResponseIdentity(response){
  let leadingActivity=false;
  const identity=response.trim().replace(/\[(?:\\.|[^\]\\])*\]\(<omnium-widget:(widget-[a-z0-9-]+)> "omnium-widget:([^"\r\n]+)"\)/g,(marker,id,json,offset)=>{
   let state;try{state=JSON.parse(decodeURIComponent(json));}catch{return marker;}
   if(state?.version!==1||state.id!==id||typeof state.label!=='string'||!['choice','action','input','slider','dropdown'].includes(state.kind))return marker;
   if(offset===0&&state.kind==='action'&&state.variant==='disclosure'&&/^Worked for (?:\d{1,4}[hms](?:\s+|$))+$/i.test(state.label)){leadingActivity=true;return '';}
   return '\u0000'+widgetIdentity(state)+'\u0000';
  }).trim();
  return identity||(leadingActivity?'\u0000native-work-duration\u0000':response.trim());
 }
 const historyKey=turn=>({native:turn.key,content:JSON.stringify([turn.prompt.trim(),historyResponseIdentity(turn.response)])});
 function mergeHistoryWindows(earlier,later){
  const a=earlier.map(historyKey),b=later.map(historyKey);
  if(!a.length)return later;if(!b.length)return earlier;
  const same=(left,right)=>Boolean(left&&right&&(left.native&&right.native?left.native===right.native:left.content===right.content));
  const contains=(hay,needle)=>hay.some((_,i)=>needle.every((key,j)=>same(hay[i+j],key)));
  if(contains(a,b))return earlier;
  if(contains(b,a))return later;
  for(let n=Math.min(a.length,b.length);n>0;n--)if(a.slice(-n).every((key,i)=>same(key,b[i])))return [...earlier,...later.slice(n)];
  return [...earlier,...later];
 }
 // Only inspect inert JSON for the current conversation. Never evaluate page scripts.
 function summarizeHistorySource(data,id,get=(value,key)=>value&&Object.hasOwn(value,key)?value[key]:undefined){
  const nodes=get(data,'mapping');
  let key=get(data,'current_node'),users=0,answers=0,other=0;
  if((get(data,'conversation_id')??get(data,'id'))!==id)return 'unsupported response';
  if(!nodes||typeof nodes!=='object'||Array.isArray(nodes)||typeof key!=='string'){
   const shape=value=>value===null?'null':Array.isArray(value)?'array('+value.length+')':typeof value==='object'?'object('+Object.keys(value).length+')':typeof value;
   return 'mapping='+shape(nodes)+' current_node='+shape(key);
  }
  const seen=new Set();
  while(key!==null){
   const node=get(nodes,key);
   if(typeof key!=='string'||seen.has(key)||!node)return 'incomplete branch';
   seen.add(key);
   const message=get(node,'message');
   if(message&&!get(get(message,'metadata'),'is_visually_hidden_from_conversation')){
    const role=get(get(message,'author'),'role'),recipient=get(message,'recipient'),channel=get(message,'channel');
    if(role==='user')users++;
    else if(role==='assistant'&&(!recipient||recipient==='all')&&(!channel||channel==='final'))answers++;
    else other++;
   }
   key=get(node,'parent');
  }
  return 'root reached · '+users+' prompts · '+answers+' replies · '+other+' other nodes';
 }
 // Read only literal JSON strings in the router's initial document stream.
 // Do not execute script, resolve plugins, or traverse unrelated page state.
 function streamedHistorySource(id){
  const chunks=[];
  let budget=8*1024*1024,limited=false;
  for(const script of document.querySelectorAll('script:not([src])')){
   const raw=script.textContent||'';
   if(!raw.slice(0,160).includes('streamController.enqueue'))continue;
   if(raw.length>budget||chunks.length>=256){limited=true;break;}
   budget-=raw.length;
   const call=/^\s*(?:window\.)?__(?:reactRouter|remix)Context\.streamController\.enqueue\(\s*("[\s\S]*")\s*\)\s*;?\s*$/.exec(raw);
   if(!call)continue;
   try{chunks.push(JSON.parse(call[1]));}catch{}
  }
  const stream=chunks.join('');
  const flags=['mapping','current_node','turns','messages','has_more'].filter(key=>stream.includes('"'+key+'"'));
  const detail='stream chunks='+chunks.length+' · '+Math.ceil(stream.length/1024)+'Ki chars · linked='+(stream.includes(id)?1:0)+' · fields='+(flags.join(',')||'none')+(limited?' · limited':'');
  if(limited||!stream.includes(id)||!flags.includes('mapping')||!flags.includes('current_node'))return {detail};
  // Deferred records share indices with the first table. Keep references
  // as numbers and inspect only the fields needed to count this branch.
  const table=[];
  let lines=0,partial;
  const inspect=(item,get)=>{
   const summary=summarizeHistorySource(item,id,get);
   if(summary.startsWith('root reached'))return {detail,summary};
   if(!partial||summary==='incomplete branch')partial={detail,summary};
  };
  for(const match of stream.matchAll(/[^\r\n]+/g)){
   if(++lines>512)return {detail:detail+' · record limit'};
   let record;
   try{record=JSON.parse(match[0].replace(/^[PE]\d+:/,''));}catch{return {detail:detail+' · unsupported encoding'};}
   if(record&&Object.hasOwn(record,'mapping')&&(record.conversation_id??record.id)===id){
    const found=inspect(record);if(found)return found;
   }
   if(!Array.isArray(record))continue;
   if(table.length+record.length>250000)return {detail:detail+' · index limit'};
   for(const item of record)table.push(item);
  }
  const deref=index=>index===-5?null:Number.isSafeInteger(index)&&index>=0?table[index]:undefined;
  const fields=new WeakMap();
  function get(object,name){
   if(!object||typeof object!=='object'||Array.isArray(object))return;
   let keys=fields.get(object);
   if(!keys){
    keys=new Map();
    for(const key of Object.keys(object)){
     if(!/^_\d+$/.test(key))continue;
     const label=deref(Number(key.slice(1)));
     if(typeof label==='string')keys.set(label,object[key]);
    }
    fields.set(object,keys);
   }
   return deref(keys.get(name));
  }
  const mappingKeys=new Set();
  for(let i=0;i<table.length;i++)if(table[i]==='mapping')mappingKeys.add('_'+i);
  if(mappingKeys.size)for(const item of table){
   if(!item||typeof item!=='object'||Array.isArray(item)||!Object.keys(item).some(key=>mappingKeys.has(key)))continue;
   if((get(item,'conversation_id')??get(item,'id'))!==id)continue;
   const found=inspect(item,get);if(found)return found;
  }
  return partial||{detail:detail+' · no linked mapping'};
 }
 // Share one deadline and decoded byte budget across distinct observed reads.
 async function checkObservedHistory({route,search},id,current,budget){
  const {signal}=budget;
  try{
   const url=new URL('/'+route.replace(':chat',id)+search,location.origin);
   if(!current()||url.origin!==location.origin)return 'link changed';
   const response=await fetch(url.href,{method:'GET',mode:'same-origin',credentials:'same-origin',redirect:'error',cache:'no-store',signal});
   if(!current())return 'link changed';
   if(!response.ok){
    if([401,403,429].includes(response.status))budget.stop='HTTP '+response.status;
    void response.body?.cancel().catch(()=>{});
    return 'HTTP '+response.status;
   }
   if(!response.headers.get('content-type')?.includes('application/json')||!response.body){void response.body?.cancel().catch(()=>{});return 'non-JSON response';}
   const reader=response.body.getReader(),decoder=new TextDecoder();
   let json='';
   for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    budget.left-=value.byteLength;
    if(!current()||budget.left<0){await reader.cancel();return current()?'over 16 MiB limit':'link changed';}
    json+=decoder.decode(value,{stream:true});
   }
   if(!current())return 'link changed';
   const data=JSON.parse(json+decoder.decode());
   for(const body of [data,data?.conversation,data?.data,data?.data?.conversation]){
    if(!body||typeof body!=='object')continue;
    if(Object.hasOwn(body,'mapping')){
     const summary=summarizeHistorySource(body,id);
     if(summary!=='unsupported response')return summary;
    }
    if((body.conversation_id??body.id??id)!==id)continue;
    for(const key of ['turns','messages','items']){
     if(Array.isArray(body[key]))return 'HTTP 200 · '+body[key].length+' '+key+' · '+(body.has_more===true||body.next_cursor?'more pages':'coverage unknown');
    }
   }
   return 'HTTP 200 · unsupported response';
  }catch{return signal.aborted?'timed out':'read failed';}
 }
 async function checkHistorySource(binding,path,fresh=false){
  const current=()=>sync?.id===binding&&sync.path===path&&conversation()===path;
  const id=/\/c\/([a-z0-9_-]+)\/?$/i.exec(path)?.[1];
  if(!id||!current()||location.origin!=='https://chatgpt.com')return 'open a linked conversation';
  const loadEarlier=()=>{
   if(!current()||active||generating()||voiceExit())return false;
   const buttons=visibleMatches(document,'button').filter(node=>{
    if(!node.closest('main,[role="main"]')||node.closest(turnSelector+','+contentSelector+',form,nav,aside,header,[role="dialog"],[role="menu"]')||
       node.form||sendDisabled(node)||node.getAttribute('aria-busy')==='true')return false;
    return /^(?:load|show) (?:older|earlier|previous) messages$/i.test(sendLabel(node)||textOf(node));
   });
   if(buttons.length!==1)return false;
   buttons[0].click();return true;
  };
  if(fresh)await globalThis.__omniumAwaitOriginal?.(id,current);
  if(!current())return 'link changed';
  if(globalThis.__omniumRefreshHistory)await globalThis.__omniumRefreshHistory(id,current,loadEarlier);
  if(!current())return 'link changed';
  let source=globalThis.__omniumHistoryTiming?.(id);
  // During startup give the native request priority. Relinking an already
  // loaded tab must not restart this grace period.
  const remaining=15000-(globalThis.performance?.now?.()??15000);
  if(source?.historySeen===false&&remaining>0&&typeof PerformanceObserver==='function'){
   await new Promise(resolve=>{
    const observer=new PerformanceObserver(list=>{
     if(!current()||list.getEntries().some(entry=>entry.name.includes(id)))finish();
    });
    const timer=setTimeout(finish,remaining);
    function finish(){clearTimeout(timer);observer.disconnect();resolve();}
    observer.observe({type:'resource'});
   });
   if(!current())return 'link changed';
   if(['unavailable','listening'].includes(source.originalState)){
    await globalThis.__omniumRefreshHistory?.(id,current,loadEarlier);
    if(!current())return 'link changed';
   }
   source=globalThis.__omniumHistoryTiming?.(id);
  }
  const timing=source?.report||'timing unavailable';
  const mounted=document.querySelectorAll('[data-message-author-role="user"]').length||historyHeadings().length;
  const results=[];
  const original=source?.original;
  // A verified native comparison already answers the check. Avoid scanning
  // unrelated page scripts and returning the full resource log again.
  if(source?.comparisonReport&&(!fresh||source.originalState==='messages'))return source.comparisonReport;
  if(original)results.push('original · '+original);
  const reads=source?.reads||[];
  if(original&&!['unavailable','missed'].includes(source.originalState))results.push('replay skipped');
  else if(!reads.length)results.push('direct no eligible read');
  else{
   const budget={signal:AbortSignal.timeout(10000),left:16*1024*1024};
   for(const [index,read] of reads.entries()){
    if(!current())return 'link changed';
    const reason=budget.stop||(budget.signal.aborted?'deadline':budget.left<=0?'byte limit':'');
    const outcome=reason?'skipped ('+reason+')':await checkObservedHistory(read,id,current,budget);
    results.push('read '+(index+1)+' '+read.label+' → '+outcome);
   }
  }
  if(!current())return 'link changed';
  try{results.push(pageHistorySource(id));}catch{results.push('page JSON unavailable');}
  try{
   const streamed=streamedHistorySource(id);
   results.push('page stream · '+(streamed.summary?streamed.summary+' · ':'')+mounted+' mounted prompts · '+streamed.detail);
  }catch{results.push('stream unavailable · '+mounted+' mounted prompts');}
  results.push(timing);
  return results.join(' | ');
 }
 function pageHistorySource(id){
  const scripts=document.querySelectorAll('script[type="application/json"]:not([src])');
  let budget=4*1024*1024,remaining=10000,checked=0,limited=false;
  // Bound both parsing and traversal. Never report arbitrary values or keys.
  for(const script of Array.from(scripts).slice(0,32)){
   const raw=script.textContent||'';
   if(raw.length>budget){limited=true;break;}
   budget-=raw.length;checked++;
   if(!raw.includes(id)||!raw.includes('"mapping"')||!raw.includes('"current_node"'))continue;
   let data;
   try{data=JSON.parse(raw);}catch{continue;}
   const stack=[data];
   while(stack.length&&remaining>0){
    const value=stack.pop();
    if(!value||typeof value!=='object')continue;
    if((value.conversation_id??value.id)===id&&value.mapping&&value.current_node){
     return 'page JSON · '+summarizeHistorySource(value,id);
    }
    for(const key in value){
     if(--remaining<=0){limited=true;break;}
     const item=value[key];
     if(item&&typeof item==='object')stack.push(item);
    }
   }
   if(limited)break;
  }
  return 'no matching page JSON · checked '+checked+'/'+scripts.length+(limited||scripts.length>32?' limited':'');
 }
 function conversationScroller(){
  const anchor=readTurns()[0]?.node||historyHeadings()[0]||visibleMatches(document,copySelector).filter(turnCopyCandidate)[0];
  for(let node=anchor?.parentElement;node;node=node.parentElement){
   if(node.scrollHeight>node.clientHeight+8&&/auto|scroll|overlay/.test(getComputedStyle(node).overflowY||''))return node;
  }
  const node=document.scrollingElement;
  return node&&node.scrollHeight>node.clientHeight+8?node:undefined;
 }
 async function loadHistory(scope,initial,scroller,binding,seen=new WeakSet(),historyRead){
  const readWindow=async()=>{
   const roots=[],history=importConversation('all',false,roots);
   return roots.length&&await collectRemoteFrames(roots,seen,historyRead)&&valid()?importConversation('all',false):history;
  };
  const selected=history=>scope==='all'?history:history.slice(-scope);
  const original=scroller.scrollTop,started=historyRead?.started??Date.now(),path=conversation();
  const valid=()=>sync?.id===binding&&conversation()===path&&!active&&!generating();
  const timedOut=()=>Date.now()-started>20000;
  const enough=history=>scope!=='all'&&history.length>=scope;
  let accumulated=[],partial=false,stableTop=0;
  try{
   // Begin at the newest edge, not the oldest: Last N must preferentially
   // collect the newest N even when the conversation is heavily virtualized.
   scroller.scrollTop=Math.max(0,scroller.scrollHeight-scroller.clientHeight);
   await pause(180);
   if(!valid())return {history:selected(initial),partial:true};
   accumulated=await readWindow();partial=Boolean(initial.incomplete||accumulated.incomplete);
   if(!accumulated.length){partial=true;accumulated=initial;}
   while(!enough(accumulated)){
    if(!valid()||timedOut()){partial=true;break;}
    const before=scroller.scrollTop,height=scroller.scrollHeight,atTop=before<=2;
    const previous=accumulated.length;
    scroller.scrollTop=Math.max(0,before-Math.max(100,scroller.clientHeight*.85));
    await pause(atTop?250:100);
    if(!valid()){partial=true;break;}
    const window=await readWindow();partial=partial||!window.length||Boolean(window.incomplete);
    accumulated=mergeHistoryWindows(window,accumulated);
    // The top can lazily prepend older messages and shift scrollTop.
    // Require repeated stable samples rather than trusting one unchanged DOM.
    if(scroller.scrollTop<=2&&atTop&&height===scroller.scrollHeight&&previous===accumulated.length){
     if(++stableTop>=3)break;
    }else stableTop=0;
    if(!atTop&&scroller.scrollTop>=before&&height===scroller.scrollHeight){partial=true;break;}
   }
   return {history:selected(accumulated),partial};
  }catch{
   // A remount can invalidate a DOM read after several successful windows.
   return {history:selected(accumulated.length?accumulated:initial),partial:true};
  }finally{if(scroller.isConnected!==false&&sync?.id===binding&&conversation()===path&&!active&&!generating())scroller.scrollTop=original;}
 }
 function adoptInFlightTurn(recovered=false){
  if(!sync||active||!generating())return;
  // Busy state and Stop are independent of identifying the prompt. Linking
  // during reasoning/initial rendering must still expose the Stop control.
  activityJob?.observer?.disconnect();
  const job={id:crypto.randomUUID(),binding:sync.id,path:conversation(),promptEditor:composer()};
  active=job;activityJob=job;
  void report(job,'progress',{phase:'manual-start',message:'Adopting the ChatGPT response already in progress…'});
  if(recovered)void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG widget-capture source=web trigger=native-busy'});
  let previous;try{previous=importConversation(1,false).at(-1);}catch{}
  void (async()=>{
   try{
    while(active===job&&sync?.id===job.binding&&followFirstTurn(job)===job.path){
     let turn;try{turn=inFlightTurn();}catch{}
     if(turn){
      const {prompt,snapshot,anchor}=turn;
      snapshot.adopted=true;snapshot.recovered=recovered;job.prompt=prompt;
      for(const node of snapshot.beforeActivity.keys())if(anchor.compareDocumentPosition(node)&4&&!anchor.contains(node))snapshot.beforeActivity.delete(node);
      void report(job,'progress',{phase:'identified',message:'Existing ChatGPT turn identified; capturing its response…'});
      await waitForReply(job,prompt,snapshot);return;
     }
     if(!generating())break;
     await pause(500);
    }
    if(active===job){
     if(job.stopRequested&&job.prompt&&job.lastText){job.completed=true;const delivery=report(job,'complete',{text:job.lastText});active=undefined;await delivery;return;}
     const latest=importConversation(1,false).at(-1);
     if(latest&&(!previous||latest.prompt!==previous.prompt||latest.response!==previous.response)&&conversation()===job.path){
      job.prompt=latest.prompt;void report(job,'progress',{phase:'identified',message:'Completed native turn identified.'});
      job.completed=true;const delivery=report(job,'complete',{text:latest.response});active=undefined;await delivery;return;
     }
     fail(job,'ChatGPT finished, but its active prompt could not be uniquely identified. Reconnect using Current to import the completed turn.');
    }
   }catch(error){fail(job,error instanceof Error?error.message:String(error));}
  })();
 }
 function nativeStop(){
  const stops=composerStops().filter(node=>!node.disabled&&node.getAttribute('aria-disabled')!=='true');
  if(stops.length!==1)return false;
  stops[0].click();return true;
 }
 // Watch only explicit native submit gestures, never drafts or unrelated input.
 // Native ChatGPT handles the actual send; confirmation still requires a new turn.
 function captureManual(event){
  if(event.type==='keydown'&&event.target?.tagName==='INPUT')void captureTitleEdit(event);
  if(!sync||sync.detached||active||!event.isTrusted||conversation()!==sync.path)return;
  if(event.type==='keydown'&&(event.key!=='Enter'||event.shiftKey||event.altKey||event.ctrlKey||event.metaKey||event.isComposing||event.repeat))return;
  const box=composer();if(!box)return;
  if(event.type==='keydown'&&!box.contains(event.target))return;
  const button=sendButton(box);
  if(!button||button.disabled||button.getAttribute('aria-disabled')==='true'||generating())return;
  if(event.type==='click'&&!button.contains(event.target))return;
  const prompt=(box instanceof HTMLTextAreaElement?box.value:textOf(box)).trim();
  if(!prompt||prompt.length>200_000)return;
  activityJob?.observer?.disconnect();const snapshot=beforeTurn(prompt),job={id:crypto.randomUUID(),binding:sync.id,path:conversation(),prompt,promptEditor:box};
  active=job;activityJob=job;
  void report(job,'progress',{phase:'manual-start',message:'Waiting for the manually submitted ChatGPT turn…'});
  // Defer reading until the native event has been handled.
  void pause(0).then(()=>{if(active===job)return waitForReply(job,prompt,snapshot);});
 }
 function resumeSync(){
  if(!sync)return;sync.detached=false;
  document.addEventListener('change',captureTitleEdit,true);
  document.addEventListener('click',captureManual,true);document.addEventListener('keydown',captureManual,true);
 }
 function detachSync(){
  if(!sync)return;sync.detached=true;
  document.removeEventListener('change',captureTitleEdit,true);
  document.removeEventListener('click',captureManual,true);document.removeEventListener('keydown',captureManual,true);
 }
 function stopSync(){
  if(!sync)return;
  if(active?.binding===sync.id)active=undefined;
  if(activityJob?.binding===sync.id){activityJob.observer?.disconnect();activityJob=undefined;}
  sync=undefined;
  document.removeEventListener('change',captureTitleEdit,true);
  document.removeEventListener('click',captureManual,true);
  document.removeEventListener('keydown',captureManual,true);
 }
 function voiceExit(){return one(visibleMatches(document,'button[aria-label="End voice" i],button[aria-label="End voice mode" i],button[aria-label="Exit voice mode" i],button[aria-label="End conversation" i],button[aria-label="End call" i],button[title="End voice" i],button[title="Exit voice mode" i]'));}
 // Configure a new empty native temporary chat only. Do not edit global
 // personalization or infer success from a click alone.
 let configuringTemporary=false;
 async function configureTemporaryChat(mode){
  if(!['personalized','unpersonalized'].includes(mode)||configuringTemporary)throw Error('Invalid temporary chat request.');
  configuringTemporary=true;
  const controlSelector='button,[role="button"],[role="switch"],[role="menuitem"],[role="menuitemradio"],[role="radio"],[role="option"]';
  const accessibleRef=node=>['aria-labelledby','aria-describedby'].flatMap(attr=>(node.getAttribute(attr)||'').split(/\s+/).filter(Boolean).map(id=>document.getElementById?.(id))).filter(Boolean).map(textOf).join(' ');
  const explicitLabel=node=>normalized(node.getAttribute('aria-label')||node.getAttribute('title')||accessibleRef(node));
  const label=node=>explicitLabel(node)||normalized(textOf(node));
  const usableControl=node=>!node.disabled&&node.getAttribute('aria-disabled')!=='true';
  const controls=()=>visibleMatches(document,controlSelector).filter(usableControl);
  const mainControl=node=>!node.closest('nav,aside,[role="navigation"],[role="dialog"],[role="menu"],[role="listbox"],'+contentSelector);
  // The actual new-chat toggle is a button with aria-label="Temporary chat".
  // It can be under header navigation; do not exclude it on that basis.
  // Never target a chat title, reply widget, or a duplicate ambiguous control.
  const nativeChrome=node=>!node.closest('[role="dialog"],[role="menu"],[role="listbox"],[data-message-author-role],[data-turn-id],[data-testid^="conversation-turn-"]');
  const isToggleLabel=value=>/^(temporary|temporary chat|start temporary chat|turn on temporary chat|enable temporary chat)(?:\s*\([^)]*\))?$/i.test(value);
  const toggleCandidates=()=>controls().filter(node=>nativeChrome(node)&&node.matches('button,[role="button"],[role="switch"]')&&(isToggleLabel(explicitLabel(node))||mainControl(node)&&isToggleLabel(label(node))||/^(temporary-chat(?:-toggle|-button|-mode|-mode-button)?|temp-chat-toggle)$/i.test(node.getAttribute('data-testid')||'')));
  const modeName=node=>/^(personalized|unpersonalized)$/i.test(label(node))?label(node).toLowerCase():undefined;
  const chip=()=>one(controls().filter(node=>nativeChrome(node)&&modeName(node)));
  const temporaryOn=()=>{
   const box=composer(),heading=visibleMatches(document,'h1,h2,h3,[role="heading"],[data-testid*="temporary-chat"]').some(node=>/^temporary chat$/i.test(normalized(textOf(node))));
   const toggled=controls().some(node=>nativeChrome(node)&&(/^(exit|disable|turn off|leave) temporary chat$/i.test(label(node))||isToggleLabel(label(node))&&(node.getAttribute('aria-pressed')==='true'||node.getAttribute('aria-checked')==='true')));
   return heading||toggled||Boolean(box&&(/^(temporary chat|message temporary chat)$/i.test(inputLabel(box))||box.querySelector('[data-placeholder="Temporary chat" i]')));
  };
  const stillEmpty=()=>{const box=composer();return !sync&&!active&&!generating()&&conversation()==='/'&&(!box||!draftText(box).trim());};
  const assertEmpty=()=>{if(!stillEmpty()||!composer()||readTurns().some(turn=>turn.role==='user'||turn.role==='assistant'))throw Error('Temporary chat must be configured before the first prompt.');};
  const waitFor=async(check,attempts=25)=>{for(let i=0;i<attempts;i++){if(!stillEmpty())throw Error('The new chat changed before setup finished.');const result=composer()&&check();if(result)return result;await pause(100);}};
  try{
   if(!await waitFor(composer,50))throw Error('The new ChatGPT composer did not load. The new tab was not linked.');
   assertEmpty();
   if(!temporaryOn()){
    // The composer may hydrate before the header/temporary-chat toolbar.
    const ready=await waitFor(()=>temporaryOn()?'active':one(toggleCandidates()),50);
    if(!ready)throw Error('Native Temporary chat toggle unavailable or ambiguous. Configure the new tab manually; it was not linked.');
    if(ready!=='active'){
    assertEmpty();
    const priorChip=chip();ready.click();
    if(!await waitFor(()=>temporaryOn()||!priorChip&&Boolean(chip())))throw Error('Temporary chat could not be confirmed. The new tab was not linked.');
    }
   }
   const current=await waitFor(chip);
   if(current&&modeName(current)===mode)return mode;
   const trigger=current||one(controls().filter(node=>nativeChrome(node)&&/^(personalization|temporary chat settings)$/i.test(label(node))));
   if(!trigger)throw Error('Temporary chat personalization selection unavailable. The new tab was not linked.');
   assertEmpty();
   const before=new Set(controls());
   const newlyOpened=()=>controls().filter(node=>!before.has(node)&&node!==trigger);
   trigger.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerType:'mouse',button:0,buttons:1,isPrimary:true}));
   await pause(150);
   if(!newlyOpened().length&&trigger.getAttribute('aria-expanded')!=='true'&&trigger.getAttribute('data-state')!=='open')trigger.click();
   const option=await waitFor(()=>one(newlyOpened().filter(node=>{
    const value=label(node).toLowerCase();
    return value===mode||value.startsWith(mode+' ');
   })));
   if(!option)throw Error('The requested temporary chat personalization option is unavailable. The new tab was not linked.');
   assertEmpty();
   option.click();
   // Some versions expose a settings dialog instead of an immediate menu.
   const done=one(newlyOpened().filter(node=>/^done$/i.test(label(node))&&node.closest('[role="dialog"]')));
   done?.click();
   if(!await waitFor(()=>{const selected=chip();return selected&&modeName(selected)===mode;}))throw Error('The requested personalization mode could not be confirmed. The new tab was not linked.');
   return mode;
  }finally{configuringTemporary=false;}
 }
 function temporaryControlDiagnostic(){
  try{
   const relevant=/temporary|personaliz|incognito|private chat/i;
   const safe=value=>relevant.test(value||'')?String(value).slice(0,90):undefined;
   const candidates=conversation()==='/'?[...document.querySelectorAll('button,[role="button"],[role="switch"],[role="menuitemradio"],[role="option"]')].map(node=>{
    const label=safe(node.getAttribute('aria-label')),title=safe(node.getAttribute('title')),testid=safe(node.getAttribute('data-testid'));
    if(!label&&!title&&!testid)return;
    return {tag:node.tagName,label,title,testid,visible:visible(node),disabled:Boolean(node.disabled||node.getAttribute('aria-disabled')==='true'),navigation:Boolean(node.closest('nav,aside,[role="navigation"]')),content:Boolean(node.closest(contentSelector)),state:node.getAttribute('data-state')||undefined};
   }).filter(Boolean).slice(0,12):[];
   return {pageVisibility:document.visibilityState||'unknown',root:conversation()==='/',composer:Boolean(composer()),candidates};
  }catch{return {unavailable:true};}
 }
 // A picker snapshot owns exactly one native surface. Never treat the effort
 // header and its descendants as separate selectable model rows.
 function nativePicker(){
  const menuSelector='[role="menu"],[role="listbox"]';
  const actions='button,[role="button"],[role="menuitem"],[role="menuitemradio"],[role="option"],[aria-haspopup],[tabindex]';
  const names=node=>[node.innerText,node.getAttribute('aria-label'),node.getAttribute('title'),node.textContent].map(normalized).filter(Boolean);
  // The model catalog varies by account. Strip only the effort suffix.
  const effortSuffix=/\s+(?:instant|light|medium|extra high|high|pro|thinking)$/i;
  const model=/^(?:GPT-\d[\w.-]*|\d+(?:\.\d+)? [a-z][\w.-]*)(?: [\w.-]+){0,3}$/i;
  // Adjacent spans have no text separator (e.g. "6 LunaLight"). Preserve
  // their boundary before interpreting the aggregate accessible label.
  function modelSummary(node){
   if(node.childElementCount){
    for(const span of node.querySelectorAll('span')){
     const next=span.nextElementSibling;
     if(!next||span.childElementCount||next.childElementCount)continue;
     const name=normalized(span.textContent),level=normalized(next.textContent);
     if(model.test(name)&&effortSuffix.exec(' '+level)?.index===0)return name+' '+level;
    }
   }
   return names(node).find(name=>model.test(name));
  }
  const modelOf=node=>modelSummary(node)?.replace(effortSuffix,'').replace(/^GPT-/i,'');
  const power=/\b(Extra High|[a-z]+),\s*(\d+) of (\d+)\.\s*Use Left and Right arrow keys to adjust power/i;
  const choice=name=>/^(older models|default)$/i.test(name)||model.test(name)&&!effortSuffix.test(name);
  const controls=(root,selector)=>[...root.querySelectorAll(selector)].filter(visible);
  // The exact effort control is independent of the composer layout. Generic
  // wrappers (including a header or dialog) do not identify a message widget.
  const effortSelector='button[aria-label="Select effort" i],[role="button"][aria-label="Select effort" i]';
  const excluded='[data-message-author-role],nav,aside,[role="navigation"],[role="menu"],[role="option"]';
  const enabled=node=>!node.disabled&&node.getAttribute('aria-disabled')!=='true';
  const eligible=node=>enabled(node)&&!node.closest(excluded);
  const buttons='button,[role="button"]';
  const identifiesModel=node=>{
   const name=modelSummary(node);
   // Bare integers also occur on unrelated composer controls (e.g. "2 files").
   return !!name&&(!/^\d+ /.test(name)||effortSuffix.test(name))||
    names(node).some(text=>/^(select (?:model|effort)|gpt-.+)$/i.test(text));
  };
  const effortOnly=node=>names(node).some(name=>/^(instant|thinking|light|medium|high|extra high|pro|auto|default)$/i.test(name));
  const triggers=()=>{
   const exact=controls(document,effortSelector).filter(eligible);
   if(exact.length===1)return exact;
   const box=composer(),region=box?.closest(composerRegion);
   // Try the same scoped controls as the original picker before widening the
   // search to a sibling toolbar. Prefer a named chip over an effort-only label.
   if(region){
    const local=exact.length?exact.filter(node=>region.contains(node)):controls(region,buttons).filter(eligible);
    const named=local.filter(identifiesModel);
    if(named.length)return named;
    const levels=local.filter(effortOnly);
    if(levels.length)return levels;
   }
   const candidates=exact.length?exact:controls(document,buttons).filter(node=>eligible(node)&&identifiesModel(node));
   for(let root=box?.parentElement;root&&root!==document.body;root=root.parentElement){
    const local=candidates.filter(node=>root.contains(node));
    if(local.length)return local;
   }
   return candidates.filter(node=>exact.length||names(node).some(name=>/^select effort$/i.test(name))||effortSuffix.test(modelSummary(node)||''));
  };
  function triggerReport(){
   // Report only structure and classification. Never include conversation,
   // draft, attachment, or arbitrary button text in picker diagnostics.
   const exact=[...document.querySelectorAll(effortSelector)];
   const box=composer(),region=box?.closest(composerRegion);
   const nearby=region?controls(region,buttons):[];
   const group=nodes=>({total:nodes.length,hidden:nodes.filter(node=>!visible(node)).length,
    disabled:nodes.filter(node=>!enabled(node)).length,excluded:nodes.filter(node=>node.closest(excluded)).length});
   return {composer:!!box,region:!!region,exact:group(exact),local:group(nearby),
    named:nearby.filter(identifiesModel).length,levels:nearby.filter(effortOnly).length,
    popups:nearby.filter(node=>node.getAttribute('aria-haspopup')==='menu').length};
  }
  const trigger=()=>one(triggers());
  const menus=()=>controls(document,menuSelector).filter(menu=>menu.getAttribute?.('data-state')!=='closed');
  function options(menu){
   // A selected row can include a checkmark or description beside its label.
   // Keep the text leaf for identification and the owning control for clicks.
   const candidates=controls(menu,actions+',div,span').filter(node=>node.closest(menuSelector)===menu);
   const labels=candidates.map(node=>({node,name:names(node).find(choice)})).filter(row=>row.name);
   const items=new Map();
   for(const {node,name} of labels){
    if(labels.some(row=>row.node!==node&&node.contains(row.node)))continue;
    const owner=node.closest(actions);
    const ownsRow=owner&&owner!==menu&&menu.contains(owner)&&!labels.some(other=>other.name!==name&&owner.contains(other.node)&&!other.node.contains(node));
    const target=ownsRow?owner:node;
    if(!items.has(target))items.set(target,{node:target,name});
   }
   return [...items.values()];
  }
  function surface(menu){
   const rows=controls(menu,actions).filter(node=>!node.closest?.(menuSelector)||node.closest(menuSelector)===menu);
   const standard=controls(menu,'[role="slider"],input[type="range"]');
   const slider=one(standard);
   const matchPower=node=>names(node).map(name=>name.match(power)).find(Boolean);
   // Read the description at its source. Container textContent can concatenate
   // the model name with the effort label across adjacent elements.
   const hiddenPower=!slider?controls(menu,'*').filter(node=>matchPower(node)):[];
   const leaf=one(hiddenPower.filter(node=>!hiddenPower.some(other=>other!==node&&node.contains(other))));
   const match=slider&&matchPower(slider)||leaf&&matchPower(leaf)||
    rows.map(row=>normalized(row.getAttribute('aria-label')).match(power)).find(Boolean)||
    normalized(menu.innerText||menu.getAttribute?.('aria-label')).match(power);
   // The sliding panels share a menu. The effort control can stay mounted
   // behind the model list, and its description may survive in textContent.
   const candidates=options(menu);
   // The outgoing summary can still show the short form of the selected model.
   // When the catalog uses GPT-prefixed labels, drop that duplicate header.
   const prefixed=new Set(candidates.filter(row=>/^GPT-/i.test(row.name)).map(row=>row.name.slice(4).toLowerCase()));
   const items=candidates.filter(row=>!prefixed.has(row.name.toLowerCase()));
   const models=items.filter(row=>model.test(row.name));
   const distinct=new Set(models.map(row=>row.name.replace(/^GPT-/i,'').toLowerCase()));
   const catalog=items.some(row=>/^older models$/i.test(row.name));
   const modelList=catalog||prefixed.size||models.some(row=>/^\d+\.\d+ /.test(row.name))||/\bselect model\b/i.test(menu.innerText||'');
   if(modelList&&(distinct.size>1||distinct.size&&(catalog||!match&&!standard.length&&items.some(row=>/^GPT-|^Default$/i.test(row.name))))){
    const selected=one(items.filter(({node})=>node.getAttribute('aria-checked')==='true'||node.getAttribute('aria-selected')==='true'));
    return {menu,items,current:selected&&modelOf(selected.node)};
   }
   const explicit=controls(menu,actions+',[aria-label],[title]').filter(node=>node.closest(menuSelector)===menu&&names(node).some(name=>/^select model$/i.test(name)));
   if(match||standard.length||explicit.length){
    if(!match&&!explicit.length&&!rows.some(modelOf)&&!controls(menu,'div,span').some(modelOf))return;
    const headers=explicit.length?explicit:rows.filter(modelOf);
    let header=one(headers.filter(node=>!headers.some(other=>other!==node&&node.contains(other))));
    if(!headers.length){
     // Some providers put the click handler on an unlabelled header.
     const labels=controls(menu,'div,span').filter(modelOf);
     header=one(labels.filter(node=>!labels.some(other=>node!==other&&node.contains(other))));
    }
    const current=(header&&modelOf(header))||one([...new Set(controls(menu,'div,span').map(modelOf).filter(Boolean))]);
    let effort;
    if(match)effort={min:1,max:Number(match[3]),value:Number(match[2]),label:match[1]};
    else if(slider){
     const attr=key=>slider.getAttribute(key);
     const min=Number(attr('aria-valuemin')??attr('min')??0),max=Number(attr('aria-valuemax')??attr('max')??slider.max),value=Number(attr('aria-valuenow')??slider.value);
     if(Number.isFinite(value)&&max>min&&value>=min&&value<=max)effort={min,max,value,label:normalized(attr('aria-valuetext'))||String(value)};
    }
    const control=slider||leaf||one(rows.filter(row=>names(row).some(name=>power.test(name))));
    // The accessible description and key listener can live on siblings.
    // Prefer a real range or focusable slider. Never probe arbitrary menu buttons.
    const targets=[];
    const add=node=>{if(node&&node!==menu&&visible(node)&&!targets.includes(node))targets.push(node);};
    // ChatGPT's power description and roving menuitem share a wrapper.
    // The thumb can have tabindex -1 even while focused. Stop before the
    // header so other commands in the menu never receive effort keys.
    if(leaf){
     for(let group=leaf;group&&group!==menu&&!group.contains(header??null);group=group.parentElement){
      const thumbs=controls(group,'[aria-disabled] [role="menuitem"][tabindex]').filter(node=>
       node.getAttribute('role')==='menuitem'&&node.closest(menuSelector)===menu&&!node.closest('[aria-disabled="true"]'));
      if(thumbs.length){
       add(thumbs.find(node=>node===document.activeElement)||one(thumbs));
       break;
      }
     }
    }
    if(control&&!targets.length){
     const focusable='[role="slider"],input[type="range"],[tabindex]:not(button):not([role="button"]):not([role^="menuitem"])';
     const owner=control.closest(focusable+',button,[role="button"]');
     if(owner&&owner!==menu&&menu.contains(owner))add(owner);
     // A description can be inside the menu's roving focus wrapper.
     // Dispatch from the leaf too when the wrapper did not consume the key.
     add(control);
     for(let group=control.parentElement;group;group=group.parentElement){
      const neighbors=controls(group,focusable+',button[aria-valuenow],[role="button"][aria-valuenow]').filter(node=>node!==control&&node!==header&&!node.contains(control)&&!header?.contains(node)&&!node.contains(header??null));
      if(neighbors.length===1){add(neighbors[0]);break;}
      if(group===menu||neighbors.length)break;
     }
    }
    return {menu,header,current,effort,slider:control,targets,optionCount:items.length};
   }
  }
  function read(){
   const surfaces=menus().map(surface).filter(Boolean);
   const lists=surfaces.filter(s=>s.items);
   // Keep both catalogs reachable while the older list is in a portal.
   const parent=one(lists.filter(s=>s.items.some(({node,name})=>/^older models$/i.test(name)&&
    (node.getAttribute('aria-expanded')==='true'||node.getAttribute('data-state')==='open'))));
   const child=parent&&one(lists.filter(s=>s!==parent));
   let active=one(lists)||one(surfaces);
   if(child){
    const main=parent.items.filter(row=>!/^older models$/i.test(row.name));
    const older=child.items.filter(row=>!main.some(other=>other.name===row.name));
    active={...child,parent,items:[...main,...older],current:child.current||parent.current};
   }
   const button=active?.current?undefined:trigger();
   const current=active?.current||(button&&modelOf(button));
   const summary=button&&modelSummary(button);
   return {...active,button,current,effortLabel:summary?.match(effortSuffix)?.[0].trim()};
  }
  return {read,trigger,menus,triggers,triggerReport,model,modelOf};
 }
 function pickerSnapshot(){
  const {current,effort,effortLabel}=nativePicker().read();
  return current?{current,effort,effortLabel}:undefined;
 }
 // Same public DOM fields as reply widgets, with a stricter filter for composer UI.
 function diagnosticAttributes(node,filter=()=>true){
  const fields=['role','type','aria-label','aria-labelledby','aria-haspopup','aria-expanded','aria-checked','aria-pressed','aria-valuemin','aria-valuemax','aria-valuenow','aria-valuetext','aria-disabled','aria-selected','data-state','data-testid','tabindex','min','max','step','disabled'];
  const attrs={};
  for(const name of fields){
   const value=node.getAttribute(name);
   if(value!==null&&filter(name,value))attrs[name]=String(value).slice(0,100);
  }
  return attrs;
 }
 function pickerDomTrace(){
  const start=Date.now(),frames=[],ids=new WeakMap();
  let next=0;
  const id=node=>{if(!ids.has(node))ids.set(node,++next);return ids.get(node);};
  const label=/^(?:select (?:model|effort)|older models|default|auto|instant|light|medium|high|extra high|thinking|pro|(?:GPT-)?\d+(?:\.\d+)?(?: (?:Sol|Astra|Terra|Luna))?(?: (?:instant|light|medium|high|extra high|thinking|pro))?)$/i;
  const safe=(name,value)=>{
   if(name==='aria-label'||name==='aria-valuetext')return label.test(normalized(value));
   if(name==='data-testid')return /^(?:model|effort|reasoning|composer)[a-z-]{0,40}$/i.test(value);
   if(name==='aria-labelledby')return false;
   return /^(?:-?\d+(?:\.\d+)?|true|false|mixed|open|closed|active|inactive|on|off|checked|unchecked|disabled|button|range|menu|listbox|option|menuitem(?:radio|checkbox)?|slider|group|radio|dialog|presentation|none|separator|switch|checkbox|tab|toolbar|combobox)?$/i.test(value);
  };
  const omit='[data-message-author-role],nav,aside,[contenteditable],textarea,iframe,script,style,input:not([type="range"])';
  function snapshot(stage,state,target){
   if(!document.documentElement)return;
   const nodes=[],seen=new Set();
   function visit(node,parent,depth){
    if(!node?.tagName||seen.has(node)||nodes.length>=80||depth>12||node.closest(omit))return;
    seen.add(node);
    const entry={id:id(node),parent,tag:node.tagName,attrs:diagnosticAttributes(node,safe)};
    if(!visible(node))entry.hidden=true;
    if(node===document.activeElement)entry.focus=true;
    if(node===target)entry.target=true;
    if(node===state.button)entry.trigger=true;
    if(node===state.header)entry.header=true;
    if(state.targets?.includes(node))entry.effortTarget=true;
    if(state.items?.some(row=>row.node===node))entry.option=true;
    const text=normalized([...node.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(' '));
    if(label.test(text))entry.text=text.slice(0,80);
    const step=text.match(/^(instant|light|medium|high|extra high|thinking|pro),\s*(\d+) of (\d+)\./i);
    if(step)entry.power=step.slice(1);
    if(node.matches('input[type="range"]')&&Number.isFinite(node.valueAsNumber))entry.range=node.valueAsNumber;
    nodes.push(entry);
    if(node.tagName==='svg'||node.tagName==='SVG')return;
    for(const child of node.children){if(nodes.length>=80)break;visit(child,entry.id,depth+1);}
   }
   const roots=new Set();
   const add=node=>{if(node?.tagName&&!node.closest(omit))roots.add(node);};
   add(state.button);
   add(state.menu);
   add(state.parent?.menu);
   if(target&&!state.menu?.contains(target))add(target);
   if(!state.menu){
    // Include a popup the resolver failed to classify, only with picker evidence.
    for(const popup of document.querySelectorAll('[role="menu"],[role="listbox"],[role="dialog"],[data-state="open"]')){
     if(!visible(popup)||popup.closest(omit)||popup.querySelector('[contenteditable],textarea,[data-message-author-role]'))continue;
     if(popup.querySelector('[role="slider"],input[type="range"],[aria-label="Select model" i]')||
        /\b(?:select model|older models|adjust power|GPT-\d)/i.test(popup.innerText||''))add(popup);
    }
   }
   if(!state.button&&!state.menu){
    const box=composer(),region=box?.closest(composerRegion)||box?.parentElement;
    for(const chip of document.querySelectorAll('[aria-label="Select effort" i],[aria-label="Select model" i]'))add(chip);
    for(const chip of region?.querySelectorAll('button,[role="button"],[aria-haspopup]')||[])add(chip);
   }
   for(const root of roots){
    visit(root,undefined,0);
    const entry=nodes.find(row=>row.id===ids.get(root));
    if(entry){
     entry.parents=[];
     for(let p=root.parentElement;p&&entry.parents.length<5;p=p.parentElement)entry.parents.push(p.tagName);
    }
   }
   const frame={stage,ms:Date.now()-start,nodes};
   if(state.effort){
    const {value,min,max,label:name}=state.effort;
    frame.effort={value,min,max,label:label.test(name)?name:undefined};
   }
   if(nodes.length>=80)frame.limited=true;
   frames.push(frame);
   if(frames.length>5)frames.splice(1,1);
  }
  return {
   capture(stage,state,target){try{snapshot(stage,state,target);}catch{/* Diagnostics cannot block the native operation. */}},
   result(){
    if(!frames.length)return;
    let data=JSON.stringify(frames);
    while(data.length>32000&&frames.length>1){frames.splice(frames.length>2?1:0,1);data=JSON.stringify(frames);}
    return data.length<=32000?data:undefined;
   }
  };
 }
 async function operatePicker(message,trace){
  const {read,trigger,menus,triggers,triggerReport,model,modelOf}=nativePicker();
  const attempts=[];
  const wait=async (stage,predicate)=>{
   const deadline=Date.now()+2500;
   for(let i=0;i<100&&Date.now()<deadline;i++){
    const state=read();
    if(predicate(state))return state;
    await pause(25);
   }
   const state=read();
   if(predicate(state))return state;
   trace.capture('timeout',state);
   const details={stage,lookup:stage==='resolving composer model button'?triggerReport():undefined,attempts,triggerCount:triggers().length,menus:menus().length,header:!!state.header,slider:!!state.slider,effort:!!state.effort,items:state.items?.length||0,candidates:state.optionCount,targets:state.targets?.map(node=>[node.tagName,node.getAttribute('role'),node.getAttribute('tabindex')])};
   throw Error('ChatGPT picker timed out '+JSON.stringify(details));
  };
  const activate=async node=>{
   if(!node)throw Error('Missing or ambiguous ChatGPT model control.');
   node.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerType:'mouse',button:0,buttons:1,isPrimary:true}));
   await pause(40);
   if(node.isConnected!==false&&node.getAttribute('data-state')!=='open'&&node.getAttribute('aria-expanded')!=='true')node.click();
  };
  const dismiss=state=>{
   const target=state.menu.contains(document.activeElement)?document.activeElement:state.menu;
   target.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}));
  };
  const closeLayer=async state=>{
   dismiss(state);
   return wait('closing model list',s=>!s.items||state.parent&&!s.parent&&s.menu!==state.menu);
  };
  const closeLists=async state=>{
   if(state.parent)state=await closeLayer(state);
   return state.items?closeLayer(state):state;
  };
  const ensure=async()=>{
   const state=await wait('resolving composer model button',s=>s.menu||s.button);
   if(state.menu)return state;
   await activate(state.button);
   return wait('opening native popup',s=>s.menu);
  };
  let state=read();
  trace.capture('before',state);
  if(message.action==='read'){
   // Hydrate the range once. Leave any already open picker untouched.
   const button=trigger();
   if(!state.menu&&button&&(state.current||/^select effort$/i.test(button.getAttribute('aria-label')))&&!generating()&&!menus().length){
    const previous=document.activeElement;
    state=await ensure();
    trace.capture('effort',state);
    if(state.menu.contains(document.activeElement)||[previous,button,document.body].includes(document.activeElement)){
     dismiss(state);
     if(previous?.isConnected&&document.activeElement===document.body)previous.focus({preventScroll:true});
    }
   }
   return {current:state.current,effort:state.effort};
  }
  const openList=async()=>{
   state=await ensure();
   const {current,effort}=state;
   if(!state.items){
    const {header}=await wait('finding model button',s=>s.header||s.items);
    if(header){
     trace.capture('model-button',read(),header);
     await activate(header);
     if(!read().items&&header.isConnected){
      header.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
      header.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'mouse'}));
     }
    }
    state=await wait('reading model options',s=>s.items);
   }
   trace.capture('options',state);
   return {current:state.current||current,effort,items:state.items.map(row=>row.name)};
  };
  if(message.action==='open')return openList();
  if(message.action==='choose'){
   const requested=s=>one(s.items?.filter(row=>row.name===message.label)||[]);
   // Escape can dismiss just the child or the whole picker. Resolve the
   // row again after the transition instead of clicking a detached node.
   if(state.parent&&requested(state.parent)){
    state=await closeLayer(state);
    if(!state.items)await openList();
   }
   const item=requested(state);
   if(!item)throw Error('ChatGPT model menu changed. Reopen the picker.');
   trace.capture('choose',state,item.node);
   await activate(item.node);
   if(/^older models$/i.test(item.name)){
    item.node.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'mouse'}));
    state=await wait('opening older models',s=>s.items&&s.menu!==state.menu||s.items&&!s.items.some(row=>row.name===item.name));
    trace.capture('older',state);
    return {items:state.items.map(row=>row.name)};
   }
   // Selecting a model can replace the whole composer. Observe that transition
   // without clicking a second time or reopening a just-closed native list.
   const expected=item.name.replace(/^GPT-/i,'');
   const nested=!!state.parent;
   state=await wait('closing model list',s=>{
    if(!s.items)return true;
    if(!nested)return false;
    const button=s.button||trigger();
    return !s.parent||s.current===expected||requested(s)?.node.getAttribute('aria-checked')==='true'||
     !!button&&modelOf(button)===expected;
   });
   if(state.items)state=await closeLists(state);
   if(model.test(expected)&&state.current!==expected)state=await wait('confirming selection',s=>s.current===expected);
   trace.capture('selected',state);
   return {current:state.current||item.name,effort:state.effort};
  }
  if(state.items)await closeLists(state);
  state=await ensure();
  state=await wait('finding effort',s=>s.effort);
  const target=Number(message.label);
  if(!Number.isInteger(target)||target<state.effort.min||target>state.effort.max)throw Error('Effort outside current model range.');
  for(let i=0;i<20&&state.effort.value!==target;i++){
   const previous=state.effort.value;
   const key=target>previous?'ArrowRight':'ArrowLeft';
   if(!state.targets.length)throw Error('ChatGPT effort has no identifiable keyboard control.');
   for(const node of state.targets){
    if(node.isConnected===false)continue;
    trace.capture(key,state,node);
    if(node.matches('input[type="range"]')){
     Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,String(target));
     node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));
     break;
    }
    node.focus();
    const handled=!node.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true}));
    node.dispatchEvent(new KeyboardEvent('keyup',{key,code:key,bubbles:true,cancelable:true}));
    attempts.push({key,previous,focused:document.activeElement===node,handled});
    if(handled||node===state.targets.at(-1))break;
    await pause(250);
    const observed=read();
    if(observed.effort?.value!==previous||observed.menu!==state.menu)break;
   }
   state=await wait('adjusting effort',s=>s.effort&&s.effort.value!==previous);
  }
  if(state.effort.value!==target)throw Error('ChatGPT did not confirm effort.');
  trace.capture('adjusted',state);
  return {current:state.current,effort:state.effort};
 }
 // Report every blocker without including draft text, filenames or page labels.
 function reloadBlockers(){
  const blockers=[],box=composer();
  if(active)blockers.push('Builder turn active');
  if(generating())blockers.push('Stop control visible');
  if(voiceExit())blockers.push('voice session active');
  if(!box)blockers.push('composer missing or ambiguous');
  else{
   // A named ChatGPT editor can share a plain wrapper with its controls.
   // Require a nearby native action, never a generic editor alone.
   let verified=Boolean(box.closest(composerRegion));
   if(!verified&&box.closest(explicitComposer)){
    const send=sendButton(box);
    let region=box.parentElement;
    for(let i=0;i<8&&region&&!region.matches('main,body,html,[role="main"]');i++,region=region.parentElement){
     const buttons=visibleMatches(region,'button').filter(node=>!node.closest(turnSelector));
     if(buttons.some(isComposerStop)){
      if(!blockers.includes('Stop control visible'))blockers.push('Stop control visible');
      verified=true;break;
     }
     if((send&&region.contains(send))||buttons.some(node=>startVoiceLabel.test(sendLabel(node)))){
      verified=true;break;
     }
    }
   }
   if(!verified)blockers.push('composer controls unverified');
   if(draftText(box).trim()){
    const send=sendButton(box);
    const enabled=send&&!sendDisabled(send);
    if(enabled||draftText(box,true).trim()){
     const kind=box instanceof HTMLTextAreaElement?'textarea':box.querySelector('.ProseMirror-widget')?'widget':
      box.querySelector('[contenteditable="false"]')?'noneditable':box.querySelector('[aria-hidden="true"]')?'hidden':'editable';
     blockers.push('unsent draft ('+kind+', '+(enabled?'Send enabled':'no enabled Send')+')');
    }
   }
   if(attachmentChipCount(box))blockers.push('Remove control detected');
  }
  if([...document.querySelectorAll('input[type="file"]')].some(input=>input.files?.length))blockers.push('file selected');
  return blockers;
 }
 const receive=(message,sender,respond)=>{
  if(sender.id!==chrome.runtime.id)return;
  if(message?.type==='omnium-create-temporary-chat'){
   void configureTemporaryChat(message.mode).then(mode=>respond({accepted:true,mode}),error=>respond({accepted:false,error:error?.message||String(error),diagnostic:temporaryControlDiagnostic()}));return true;
  }
  if(message?.type==='omnium-page-ready'){respond({bridge:true,bridgeRevision:PAGE_BRIDGE_REVISION,binding:sync?.id,path:conversation(),activeJobId:active?.id,completedJobId:activityJob?.completed?activityJob.id:undefined,voiceActive:Boolean(voiceExit())});return;}
  if(message?.type==='omnium-history-check'){
   if(!sync||sync.id!==message.binding||sync.path!==message.path||sync.path!==conversation()){respond({message:'link changed'});return;}
   if(sync.checkingHistory){respond({message:'already checking'});return;}
   if(message.mode==='reload'){
    if(!/\/c\/[a-z0-9_-]+\/?$/i.test(message.path)||location.origin!=='https://chatgpt.com'){respond({message:'Open a saved ChatGPT conversation first.'});return;}
    const blockers=reloadBlockers();
    if(blockers.length){respond({message:'Reload skipped · '+blockers.join(' · ')});return;}
    try{
     const chatId=message.path.split('/').filter(Boolean).pop();
     const settings=globalThis.__omniumOlderSettings?.(chatId);
     sessionStorage.setItem('omnium-history-reload',JSON.stringify({at:Date.now(),path:location.pathname,settings}));
     checkingReload=true;
     location.reload();
     respond({reloading:true});
    }catch{
     checkingReload=false;
     try{sessionStorage.removeItem('omnium-history-reload');}catch{}
     respond({message:'Could not reload the linked tab.'});
    }
    return;
   }
   const owner=sync;owner.checkingHistory=true;
   void checkHistorySource(message.binding,message.path,message.mode==='fresh').catch(()=>'check unavailable')
    .finally(()=>{owner.checkingHistory=false;}).then(message=>respond({message}));
   return true;
  }
  if(message?.type==='omnium-sync-start'||message?.type==='omnium-history-import'){
   const starting=message.type==='omnium-sync-start';
   if(typeof message.id!=='string'||conversation()!==message.path||!starting&&sync?.id!==message.id){respond({accepted:false,error:'Open a linked ChatGPT conversation tab before importing.'});return;}
   if(starting){
    if(sync?.id===message.id){sync.path=message.path;resumeSync();const busy=generating();respond({accepted:true,busy,idle:!busy&&composerIdle()});if(busy&&message.adoptRunning===true)adoptInFlightTurn();return;}
    // A reconstructed worker binding may adopt the exact surviving page job.
    // Transfer its identity instead of cancelling and creating a second capture.
    if(message.resumeJobId&&active?.id===message.resumeJobId&&followFirstTurn(active)===message.path&&(active.binding&&active.binding===sync?.id||!active.binding&&message.adoptRunning===true)){
     detachSync();sync={id:message.id,path:message.path};active.binding=sync.id;
    }else{stopSync();sync={id:message.id,path:message.path};}
    resumeSync();
   }
   const busy=generating(),scope=starting&&message.resumeJobId&&active?.id===message.resumeJobId?'live':message.importScope;
   let history=[],historyPartial=false,error='';
   const frameRoots=[],seen=new WeakSet();
   const historyRead={started:Date.now(),attempted:0,captured:0,partial:false,
    valid:()=>sync?.id===message.id&&conversation()===message.path&&Date.now()-historyRead.started<20000};
   try{history=importConversation(scope,busy,frameRoots);historyPartial=Boolean(history.incomplete);}catch(cause){historyPartial=true;error=String(cause?.message||cause).slice(0,200);}
   const diagnostic=()=>{try{const records=readTurns();return {scope,busy,bridgeRevision:PAGE_BRIDGE_REVISION,...(history.stats||{users:records.filter(turn=>turn.role==='user').length,assistants:records.filter(turn=>turn.role==='assistant').length}),copy:visibleMatches(document,copySelector).filter(turnCopyCandidate).length,edit:visibleMatches(document,editActionSelector).length,error};}catch(cause){return {scope,busy,error:String(cause?.message||cause).slice(0,200)};}};
   const deliver=(result,partial)=>{const nativeBusy=generating();respond({accepted:true,busy:nativeBusy,idle:!nativeBusy&&composerIdle(),history:result,historyPartial:partial||historyRead.partial,historyDiagnostic:{frames:historyRead.attempted,captured:historyRead.captured,framesPartial:historyRead.partial,...diagnostic(),selected:result.map(turn=>[turn.prompt.length,turn.response.length,(turn.response.match(/<omnium-widget:/g)||[]).length]).slice(-20)}});if((!starting||message.adoptRunning===true)&&nativeBusy)adoptInFlightTurn();};
   const finishHistory=()=>{
    const candidateScroller=!busy&&!active&&(scope==='all'||Number.isSafeInteger(scope)&&scope>0)?conversationScroller():undefined;
    const scroller=candidateScroller&&(scope==='all'||history.length<scope||candidateScroller.scrollTop<candidateScroller.scrollHeight-candidateScroller.clientHeight-2)?candidateScroller:undefined;
    if(scroller){
     let original=history;try{if(scope!=='all')original=importConversation('all',false);}catch{historyPartial=true;}
     void loadHistory(scope,original,scroller,message.id,seen,historyRead).then(result=>{
      if(sync?.id!==message.id||conversation()!==sync.path){respond({accepted:false,error:'ChatGPT link changed during import.'});return;}
      deliver(result.history,result.partial||historyPartial);
     }).catch(cause=>{if(sync?.id!==message.id||conversation()!==sync.path){respond({accepted:false,error:'ChatGPT link changed during import.'});return;}error=String(cause?.message||cause).slice(0,200);deliver(history,true);});
     return true;
    }
    deliver(history,historyPartial||busy||Boolean(active));return;
   };
   if(!frameRoots.length)return finishHistory();
   void collectRemoteFrames(frameRoots,seen,historyRead).then(changed=>{
    if(sync?.id!==message.id||conversation()!==sync.path){respond({accepted:false,error:'ChatGPT link changed during import.'});return;}
    if(changed)history=importConversation(scope,busy);
    finishHistory();
   }).catch(()=>respond({accepted:false,error:'Could not import interactive outputs.'}));
   return true;
  }
  if(message?.type==='omnium-resume-turn'){
   if(sync?.id!==message.binding||conversation()!==message.path){respond({accepted:false});return;}
   if(lastCompletedTurn?.id===message.jobId&&lastCompletedTurn.path===message.path){respond({accepted:true,completed:true,...lastCompletedTurn});return;}
   if(active?.id===message.jobId&&followFirstTurn(active)===message.path){respond({accepted:true,completed:false,id:active.id,prompt:active.prompt,text:active.lastText});return;}
   respond({accepted:false});return;
  }
  if(message?.type==='omnium-sync-navigate'){if(sync?.id===message.id&&sync.path==='/'&&conversationIdPath(message.path)&&conversation()===message.path)sync.path=message.path;return;}
  if(message?.type==='omnium-follow-up'){
   void sendFollowUp(message).then(jobId=>respond({accepted:true,jobId}),error=>respond({accepted:false,error:error.message}));
   return true;
  }
  if(message?.type==='omnium-rename-chat'){
   void renameChat(message).then(()=>respond({accepted:true}),error=>respond({accepted:false,error:error.message}));
   return true;
  }
  if(message?.type==='omnium-model-picker'){
   const trace=pickerDomTrace();
   void operatePicker(message,trace).then(result=>respond({accepted:true,items:[],...result,pickerDom:trace.result()}),
    error=>respond({accepted:false,error:error.message,items:[],pickerDom:trace.result()}));return true;
  }
  if(message?.type==='omnium-start-voice'){
   void (async()=>{
    const end=message.end===true,box=composer();
    if(!end&&(active||generating()||!box||draftText(box).trim())){respond({accepted:false,active:Boolean(voiceExit()),error:'ChatGPT composer must be empty and idle to start voice.'});return;}
    const region=box?.closest(composerRegion),selector='button[aria-label="Start Voice" i],button[title="Start Voice" i]';
    const local=region?visibleMatches(region,selector):[];
    const button=end?voiceExit():one(local.length?local:visibleMatches(document,selector));
    if(!button||button.disabled||button.getAttribute('aria-disabled')==='true'){respond({accepted:false,active:Boolean(voiceExit()),error:'Native voice control unavailable.'});return;}
    button.click();
    for(let i=0;i<30;i++){await pause(100);if(Boolean(voiceExit())===!end){respond({accepted:true,active:!end});return;}}
    respond({accepted:false,active:Boolean(voiceExit()),error:'Native voice state could not be confirmed.'});
   })().catch(error=>respond({accepted:false,error:String(error)}));return true;
  }
  if(message?.type==='omnium-branch-response'){
   void branchNativeResponse(message).then(()=>respond({accepted:true}),error=>respond({accepted:false,error:error?.message||String(error)}));return true;
  }
  if(message?.type==='omnium-open-upload'){respond(openSentUpload(message));return;}
  if(message?.type==='omnium-read-aloud'){
   if(generating()){respond({accepted:false,error:'Wait for ChatGPT to finish generating.'});return;}
   let last,scope;
   if(message.response!==undefined||message.prompt!==undefined){
    if(!sync||sync.id!==message.binding||sync.path!==conversation()||message.path!==conversation()){respond({accepted:false,error:'The original ChatGPT conversation is not linked.'});return;}
    const target=findResponseTarget(message.prompt,message.response);
    scope=target?.scope||target?.answer?.node?.closest(actionWrapperSelector)||target?.answer?.node;
    last=target?.copy;
   }else last=visibleMatches(document,copySelector).filter(node=>!node.closest('pre,code')).at(-1);
   if(!scope&&last)scope=last.closest(actionWrapperSelector)||last.parentElement;
   const readButtons=scope?[...scope.querySelectorAll('button,[role="button"]')].filter(visible).filter(node=>/^(read aloud|stop reading|stop read aloud)$/i.test((node.getAttribute('aria-label')||node.getAttribute('title')||'').trim())):[];
   if(readButtons.length===1){readButtons[0].click();respond({accepted:true});return;}
   if(readButtons.length>1){respond({accepted:false,error:'Multiple Read aloud controls exist inside the selected ChatGPT response.'});return;}
   respond({accepted:false,error:'Could not find Read aloud inside the selected ChatGPT response.'});return;
  }
  if(message?.type==='omnium-widget-refresh'){
   if(!sync||sync.id!==message.binding||sync.path!==conversation()||message.path!==conversation()||active||widgetActionRunning||!Array.isArray(message.ids)||message.ids.length>150){respond({accepted:false});return;}
   const ids=message.ids.filter(id=>typeof id==='string'&&widgetIdPattern.test(id));
   const remotes=unique(ids.map(id=>remoteWidgets.get(id)).filter(Boolean));
   if(remotes.length){
    void Promise.all(remotes.slice(0,8).map(entry=>remoteOperation(entry,'refresh',{ids:ids.filter(id=>remoteWidgets.get(id)===entry)})))
     .then(results=>respond({accepted:true,states:widgetStates(ids).concat(results.flatMap(result=>result.states||[])),contents:results.flatMap(result=>result.content?[result.content]:[])}));
    return true;
   }
   respond({accepted:true,states:widgetStates(ids)});return;
  }
  if(message?.type==='omnium-widget-action'){
   let remote=remoteWidgets.get(message.widgetId);
   // Large imports may evict the oldest IDs from the bounded fast lookup.
   // Consult only previously captured, mounted frames on a direct cache miss.
   if(!remote&&!liveWidgets.has(message.widgetId)&&sync&&sync.id===message.binding&&sync.path===conversation()&&message.path===sync.path&&widgetIdPattern.test(message.widgetId)){
    for(const node of document.querySelectorAll('iframe')){
     const entry=remoteFrames.get(visualizationFrame(node)?.leaf);
     if(entry?.path===sync.path&&entry.text?.includes('<omnium-widget:'+message.widgetId+'>')&&markerSnapshots(entry.text).has(message.widgetId)){
      remote=entry;break;
     }
    }
   }
   if(remote){
    if(!sync||sync.id!==message.binding||sync.path!==conversation()||message.path!==conversation()||active||generating()||widgetActionRunning){respond({accepted:false});return;}
    widgetActionRunning=true;
    void remoteOperation(remote,'action',message).finally(()=>{widgetActionRunning=false;}).then(respond);return true;
   }
   const started=Date.now();void activateResponseWidget(message).then(result=>respond(message.action==='open-options'||message.action==='choose-option'?{...result,diagnostic:{...result.diagnostic,elapsedMs:Date.now()-started}}:result),error=>respond({accepted:false,error:String(error)}));return true;
  }
  if(message?.type==='omnium-file-action'){
   if(!sync||sync.id!==message.binding||sync.path!==conversation()||message.path!==conversation()){respond({accepted:false,error:'The original ChatGPT conversation is not linked.'});return;}
   const entry=typeof message.fileId==='string'?fileActionNodes.get(message.fileId):undefined;
   const node=resolveFileAction(entry);
   if(!node){respond({accepted:false,error:'The original ChatGPT download control is no longer available. Re-run the response to refresh it.'});return;}
   try{node.click();respond({accepted:true});}catch(error){respond({accepted:false,error:'ChatGPT download click failed: '+String(error)});}return;
  }
  if(message?.type==='omnium-activity-toggle'){
   const job=active?.id===message.jobId?active:activityJob?.id===message.jobId?activityJob:undefined;let node=activityControlById.get(message.activityId);
   // Each disclosure retains its own narrow DOM root. Do not resolve a
   // website control inside the unrelated top-level "Worked for..." panel.
   let controlRoot=activityControlRootsById.get(message.activityId);
   if(!controlRoot?.isConnected)controlRoot=job?.activityRoot;
   // React can replace the nested disclosure button between tree capture and
   // the user's click. Resolve it only inside the same activity root.
   if((!node||!node.isConnected)&&controlRoot?.isConnected){
    const label=activityControlLabelsById.get(message.activityId);
    if(label)node=[...controlRoot.querySelectorAll('button,[role="button"],summary,[aria-expanded],[aria-controls],[data-state][tabindex]')].find(candidate=>visible(candidate)&&isActivityDisclosure(candidate)&&normalized(candidate.innerText||candidate.textContent).slice(0,500)===label);
   }
   const manual=Boolean(sync&&sync.id===message.binding&&job&&job.id===message.jobId&&job.binding===sync.id);
   const outbound=Boolean(job&&!job.binding&&job.id===message.jobId);
   if((!manual&&!outbound)||!node||!visible(node)||!isActivityDisclosure(node)){respond({accepted:false,error:'The matching ChatGPT activity control is no longer available. Wait for the activity to reappear.'});return;}
   const clickedLabel=normalized(node.innerText||node.textContent).slice(0,180);
   node.click();respond({accepted:true});
   void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG activity-toggle clicked='+JSON.stringify(clickedLabel)+'; connected='+node.isConnected});
   setTimeout(()=>job.publishActivityTree?.(),250);
   return;
  }
  if(message?.type==='omnium-sync-detach'){if(sync?.id===message.id)detachSync();return;}
  if(message?.type==='omnium-sync-stop'){if(sync?.id===message.id)stopSync();return;}
  if(message?.type==='omnium-abandon'){if(active?.id===message.id){if(sync)sync.observedBusy=true;active=undefined;}if(activityJob?.id===message.id){activityJob.observer?.disconnect();activityJob=undefined;}return;}
  if(message?.type==='omnium-native-state'||message?.type==='omnium-native-stop'){
   const authorized=message.binding?sync?.id===message.binding:active?.id===message.id;
   if(!authorized||conversation()!==message.path){respond({accepted:false,error:'The linked ChatGPT conversation changed.'});return;}
   const busy=generating();
   if(message.type==='omnium-native-state'&&message.binding&&message.resumeSync===true)resumeSync();
   if(message.type==='omnium-native-state'&&message.binding&&!sync.detached){
    // Use the existing Stop observation, once per busy interval. A trusted
    // submit can bypass the click/Enter listeners or precede Send mounting.
    const recover=message.recoverRunning===true&&!sync.observedBusy;
    sync.observedBusy=busy;
    if(busy&&!active&&(message.adoptRunning===true||recover))adoptInFlightTurn(recover);
   }
   if(message.type==='omnium-native-stop'&&busy&&active&&(!active.binding||active.binding===message.binding)){
    const job=active;job.stopRequested=true;
    try{const turn=job.binding?inFlightTurn():undefined;
    if(turn&&(!job.prompt||job.prompt===turn.prompt)){
     job.prompt=turn.prompt;void report(job,'progress',{phase:'identified',message:'Native turn identified before Stop.'});
     const answer=readTurns().findLast(record=>record.role==='assistant'&&Boolean(turn.anchor.compareDocumentPosition(record.node)&4));
     const text=turn.snapshot.adoptedUser?streamingAssistantTextAfter(turn.snapshot.adoptedUser)||(answer?turnText(answer,'assistant'):''):plainStreamingText(turn.snapshot.adoptedLeaf,turn.snapshot.beforeCopies);
     if(text&&normalized(text)!==normalized(turn.prompt))void report(job,'progress',{phase:'delta',text});
    }
    }catch{}
   }
   if(message.type==='omnium-native-stop'&&busy&&!nativeStop()){respond({accepted:false,busy,error:'The native Stop control could not be uniquely identified.'});return;}
   const stillBusy=generating();respond({accepted:true,busy:stillBusy,idle:!stillBusy&&composerIdle(),usage:nativeUsage(),picker:pickerSnapshot()});return;
  }
  if(message?.type==='omnium-manual-stop'){
   const job=active;
   if(!job||job.id!==message.id||job.binding!==message.binding||sync?.id!==message.binding||followFirstTurn(job)!==job.path){respond({accepted:false,error:'The linked native turn is no longer active.'});return;}
   if(generating()&&!nativeStop()){respond({accepted:false,error:'The native Stop control could not be uniquely identified.'});return;}
   job.observer?.disconnect();fail(job,'ChatGPT generation stopped.');respond({accepted:true});return;
  }
  if(message?.type==='omnium-cancel'){if(active?.id===message.id){if(sync)sync.observedBusy=true;active=undefined;}if(activityJob?.id===message.id){activityJob.observer?.disconnect();activityJob=undefined;}return;}
  if((message?.type==='omnium-send-start'||message?.type==='omnium-native-retry-start')){
   const attachments=message.attachments??[];
   if(active||message.path&&message.path!==conversation()||typeof message.prompt!=='string'||(!message.prompt.trim()&&!attachments.length)||message.prompt.length>200_000||!validBuilderAttachments(attachments)){respond({accepted:false,error:'ChatGPT bridge is busy or the prompt / attachment metadata is invalid.'});return;}
   activityJob?.observer?.disconnect();activityJob=undefined;
   const job={id:message.id,prompt:message.prompt,retry:message.type==='omnium-native-retry-start',response:message.response,path:message.path,attachments:attachments.map(file=>({...file,parts:[]}))};active=job;activityJob=job;respond({accepted:true});return;
  }
  if(message?.type==='omnium-attachment-chunk'){
   const job=active;if(!job||job.id!==message.id||!Number.isInteger(message.index)||!job.attachments?.[message.index]||typeof message.chunk!=='string'||!message.chunk.length||message.chunk.length>256*1024)return;
   job.attachments[message.index].parts.push(message.chunk);return;
  }
  if(message?.type==='omnium-send-finish'){
   const job=active;if(!job||job.id!==message.id)return;
   respond({accepted:true});void (job.retry?retryNative(job,job.prompt):run(job,job.prompt,job.attachments));return;
  }
  if(message?.type==='omnium-send'){
   const attachments=message.attachments??[];if(active||typeof message.prompt!=='string'||(!message.prompt.trim()&&!attachments.length)||message.prompt.length>200_000)return;
   activityJob?.observer?.disconnect();activityJob=undefined;
   const job={id:message.id,path:conversation()};active=job;activityJob=job;respond({accepted:true});void run(job,message.prompt,attachments);
  }
 };
 if(sandboxOrigin(globalThis.location?.origin)){
  chrome.runtime.onMessage.addListener(frameReceiver);
  globalThis.__omniumBuilderPageListener=frameReceiver;
  return;
 }
 chrome.runtime.onMessage.addListener(receive);
 globalThis.__omniumBuilderPageListener=receive;
})();
