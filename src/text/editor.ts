import {documentChat} from './documentChat.ts';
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

export function editDocument(origin: Origin, read: () => World, commit: (text: NodeText) => void, feedback: (message: string) => void, closed?: () => void) {
  const current = locate(read(), origin); if (!current) return;
  let releaseActions:(()=>void)|undefined;
  let releaseShortcuts:(()=>void)|undefined,releasePalette:(()=>void)|undefined;
  let syncing=false,failed = false, editor: EditorView | undefined;
  let streaming=false,chatAbort:AbortController|undefined,connectionAbort:AbortController|undefined;
  const actual = inherited(current, read()), source = toSource(actual.text ?? { version: 1, content: [] });
  const view = panel(actual.label || 'Document', () => {
    if (failed) { save(); if (failed && !confirm('These document changes could not be saved. Close and discard them?')) return false; }
    chatAbort?.abort();connectionAbort?.abort();releaseActions?.();releaseShortcuts?.();releasePalette?.();editor?.destroy(); closed?.();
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
    Edit:['M12 20h9','M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z'],
    Regenerate:['M20 7v5h-5','M4 17v-5h5','M5.5 9A7 7 0 0 1 18 6l2 3','M4 15l2 3a7 7 0 0 0 12.5-3'],
    Branches:['M6 3v12a4 4 0 0 0 4 4h2','M6 9h8a4 4 0 0 0 4-4','M18 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4','M15 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4'],
    Copy:['M8 8h12v13H8z','M16 8V3H4v13h4'],
    Send:['M12 20V4','m5 11 7-7 7 7'],
    Stop:['M6 6h12v12H6z'],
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
  const connect=makeButton('Refresh'),add=makeButton('Add account'),reconnect=makeButton('Reconnect'),remove=makeButton('Remove'),fresh=makeButton('New chat');
  const accountToggle=makeButton('Account'),accountPanel=document.createElement('div');
  accountPanel.className='document-chat-account';accountPanel.hidden=true;
  setIcon(accountToggle,'Account');accountToggle.setAttribute('aria-expanded','false');
  accountToggle.onclick=()=>{accountPanel.hidden=!accountPanel.hidden;accountToggle.setAttribute('aria-expanded',String(!accountPanel.hidden));};
  accountPanel.append(connect,account,add,reconnect,remove);
  setIcon(send,'Send');
  const options=(select:HTMLSelectElement,items:{value:string;label:string}[])=>select.replaceChildren(...items.map(item=>new Option(item.label,item.value)));
  let models:Awaited<ReturnType<typeof chat.models>>=[],accounts:Awaited<ReturnType<typeof chat.accounts>>['accounts']=[],loading=false;
  const selectedAccount=()=>accounts.find(a=>String(a.index)===account.value);
  function updateControls(){
    const busy=chatting||loading;
    account.disabled=model.disabled=effort.disabled=connect.disabled=busy;
    fresh.disabled=busy||!selectedAccount()?.connected;
    add.disabled=busy&&!connectionAbort;add.textContent=connectionAbort?'Cancel':'Add account';
    reconnect.disabled=remove.disabled=busy||!selectedAccount();
    send.disabled=loading||(!chatting&&!model.value);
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
    options(account,[{value:'',label:'Select account'},...accounts.map(a=>({value:String(a.index),label:a.name+(a.connected?'':' (sign in required)')}))]);
    const next=preferred??data.selection?.account??accounts.find(a=>a.connected)?.index??accounts[0]?.index;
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
      await refreshMessages();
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
      if(action==='remove')feedback(data.revoked?'ChatGPT connection removed.':'Connection removed locally; remote revocation not confirmed.');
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
  connect.onclick=()=>{void configure(true);};
  add.onclick=()=>{if(connectionAbort){connectionAbort.abort();return;}void manage('add');};
  reconnect.onclick=()=>{void manage('reconnect');};
  remove.onclick=()=>{void manage('remove');};
  account.onchange=()=>{void configure(false);};
  model.onchange=()=>{selectModel();void remember();};
  effort.onchange=()=>{void remember();};
  fresh.onclick=async()=>{
    if(loading||chatting||!selectedAccount()?.connected)return;
    loading=true;updateControls();
    try{if(editor?.state.doc.length&&!confirm('Clear this document and start a new conversation?'))return;await chat.reset(Number(account.value));if(editor)editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:''}});await refreshMessages();if(view.root.isConnected){feedback('New ChatGPT conversation.');input.focus();}}
    catch(error){if(view.root.isConnected)feedback(error instanceof Error?error.message:String(error));}
    finally{loading=false;updateControls();}
  };
  const messagePicker=document.createElement('select');messagePicker.setAttribute('aria-label','Conversation message');
  const editMessage=makeButton('Edit'),regenerate=makeButton('Regenerate'),copyMessage=makeButton('Copy'),branches=makeButton('Branches');
  setIcon(editMessage,'Edit');setIcon(regenerate,'Regenerate');setIcon(copyMessage,'Copy');setIcon(branches,'Branches');
  let turns:{role:string;content:string}[]=[],savedBranches:{id:string;preview:string}[]=[];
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
  function refreshVisible(){
    const previous=messagePicker.value;
    turns=visibleMessages(editor?.state.doc.toString()??'').map(({role,content})=>({role,content}));
    options(messagePicker,turns.map((t,i)=>({value:String(i),label:(t.role==='user'?'You: ':'ChatGPT: ')+t.content.slice(0,50)})));
    messagePicker.value=turns[Number(previous)]&&previous!==''?previous:String(turns.length-1);
  }
  async function refreshMessages(){
    if(!selectedAccount()?.connected)return;
    const state=await chat.inspect(Number(account.value));
    if(!view.root.isConnected)return;
    savedBranches=state.branches;refreshVisible();
  }
  copyMessage.onclick=()=>{const t=turns[Number(messagePicker.value)];if(t)void navigator.clipboard.writeText(t.content).catch(()=>feedback('Could not copy message.'));};
  editMessage.onclick=()=>{
    if(chatting||loading)return;
    const n=Number(messagePicker.value),t=turns[n];
    if(!t||t.role!=='user')return;
    const value=window.prompt('Edit message and resend',t.content);
    if(value?.trim())void sendChat(value.trim(),n);
  };
  regenerate.onclick=()=>{
    if(chatting||loading)return;
    const n=Number(messagePicker.value),t=turns[n];
    if(!t)return;
    let p=n;while(p>=0&&turns[p].role!=='user')p--;
    if(p>=0)void sendChat(turns[p].content,p);
  };
  branches.onclick=async()=>{
    if(chatting||loading)return;
    if(!savedBranches.length){feedback('No alternate conversation branches.');return;}
    const pick=window.prompt(savedBranches.map((b,i)=>(i+1)+'. '+b.preview).join('\\n'),'1');
    const b=savedBranches[Number(pick)-1];if(pick===null||!b)return;
    try{
      await chat.sync(Number(account.value),turns);
      await chat.branch(Number(account.value),b.id);
      const state=await chat.inspect(Number(account.value));
      if(editor&&view.root.isConnected){
        const insert=state.turns.map(t=>'**'+(t.role==='user'?'You':'ChatGPT')+'**\n\n'+t.content).join('\n\n');
        editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert}});
      }
      await refreshMessages();feedback('Conversation branch switched.');
    }
    catch(error){feedback(error instanceof Error?error.message:String(error));}
  };
  controls.append(accountToggle,model,effort,fresh,messagePicker,editMessage,regenerate,copyMessage,branches,accountPanel);
  controls.addEventListener('keydown',event=>event.stopPropagation());
  composer.append(input,send);
  const chatPanel=document.createElement('div');chatPanel.className='document-chat-panel';chatPanel.hidden=true;
  const chatToggle=makeButton('');chatToggle.className='document-chat-toggle';chatToggle.title='ChatGPT';chatToggle.setAttribute('aria-label','Toggle ChatGPT');chatToggle.setAttribute('aria-expanded','false');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 32 32');svg.setAttribute('aria-hidden','true');
  for(let i=0;i<6;i++){const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M16 5.5 C9 1 3 8 7 14 L16 19 L21 16');path.setAttribute('transform','rotate('+(i*60)+' 16 16)');path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','2.1');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');svg.append(path);}
  chatToggle.append(svg);
  fresh.title='New chat';fresh.setAttribute('aria-label','New chat');fresh.classList.add('document-chat-icon');fresh.replaceChildren(svg.cloneNode(true));
  let chatConfigured=false;
  function showChat(open:boolean){chatPanel.hidden=!open;chatToggle.setAttribute('aria-expanded',String(open));if(open&&!chatConfigured){chatConfigured=true;void configure(true);}}
  chatToggle.onclick=()=>showChat(chatPanel.hidden);
  chatPanel.append(controls,composer);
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
    const target=editor;
    const prompt=override??input.value.trim();
    if(!prompt){input.focus();return;}
    if(prompt.includes('\ufffc')){feedback('Select plain text without glyphs for ChatGPT.');return;}
    const before=target.state.doc,at=before.length,selection=target.state.selection;
    const prefix=(at?'\n\n':'')+'**You**\n\n'+prompt+'\n\n**ChatGPT**\n\n';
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
    chatting=true;updateControls();input.readOnly=true;feedback('ChatGPT is responding…');
    try{
      await chat.sync(Number(account.value),visible);
      controller.signal.throwIfAborted();
      let length=0;
      const result=await chat.send(prompt,delta=>{
        if(!view.root.isConnected)return;
        if(!shown&&!target.state.doc.eq(before))throw Error('Document changed during generation.');
        length+=delta.length;if(length>200000)throw Error('Response exceeds the document size limit.');
        streaming=true;received+=delta;pending+=delta;if(timer===undefined)timer=setTimeout(flush,50);
      },controller.signal,Number(account.value),model.value,effort.value||undefined,position,omitted=>{if(omitted)feedback('ChatGPT is responding… Older context omitted or shortened ('+omitted+' messages).');});
      restore();
      if(controller.signal.aborted||!result||!view.root.isConnected)return;
      const node=locate(read(),origin);
      if(!node||JSON.stringify(inherited(node,read()).text??{version:1,content:[]})!==original||!target.state.doc.eq(before)){feedback('Document changed during generation. Response not inserted.');return;}
      const insert=(replaceFrom?'\n\n':'')+'**You**\n\n'+prompt+'\n\n**ChatGPT**\n\n'+result.text+'\n\n';
      
      target.dispatch({changes:{from:replaceFrom,to:at,insert},selection:{anchor:replaceFrom+insert.length},scrollIntoView:true});
      if(!failed){
        input.value='';send.disabled=true;send.textContent='Saving…';send.setAttribute('aria-label','Saving');
        try{await result.accept();await refreshMessages();}catch(error){if(view.root.isConnected)feedback('Reply saved to document; context not saved: '+(error instanceof Error?error.message:String(error)));}
      }
      input.focus();
     }catch(error){
      restore();
      if(view.root.isConnected){
        if(controller.signal.aborted){
          const node=locate(read(),origin);
          if(node&&JSON.stringify(inherited(node,read()).text??{version:1,content:[]})===original&&target.state.doc.eq(before)){
            const insert=(replaceFrom?'\n\n':'')+'**You**\n\n'+prompt+(received?'\n\n**ChatGPT**\n\n'+received:'')+'\n\n';
            {
              target.dispatch({changes:{from:replaceFrom,to:at,insert},selection:{anchor:replaceFrom+insert.length},scrollIntoView:true});
              if(!failed){input.value='';refreshVisible();}
            }
          }
          feedback('ChatGPT generation stopped.');
        }else feedback(error instanceof Error?error.message:String(error));
      }
    }
    finally{chatAbort=undefined;chatting=false;updateControls();input.readOnly=false;if(view.root.isConnected)refreshAppearance();}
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
    EditorState.allowMultipleSelections.of(true), glyphField.init(() => source.glyphs), glyphHistory, history(),compactDocumentPaste,documentBrackets,lexiconAnnotations(read),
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
    EditorView.updateListener.of(update => { if (update.docChanged) {save();if(!streaming&&!syncing)refreshVisible();} }),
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
  refreshAppearance();queueMicrotask(()=>{if(view.root.isConnected)editor?.dispatch({effects:refreshLexicon.of()});}); return {...view,refreshAppearance,revealSearchMatch,previewAppearance:refreshPaint};
}

const DOCUMENT_SHORTCUT_LABELS:Record<string,string>={'Mod-Enter':'Focus ChatGPT message','Alt-1':'Fold all headings','Alt-2':'Unfold all headings','Mod-b':'Bold','Mod-i':'Italic','Mod-ArrowUp':'Move line up','Mod-ArrowDown':'Move line down','Alt-Delete':'Delete line','Mod-Delete':'Remove heading','Mod-F7':'Choose heading','Mod-1':'Numbered list','Mod-2':'Bullet list','Mod-Shift-3':'Cycle list','Mod-Shift-4':'Strikethrough','Mod-5':'Inline code','Alt-Mod-1':'Code block','Mod-3':'Capitalize','Mod-4':'Uppercase','Alt-ArrowRight':'Regex search','Mod-PageUp':'Increase font size','Mod-PageDown':'Decrease font size','Escape':'Close / cancel'};
export function documentShortcutCatalog(){
 const custom=Object.entries(DOCUMENT_SHORTCUT_LABELS).map(([key,label])=>({key,run:Object.assign(()=>true,{shortcutLabel:label})}));
 const headings=[1,2,3,4,5,6].map(n=>({key:`Mod-F${n}`,run:Object.assign(()=>true,{shortcutLabel:`Heading ${n}`})}));
 const seen=new Set<string>();return documentBindings([...custom,...headings,...markdownKeymap,...historyKeymap,...searchKeymap,indentWithTab,...defaultKeymap]).filter(({definition})=>{if(seen.has(definition.id))return false;seen.add(definition.id);return true;}).map(({definition,binding})=>({...definition,label:(binding.run as {shortcutLabel?:string})?.shortcutLabel??definition.label}));
}
