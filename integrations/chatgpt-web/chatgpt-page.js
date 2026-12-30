// Operate only the visible public ChatGPT interface, never cookies or private endpoints.
(()=>{
 // Manifest injection and recovery injection share one listener per active
 // extension context. A reload can invalidate the previous context.
 if(globalThis.__omniumBuilderPageListener&&chrome.runtime.onMessage.hasListener?.(globalThis.__omniumBuilderPageListener))return;
 let active,sync,activityJob;
 const activityControlIds=new WeakMap();let activityControlSequence=0;
 const activityControlById=new Map();
 const activityControlLabelsById=new Map();
 const activityControlRootsById=new Map();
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
  // The home composer can reuse its submit-control identity for voice until
  // the framework has processed the draft. Never click a non-Send mode.
  const isSend=node=>{
   const label=(node.getAttribute('aria-label')||node.getAttribute('title')||'').trim();
   return !label||/^(send|submit)( (prompt|message))?$/i.test(label);
  };
  const region=box.closest(composerRegion);
  const local=region?visibleMatches(region,sendSelector).filter(isSend):[];
  // A replacement composer / ambiguous toolbar is never clicked.
  if(local.length)return one(local);
  const global=visibleMatches(document,sendSelector).filter(isSend);
  if(global.length)return composer()===box?one(global):undefined;
  // A genuine submit button is acceptable only inside the same form, not
  // an unidentified toolbar button or a voice/attachment control.
  const form=box.closest('form');
  return form?one(visibleMatches(form,'button[type="submit"],input[type="submit"]').filter(node=>{
   const label=node.getAttribute('aria-label')||node.getAttribute('title')||'';
   return !node.matches(stopSelector)&&(!label||/^(send|submit)( prompt| message)?$/i.test(label));
  })):undefined;
 }
 const generating=()=>{
  if(visibleMatches(document,stopSelector).length)return true;
  // A generic Stop label is meaningful only on the active composer, not
  // on arbitrary controls elsewhere in a conversation (e.g. audio playback).
  const box=composer(),region=box?.closest(composerRegion);
  return Boolean(region&&visibleMatches(region,'button').some(button=>
   /^(stop|stop generating|stop streaming)$/i.test((button.getAttribute('aria-label')||button.getAttribute('title')||'').trim())
  ));
 };
 const textOf=node=>String(node?.innerText??node?.textContent??'').replace(/\r\n/g,'\n').trim();
 // A turn can expose its author on the message itself, on an outer turn
 // container, or via a visible/accessibility heading. Keep one ordered record
 // per turn and prefer the inner content rather than sidebar or action text.
 const roleAttrs=['data-message-author-role','data-message-role','data-author-role','data-role','data-turn','data-turn-role','data-turn-type','data-message-type','data-author'];
 const roleSelector=roleAttrs.flatMap(attr=>['user','assistant','human','model'].map(role=>'['+attr+'="'+role+'"]')).join(',');
 const actionWrapperSelector='[data-testid^="conversation-turn-"],[data-testid^="chat-turn-"],[data-turn-id],article,[role="article"]';
 const wrapperSelector=actionWrapperSelector+', [data-testid="user-message"],[data-testid="assistant-message"],[data-testid="chat-message-user"],[data-testid="chat-message-assistant"],[data-testid="message-user"],[data-testid="message-assistant"],[data-testid="conversation-user-message"],[data-testid="conversation-assistant-message"],[data-message-id]';
 const turnSelector=roleSelector+','+wrapperSelector;
 const copySelector='button[data-testid="copy-turn-action-button"],button[data-testid="copy-response-button"],button[aria-label="Copy response"],button[aria-label="Copy message"],button[title="Copy response"],button[aria-label="Copy"]';
 const contentSelector='[data-message-content],[data-testid="message-content"],[data-testid="user-message-content"],[data-testid="assistant-message-content"],[data-testid="message-body"],.markdown,.prose,[class*="markdown"]';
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
 function turnRole(node){
  const direct=explicitRole(node);if(direct)return direct;
  const roles=unique([...node.querySelectorAll(turnSelector)].map(explicitRole).filter(Boolean));
  if(roles.length===1)return roles[0];
  if(roles.length>1)return;
  const heading=node.querySelector('h5,h6,[role="heading"]');
  const label=normalized(node.getAttribute('aria-label')||heading?.textContent||heading?.innerText);
  if(/^(you said|you|user|your message):?$/i.test(label))return 'user';
  if(/^(chatgpt said|chatgpt|assistant|assistant response):?$/i.test(label))return 'assistant';
  if(node.querySelector('button[aria-label="Edit message"],button[data-testid="edit-message-button"]'))return 'user';
  if(node.querySelector('button[aria-label="Copy response"],button[data-testid="copy-turn-action-button"],button[aria-label="Good response"],button[aria-label="Bad response"]'))return 'assistant';
 }
 function turnContent(node,role){
  const inner=[...node.querySelectorAll(turnSelector)].find(n=>explicitRole(n)===role);
  const scope=inner||node;
  const body=scope.querySelector(contentSelector);
  if(role==='assistant'&&body&&[...scope.querySelectorAll('img,audio,video')].some(media=>!body.contains(media)&&visible(media)))return scope;
  return body||scope;
 }
 function turnText(record,role){
  let value=role==='assistant'?contentText(record.content):textOf(record.content);
  return value.replace(role==='user'?/^(you said|your message):\s*/i:/^(chatgpt said|assistant response):\s*/i,'').trim();
 }
 function readTurns(prompt){
  const nodes=[...document.querySelectorAll(turnSelector)].filter(visible);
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
   const content=turnContent(node,role);
   const id=content.getAttribute('data-message-id')||node.getAttribute('data-message-id')||node.getAttribute('data-turn-id')||node.getAttribute('data-testid')?.match(/^conversation-turn-.+/)?.[0];
   // In real DOM nested nodes are represented by their established outer turn.
   selected.add(node);records.push({node,content,role,id});
  }
  // Some layouts omit turn attributes entirely. A message-level Edit or
  // response action paired with a single message body supplies an independent
  // structural signal. Never fall back to a random last text block.
  for(const [selector,role] of [[editActionSelector,'user'],[replyActionSelector,'assistant']]){
   for(const action of visibleMatches(document,selector).slice(-12)){
    let scope=action.parentElement;
    for(let depth=0;scope&&depth<8;depth++,scope=scope.parentElement){
     if(scope.matches('main,body,html,[role="main"],nav,aside')||scope.querySelector(editable))break;
     if(records.some(r=>r.node.contains?.(scope)||scope.contains?.(r.node)))break;
     const bodies=visibleMatches(scope,contentSelector).filter(body=>!body.contains?.(action));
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
  if(exact.length||visibleMatches(wrapper,'button[aria-label="Good response"],button[aria-label="Bad response"],button[data-testid="good-response-turn-action-button"],button[data-testid="bad-response-turn-action-button"]').length)return true;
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
 function plainPromptLeaves(prompt){
  const expected=normalized(prompt),root=document.body;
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
 const layoutVisible=node=>visible(node)||Boolean(node?.isConnected&&!node.closest('[inert],[aria-hidden="true"]')&&getComputedStyle(node).visibility!=='hidden'&&getComputedStyle(node).display==='contents');
 // Serialize the selected response's semantic DOM, not the entire page.
 // Block boundaries and inline whitespace are handled independently; code
 // whitespace stays untouched. Plain layouts retain the existing fallback.
 const citationSelector='[data-testid="webpage-citation"],[data-testid="citation-link"],[data-citation]';
 const mathSelector='.katex-display,.katex,math';
 const semanticSelector='h1,h2,h3,h4,h5,h6,strong,b,em,i,s,del,strike,a,pre,code,ul,ol,li,blockquote,table,hr,br,img,audio,video,'+mathSelector+','+citationSelector;
 const blockTag=/^(DIV|P|SECTION|ARTICLE|H[1-6]|PRE|UL|OL|LI|BLOCKQUOTE|TABLE|HR)$/;
 const excluded=node=>!layoutVisible(node)||node.matches(chromeOnly+',script,style,svg,button,input,[aria-hidden="true"],[hidden],.sr-only');
 const mdEscape=value=>value.replace(/([\\`*_~])/g,'\\$1');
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
  const selector='a[href],button,[role="button"],[role="link"],div,span,[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]';
  const candidates=[...root.querySelectorAll(selector)].filter(node=>{
   const text=normalized(node.innerText||node.textContent);
   return node.matches('a[href],[role="link"],[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')||
    /\.(?:pdf|xlsx?|docx?|pptx?|zip)(?:\b|$)/i.test(text)||/download|file|artifact/i.test(text+' '+(node.getAttribute('aria-label')||'')+' '+(node.getAttribute('title')||''));
  }).sort((a,b)=>{
   const rank=node=>node.matches('a[href],[role="link"],[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')?0:node.matches('button,[role="button"]')?1:2;
   return rank(a)-rank(b);
  }).slice(0,32);
  const describe=node=>{
   const href=node.getAttribute('href')||'';
   let destination='';
   try{const url=new URL(href,location.href);destination=url.origin+url.pathname;}catch{}
   const attrs={};
   for(const name of [...node.attributes].map(item=>item.name).filter(name=>/file|artifact|download|mime|content.type|size|filename|state|testid|href|url/i.test(name)).slice(0,16))attrs[name]=node.getAttribute(name)?.slice(0,180);
   const propertyNames=Object.keys(node);
   const reactKey=propertyNames.find(name=>name.indexOf('__reactProps$')===0);
   const reactProps=reactKey&&node[reactKey]&&typeof node[reactKey]==='object'?node[reactKey]:null;
   const react={};
   if(reactProps)for(const name of Object.keys(reactProps).filter(name=>/file|artifact|download|mime|size|filename|href|url|id|name/i.test(name)).slice(0,12)){
    const value=reactProps[name];
    react[name]=typeof value==='string'||typeof value==='number'?String(value).slice(0,180):typeof value;
   }
   const parent=node.parentElement;
   return {tag:node.tagName,role:node.getAttribute('role')||'',testid:node.getAttribute('data-testid')||'',aria:node.getAttribute('aria-label')||'',title:node.getAttribute('title')||'',download:node.getAttribute('download')||'',href:destination||(href?href.slice(0,24):''),attrs,react,text:normalized(node.innerText||node.textContent).slice(0,180),outer:node.outerHTML.slice(0,700),parentOuter:parent?.outerHTML.slice(0,900)||''};
  };
  const links=candidates.map(describe);
  const tables=[...root.querySelectorAll('table')].slice(0,4).map(table=>[...table.querySelectorAll('tr')].slice(0,8).map(row=>
   [...row.children].map(cell=>({tag:cell.tagName,text:normalized(cell.innerText||cell.textContent).slice(0,100),children:[...cell.querySelectorAll('a,button,[role="button"],[role="link"],[data-file-id],[data-testid*="file" i]')].slice(0,5).map(describe)}))
  ));
  return {candidates:links,tables};
 }
 function plainFileDiagnosticRoot(promptLeaf){
  let node=promptLeaf?.nodeType===1?promptLeaf:promptLeaf?.parentElement;
  for(let depth=0;node&&depth<32;depth++,node=node.parentElement){
   if(node.matches('html,body,main,[role="main"],nav,aside'))break;
   const candidates=[...node.querySelectorAll('a[href],button,[role="button"],[role="link"],div,span,[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')];
   if(candidates.some(item=>{
    const value=normalized(item.innerText||item.textContent)+' '+(item.getAttribute('aria-label')||'')+' '+(item.getAttribute('title')||'');
    return /\.(?:pdf|xlsx?|docx?|pptx?|zip)(?:\b|$)/i.test(value)||/download description/i.test(value)||item.matches('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]');
   }))return node;
  }
  return null;
 }
 function fileArtifactMarkdown(node){
  const card=node.closest('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')||
   (node.matches('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')?node:null);
  const root=card||node;
  const anchor=node.matches('a[href]')?node:root.querySelector('a[href]');
  const attr=name=>node.getAttribute(name)||card?.getAttribute(name)||root.getAttribute(name)||
   root.querySelector('['+name+']')?.getAttribute(name)||'';
  const raw=anchor?.getAttribute('href')||attr('data-download-url')||attr('data-url')||attr('data-href')||'';
  const fileId=attr('data-file-id')||attr('data-id');
  let url;
  try{
   if(raw)url=new URL(raw,location.href);
   // ChatGPT sometimes exposes the file identity on its card and keeps the
   // actual download action in an event handler rather than an anchor. The
   // authenticated backend download route is stable across page reloads.
   if((!url||url.protocol==='blob:'||url.protocol==='data:')&&fileId)
    url=new URL('/backend-api/files/'+encodeURIComponent(fileId)+'/download',location.origin);
  }catch{return '';}
  if(!url||url.protocol!=='https:')return '';
  const knownExtensions=new Set(['pdf','txt','md','csv','json','doc','docx','xls','xlsx','ppt','pptx','zip','html','xml','rtf','odt','ods','odp']);
  const cardText=String(root.innerText||root.textContent||'');
  const visibleName=node.getAttribute('download')||attr('data-file-name')||attr('data-filename')||
   node.getAttribute('title')||node.getAttribute('aria-label')||cardText.split(/\r?\n/).map(normalized).find(value=>/\.[a-z0-9]{1,12}$/i.test(value))||'';
  const fromPath=url.pathname.split('/').filter(Boolean).at(-1)||'download';
  let decodedPath=fromPath;
  try{decodedPath=decodeURIComponent(fromPath);}catch{}
  const name=String(visibleName||decodedPath).split(/[\\/]/).at(-1).replace(/[\0-\x1f\x7f]/g,'').trim().slice(0,255)||'download';
  const extension=(name.match(/\.([a-z0-9]{1,12})$/i)||[])[1]?.toLowerCase();
  const download=Boolean(card)||Boolean(fileId)||Boolean(anchor?.hasAttribute('download'))||
   node.matches('[data-testid*="download" i],[aria-label*="download" i],[title*="download" i]')||
   knownExtensions.has(extension)||url.pathname.includes('/backend-api/files/')||url.hostname==='files.oaiusercontent.com';
  if(!download)return '';
  const known={pdf:'application/pdf',txt:'text/plain',md:'text/markdown',csv:'text/csv',json:'application/json',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',doc:'application/msword',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',xls:'application/vnd.ms-excel',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',ppt:'application/vnd.ms-powerpoint',zip:'application/zip',html:'text/html',xml:'application/xml'};
  const mimeType=attr('data-mime-type')||attr('data-content-type')||attr('data-file-type')||known[extension]||'';
  const rawSize=attr('data-file-size')||attr('data-size')||attr('data-bytes');
  const size=rawSize&&/^\d+$/.test(rawSize)?Number(rawSize):undefined;
  const id=fileId||url.origin+url.pathname;
  const kind=card&&/artifact/i.test(card.getAttribute('data-testid')||'')?'artifact':'file';
  const metadata={id,name,kind,...(mimeType.includes('/')?{mimeType}:{}),...(Number.isSafeInteger(size)&&size>=0?{size}:{})};
  const marker='omnium-file:'+encodeURIComponent(JSON.stringify(metadata));
  const label=mdEscape(name).replace(/[\[\]]/g,ch=>'\\'+ch);
  return '['+label+'](<'+url.href.replace(/[<>\s]/g,ch=>encodeURIComponent(ch))+'> "'+marker+'")';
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
 function markdown(node){
  if(node.nodeType===3)return mdEscape(String(node.nodeValue??'').replace(/[\t\r\n ]+/g,' '));
  if(node.nodeType!==1)return '';
  if(node.nodeType===1&&node.matches('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')){
   const file=fileArtifactMarkdown(node);
   if(file)return file;
  }
  if(excluded(node)){
   if(node.matches('button,[role="button"]')&&layoutVisible(node)){
    const file=fileArtifactMarkdown(node);
    if(file)return file;
    return [...node.querySelectorAll('img,audio,video')].map(markdown).filter(Boolean).join('\n\n');
   }
   return '';
  }
  if(node.matches(citationSelector)){
   const citation=citationMarkdown(node);
   if(citation)return citation;
  }
  const tag=node.tagName.toUpperCase();
  const children=()=>[...node.childNodes].map(markdown).join('');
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
    if(child.nodeType===1&&(blockTag.test(child.tagName.toUpperCase())||child.matches('.katex-display')||child.matches('math[display="block"]'))){flush();const value=markdown(child);if(value.trim())out.push(value.trim());}
    else inline+=markdown(child);
   }
   flush();return out.join('\n\n');
  };
  const wrap=marker=>{const value=children(),body=value.trim();return body?value.slice(0,value.indexOf(body))+marker+body+marker+value.slice(value.indexOf(body)+body.length):value;};
  if(/^H[1-6]$/.test(tag))return '#'.repeat(Number(tag[1]))+' '+children().trim();
  if(tag==='STRONG'||tag==='B')return wrap('**');
  if(tag==='EM'||tag==='I')return wrap('*');
  if(tag==='S'||tag==='DEL'||tag==='STRIKE')return wrap('~~');
  if(tag==='BR')return '  \n';
  if(tag==='HR')return '---';
  if(tag==='A'){
   const file=fileArtifactMarkdown(node);
   if(file)return file;
   if(node.querySelector('img,audio,video'))return children();
   const value=children(),label=value.trim(),href=node.getAttribute('href')||'';
   return /^(https?:\/\/|mailto:)/i.test(href)&&label?value.slice(0,value.indexOf(label))+'['+label+']('+href.replace(/[\s()]/g,ch=>encodeURIComponent(ch))+')'+value.slice(value.indexOf(label)+label.length):value;
  }
  if(['IMG','AUDIO','VIDEO'].includes(tag)){
   const kind=tag==='IMG'?'image':tag.toLowerCase();
   const label=node.getAttribute('alt')||node.getAttribute('aria-label')||kind;
   const source=node.currentSrc||node.getAttribute('src')||node.querySelector('source[src]')?.getAttribute('src');
   try{
    const url=new URL(source,location.href);
    if(source&&url.protocol==='https:')return '!['+mdEscape(label).replace(/[\[\]]/g,ch=>'\\'+ch)+'](<'+url.href.replace(/[<>\s]/g,ch=>encodeURIComponent(ch))+'> "omnium-media:'+kind+'")';
   }catch{}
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
     else inline+=markdown(child);
    }
    flush();
    const check=item.querySelector('input[type="checkbox"]');
    const body=(check?(check.checked||check.getAttribute('checked')!==null?'[x] ':'[ ] '):'')+parts.join('\n');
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
  if(blockTag.test(tag))return blocks();
  return children();
 }
 function childrenForCell(cell){return markdown(cell).trim().replace(/\|/g,'\\|').replace(/\n+/g,' ');}
 function contentText(node,formatted=true){
  if(node.nodeType===3)return String(node.nodeValue??'');
  if(!layoutVisible(node))return '';
  if(node.matches(chromeOnly))return formatted?markdown(node):'';
  if(formatted&&(node.matches(semanticSelector)||node.querySelector(semanticSelector)))return markdown(node);
  // Fast path: normal rendered prose. Recursion is limited to the small
  // selected response branch, and only needed to remove nested controls.
  if(visible(node)&&!node.querySelector(chromeOnly))return textOf(node);
  return [...node.childNodes].map(child=>contentText(child,formatted)).filter(t=>t.trim()).join('\n');
 }
 // During generation ChatGPT can render the assistant body before its turn
 // receives the response toolbar/author markers used by readTurns(). Capture
 // only the first visible message body after the exact correlated user turn.
 function streamingAssistantTextAfter(userRecord){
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
   const value=contentText(content).trim();
   if(value)return value;
  }
  // Alternate layouts may expose the message body only inside a turn wrapper.
  const following=visibleMatches(document,actionWrapperSelector).filter(node=>
   afterUser(node)&&turnRole(node)!=='user');
  for(const node of following){
   const content=node.matches(contentSelector)?node:node.querySelector(contentSelector);
   if(!content||content.contains(userRecord.node))continue;
   const value=contentText(content).trim();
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
   const text=earlier.map(child=>contentText(child)).filter(t=>t.trim()).join('\n\n');
   if(text)parts.unshift(text);
  }
  return parts.join('\n\n').trim();
 }

 // Some layouts put the rendered response in a shared presentation branch
 // with the prompt, then render the response's toolbar separately. Use the
 // two newly observed empty action rows as boundaries, not a whole-page read.
 function contentBetween(from,to,mediaRoots){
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
  if(branches.length>128)return;
  const parts=[];
  for(const branch of branches){
   if(branch.nodeType===1){
    if(!layoutVisible(branch))continue;
    if(branch.matches(editable)||branch.matches(copySelector)&&!branch.closest('pre,code')||visibleMatches(branch,editable).length||visibleMatches(branch,copySelector).some(node=>!node.closest('pre,code')))return;
    if(branch.matches(chromeOnly))continue;
   }
   if(mediaRoots&&branch.nodeType===1)mediaRoots.push(branch);
   const text=contentText(branch).trim();
   if(text)parts.push(text);
  }
  return parts;
 }
 function replyBody(text){return text.replace(/^ChatGPT said:[ \t]*(?:\r?\n|$)/,'').trim();}
 function adjacentReply(promptLeaf,beforeCopies){
  const candidates=[],emptyActions=[];let between=0,newCopies=0,adjacentRows=0,gapBlocked=0,tailBlocked=0,multipleBlocked=0,emptyRows=0,scopeBlocked=0,editableBlocked=0,layoutBlocked=0;
  for(const copy of visibleMatches(document,copySelector).slice(-24)){
   if(beforeCopies.has(copy)||copy.closest('pre,code,nav,aside,header,[role="dialog"],[role="menu"]')||!(promptLeaf.compareDocumentPosition(copy)&4))continue;
   newCopies++;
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
    if(visibleMatches(reply,editable).some(node=>node.contains(copy)||!(copy.compareDocumentPosition(node)&4))){editableBlocked++;break;}
    const gap=after.slice(0,after.indexOf(reply)).filter(node=>layoutVisible(node)&&contentText(node,false).trim());
    const tail=after.slice(after.indexOf(reply)+1).filter(node=>layoutVisible(node)&&!node.matches('footer,nav,aside,button')&&!visibleMatches(node,editable).length&&contentText(node,false).trim());
    // An intervening visible body is normally ambiguous. The sole exception
    // is a single copy-free content sibling directly preceding an explicitly
    // assistant-specific toolbar (e.g. response feedback or read-aloud).
    const copies=(reply.matches(copySelector)?[reply]:visibleMatches(reply,copySelector)).filter(node=>!node.closest('pre,code'));
    if(copies.length!==1||copies[0]!==copy){multipleBlocked++;break;}
    if(tail.length){tailBlocked++;break;}
    let result=precedingText(reply,copy);
    if(gap.length){
     const specific=copy.matches(assistantActionSelector)||visibleMatches(reply,assistantActionSelector).length>0;
     if(gap.length!==1||result||!specific||visibleMatches(gap[0],editable).length||visibleMatches(gap[0],copySelector).some(node=>!node.closest('pre,code'))){gapBlocked++;break;}
     result=contentText(gap[0]).trim();
    }
    adjacentRows++;
    if(result&&normalized(result)!==normalized(textOf(promptLeaf)))candidates.push({node:reply,text:result});
    else {emptyRows++;emptyActions.push(copy);}
    break;
   }
   if(!foundScope)scopeBlocked++;
  }
  // This fallback only activates in the observed two-empty-row case.
  // The first Copy must follow the exact prompt with no other text between;
  // the second must follow a single, distinct visible body.
  if(!candidates.length&&newCopies===2&&emptyActions.length===2){
   const [first,second]=emptyActions;
   const mediaRoots=[];const before=contentBetween(promptLeaf,first),body=contentBetween(first,second,mediaRoots);
   between=body?.length??0;
   if(before?.length===0&&body?.length===1&&normalized(body[0])!==normalized(textOf(promptLeaf)))candidates.push({node:second,text:body[0],mediaRoots});
  }
  return {answer:one(candidates),newCopies,adjacentRows,readable:candidates.length,gapBlocked,tailBlocked,multipleBlocked,emptyRows,scopeBlocked,editableBlocked,layoutBlocked,between};
 }
 // The response toolbar is not yet present while plain-layout text streams.
 // Anchor the preview to the unique new prompt action, and inspect only its
 // following sibling interval inside the conversation. Completion still
 // is anchored to the exact prompt row, independent of response actions.
 let plainStreamStatus='not-run',plainStreamNode=null;
 function plainStreamingText(promptLeaf,beforeCopies){
  plainStreamNode=null;plainStreamStatus='no-unique-body';
  const copies=visibleMatches(document,copySelector).filter(copy=>
   !beforeCopies.has(copy)&&!copy.closest('pre,code,nav,aside,header,[role="dialog"],[role="menu"]')&&
   Boolean(promptLeaf.compareDocumentPosition(copy)&4));
  // Some ChatGPT layouts expose several new generic Copy controls while the
  // assistant is still streaming. In that case, fall back to the first
  // visible message-body node after the exact submitted prompt, never to a
  // page-wide text scrape.
  if(copies.length!==1||contentBetween(promptLeaf,copies[0])?.length!==0){
   const fallback=streamingAssistantTextAfter({node:promptLeaf});
   if(fallback){plainStreamStatus='body-found-after-prompt; chars='+fallback.length;return replyBody(fallback);}
   return '';
  }
  const parts=[];let examined=0;
  for(let node=copies[0],depth=0;node?.parentElement&&depth<32;node=node.parentElement,depth++){
   const parent=node.parentElement;
   if(parent.matches('html,body,nav,aside,header,[role="dialog"]'))break;
   const siblings=[...parent.childNodes];
   for(const branch of siblings.slice(siblings.indexOf(node)+1)){
    if(++examined>128)return '';
    if(branch.nodeType===1){
     if(!layoutVisible(branch)||branch.matches(chromeOnly))continue;
     // Never capture the composer or anything beyond it.
     if(visibleMatches(branch,editable).length)return parts.length===1?parts[0]:'';
     if(visibleMatches(branch,copySelector).some(copy=>!copy.closest('pre,code')))return '';
    }
    const value=contentText(branch).trim();
    if(value){parts.push(value);plainStreamNode=branch.nodeType===1?branch:branch.parentElement;}
    if(parts.length>1)return '';
   }
   if(parent.matches('main,[role="main"]'))break;
  }
  const result=parts.length===1&&normalized(parts[0])!==normalized(textOf(promptLeaf))?replyBody(parts[0]):'';
  if(result)plainStreamStatus='body-found; chars='+result.length;
  return result;
 }
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const conversation=()=>location.pathname;
 const report=(job,type,data={})=>{
  const binding=job.binding;
  if(binding&&data.phase==='identified'&&!job.confirmed){job.confirmed=true;data={...data,prompt:job.prompt};}
  // Extension reloads invalidate existing content-script contexts. The
  // sendMessage call may then throw synchronously before returning a Promise.
  try{return chrome.runtime.sendMessage({id:job.id,type,...(binding?{binding}:{}),...data}).catch(()=>{});}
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
  const region=box.closest(composerRegion)||box.closest('form')||document.body;
  return region.querySelectorAll('button[aria-label*="Remove"],button[title*="Remove"]').length;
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
 const draftText=box=>box instanceof HTMLTextAreaElement?box.value:textOf(box);
 function putPrompt(box,prompt){
  box.focus();
  if(box instanceof HTMLTextAreaElement){
   const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')?.set;
   setter?.call(box,prompt);
   box.dispatchEvent(new Event('input',{bubbles:true}));
  }else{
   // Replace the entire editing host, not the current caret selection. This
   // also deliberately clears stale text for attachment-only requests.
   if(!document.execCommand('selectAll',false,null)||!document.execCommand('delete',false,null))throw Error('Could not replace the existing ChatGPT draft safely.');
   if(prompt&&!document.execCommand('insertText',false,prompt))throw Error('Could not insert text into the ChatGPT composer.');
  }
  if(box.isConnected&&draftText(box).trim()!==prompt.trim())throw Error('ChatGPT composer did not accept the complete replacement prompt. Nothing was submitted.');
 }
 // Establish the ordinary text draft before touching file input. With files
 // present, Send can be enabled even when the editor's visible text has not
 // reached ChatGPT's submit state. Never insert or repair text after upload.
 async function readyDraft(job,prompt,box,{settleMs=0,filesReady}={}){
  let stableAt,stableBox,stableButton;
  const expected=normalized(prompt);
  for(let i=0;i<60&&active===job;i++){
   if(generating())throw Error('ChatGPT started generating before the prompt could be submitted. No second message was sent.');
   const current=composer();
   if(current){
    const changed=current!==box;box=current;
    const draft=normalized(draftText(box));
    if(draft&&draft!==expected)throw Error('ChatGPT composer contains a different draft. Nothing was submitted.');
    if(changed&&!filesReady&&expected&&!draft)putPrompt(box,prompt);
    const button=sendButton(box);
    if(normalized(draftText(box))===expected&&button&&!button.disabled&&button.getAttribute('aria-disabled')!=='true'&&(!filesReady||filesReady(box))){
     if(stableBox!==box||stableButton!==button||stableAt===undefined){stableAt=Date.now();stableBox=box;stableButton=button;}
     if(Date.now()-stableAt>=settleMs)return {box,button};
    }else stableAt=undefined;
   }else stableAt=undefined;
   await pause(100);
  }
  if(active!==job)return;
  throw Error(filesReady?'ChatGPT did not retain the complete text and attachments in a stable, sendable draft. Nothing was submitted; check the paired tab.':'Prompt inserted, but no unique enabled ChatGPT Send control was found for the complete text draft. Nothing was submitted; check the paired tab.');
 }
 async function retryNative(job,prompt){
  try{
   if(generating())throw Error('ChatGPT is still generating.');
   const turns=readTurns(prompt),user=turns.filter(t=>t.role==='user').at(-1);
   const leaf=user?.node||plainPromptLeaves(prompt).at(-1);
   if(!leaf||user&&!matchesPrompt(user,prompt,[]))throw Error('Latest paired prompt does not match the document.');
   const copies=visibleMatches(document,copySelector).filter(node=>!node.closest('pre,code')&&(leaf.compareDocumentPosition(node)&4));
   const snapshot=beforeTurn(prompt);
   for(const copy of copies)snapshot.beforeCopies.delete(copy);
   const old= user?turnText(turns.filter(t=>t.role==='assistant').at(-1),'assistant'):adjacentReply(leaf,snapshot.beforeCopies).answer?.text;
   if(!old)throw Error('Could not identify the existing response to retry.');
   const last=copies.at(-1);
   let menu;
   for(let root=last?.parentElement,depth=0;root&&depth<6&&!menu;root=root.parentElement,depth++){
    const controls=[...root.querySelectorAll('button,[role="button"]')].filter(visible);
    if(controls.filter(node=>node.matches(copySelector)).length!==1)break;
    const describe=node=>({label:node.getAttribute('aria-label')||'',title:node.getAttribute('title')||'',testid:node.getAttribute('data-testid')||'',popup:node.getAttribute('aria-haspopup')||'',state:node.getAttribute('data-state')||''});
    if(controls.length>=3)void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG retry toolbar '+JSON.stringify(controls.map(describe))});
    const exact=controls.filter(node=>node!==last&&/^more actions$/i.test((node.getAttribute('aria-label')||node.getAttribute('title')||'').trim()));
    const matches=exact.length?exact:controls.filter(node=>node!==last&&/more|ellipsis|overflow/i.test(Object.values(describe(node)).join(' ')));
    if(matches.length===1&&controls.length>=3)menu=matches[0];
    await report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG retry candidates='+matches.length+'; selected='+Boolean(menu)});
   }
   if(!menu)throw Error('Could not uniquely locate the latest response More menu.');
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
    const matches=items.filter(node=>/^retry$/i.test(normalized(node.innerText||node.textContent))||/^retry$/i.test(node.getAttribute('aria-label')||''));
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
 async function run(job,prompt,attachments=[]){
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
   const isGenerating=generating();
   if(isGenerating)throw Error('ChatGPT is still generating in the paired tab. Wait for its response to finish, then retry.');
   const existingDraft=draftText(box);
   const hasDraft=Boolean(existingDraft.trim());
   const sameDraft=hasDraft&&normalized(existingDraft)===normalized(prompt);
   const snapshot=beforeTurn(prompt);
   if(sameDraft)void report(job,'progress',{message:'Found the exact prompt already in the ChatGPT composer; resuming without duplicating it…'});
   else if(hasDraft||prompt.trim()){
    void report(job,'progress',{message:hasDraft?'Replacing the existing ChatGPT draft…':'Inserting the prompt…'});
    putPrompt(box,prompt);
   }
   // A mixed request must first pass the same enabled-Send gate as a text-only
   // turn, before file selection can independently enable that control.
   let finished,filesReady;
   if(prompt.trim()){
    const textReady=await readyDraft(job,prompt,box,{settleMs:attachments.length?800:0});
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
   if(composer()!==box||generating()||normalized(draftText(box))!==normalized(prompt)||sendButton(box)!==button||button.disabled||button.getAttribute('aria-disabled')==='true'||(filesReady&&!filesReady(box)))throw Error('ChatGPT draft changed just before submission. Nothing was submitted.');
   button.click();
   void report(job,'progress',{message:'Prompt submitted; waiting for ChatGPT…',phase:'submitted'});
   await waitForReply(job,prompt,snapshot,attachments);
  }catch(error){fail(job,error instanceof Error?error.message:'Could not operate the ChatGPT interface.');}
 }
 function beforeTurn(prompt){
  const before=readTurns(prompt).filter(r=>r.role==='user'),beforeNodes=new Set(before.map(r=>r.node)),ids=new Set(before.map(r=>r.id).filter(Boolean));
  const beforePlain=before.length?[]:plainPromptLeaves(prompt),plainBeforeNodes=new Set(beforePlain);
  let beforeActivity=new Map(),activitySnapshotFailed=false;
  try{beforeActivity=new Map(publicActivityCandidates().map(({node,label})=>[node,label]));}catch{activitySnapshotFailed=true;}
  return {before,beforeNodes,ids,beforePlain,plainBeforeNodes,beforeCopies:new Set(visibleMatches(document,copySelector)),beforeActivity,activitySnapshotFailed,allowPlainFallback:before.length===0};
 }
 async function waitForReply(job,prompt,snapshot,attachments=[]){
  let observer,activitySnapshotTimer;
  try{
   const {before,beforeNodes,ids,beforePlain,plainBeforeNodes,beforeCopies,beforeActivity,allowPlainFallback}=snapshot;
   const start=Date.now();let stable='',stableAt=0,streamed='',lastProgress=0,ourUser,plainUser,plainCount=0,plainEvidenceAt=0,replyStatus='Waiting for a correlated response…',lastReplyStatus='',unreadableSignature='',unreadableAt=0;
   ourUser=snapshot.retryUser;plainUser=snapshot.retryLeaf;if(plainUser)plainEvidenceAt=Date.now();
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
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-expanded','aria-hidden','data-state','hidden','open','class','style']});job.observer=observer;
   }
   while(active===job&&Date.now()-start<20*60_000){
    if(job.binding){
     // The first native prompt creates a conversation URL asynchronously;
     // the page can observe it before the worker's tab update arrives.
     if(sync?.id===job.binding&&sync.path==='/'&&/\/c\/[^/]+\/?$/.test(conversation()))sync.path=conversation();
     if(!sync||sync.id!==job.binding||conversation()!==sync.path)throw Error('Paired ChatGPT conversation changed. Sync stopped.');
    }
    const now=Date.now();
    const messages=readTurns(prompt),users=messages.filter(r=>r.role==='user'),lastUser=users.at(-1);
    if(!ourUser&&lastUser&&!beforeNodes.has(lastUser.node)&&
     (lastUser.id?!ids.has(lastUser.id):users.length>before.length)&&matchesPrompt(lastUser,prompt,attachments)){
     ourUser=lastUser;
     void report(job,'progress',{message:'ChatGPT turn identified; waiting for reply…',phase:'identified'});
    }
    if(!ourUser&&allowPlainFallback&&messages.length===0){
     if(!plainUser||!visible(plainUser)){
      const leaves=plainPromptLeaves(prompt);plainCount=leaves.length;
      const fresh=leaves.filter(node=>!plainBeforeNodes.has(node));
      if(leaves.length>beforePlain.length&&fresh.length&&fresh.at(-1)===leaves.at(-1)){
       plainUser=fresh.at(-1);plainEvidenceAt=now;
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
      if(messages.slice(index+1).some(r=>r.role==='user'))throw Error('Another message was sent in the paired ChatGPT conversation. Result not inserted.');
      const answer=messages.slice(index+1).findLast(r=>r.role==='assistant');
      const busy=generating(),ready=!!answer&&completedCopy(answer);
      if(answer){
       const fileDiagnostics=fileDomDiagnostics(answer.content);
       void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG file-dom '+JSON.stringify(fileDiagnostics).slice(0,12000)});
       const media=[...answer.node.querySelectorAll('img,audio,video,iframe,[role="img"],canvas')].slice(0,20).map(node=>{
        const source=node.currentSrc||node.getAttribute('src')||'';
        return {tag:node.tagName,source:source?(/^[a-z][a-z0-9+.-]*:/i.exec(source)?.[0]||'relative'):'missing',srcset:!!node.getAttribute('srcset'),lazy:!!node.getAttribute('data-src'),visible:visible(node),inBody:answer.content.contains(node),button:!!node.closest('button,[role="button"]'),width:node.naturalWidth||node.clientWidth||0};
       });
       const signature=JSON.stringify(media);
       if(signature!==job.mediaDiagnostic){job.mediaDiagnostic=signature;void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG media '+signature});}
      }
      const result=ready&&!busy?turnText(answer,'assistant'):streamingAssistantTextAfter(ourUser)||(answer?turnText(answer,'assistant'):'');
      replyStatus='Waiting for reply (message: '+(answer?1:0)+', completed controls: '+(ready?1:0)+', generating: '+(busy?'yes':'no')+')…';
      if(result&&result!==streamed){streamed=result;void report(job,'progress',{phase:'delta',text:result});}
      if(result.length>200_000)throw Error('ChatGPT reply exceeds the document size limit. Read it in the paired tab.');
      // A quiet DOM and a missing Stop button are not completion evidence.
      // Require ChatGPT's response-level actions first, then retain the full
      // stability window to reject transient pauses before the toolbar appears.
      if(result&&ready&&!busy&&(!snapshot.retryOld||result!==snapshot.retryOld)){
       if(result!==stable){stable=result;stableAt=now;}
       else if(now-stableAt>=2200){job.completed=true;activityJob=job;publishActivityTree();active=undefined;await report(job,'complete',{text:result});return;}
      }else{stable='';stableAt=0;}
     }else{stable='';stableAt=0;}
    }else if(plainUser&&users.length===0){
     const fileRoot=visible(plainUser)?plainFileDiagnosticRoot(plainUser):null;
     if(fileRoot){const fileDiagnostics=JSON.stringify(fileDomDiagnostics(fileRoot));if(fileDiagnostics!==job.fileDiagnostic){job.fileDiagnostic=fileDiagnostics;void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG file-dom plain '+fileDiagnostics.slice(0,12000)});}}
     const match=visible(plainUser)?adjacentReply(plainUser,beforeCopies):{answer:undefined,newCopies:0,adjacentRows:0,readable:0,gapBlocked:0,tailBlocked:0,multipleBlocked:0,emptyRows:0,scopeBlocked:0,editableBlocked:0,layoutBlocked:0,between:0};
     const preview=visible(plainUser)&&!match.answer?plainStreamingText(plainUser,beforeCopies):'';
     if(match.answer){
      const roots=match.answer.mediaRoots||[match.answer.node];
      const media=roots.flatMap(root=>[...(root.matches('img,audio,video,iframe,[role="img"],canvas')?[root]:[]),...root.querySelectorAll('img,audio,video,iframe,[role="img"],canvas')]).slice(0,20).map(node=>{
       const source=node.currentSrc||node.getAttribute('src')||'';
       return {tag:node.tagName,source:source?(/^[a-z][a-z0-9+.-]*:/i.exec(source)?.[0]||'relative'):'missing',srcset:!!node.getAttribute('srcset'),lazy:!!node.getAttribute('data-src'),visible:visible(node),button:!!node.closest('button,[role="button"]'),width:node.naturalWidth||node.clientWidth||0};
      });
      const signature=JSON.stringify(media);
      if(signature!==job.mediaDiagnostic){job.mediaDiagnostic=signature;void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG media plain '+signature+'; serialized='+match.answer.text.includes('omnium-media:')});}
     }
     const busy=generating();
     // When ChatGPT's plain layout never yields a uniquely associated Copy
     // action, the exact-prompt-anchored body may still be finalized after it
     // stops generating, displays multiple new non-code response controls,
     // and remains unchanged for the full stability window.
     const result=replyBody(match.answer?.text||(!busy&&match.newCopies>=3&&preview&&preview===streamed?preview:''));
     if(result||busy||preview&&preview!==streamed)plainEvidenceAt=now;
     if(preview.length>200_000)throw Error('ChatGPT reply exceeds the document size limit. Read it in the paired tab.');
     const snapshot=result||preview;
     if(snapshot&&snapshot!==streamed){streamed=snapshot;plainStreamCaptureAt=now;void report(job,'progress',{phase:'delta',text:snapshot});}
     const detail='plainStream: '+plainStreamStatus+', new Copy: '+match.newCopies+', adjacent: '+match.adjacentRows+', readable: '+match.readable+', empty: '+match.emptyRows+', gap: '+match.gapBlocked+', tail: '+match.tailBlocked+', multiple: '+match.multipleBlocked+', scope: '+match.scopeBlocked+', editor: '+match.editableBlocked+', layout: '+match.layoutBlocked+', between: '+match.between+', generating: '+(busy?'yes':'no');
     replyStatus='Prompt identified; waiting for reply ('+detail+')…';
     // Report changed counts immediately. If multiple new Copy controls have
     // appeared and nothing is generating or readable, fail quickly once the
     // structural evidence is stable; never automatically resend.
     if(!result&&!busy&&match.newCopies>=2){
      if(detail!==unreadableSignature){unreadableSignature=detail;unreadableAt=now;}
     }else{unreadableSignature='';unreadableAt=0;}
     if(!result&&(now-plainEvidenceAt>45_000||(unreadableAt&&now-unreadableAt>=5000)))throw Error('Builder located the submitted prompt, but could not associate a new response with its Copy control ('+detail+'). Read the reply in the paired tab.');
     if(result.length>200_000)throw Error('ChatGPT reply exceeds the document size limit. Read it in the paired tab.');
     // Require a stable, action-anchored final snapshot and revalidate the prompt.
     if(result&&!busy&&(!snapshot.retryOld||result!==snapshot.retryOld)){
      if(result!==stable){stable=result;stableAt=now;}
      else if(now-stableAt>=1500){
       // Recheck the exact prompt before returning, guarding duplicate/replaced
       // prompt leaves and unrelated adjacent controls.
       const leaves=plainPromptLeaves(prompt),fresh=leaves.filter(node=>!plainBeforeNodes.has(node));
       if(snapshot.retryLeaf?leaves.at(-1)!==plainUser:(leaves.length<=beforePlain.length||fresh.at(-1)!==plainUser||leaves.at(-1)!==plainUser))throw Error('Builder found ambiguous prompt text. Read the reply in the paired tab.');
       job.completed=true;activityJob=job;publishActivityTree();active=undefined;await report(job,'complete',{text:result});return;
      }
     }else{stable='';stableAt=0;}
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
    await pause(500);
   }
   observer?.disconnect();
   if(active===job)throw Error('Builder timed out waiting for completion. Check the actual ChatGPT tab before retrying.');
  }catch(error){observer?.disconnect();clearTimeout(activitySnapshotTimer);if(activityJob===job)activityJob=undefined;fail(job,error instanceof Error?error.message:'Could not operate the ChatGPT interface.');}
 }
 // Watch only explicit native submit gestures, never drafts or unrelated input.
 // Native ChatGPT handles the actual send; confirmation still requires a new turn.
 function captureManual(event){
  if(!sync||active||!event.isTrusted||conversation()!==sync.path)return;
  if(event.type==='keydown'&&(event.key!=='Enter'||event.shiftKey||event.altKey||event.ctrlKey||event.metaKey||event.isComposing||event.repeat))return;
  const box=composer();if(!box)return;
  if(event.type==='keydown'&&!box.contains(event.target))return;
  const button=sendButton(box);
  if(!button||button.disabled||button.getAttribute('aria-disabled')==='true'||generating())return;
  if(event.type==='click'&&!button.contains(event.target))return;
  const prompt=(box instanceof HTMLTextAreaElement?box.value:textOf(box)).trim();
  if(!prompt||prompt.length>200_000)return;
  activityJob?.observer?.disconnect();const snapshot=beforeTurn(prompt),job={id:crypto.randomUUID(),binding:sync.id,prompt};
  active=job;activityJob=job;
  void report(job,'progress',{phase:'manual-start',message:'Waiting for the manually submitted ChatGPT turn…'});
  // Defer reading until the native event has been handled.
  void pause(0).then(()=>{if(active===job)return waitForReply(job,prompt,snapshot);});
 }
 function stopSync(){
  if(!sync)return;
  if(active?.binding===sync.id)active=undefined;
  if(activityJob?.binding===sync.id){activityJob.observer?.disconnect();activityJob=undefined;}
  sync=undefined;
  document.removeEventListener('click',captureManual,true);
  document.removeEventListener('keydown',captureManual,true);
 }
 const receive=(message,sender,respond)=>{
  if(sender.id!==chrome.runtime.id)return;
  if(message?.type==='omnium-page-ready'){respond({bridge:true,binding:sync?.id,path:conversation()});return;}
  if(message?.type==='omnium-sync-start'){
   if(typeof message.id!=='string'||conversation()!==message.path){respond({accepted:false,error:'Open a ChatGPT conversation tab before linking.'});return;}
   stopSync();sync={id:message.id,path:message.path};
   document.addEventListener('click',captureManual,true);document.addEventListener('keydown',captureManual,true);
   respond({accepted:true});return;
  }
  if(message?.type==='omnium-sync-navigate'){if(sync?.id===message.id&&typeof message.path==='string'&&/\/c\/[^/]+\/?$/.test(message.path))sync.path=message.path;return;}
  if(message?.type==='omnium-model-picker'){
   void (async()=>{
    const label=node=>normalized(node.innerText||node.getAttribute('aria-label')||node.textContent||'');
    const findTriggers=()=>{const exact=[...document.querySelectorAll('button,[role="button"]')].filter(node=>visible(node)&&/^select effort$/i.test(node.getAttribute('aria-label')||label(node)));if(exact.length)return exact;const box=composer(),region=box?.closest(composerRegion)||box?.closest('form');return [...(region||document).querySelectorAll('button,[role="button"]')].filter(node=>visible(node)&&/^(instant|thinking|light|medium|high|extra high|pro|auto|default|gpt[- ]|[0-9]+\.[0-9]+ (sol|astra|terra|luna))/i.test(label(node)));};
    const candidates=findTriggers(),trigger=candidates.length===1?candidates[0]:undefined;
    const names=node=>[normalized(node.getAttribute('aria-label')||''),normalized(node.textContent||''),label(node)].filter(Boolean);
    const validName=name=>/^(select model|older models|default)$/i.test(name)||/^GPT-[\w.]+(?: [\w.]+){0,4}$/i.test(name);
    const itemName=node=>names(node).find(validName)||'';
    const items=()=>[...document.querySelectorAll('button,[role="button"],[role="menuitem"],[role="menuitemradio"],[role="option"],[aria-haspopup],[tabindex],div,span')].filter(node=>visible(node)&&node!==trigger&&itemName(node)).filter((node,_,all)=>!all.some(other=>other!==node&&node.contains(other)&&itemName(other)===itemName(node)));
    const actionable=node=>node.closest('button,[role="button"],[role="menuitem"],[role="menuitemradio"],[role="option"],[aria-haspopup],[tabindex]')||node;
    const activate=async node=>{node.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerType:'mouse',button:0,buttons:1,isPrimary:true}));await pause(100);if(node.getAttribute('data-state')!=='open'&&node.getAttribute('aria-expanded')!=='true')node.click();await pause(180);};
    const power=/(\w+(?: \w+)?),\s*(\d+) of (\d+)\.\s*Use Left and Right arrow keys to adjust power/i;
    const menus=()=>[...document.querySelectorAll('[role="menu"]')].filter(visible);
    const sliders=()=>{const standard=[...document.querySelectorAll('[role="slider"],input[type="range"]')].filter(visible);if(standard.length)return standard;const nodes=menus().flatMap(menu=>[...menu.querySelectorAll('*')]).filter(node=>visible(node)&&power.test(label(node)));return [...new Set(nodes.filter(node=>!nodes.some(other=>other!==node&&node.contains(other))).map(node=>node.closest('[tabindex],button,[role="slider"]')||node))];};
    const effortTargets=()=>{const nodes=sliders();return [...new Set(nodes.flatMap(node=>{const out=[node];for(let parent=node.parentElement,i=0;parent&&i<4&&!parent.matches('[role="menu"]');parent=parent.parentElement,i++){out.push(parent);out.push(...[...parent.querySelectorAll('[tabindex],button,[role="slider"],input')].filter(visible));}return out;}))].filter(visible);};
    const effortState=()=>{const match=menus().map(label).join(' ').match(power);if(match)return {min:1,max:Number(match[3]),value:Number(match[2]),label:match[1]};const nodes=sliders();if(nodes.length!==1)return undefined;const node=nodes[0],min=Number(node.getAttribute('aria-valuemin')??node.getAttribute('min')??0),max=Number(node.getAttribute('aria-valuemax')??node.getAttribute('max')??4),value=Number(node.getAttribute('aria-valuenow')??node.value);return Number.isFinite(value)&&max>min?{min,max,value,label:node.getAttribute('aria-valuetext')||String(value)}:undefined;};
    const ensureOpen=async()=>{if(menus().some(node=>/adjust power|Select model/i.test(label(node))))return;const found=findTriggers();if(found.length!==1)throw Error('Model picker trigger ambiguous or missing: '+JSON.stringify(found.map(label)));await activate(found[0]);};
    if(message.action==='effort'){
     await ensureOpen();
     const target=Number(message.label);let state=effortState();
     if(!state||!Number.isInteger(target)||target<state.min||target>state.max)throw Error('Open the native effort slider first.');
     for(let i=0;i<20&&state.value!==target;i++){
      const nodes=effortTargets();if(!nodes.length)throw Error('Effort control unavailable');const key=target>state.value?'ArrowRight':'ArrowLeft';
      for(const node of nodes){
       if(!node.isConnected)continue;
       if(node.matches('input[type="range"]')){const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;setter?.call(node,String(target));node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));}
       else{node.focus();node.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true}));node.dispatchEvent(new KeyboardEvent('keyup',{key,code:key,bubbles:true}));}
       await pause(250);const observed=effortState();if(observed&&observed.value!==state.value)break;
       if(!observed)break;
      }
      let next;
      for(let attempt=0;attempt<15;attempt++){await pause(150);await ensureOpen();next=effortState();if(next&&next.value!==state.value)break;}
      if(!next||next.value===state.value){respond({accepted:false,current:menus().map(label).join(' ').match(/\b\d+\.\d+ (?:Sol|Astra|Terra|Luna)(?: (?:Instant|Light|Medium|High|Extra High|Pro|Thinking))?/i)?.[0],items:[...new Set(items().map(itemName))],effort:next||state,error:'Native effort change not confirmed; targets: '+JSON.stringify(nodes.map(node=>({tag:node.tagName,role:node.getAttribute('role'),tab:node.getAttribute('tabindex'),label:node.getAttribute('aria-label'),class:typeof node.className==='string'?node.className.slice(0,120):''})))});return;}state=next;
     }
    }else if(message.action==='open'){
     await ensureOpen();
    }else{
     if(message.label==='Select model')await ensureOpen();
     let matches=[...new Set(items().filter(node=>itemName(node)===message.label).map(actionable))];
     if(message.label==='Select model'){
      const explicit=menus().flatMap(menu=>[...menu.querySelectorAll('[aria-label],[title]')]).filter(node=>visible(node)&&/^select model$/i.test(node.getAttribute('aria-label')||node.getAttribute('title')||''));
      if(explicit.length)matches=[...new Set(explicit.map(actionable))];
      if(!matches.length){const headers=menus().flatMap(menu=>[...menu.querySelectorAll('button,[role="button"],[aria-haspopup],[tabindex],div,span')]).filter(node=>visible(node)&&names(node).some(name=>/^\d+\.\d+ (Sol|Astra|Terra|Luna)(?: (Instant|Light|Medium|High|Extra High|Pro|Thinking))?$/i.test(name)));matches=[...new Set(headers.map(actionable))].filter(node=>!headers.some(other=>other!==node&&node.contains(other)&&actionable(other)!==node));}
     }
     if(matches.length!==1)throw Error('Model menu item unavailable or ambiguous: '+message.label+' ('+matches.length+')');
     await activate(matches[0]);
     if(/^(select model|older models)$/i.test(message.label)&&!items().some(node=>/^GPT-/i.test(itemName(node)))){matches[0].dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));matches[0].dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'mouse'}));await pause(350);}
     if(!/^(select model|older models)$/i.test(message.label))await ensureOpen();
    }
    const choices=[...new Set(items().map(itemName))];
    if(effortState()&&!choices.includes('Select model'))choices.unshift('Select model');
    const diagnostic=[...document.querySelectorAll('[role="dialog"],[role="menu"],[data-state="open"], [role="slider"],input[type="range"]')].filter(visible).map(node=>({tag:node.tagName,role:node.getAttribute('role'),text:label(node).slice(0,250)})).slice(0,12);
    respond({accepted:true,current:menus().map(label).join(' ').match(/\b\d+\.\d+ (?:Sol|Astra|Terra|Luna)(?: (?:Instant|Light|Medium|High|Extra High|Pro|Thinking))?/i)?.[0]||undefined,items:choices,effort:effortState(),error:choices.length||effortState()?undefined:'Native picker opened; controls: '+JSON.stringify(diagnostic)+''});
   })().catch(error=>respond({accepted:false,error:error.message,items:[]}));return true;
  }
  if(message?.type==='omnium-read-aloud'){
   if(generating()){respond({accepted:false,error:'Wait for ChatGPT to finish generating.'});return;}
   const last=visibleMatches(document,copySelector).filter(node=>!node.closest('pre,code')).at(-1);
   for(let root=last?.parentElement,depth=0;root&&depth<6;root=root.parentElement,depth++){
    const controls=[...root.querySelectorAll('button,[role="button"]')].filter(visible);
    if(controls.filter(node=>node.matches(copySelector)).length!==1)break;
    const matches=controls.filter(node=>/^(read aloud|stop reading|stop read aloud)$/i.test(node.getAttribute('aria-label')||''));
    if(matches.length===1){matches[0].click();respond({accepted:true});return;}
   }
   respond({accepted:false,error:'Could not uniquely locate Read aloud on the latest ChatGPT response.'});return;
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
  if(message?.type==='omnium-sync-stop'){if(sync?.id===message.id)stopSync();return;}
  if(message?.type==='omnium-cancel'){if(active?.id===message.id)active=undefined;if(activityJob?.id===message.id){activityJob.observer?.disconnect();activityJob=undefined;}return;}
  if((message?.type==='omnium-send-start'||message?.type==='omnium-native-retry-start')){
   const attachments=message.attachments??[];
   if(active||typeof message.prompt!=='string'||(!message.prompt.trim()&&!attachments.length)||message.prompt.length>200_000||!validBuilderAttachments(attachments)){respond({accepted:false,error:'ChatGPT bridge is busy or the prompt / attachment metadata is invalid.'});return;}
   activityJob?.observer?.disconnect();activityJob=undefined;
   const job={id:message.id,prompt:message.prompt,retry:message.type==='omnium-native-retry-start',attachments:attachments.map(file=>({...file,parts:[]}))};active=job;activityJob=job;respond({accepted:true});return;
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
   const job={id:message.id};active=job;activityJob=job;respond({accepted:true});void run(job,message.prompt,attachments);
  }
 };
 chrome.runtime.onMessage.addListener(receive);
 globalThis.__omniumBuilderPageListener=receive;
})();

));
   const props=propsKey?node[propsKey]:null;
   const reactProps={};
   if(props&&typeof props==='object')for(const [name,value] of Object.entries(props).filter(([name])=>/file|artifact|download|mime|content.type|size|filename|href|url|id|name/i.test(name)).slice(0,16))reactProps[name]=typeof value==='string'||typeof value==='number'?String(value).slice(0,240):typeof value;
   const parent=node.parentElement;
   const parentPropsKey=parent&&Object.keys(parent).find(name=>name.startsWith('__reactProps
  const links=candidates.map(describe);
  const tables=[...root.querySelectorAll('table')].slice(0,4).map(table=>[...table.querySelectorAll('tr')].slice(0,8).map(row=>
   [...row.children].map(cell=>({tag:cell.tagName,text:normalized(cell.innerText||cell.textContent).slice(0,100),children:[...cell.querySelectorAll('a,button,[role="button"],[data-file-id],[data-testid*="file" i]')].slice(0,5).map(describe)}))
  ));
  return {candidates:links,tables};
 }
 function plainFileDiagnosticRoot(promptLeaf){
  let node=promptLeaf?.nodeType===1?promptLeaf:promptLeaf?.parentElement;
  for(let depth=0;node&&depth<32;depth++,node=node.parentElement){
   if(node.matches('html,body,main,[role="main"],nav,aside'))break;
   const candidates=[...node.querySelectorAll('a[href],button,[role="button"],div,span,[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')];
   if(candidates.some(item=>{
    const value=normalized(item.innerText||item.textContent)+' '+(item.getAttribute('aria-label')||'')+' '+(item.getAttribute('title')||'');
    return /\.(?:pdf|xlsx?|docx?|pptx?|zip)(?:\b|$)/i.test(value)||/download description/i.test(value)||item.matches('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]');
   }))return node;
  }
  return null;
 }
 function fileArtifactMarkdown(node){
  const card=node.closest('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')||
   (node.matches('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')?node:null);
  const root=card||node;
  const anchor=node.matches('a[href]')?node:root.querySelector('a[href]');
  const attr=name=>node.getAttribute(name)||card?.getAttribute(name)||root.getAttribute(name)||
   root.querySelector('['+name+']')?.getAttribute(name)||'';
  const raw=anchor?.getAttribute('href')||attr('data-download-url')||attr('data-url')||attr('data-href')||'';
  const fileId=attr('data-file-id')||attr('data-id');
  let url;
  try{
   if(raw)url=new URL(raw,location.href);
   // ChatGPT sometimes exposes the file identity on its card and keeps the
   // actual download action in an event handler rather than an anchor. The
   // authenticated backend download route is stable across page reloads.
   if((!url||url.protocol==='blob:'||url.protocol==='data:')&&fileId)
    url=new URL('/backend-api/files/'+encodeURIComponent(fileId)+'/download',location.origin);
  }catch{return '';}
  if(!url||url.protocol!=='https:')return '';
  const knownExtensions=new Set(['pdf','txt','md','csv','json','doc','docx','xls','xlsx','ppt','pptx','zip','html','xml','rtf','odt','ods','odp']);
  const cardText=String(root.innerText||root.textContent||'');
  const visibleName=node.getAttribute('download')||attr('data-file-name')||attr('data-filename')||
   node.getAttribute('title')||node.getAttribute('aria-label')||cardText.split(/\r?\n/).map(normalized).find(value=>/\.[a-z0-9]{1,12}$/i.test(value))||'';
  const fromPath=url.pathname.split('/').filter(Boolean).at(-1)||'download';
  let decodedPath=fromPath;
  try{decodedPath=decodeURIComponent(fromPath);}catch{}
  const name=String(visibleName||decodedPath).split(/[\\/]/).at(-1).replace(/[\0-\x1f\x7f]/g,'').trim().slice(0,255)||'download';
  const extension=(name.match(/\.([a-z0-9]{1,12})$/i)||[])[1]?.toLowerCase();
  const download=Boolean(card)||Boolean(fileId)||Boolean(anchor?.hasAttribute('download'))||
   node.matches('[data-testid*="download" i],[aria-label*="download" i],[title*="download" i]')||
   knownExtensions.has(extension)||url.pathname.includes('/backend-api/files/')||url.hostname==='files.oaiusercontent.com';
  if(!download)return '';
  const known={pdf:'application/pdf',txt:'text/plain',md:'text/markdown',csv:'text/csv',json:'application/json',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',doc:'application/msword',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',xls:'application/vnd.ms-excel',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',ppt:'application/vnd.ms-powerpoint',zip:'application/zip',html:'text/html',xml:'application/xml'};
  const mimeType=attr('data-mime-type')||attr('data-content-type')||attr('data-file-type')||known[extension]||'';
  const rawSize=attr('data-file-size')||attr('data-size')||attr('data-bytes');
  const size=rawSize&&/^\d+$/.test(rawSize)?Number(rawSize):undefined;
  const id=fileId||url.origin+url.pathname;
  const kind=card&&/artifact/i.test(card.getAttribute('data-testid')||'')?'artifact':'file';
  const metadata={id,name,kind,...(mimeType.includes('/')?{mimeType}:{}),...(Number.isSafeInteger(size)&&size>=0?{size}:{})};
  const marker='omnium-file:'+encodeURIComponent(JSON.stringify(metadata));
  const label=mdEscape(name).replace(/[\[\]]/g,ch=>'\\'+ch);
  return '['+label+'](<'+url.href.replace(/[<>\s]/g,ch=>encodeURIComponent(ch))+'> "'+marker+'")';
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
 function markdown(node){
  if(node.nodeType===3)return mdEscape(String(node.nodeValue??'').replace(/[\t\r\n ]+/g,' '));
  if(node.nodeType!==1)return '';
  if(node.nodeType===1&&node.matches('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')){
   const file=fileArtifactMarkdown(node);
   if(file)return file;
  }
  if(excluded(node)){
   if(node.matches('button,[role="button"]')&&layoutVisible(node)){
    const file=fileArtifactMarkdown(node);
    if(file)return file;
    return [...node.querySelectorAll('img,audio,video')].map(markdown).filter(Boolean).join('\n\n');
   }
   return '';
  }
  if(node.matches(citationSelector)){
   const citation=citationMarkdown(node);
   if(citation)return citation;
  }
  const tag=node.tagName.toUpperCase();
  const children=()=>[...node.childNodes].map(markdown).join('');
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
    if(child.nodeType===1&&(blockTag.test(child.tagName.toUpperCase())||child.matches('.katex-display')||child.matches('math[display="block"]'))){flush();const value=markdown(child);if(value.trim())out.push(value.trim());}
    else inline+=markdown(child);
   }
   flush();return out.join('\n\n');
  };
  const wrap=marker=>{const value=children(),body=value.trim();return body?value.slice(0,value.indexOf(body))+marker+body+marker+value.slice(value.indexOf(body)+body.length):value;};
  if(/^H[1-6]$/.test(tag))return '#'.repeat(Number(tag[1]))+' '+children().trim();
  if(tag==='STRONG'||tag==='B')return wrap('**');
  if(tag==='EM'||tag==='I')return wrap('*');
  if(tag==='S'||tag==='DEL'||tag==='STRIKE')return wrap('~~');
  if(tag==='BR')return '  \n';
  if(tag==='HR')return '---';
  if(tag==='A'){
   const file=fileArtifactMarkdown(node);
   if(file)return file;
   if(node.querySelector('img,audio,video'))return children();
   const value=children(),label=value.trim(),href=node.getAttribute('href')||'';
   return /^(https?:\/\/|mailto:)/i.test(href)&&label?value.slice(0,value.indexOf(label))+'['+label+']('+href.replace(/[\s()]/g,ch=>encodeURIComponent(ch))+')'+value.slice(value.indexOf(label)+label.length):value;
  }
  if(['IMG','AUDIO','VIDEO'].includes(tag)){
   const kind=tag==='IMG'?'image':tag.toLowerCase();
   const label=node.getAttribute('alt')||node.getAttribute('aria-label')||kind;
   const source=node.currentSrc||node.getAttribute('src')||node.querySelector('source[src]')?.getAttribute('src');
   try{
    const url=new URL(source,location.href);
    if(source&&url.protocol==='https:')return '!['+mdEscape(label).replace(/[\[\]]/g,ch=>'\\'+ch)+'](<'+url.href.replace(/[<>\s]/g,ch=>encodeURIComponent(ch))+'> "omnium-media:'+kind+'")';
   }catch{}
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
     else inline+=markdown(child);
    }
    flush();
    const check=item.querySelector('input[type="checkbox"]');
    const body=(check?(check.checked||check.getAttribute('checked')!==null?'[x] ':'[ ] '):'')+parts.join('\n');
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
  if(blockTag.test(tag))return blocks();
  return children();
 }
 function childrenForCell(cell){return markdown(cell).trim().replace(/\|/g,'\\|').replace(/\n+/g,' ');}
 function contentText(node,formatted=true){
  if(node.nodeType===3)return String(node.nodeValue??'');
  if(!layoutVisible(node))return '';
  if(node.matches(chromeOnly))return formatted?markdown(node):'';
  if(formatted&&(node.matches(semanticSelector)||node.querySelector(semanticSelector)))return markdown(node);
  // Fast path: normal rendered prose. Recursion is limited to the small
  // selected response branch, and only needed to remove nested controls.
  if(visible(node)&&!node.querySelector(chromeOnly))return textOf(node);
  return [...node.childNodes].map(child=>contentText(child,formatted)).filter(t=>t.trim()).join('\n');
 }
 // During generation ChatGPT can render the assistant body before its turn
 // receives the response toolbar/author markers used by readTurns(). Capture
 // only the first visible message body after the exact correlated user turn.
 function streamingAssistantTextAfter(userRecord){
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
   const value=contentText(content).trim();
   if(value)return value;
  }
  // Alternate layouts may expose the message body only inside a turn wrapper.
  const following=visibleMatches(document,actionWrapperSelector).filter(node=>
   afterUser(node)&&turnRole(node)!=='user');
  for(const node of following){
   const content=node.matches(contentSelector)?node:node.querySelector(contentSelector);
   if(!content||content.contains(userRecord.node))continue;
   const value=contentText(content).trim();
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
   const text=earlier.map(child=>contentText(child)).filter(t=>t.trim()).join('\n\n');
   if(text)parts.unshift(text);
  }
  return parts.join('\n\n').trim();
 }

 // Some layouts put the rendered response in a shared presentation branch
 // with the prompt, then render the response's toolbar separately. Use the
 // two newly observed empty action rows as boundaries, not a whole-page read.
 function contentBetween(from,to,mediaRoots){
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
  if(branches.length>128)return;
  const parts=[];
  for(const branch of branches){
   if(branch.nodeType===1){
    if(!layoutVisible(branch))continue;
    if(branch.matches(editable)||branch.matches(copySelector)&&!branch.closest('pre,code')||visibleMatches(branch,editable).length||visibleMatches(branch,copySelector).some(node=>!node.closest('pre,code')))return;
    if(branch.matches(chromeOnly))continue;
   }
   if(mediaRoots&&branch.nodeType===1)mediaRoots.push(branch);
   const text=contentText(branch).trim();
   if(text)parts.push(text);
  }
  return parts;
 }
 function replyBody(text){return text.replace(/^ChatGPT said:[ \t]*(?:\r?\n|$)/,'').trim();}
 function adjacentReply(promptLeaf,beforeCopies){
  const candidates=[],emptyActions=[];let between=0,newCopies=0,adjacentRows=0,gapBlocked=0,tailBlocked=0,multipleBlocked=0,emptyRows=0,scopeBlocked=0,editableBlocked=0,layoutBlocked=0;
  for(const copy of visibleMatches(document,copySelector).slice(-24)){
   if(beforeCopies.has(copy)||copy.closest('pre,code,nav,aside,header,[role="dialog"],[role="menu"]')||!(promptLeaf.compareDocumentPosition(copy)&4))continue;
   newCopies++;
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
    if(visibleMatches(reply,editable).some(node=>node.contains(copy)||!(copy.compareDocumentPosition(node)&4))){editableBlocked++;break;}
    const gap=after.slice(0,after.indexOf(reply)).filter(node=>layoutVisible(node)&&contentText(node,false).trim());
    const tail=after.slice(after.indexOf(reply)+1).filter(node=>layoutVisible(node)&&!node.matches('footer,nav,aside,button')&&!visibleMatches(node,editable).length&&contentText(node,false).trim());
    // An intervening visible body is normally ambiguous. The sole exception
    // is a single copy-free content sibling directly preceding an explicitly
    // assistant-specific toolbar (e.g. response feedback or read-aloud).
    const copies=(reply.matches(copySelector)?[reply]:visibleMatches(reply,copySelector)).filter(node=>!node.closest('pre,code'));
    if(copies.length!==1||copies[0]!==copy){multipleBlocked++;break;}
    if(tail.length){tailBlocked++;break;}
    let result=precedingText(reply,copy);
    if(gap.length){
     const specific=copy.matches(assistantActionSelector)||visibleMatches(reply,assistantActionSelector).length>0;
     if(gap.length!==1||result||!specific||visibleMatches(gap[0],editable).length||visibleMatches(gap[0],copySelector).some(node=>!node.closest('pre,code'))){gapBlocked++;break;}
     result=contentText(gap[0]).trim();
    }
    adjacentRows++;
    if(result&&normalized(result)!==normalized(textOf(promptLeaf)))candidates.push({node:reply,text:result});
    else {emptyRows++;emptyActions.push(copy);}
    break;
   }
   if(!foundScope)scopeBlocked++;
  }
  // This fallback only activates in the observed two-empty-row case.
  // The first Copy must follow the exact prompt with no other text between;
  // the second must follow a single, distinct visible body.
  if(!candidates.length&&newCopies===2&&emptyActions.length===2){
   const [first,second]=emptyActions;
   const mediaRoots=[];const before=contentBetween(promptLeaf,first),body=contentBetween(first,second,mediaRoots);
   between=body?.length??0;
   if(before?.length===0&&body?.length===1&&normalized(body[0])!==normalized(textOf(promptLeaf)))candidates.push({node:second,text:body[0],mediaRoots});
  }
  return {answer:one(candidates),newCopies,adjacentRows,readable:candidates.length,gapBlocked,tailBlocked,multipleBlocked,emptyRows,scopeBlocked,editableBlocked,layoutBlocked,between};
 }
 // The response toolbar is not yet present while plain-layout text streams.
 // Anchor the preview to the unique new prompt action, and inspect only its
 // following sibling interval inside the conversation. Completion still
 // is anchored to the exact prompt row, independent of response actions.
 let plainStreamStatus='not-run',plainStreamNode=null;
 function plainStreamingText(promptLeaf,beforeCopies){
  plainStreamNode=null;plainStreamStatus='no-unique-body';
  const copies=visibleMatches(document,copySelector).filter(copy=>
   !beforeCopies.has(copy)&&!copy.closest('pre,code,nav,aside,header,[role="dialog"],[role="menu"]')&&
   Boolean(promptLeaf.compareDocumentPosition(copy)&4));
  // Some ChatGPT layouts expose several new generic Copy controls while the
  // assistant is still streaming. In that case, fall back to the first
  // visible message-body node after the exact submitted prompt, never to a
  // page-wide text scrape.
  if(copies.length!==1||contentBetween(promptLeaf,copies[0])?.length!==0){
   const fallback=streamingAssistantTextAfter({node:promptLeaf});
   if(fallback){plainStreamStatus='body-found-after-prompt; chars='+fallback.length;return replyBody(fallback);}
   return '';
  }
  const parts=[];let examined=0;
  for(let node=copies[0],depth=0;node?.parentElement&&depth<32;node=node.parentElement,depth++){
   const parent=node.parentElement;
   if(parent.matches('html,body,nav,aside,header,[role="dialog"]'))break;
   const siblings=[...parent.childNodes];
   for(const branch of siblings.slice(siblings.indexOf(node)+1)){
    if(++examined>128)return '';
    if(branch.nodeType===1){
     if(!layoutVisible(branch)||branch.matches(chromeOnly))continue;
     // Never capture the composer or anything beyond it.
     if(visibleMatches(branch,editable).length)return parts.length===1?parts[0]:'';
     if(visibleMatches(branch,copySelector).some(copy=>!copy.closest('pre,code')))return '';
    }
    const value=contentText(branch).trim();
    if(value){parts.push(value);plainStreamNode=branch.nodeType===1?branch:branch.parentElement;}
    if(parts.length>1)return '';
   }
   if(parent.matches('main,[role="main"]'))break;
  }
  const result=parts.length===1&&normalized(parts[0])!==normalized(textOf(promptLeaf))?replyBody(parts[0]):'';
  if(result)plainStreamStatus='body-found; chars='+result.length;
  return result;
 }
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const conversation=()=>location.pathname;
 const report=(job,type,data={})=>{
  const binding=job.binding;
  if(binding&&data.phase==='identified'&&!job.confirmed){job.confirmed=true;data={...data,prompt:job.prompt};}
  // Extension reloads invalidate existing content-script contexts. The
  // sendMessage call may then throw synchronously before returning a Promise.
  try{return chrome.runtime.sendMessage({id:job.id,type,...(binding?{binding}:{}),...data}).catch(()=>{});}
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
  const region=box.closest(composerRegion)||box.closest('form')||document.body;
  return region.querySelectorAll('button[aria-label*="Remove"],button[title*="Remove"]').length;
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
 const draftText=box=>box instanceof HTMLTextAreaElement?box.value:textOf(box);
 function putPrompt(box,prompt){
  box.focus();
  if(box instanceof HTMLTextAreaElement){
   const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')?.set;
   setter?.call(box,prompt);
   box.dispatchEvent(new Event('input',{bubbles:true}));
  }else{
   // Replace the entire editing host, not the current caret selection. This
   // also deliberately clears stale text for attachment-only requests.
   if(!document.execCommand('selectAll',false,null)||!document.execCommand('delete',false,null))throw Error('Could not replace the existing ChatGPT draft safely.');
   if(prompt&&!document.execCommand('insertText',false,prompt))throw Error('Could not insert text into the ChatGPT composer.');
  }
  if(box.isConnected&&draftText(box).trim()!==prompt.trim())throw Error('ChatGPT composer did not accept the complete replacement prompt. Nothing was submitted.');
 }
 // Establish the ordinary text draft before touching file input. With files
 // present, Send can be enabled even when the editor's visible text has not
 // reached ChatGPT's submit state. Never insert or repair text after upload.
 async function readyDraft(job,prompt,box,{settleMs=0,filesReady}={}){
  let stableAt,stableBox,stableButton;
  const expected=normalized(prompt);
  for(let i=0;i<60&&active===job;i++){
   if(generating())throw Error('ChatGPT started generating before the prompt could be submitted. No second message was sent.');
   const current=composer();
   if(current){
    const changed=current!==box;box=current;
    const draft=normalized(draftText(box));
    if(draft&&draft!==expected)throw Error('ChatGPT composer contains a different draft. Nothing was submitted.');
    if(changed&&!filesReady&&expected&&!draft)putPrompt(box,prompt);
    const button=sendButton(box);
    if(normalized(draftText(box))===expected&&button&&!button.disabled&&button.getAttribute('aria-disabled')!=='true'&&(!filesReady||filesReady(box))){
     if(stableBox!==box||stableButton!==button||stableAt===undefined){stableAt=Date.now();stableBox=box;stableButton=button;}
     if(Date.now()-stableAt>=settleMs)return {box,button};
    }else stableAt=undefined;
   }else stableAt=undefined;
   await pause(100);
  }
  if(active!==job)return;
  throw Error(filesReady?'ChatGPT did not retain the complete text and attachments in a stable, sendable draft. Nothing was submitted; check the paired tab.':'Prompt inserted, but no unique enabled ChatGPT Send control was found for the complete text draft. Nothing was submitted; check the paired tab.');
 }
 async function retryNative(job,prompt){
  try{
   if(generating())throw Error('ChatGPT is still generating.');
   const turns=readTurns(prompt),user=turns.filter(t=>t.role==='user').at(-1);
   const leaf=user?.node||plainPromptLeaves(prompt).at(-1);
   if(!leaf||user&&!matchesPrompt(user,prompt,[]))throw Error('Latest paired prompt does not match the document.');
   const copies=visibleMatches(document,copySelector).filter(node=>!node.closest('pre,code')&&(leaf.compareDocumentPosition(node)&4));
   const snapshot=beforeTurn(prompt);
   for(const copy of copies)snapshot.beforeCopies.delete(copy);
   const old= user?turnText(turns.filter(t=>t.role==='assistant').at(-1),'assistant'):adjacentReply(leaf,snapshot.beforeCopies).answer?.text;
   if(!old)throw Error('Could not identify the existing response to retry.');
   const last=copies.at(-1);
   let menu;
   for(let root=last?.parentElement,depth=0;root&&depth<6&&!menu;root=root.parentElement,depth++){
    const controls=[...root.querySelectorAll('button,[role="button"]')].filter(visible);
    if(controls.filter(node=>node.matches(copySelector)).length!==1)break;
    const describe=node=>({label:node.getAttribute('aria-label')||'',title:node.getAttribute('title')||'',testid:node.getAttribute('data-testid')||'',popup:node.getAttribute('aria-haspopup')||'',state:node.getAttribute('data-state')||''});
    if(controls.length>=3)void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG retry toolbar '+JSON.stringify(controls.map(describe))});
    const exact=controls.filter(node=>node!==last&&/^more actions$/i.test((node.getAttribute('aria-label')||node.getAttribute('title')||'').trim()));
    const matches=exact.length?exact:controls.filter(node=>node!==last&&/more|ellipsis|overflow/i.test(Object.values(describe(node)).join(' ')));
    if(matches.length===1&&controls.length>=3)menu=matches[0];
    await report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG retry candidates='+matches.length+'; selected='+Boolean(menu)});
   }
   if(!menu)throw Error('Could not uniquely locate the latest response More menu.');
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
    const matches=items.filter(node=>/^retry$/i.test(normalized(node.innerText||node.textContent))||/^retry$/i.test(node.getAttribute('aria-label')||''));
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
 async function run(job,prompt,attachments=[]){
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
   const isGenerating=generating();
   if(isGenerating)throw Error('ChatGPT is still generating in the paired tab. Wait for its response to finish, then retry.');
   const existingDraft=draftText(box);
   const hasDraft=Boolean(existingDraft.trim());
   const sameDraft=hasDraft&&normalized(existingDraft)===normalized(prompt);
   const snapshot=beforeTurn(prompt);
   if(sameDraft)void report(job,'progress',{message:'Found the exact prompt already in the ChatGPT composer; resuming without duplicating it…'});
   else if(hasDraft||prompt.trim()){
    void report(job,'progress',{message:hasDraft?'Replacing the existing ChatGPT draft…':'Inserting the prompt…'});
    putPrompt(box,prompt);
   }
   // A mixed request must first pass the same enabled-Send gate as a text-only
   // turn, before file selection can independently enable that control.
   let finished,filesReady;
   if(prompt.trim()){
    const textReady=await readyDraft(job,prompt,box,{settleMs:attachments.length?800:0});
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
   if(composer()!==box||generating()||normalized(draftText(box))!==normalized(prompt)||sendButton(box)!==button||button.disabled||button.getAttribute('aria-disabled')==='true'||(filesReady&&!filesReady(box)))throw Error('ChatGPT draft changed just before submission. Nothing was submitted.');
   button.click();
   void report(job,'progress',{message:'Prompt submitted; waiting for ChatGPT…',phase:'submitted'});
   await waitForReply(job,prompt,snapshot,attachments);
  }catch(error){fail(job,error instanceof Error?error.message:'Could not operate the ChatGPT interface.');}
 }
 function beforeTurn(prompt){
  const before=readTurns(prompt).filter(r=>r.role==='user'),beforeNodes=new Set(before.map(r=>r.node)),ids=new Set(before.map(r=>r.id).filter(Boolean));
  const beforePlain=before.length?[]:plainPromptLeaves(prompt),plainBeforeNodes=new Set(beforePlain);
  let beforeActivity=new Map(),activitySnapshotFailed=false;
  try{beforeActivity=new Map(publicActivityCandidates().map(({node,label})=>[node,label]));}catch{activitySnapshotFailed=true;}
  return {before,beforeNodes,ids,beforePlain,plainBeforeNodes,beforeCopies:new Set(visibleMatches(document,copySelector)),beforeActivity,activitySnapshotFailed,allowPlainFallback:before.length===0};
 }
 async function waitForReply(job,prompt,snapshot,attachments=[]){
  let observer,activitySnapshotTimer;
  try{
   const {before,beforeNodes,ids,beforePlain,plainBeforeNodes,beforeCopies,beforeActivity,allowPlainFallback}=snapshot;
   const start=Date.now();let stable='',stableAt=0,streamed='',lastProgress=0,ourUser,plainUser,plainCount=0,plainEvidenceAt=0,replyStatus='Waiting for a correlated response…',lastReplyStatus='',unreadableSignature='',unreadableAt=0;
   ourUser=snapshot.retryUser;plainUser=snapshot.retryLeaf;if(plainUser)plainEvidenceAt=Date.now();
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
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-expanded','aria-hidden','data-state','hidden','open','class','style']});job.observer=observer;
   }
   while(active===job&&Date.now()-start<20*60_000){
    if(job.binding){
     // The first native prompt creates a conversation URL asynchronously;
     // the page can observe it before the worker's tab update arrives.
     if(sync?.id===job.binding&&sync.path==='/'&&/\/c\/[^/]+\/?$/.test(conversation()))sync.path=conversation();
     if(!sync||sync.id!==job.binding||conversation()!==sync.path)throw Error('Paired ChatGPT conversation changed. Sync stopped.');
    }
    const now=Date.now();
    const messages=readTurns(prompt),users=messages.filter(r=>r.role==='user'),lastUser=users.at(-1);
    if(!ourUser&&lastUser&&!beforeNodes.has(lastUser.node)&&
     (lastUser.id?!ids.has(lastUser.id):users.length>before.length)&&matchesPrompt(lastUser,prompt,attachments)){
     ourUser=lastUser;
     void report(job,'progress',{message:'ChatGPT turn identified; waiting for reply…',phase:'identified'});
    }
    if(!ourUser&&allowPlainFallback&&messages.length===0){
     if(!plainUser||!visible(plainUser)){
      const leaves=plainPromptLeaves(prompt);plainCount=leaves.length;
      const fresh=leaves.filter(node=>!plainBeforeNodes.has(node));
      if(leaves.length>beforePlain.length&&fresh.length&&fresh.at(-1)===leaves.at(-1)){
       plainUser=fresh.at(-1);plainEvidenceAt=now;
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
      if(messages.slice(index+1).some(r=>r.role==='user'))throw Error('Another message was sent in the paired ChatGPT conversation. Result not inserted.');
      const answer=messages.slice(index+1).findLast(r=>r.role==='assistant');
      const busy=generating(),ready=!!answer&&completedCopy(answer);
      if(answer){
       const fileDiagnostics=fileDomDiagnostics(answer.content);
       void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG file-dom '+JSON.stringify(fileDiagnostics).slice(0,12000)});
       const media=[...answer.node.querySelectorAll('img,audio,video,iframe,[role="img"],canvas')].slice(0,20).map(node=>{
        const source=node.currentSrc||node.getAttribute('src')||'';
        return {tag:node.tagName,source:source?(/^[a-z][a-z0-9+.-]*:/i.exec(source)?.[0]||'relative'):'missing',srcset:!!node.getAttribute('srcset'),lazy:!!node.getAttribute('data-src'),visible:visible(node),inBody:answer.content.contains(node),button:!!node.closest('button,[role="button"]'),width:node.naturalWidth||node.clientWidth||0};
       });
       const signature=JSON.stringify(media);
       if(signature!==job.mediaDiagnostic){job.mediaDiagnostic=signature;void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG media '+signature});}
      }
      const result=ready&&!busy?turnText(answer,'assistant'):streamingAssistantTextAfter(ourUser)||(answer?turnText(answer,'assistant'):'');
      replyStatus='Waiting for reply (message: '+(answer?1:0)+', completed controls: '+(ready?1:0)+', generating: '+(busy?'yes':'no')+')…';
      if(result&&result!==streamed){streamed=result;void report(job,'progress',{phase:'delta',text:result});}
      if(result.length>200_000)throw Error('ChatGPT reply exceeds the document size limit. Read it in the paired tab.');
      // A quiet DOM and a missing Stop button are not completion evidence.
      // Require ChatGPT's response-level actions first, then retain the full
      // stability window to reject transient pauses before the toolbar appears.
      if(result&&ready&&!busy&&(!snapshot.retryOld||result!==snapshot.retryOld)){
       if(result!==stable){stable=result;stableAt=now;}
       else if(now-stableAt>=2200){job.completed=true;activityJob=job;publishActivityTree();active=undefined;await report(job,'complete',{text:result});return;}
      }else{stable='';stableAt=0;}
     }else{stable='';stableAt=0;}
    }else if(plainUser&&users.length===0){
     const fileRoot=visible(plainUser)?plainFileDiagnosticRoot(plainUser):null;
     if(fileRoot){const fileDiagnostics=JSON.stringify(fileDomDiagnostics(fileRoot));if(fileDiagnostics!==job.fileDiagnostic){job.fileDiagnostic=fileDiagnostics;void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG file-dom plain '+fileDiagnostics.slice(0,12000)});}}
     const match=visible(plainUser)?adjacentReply(plainUser,beforeCopies):{answer:undefined,newCopies:0,adjacentRows:0,readable:0,gapBlocked:0,tailBlocked:0,multipleBlocked:0,emptyRows:0,scopeBlocked:0,editableBlocked:0,layoutBlocked:0,between:0};
     const preview=visible(plainUser)&&!match.answer?plainStreamingText(plainUser,beforeCopies):'';
     if(match.answer){
      const roots=match.answer.mediaRoots||[match.answer.node];
      const media=roots.flatMap(root=>[...(root.matches('img,audio,video,iframe,[role="img"],canvas')?[root]:[]),...root.querySelectorAll('img,audio,video,iframe,[role="img"],canvas')]).slice(0,20).map(node=>{
       const source=node.currentSrc||node.getAttribute('src')||'';
       return {tag:node.tagName,source:source?(/^[a-z][a-z0-9+.-]*:/i.exec(source)?.[0]||'relative'):'missing',srcset:!!node.getAttribute('srcset'),lazy:!!node.getAttribute('data-src'),visible:visible(node),button:!!node.closest('button,[role="button"]'),width:node.naturalWidth||node.clientWidth||0};
      });
      const signature=JSON.stringify(media);
      if(signature!==job.mediaDiagnostic){job.mediaDiagnostic=signature;void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG media plain '+signature+'; serialized='+match.answer.text.includes('omnium-media:')});}
     }
     const busy=generating();
     // When ChatGPT's plain layout never yields a uniquely associated Copy
     // action, the exact-prompt-anchored body may still be finalized after it
     // stops generating, displays multiple new non-code response controls,
     // and remains unchanged for the full stability window.
     const result=replyBody(match.answer?.text||(!busy&&match.newCopies>=3&&preview&&preview===streamed?preview:''));
     if(result||busy||preview&&preview!==streamed)plainEvidenceAt=now;
     if(preview.length>200_000)throw Error('ChatGPT reply exceeds the document size limit. Read it in the paired tab.');
     const snapshot=result||preview;
     if(snapshot&&snapshot!==streamed){streamed=snapshot;plainStreamCaptureAt=now;void report(job,'progress',{phase:'delta',text:snapshot});}
     const detail='plainStream: '+plainStreamStatus+', new Copy: '+match.newCopies+', adjacent: '+match.adjacentRows+', readable: '+match.readable+', empty: '+match.emptyRows+', gap: '+match.gapBlocked+', tail: '+match.tailBlocked+', multiple: '+match.multipleBlocked+', scope: '+match.scopeBlocked+', editor: '+match.editableBlocked+', layout: '+match.layoutBlocked+', between: '+match.between+', generating: '+(busy?'yes':'no');
     replyStatus='Prompt identified; waiting for reply ('+detail+')…';
     // Report changed counts immediately. If multiple new Copy controls have
     // appeared and nothing is generating or readable, fail quickly once the
     // structural evidence is stable; never automatically resend.
     if(!result&&!busy&&match.newCopies>=2){
      if(detail!==unreadableSignature){unreadableSignature=detail;unreadableAt=now;}
     }else{unreadableSignature='';unreadableAt=0;}
     if(!result&&(now-plainEvidenceAt>45_000||(unreadableAt&&now-unreadableAt>=5000)))throw Error('Builder located the submitted prompt, but could not associate a new response with its Copy control ('+detail+'). Read the reply in the paired tab.');
     if(result.length>200_000)throw Error('ChatGPT reply exceeds the document size limit. Read it in the paired tab.');
     // Require a stable, action-anchored final snapshot and revalidate the prompt.
     if(result&&!busy&&(!snapshot.retryOld||result!==snapshot.retryOld)){
      if(result!==stable){stable=result;stableAt=now;}
      else if(now-stableAt>=1500){
       // Recheck the exact prompt before returning, guarding duplicate/replaced
       // prompt leaves and unrelated adjacent controls.
       const leaves=plainPromptLeaves(prompt),fresh=leaves.filter(node=>!plainBeforeNodes.has(node));
       if(snapshot.retryLeaf?leaves.at(-1)!==plainUser:(leaves.length<=beforePlain.length||fresh.at(-1)!==plainUser||leaves.at(-1)!==plainUser))throw Error('Builder found ambiguous prompt text. Read the reply in the paired tab.');
       job.completed=true;activityJob=job;publishActivityTree();active=undefined;await report(job,'complete',{text:result});return;
      }
     }else{stable='';stableAt=0;}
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
    await pause(500);
   }
   observer?.disconnect();
   if(active===job)throw Error('Builder timed out waiting for completion. Check the actual ChatGPT tab before retrying.');
  }catch(error){observer?.disconnect();clearTimeout(activitySnapshotTimer);if(activityJob===job)activityJob=undefined;fail(job,error instanceof Error?error.message:'Could not operate the ChatGPT interface.');}
 }
 // Watch only explicit native submit gestures, never drafts or unrelated input.
 // Native ChatGPT handles the actual send; confirmation still requires a new turn.
 function captureManual(event){
  if(!sync||active||!event.isTrusted||conversation()!==sync.path)return;
  if(event.type==='keydown'&&(event.key!=='Enter'||event.shiftKey||event.altKey||event.ctrlKey||event.metaKey||event.isComposing||event.repeat))return;
  const box=composer();if(!box)return;
  if(event.type==='keydown'&&!box.contains(event.target))return;
  const button=sendButton(box);
  if(!button||button.disabled||button.getAttribute('aria-disabled')==='true'||generating())return;
  if(event.type==='click'&&!button.contains(event.target))return;
  const prompt=(box instanceof HTMLTextAreaElement?box.value:textOf(box)).trim();
  if(!prompt||prompt.length>200_000)return;
  activityJob?.observer?.disconnect();const snapshot=beforeTurn(prompt),job={id:crypto.randomUUID(),binding:sync.id,prompt};
  active=job;activityJob=job;
  void report(job,'progress',{phase:'manual-start',message:'Waiting for the manually submitted ChatGPT turn…'});
  // Defer reading until the native event has been handled.
  void pause(0).then(()=>{if(active===job)return waitForReply(job,prompt,snapshot);});
 }
 function stopSync(){
  if(!sync)return;
  if(active?.binding===sync.id)active=undefined;
  if(activityJob?.binding===sync.id){activityJob.observer?.disconnect();activityJob=undefined;}
  sync=undefined;
  document.removeEventListener('click',captureManual,true);
  document.removeEventListener('keydown',captureManual,true);
 }
 const receive=(message,sender,respond)=>{
  if(sender.id!==chrome.runtime.id)return;
  if(message?.type==='omnium-page-ready'){respond({bridge:true,binding:sync?.id,path:conversation()});return;}
  if(message?.type==='omnium-sync-start'){
   if(typeof message.id!=='string'||conversation()!==message.path){respond({accepted:false,error:'Open a ChatGPT conversation tab before linking.'});return;}
   stopSync();sync={id:message.id,path:message.path};
   document.addEventListener('click',captureManual,true);document.addEventListener('keydown',captureManual,true);
   respond({accepted:true});return;
  }
  if(message?.type==='omnium-sync-navigate'){if(sync?.id===message.id&&typeof message.path==='string'&&/\/c\/[^/]+\/?$/.test(message.path))sync.path=message.path;return;}
  if(message?.type==='omnium-model-picker'){
   void (async()=>{
    const label=node=>normalized(node.innerText||node.getAttribute('aria-label')||node.textContent||'');
    const findTriggers=()=>{const exact=[...document.querySelectorAll('button,[role="button"]')].filter(node=>visible(node)&&/^select effort$/i.test(node.getAttribute('aria-label')||label(node)));if(exact.length)return exact;const box=composer(),region=box?.closest(composerRegion)||box?.closest('form');return [...(region||document).querySelectorAll('button,[role="button"]')].filter(node=>visible(node)&&/^(instant|thinking|light|medium|high|extra high|pro|auto|default|gpt[- ]|[0-9]+\.[0-9]+ (sol|astra|terra|luna))/i.test(label(node)));};
    const candidates=findTriggers(),trigger=candidates.length===1?candidates[0]:undefined;
    const names=node=>[normalized(node.getAttribute('aria-label')||''),normalized(node.textContent||''),label(node)].filter(Boolean);
    const validName=name=>/^(select model|older models|default)$/i.test(name)||/^GPT-[\w.]+(?: [\w.]+){0,4}$/i.test(name);
    const itemName=node=>names(node).find(validName)||'';
    const items=()=>[...document.querySelectorAll('button,[role="button"],[role="menuitem"],[role="menuitemradio"],[role="option"],[aria-haspopup],[tabindex],div,span')].filter(node=>visible(node)&&node!==trigger&&itemName(node)).filter((node,_,all)=>!all.some(other=>other!==node&&node.contains(other)&&itemName(other)===itemName(node)));
    const actionable=node=>node.closest('button,[role="button"],[role="menuitem"],[role="menuitemradio"],[role="option"],[aria-haspopup],[tabindex]')||node;
    const activate=async node=>{node.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerType:'mouse',button:0,buttons:1,isPrimary:true}));await pause(100);if(node.getAttribute('data-state')!=='open'&&node.getAttribute('aria-expanded')!=='true')node.click();await pause(180);};
    const power=/(\w+(?: \w+)?),\s*(\d+) of (\d+)\.\s*Use Left and Right arrow keys to adjust power/i;
    const menus=()=>[...document.querySelectorAll('[role="menu"]')].filter(visible);
    const sliders=()=>{const standard=[...document.querySelectorAll('[role="slider"],input[type="range"]')].filter(visible);if(standard.length)return standard;const nodes=menus().flatMap(menu=>[...menu.querySelectorAll('*')]).filter(node=>visible(node)&&power.test(label(node)));return [...new Set(nodes.filter(node=>!nodes.some(other=>other!==node&&node.contains(other))).map(node=>node.closest('[tabindex],button,[role="slider"]')||node))];};
    const effortTargets=()=>{const nodes=sliders();return [...new Set(nodes.flatMap(node=>{const out=[node];for(let parent=node.parentElement,i=0;parent&&i<4&&!parent.matches('[role="menu"]');parent=parent.parentElement,i++){out.push(parent);out.push(...[...parent.querySelectorAll('[tabindex],button,[role="slider"],input')].filter(visible));}return out;}))].filter(visible);};
    const effortState=()=>{const match=menus().map(label).join(' ').match(power);if(match)return {min:1,max:Number(match[3]),value:Number(match[2]),label:match[1]};const nodes=sliders();if(nodes.length!==1)return undefined;const node=nodes[0],min=Number(node.getAttribute('aria-valuemin')??node.getAttribute('min')??0),max=Number(node.getAttribute('aria-valuemax')??node.getAttribute('max')??4),value=Number(node.getAttribute('aria-valuenow')??node.value);return Number.isFinite(value)&&max>min?{min,max,value,label:node.getAttribute('aria-valuetext')||String(value)}:undefined;};
    const ensureOpen=async()=>{if(menus().some(node=>/adjust power|Select model/i.test(label(node))))return;const found=findTriggers();if(found.length!==1)throw Error('Model picker trigger ambiguous or missing: '+JSON.stringify(found.map(label)));await activate(found[0]);};
    if(message.action==='effort'){
     await ensureOpen();
     const target=Number(message.label);let state=effortState();
     if(!state||!Number.isInteger(target)||target<state.min||target>state.max)throw Error('Open the native effort slider first.');
     for(let i=0;i<20&&state.value!==target;i++){
      const nodes=effortTargets();if(!nodes.length)throw Error('Effort control unavailable');const key=target>state.value?'ArrowRight':'ArrowLeft';
      for(const node of nodes){
       if(!node.isConnected)continue;
       if(node.matches('input[type="range"]')){const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;setter?.call(node,String(target));node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));}
       else{node.focus();node.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true}));node.dispatchEvent(new KeyboardEvent('keyup',{key,code:key,bubbles:true}));}
       await pause(250);const observed=effortState();if(observed&&observed.value!==state.value)break;
       if(!observed)break;
      }
      let next;
      for(let attempt=0;attempt<15;attempt++){await pause(150);await ensureOpen();next=effortState();if(next&&next.value!==state.value)break;}
      if(!next||next.value===state.value){respond({accepted:false,current:menus().map(label).join(' ').match(/\b\d+\.\d+ (?:Sol|Astra|Terra|Luna)(?: (?:Instant|Light|Medium|High|Extra High|Pro|Thinking))?/i)?.[0],items:[...new Set(items().map(itemName))],effort:next||state,error:'Native effort change not confirmed; targets: '+JSON.stringify(nodes.map(node=>({tag:node.tagName,role:node.getAttribute('role'),tab:node.getAttribute('tabindex'),label:node.getAttribute('aria-label'),class:typeof node.className==='string'?node.className.slice(0,120):''})))});return;}state=next;
     }
    }else if(message.action==='open'){
     await ensureOpen();
    }else{
     if(message.label==='Select model')await ensureOpen();
     let matches=[...new Set(items().filter(node=>itemName(node)===message.label).map(actionable))];
     if(message.label==='Select model'){
      const explicit=menus().flatMap(menu=>[...menu.querySelectorAll('[aria-label],[title]')]).filter(node=>visible(node)&&/^select model$/i.test(node.getAttribute('aria-label')||node.getAttribute('title')||''));
      if(explicit.length)matches=[...new Set(explicit.map(actionable))];
      if(!matches.length){const headers=menus().flatMap(menu=>[...menu.querySelectorAll('button,[role="button"],[aria-haspopup],[tabindex],div,span')]).filter(node=>visible(node)&&names(node).some(name=>/^\d+\.\d+ (Sol|Astra|Terra|Luna)(?: (Instant|Light|Medium|High|Extra High|Pro|Thinking))?$/i.test(name)));matches=[...new Set(headers.map(actionable))].filter(node=>!headers.some(other=>other!==node&&node.contains(other)&&actionable(other)!==node));}
     }
     if(matches.length!==1)throw Error('Model menu item unavailable or ambiguous: '+message.label+' ('+matches.length+')');
     await activate(matches[0]);
     if(/^(select model|older models)$/i.test(message.label)&&!items().some(node=>/^GPT-/i.test(itemName(node)))){matches[0].dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));matches[0].dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'mouse'}));await pause(350);}
     if(!/^(select model|older models)$/i.test(message.label))await ensureOpen();
    }
    const choices=[...new Set(items().map(itemName))];
    if(effortState()&&!choices.includes('Select model'))choices.unshift('Select model');
    const diagnostic=[...document.querySelectorAll('[role="dialog"],[role="menu"],[data-state="open"], [role="slider"],input[type="range"]')].filter(visible).map(node=>({tag:node.tagName,role:node.getAttribute('role'),text:label(node).slice(0,250)})).slice(0,12);
    respond({accepted:true,current:menus().map(label).join(' ').match(/\b\d+\.\d+ (?:Sol|Astra|Terra|Luna)(?: (?:Instant|Light|Medium|High|Extra High|Pro|Thinking))?/i)?.[0]||undefined,items:choices,effort:effortState(),error:choices.length||effortState()?undefined:'Native picker opened; controls: '+JSON.stringify(diagnostic)+''});
   })().catch(error=>respond({accepted:false,error:error.message,items:[]}));return true;
  }
  if(message?.type==='omnium-read-aloud'){
   if(generating()){respond({accepted:false,error:'Wait for ChatGPT to finish generating.'});return;}
   const last=visibleMatches(document,copySelector).filter(node=>!node.closest('pre,code')).at(-1);
   for(let root=last?.parentElement,depth=0;root&&depth<6;root=root.parentElement,depth++){
    const controls=[...root.querySelectorAll('button,[role="button"]')].filter(visible);
    if(controls.filter(node=>node.matches(copySelector)).length!==1)break;
    const matches=controls.filter(node=>/^(read aloud|stop reading|stop read aloud)$/i.test(node.getAttribute('aria-label')||''));
    if(matches.length===1){matches[0].click();respond({accepted:true});return;}
   }
   respond({accepted:false,error:'Could not uniquely locate Read aloud on the latest ChatGPT response.'});return;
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
  if(message?.type==='omnium-sync-stop'){if(sync?.id===message.id)stopSync();return;}
  if(message?.type==='omnium-cancel'){if(active?.id===message.id)active=undefined;if(activityJob?.id===message.id){activityJob.observer?.disconnect();activityJob=undefined;}return;}
  if((message?.type==='omnium-send-start'||message?.type==='omnium-native-retry-start')){
   const attachments=message.attachments??[];
   if(active||typeof message.prompt!=='string'||(!message.prompt.trim()&&!attachments.length)||message.prompt.length>200_000||!validBuilderAttachments(attachments)){respond({accepted:false,error:'ChatGPT bridge is busy or the prompt / attachment metadata is invalid.'});return;}
   activityJob?.observer?.disconnect();activityJob=undefined;
   const job={id:message.id,prompt:message.prompt,retry:message.type==='omnium-native-retry-start',attachments:attachments.map(file=>({...file,parts:[]}))};active=job;activityJob=job;respond({accepted:true});return;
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
   const job={id:message.id};active=job;activityJob=job;respond({accepted:true});void run(job,message.prompt,attachments);
  }
 };
 chrome.runtime.onMessage.addListener(receive);
 globalThis.__omniumBuilderPageListener=receive;
})();

));
   const parentProps=parentPropsKey?parent[parentPropsKey]:null;
   const parentReactProps={};
   if(parentProps&&typeof parentProps==='object')for(const [name,value] of Object.entries(parentProps).filter(([name])=>/file|artifact|download|mime|content.type|size|filename|href|url|id|name/i.test(name)).slice(0,16))parentReactProps[name]=typeof value==='string'||typeof value==='number'?String(value).slice(0,240):typeof value;
   return {tag:node.tagName,role:node.getAttribute('role')||'',testid:node.getAttribute('data-testid')||'',aria:node.getAttribute('aria-label')||'',title:node.getAttribute('title')||'',download:node.getAttribute('download')||'',href:destination|| (href?href.slice(0,24):''),attrs,reactProps,parentReactProps,text:normalized(node.innerText||node.textContent).slice(0,180),outer:node.outerHTML.slice(0,900),parentOuter:parent?.outerHTML.slice(0,1200)||''};
  };
  const links=candidates.map(describe);
  const tables=[...root.querySelectorAll('table')].slice(0,4).map(table=>[...table.querySelectorAll('tr')].slice(0,8).map(row=>
   [...row.children].map(cell=>({tag:cell.tagName,text:normalized(cell.innerText||cell.textContent).slice(0,100),children:[...cell.querySelectorAll('a,button,[role="button"],[data-file-id],[data-testid*="file" i]')].slice(0,5).map(describe)}))
  ));
  return {candidates:links,tables};
 }
 function plainFileDiagnosticRoot(promptLeaf){
  let node=promptLeaf?.nodeType===1?promptLeaf:promptLeaf?.parentElement;
  for(let depth=0;node&&depth<32;depth++,node=node.parentElement){
   if(node.matches('html,body,main,[role="main"],nav,aside'))break;
   const candidates=[...node.querySelectorAll('a[href],button,[role="button"],div,span,[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')];
   if(candidates.some(item=>{
    const value=normalized(item.innerText||item.textContent)+' '+(item.getAttribute('aria-label')||'')+' '+(item.getAttribute('title')||'');
    return /\.(?:pdf|xlsx?|docx?|pptx?|zip)(?:\b|$)/i.test(value)||/download description/i.test(value)||item.matches('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]');
   }))return node;
  }
  return null;
 }
 function fileArtifactMarkdown(node){
  const card=node.closest('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')||
   (node.matches('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')?node:null);
  const root=card||node;
  const anchor=node.matches('a[href]')?node:root.querySelector('a[href]');
  const attr=name=>node.getAttribute(name)||card?.getAttribute(name)||root.getAttribute(name)||
   root.querySelector('['+name+']')?.getAttribute(name)||'';
  const raw=anchor?.getAttribute('href')||attr('data-download-url')||attr('data-url')||attr('data-href')||'';
  const fileId=attr('data-file-id')||attr('data-id');
  let url;
  try{
   if(raw)url=new URL(raw,location.href);
   // ChatGPT sometimes exposes the file identity on its card and keeps the
   // actual download action in an event handler rather than an anchor. The
   // authenticated backend download route is stable across page reloads.
   if((!url||url.protocol==='blob:'||url.protocol==='data:')&&fileId)
    url=new URL('/backend-api/files/'+encodeURIComponent(fileId)+'/download',location.origin);
  }catch{return '';}
  if(!url||url.protocol!=='https:')return '';
  const knownExtensions=new Set(['pdf','txt','md','csv','json','doc','docx','xls','xlsx','ppt','pptx','zip','html','xml','rtf','odt','ods','odp']);
  const cardText=String(root.innerText||root.textContent||'');
  const visibleName=node.getAttribute('download')||attr('data-file-name')||attr('data-filename')||
   node.getAttribute('title')||node.getAttribute('aria-label')||cardText.split(/\r?\n/).map(normalized).find(value=>/\.[a-z0-9]{1,12}$/i.test(value))||'';
  const fromPath=url.pathname.split('/').filter(Boolean).at(-1)||'download';
  let decodedPath=fromPath;
  try{decodedPath=decodeURIComponent(fromPath);}catch{}
  const name=String(visibleName||decodedPath).split(/[\\/]/).at(-1).replace(/[\0-\x1f\x7f]/g,'').trim().slice(0,255)||'download';
  const extension=(name.match(/\.([a-z0-9]{1,12})$/i)||[])[1]?.toLowerCase();
  const download=Boolean(card)||Boolean(fileId)||Boolean(anchor?.hasAttribute('download'))||
   node.matches('[data-testid*="download" i],[aria-label*="download" i],[title*="download" i]')||
   knownExtensions.has(extension)||url.pathname.includes('/backend-api/files/')||url.hostname==='files.oaiusercontent.com';
  if(!download)return '';
  const known={pdf:'application/pdf',txt:'text/plain',md:'text/markdown',csv:'text/csv',json:'application/json',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',doc:'application/msword',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',xls:'application/vnd.ms-excel',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',ppt:'application/vnd.ms-powerpoint',zip:'application/zip',html:'text/html',xml:'application/xml'};
  const mimeType=attr('data-mime-type')||attr('data-content-type')||attr('data-file-type')||known[extension]||'';
  const rawSize=attr('data-file-size')||attr('data-size')||attr('data-bytes');
  const size=rawSize&&/^\d+$/.test(rawSize)?Number(rawSize):undefined;
  const id=fileId||url.origin+url.pathname;
  const kind=card&&/artifact/i.test(card.getAttribute('data-testid')||'')?'artifact':'file';
  const metadata={id,name,kind,...(mimeType.includes('/')?{mimeType}:{}),...(Number.isSafeInteger(size)&&size>=0?{size}:{})};
  const marker='omnium-file:'+encodeURIComponent(JSON.stringify(metadata));
  const label=mdEscape(name).replace(/[\[\]]/g,ch=>'\\'+ch);
  return '['+label+'](<'+url.href.replace(/[<>\s]/g,ch=>encodeURIComponent(ch))+'> "'+marker+'")';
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
 function markdown(node){
  if(node.nodeType===3)return mdEscape(String(node.nodeValue??'').replace(/[\t\r\n ]+/g,' '));
  if(node.nodeType!==1)return '';
  if(node.nodeType===1&&node.matches('[data-file-id],[data-file-name],[data-testid*="file" i],[data-testid*="artifact" i]')){
   const file=fileArtifactMarkdown(node);
   if(file)return file;
  }
  if(excluded(node)){
   if(node.matches('button,[role="button"]')&&layoutVisible(node)){
    const file=fileArtifactMarkdown(node);
    if(file)return file;
    return [...node.querySelectorAll('img,audio,video')].map(markdown).filter(Boolean).join('\n\n');
   }
   return '';
  }
  if(node.matches(citationSelector)){
   const citation=citationMarkdown(node);
   if(citation)return citation;
  }
  const tag=node.tagName.toUpperCase();
  const children=()=>[...node.childNodes].map(markdown).join('');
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
    if(child.nodeType===1&&(blockTag.test(child.tagName.toUpperCase())||child.matches('.katex-display')||child.matches('math[display="block"]'))){flush();const value=markdown(child);if(value.trim())out.push(value.trim());}
    else inline+=markdown(child);
   }
   flush();return out.join('\n\n');
  };
  const wrap=marker=>{const value=children(),body=value.trim();return body?value.slice(0,value.indexOf(body))+marker+body+marker+value.slice(value.indexOf(body)+body.length):value;};
  if(/^H[1-6]$/.test(tag))return '#'.repeat(Number(tag[1]))+' '+children().trim();
  if(tag==='STRONG'||tag==='B')return wrap('**');
  if(tag==='EM'||tag==='I')return wrap('*');
  if(tag==='S'||tag==='DEL'||tag==='STRIKE')return wrap('~~');
  if(tag==='BR')return '  \n';
  if(tag==='HR')return '---';
  if(tag==='A'){
   const file=fileArtifactMarkdown(node);
   if(file)return file;
   if(node.querySelector('img,audio,video'))return children();
   const value=children(),label=value.trim(),href=node.getAttribute('href')||'';
   return /^(https?:\/\/|mailto:)/i.test(href)&&label?value.slice(0,value.indexOf(label))+'['+label+']('+href.replace(/[\s()]/g,ch=>encodeURIComponent(ch))+')'+value.slice(value.indexOf(label)+label.length):value;
  }
  if(['IMG','AUDIO','VIDEO'].includes(tag)){
   const kind=tag==='IMG'?'image':tag.toLowerCase();
   const label=node.getAttribute('alt')||node.getAttribute('aria-label')||kind;
   const source=node.currentSrc||node.getAttribute('src')||node.querySelector('source[src]')?.getAttribute('src');
   try{
    const url=new URL(source,location.href);
    if(source&&url.protocol==='https:')return '!['+mdEscape(label).replace(/[\[\]]/g,ch=>'\\'+ch)+'](<'+url.href.replace(/[<>\s]/g,ch=>encodeURIComponent(ch))+'> "omnium-media:'+kind+'")';
   }catch{}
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
     else inline+=markdown(child);
    }
    flush();
    const check=item.querySelector('input[type="checkbox"]');
    const body=(check?(check.checked||check.getAttribute('checked')!==null?'[x] ':'[ ] '):'')+parts.join('\n');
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
  if(blockTag.test(tag))return blocks();
  return children();
 }
 function childrenForCell(cell){return markdown(cell).trim().replace(/\|/g,'\\|').replace(/\n+/g,' ');}
 function contentText(node,formatted=true){
  if(node.nodeType===3)return String(node.nodeValue??'');
  if(!layoutVisible(node))return '';
  if(node.matches(chromeOnly))return formatted?markdown(node):'';
  if(formatted&&(node.matches(semanticSelector)||node.querySelector(semanticSelector)))return markdown(node);
  // Fast path: normal rendered prose. Recursion is limited to the small
  // selected response branch, and only needed to remove nested controls.
  if(visible(node)&&!node.querySelector(chromeOnly))return textOf(node);
  return [...node.childNodes].map(child=>contentText(child,formatted)).filter(t=>t.trim()).join('\n');
 }
 // During generation ChatGPT can render the assistant body before its turn
 // receives the response toolbar/author markers used by readTurns(). Capture
 // only the first visible message body after the exact correlated user turn.
 function streamingAssistantTextAfter(userRecord){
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
   const value=contentText(content).trim();
   if(value)return value;
  }
  // Alternate layouts may expose the message body only inside a turn wrapper.
  const following=visibleMatches(document,actionWrapperSelector).filter(node=>
   afterUser(node)&&turnRole(node)!=='user');
  for(const node of following){
   const content=node.matches(contentSelector)?node:node.querySelector(contentSelector);
   if(!content||content.contains(userRecord.node))continue;
   const value=contentText(content).trim();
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
   const text=earlier.map(child=>contentText(child)).filter(t=>t.trim()).join('\n\n');
   if(text)parts.unshift(text);
  }
  return parts.join('\n\n').trim();
 }

 // Some layouts put the rendered response in a shared presentation branch
 // with the prompt, then render the response's toolbar separately. Use the
 // two newly observed empty action rows as boundaries, not a whole-page read.
 function contentBetween(from,to,mediaRoots){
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
  if(branches.length>128)return;
  const parts=[];
  for(const branch of branches){
   if(branch.nodeType===1){
    if(!layoutVisible(branch))continue;
    if(branch.matches(editable)||branch.matches(copySelector)&&!branch.closest('pre,code')||visibleMatches(branch,editable).length||visibleMatches(branch,copySelector).some(node=>!node.closest('pre,code')))return;
    if(branch.matches(chromeOnly))continue;
   }
   if(mediaRoots&&branch.nodeType===1)mediaRoots.push(branch);
   const text=contentText(branch).trim();
   if(text)parts.push(text);
  }
  return parts;
 }
 function replyBody(text){return text.replace(/^ChatGPT said:[ \t]*(?:\r?\n|$)/,'').trim();}
 function adjacentReply(promptLeaf,beforeCopies){
  const candidates=[],emptyActions=[];let between=0,newCopies=0,adjacentRows=0,gapBlocked=0,tailBlocked=0,multipleBlocked=0,emptyRows=0,scopeBlocked=0,editableBlocked=0,layoutBlocked=0;
  for(const copy of visibleMatches(document,copySelector).slice(-24)){
   if(beforeCopies.has(copy)||copy.closest('pre,code,nav,aside,header,[role="dialog"],[role="menu"]')||!(promptLeaf.compareDocumentPosition(copy)&4))continue;
   newCopies++;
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
    if(visibleMatches(reply,editable).some(node=>node.contains(copy)||!(copy.compareDocumentPosition(node)&4))){editableBlocked++;break;}
    const gap=after.slice(0,after.indexOf(reply)).filter(node=>layoutVisible(node)&&contentText(node,false).trim());
    const tail=after.slice(after.indexOf(reply)+1).filter(node=>layoutVisible(node)&&!node.matches('footer,nav,aside,button')&&!visibleMatches(node,editable).length&&contentText(node,false).trim());
    // An intervening visible body is normally ambiguous. The sole exception
    // is a single copy-free content sibling directly preceding an explicitly
    // assistant-specific toolbar (e.g. response feedback or read-aloud).
    const copies=(reply.matches(copySelector)?[reply]:visibleMatches(reply,copySelector)).filter(node=>!node.closest('pre,code'));
    if(copies.length!==1||copies[0]!==copy){multipleBlocked++;break;}
    if(tail.length){tailBlocked++;break;}
    let result=precedingText(reply,copy);
    if(gap.length){
     const specific=copy.matches(assistantActionSelector)||visibleMatches(reply,assistantActionSelector).length>0;
     if(gap.length!==1||result||!specific||visibleMatches(gap[0],editable).length||visibleMatches(gap[0],copySelector).some(node=>!node.closest('pre,code'))){gapBlocked++;break;}
     result=contentText(gap[0]).trim();
    }
    adjacentRows++;
    if(result&&normalized(result)!==normalized(textOf(promptLeaf)))candidates.push({node:reply,text:result});
    else {emptyRows++;emptyActions.push(copy);}
    break;
   }
   if(!foundScope)scopeBlocked++;
  }
  // This fallback only activates in the observed two-empty-row case.
  // The first Copy must follow the exact prompt with no other text between;
  // the second must follow a single, distinct visible body.
  if(!candidates.length&&newCopies===2&&emptyActions.length===2){
   const [first,second]=emptyActions;
   const mediaRoots=[];const before=contentBetween(promptLeaf,first),body=contentBetween(first,second,mediaRoots);
   between=body?.length??0;
   if(before?.length===0&&body?.length===1&&normalized(body[0])!==normalized(textOf(promptLeaf)))candidates.push({node:second,text:body[0],mediaRoots});
  }
  return {answer:one(candidates),newCopies,adjacentRows,readable:candidates.length,gapBlocked,tailBlocked,multipleBlocked,emptyRows,scopeBlocked,editableBlocked,layoutBlocked,between};
 }
 // The response toolbar is not yet present while plain-layout text streams.
 // Anchor the preview to the unique new prompt action, and inspect only its
 // following sibling interval inside the conversation. Completion still
 // is anchored to the exact prompt row, independent of response actions.
 let plainStreamStatus='not-run',plainStreamNode=null;
 function plainStreamingText(promptLeaf,beforeCopies){
  plainStreamNode=null;plainStreamStatus='no-unique-body';
  const copies=visibleMatches(document,copySelector).filter(copy=>
   !beforeCopies.has(copy)&&!copy.closest('pre,code,nav,aside,header,[role="dialog"],[role="menu"]')&&
   Boolean(promptLeaf.compareDocumentPosition(copy)&4));
  // Some ChatGPT layouts expose several new generic Copy controls while the
  // assistant is still streaming. In that case, fall back to the first
  // visible message-body node after the exact submitted prompt, never to a
  // page-wide text scrape.
  if(copies.length!==1||contentBetween(promptLeaf,copies[0])?.length!==0){
   const fallback=streamingAssistantTextAfter({node:promptLeaf});
   if(fallback){plainStreamStatus='body-found-after-prompt; chars='+fallback.length;return replyBody(fallback);}
   return '';
  }
  const parts=[];let examined=0;
  for(let node=copies[0],depth=0;node?.parentElement&&depth<32;node=node.parentElement,depth++){
   const parent=node.parentElement;
   if(parent.matches('html,body,nav,aside,header,[role="dialog"]'))break;
   const siblings=[...parent.childNodes];
   for(const branch of siblings.slice(siblings.indexOf(node)+1)){
    if(++examined>128)return '';
    if(branch.nodeType===1){
     if(!layoutVisible(branch)||branch.matches(chromeOnly))continue;
     // Never capture the composer or anything beyond it.
     if(visibleMatches(branch,editable).length)return parts.length===1?parts[0]:'';
     if(visibleMatches(branch,copySelector).some(copy=>!copy.closest('pre,code')))return '';
    }
    const value=contentText(branch).trim();
    if(value){parts.push(value);plainStreamNode=branch.nodeType===1?branch:branch.parentElement;}
    if(parts.length>1)return '';
   }
   if(parent.matches('main,[role="main"]'))break;
  }
  const result=parts.length===1&&normalized(parts[0])!==normalized(textOf(promptLeaf))?replyBody(parts[0]):'';
  if(result)plainStreamStatus='body-found; chars='+result.length;
  return result;
 }
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const conversation=()=>location.pathname;
 const report=(job,type,data={})=>{
  const binding=job.binding;
  if(binding&&data.phase==='identified'&&!job.confirmed){job.confirmed=true;data={...data,prompt:job.prompt};}
  // Extension reloads invalidate existing content-script contexts. The
  // sendMessage call may then throw synchronously before returning a Promise.
  try{return chrome.runtime.sendMessage({id:job.id,type,...(binding?{binding}:{}),...data}).catch(()=>{});}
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
  const region=box.closest(composerRegion)||box.closest('form')||document.body;
  return region.querySelectorAll('button[aria-label*="Remove"],button[title*="Remove"]').length;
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
 const draftText=box=>box instanceof HTMLTextAreaElement?box.value:textOf(box);
 function putPrompt(box,prompt){
  box.focus();
  if(box instanceof HTMLTextAreaElement){
   const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')?.set;
   setter?.call(box,prompt);
   box.dispatchEvent(new Event('input',{bubbles:true}));
  }else{
   // Replace the entire editing host, not the current caret selection. This
   // also deliberately clears stale text for attachment-only requests.
   if(!document.execCommand('selectAll',false,null)||!document.execCommand('delete',false,null))throw Error('Could not replace the existing ChatGPT draft safely.');
   if(prompt&&!document.execCommand('insertText',false,prompt))throw Error('Could not insert text into the ChatGPT composer.');
  }
  if(box.isConnected&&draftText(box).trim()!==prompt.trim())throw Error('ChatGPT composer did not accept the complete replacement prompt. Nothing was submitted.');
 }
 // Establish the ordinary text draft before touching file input. With files
 // present, Send can be enabled even when the editor's visible text has not
 // reached ChatGPT's submit state. Never insert or repair text after upload.
 async function readyDraft(job,prompt,box,{settleMs=0,filesReady}={}){
  let stableAt,stableBox,stableButton;
  const expected=normalized(prompt);
  for(let i=0;i<60&&active===job;i++){
   if(generating())throw Error('ChatGPT started generating before the prompt could be submitted. No second message was sent.');
   const current=composer();
   if(current){
    const changed=current!==box;box=current;
    const draft=normalized(draftText(box));
    if(draft&&draft!==expected)throw Error('ChatGPT composer contains a different draft. Nothing was submitted.');
    if(changed&&!filesReady&&expected&&!draft)putPrompt(box,prompt);
    const button=sendButton(box);
    if(normalized(draftText(box))===expected&&button&&!button.disabled&&button.getAttribute('aria-disabled')!=='true'&&(!filesReady||filesReady(box))){
     if(stableBox!==box||stableButton!==button||stableAt===undefined){stableAt=Date.now();stableBox=box;stableButton=button;}
     if(Date.now()-stableAt>=settleMs)return {box,button};
    }else stableAt=undefined;
   }else stableAt=undefined;
   await pause(100);
  }
  if(active!==job)return;
  throw Error(filesReady?'ChatGPT did not retain the complete text and attachments in a stable, sendable draft. Nothing was submitted; check the paired tab.':'Prompt inserted, but no unique enabled ChatGPT Send control was found for the complete text draft. Nothing was submitted; check the paired tab.');
 }
 async function retryNative(job,prompt){
  try{
   if(generating())throw Error('ChatGPT is still generating.');
   const turns=readTurns(prompt),user=turns.filter(t=>t.role==='user').at(-1);
   const leaf=user?.node||plainPromptLeaves(prompt).at(-1);
   if(!leaf||user&&!matchesPrompt(user,prompt,[]))throw Error('Latest paired prompt does not match the document.');
   const copies=visibleMatches(document,copySelector).filter(node=>!node.closest('pre,code')&&(leaf.compareDocumentPosition(node)&4));
   const snapshot=beforeTurn(prompt);
   for(const copy of copies)snapshot.beforeCopies.delete(copy);
   const old= user?turnText(turns.filter(t=>t.role==='assistant').at(-1),'assistant'):adjacentReply(leaf,snapshot.beforeCopies).answer?.text;
   if(!old)throw Error('Could not identify the existing response to retry.');
   const last=copies.at(-1);
   let menu;
   for(let root=last?.parentElement,depth=0;root&&depth<6&&!menu;root=root.parentElement,depth++){
    const controls=[...root.querySelectorAll('button,[role="button"]')].filter(visible);
    if(controls.filter(node=>node.matches(copySelector)).length!==1)break;
    const describe=node=>({label:node.getAttribute('aria-label')||'',title:node.getAttribute('title')||'',testid:node.getAttribute('data-testid')||'',popup:node.getAttribute('aria-haspopup')||'',state:node.getAttribute('data-state')||''});
    if(controls.length>=3)void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG retry toolbar '+JSON.stringify(controls.map(describe))});
    const exact=controls.filter(node=>node!==last&&/^more actions$/i.test((node.getAttribute('aria-label')||node.getAttribute('title')||'').trim()));
    const matches=exact.length?exact:controls.filter(node=>node!==last&&/more|ellipsis|overflow/i.test(Object.values(describe(node)).join(' ')));
    if(matches.length===1&&controls.length>=3)menu=matches[0];
    await report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG retry candidates='+matches.length+'; selected='+Boolean(menu)});
   }
   if(!menu)throw Error('Could not uniquely locate the latest response More menu.');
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
    const matches=items.filter(node=>/^retry$/i.test(normalized(node.innerText||node.textContent))||/^retry$/i.test(node.getAttribute('aria-label')||''));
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
 async function run(job,prompt,attachments=[]){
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
   const isGenerating=generating();
   if(isGenerating)throw Error('ChatGPT is still generating in the paired tab. Wait for its response to finish, then retry.');
   const existingDraft=draftText(box);
   const hasDraft=Boolean(existingDraft.trim());
   const sameDraft=hasDraft&&normalized(existingDraft)===normalized(prompt);
   const snapshot=beforeTurn(prompt);
   if(sameDraft)void report(job,'progress',{message:'Found the exact prompt already in the ChatGPT composer; resuming without duplicating it…'});
   else if(hasDraft||prompt.trim()){
    void report(job,'progress',{message:hasDraft?'Replacing the existing ChatGPT draft…':'Inserting the prompt…'});
    putPrompt(box,prompt);
   }
   // A mixed request must first pass the same enabled-Send gate as a text-only
   // turn, before file selection can independently enable that control.
   let finished,filesReady;
   if(prompt.trim()){
    const textReady=await readyDraft(job,prompt,box,{settleMs:attachments.length?800:0});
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
   if(composer()!==box||generating()||normalized(draftText(box))!==normalized(prompt)||sendButton(box)!==button||button.disabled||button.getAttribute('aria-disabled')==='true'||(filesReady&&!filesReady(box)))throw Error('ChatGPT draft changed just before submission. Nothing was submitted.');
   button.click();
   void report(job,'progress',{message:'Prompt submitted; waiting for ChatGPT…',phase:'submitted'});
   await waitForReply(job,prompt,snapshot,attachments);
  }catch(error){fail(job,error instanceof Error?error.message:'Could not operate the ChatGPT interface.');}
 }
 function beforeTurn(prompt){
  const before=readTurns(prompt).filter(r=>r.role==='user'),beforeNodes=new Set(before.map(r=>r.node)),ids=new Set(before.map(r=>r.id).filter(Boolean));
  const beforePlain=before.length?[]:plainPromptLeaves(prompt),plainBeforeNodes=new Set(beforePlain);
  let beforeActivity=new Map(),activitySnapshotFailed=false;
  try{beforeActivity=new Map(publicActivityCandidates().map(({node,label})=>[node,label]));}catch{activitySnapshotFailed=true;}
  return {before,beforeNodes,ids,beforePlain,plainBeforeNodes,beforeCopies:new Set(visibleMatches(document,copySelector)),beforeActivity,activitySnapshotFailed,allowPlainFallback:before.length===0};
 }
 async function waitForReply(job,prompt,snapshot,attachments=[]){
  let observer,activitySnapshotTimer;
  try{
   const {before,beforeNodes,ids,beforePlain,plainBeforeNodes,beforeCopies,beforeActivity,allowPlainFallback}=snapshot;
   const start=Date.now();let stable='',stableAt=0,streamed='',lastProgress=0,ourUser,plainUser,plainCount=0,plainEvidenceAt=0,replyStatus='Waiting for a correlated response…',lastReplyStatus='',unreadableSignature='',unreadableAt=0;
   ourUser=snapshot.retryUser;plainUser=snapshot.retryLeaf;if(plainUser)plainEvidenceAt=Date.now();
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
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-expanded','aria-hidden','data-state','hidden','open','class','style']});job.observer=observer;
   }
   while(active===job&&Date.now()-start<20*60_000){
    if(job.binding){
     // The first native prompt creates a conversation URL asynchronously;
     // the page can observe it before the worker's tab update arrives.
     if(sync?.id===job.binding&&sync.path==='/'&&/\/c\/[^/]+\/?$/.test(conversation()))sync.path=conversation();
     if(!sync||sync.id!==job.binding||conversation()!==sync.path)throw Error('Paired ChatGPT conversation changed. Sync stopped.');
    }
    const now=Date.now();
    const messages=readTurns(prompt),users=messages.filter(r=>r.role==='user'),lastUser=users.at(-1);
    if(!ourUser&&lastUser&&!beforeNodes.has(lastUser.node)&&
     (lastUser.id?!ids.has(lastUser.id):users.length>before.length)&&matchesPrompt(lastUser,prompt,attachments)){
     ourUser=lastUser;
     void report(job,'progress',{message:'ChatGPT turn identified; waiting for reply…',phase:'identified'});
    }
    if(!ourUser&&allowPlainFallback&&messages.length===0){
     if(!plainUser||!visible(plainUser)){
      const leaves=plainPromptLeaves(prompt);plainCount=leaves.length;
      const fresh=leaves.filter(node=>!plainBeforeNodes.has(node));
      if(leaves.length>beforePlain.length&&fresh.length&&fresh.at(-1)===leaves.at(-1)){
       plainUser=fresh.at(-1);plainEvidenceAt=now;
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
      if(messages.slice(index+1).some(r=>r.role==='user'))throw Error('Another message was sent in the paired ChatGPT conversation. Result not inserted.');
      const answer=messages.slice(index+1).findLast(r=>r.role==='assistant');
      const busy=generating(),ready=!!answer&&completedCopy(answer);
      if(answer){
       const fileDiagnostics=fileDomDiagnostics(answer.content);
       void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG file-dom '+JSON.stringify(fileDiagnostics).slice(0,12000)});
       const media=[...answer.node.querySelectorAll('img,audio,video,iframe,[role="img"],canvas')].slice(0,20).map(node=>{
        const source=node.currentSrc||node.getAttribute('src')||'';
        return {tag:node.tagName,source:source?(/^[a-z][a-z0-9+.-]*:/i.exec(source)?.[0]||'relative'):'missing',srcset:!!node.getAttribute('srcset'),lazy:!!node.getAttribute('data-src'),visible:visible(node),inBody:answer.content.contains(node),button:!!node.closest('button,[role="button"]'),width:node.naturalWidth||node.clientWidth||0};
       });
       const signature=JSON.stringify(media);
       if(signature!==job.mediaDiagnostic){job.mediaDiagnostic=signature;void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG media '+signature});}
      }
      const result=ready&&!busy?turnText(answer,'assistant'):streamingAssistantTextAfter(ourUser)||(answer?turnText(answer,'assistant'):'');
      replyStatus='Waiting for reply (message: '+(answer?1:0)+', completed controls: '+(ready?1:0)+', generating: '+(busy?'yes':'no')+')…';
      if(result&&result!==streamed){streamed=result;void report(job,'progress',{phase:'delta',text:result});}
      if(result.length>200_000)throw Error('ChatGPT reply exceeds the document size limit. Read it in the paired tab.');
      // A quiet DOM and a missing Stop button are not completion evidence.
      // Require ChatGPT's response-level actions first, then retain the full
      // stability window to reject transient pauses before the toolbar appears.
      if(result&&ready&&!busy&&(!snapshot.retryOld||result!==snapshot.retryOld)){
       if(result!==stable){stable=result;stableAt=now;}
       else if(now-stableAt>=2200){job.completed=true;activityJob=job;publishActivityTree();active=undefined;await report(job,'complete',{text:result});return;}
      }else{stable='';stableAt=0;}
     }else{stable='';stableAt=0;}
    }else if(plainUser&&users.length===0){
     const fileRoot=visible(plainUser)?plainFileDiagnosticRoot(plainUser):null;
     if(fileRoot){const fileDiagnostics=JSON.stringify(fileDomDiagnostics(fileRoot));if(fileDiagnostics!==job.fileDiagnostic){job.fileDiagnostic=fileDiagnostics;void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG file-dom plain '+fileDiagnostics.slice(0,12000)});}}
     const match=visible(plainUser)?adjacentReply(plainUser,beforeCopies):{answer:undefined,newCopies:0,adjacentRows:0,readable:0,gapBlocked:0,tailBlocked:0,multipleBlocked:0,emptyRows:0,scopeBlocked:0,editableBlocked:0,layoutBlocked:0,between:0};
     const preview=visible(plainUser)&&!match.answer?plainStreamingText(plainUser,beforeCopies):'';
     if(match.answer){
      const roots=match.answer.mediaRoots||[match.answer.node];
      const media=roots.flatMap(root=>[...(root.matches('img,audio,video,iframe,[role="img"],canvas')?[root]:[]),...root.querySelectorAll('img,audio,video,iframe,[role="img"],canvas')]).slice(0,20).map(node=>{
       const source=node.currentSrc||node.getAttribute('src')||'';
       return {tag:node.tagName,source:source?(/^[a-z][a-z0-9+.-]*:/i.exec(source)?.[0]||'relative'):'missing',srcset:!!node.getAttribute('srcset'),lazy:!!node.getAttribute('data-src'),visible:visible(node),button:!!node.closest('button,[role="button"]'),width:node.naturalWidth||node.clientWidth||0};
      });
      const signature=JSON.stringify(media);
      if(signature!==job.mediaDiagnostic){job.mediaDiagnostic=signature;void report(job,'progress',{phase:'diagnostic',message:'LIVE DIAG media plain '+signature+'; serialized='+match.answer.text.includes('omnium-media:')});}
     }
     const busy=generating();
     // When ChatGPT's plain layout never yields a uniquely associated Copy
     // action, the exact-prompt-anchored body may still be finalized after it
     // stops generating, displays multiple new non-code response controls,
     // and remains unchanged for the full stability window.
     const result=replyBody(match.answer?.text||(!busy&&match.newCopies>=3&&preview&&preview===streamed?preview:''));
     if(result||busy||preview&&preview!==streamed)plainEvidenceAt=now;
     if(preview.length>200_000)throw Error('ChatGPT reply exceeds the document size limit. Read it in the paired tab.');
     const snapshot=result||preview;
     if(snapshot&&snapshot!==streamed){streamed=snapshot;plainStreamCaptureAt=now;void report(job,'progress',{phase:'delta',text:snapshot});}
     const detail='plainStream: '+plainStreamStatus+', new Copy: '+match.newCopies+', adjacent: '+match.adjacentRows+', readable: '+match.readable+', empty: '+match.emptyRows+', gap: '+match.gapBlocked+', tail: '+match.tailBlocked+', multiple: '+match.multipleBlocked+', scope: '+match.scopeBlocked+', editor: '+match.editableBlocked+', layout: '+match.layoutBlocked+', between: '+match.between+', generating: '+(busy?'yes':'no');
     replyStatus='Prompt identified; waiting for reply ('+detail+')…';
     // Report changed counts immediately. If multiple new Copy controls have
     // appeared and nothing is generating or readable, fail quickly once the
     // structural evidence is stable; never automatically resend.
     if(!result&&!busy&&match.newCopies>=2){
      if(detail!==unreadableSignature){unreadableSignature=detail;unreadableAt=now;}
     }else{unreadableSignature='';unreadableAt=0;}
     if(!result&&(now-plainEvidenceAt>45_000||(unreadableAt&&now-unreadableAt>=5000)))throw Error('Builder located the submitted prompt, but could not associate a new response with its Copy control ('+detail+'). Read the reply in the paired tab.');
     if(result.length>200_000)throw Error('ChatGPT reply exceeds the document size limit. Read it in the paired tab.');
     // Require a stable, action-anchored final snapshot and revalidate the prompt.
     if(result&&!busy&&(!snapshot.retryOld||result!==snapshot.retryOld)){
      if(result!==stable){stable=result;stableAt=now;}
      else if(now-stableAt>=1500){
       // Recheck the exact prompt before returning, guarding duplicate/replaced
       // prompt leaves and unrelated adjacent controls.
       const leaves=plainPromptLeaves(prompt),fresh=leaves.filter(node=>!plainBeforeNodes.has(node));
       if(snapshot.retryLeaf?leaves.at(-1)!==plainUser:(leaves.length<=beforePlain.length||fresh.at(-1)!==plainUser||leaves.at(-1)!==plainUser))throw Error('Builder found ambiguous prompt text. Read the reply in the paired tab.');
       job.completed=true;activityJob=job;publishActivityTree();active=undefined;await report(job,'complete',{text:result});return;
      }
     }else{stable='';stableAt=0;}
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
    await pause(500);
   }
   observer?.disconnect();
   if(active===job)throw Error('Builder timed out waiting for completion. Check the actual ChatGPT tab before retrying.');
  }catch(error){observer?.disconnect();clearTimeout(activitySnapshotTimer);if(activityJob===job)activityJob=undefined;fail(job,error instanceof Error?error.message:'Could not operate the ChatGPT interface.');}
 }
 // Watch only explicit native submit gestures, never drafts or unrelated input.
 // Native ChatGPT handles the actual send; confirmation still requires a new turn.
 function captureManual(event){
  if(!sync||active||!event.isTrusted||conversation()!==sync.path)return;
  if(event.type==='keydown'&&(event.key!=='Enter'||event.shiftKey||event.altKey||event.ctrlKey||event.metaKey||event.isComposing||event.repeat))return;
  const box=composer();if(!box)return;
  if(event.type==='keydown'&&!box.contains(event.target))return;
  const button=sendButton(box);
  if(!button||button.disabled||button.getAttribute('aria-disabled')==='true'||generating())return;
  if(event.type==='click'&&!button.contains(event.target))return;
  const prompt=(box instanceof HTMLTextAreaElement?box.value:textOf(box)).trim();
  if(!prompt||prompt.length>200_000)return;
  activityJob?.observer?.disconnect();const snapshot=beforeTurn(prompt),job={id:crypto.randomUUID(),binding:sync.id,prompt};
  active=job;activityJob=job;
  void report(job,'progress',{phase:'manual-start',message:'Waiting for the manually submitted ChatGPT turn…'});
  // Defer reading until the native event has been handled.
  void pause(0).then(()=>{if(active===job)return waitForReply(job,prompt,snapshot);});
 }
 function stopSync(){
  if(!sync)return;
  if(active?.binding===sync.id)active=undefined;
  if(activityJob?.binding===sync.id){activityJob.observer?.disconnect();activityJob=undefined;}
  sync=undefined;
  document.removeEventListener('click',captureManual,true);
  document.removeEventListener('keydown',captureManual,true);
 }
 const receive=(message,sender,respond)=>{
  if(sender.id!==chrome.runtime.id)return;
  if(message?.type==='omnium-page-ready'){respond({bridge:true,binding:sync?.id,path:conversation()});return;}
  if(message?.type==='omnium-sync-start'){
   if(typeof message.id!=='string'||conversation()!==message.path){respond({accepted:false,error:'Open a ChatGPT conversation tab before linking.'});return;}
   stopSync();sync={id:message.id,path:message.path};
   document.addEventListener('click',captureManual,true);document.addEventListener('keydown',captureManual,true);
   respond({accepted:true});return;
  }
  if(message?.type==='omnium-sync-navigate'){if(sync?.id===message.id&&typeof message.path==='string'&&/\/c\/[^/]+\/?$/.test(message.path))sync.path=message.path;return;}
  if(message?.type==='omnium-model-picker'){
   void (async()=>{
    const label=node=>normalized(node.innerText||node.getAttribute('aria-label')||node.textContent||'');
    const findTriggers=()=>{const exact=[...document.querySelectorAll('button,[role="button"]')].filter(node=>visible(node)&&/^select effort$/i.test(node.getAttribute('aria-label')||label(node)));if(exact.length)return exact;const box=composer(),region=box?.closest(composerRegion)||box?.closest('form');return [...(region||document).querySelectorAll('button,[role="button"]')].filter(node=>visible(node)&&/^(instant|thinking|light|medium|high|extra high|pro|auto|default|gpt[- ]|[0-9]+\.[0-9]+ (sol|astra|terra|luna))/i.test(label(node)));};
    const candidates=findTriggers(),trigger=candidates.length===1?candidates[0]:undefined;
    const names=node=>[normalized(node.getAttribute('aria-label')||''),normalized(node.textContent||''),label(node)].filter(Boolean);
    const validName=name=>/^(select model|older models|default)$/i.test(name)||/^GPT-[\w.]+(?: [\w.]+){0,4}$/i.test(name);
    const itemName=node=>names(node).find(validName)||'';
    const items=()=>[...document.querySelectorAll('button,[role="button"],[role="menuitem"],[role="menuitemradio"],[role="option"],[aria-haspopup],[tabindex],div,span')].filter(node=>visible(node)&&node!==trigger&&itemName(node)).filter((node,_,all)=>!all.some(other=>other!==node&&node.contains(other)&&itemName(other)===itemName(node)));
    const actionable=node=>node.closest('button,[role="button"],[role="menuitem"],[role="menuitemradio"],[role="option"],[aria-haspopup],[tabindex]')||node;
    const activate=async node=>{node.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerType:'mouse',button:0,buttons:1,isPrimary:true}));await pause(100);if(node.getAttribute('data-state')!=='open'&&node.getAttribute('aria-expanded')!=='true')node.click();await pause(180);};
    const power=/(\w+(?: \w+)?),\s*(\d+) of (\d+)\.\s*Use Left and Right arrow keys to adjust power/i;
    const menus=()=>[...document.querySelectorAll('[role="menu"]')].filter(visible);
    const sliders=()=>{const standard=[...document.querySelectorAll('[role="slider"],input[type="range"]')].filter(visible);if(standard.length)return standard;const nodes=menus().flatMap(menu=>[...menu.querySelectorAll('*')]).filter(node=>visible(node)&&power.test(label(node)));return [...new Set(nodes.filter(node=>!nodes.some(other=>other!==node&&node.contains(other))).map(node=>node.closest('[tabindex],button,[role="slider"]')||node))];};
    const effortTargets=()=>{const nodes=sliders();return [...new Set(nodes.flatMap(node=>{const out=[node];for(let parent=node.parentElement,i=0;parent&&i<4&&!parent.matches('[role="menu"]');parent=parent.parentElement,i++){out.push(parent);out.push(...[...parent.querySelectorAll('[tabindex],button,[role="slider"],input')].filter(visible));}return out;}))].filter(visible);};
    const effortState=()=>{const match=menus().map(label).join(' ').match(power);if(match)return {min:1,max:Number(match[3]),value:Number(match[2]),label:match[1]};const nodes=sliders();if(nodes.length!==1)return undefined;const node=nodes[0],min=Number(node.getAttribute('aria-valuemin')??node.getAttribute('min')??0),max=Number(node.getAttribute('aria-valuemax')??node.getAttribute('max')??4),value=Number(node.getAttribute('aria-valuenow')??node.value);return Number.isFinite(value)&&max>min?{min,max,value,label:node.getAttribute('aria-valuetext')||String(value)}:undefined;};
    const ensureOpen=async()=>{if(menus().some(node=>/adjust power|Select model/i.test(label(node))))return;const found=findTriggers();if(found.length!==1)throw Error('Model picker trigger ambiguous or missing: '+JSON.stringify(found.map(label)));await activate(found[0]);};
    if(message.action==='effort'){
     await ensureOpen();
     const target=Number(message.label);let state=effortState();
     if(!state||!Number.isInteger(target)||target<state.min||target>state.max)throw Error('Open the native effort slider first.');
     for(let i=0;i<20&&state.value!==target;i++){
      const nodes=effortTargets();if(!nodes.length)throw Error('Effort control unavailable');const key=target>state.value?'ArrowRight':'ArrowLeft';
      for(const node of nodes){
       if(!node.isConnected)continue;
       if(node.matches('input[type="range"]')){const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;setter?.call(node,String(target));node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));}
       else{node.focus();node.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true}));node.dispatchEvent(new KeyboardEvent('keyup',{key,code:key,bubbles:true}));}
       await pause(250);const observed=effortState();if(observed&&observed.value!==state.value)break;
       if(!observed)break;
      }
      let next;
      for(let attempt=0;attempt<15;attempt++){await pause(150);await ensureOpen();next=effortState();if(next&&next.value!==state.value)break;}
      if(!next||next.value===state.value){respond({accepted:false,current:menus().map(label).join(' ').match(/\b\d+\.\d+ (?:Sol|Astra|Terra|Luna)(?: (?:Instant|Light|Medium|High|Extra High|Pro|Thinking))?/i)?.[0],items:[...new Set(items().map(itemName))],effort:next||state,error:'Native effort change not confirmed; targets: '+JSON.stringify(nodes.map(node=>({tag:node.tagName,role:node.getAttribute('role'),tab:node.getAttribute('tabindex'),label:node.getAttribute('aria-label'),class:typeof node.className==='string'?node.className.slice(0,120):''})))});return;}state=next;
     }
    }else if(message.action==='open'){
     await ensureOpen();
    }else{
     if(message.label==='Select model')await ensureOpen();
     let matches=[...new Set(items().filter(node=>itemName(node)===message.label).map(actionable))];
     if(message.label==='Select model'){
      const explicit=menus().flatMap(menu=>[...menu.querySelectorAll('[aria-label],[title]')]).filter(node=>visible(node)&&/^select model$/i.test(node.getAttribute('aria-label')||node.getAttribute('title')||''));
      if(explicit.length)matches=[...new Set(explicit.map(actionable))];
      if(!matches.length){const headers=menus().flatMap(menu=>[...menu.querySelectorAll('button,[role="button"],[aria-haspopup],[tabindex],div,span')]).filter(node=>visible(node)&&names(node).some(name=>/^\d+\.\d+ (Sol|Astra|Terra|Luna)(?: (Instant|Light|Medium|High|Extra High|Pro|Thinking))?$/i.test(name)));matches=[...new Set(headers.map(actionable))].filter(node=>!headers.some(other=>other!==node&&node.contains(other)&&actionable(other)!==node));}
     }
     if(matches.length!==1)throw Error('Model menu item unavailable or ambiguous: '+message.label+' ('+matches.length+')');
     await activate(matches[0]);
     if(/^(select model|older models)$/i.test(message.label)&&!items().some(node=>/^GPT-/i.test(itemName(node)))){matches[0].dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));matches[0].dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'mouse'}));await pause(350);}
     if(!/^(select model|older models)$/i.test(message.label))await ensureOpen();
    }
    const choices=[...new Set(items().map(itemName))];
    if(effortState()&&!choices.includes('Select model'))choices.unshift('Select model');
    const diagnostic=[...document.querySelectorAll('[role="dialog"],[role="menu"],[data-state="open"], [role="slider"],input[type="range"]')].filter(visible).map(node=>({tag:node.tagName,role:node.getAttribute('role'),text:label(node).slice(0,250)})).slice(0,12);
    respond({accepted:true,current:menus().map(label).join(' ').match(/\b\d+\.\d+ (?:Sol|Astra|Terra|Luna)(?: (?:Instant|Light|Medium|High|Extra High|Pro|Thinking))?/i)?.[0]||undefined,items:choices,effort:effortState(),error:choices.length||effortState()?undefined:'Native picker opened; controls: '+JSON.stringify(diagnostic)+''});
   })().catch(error=>respond({accepted:false,error:error.message,items:[]}));return true;
  }
  if(message?.type==='omnium-read-aloud'){
   if(generating()){respond({accepted:false,error:'Wait for ChatGPT to finish generating.'});return;}
   const last=visibleMatches(document,copySelector).filter(node=>!node.closest('pre,code')).at(-1);
   for(let root=last?.parentElement,depth=0;root&&depth<6;root=root.parentElement,depth++){
    const controls=[...root.querySelectorAll('button,[role="button"]')].filter(visible);
    if(controls.filter(node=>node.matches(copySelector)).length!==1)break;
    const matches=controls.filter(node=>/^(read aloud|stop reading|stop read aloud)$/i.test(node.getAttribute('aria-label')||''));
    if(matches.length===1){matches[0].click();respond({accepted:true});return;}
   }
   respond({accepted:false,error:'Could not uniquely locate Read aloud on the latest ChatGPT response.'});return;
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
  if(message?.type==='omnium-sync-stop'){if(sync?.id===message.id)stopSync();return;}
  if(message?.type==='omnium-cancel'){if(active?.id===message.id)active=undefined;if(activityJob?.id===message.id){activityJob.observer?.disconnect();activityJob=undefined;}return;}
  if((message?.type==='omnium-send-start'||message?.type==='omnium-native-retry-start')){
   const attachments=message.attachments??[];
   if(active||typeof message.prompt!=='string'||(!message.prompt.trim()&&!attachments.length)||message.prompt.length>200_000||!validBuilderAttachments(attachments)){respond({accepted:false,error:'ChatGPT bridge is busy or the prompt / attachment metadata is invalid.'});return;}
   activityJob?.observer?.disconnect();activityJob=undefined;
   const job={id:message.id,prompt:message.prompt,retry:message.type==='omnium-native-retry-start',attachments:attachments.map(file=>({...file,parts:[]}))};active=job;activityJob=job;respond({accepted:true});return;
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
   const job={id:message.id};active=job;activityJob=job;respond({accepted:true});void run(job,message.prompt,attachments);
  }
 };
 chrome.runtime.onMessage.addListener(receive);
 globalThis.__omniumBuilderPageListener=receive;
})();

