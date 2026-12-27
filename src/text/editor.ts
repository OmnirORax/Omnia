import {documentChat} from './documentChat.ts';
import {connectedChat,prepareConnectedChat,toggleConnectedSource,consolidateConnectedChat,readEditProposals,applyEditProposal,proposalRange,textPatch,contextSelection,setContextSelection,connectedCacheSettings,setConnectedCacheTtl,EDIT_INSTRUCTION,type CacheTtl,type ContextRange,type SourceCoverage,type LinkedMessage} from './connectedChat.ts';
import type {createConnectedChatSession,ReviewItem,LinkedFocus} from './connectedChatSession.ts';
import {documentAiReview,setReviewSpans,type ReviewSpan} from './documentAiReview.ts';
import {documentContextSelection,setContextMarks} from './documentContextSelection.ts';
import {ruleAuto} from '../scene/autoColors.ts';
import {documentPalette,showDocumentPalette,setDocumentPalette,setDocumentInkTypography,createDocumentPalettePaint,useDocumentGpuGlow} from './palettePresentation.ts';
import {createDocumentPaintSession} from './paintSession.ts';
import {documentFontPixels,paintColor,type ResolvedPaint} from '../properties/visual.ts';
import {documentHistoryBindings} from './historyBindings.ts';
import {documentListLayout} from './listLayout.ts';
import {documentWordCounter} from './wordCount.ts';
import {documentFoldBindings} from './folding.ts';
import {compactDocumentPaste} from './clipboard.ts';
import {travelGlobalHistory} from '../core/universalHistory';
import {registerContextActions} from '../ui/contextActions';
import {shortcuts,shortcutBinding} from '../ui/shortcuts';
import {documentBindings,remapDocumentBindings} from './shortcutBindings';
import {documentBrackets} from './brackets.ts';
import {lexiconAnnotations,workspaceLexicon,refreshLexicon} from './lexicon.ts';
import { EditorState, Transaction, Prec, Compartment, type StateCommand } from '@codemirror/state';
import { EditorView, drawSelection, keymap, scrollPastEnd } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownKeymap } from '@codemirror/lang-markdown';
import { Strikethrough, Table, TaskList } from '@lezer/markdown';
import { HighlightStyle, syntaxHighlighting, codeFolding, foldedRanges, unfoldEffect } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { closeSearchPanel, getSearchQuery, openSearchPanel, search, searchKeymap, SearchQuery, setSearchQuery } from '@codemirror/search';
import {brightHex} from '../composer/runtime/appearance/resolve.ts';
import {textGlowShadow} from '../properties/textGlow.ts';
import { readPaint } from '../core/appearance.ts';
import { setDOMTextPaint } from '../ui/appearance.ts';
import { documentBoldScale,documentBoldStroke } from '../properties/embolden.ts';
import { isImportedFont } from '../properties/importedFont.ts';
import { panel ,placeDocumentPanel} from '../ui/panel.ts';
import { TEXT_CLIPBOARD } from './dom.ts';
import { normalizeText, plainNodeText, validateNodeText, type NodeText, type TextPart } from './model.ts';
import type { Origin, World } from '../core/model.ts';
import { inherited } from '../core/lattice.ts';
import { locate } from '../core/model.ts';
import { fromSource, glyphField, glyphHistory, sliceSource, sourceTransaction, sourceRefreshSpec, toSource, type Edit } from './source.ts';
import { capitalizeSentence, uppercaseSelection, codeBlock, deleteLines, heading, list, moveLines, singleCursor, wrap } from './commands.ts';
import { documentMouseSelection } from './mouse.ts';
import {createGlyphPresentation} from '../omnic/presentation.ts';
import { documentPresentation,documentTablePresentation,refreshDocumentGlyphs } from './presentation.ts';
import { documentSearchPattern,firstDocumentMatch } from './worldSearch.ts';

export function editDocument(origin: Origin, read: () => World, commit: (text: NodeText) => void, feedback: (message: string) => void, closed?: () => void,workspace?:{change:(edit:(world:World)=>void)=>void;session:ReturnType<typeof createConnectedChatSession>;open:(origin:Origin,focus?:LinkedFocus)=>void;highlight:(origins:Origin[])=>void;canReview:(node:string)=>boolean;add:(after:number)=>void}) {
  const current = locate(read(), origin); if (!current) return;
  let releaseActions:(()=>void)|undefined,releaseReviews:(()=>void)|undefined;
  let releaseShortcuts:(()=>void)|undefined,releasePalette:(()=>void)|undefined;
  let syncing=false,failed = false, editor: EditorView | undefined;
  let streaming=false,chatAbort:AbortController|undefined,connectionAbort:AbortController|undefined,diagnosticsAbort:AbortController|undefined;
  const actual = inherited(current, read()), source = toSource(actual.text ?? { version: 1, content: [] });
  const view = panel(actual.label || 'Document', () => {
    if (failed) { save(); if (failed && !confirm('These document changes could not be saved. Close and discard them?')) return false; }
    chatAbort?.abort();connectionAbort?.abort();diagnosticsAbort?.abort();releaseActions?.();releaseReviews?.();releaseShortcuts?.();releasePalette?.();editor?.destroy(); closed?.();
  },'default','edge');
  view.root.classList.add('node-document-panel');
  requestAnimationFrame(()=>placeDocumentPanel(view.root));
  function save() {
    if (!editor||syncing||streaming) return;
    try {
      const text = fromSource(sliceSource(editor.state));syncing=true;try{commit(text);failed=false;}finally{syncing=false;}
    } catch (error) { failed = true; feedback(error instanceof Error ? error.message : String(error)); }
  }
  const host = document.createElement('div');host.className = 'document-content';view.body.append(host);const palettePaint=createDocumentPalettePaint(view.root,true,host);releasePalette=palettePaint.dispose;
  host.addEventListener('keydown',event => {event.stopPropagation();});
  host.addEventListener('keydown',event=>{if(event.key==='Escape'&&event.repeat){event.preventDefault();event.stopImmediatePropagation();}},true);
  const run = (command: StateCommand) => { if (editor) { command(editor); editor.focus(); } };
  let headingMenu: HTMLElement | undefined;
  const chooseHeading = () => {
    headingMenu?.remove(); headingMenu = document.createElement('div'); headingMenu.className = 'document-tools';
    for (let level = 0; level <= 6; level++) { const b = document.createElement('button'); b.textContent = level ? `H${level}` : '¶'; b.onclick = () => { run(heading(level)); headingMenu?.remove(); headingMenu = undefined; }; headingMenu.append(b); }
    host.before(headingMenu); return true;
  };
  let fontSizeOffset = 0;
  const font = (delta: number) => () => { const paint=readPaint(read(),'nodeText',origin); fontSizeOffset=documentFontPixels(paint,documentFontPixels(paint,fontSizeOffset)-documentFontPixels(paint)+delta)-documentFontPixels(paint); applyDocumentPaint(paint); return true; };
  const regex = () => {
    if (!editor) return false;
    const q = getSearchQuery(editor.state); editor.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search:q.search,replace:q.replace,caseSensitive:q.caseSensitive,regexp:true })) });
    return openSearchPanel(editor);
  };
  const copy = (event: ClipboardEvent, cut: boolean) => {
    if (!editor || !event.clipboardData) return false;
    const parts: TextPart[] = []; let ranges: {from:number;to:number}[] = editor.state.selection.ranges.filter(r => !r.empty);
    if (!ranges.length) { const seen = new Set<number>(); ranges = editor.state.selection.ranges.flatMap(r => { const line = editor!.state.doc.lineAt(r.head); if (seen.has(line.number)) return []; seen.add(line.number); return [{from:line.from,to:Math.min(editor!.state.doc.length,line.to+1)}]; }); }
    for (const range of ranges) { if (parts.length && !String(parts.at(-1)).endsWith('\n')) parts.push('\n'); parts.push(...fromSource(sliceSource(editor.state, range.from, range.to)).content); }
    const text = normalizeText(parts); event.clipboardData.setData(TEXT_CLIPBOARD, JSON.stringify(text)); const labels=new Map(read().nodes.map(node=>[JSON.stringify(node.origin),node.label]));event.clipboardData.setData('text/plain', plainNodeText(text,id=>labels.get(id))); event.preventDefault();
    if (cut) editor.dispatch(sourceTransaction(editor.state, ranges.map(r => ({ from:r.from,to:r.to,insert:toSource({version:1,content:[]}) }))));
    return true;
  };
  const chat=documentChat(origin);let chatting=false;
  const localChat=import.meta.env.DEV&&['127.0.0.1','localhost','[::1]'].includes(location.hostname);
  const composer=document.createElement('div');composer.className='document-tools document-chat-composer';
  const input=document.createElement('textarea');input.rows=2;input.placeholder='Message ChatGPT';input.setAttribute('aria-label','Message ChatGPT');
  const send=document.createElement('button');send.type='button';
  const controls=document.createElement('div');controls.className='document-tools document-chat-controls';
  const account=document.createElement('select'),model=document.createElement('select'),effort=document.createElement('select');
  account.setAttribute('aria-label','ChatGPT account');model.setAttribute('aria-label','ChatGPT model');effort.setAttribute('aria-label','Thinking effort');
  const makeButton=(label:string)=>{const button=document.createElement('button');button.type='button';button.textContent=label;return button;};
  const icons:Record<string,string[]>={
    Regenerate:['M20 7v5h-5','M4 17v-5h5','M5.5 9A7 7 0 0 1 18 6l2 3','M4 15l2 3a7 7 0 0 0 12.5-3'],
    Send:['M12 20V4','m5 11 7-7 7 7'],
    Stop:['M6 6h12v12H6z'],
    Attach:['M21 11.5l-8.5 8.5a5 5 0 0 1-7-7L15 3.5a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8'],
    Account:['M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8','M4 21a8 8 0 0 1 16 0']
  };
  function setIcon(button:HTMLButtonElement,label:string){
    if(button.getAttribute('aria-label')===label&&button.firstElementChild?.tagName.toLowerCase()==='svg')return;
    button.title=label;button.setAttribute('aria-label',label);button.classList.add('document-chat-icon');
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    for(const d of icons[label]??[]){const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',d);svg.append(path);}
    button.replaceChildren(svg);
  }
  const connect=makeButton('Refresh'),add=makeButton('Add account'),reconnect=makeButton('Reconnect'),remove=makeButton('Remove');
  const accountToggle=makeButton('Account'),accountPanel=document.createElement('div');
  accountPanel.className='document-chat-account';accountPanel.hidden=true;
  setIcon(accountToggle,'Account');accountToggle.setAttribute('aria-expanded','false');
  accountToggle.onclick=()=>{accountPanel.hidden=!accountPanel.hidden;accountToggle.setAttribute('aria-expanded',String(!accountPanel.hidden));};
  const apiToggle=makeButton('Add API key'),apiKey=document.createElement('input'),saveApi=makeButton('Save key');
  apiKey.type='password';apiKey.placeholder='OpenAI API key';apiKey.setAttribute('aria-label','OpenAI API key');apiKey.autocomplete='off';apiKey.hidden=saveApi.hidden=true;
  apiToggle.onclick=()=>{apiKey.hidden=saveApi.hidden=!apiKey.hidden;if(!apiKey.hidden)apiKey.focus();else apiKey.value='';};
  accountPanel.append(connect,account,add,reconnect,remove,apiToggle,apiKey,saveApi);
  const outputLimit=document.createElement('input');outputLimit.type='number';outputLimit.min='16';outputLimit.max='128000';outputLimit.step='1';outputLimit.placeholder='Output limit';outputLimit.setAttribute('aria-label','API maximum output tokens including reasoning');outputLimit.title='API maximum generated tokens (including reasoning); blank uses provider default';outputLimit.hidden=true;outputLimit.style.width='8em';
  setIcon(send,'Send');
  const options=(select:HTMLSelectElement,items:{value:string;label:string}[])=>select.replaceChildren(...items.map(item=>new Option(item.label,item.value)));
  let models:Awaited<ReturnType<typeof chat.models>>=[],accounts:Awaited<ReturnType<typeof chat.accounts>>['accounts']=[],loading=false;
  const selectedAccount=()=>accounts.find(a=>String(a.index)===account.value);
  const supportsManualCache=()=>selectedAccount()?.provider==='api'&&models.some(m=>m.slug===model.value&&m.cacheBreakpoints===true);
  let cacheModeChoice:'auto'|'marked'|'off'|undefined;
  function updateControls(){
    const busy=chatting||loading;
    account.disabled=model.disabled=effort.disabled=connect.disabled=busy;
    regenerate.disabled=busy||!selectedAccount()?.connected||!model.value;
    add.disabled=busy&&!connectionAbort;add.textContent=connectionAbort?'Cancel':'Add account';
    remove.disabled=busy||!selectedAccount();reconnect.disabled=remove.disabled||selectedAccount()?.provider==='api';
    apiToggle.disabled=apiKey.disabled=saveApi.disabled=busy;outputLimit.hidden=selectedAccount()?.provider!=='api';outputLimit.disabled=busy;billingLabel.textContent=selectedAccount()?(selectedAccount()?.provider==='api'?'Paid API':'Subscription'):'';
    usageButton.title=selectedAccount()?.provider==='api'?'Open official API usage and spending':'Open official ChatGPT allowance and usage';
    send.disabled=loading||(!chatting&&!model.value);
    const cacheAvailable=supportsManualCache();cacheModeSelect.disabled=busy;
    if(cacheModeSelect.hidden===cacheAvailable){cacheModeSelect.hidden=!cacheAvailable;if(!chatPanel.hidden)renderLinked();}
    diagnosticRun.disabled=!diagnosticsAbort&&(busy||!selectedAccount()?.connected||!model.value);
    diagnosticScenario.disabled=busy;
    setIcon(send,chatting?'Stop':'Send');
  }
  function selectModel(preferred=''){
    const selected=models.find(m=>m.slug===model.value);
    options(effort,[{value:'',label:'Provider default'},...(selected?.efforts??[]).map(value=>({value,label:({none:'No reasoning',low:'Light',medium:'Medium',high:'High',xhigh:'Extra High',max:'Maximum'} as Record<string,string>)[value]??value}))]);
    if(selected?.efforts.includes(preferred))effort.value=preferred;
  }
  function clearModels(){models=[];options(model,[]);selectModel();}
  async function loadModels(preferredModel='',preferredEffort=''){
    clearModels();
    if(!selectedAccount()?.connected)return;
    models=await chat.models(Number(account.value));
    if(!view.root.isConnected)return;
    options(model,models.map(m=>({value:m.slug,label:m.name})));
    if(models.some(m=>m.slug===preferredModel))model.value=preferredModel;
    selectModel(model.value===preferredModel?preferredEffort:'');
  }
  async function persistSelection(){
    if(model.value&&selectedAccount()?.connected)await chat.selection(Number(account.value),model.value,effort.value);
  }
  function showAccounts(data:Awaited<ReturnType<typeof chat.accounts>>,preferred?:number){
    accounts=data.accounts;
    options(account,[{value:'',label:'Select account'},...accounts.map(a=>({value:String(a.index),label:(a.provider==='api'?'Paid API · ':'Subscription · ')+a.name+(a.connected?'':' (sign in required)')}))]);
    const next=preferred??data.selection?.account??accounts.find(a=>a.connected&&a.provider!=='api')?.index??accounts.find(a=>a.provider!=='api')?.index;
    if(next!==undefined&&accounts.some(a=>a.index===next))account.value=String(next);
    return data.selection?.account===Number(account.value)&&account.value?data.selection:null;
  }
  async function configure(reload:boolean){
    if(loading||chatting)return;
    loading=true;updateControls();
    try{
      const data=await chat.accounts();
      if(!view.root.isConnected)return;
      const previous=account.value,preferred=showAccounts(data,reload?undefined:previous?Number(previous):undefined);
      if(!reload&&!previous)account.value='';
      await loadModels(preferred?.model,preferred?.effort);
      if(!view.root.isConnected)return;
      if(!reload)await persistSelection();
    }catch(error){clearModels();if(view.root.isConnected)feedback(error instanceof Error?error.message:String(error));}
    finally{loading=false;updateControls();}
  }
  async function manage(action:'add'|'reconnect'|'remove'){
    if(loading||chatting)return;
    const selected=selectedAccount();
    if(action!=='add'&&!selected)return;
    if(action==='remove'&&!confirm('Remove this ChatGPT connection from Omnia?'))return;
    const controller=new AbortController();
    if(action!=='remove')connectionAbort=controller;
    loading=true;updateControls();
    try{
      if(action!=='remove')feedback('Complete ChatGPT sign-in in your browser.');
      const data=await chat.connection(action,selected?.index??0,controller.signal);
      if(!view.root.isConnected)return;
      const preferred=showAccounts(data,data.selected);
      await loadModels(preferred?.model,preferred?.effort);
      await persistSelection();
      if(action==='remove')feedback(selected?.provider==='api'?'API key removed locally. Revoke it in OpenAI settings if needed.':data.revoked?'ChatGPT connection removed.':'Connection removed locally; remote revocation not confirmed.');
      else feedback(selectedAccount()?.connected?'ChatGPT connected.':'Sign in again and approve ChatGPT plan usage.');
    }catch(error){if(view.root.isConnected)feedback(controller.signal.aborted?'ChatGPT sign-in cancelled.':error instanceof Error?error.message:String(error));}
    finally{connectionAbort=undefined;loading=false;updateControls();}
  }
  async function remember(){
    if(loading||chatting)return;
    loading=true;updateControls();
    try{await persistSelection();}catch(error){if(view.root.isConnected)feedback(error instanceof Error?error.message:String(error));}
    finally{loading=false;updateControls();}
  }
  async function addApi(){
    if(loading||chatting)return;
    const key=apiKey.value.trim();if(!key)return;
    apiKey.value='';
    const controller=new AbortController();connectionAbort=controller;
    loading=true;updateControls();
    try{
      const data=await chat.addApi(key,controller.signal);
      if(!view.root.isConnected)return;
      showAccounts(data,data.selected);await loadModels();await persistSelection();
      apiKey.hidden=saveApi.hidden=true;feedback('Paid OpenAI API account connected.');
    }catch(error){if(view.root.isConnected)feedback(error instanceof Error?error.message:String(error));}
    finally{connectionAbort=undefined;loading=false;updateControls();}
  }
  saveApi.onclick=()=>{void addApi();};
  apiKey.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();void addApi();}});
  connect.onclick=()=>{void configure(true);};
  add.onclick=()=>{if(connectionAbort){connectionAbort.abort();return;}void manage('add');};
  reconnect.onclick=()=>{void manage('reconnect');};
  remove.onclick=()=>{void manage('remove');};
  account.onchange=()=>{void configure(false);};
  model.onchange=()=>{selectModel();void remember();};
  effort.onchange=()=>{void remember();};
  const diagnosticPanel=document.createElement('details'),diagnosticTitle=document.createElement('summary');
  diagnosticTitle.textContent='Cache diagnostics';
  const diagnosticScenario=document.createElement('select'),diagnosticRun=makeButton('Run'),diagnosticResult=document.createElement('div');
  diagnosticScenario.setAttribute('aria-label','Cache diagnostic scenario');
  diagnosticResult.setAttribute('aria-live','polite');
  options(diagnosticScenario,[{value:'repeat',label:'Repeat context'},{value:'delta',label:'Append Delta'},{value:'snapshot',label:'Change snapshot'},{value:'effort',label:'Change effort'},{value:'breakpoint',label:'Explicit breakpoint'}]);
  diagnosticPanel.append(diagnosticTitle,diagnosticScenario,diagnosticRun,diagnosticResult);accountPanel.append(diagnosticPanel);
  diagnosticRun.onclick=async()=>{
    if(diagnosticsAbort){diagnosticsAbort.abort();return;}
    const selected=selectedAccount();
    if(loading||chatting||!selected?.connected||!model.value)return;
    const api=selected.provider==='api';
    if(api&&!confirm('Send up to two paid API requests using synthetic text?'))return;
    const controller=new AbortController();diagnosticsAbort=controller;loading=true;
    diagnosticRun.textContent='Cancel';diagnosticResult.textContent='Running…';updateControls();
    try{
      const data=await chat.cacheDiagnostics(selected.index,model.value,effort.value||undefined,diagnosticScenario.value,api?'api':'subscription',api,controller.signal);
      if(data.unsupported){diagnosticResult.textContent=data.unsupported;return;}
      diagnosticResult.replaceChildren(...data.rows.map(row=>{
        const line=document.createElement('div');
        line.textContent=row.label+(row.effort?' ('+row.effort+')':'')+' · '+row.status+' · '+row.ms+' ms · '+(row.cached??'—')+' cached · '+(row.fresh??'—')+' fresh'+(api?' · '+(row.cost===undefined?'cost unavailable':'est. ('Regenerate');setIcon(regenerate,'Regenerate');
  function visibleMessages(source:string){
    const markers=[...source.matchAll(/^\*\*(You|ChatGPT)\*\*[ \t]*$/gm)];
    const result:{role:string;content:string;from:number}[]=[];
    const add=(role:string,from:number,start:number,end:number)=>{
      const content=source.slice(start,end).trim();
      if(content)result.push({role,content,from});
    };
    add('user',0,0,markers[0]?.index??source.length);
    markers.forEach((m,i)=>add(m[1]==='You'?'user':'assistant',m.index!,m.index!+m[0].length,markers[i+1]?.index??source.length));
    return result;
  }
  regenerate.onclick=()=>{
    if(!editor||chatting||loading)return;
    const messages=visibleMessages(editor.state.doc.toString());
    const cursor=editor.state.selection.main.head;
    let p=messages.length-1;while(p>=0&&messages[p].from>cursor)p--;
    while(p>=0&&messages[p].role!=='user')p--;
    if(p<0){feedback('Place the cursor in a conversation message to regenerate.');return;}
    if(p+2<messages.length&&!confirm('Regenerate from this message and replace all subsequent conversation text?'))return;
    void sendChat(messages[p].content,p);
  };
  const contextButton=makeButton('Context');contextButton.disabled=true;
  const usageButton=makeButton('Usage');usageButton.title='Open official ChatGPT allowance and usage';usageButton.onclick=()=>window.open(selectedAccount()?.provider==='api'?'https://platform.openai.com/usage':'https://chatgpt.com/settings/usage','_blank','noopener,noreferrer');
  let contextAnchor:number|undefined,contextSource:string|undefined;
  contextButton.onclick=()=>{if(!editor||contextAnchor===undefined||contextSource===undefined)return;const current=editor.state.doc.toString();if(!current.startsWith(contextSource)){feedback('Document changed. Send another message to refresh context.');return;}editor.dispatch({selection:{anchor:Math.min(contextAnchor,current.length)},scrollIntoView:true});editor.focus();};
  const usageDetail=document.createElement('span');usageDetail.className='document-chat-usage';usageDetail.textContent='Request usage unavailable';
  const billingLabel=document.createElement('span');billingLabel.className='document-chat-usage';
  const cacheModeSelect=document.createElement('select');cacheModeSelect.setAttribute('aria-label','Prompt cache mode');cacheModeSelect.title='Auto uses the provider default. Marked caches only marked source prefixes. Off requests no prompt caching. Mode overrides apply while this document is open; source lifetimes are saved.';cacheModeSelect.hidden=true;
  options(cacheModeSelect,[{value:'auto',label:'Cache auto'},{value:'marked',label:'Cache marked'},{value:'off',label:'Cache off'}]);
  cacheModeSelect.onchange=()=>{cacheModeChoice=cacheModeSelect.value as 'auto'|'marked'|'off';renderLinked();};
  controls.append(accountToggle,billingLabel,model,effort,outputLimit,cacheModeSelect,regenerate,contextButton,usageButton,usageDetail,accountPanel);
  const linkedControls=document.createElement('div');linkedControls.className='document-tools document-chat-controls document-chat-linked';linkedControls.hidden=true;
  const reviews=document.createElement('div');reviews.className='document-chat-attachments document-chat-reviews';reviews.hidden=true;
  const contextTools=document.createElement('div');contextTools.className='document-tools document-chat-controls document-context-tools';contextTools.hidden=true;view.body.append(contextTools);
  let contextOwner:Origin|undefined,excludeContext=false;
  function paintContext(){
    if(!editor)return;
    let ranges:ContextRange[]=[];
    if(contextOwner&&workspace)try{ranges=contextSelection(read(),contextOwner,origin)??[];}catch(error){feedback(error instanceof Error?error.message:String(error));}
    editor.dispatch({effects:setContextMarks.of(ranges),annotations:Transaction.addToHistory.of(false)});
  }
  function renderContextTools(){
    contextTools.hidden=!contextOwner||!workspace;
    if(!contextOwner||!workspace)return;
    const owner=contextOwner,add=makeButton('Include'),remove=makeButton('Exclude'),whole=makeButton('Whole document'),reset=makeButton('Clear'),done=makeButton('Done');
    add.disabled=!excludeContext;remove.disabled=excludeContext;
    add.onclick=()=>{excludeContext=false;renderContextTools();editor?.focus();};
    remove.onclick=()=>{excludeContext=true;renderContextTools();editor?.focus();};
    function replaceSelection(ranges:ContextRange[]|undefined){
      try{workspace!.change(world=>setContextSelection(world,owner,origin,ranges));paintContext();}
      catch(error){feedback(error instanceof Error?error.message:String(error));}
    }
    whole.onclick=()=>{replaceSelection(undefined);};
    reset.onclick=()=>{replaceSelection([]);};
    done.onclick=()=>{contextOwner=undefined;contextTools.hidden=true;editor?.dispatch({effects:setContextMarks.of([]),annotations:Transaction.addToHistory.of(false)});};
    contextTools.replaceChildren(add,remove,whole,reset,done);
  }
  function captureContext(){
    if(!contextOwner||!workspace||!editor)return;
    const owner=contextOwner,selected=editor.state.selection.ranges.filter(r=>!r.empty).map(r=>({from:r.from,to:r.to}));
    if(!selected.length)return;
    if(editor.state.field(glyphField).length){feedback('Passage selection currently requires a document without glyphs.');return;}
    try{
      const current=contextSelection(read(),owner,origin);
      let ranges:ContextRange[]=current??[];
      if(excludeContext){
        if(!current){feedback('Choose Include passages first, or select the whole document.');return;}
        for(const cut of selected)ranges=ranges.flatMap(r=>r.to<=cut.from||r.from>=cut.to?[r]:[
          ...(r.from<cut.from?[{from:r.from,to:cut.from}]:[]),...(r.to>cut.to?[{from:cut.to,to:r.to}]:[])]);
      }else ranges=[...ranges,...selected];
      workspace.change(world=>setContextSelection(world,owner,origin,ranges));
      editor.dispatch({selection:{anchor:selected.at(-1)!.to},annotations:Transaction.addToHistory.of(false)});paintContext();
    }catch(error){feedback(error instanceof Error?error.message:String(error));}
  }
  host.addEventListener('pointerup',()=>queueMicrotask(captureContext));
  host.addEventListener('keyup',event=>{if(event.key==='Shift'||(!event.shiftKey&&(event.key.startsWith('Arrow')||event.key.toLowerCase()==='a')))queueMicrotask(captureContext);});
  const sourceReviews=document.createElement('div');sourceReviews.className='document-chat-attachments document-chat-reviews';sourceReviews.hidden=true;
  view.body.append(sourceReviews);
  let sourceItems:ReviewItem[]=[],reviewRelations:World['relationships']|undefined,reviewQueued=false,preferredReview:number|undefined;
  let previousRelations:World['relationships']|undefined;
  function changeLinked(edit:(world:World)=>void){
    try{workspace?.change(edit);renderLinked();}catch(error){feedback(error instanceof Error?error.message:String(error));}
  }
  let lastCacheUsage='Cache reuse: not measured';
  function renderLinked(){
    previousRelations=read().relationships;
    const linked=connectedChat(read(),origin);
    linkedControls.hidden=!linked||!workspace;
    const cacheAvailable=supportsManualCache();
    let cacheSettings=new Map<string,CacheTtl>();
    if(linked&&cacheAvailable)try{cacheSettings=connectedCacheSettings(read(),origin);}catch{/* Invalid Delta data will be reported on send. */}
    cacheModeSelect.value=cacheModeChoice??(linked?.sources.some(s=>cacheSettings.has(JSON.stringify(s.node.origin)))?'marked':'auto');
    if(!linked||!workspace)return;
    const buttons:HTMLElement[]=[];
    const cacheLegend=document.createElement('span');cacheLegend.className='document-chat-cache-legend';
    cacheLegend.textContent=lastCacheUsage;
    cacheLegend.title='Provider-reported reuse is aggregate across the prompt, not a per-source measurement.';
    buttons.push(cacheLegend);
    const enabledSources=linked.sources.filter(s=>s.enabled);
    const lastMarked=cacheModeSelect.value==='marked'?enabledSources.reduce((n,s,i)=>cacheSettings.has(JSON.stringify(s.node.origin))?i:n,-1):-1;
    const last=workspace.session.context(origin),coverageByNode=new Map<string,SourceCoverage>(last?.map(item=>[JSON.stringify(item.origin),item] as const));
    for(const {node,enabled} of linked.sources){
      const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=enabled;check.disabled=chatting;
      check.onchange=()=>changeLinked(world=>toggleConnectedSource(world,origin,node.origin));
      const open=makeButton(inherited(node,read()).label||'Source');open.onclick=()=>workspace.open(node.origin);
      label.append(check,open);
      const cacheState=document.createElement('span');cacheState.className='document-chat-cache-state';
      const sourceIndex=enabledSources.findIndex(s=>JSON.stringify(s.node.origin)===JSON.stringify(node.origin));
      const marked=cacheSettings.has(JSON.stringify(node.origin));
      const mode=cacheAvailable?cacheModeSelect.value:'auto';
      cacheState.textContent=!enabled?'Excluded':mode==='off'?'Cache off':mode==='auto'?'Auto eligible':marked?'Breakpoint':sourceIndex<=lastMarked?'Prefix eligible':'Unmarked';
      cacheState.title='Planned snapshot eligibility only; actual reuse is reported for the whole request. Provider prefix limits and intervening messages may affect eligibility.';
      label.append(cacheState);
      const selectPassages=makeButton('Passages');selectPassages.disabled=chatting||!enabled;
      selectPassages.onclick=()=>workspace.open(node.origin,{kind:'select-context',owner:origin});label.append(selectPassages);
      if(cacheAvailable){
        const ttl=document.createElement('select');ttl.setAttribute('aria-label','Cache breakpoint for '+(node.label||'source'));
        ttl.title='Mark this snapshot and the preceding prompt. 30m writes cost 1.25× ordinary input; 12h writes cost 2.5×. The provider can write up to four breakpoints per request.';
        options(ttl,[{value:'',label:'No breakpoint'},{value:'30m',label:'Cache 30m'},{value:'12h',label:'Cache 12h'}]);
        ttl.value=cacheSettings.get(JSON.stringify(node.origin))??'';ttl.disabled=chatting||!enabled;
        ttl.onchange=()=>{
          const value=ttl.value as CacheTtl|'';
          try{workspace.change(world=>setConnectedCacheTtl(world,origin,node.origin,value||undefined));
            if(value)cacheModeChoice='marked';
          }catch(error){feedback(error instanceof Error?error.message:String(error));}
          renderLinked();
        };label.append(ttl);
      }
      if(last){const coverage=coverageByNode.get(JSON.stringify(node.origin));
        if(coverage){const amount=makeButton(!coverage.included?'0%':coverage.ranges?'Selected':'100%');amount.disabled=!coverage.included;amount.title=coverage.included?'Last request: '+coverage.characters+' source characters. Highlight included text.':'Excluded from last request';amount.onclick=()=>workspace.open(node.origin,{kind:'context',source:coverage});label.append(amount);}
      }
      buttons.push(label);
    }
    const addSource=makeButton('+ Source');addSource.disabled=chatting;
    addSource.onclick=()=>workspace.add(editor?visibleMessages(editor.state.doc.toString()).length:0);
    const delta=makeButton('Delta');delta.disabled=!linked.delta;
    delta.onclick=()=>{if(linked.delta)workspace.open(linked.delta.origin);};
    const consolidate=makeButton('Consolidate');consolidate.disabled=chatting||!linked.delta;
    consolidate.onclick=()=>{if(confirm('Replace the old source snapshots and deltas with current source text? This changes the cache prefix.'))changeLinked(world=>consolidateConnectedChat(world,origin));};
    if(last?.some(item=>item.included)){const select=makeButton('Select context');select.title='Select source nodes included in the last successful request';select.onclick=()=>workspace.highlight(last.filter(item=>item.included).map(item=>item.origin));buttons.push(select);}
    linkedControls.replaceChildren(...buttons,addSource,delta,consolidate);
  }
  function resolveReview(item:ReviewItem,accept:boolean){
    if(!workspace||chatting)return;
    try{
      workspace.session.resolve(item.id,accept?active=>{
        if(!workspace.canReview(active.proposal.node))throw Error('Finish the open source document edit or generation first.');
        let result:string|undefined;
        workspace.change(world=>{result=applyEditProposal(world,active.owner,active.proposal);});
        if(result===undefined)throw Error('Edit was not applied.');
        return result;
      }:undefined);
    }catch(error){feedback(error instanceof Error?error.message:String(error));}
  }
  function reviewActions(item:ReviewItem,available=true){
    const accept=makeButton('Accept'),reject=makeButton('Reject');
    accept.disabled=!available;accept.onclick=()=>resolveReview(item,true);reject.onclick=()=>resolveReview(item,false);
    return [accept,reject];
  }
  function showProposals(){
    const items=workspace?.session.forOwner(origin)??[];
    reviews.hidden=!items.length;
    reviews.replaceChildren(...items.map(item=>{
      const {proposal}=item,row=document.createElement('div'),preview=document.createElement('div');preview.style.whiteSpace='pre-wrap';
      const change=textPatch(proposal.old,proposal.replacement);
      preview.textContent=(change.removed?'🟥'+change.removed+'🟥':'')+(change.added?'🟩'+change.added+'🟩':'');
      const source=connectedChat(read(),origin)?.sources.find(s=>JSON.stringify(s.node.origin)===proposal.node)?.node;
      const title=makeButton(source?.label||'Source');title.disabled=!source;title.onclick=()=>{if(source)workspace?.open(source.origin,{kind:'review',item});};
      row.append(title,preview,...reviewActions(item));return row;
    }));
  }
  let marked=false;
  function sourceReviewRange(item:ReviewItem,sourceText:string){
    if(!locate(read(),item.owner)||!connectedChat(read(),item.owner)?.sources.some(s=>s.enabled&&JSON.stringify(s.node.origin)===item.proposal.node))return undefined;
    return proposalRange(item.proposal,sourceText);
  }
  function renderSourceReviews(){
    if(!editor)return;
    reviewRelations=read().relationships;
    sourceReviews.hidden=!sourceItems.length;
    if(!sourceItems.length&&!marked)return;
    const text=sourceItems.length?editor.state.doc.toString():'',spans:ReviewSpan[]=[];
    const plain=!editor.state.field(glyphField).length;
    const ordered=preferredReview===undefined?sourceItems:[...sourceItems].sort((a,b)=>Number(b.id===preferredReview)-Number(a.id===preferredReview));
    sourceReviews.replaceChildren(...ordered.map(item=>{
      const range=plain&&!failed&&!streaming?sourceReviewRange(item,text):undefined;
      const row=document.createElement('div'),change=textPatch(item.proposal.old,item.proposal.replacement),summary=(change.removed?'🟥'+change.removed+'🟥':'')+(change.added?'🟩'+change.added+'🟩':'');
      const jump=makeButton(range?(summary.length>60?summary.slice(0,57)+'…':summary):'Stale AI edit');jump.title=range?'Jump to proposed edit':'Source changed or was disconnected';jump.disabled=!range;
      jump.onclick=()=>revealLinked({kind:'review',item});
      if(range&&!spans.some(span=>span.from<range.to&&range.from<span.to||span.from===span.to&&span.from>=range.from&&span.from<=range.to||range.from===range.to&&range.from>=span.from&&range.from<=span.to))spans.push(range);
      row.append(jump,...reviewActions(item,!!range));return row;
    }));
    editor.dispatch({effects:setReviewSpans.of(spans),annotations:Transaction.addToHistory.of(false)});
    marked=spans.length>0;
  }
  function queueSourceReview(){
    if(reviewQueued||(!sourceItems.length&&!marked&&sourceReviews.hidden))return;reviewQueued=true;
    queueMicrotask(()=>{reviewQueued=false;if(view.root.isConnected)renderSourceReviews();});
  }
  function refreshLinkedSession(){
    if(!view.root.isConnected||!workspace)return;
    sourceItems=workspace.session.forSource(origin);
    queueSourceReview();showProposals();if(!chatPanel.hidden)renderLinked();
  }
  controls.addEventListener('keydown',event=>event.stopPropagation());
  const attach=makeButton('Attach');setIcon(attach,'Attach');
  const picker=document.createElement('input');picker.type='file';picker.multiple=true;picker.accept='image/png,image/jpeg,image/webp,image/gif,.txt,.md,.csv,.json,.xml,.log,.ts,.js,.py,.html,.css';picker.hidden=true;
  const attachmentList=document.createElement('div');attachmentList.className='document-chat-attachments';
  let attachments:{name:string;text?:string;image?:string}[]=[];
  function renderAttachments(){
    attachmentList.replaceChildren(...attachments.map((file,i)=>{const button=makeButton(file.name+' ×');button.title='Remove '+file.name;button.disabled=chatting;button.onclick=()=>{if(!chatting){attachments.splice(i,1);renderAttachments();}};return button;}));
  }
  attach.onclick=()=>{if(!chatting&&!loading)picker.click();};
  picker.onchange=async()=>{
    const files=Array.from(picker.files??[]);picker.value='';
    if(chatting||loading)return;
    loading=true;updateControls();
    try{
      for(const file of files){
        if(attachments.length>=4||file.size>3000000)throw Error('Attach up to four files, each at most 3 MB.');
        const name=file.name.replace(/[\r\n]/g,' ');
        if(/^image\/(png|jpeg|webp|gif)$/.test(file.type)){
          const image=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('Could not read image.'));reader.readAsDataURL(file);});
          attachments.push({name,image});
        }else if(/\.(txt|md|csv|json|xml|log|ts|js|py|html|css)$/i.test(name)){
          const text=await file.text();if(text.length>100000)throw Error('Text attachment exceeds 100,000 characters.');
          attachments.push({name,text});
        }else throw Error('Unsupported attachment type.');
      }
    }catch(error){feedback(error instanceof Error?error.message:String(error));}
    finally{loading=false;updateControls();renderAttachments();}
  };
  composer.append(attach,picker,input,send);
  const chatPanel=document.createElement('div');chatPanel.className='document-chat-panel';chatPanel.hidden=true;
  const chatToggle=makeButton('');chatToggle.className='document-chat-toggle';chatToggle.title='ChatGPT';chatToggle.setAttribute('aria-label','Toggle ChatGPT');chatToggle.setAttribute('aria-expanded','false');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 32 32');svg.setAttribute('aria-hidden','true');
  for(let i=0;i<6;i++){const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M16 5.5 C9 1 3 8 7 14 L16 19 L21 16');path.setAttribute('transform','rotate('+(i*60)+' 16 16)');path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','2.1');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');svg.append(path);}
  chatToggle.append(svg);
  let chatConfigured=false;
  function showChat(open:boolean){chatPanel.hidden=!open;if(open)renderLinked();chatToggle.setAttribute('aria-expanded',String(open));if(open&&!chatConfigured){chatConfigured=true;void configure(true);}}
  chatToggle.onclick=()=>showChat(Boolean(chatPanel.hidden));
  chatPanel.append(controls,linkedControls,reviews,attachmentList,composer);
  if(localChat){view.body.append(chatPanel,chatToggle);}
  updateControls();
  send.onclick=()=>{if(chatting){chatAbort?.abort();return;}void sendChat();};
  view.root.addEventListener('keydown',event=>{if(event.key==='Escape'&&chatting&&chatAbort){event.preventDefault();event.stopPropagation();chatAbort.abort();}},true);
  composer.addEventListener('keydown',event=>{
    event.stopPropagation();
    if(event.target===input&&event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();void sendChat();}
  });
  async function sendChat(override?:string,position?:number){
    if(!editor||chatting||loading||!model.value)return;
    const billing=selectedAccount()?.provider==='api'?'api':'subscription',requestModel=model.value;
    const cacheMode=supportsManualCache()?(cacheModeSelect.value==='marked'?'marked':cacheModeSelect.value==='off'?'off':undefined):undefined;
    const maxOutput=billing==='api'&&outputLimit.value!==''?Number(outputLimit.value):undefined;
    if(maxOutput!==undefined&&(!Number.isSafeInteger(maxOutput)||maxOutput<16||maxOutput>128000)){feedback('Enter an API output limit between 16 and 128000 tokens.');return;}
    const target=editor;
    const files=override===undefined?attachments.slice():[];
    const images=files.flatMap(file=>file.image?[file.image]:[]);
    const prompt=override??[input.value.trim(),...files.map(file=>file.text!==undefined?'[File: '+file.name+']\n'+file.text:'[Image attached for this request: '+file.name+']')].filter(Boolean).join('\n\n');
    if(!prompt){input.focus();return;}
    if(prompt.includes('\ufffc')){feedback('Select plain text without glyphs for ChatGPT.');return;}
    const before=target.state.doc,at=before.length,selection=target.state.selection;
    const prefix=(at?'\n\n':'')+'**You**\n'+prompt+'\n\n**ChatGPT**\n';
    const messages=visibleMessages(before.toString());
    const visible=messages.map(({role,content})=>({role,content}));
    const replaceFrom=position===undefined?at:messages[position]?.from;
    if(replaceFrom===undefined)return;
    const original=JSON.stringify(fromSource(sliceSource(target.state)));
    const controller=new AbortController();chatAbort=controller;
    let received='',pending='',shown=false,timer:ReturnType<typeof setTimeout>|undefined;
    function transient(insert:string){
      syncing=true;try{target.dispatch({changes:{from:at,to:target.state.doc.length,insert},annotations:Transaction.addToHistory.of(false),selection:{anchor:at+insert.length},scrollIntoView:true});}finally{syncing=false;}
    }
    function flush(){
      timer=undefined;if(!view.root.isConnected||controller.signal.aborted)return;
      if(!shown){streaming=true;shown=true;transient(prefix);}
      if(pending){const delta=pending;pending='';syncing=true;try{target.dispatch({changes:{from:target.state.doc.length,insert:delta},annotations:Transaction.addToHistory.of(false),selection:{anchor:target.state.doc.length+delta.length},scrollIntoView:true});}finally{syncing=false;}}
    }
    function restore(){
      if(timer!==undefined)clearTimeout(timer);
      if(shown&&view.root.isConnected){syncing=true;try{target.dispatch({changes:{from:at,to:target.state.doc.length,insert:''},selection,annotations:Transaction.addToHistory.of(false)});}finally{syncing=false;}}
      streaming=false;shown=false;
    }
    let usageReceived=false;
    lastCacheUsage='Cache reuse: pending';
    usageDetail.textContent='Request usage pending';chatting=true;updateControls();renderAttachments();input.readOnly=true;feedback('ChatGPT is responding…');
    try{
      let linked:LinkedMessage[]=[],coverage:SourceCoverage[]|undefined;
      if(workspace&&connectedChat(read(),origin)){
        const prepared=prepareConnectedChat(read(),origin,messages.length);
        linked=prepared.messages.map(({cacheTtl,...message})=>cacheMode==='marked'&&cacheTtl?{...message,cacheTtl}:message);coverage=prepared.coverage;
        if(prepared.update){const update=prepared.update;workspace.change(world=>{const delta=locate(world,update.origin);if(!delta)throw Error('Delta node was removed.');delta.text=update.text;});}
        linked.unshift({after:0,content:EDIT_INSTRUCTION});
      }
      const breakpointCount=linked.filter(message=>message.cacheTtl).length;
      const requestWorld=read();renderLinked();
      await chat.sync(Number(account.value),visible);
      controller.signal.throwIfAborted();
      let length=0;
      const result=await chat.send(prompt,delta=>{
        if(!view.root.isConnected)return;
        if(!shown&&!target.state.doc.eq(before))throw Error('Document changed during generation.');
        length+=delta.length;if(length>200000)throw Error('Response exceeds the document size limit.');
        streaming=true;received+=delta;pending+=delta;if(timer===undefined)timer=setTimeout(flush,50);
      },controller.signal,Number(account.value),model.value,effort.value||undefined,position,(omitted,context)=>{if(context){const first=messages[context.start];const source=before.toString();contextAnchor=first?source.indexOf(first.content,first.from)+context.offset:replaceFrom;contextSource=source.slice(0,replaceFrom);contextButton.disabled=false;contextButton.textContent='Context '+Math.round(context.used/context.budget*100)+'%';contextButton.title=omitted?'Jump to first included text':'Jump to context start';}feedback('ChatGPT is responding… '+(context?'Context budget (conservative estimate): '+Math.round(context.used/context.budget*100)+'%. ':'')+(omitted?'Older context omitted or shortened ('+omitted+' messages).':''));},images,usage=>{
        usageReceived=true;
        lastCacheUsage=usage.cached===undefined?'Last request cache reuse: unavailable':'Last request cache reuse: '+usage.cached+' / '+(usage.input??'unknown')+' tokens'+(usage.input?' ('+Math.round(usage.cached/usage.input*100)+'%)':'');
        renderLinked();
        const fresh=usage.input!==undefined&&usage.cached!==undefined?usage.input-usage.cached:undefined;
        const usd=(v:number|undefined)=>v===undefined?'—':'$'+v.toFixed(6);
        const cacheRate=usage.input&&usage.cached!==undefined?' ('+Math.round(usage.cached/usage.input*100)+'%)':'';
        const cacheDetail=billing==='api'&&supportsManualCache()?' · '+(cacheMode==='off'?'Cache off':cacheMode==='marked'?breakpointCount+' marked prefixes':'Cache auto'):'';
        usageDetail.textContent=(billing==='api'?'API ':'Plan ')+requestModel+' · Input '+(usage.input??'—')+' · Fresh '+(fresh??'—')+' · Cached '+(usage.cached??'—')+cacheRate+cacheDetail+' · Output '+(usage.output??'—')+' · Reasoning '+(usage.reasoning??'—')+(billing==='api'?' · Writes '+(usage.cacheWrite??'—')+(usage.cacheWrite30m!==undefined||usage.cacheWrite12h!==undefined?' (30m '+(usage.cacheWrite30m??'—')+', 12h '+(usage.cacheWrite12h??'—')+')':'')+' · Est. '+usd(usage.cost)+' · Runtime '+usd(usage.sessionCost)+(usage.unknownCosts?' (+ '+usage.unknownCosts+' unknown)':''):'');
      },linked,billing,maxOutput,cacheMode);
      restore();
      if(controller.signal.aborted||!result||!view.root.isConnected)return;
      const node=locate(read(),origin);
      if(!node||JSON.stringify(inherited(node,read()).text??{version:1,content:[]})!==original||!target.state.doc.eq(before)){feedback('Document changed during generation. Response not inserted.');return;}
      const insert=(replaceFrom?'\n\n':'')+'**You**\n'+prompt+'\n\n**ChatGPT**\n'+result.text+'\n\n';
      
      target.dispatch({changes:{from:replaceFrom,to:at,insert},selection:{anchor:replaceFrom+insert.length},scrollIntoView:true});
      if(!failed){
        if(workspace&&coverage){workspace.session.publishContext(origin,coverage);const omitted=workspace.session.publish(origin,readEditProposals(requestWorld,origin,result.text));if(omitted)feedback('Review existing edits. '+omitted+' additional proposals were not queued.');}
        input.value='';if(override===undefined)attachments=[];send.disabled=true;send.textContent='Saving…';send.setAttribute('aria-label','Saving');
        try{await result.accept();}catch(error){if(view.root.isConnected)feedback('Reply saved to document; context not saved: '+(error instanceof Error?error.message:String(error)));}
      }
      if(result.limited)feedback('API output limit reached. Partial response saved.');
      input.focus();
     }catch(error){
      restore();
      if(view.root.isConnected){
        if(controller.signal.aborted){
          const node=locate(read(),origin);
          if(node&&JSON.stringify(inherited(node,read()).text??{version:1,content:[]})===original&&target.state.doc.eq(before)){
            const insert=(replaceFrom?'\n\n':'')+'**You**\n'+prompt+(received?'\n\n**ChatGPT**\n'+received:'')+'\n\n';
            {
              target.dispatch({changes:{from:replaceFrom,to:at,insert},selection:{anchor:replaceFrom+insert.length},scrollIntoView:true});
              if(!failed){input.value='';}
            }
          }
          feedback('ChatGPT generation stopped.');
        }else feedback(error instanceof Error?error.message:String(error));
      }
    }
    finally{if(!usageReceived)usageDetail.textContent='Request usage unavailable'+(billing==='api'?' (charges may still apply)':'');chatAbort=undefined;chatting=false;updateControls();renderAttachments();if(!chatPanel.hidden)renderLinked();input.readOnly=false;if(view.root.isConnected)refreshAppearance();}
  }
  const bindings: import('@codemirror/view').KeyBinding[] = [
      { key:'Escape',run: v => { if (headingMenu) { headingMenu.remove(); headingMenu=undefined; return true; } if (closeSearchPanel(v) || singleCursor(v)) return true; view.close(); return true; } },
      ...(localChat?[{key:'Mod-Enter',run:()=>{showChat(true);input.focus();return true;}}]:[]),
      ...documentFoldBindings,
      { key:'Mod-b',run:wrap('**') }, { key:'Mod-i',run:wrap('*') },
      { key:'Mod-ArrowUp',run:moveLines(-1) }, { key:'Mod-ArrowDown',run:moveLines(1) },
      { key:'Alt-Delete',run:deleteLines }, { key:'Mod-Delete',run:heading(0) },
      ...[1,2,3,4,5,6].map(n => ({ key:`Mod-F${n}`,run:heading(n) })), { key:'Mod-F7',run:chooseHeading },
      { key:'Mod-1',run:list('numbered') }, { key:'Mod-2',run:list('bullet') }, { key:'Mod-Shift-3',run:list('cycle') },
      { key:'Mod-Shift-4',run:wrap('~~') }, { key:'Mod-5',run:wrap('`') }, { key:'Alt-Mod-1',run:codeBlock },
      { key:'Mod-3',run:capitalizeSentence }, { key:'Mod-4',run:uppercaseSelection }, { key:'Alt-ArrowRight',run:regex },
      { key:'Mod-PageUp',run:font(1) }, { key:'Mod-PageDown',run:font(-1) },
      ...markdownKeymap, ...historyKeymap, ...searchKeymap, indentWithTab, ...defaultKeymap,
  ];
  const effectiveBindings=documentHistoryBindings(bindings,travelGlobalHistory);
  const shortcutMap=new Compartment();
  editor = new EditorView({ parent:host, state:EditorState.create({ doc:source.text, extensions:[
    EditorView.editorAttributes.of({'data-ui-paint-owner':'document'}),
    EditorState.transactionFilter.of(tr=>streaming&&tr.docChanged&&!syncing?[]:tr),
    EditorState.allowMultipleSelections.of(true), documentAiReview, documentContextSelection, glyphField.init(() => source.glyphs), glyphHistory, history(),compactDocumentPaste,documentBrackets,lexiconAnnotations(read),
    EditorView.clickAddsSelectionRange.of(event => event.altKey), documentMouseSelection(), drawSelection({drawRangeCursor:true,cursorBlinkRate:1000}), EditorView.lineWrapping, scrollPastEnd(),
    markdown({ extensions:[Strikethrough,TaskList,Table],addKeymap:false }), documentTablePresentation(read), codeFolding(), documentListLayout, documentWordCounter(view.setTitleDetail), documentPresentation(read),documentPalette,
    syntaxHighlighting(HighlightStyle.define([
      { tag:tags.strong,fontWeight:'var(--document-run-bold-weight)','--document-run-bold-weight':'var(--document-bold-weight, bold)',fontSynthesis:'weight','--document-run-bold-scale':'var(--document-bold-scale, 1)',fontSize:'calc(1em * var(--document-run-bold-scale))',WebkitTextStroke:'var(--document-bold-stroke, 0em currentColor)',paintOrder:'stroke fill' }, { tag:tags.emphasis,fontStyle:'italic' }, { tag:tags.strikethrough,textDecoration:'line-through' },
      { tag:tags.monospace,fontFamily:'ui-monospace, monospace',backgroundColor:'#ffffff08' },
      { tag:tags.heading1,fontSize:'calc(1.7em * var(--document-run-bold-scale, 1))',fontWeight:'var(--document-run-bold-weight, bold)' }, { tag:tags.heading2,fontSize:'calc(1.5em * var(--document-run-bold-scale, 1))',fontWeight:'var(--document-run-bold-weight, bold)' },
      { tag:tags.heading3,fontSize:'calc(1.3em * var(--document-run-bold-scale, 1))',fontWeight:'var(--document-run-bold-weight, bold)' }, { tag:tags.heading4,fontSize:'calc(1.15em * var(--document-run-bold-scale, 1))',fontWeight:'var(--document-run-bold-weight, bold)' },
      { tag:tags.heading5,fontWeight:'var(--document-run-bold-weight, bold)' }, { tag:tags.heading6,fontWeight:'var(--document-run-bold-weight, bold)' }, { tag:tags.processingInstruction,color:'var(--document-text-color)',textShadow:'var(--document-text-shadow)' },
    ])),
    search({ top:true }),
    shortcutMap.of(Prec.highest(keymap.of(remapDocumentBindings(effectiveBindings)))),

    EditorView.contentAttributes.of({ 'aria-label':'Node document',spellcheck:'true' }),
    EditorView.domEventHandlers({
      keydown: event => { event.stopPropagation(); return false; },
      copy:event => copy(event,false), cut:event => copy(event,true),
      paste:event => {
        const data = event.clipboardData?.getData(TEXT_CLIPBOARD); if (!data || !editor) return false;
        try {
          const text: unknown = JSON.parse(data); validateNodeText(text,new Set(read().nodes.map(n => JSON.stringify(n.origin))));
          const insert = toSource(text), edits: Edit[] = editor.state.selection.ranges.map(r => ({from:r.from,to:r.to,insert}));
          const changes = editor.state.changes(edits.map(e => ({from:e.from,to:e.to,insert:e.insert.text})));
          const ranges = edits.map(e => ({ anchor:changes.mapPos(e.from,-1)+insert.text.length,head:changes.mapPos(e.from,-1)+insert.text.length }));
          editor.dispatch(sourceTransaction(editor.state,edits,ranges)); event.preventDefault(); return true;
        } catch { return false; }
      },
    }),
    EditorView.updateListener.of(update => { if (update.docChanged) {save();queueSourceReview();} }),
    EditorView.theme({ '&':{ backgroundColor:'transparent',fontSize:'inherit',color:'inherit' },'.cm-content':{fontFamily:'inherit',padding:'0',minHeight:'120px'},'.cm-scroller':{overflow:'auto',fontFamily:'inherit'},'&.cm-focused':{outline:'none'},'.cm-cursorLayer':{mixBlendMode:'difference'},'.cm-cursor, &.cm-focused .cm-cursor':{borderLeft:'2px solid #ffffff',marginLeft:'-1px',filter:'brightness(0) invert(1)'},'&.cm-editor .cm-scroller > .cm-selectionLayer .cm-selectionBackground, &.cm-editor.cm-focused .cm-scroller > .cm-selectionLayer .cm-selectionBackground':{backgroundColor:'var(--document-highlight-fill)',outline:'1px solid var(--document-highlight-edge)',outlineOffset:'-1px',boxShadow:'var(--document-highlight-glow)'},'&.cm-editor .cm-searchMatch':{backgroundColor:'color-mix(in srgb,var(--document-highlight-fill),transparent 50%)'},'&.cm-editor .cm-searchMatch-selected':{backgroundColor:'var(--document-highlight-fill)',outline:'1px solid var(--document-highlight-edge)',boxShadow:'var(--document-highlight-glow)'},'.cm-panels':{backgroundColor:'#191c1b',color:'inherit'},'.cm-search':{fontSize:'calc(11px * var(--visual-text-scale, 1))',padding:'4px'},'.cm-search label':{display:'inline-flex'},'.cm-search input':{width:'90px'},'.cm-search input[type=checkbox]':{width:'auto'} }, {dark:true}),
  ] }) });
  releaseShortcuts=shortcuts.subscribe(()=>{if(editor)editor.dispatch({effects:shortcutMap.reconfigure(Prec.highest(keymap.of(remapDocumentBindings(effectiveBindings))))});});
  const labels=new Map(documentShortcutCatalog().map(item=>[item.id,item.label]));
  releaseActions=registerContextActions({label:'Document',owns:element=>view.root.contains(element),read:()=>{
    const seen=new Set<string>();return documentBindings(effectiveBindings).flatMap(({definition,binding})=>{if(seen.has(definition.id))return [];seen.add(definition.id);const label=labels.get(definition.id)??definition.label;return [{id:definition.id,defaultKey:definition.defaultKey,label,key:shortcutBinding('Document',definition.id,definition.defaultKey),run:()=>{if(editor){binding.run?.(editor);editor.focus();}}}];});
  }});
  let previousLexicon=workspaceLexicon(read()),previousGlyphs=createGlyphPresentation(read());
  const paintSession=createDocumentPaintSession(applyDocumentPaint);
  let laidOutPalette=false,laidOutTypography='';
  let gpuGlow:typeof palettePaint.gpuPixelGlow;
  function refreshAppearance(){
    if(editor&&!failed&&!syncing&&!streaming){
      const node=locate(read(),origin),latest=node&&inherited(node,read()),text=latest?.text;
      if(latest)view.setTitle(latest.label||'Document');
      const current=fromSource(sliceSource(editor.state));
      if(node&&JSON.stringify(current)!==JSON.stringify(text??{version:1,content:[]})){
        queueMicrotask(()=>{if(!view.root.isConnected||!editor||streaming)return;const world=read(),currentNode=locate(world,origin);if(!currentNode)return;const next=toSource(inherited(currentNode,world).text??{version:1,content:[]});syncing=true;try{editor.dispatch(editor.state.update(sourceRefreshSpec(editor.state,next),{annotations:Transaction.addToHistory.of(false)}));}finally{syncing=false;}});
      }
    }

    if(!locate(read(),origin))return;
    if(!chatPanel.hidden&&previousRelations!==read().relationships)renderLinked();
    if(sourceItems.length&&reviewRelations!==read().relationships)queueSourceReview();
    const dictionary=workspaceLexicon(read());if(dictionary!==previousLexicon){previousLexicon=dictionary;queueMicrotask(()=>{if(view.root.isConnected)editor?.dispatch({effects:refreshLexicon.of()});});}
    const glyphs=createGlyphPresentation(read());if(glyphs!==previousGlyphs){previousGlyphs=glyphs;queueMicrotask(()=>{if(view.root.isConnected)editor?.dispatch({effects:refreshDocumentGlyphs.of()});});}
    refreshPaint(read());
  }
  function refreshPaint(world:World){
    const node=readPaint(world,'nodes',origin);
    const color=brightHex(node.color!,node.brightness??1);
    host.style.setProperty('--document-highlight-fill',paintColor({...node,color}));
    host.style.setProperty('--document-highlight-edge',paintColor({color,opacity:node.opacity}));
    const rule=world.appearance?.imageColors?.default,palette=world.appearance?.text?.palette;
    const autoGlow=ruleAuto(rule,'textGlow')&&!palette?.debugPattern?palette?.colors[0]:undefined;
    host.style.setProperty('--document-highlight-glow',textGlowShadow(node.glow??0,paintColor({color:autoGlow??node.glowColor??color,opacity:node.opacity})));
    paintSession.render(readPaint(world,'nodeText',origin));
  }
  function applyDocumentPaint(paint:ResolvedPaint){
    setDOMTextPaint(host.style,paint);
    const size=documentFontPixels(paint,fontSizeOffset);
    host.style.fontSize=`${size}px`;
    host.style.setProperty('--document-text-color',host.style.color);
    host.style.setProperty('--document-text-shadow',host.style.textShadow);
    const singleFace=!!paint.font&&isImportedFont(paint.font);
    host.style.setProperty('--document-bold-scale',String(documentBoldScale(paint.embolden,singleFace)));
    host.style.setProperty('--document-bold-weight',singleFace?'normal':'bold');
    const stroke=documentBoldStroke(paint.embolden);
    host.style.setProperty('--document-bold-stroke',`${stroke.widthEm}em color-mix(in srgb, currentColor ${stroke.opacity*100}%, transparent)`);
    host.style.setProperty('--document-bold-stroke-opacity',String(stroke.opacity));
    const changed=palettePaint.render(paint);
    const palette=paint.palette??paint.fieldPalette??(palettePaint.enabled?paint.inactiveFieldPalette:undefined);
    const paletteKey=!!palette,typography=JSON.stringify([paint.font,size,paint.embolden]);
    const effects=[];
    if(paletteKey!==laidOutPalette){laidOutPalette=paletteKey;effects.push(setDocumentPalette.of(palette));}
    if(typography!==laidOutTypography){laidOutTypography=typography;effects.push(setDocumentInkTypography.of(typography));editor?.requestMeasure();}
    if(changed)effects.push(showDocumentPalette.of(palettePaint.enabled));
    const nextGlow=palettePaint.gpuPixelGlow;
    if(gpuGlow!==nextGlow){gpuGlow=nextGlow;effects.push(useDocumentGpuGlow.of(gpuGlow));}
    if(effects.length)editor?.dispatch({effects});
    else if(gpuGlow&&editor)editor.plugin(documentPalette)?.gpuGlow?.requestPosition();
  }
  function revealSearchMatch(value:string){
    if(!editor)return;
    const pattern=documentSearchPattern(value),match=pattern&&firstDocumentMatch(pattern,editor.state.doc.toString());
    if(match){
      const unfold=[];
      const folds=foldedRanges(editor.state).iter(match.from);
      for(;folds.value&&folds.from<match.to;folds.next())if(folds.to>match.from)unfold.push(unfoldEffect.of({from:folds.from,to:folds.to}));
      const query=new SearchQuery({search:value,literal:true});
      editor.dispatch({selection:{anchor:match.from,head:match.to},effects:[...unfold,setSearchQuery.of(query),EditorView.scrollIntoView(match.from,{y:'center'})]});
    }
    editor.focus();
  }
  function revealLinked(focus:LinkedFocus){
    if(!editor)return;
    let from=0,to=0;
    if(focus.kind==='select-context'){
      if(editor.state.field(glyphField).length){feedback('Passage selection currently requires a document without glyphs.');return;}
      if(!workspace)return;
      try{if(!connectedChat(read(),focus.owner)?.sources.some(s=>JSON.stringify(s.node.origin)===JSON.stringify(origin)))throw Error('Source connection is missing.');}catch(error){feedback(error instanceof Error?error.message:String(error));return;}
      contextOwner=focus.owner;excludeContext=false;renderContextTools();paintContext();editor.focus();return;
    }else if(focus.kind==='context'){
      const expected=focus.source.expected;
      if(!focus.source.included||!expected||JSON.stringify(fromSource(sliceSource(editor.state)))!==JSON.stringify(expected)){feedback('Source changed since the last request. Send again to refresh context.');return;}
      from=focus.source.ranges?.[0]?.from??0;to=focus.source.ranges?.[0]?.to??editor.state.doc.length;
    }else{
      const item=workspace?.session.forSource(origin).find(value=>value.id===focus.item.id);
      const range=item&&!editor.state.field(glyphField).length?sourceReviewRange(item,editor.state.doc.toString()):undefined;
      if(!range){feedback('Edit is stale or no longer pending.');return;}preferredReview=item?.id;queueSourceReview();from=range.from;to=range.to;
    }
    const effects=[];const folds=foldedRanges(editor.state).iter(from);
    for(;folds.value&&folds.from<=to;folds.next())if(folds.to>=from)effects.push(unfoldEffect.of({from:folds.from,to:folds.to}));
    editor.dispatch({selection:{anchor:to,head:from},effects:[...effects,EditorView.scrollIntoView(from,{y:'center'})]});editor.focus();
  }
  if(workspace){releaseReviews=workspace.session.subscribe(origin,refreshLinkedSession);refreshLinkedSession();}
  refreshAppearance();if(localChat&&connectedChat(read(),origin))showChat(true);queueMicrotask(()=>{if(view.root.isConnected)editor?.dispatch({effects:refreshLexicon.of()});}); return {...view,refreshAppearance,revealSearchMatch,revealLinked,canApplyAiEdit:()=>!failed&&!streaming&&!chatting,previewAppearance:refreshPaint};
}

const DOCUMENT_SHORTCUT_LABELS:Record<string,string>={'Mod-Enter':'Focus ChatGPT message','Alt-1':'Fold all headings','Alt-2':'Unfold all headings','Mod-b':'Bold','Mod-i':'Italic','Mod-ArrowUp':'Move line up','Mod-ArrowDown':'Move line down','Alt-Delete':'Delete line','Mod-Delete':'Remove heading','Mod-F7':'Choose heading','Mod-1':'Numbered list','Mod-2':'Bullet list','Mod-Shift-3':'Cycle list','Mod-Shift-4':'Strikethrough','Mod-5':'Inline code','Alt-Mod-1':'Code block','Mod-3':'Capitalize','Mod-4':'Uppercase','Alt-ArrowRight':'Regex search','Mod-PageUp':'Increase font size','Mod-PageDown':'Decrease font size','Escape':'Close / cancel'};
export function documentShortcutCatalog(){
 const custom=Object.entries(DOCUMENT_SHORTCUT_LABELS).map(([key,label])=>({key,run:Object.assign(()=>true,{shortcutLabel:label})}));
 const headings=[1,2,3,4,5,6].map(n=>({key:`Mod-F${n}`,run:Object.assign(()=>true,{shortcutLabel:`Heading ${n}`})}));
 const seen=new Set<string>();return documentBindings([...custom,...headings,...markdownKeymap,...historyKeymap,...searchKeymap,indentWithTab,...defaultKeymap]).filter(({definition})=>{if(seen.has(definition.id))return false;seen.add(definition.id);return true;}).map(({definition,binding})=>({...definition,label:(binding.run as {shortcutLabel?:string})?.shortcutLabel??definition.label}));
}
+row.cost.toFixed(6)):'');
        return line;
      }));
    }catch(error){diagnosticResult.textContent=controller.signal.aborted?'Diagnostics cancelled.':error instanceof Error?error.message:String(error);}
    finally{diagnosticsAbort=undefined;loading=false;diagnosticRun.textContent='Run';updateControls();}
  };
  const regenerate=makeButton('Regenerate');setIcon(regenerate,'Regenerate');
  function visibleMessages(source:string){
    const markers=[...source.matchAll(/^\*\*(You|ChatGPT)\*\*[ \t]*$/gm)];
    const result:{role:string;content:string;from:number}[]=[];
    const add=(role:string,from:number,start:number,end:number)=>{
      const content=source.slice(start,end).trim();
      if(content)result.push({role,content,from});
    };
    add('user',0,0,markers[0]?.index??source.length);
    markers.forEach((m,i)=>add(m[1]==='You'?'user':'assistant',m.index!,m.index!+m[0].length,markers[i+1]?.index??source.length));
    return result;
  }
  regenerate.onclick=()=>{
    if(!editor||chatting||loading)return;
    const messages=visibleMessages(editor.state.doc.toString());
    const cursor=editor.state.selection.main.head;
    let p=messages.length-1;while(p>=0&&messages[p].from>cursor)p--;
    while(p>=0&&messages[p].role!=='user')p--;
    if(p<0){feedback('Place the cursor in a conversation message to regenerate.');return;}
    if(p+2<messages.length&&!confirm('Regenerate from this message and replace all subsequent conversation text?'))return;
    void sendChat(messages[p].content,p);
  };
  const contextButton=makeButton('Context');contextButton.disabled=true;
  const usageButton=makeButton('Usage');usageButton.title='Open official ChatGPT allowance and usage';usageButton.onclick=()=>window.open(selectedAccount()?.provider==='api'?'https://platform.openai.com/usage':'https://chatgpt.com/settings/usage','_blank','noopener,noreferrer');
  let contextAnchor:number|undefined,contextSource:string|undefined;
  contextButton.onclick=()=>{if(!editor||contextAnchor===undefined||contextSource===undefined)return;const current=editor.state.doc.toString();if(!current.startsWith(contextSource)){feedback('Document changed. Send another message to refresh context.');return;}editor.dispatch({selection:{anchor:Math.min(contextAnchor,current.length)},scrollIntoView:true});editor.focus();};
  const usageDetail=document.createElement('span');usageDetail.className='document-chat-usage';usageDetail.textContent='Request usage unavailable';
  const billingLabel=document.createElement('span');billingLabel.className='document-chat-usage';
  const cacheModeSelect=document.createElement('select');cacheModeSelect.setAttribute('aria-label','Prompt cache mode');cacheModeSelect.title='Auto uses the provider default. Marked caches only marked source prefixes. Off requests no prompt caching. Mode overrides apply while this document is open; source lifetimes are saved.';cacheModeSelect.hidden=true;
  options(cacheModeSelect,[{value:'auto',label:'Cache auto'},{value:'marked',label:'Cache marked'},{value:'off',label:'Cache off'}]);
  cacheModeSelect.onchange=()=>{cacheModeChoice=cacheModeSelect.value as 'auto'|'marked'|'off';renderLinked();};
  controls.append(accountToggle,billingLabel,model,effort,outputLimit,cacheModeSelect,regenerate,contextButton,usageButton,usageDetail,accountPanel);
  const linkedControls=document.createElement('div');linkedControls.className='document-tools document-chat-controls document-chat-linked';linkedControls.hidden=true;
  const reviews=document.createElement('div');reviews.className='document-chat-attachments document-chat-reviews';reviews.hidden=true;
  const contextTools=document.createElement('div');contextTools.className='document-tools document-chat-controls document-context-tools';contextTools.hidden=true;view.body.append(contextTools);
  let contextOwner:Origin|undefined,excludeContext=false;
  function paintContext(){
    if(!editor)return;
    let ranges:ContextRange[]=[];
    if(contextOwner&&workspace)try{ranges=contextSelection(read(),contextOwner,origin)??[];}catch(error){feedback(error instanceof Error?error.message:String(error));}
    editor.dispatch({effects:setContextMarks.of(ranges),annotations:Transaction.addToHistory.of(false)});
  }
  function renderContextTools(){
    contextTools.hidden=!contextOwner||!workspace;
    if(!contextOwner||!workspace)return;
    const owner=contextOwner,add=makeButton('Include'),remove=makeButton('Exclude'),whole=makeButton('Whole document'),reset=makeButton('Clear'),done=makeButton('Done');
    add.disabled=!excludeContext;remove.disabled=excludeContext;
    add.onclick=()=>{excludeContext=false;renderContextTools();editor?.focus();};
    remove.onclick=()=>{excludeContext=true;renderContextTools();editor?.focus();};
    function replaceSelection(ranges:ContextRange[]|undefined){
      try{workspace!.change(world=>setContextSelection(world,owner,origin,ranges));paintContext();}
      catch(error){feedback(error instanceof Error?error.message:String(error));}
    }
    whole.onclick=()=>{replaceSelection(undefined);};
    reset.onclick=()=>{replaceSelection([]);};
    done.onclick=()=>{contextOwner=undefined;contextTools.hidden=true;editor?.dispatch({effects:setContextMarks.of([]),annotations:Transaction.addToHistory.of(false)});};
    contextTools.replaceChildren(add,remove,whole,reset,done);
  }
  function captureContext(){
    if(!contextOwner||!workspace||!editor)return;
    const owner=contextOwner,selected=editor.state.selection.ranges.filter(r=>!r.empty).map(r=>({from:r.from,to:r.to}));
    if(!selected.length)return;
    if(editor.state.field(glyphField).length){feedback('Passage selection currently requires a document without glyphs.');return;}
    try{
      const current=contextSelection(read(),owner,origin);
      let ranges:ContextRange[]=current??[];
      if(excludeContext){
        if(!current){feedback('Choose Include passages first, or select the whole document.');return;}
        for(const cut of selected)ranges=ranges.flatMap(r=>r.to<=cut.from||r.from>=cut.to?[r]:[
          ...(r.from<cut.from?[{from:r.from,to:cut.from}]:[]),...(r.to>cut.to?[{from:cut.to,to:r.to}]:[])]);
      }else ranges=[...ranges,...selected];
      workspace.change(world=>setContextSelection(world,owner,origin,ranges));
      editor.dispatch({selection:{anchor:selected.at(-1)!.to},annotations:Transaction.addToHistory.of(false)});paintContext();
    }catch(error){feedback(error instanceof Error?error.message:String(error));}
  }
  host.addEventListener('pointerup',()=>queueMicrotask(captureContext));
  host.addEventListener('keyup',event=>{if(event.key==='Shift'||(!event.shiftKey&&(event.key.startsWith('Arrow')||event.key.toLowerCase()==='a')))queueMicrotask(captureContext);});
  const sourceReviews=document.createElement('div');sourceReviews.className='document-chat-attachments document-chat-reviews';sourceReviews.hidden=true;
  view.body.append(sourceReviews);
  let sourceItems:ReviewItem[]=[],reviewRelations:World['relationships']|undefined,reviewQueued=false,preferredReview:number|undefined;
  let previousRelations:World['relationships']|undefined;
  function changeLinked(edit:(world:World)=>void){
    try{workspace?.change(edit);renderLinked();}catch(error){feedback(error instanceof Error?error.message:String(error));}
  }
  let lastCacheUsage='Cache reuse: not measured';
  function renderLinked(){
    previousRelations=read().relationships;
    const linked=connectedChat(read(),origin);
    linkedControls.hidden=!linked||!workspace;
    const cacheAvailable=supportsManualCache();
    let cacheSettings=new Map<string,CacheTtl>();
    if(linked&&cacheAvailable)try{cacheSettings=connectedCacheSettings(read(),origin);}catch{/* Invalid Delta data will be reported on send. */}
    cacheModeSelect.value=cacheModeChoice??(linked?.sources.some(s=>cacheSettings.has(JSON.stringify(s.node.origin)))?'marked':'auto');
    if(!linked||!workspace)return;
    const buttons:HTMLElement[]=[];
    const cacheLegend=document.createElement('span');cacheLegend.className='document-chat-cache-legend';
    cacheLegend.textContent=lastCacheUsage;
    cacheLegend.title='Provider-reported reuse is aggregate across the prompt, not a per-source measurement.';
    buttons.push(cacheLegend);
    const enabledSources=linked.sources.filter(s=>s.enabled);
    const lastMarked=cacheModeSelect.value==='marked'?enabledSources.reduce((n,s,i)=>cacheSettings.has(JSON.stringify(s.node.origin))?i:n,-1):-1;
    const last=workspace.session.context(origin),coverageByNode=new Map<string,SourceCoverage>(last?.map(item=>[JSON.stringify(item.origin),item] as const));
    for(const {node,enabled} of linked.sources){
      const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=enabled;check.disabled=chatting;
      check.onchange=()=>changeLinked(world=>toggleConnectedSource(world,origin,node.origin));
      const open=makeButton(inherited(node,read()).label||'Source');open.onclick=()=>workspace.open(node.origin);
      label.append(check,open);
      const cacheState=document.createElement('span');cacheState.className='document-chat-cache-state';
      const sourceIndex=enabledSources.findIndex(s=>JSON.stringify(s.node.origin)===JSON.stringify(node.origin));
      const marked=cacheSettings.has(JSON.stringify(node.origin));
      const mode=cacheAvailable?cacheModeSelect.value:'auto';
      cacheState.textContent=!enabled?'Excluded':mode==='off'?'Cache off':mode==='auto'?'Auto eligible':marked?'Breakpoint':sourceIndex<=lastMarked?'Prefix eligible':'Unmarked';
      cacheState.title='Planned snapshot eligibility only; actual reuse is reported for the whole request. Provider prefix limits and intervening messages may affect eligibility.';
      label.append(cacheState);
      const selectPassages=makeButton('Passages');selectPassages.disabled=chatting||!enabled;
      selectPassages.onclick=()=>workspace.open(node.origin,{kind:'select-context',owner:origin});label.append(selectPassages);
      if(cacheAvailable){
        const ttl=document.createElement('select');ttl.setAttribute('aria-label','Cache breakpoint for '+(node.label||'source'));
        ttl.title='Mark this snapshot and the preceding prompt. 30m writes cost 1.25× ordinary input; 12h writes cost 2.5×. The provider can write up to four breakpoints per request.';
        options(ttl,[{value:'',label:'No breakpoint'},{value:'30m',label:'Cache 30m'},{value:'12h',label:'Cache 12h'}]);
        ttl.value=cacheSettings.get(JSON.stringify(node.origin))??'';ttl.disabled=chatting||!enabled;
        ttl.onchange=()=>{
          const value=ttl.value as CacheTtl|'';
          try{workspace.change(world=>setConnectedCacheTtl(world,origin,node.origin,value||undefined));
            if(value)cacheModeChoice='marked';
          }catch(error){feedback(error instanceof Error?error.message:String(error));}
          renderLinked();
        };label.append(ttl);
      }
      if(last){const coverage=coverageByNode.get(JSON.stringify(node.origin));
        if(coverage){const amount=makeButton(!coverage.included?'0%':coverage.ranges?'Selected':'100%');amount.disabled=!coverage.included;amount.title=coverage.included?'Last request: '+coverage.characters+' source characters. Highlight included text.':'Excluded from last request';amount.onclick=()=>workspace.open(node.origin,{kind:'context',source:coverage});label.append(amount);}
      }
      buttons.push(label);
    }
    const addSource=makeButton('+ Source');addSource.disabled=chatting;
    addSource.onclick=()=>workspace.add(editor?visibleMessages(editor.state.doc.toString()).length:0);
    const delta=makeButton('Delta');delta.disabled=!linked.delta;
    delta.onclick=()=>{if(linked.delta)workspace.open(linked.delta.origin);};
    const consolidate=makeButton('Consolidate');consolidate.disabled=chatting||!linked.delta;
    consolidate.onclick=()=>{if(confirm('Replace the old source snapshots and deltas with current source text? This changes the cache prefix.'))changeLinked(world=>consolidateConnectedChat(world,origin));};
    if(last?.some(item=>item.included)){const select=makeButton('Select context');select.title='Select source nodes included in the last successful request';select.onclick=()=>workspace.highlight(last.filter(item=>item.included).map(item=>item.origin));buttons.push(select);}
    linkedControls.replaceChildren(...buttons,addSource,delta,consolidate);
  }
  function resolveReview(item:ReviewItem,accept:boolean){
    if(!workspace||chatting)return;
    try{
      workspace.session.resolve(item.id,accept?active=>{
        if(!workspace.canReview(active.proposal.node))throw Error('Finish the open source document edit or generation first.');
        let result:string|undefined;
        workspace.change(world=>{result=applyEditProposal(world,active.owner,active.proposal);});
        if(result===undefined)throw Error('Edit was not applied.');
        return result;
      }:undefined);
    }catch(error){feedback(error instanceof Error?error.message:String(error));}
  }
  function reviewActions(item:ReviewItem,available=true){
    const accept=makeButton('Accept'),reject=makeButton('Reject');
    accept.disabled=!available;accept.onclick=()=>resolveReview(item,true);reject.onclick=()=>resolveReview(item,false);
    return [accept,reject];
  }
  function showProposals(){
    const items=workspace?.session.forOwner(origin)??[];
    reviews.hidden=!items.length;
    reviews.replaceChildren(...items.map(item=>{
      const {proposal}=item,row=document.createElement('div'),preview=document.createElement('div');preview.style.whiteSpace='pre-wrap';
      const change=textPatch(proposal.old,proposal.replacement);
      preview.textContent=(change.removed?'🟥'+change.removed+'🟥':'')+(change.added?'🟩'+change.added+'🟩':'');
      const source=connectedChat(read(),origin)?.sources.find(s=>JSON.stringify(s.node.origin)===proposal.node)?.node;
      const title=makeButton(source?.label||'Source');title.disabled=!source;title.onclick=()=>{if(source)workspace?.open(source.origin,{kind:'review',item});};
      row.append(title,preview,...reviewActions(item));return row;
    }));
  }
  let marked=false;
  function sourceReviewRange(item:ReviewItem,sourceText:string){
    if(!locate(read(),item.owner)||!connectedChat(read(),item.owner)?.sources.some(s=>s.enabled&&JSON.stringify(s.node.origin)===item.proposal.node))return undefined;
    return proposalRange(item.proposal,sourceText);
  }
  function renderSourceReviews(){
    if(!editor)return;
    reviewRelations=read().relationships;
    sourceReviews.hidden=!sourceItems.length;
    if(!sourceItems.length&&!marked)return;
    const text=sourceItems.length?editor.state.doc.toString():'',spans:ReviewSpan[]=[];
    const plain=!editor.state.field(glyphField).length;
    const ordered=preferredReview===undefined?sourceItems:[...sourceItems].sort((a,b)=>Number(b.id===preferredReview)-Number(a.id===preferredReview));
    sourceReviews.replaceChildren(...ordered.map(item=>{
      const range=plain&&!failed&&!streaming?sourceReviewRange(item,text):undefined;
      const row=document.createElement('div'),change=textPatch(item.proposal.old,item.proposal.replacement),summary=(change.removed?'🟥'+change.removed+'🟥':'')+(change.added?'🟩'+change.added+'🟩':'');
      const jump=makeButton(range?(summary.length>60?summary.slice(0,57)+'…':summary):'Stale AI edit');jump.title=range?'Jump to proposed edit':'Source changed or was disconnected';jump.disabled=!range;
      jump.onclick=()=>revealLinked({kind:'review',item});
      if(range&&!spans.some(span=>span.from<range.to&&range.from<span.to||span.from===span.to&&span.from>=range.from&&span.from<=range.to||range.from===range.to&&range.from>=span.from&&range.from<=span.to))spans.push(range);
      row.append(jump,...reviewActions(item,!!range));return row;
    }));
    editor.dispatch({effects:setReviewSpans.of(spans),annotations:Transaction.addToHistory.of(false)});
    marked=spans.length>0;
  }
  function queueSourceReview(){
    if(reviewQueued||(!sourceItems.length&&!marked&&sourceReviews.hidden))return;reviewQueued=true;
    queueMicrotask(()=>{reviewQueued=false;if(view.root.isConnected)renderSourceReviews();});
  }
  function refreshLinkedSession(){
    if(!view.root.isConnected||!workspace)return;
    sourceItems=workspace.session.forSource(origin);
    queueSourceReview();showProposals();if(!chatPanel.hidden)renderLinked();
  }
  controls.addEventListener('keydown',event=>event.stopPropagation());
  const attach=makeButton('Attach');setIcon(attach,'Attach');
  const picker=document.createElement('input');picker.type='file';picker.multiple=true;picker.accept='image/png,image/jpeg,image/webp,image/gif,.txt,.md,.csv,.json,.xml,.log,.ts,.js,.py,.html,.css';picker.hidden=true;
  const attachmentList=document.createElement('div');attachmentList.className='document-chat-attachments';
  let attachments:{name:string;text?:string;image?:string}[]=[];
  function renderAttachments(){
    attachmentList.replaceChildren(...attachments.map((file,i)=>{const button=makeButton(file.name+' ×');button.title='Remove '+file.name;button.disabled=chatting;button.onclick=()=>{if(!chatting){attachments.splice(i,1);renderAttachments();}};return button;}));
  }
  attach.onclick=()=>{if(!chatting&&!loading)picker.click();};
  picker.onchange=async()=>{
    const files=Array.from(picker.files??[]);picker.value='';
    if(chatting||loading)return;
    loading=true;updateControls();
    try{
      for(const file of files){
        if(attachments.length>=4||file.size>3000000)throw Error('Attach up to four files, each at most 3 MB.');
        const name=file.name.replace(/[\r\n]/g,' ');
        if(/^image\/(png|jpeg|webp|gif)$/.test(file.type)){
          const image=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('Could not read image.'));reader.readAsDataURL(file);});
          attachments.push({name,image});
        }else if(/\.(txt|md|csv|json|xml|log|ts|js|py|html|css)$/i.test(name)){
          const text=await file.text();if(text.length>100000)throw Error('Text attachment exceeds 100,000 characters.');
          attachments.push({name,text});
        }else throw Error('Unsupported attachment type.');
      }
    }catch(error){feedback(error instanceof Error?error.message:String(error));}
    finally{loading=false;updateControls();renderAttachments();}
  };
  composer.append(attach,picker,input,send);
  const chatPanel=document.createElement('div');chatPanel.className='document-chat-panel';chatPanel.hidden=true;
  const chatToggle=makeButton('');chatToggle.className='document-chat-toggle';chatToggle.title='ChatGPT';chatToggle.setAttribute('aria-label','Toggle ChatGPT');chatToggle.setAttribute('aria-expanded','false');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 32 32');svg.setAttribute('aria-hidden','true');
  for(let i=0;i<6;i++){const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M16 5.5 C9 1 3 8 7 14 L16 19 L21 16');path.setAttribute('transform','rotate('+(i*60)+' 16 16)');path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','2.1');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');svg.append(path);}
  chatToggle.append(svg);
  let chatConfigured=false;
  function showChat(open:boolean){chatPanel.hidden=!open;if(open)renderLinked();chatToggle.setAttribute('aria-expanded',String(open));if(open&&!chatConfigured){chatConfigured=true;void configure(true);}}
  chatToggle.onclick=()=>showChat(Boolean(chatPanel.hidden));
  chatPanel.append(controls,linkedControls,reviews,attachmentList,composer);
  if(localChat){view.body.append(chatPanel,chatToggle);}
  updateControls();
  send.onclick=()=>{if(chatting){chatAbort?.abort();return;}void sendChat();};
  view.root.addEventListener('keydown',event=>{if(event.key==='Escape'&&chatting&&chatAbort){event.preventDefault();event.stopPropagation();chatAbort.abort();}},true);
  composer.addEventListener('keydown',event=>{
    event.stopPropagation();
    if(event.target===input&&event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();void sendChat();}
  });
  async function sendChat(override?:string,position?:number){
    if(!editor||chatting||loading||!model.value)return;
    const billing=selectedAccount()?.provider==='api'?'api':'subscription',requestModel=model.value;
    const cacheMode=supportsManualCache()?(cacheModeSelect.value==='marked'?'marked':cacheModeSelect.value==='off'?'off':undefined):undefined;
    const maxOutput=billing==='api'&&outputLimit.value!==''?Number(outputLimit.value):undefined;
    if(maxOutput!==undefined&&(!Number.isSafeInteger(maxOutput)||maxOutput<16||maxOutput>128000)){feedback('Enter an API output limit between 16 and 128000 tokens.');return;}
    const target=editor;
    const files=override===undefined?attachments.slice():[];
    const images=files.flatMap(file=>file.image?[file.image]:[]);
    const prompt=override??[input.value.trim(),...files.map(file=>file.text!==undefined?'[File: '+file.name+']\n'+file.text:'[Image attached for this request: '+file.name+']')].filter(Boolean).join('\n\n');
    if(!prompt){input.focus();return;}
    if(prompt.includes('\ufffc')){feedback('Select plain text without glyphs for ChatGPT.');return;}
    const before=target.state.doc,at=before.length,selection=target.state.selection;
    const prefix=(at?'\n\n':'')+'**You**\n'+prompt+'\n\n**ChatGPT**\n';
    const messages=visibleMessages(before.toString());
    const visible=messages.map(({role,content})=>({role,content}));
    const replaceFrom=position===undefined?at:messages[position]?.from;
    if(replaceFrom===undefined)return;
    const original=JSON.stringify(fromSource(sliceSource(target.state)));
    const controller=new AbortController();chatAbort=controller;
    let received='',pending='',shown=false,timer:ReturnType<typeof setTimeout>|undefined;
    function transient(insert:string){
      syncing=true;try{target.dispatch({changes:{from:at,to:target.state.doc.length,insert},annotations:Transaction.addToHistory.of(false),selection:{anchor:at+insert.length},scrollIntoView:true});}finally{syncing=false;}
    }
    function flush(){
      timer=undefined;if(!view.root.isConnected||controller.signal.aborted)return;
      if(!shown){streaming=true;shown=true;transient(prefix);}
      if(pending){const delta=pending;pending='';syncing=true;try{target.dispatch({changes:{from:target.state.doc.length,insert:delta},annotations:Transaction.addToHistory.of(false),selection:{anchor:target.state.doc.length+delta.length},scrollIntoView:true});}finally{syncing=false;}}
    }
    function restore(){
      if(timer!==undefined)clearTimeout(timer);
      if(shown&&view.root.isConnected){syncing=true;try{target.dispatch({changes:{from:at,to:target.state.doc.length,insert:''},selection,annotations:Transaction.addToHistory.of(false)});}finally{syncing=false;}}
      streaming=false;shown=false;
    }
    let usageReceived=false;
    lastCacheUsage='Cache reuse: pending';
    usageDetail.textContent='Request usage pending';chatting=true;updateControls();renderAttachments();input.readOnly=true;feedback('ChatGPT is responding…');
    try{
      let linked:LinkedMessage[]=[],coverage:SourceCoverage[]|undefined;
      if(workspace&&connectedChat(read(),origin)){
        const prepared=prepareConnectedChat(read(),origin,messages.length);
        linked=prepared.messages.map(({cacheTtl,...message})=>cacheMode==='marked'&&cacheTtl?{...message,cacheTtl}:message);coverage=prepared.coverage;
        if(prepared.update){const update=prepared.update;workspace.change(world=>{const delta=locate(world,update.origin);if(!delta)throw Error('Delta node was removed.');delta.text=update.text;});}
        linked.unshift({after:0,content:EDIT_INSTRUCTION});
      }
      const breakpointCount=linked.filter(message=>message.cacheTtl).length;
      const requestWorld=read();renderLinked();
      await chat.sync(Number(account.value),visible);
      controller.signal.throwIfAborted();
      let length=0;
      const result=await chat.send(prompt,delta=>{
        if(!view.root.isConnected)return;
        if(!shown&&!target.state.doc.eq(before))throw Error('Document changed during generation.');
        length+=delta.length;if(length>200000)throw Error('Response exceeds the document size limit.');
        streaming=true;received+=delta;pending+=delta;if(timer===undefined)timer=setTimeout(flush,50);
      },controller.signal,Number(account.value),model.value,effort.value||undefined,position,(omitted,context)=>{if(context){const first=messages[context.start];const source=before.toString();contextAnchor=first?source.indexOf(first.content,first.from)+context.offset:replaceFrom;contextSource=source.slice(0,replaceFrom);contextButton.disabled=false;contextButton.textContent='Context '+Math.round(context.used/context.budget*100)+'%';contextButton.title=omitted?'Jump to first included text':'Jump to context start';}feedback('ChatGPT is responding… '+(context?'Context budget (conservative estimate): '+Math.round(context.used/context.budget*100)+'%. ':'')+(omitted?'Older context omitted or shortened ('+omitted+' messages).':''));},images,usage=>{
        usageReceived=true;
        lastCacheUsage=usage.cached===undefined?'Last request cache reuse: unavailable':'Last request cache reuse: '+usage.cached+' / '+(usage.input??'unknown')+' tokens'+(usage.input?' ('+Math.round(usage.cached/usage.input*100)+'%)':'');
        renderLinked();
        const fresh=usage.input!==undefined&&usage.cached!==undefined?usage.input-usage.cached:undefined;
        const usd=(v:number|undefined)=>v===undefined?'—':'$'+v.toFixed(6);
        const cacheRate=usage.input&&usage.cached!==undefined?' ('+Math.round(usage.cached/usage.input*100)+'%)':'';
        const cacheDetail=billing==='api'&&supportsManualCache()?' · '+(cacheMode==='off'?'Cache off':cacheMode==='marked'?breakpointCount+' marked prefixes':'Cache auto'):'';
        usageDetail.textContent=(billing==='api'?'API ':'Plan ')+requestModel+' · Input '+(usage.input??'—')+' · Fresh '+(fresh??'—')+' · Cached '+(usage.cached??'—')+cacheRate+cacheDetail+' · Output '+(usage.output??'—')+' · Reasoning '+(usage.reasoning??'—')+(billing==='api'?' · Writes '+(usage.cacheWrite??'—')+(usage.cacheWrite30m!==undefined||usage.cacheWrite12h!==undefined?' (30m '+(usage.cacheWrite30m??'—')+', 12h '+(usage.cacheWrite12h??'—')+')':'')+' · Est. '+usd(usage.cost)+' · Runtime '+usd(usage.sessionCost)+(usage.unknownCosts?' (+ '+usage.unknownCosts+' unknown)':''):'');
      },linked,billing,maxOutput,cacheMode);
      restore();
      if(controller.signal.aborted||!result||!view.root.isConnected)return;
      const node=locate(read(),origin);
      if(!node||JSON.stringify(inherited(node,read()).text??{version:1,content:[]})!==original||!target.state.doc.eq(before)){feedback('Document changed during generation. Response not inserted.');return;}
      const insert=(replaceFrom?'\n\n':'')+'**You**\n'+prompt+'\n\n**ChatGPT**\n'+result.text+'\n\n';
      
      target.dispatch({changes:{from:replaceFrom,to:at,insert},selection:{anchor:replaceFrom+insert.length},scrollIntoView:true});
      if(!failed){
        if(workspace&&coverage){workspace.session.publishContext(origin,coverage);const omitted=workspace.session.publish(origin,readEditProposals(requestWorld,origin,result.text));if(omitted)feedback('Review existing edits. '+omitted+' additional proposals were not queued.');}
        input.value='';if(override===undefined)attachments=[];send.disabled=true;send.textContent='Saving…';send.setAttribute('aria-label','Saving');
        try{await result.accept();}catch(error){if(view.root.isConnected)feedback('Reply saved to document; context not saved: '+(error instanceof Error?error.message:String(error)));}
      }
      if(result.limited)feedback('API output limit reached. Partial response saved.');
      input.focus();
     }catch(error){
      restore();
      if(view.root.isConnected){
        if(controller.signal.aborted){
          const node=locate(read(),origin);
          if(node&&JSON.stringify(inherited(node,read()).text??{version:1,content:[]})===original&&target.state.doc.eq(before)){
            const insert=(replaceFrom?'\n\n':'')+'**You**\n'+prompt+(received?'\n\n**ChatGPT**\n'+received:'')+'\n\n';
            {
              target.dispatch({changes:{from:replaceFrom,to:at,insert},selection:{anchor:replaceFrom+insert.length},scrollIntoView:true});
              if(!failed){input.value='';}
            }
          }
          feedback('ChatGPT generation stopped.');
        }else feedback(error instanceof Error?error.message:String(error));
      }
    }
    finally{if(!usageReceived)usageDetail.textContent='Request usage unavailable'+(billing==='api'?' (charges may still apply)':'');chatAbort=undefined;chatting=false;updateControls();renderAttachments();if(!chatPanel.hidden)renderLinked();input.readOnly=false;if(view.root.isConnected)refreshAppearance();}
  }
  const bindings: import('@codemirror/view').KeyBinding[] = [
      { key:'Escape',run: v => { if (headingMenu) { headingMenu.remove(); headingMenu=undefined; return true; } if (closeSearchPanel(v) || singleCursor(v)) return true; view.close(); return true; } },
      ...(localChat?[{key:'Mod-Enter',run:()=>{showChat(true);input.focus();return true;}}]:[]),
      ...documentFoldBindings,
      { key:'Mod-b',run:wrap('**') }, { key:'Mod-i',run:wrap('*') },
      { key:'Mod-ArrowUp',run:moveLines(-1) }, { key:'Mod-ArrowDown',run:moveLines(1) },
      { key:'Alt-Delete',run:deleteLines }, { key:'Mod-Delete',run:heading(0) },
      ...[1,2,3,4,5,6].map(n => ({ key:`Mod-F${n}`,run:heading(n) })), { key:'Mod-F7',run:chooseHeading },
      { key:'Mod-1',run:list('numbered') }, { key:'Mod-2',run:list('bullet') }, { key:'Mod-Shift-3',run:list('cycle') },
      { key:'Mod-Shift-4',run:wrap('~~') }, { key:'Mod-5',run:wrap('`') }, { key:'Alt-Mod-1',run:codeBlock },
      { key:'Mod-3',run:capitalizeSentence }, { key:'Mod-4',run:uppercaseSelection }, { key:'Alt-ArrowRight',run:regex },
      { key:'Mod-PageUp',run:font(1) }, { key:'Mod-PageDown',run:font(-1) },
      ...markdownKeymap, ...historyKeymap, ...searchKeymap, indentWithTab, ...defaultKeymap,
  ];
  const effectiveBindings=documentHistoryBindings(bindings,travelGlobalHistory);
  const shortcutMap=new Compartment();
  editor = new EditorView({ parent:host, state:EditorState.create({ doc:source.text, extensions:[
    EditorView.editorAttributes.of({'data-ui-paint-owner':'document'}),
    EditorState.transactionFilter.of(tr=>streaming&&tr.docChanged&&!syncing?[]:tr),
    EditorState.allowMultipleSelections.of(true), documentAiReview, documentContextSelection, glyphField.init(() => source.glyphs), glyphHistory, history(),compactDocumentPaste,documentBrackets,lexiconAnnotations(read),
    EditorView.clickAddsSelectionRange.of(event => event.altKey), documentMouseSelection(), drawSelection({drawRangeCursor:true,cursorBlinkRate:1000}), EditorView.lineWrapping, scrollPastEnd(),
    markdown({ extensions:[Strikethrough,TaskList,Table],addKeymap:false }), documentTablePresentation(read), codeFolding(), documentListLayout, documentWordCounter(view.setTitleDetail), documentPresentation(read),documentPalette,
    syntaxHighlighting(HighlightStyle.define([
      { tag:tags.strong,fontWeight:'var(--document-run-bold-weight)','--document-run-bold-weight':'var(--document-bold-weight, bold)',fontSynthesis:'weight','--document-run-bold-scale':'var(--document-bold-scale, 1)',fontSize:'calc(1em * var(--document-run-bold-scale))',WebkitTextStroke:'var(--document-bold-stroke, 0em currentColor)',paintOrder:'stroke fill' }, { tag:tags.emphasis,fontStyle:'italic' }, { tag:tags.strikethrough,textDecoration:'line-through' },
      { tag:tags.monospace,fontFamily:'ui-monospace, monospace',backgroundColor:'#ffffff08' },
      { tag:tags.heading1,fontSize:'calc(1.7em * var(--document-run-bold-scale, 1))',fontWeight:'var(--document-run-bold-weight, bold)' }, { tag:tags.heading2,fontSize:'calc(1.5em * var(--document-run-bold-scale, 1))',fontWeight:'var(--document-run-bold-weight, bold)' },
      { tag:tags.heading3,fontSize:'calc(1.3em * var(--document-run-bold-scale, 1))',fontWeight:'var(--document-run-bold-weight, bold)' }, { tag:tags.heading4,fontSize:'calc(1.15em * var(--document-run-bold-scale, 1))',fontWeight:'var(--document-run-bold-weight, bold)' },
      { tag:tags.heading5,fontWeight:'var(--document-run-bold-weight, bold)' }, { tag:tags.heading6,fontWeight:'var(--document-run-bold-weight, bold)' }, { tag:tags.processingInstruction,color:'var(--document-text-color)',textShadow:'var(--document-text-shadow)' },
    ])),
    search({ top:true }),
    shortcutMap.of(Prec.highest(keymap.of(remapDocumentBindings(effectiveBindings)))),

    EditorView.contentAttributes.of({ 'aria-label':'Node document',spellcheck:'true' }),
    EditorView.domEventHandlers({
      keydown: event => { event.stopPropagation(); return false; },
      copy:event => copy(event,false), cut:event => copy(event,true),
      paste:event => {
        const data = event.clipboardData?.getData(TEXT_CLIPBOARD); if (!data || !editor) return false;
        try {
          const text: unknown = JSON.parse(data); validateNodeText(text,new Set(read().nodes.map(n => JSON.stringify(n.origin))));
          const insert = toSource(text), edits: Edit[] = editor.state.selection.ranges.map(r => ({from:r.from,to:r.to,insert}));
          const changes = editor.state.changes(edits.map(e => ({from:e.from,to:e.to,insert:e.insert.text})));
          const ranges = edits.map(e => ({ anchor:changes.mapPos(e.from,-1)+insert.text.length,head:changes.mapPos(e.from,-1)+insert.text.length }));
          editor.dispatch(sourceTransaction(editor.state,edits,ranges)); event.preventDefault(); return true;
        } catch { return false; }
      },
    }),
    EditorView.updateListener.of(update => { if (update.docChanged) {save();queueSourceReview();} }),
    EditorView.theme({ '&':{ backgroundColor:'transparent',fontSize:'inherit',color:'inherit' },'.cm-content':{fontFamily:'inherit',padding:'0',minHeight:'120px'},'.cm-scroller':{overflow:'auto',fontFamily:'inherit'},'&.cm-focused':{outline:'none'},'.cm-cursorLayer':{mixBlendMode:'difference'},'.cm-cursor, &.cm-focused .cm-cursor':{borderLeft:'2px solid #ffffff',marginLeft:'-1px',filter:'brightness(0) invert(1)'},'&.cm-editor .cm-scroller > .cm-selectionLayer .cm-selectionBackground, &.cm-editor.cm-focused .cm-scroller > .cm-selectionLayer .cm-selectionBackground':{backgroundColor:'var(--document-highlight-fill)',outline:'1px solid var(--document-highlight-edge)',outlineOffset:'-1px',boxShadow:'var(--document-highlight-glow)'},'&.cm-editor .cm-searchMatch':{backgroundColor:'color-mix(in srgb,var(--document-highlight-fill),transparent 50%)'},'&.cm-editor .cm-searchMatch-selected':{backgroundColor:'var(--document-highlight-fill)',outline:'1px solid var(--document-highlight-edge)',boxShadow:'var(--document-highlight-glow)'},'.cm-panels':{backgroundColor:'#191c1b',color:'inherit'},'.cm-search':{fontSize:'calc(11px * var(--visual-text-scale, 1))',padding:'4px'},'.cm-search label':{display:'inline-flex'},'.cm-search input':{width:'90px'},'.cm-search input[type=checkbox]':{width:'auto'} }, {dark:true}),
  ] }) });
  releaseShortcuts=shortcuts.subscribe(()=>{if(editor)editor.dispatch({effects:shortcutMap.reconfigure(Prec.highest(keymap.of(remapDocumentBindings(effectiveBindings))))});});
  const labels=new Map(documentShortcutCatalog().map(item=>[item.id,item.label]));
  releaseActions=registerContextActions({label:'Document',owns:element=>view.root.contains(element),read:()=>{
    const seen=new Set<string>();return documentBindings(effectiveBindings).flatMap(({definition,binding})=>{if(seen.has(definition.id))return [];seen.add(definition.id);const label=labels.get(definition.id)??definition.label;return [{id:definition.id,defaultKey:definition.defaultKey,label,key:shortcutBinding('Document',definition.id,definition.defaultKey),run:()=>{if(editor){binding.run?.(editor);editor.focus();}}}];});
  }});
  let previousLexicon=workspaceLexicon(read()),previousGlyphs=createGlyphPresentation(read());
  const paintSession=createDocumentPaintSession(applyDocumentPaint);
  let laidOutPalette=false,laidOutTypography='';
  let gpuGlow:typeof palettePaint.gpuPixelGlow;
  function refreshAppearance(){
    if(editor&&!failed&&!syncing&&!streaming){
      const node=locate(read(),origin),latest=node&&inherited(node,read()),text=latest?.text;
      if(latest)view.setTitle(latest.label||'Document');
      const current=fromSource(sliceSource(editor.state));
      if(node&&JSON.stringify(current)!==JSON.stringify(text??{version:1,content:[]})){
        queueMicrotask(()=>{if(!view.root.isConnected||!editor||streaming)return;const world=read(),currentNode=locate(world,origin);if(!currentNode)return;const next=toSource(inherited(currentNode,world).text??{version:1,content:[]});syncing=true;try{editor.dispatch(editor.state.update(sourceRefreshSpec(editor.state,next),{annotations:Transaction.addToHistory.of(false)}));}finally{syncing=false;}});
      }
    }

    if(!locate(read(),origin))return;
    if(!chatPanel.hidden&&previousRelations!==read().relationships)renderLinked();
    if(sourceItems.length&&reviewRelations!==read().relationships)queueSourceReview();
    const dictionary=workspaceLexicon(read());if(dictionary!==previousLexicon){previousLexicon=dictionary;queueMicrotask(()=>{if(view.root.isConnected)editor?.dispatch({effects:refreshLexicon.of()});});}
    const glyphs=createGlyphPresentation(read());if(glyphs!==previousGlyphs){previousGlyphs=glyphs;queueMicrotask(()=>{if(view.root.isConnected)editor?.dispatch({effects:refreshDocumentGlyphs.of()});});}
    refreshPaint(read());
  }
  function refreshPaint(world:World){
    const node=readPaint(world,'nodes',origin);
    const color=brightHex(node.color!,node.brightness??1);
    host.style.setProperty('--document-highlight-fill',paintColor({...node,color}));
    host.style.setProperty('--document-highlight-edge',paintColor({color,opacity:node.opacity}));
    const rule=world.appearance?.imageColors?.default,palette=world.appearance?.text?.palette;
    const autoGlow=ruleAuto(rule,'textGlow')&&!palette?.debugPattern?palette?.colors[0]:undefined;
    host.style.setProperty('--document-highlight-glow',textGlowShadow(node.glow??0,paintColor({color:autoGlow??node.glowColor??color,opacity:node.opacity})));
    paintSession.render(readPaint(world,'nodeText',origin));
  }
  function applyDocumentPaint(paint:ResolvedPaint){
    setDOMTextPaint(host.style,paint);
    const size=documentFontPixels(paint,fontSizeOffset);
    host.style.fontSize=`${size}px`;
    host.style.setProperty('--document-text-color',host.style.color);
    host.style.setProperty('--document-text-shadow',host.style.textShadow);
    const singleFace=!!paint.font&&isImportedFont(paint.font);
    host.style.setProperty('--document-bold-scale',String(documentBoldScale(paint.embolden,singleFace)));
    host.style.setProperty('--document-bold-weight',singleFace?'normal':'bold');
    const stroke=documentBoldStroke(paint.embolden);
    host.style.setProperty('--document-bold-stroke',`${stroke.widthEm}em color-mix(in srgb, currentColor ${stroke.opacity*100}%, transparent)`);
    host.style.setProperty('--document-bold-stroke-opacity',String(stroke.opacity));
    const changed=palettePaint.render(paint);
    const palette=paint.palette??paint.fieldPalette??(palettePaint.enabled?paint.inactiveFieldPalette:undefined);
    const paletteKey=!!palette,typography=JSON.stringify([paint.font,size,paint.embolden]);
    const effects=[];
    if(paletteKey!==laidOutPalette){laidOutPalette=paletteKey;effects.push(setDocumentPalette.of(palette));}
    if(typography!==laidOutTypography){laidOutTypography=typography;effects.push(setDocumentInkTypography.of(typography));editor?.requestMeasure();}
    if(changed)effects.push(showDocumentPalette.of(palettePaint.enabled));
    const nextGlow=palettePaint.gpuPixelGlow;
    if(gpuGlow!==nextGlow){gpuGlow=nextGlow;effects.push(useDocumentGpuGlow.of(gpuGlow));}
    if(effects.length)editor?.dispatch({effects});
    else if(gpuGlow&&editor)editor.plugin(documentPalette)?.gpuGlow?.requestPosition();
  }
  function revealSearchMatch(value:string){
    if(!editor)return;
    const pattern=documentSearchPattern(value),match=pattern&&firstDocumentMatch(pattern,editor.state.doc.toString());
    if(match){
      const unfold=[];
      const folds=foldedRanges(editor.state).iter(match.from);
      for(;folds.value&&folds.from<match.to;folds.next())if(folds.to>match.from)unfold.push(unfoldEffect.of({from:folds.from,to:folds.to}));
      const query=new SearchQuery({search:value,literal:true});
      editor.dispatch({selection:{anchor:match.from,head:match.to},effects:[...unfold,setSearchQuery.of(query),EditorView.scrollIntoView(match.from,{y:'center'})]});
    }
    editor.focus();
  }
  function revealLinked(focus:LinkedFocus){
    if(!editor)return;
    let from=0,to=0;
    if(focus.kind==='select-context'){
      if(editor.state.field(glyphField).length){feedback('Passage selection currently requires a document without glyphs.');return;}
      if(!workspace)return;
      try{if(!connectedChat(read(),focus.owner)?.sources.some(s=>JSON.stringify(s.node.origin)===JSON.stringify(origin)))throw Error('Source connection is missing.');}catch(error){feedback(error instanceof Error?error.message:String(error));return;}
      contextOwner=focus.owner;excludeContext=false;renderContextTools();paintContext();editor.focus();return;
    }else if(focus.kind==='context'){
      const expected=focus.source.expected;
      if(!focus.source.included||!expected||JSON.stringify(fromSource(sliceSource(editor.state)))!==JSON.stringify(expected)){feedback('Source changed since the last request. Send again to refresh context.');return;}
      from=focus.source.ranges?.[0]?.from??0;to=focus.source.ranges?.[0]?.to??editor.state.doc.length;
    }else{
      const item=workspace?.session.forSource(origin).find(value=>value.id===focus.item.id);
      const range=item&&!editor.state.field(glyphField).length?sourceReviewRange(item,editor.state.doc.toString()):undefined;
      if(!range){feedback('Edit is stale or no longer pending.');return;}preferredReview=item?.id;queueSourceReview();from=range.from;to=range.to;
    }
    const effects=[];const folds=foldedRanges(editor.state).iter(from);
    for(;folds.value&&folds.from<=to;folds.next())if(folds.to>=from)effects.push(unfoldEffect.of({from:folds.from,to:folds.to}));
    editor.dispatch({selection:{anchor:to,head:from},effects:[...effects,EditorView.scrollIntoView(from,{y:'center'})]});editor.focus();
  }
  if(workspace){releaseReviews=workspace.session.subscribe(origin,refreshLinkedSession);refreshLinkedSession();}
  refreshAppearance();if(localChat&&connectedChat(read(),origin))showChat(true);queueMicrotask(()=>{if(view.root.isConnected)editor?.dispatch({effects:refreshLexicon.of()});}); return {...view,refreshAppearance,revealSearchMatch,revealLinked,canApplyAiEdit:()=>!failed&&!streaming&&!chatting,previewAppearance:refreshPaint};
}

const DOCUMENT_SHORTCUT_LABELS:Record<string,string>={'Mod-Enter':'Focus ChatGPT message','Alt-1':'Fold all headings','Alt-2':'Unfold all headings','Mod-b':'Bold','Mod-i':'Italic','Mod-ArrowUp':'Move line up','Mod-ArrowDown':'Move line down','Alt-Delete':'Delete line','Mod-Delete':'Remove heading','Mod-F7':'Choose heading','Mod-1':'Numbered list','Mod-2':'Bullet list','Mod-Shift-3':'Cycle list','Mod-Shift-4':'Strikethrough','Mod-5':'Inline code','Alt-Mod-1':'Code block','Mod-3':'Capitalize','Mod-4':'Uppercase','Alt-ArrowRight':'Regex search','Mod-PageUp':'Increase font size','Mod-PageDown':'Decrease font size','Escape':'Close / cancel'};
export function documentShortcutCatalog(){
 const custom=Object.entries(DOCUMENT_SHORTCUT_LABELS).map(([key,label])=>({key,run:Object.assign(()=>true,{shortcutLabel:label})}));
 const headings=[1,2,3,4,5,6].map(n=>({key:`Mod-F${n}`,run:Object.assign(()=>true,{shortcutLabel:`Heading ${n}`})}));
 const seen=new Set<string>();return documentBindings([...custom,...headings,...markdownKeymap,...historyKeymap,...searchKeymap,indentWithTab,...defaultKeymap]).filter(({definition})=>{if(seen.has(definition.id))return false;seen.add(definition.id);return true;}).map(({definition,binding})=>({...definition,label:(binding.run as {shortcutLabel?:string})?.shortcutLabel??definition.label}));
}
