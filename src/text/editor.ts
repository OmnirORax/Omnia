import {sentAttachmentRows,openSentFile} from './sentAttachments.ts';
import {capabilities} from '../core/capabilities.ts';
import {builderTitles} from './builderTitles.ts';
import {builderUnread} from './builderUnread.ts';
import {createPathIcon} from '../ui/pathIcon.ts';
import 'katex/dist/katex.min.css';
import {bindDropdown} from '../ui/dropdown.ts';
import {bindOperationValueControl} from '../ui/operationValueControl.ts';
import {chatPanelSession} from './chatPanelSession.ts';
import {builderIconPath} from './builderIcon.ts';
import {BUILDER_BRIDGE_REVISION,openVisualizationSettings,sendBuilder,openBuilderUpload,canFollowUp,sendBuilderFollowUp,subscribeBuilder,listBuilderTabs,createBuilderTab,branchBuilderResponse,builderPickerQueue,requestBuilderPicker,readBuilderAloud,renameBuilderChat,startBuilderVoice,toggleBuilderActivity,toggleBuilderTaskActivity,isBuilderDiagnosticProgress,stopBuilderNative,abandonBuilderManual,checkBuilderHistory,importBuilderHistory,type BuilderChatMode,type BuilderImportScope,type BuilderImportedTurn,type BuilderSyncEvent,type BuilderPickerState,type ActivityTreeNode} from './webBuilder.ts';
import {builderMessageBodyRange,builderSentText,builderResponseRanges,builderHistoryReconciliation,readBuilderHistoryOwnership,interruptedBuilderTurn,readInterruptedBuilderTurn,locateInterruptedBuilderTurn,type InterruptedBuilderTurn,type BuilderHistoryOwnership,type BuilderResponseRange} from './builderResponseActions.ts';
import {responseWidgetChanges,responseWidgetIds,responseWidgetContentChanges} from './responseWidgets.ts';
import {documentChat,type ChatPrefix,type UsageLedger,type UsageTotal} from './documentChat.ts';
import {isConnectedDelta,connectedChat,prepareConnectedChat,setConnectedContextFrozen,syncConnectedChat,toggleConnectedSource,consolidateConnectedChat,visibleEditReply,readEditProposals,applyEditProposal,proposalRange,textPatch,contextSelection,setContextSelection,connectedChatIndicators,setConnectedCacheTtl,EDIT_INSTRUCTION,type CacheTtl,type ContextRange,type SourceCoverage,type LinkedMessage} from './connectedChat.ts';
import type {createConnectedChatSession,ReviewItem,LinkedFocus} from './connectedChatSession.ts';
import {documentAiReview,setReviewSpans,type ReviewSpan} from './documentAiReview.ts';
import {documentContextSelection,setContextMarks} from './documentContextSelection.ts';
import {ruleAuto} from '../scene/autoColors.ts';
import {documentPalette,showDocumentPalette,setDocumentPalette,setDocumentInkTypography,createDocumentPalettePaint,useDocumentGpuGlow} from './palettePresentation.ts';
import {createDocumentPaintSession} from './paintSession.ts';
import {documentFontPixels,paintColor,type ResolvedPaint} from '../properties/visual.ts';
import {documentHistoryBindings} from './historyBindings.ts';
import {createDocumentStreamPreview} from './documentStreamPreview.ts';
import {documentListLayout} from './listLayout.ts';
import {documentWordCounter} from './wordCount.ts';
import {documentFoldBindings} from './folding.ts';
import {compactDocumentPaste} from './clipboard.ts';
import {documentBlockPresentation} from './codeBlockControls.ts';
import {documentUnderline} from './underline.ts';
import {documentAutocorrect,rememberCorrectionTarget} from './autocorrect.ts';
import {documentMathSyntax} from './mathSyntax.ts';
import {documentMathPresentation} from './mathPresentation.ts';
import {bindFileDrop} from './attachmentDrop.ts';
import {travelGlobalHistory} from '../core/universalHistory';
import {registerContextActions} from '../ui/contextActions';
import {shortcuts,shortcutBinding} from '../ui/shortcuts';
import {documentBindings,remapDocumentBindings} from './shortcutBindings';
import {documentBrackets} from './brackets.ts';
import {lexiconAnnotations,workspaceLexicon,refreshLexicon} from './lexicon.ts';
import { builderDisclosurePosition, documentDisclosure } from './documentDisclosure.ts';
import { EditorState, Transaction, Prec, Compartment, type StateCommand } from '@codemirror/state';
import { EditorView, WidgetType, drawSelection, keymap, scrollPastEnd } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo } from '@codemirror/commands';
import { markdown, markdownKeymap } from '@codemirror/lang-markdown';
import { Autolink, Strikethrough, Table, TaskList } from '@lezer/markdown';
import { HighlightStyle, syntaxHighlighting, codeFolding, foldedRanges, unfoldEffect } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { closeSearchPanel, getSearchQuery, openSearchPanel, search, searchKeymap, SearchQuery, setSearchQuery } from '@codemirror/search';
import {brightHex} from '../composer/runtime/appearance/resolve.ts';
import {textGlowShadow} from '../properties/textGlow.ts';
import { readPaint } from '../core/appearance.ts';
import { nativeDocumentTextPaint,setDOMTextPaint } from '../ui/appearance.ts';
import { documentBoldStroke } from '../properties/embolden.ts';
import { isImportedFont } from '../properties/importedFont.ts';
import { panel, placeDocumentPanel, revealDocumentPanel, scheduleWindowPlacement} from '../ui/panel.ts';
import { TEXT_CLIPBOARD } from './dom.ts';
import { normalizeText, plainNodeText, validateNodeText, type NodeText, type TextPart } from './model.ts';
import type { Origin, World } from '../core/model.ts';
import { inherited } from '../core/lattice.ts';
import { locate,addStructure } from '../core/model.ts';
import { fromSource, glyphField, glyphHistory, sliceSource, sourceTransaction, sourceRefreshSpec, toSource, type Edit } from './source.ts';
import { capitalizeSentence, uppercaseSelection, codeBlock, deleteLines, heading, list, moveLines, singleCursor, wrap } from './commands.ts';
import { documentMouseSelection } from './mouse.ts';
import {createGlyphPresentation} from '../omnic/presentation.ts';
import { documentPresentation,documentTablePresentation,refreshDocumentGlyphs,documentBuilderContext,documentMessageCollapseState,setAllDocumentMessagesCollapsed,areAllDocumentMessagesCollapsed } from './presentation.ts';
import { documentSearchPattern,firstDocumentMatch } from './worldSearch.ts';

export function editDocument(origin: Origin, read: () => World, commit: (text: NodeText, isolated?:boolean,generated?:{from:number;insert:string}) => void, feedback: (message: string) => void, closed?: () => void,workspace?:{change:(edit:(world:World)=>void)=>void;session:ReturnType<typeof createConnectedChatSession>;open:(origin:Origin,focus?:LinkedFocus)=>void;highlight:(origins:Origin[])=>void;canReview:(node:string)=>boolean;add:(after:number)=>void}) {
  const current = locate(read(), origin); if (!current) return;
  let releaseActions:(()=>void)|undefined,releaseReviews:(()=>void)|undefined,releaseDraftDrop:(()=>void)|undefined;
  let releaseShortcuts:(()=>void)|undefined,releasePalette:(()=>void)|undefined;
  let syncing=false,isolatedSave=false,failed = false, editor: EditorView | undefined, draftEditor: EditorView | undefined;
  let managedDelta=isConnectedDelta(read(),origin),deltaUnlocked=false;
  const deltaLocked=()=>managedDelta&&!deltaUnlocked;
  const deltaAccess=new Compartment();
  let generatedSave:{from:number;insert:string}|undefined;
  let closePending=false;
  let streaming=false,chatAbort:AbortController|undefined,connectionAbort:AbortController|undefined,diagnosticsAbort:AbortController|undefined;
  function setStreaming(active:boolean){streaming=active;}
  function finishDeferredClose(){if(closePending&&!chatting){closePending=false;view.close();}}
  const actual = inherited(current, read()), source = toSource(actual.text ?? { version: 1, content: [] });
  const view = panel(actual.label || 'Document', () => {
    if(chatting){builderUnread.close(builderDocumentId);closePending=true;view.suspend();return false;}
    if (failed) { save(); if (failed && !confirm('These document changes could not be saved. Close and discard them?')) return false; }
    document.removeEventListener("visibilitychange",acknowledgeReply);builderUnread.close(builderDocumentId);
    setStreaming(false);speedControl();builderPowerControl();builderDropdown.dispose();builderTabDropdown.dispose();builderImportDropdown.dispose();releaseDraftDrop?.();releaseDraftDrop=undefined;clearTimeout(builderLinkRetry);stopBuilderSync?.();chatAbort?.abort();imageGenerationAbort?.abort();githubConnectAbort?.abort();connectionAbort?.abort();diagnosticsAbort?.abort();releaseActions?.();releaseReviews?.();releaseShortcuts?.();releasePalette?.();draftPalettePaint?.dispose();editor?.destroy(); draftEditor?.destroy(); draftEditor=undefined; closed?.();
  },'default','edge');
  view.root.classList.add('node-document-panel');
  scheduleWindowPlacement(()=>{
    placeDocumentPanel(view.root);
    if(!view.root.dataset.historyPlacement){revealDocumentPanel(view.root);if(!document.hidden)builderUnread.open(builderDocumentId);}
  });
  const savedDocument = (state: EditorState) => fromSource(sliceSource(state));
  function save(isolate=false) {
    if (!editor||syncing||streaming) return;
    try {
      const text = savedDocument(editor.state);syncing=true;try{commit(text,isolatedSave||isolate,generatedSave);failed=false;}finally{syncing=false;}
    } catch (error) { failed = true; feedback(error instanceof Error ? error.message : String(error)); }
  }
  const host = document.createElement('div');host.className = 'document-content';view.body.append(host);const palettePaint=createDocumentPalettePaint(view.root,true,host);releasePalette=palettePaint.dispose;
  host.addEventListener('keydown',event=>{if(event.key==='Escape'&&event.repeat){event.preventDefault();event.stopImmediatePropagation();}},true);
  const run = (command: StateCommand, target=editor) => { if (target) { command(target); target.focus(); } };
  let headingMenu: HTMLElement | undefined;
  const chooseHeading = (target:EditorView) => {
    headingMenu?.remove(); headingMenu = document.createElement('div'); headingMenu.className = 'document-tools';
    for (let level = 0; level <= 6; level++) { const b = document.createElement('button'); b.textContent = level ? `H${level}` : '¶'; b.onclick = () => { run(heading(level),target); headingMenu?.remove(); headingMenu = undefined; }; headingMenu.append(b); }
    (target===draftEditor?draftHost:host).before(headingMenu); return true;
  };
  let fontSizeOffset = 0;
  const font = (delta: number) => () => { const paint=readPaint(read(),'nodeText',origin); fontSizeOffset=documentFontPixels(paint,documentFontPixels(paint,fontSizeOffset)-documentFontPixels(paint)+delta)-documentFontPixels(paint); applyDocumentPaint(paint); return true; };
  const regex = (target:EditorView) => {
    const q = getSearchQuery(target.state); target.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search:q.search,replace:q.replace,caseSensitive:q.caseSensitive,regexp:true })) });
    return openSearchPanel(target);
  };
  const copy = (event: ClipboardEvent, cut: boolean) => {
    if (!editor || !event.clipboardData) return false;
    const parts: TextPart[] = []; let ranges: {from:number;to:number}[] = editor.state.selection.ranges.filter(r => !r.empty);
    if (!ranges.length) { const seen = new Set<number>(); ranges = editor.state.selection.ranges.flatMap(r => { const line = editor!.state.doc.lineAt(r.head); if (seen.has(line.number)) return []; seen.add(line.number); return [{from:line.from,to:Math.min(editor!.state.doc.length,line.to+1)}]; }); }
    for (const range of ranges) { if (parts.length && !String(parts.at(-1)).endsWith('\n')) parts.push('\n'); parts.push(...fromSource(sliceSource(editor.state, range.from, range.to)).content); }
    const text = normalizeText(parts); event.clipboardData.setData(TEXT_CLIPBOARD, JSON.stringify(text)); const labels=new Map(read().nodes.map(node=>[JSON.stringify(node.origin),node.label]));event.clipboardData.setData('text/plain', plainNodeText(text,id=>labels.get(id))); event.preventDefault();
    if (cut&&!deltaLocked()) editor.dispatch(sourceTransaction(editor.state, ranges.map(r => ({ from:r.from,to:r.to,insert:toSource({version:1,content:[]}) }))));
    return true;
  };
  const deltaTools=document.createElement('div');deltaTools.className='document-tools';
  const deltaToggle=document.createElement('button');deltaToggle.type='button';deltaTools.append(deltaToggle);host.before(deltaTools);
  function updateDeltaAccess(){
    deltaTools.hidden=!managedDelta;
    deltaToggle.textContent=deltaLocked()?'Delta · Read only · Unlock':'Delta · Editing · Lock';
    if(editor&&editor.state.readOnly!==deltaLocked())editor.dispatch({effects:deltaAccess.reconfigure(EditorState.readOnly.of(deltaLocked()))});
  }
  deltaToggle.onclick=()=>{if(!managedDelta)return;if(!deltaUnlocked&&!confirm('Advanced editing: manual changes can corrupt AI context and invalidate cached input. Unlock this Delta document until it is locked or closed?'))return;deltaUnlocked=!deltaUnlocked;updateDeltaAccess();};
  updateDeltaAccess();
  const builderDocumentId=JSON.stringify(origin);const chat=documentChat(origin);let chatting=false,builderRunning=false;
  let builderConnectionLabel='',builderConversationTitle='';
  let stopBuilderSync:(()=>void)|undefined,builderLinked=false,builderLinkWanted=false,builderLinkRetry:ReturnType<typeof setTimeout>|undefined;
  const localChat=import.meta.env.DEV&&['127.0.0.1','localhost','[::1]'].includes(location.hostname);
  const composer=document.createElement('div');composer.className='document-chat-composer';
  const draftHost=document.createElement('div');draftHost.className='document-content document-chat-draft';
  releaseDraftDrop=localChat?bindFileDrop(view.root,files=>{void addAttachmentFiles(files);}):undefined;
  let draftPalettePaint:ReturnType<typeof createDocumentPalettePaint>|undefined;
  let lastDocumentPaint:ResolvedPaint|undefined;
  let draftHint=true;
  const draftText=()=>draftHint?'':draftEditor?.state.doc.toString()??'';
  function clearDraft(){
    if(!draftEditor?.state.doc.length)return;
    draftHint=!draftEditor.hasFocus;
    draftEditor.setState(createDraftState());
    refreshDraftPaint();
    updateControls();
  }
  const send=document.createElement('button');send.type='button';
  const nativeStopButton=document.createElement('button');nativeStopButton.type='button';nativeStopButton.hidden=true;
  let followUpPending=false;
  let nativeBusy=false,captureSawNative=false,captureSubmitted=false,nativeIdleSince=0;
  const resetNativeCapture=()=>{captureSawNative=nativeBusy;captureSubmitted=false;nativeIdleSince=0;};
  const builderButton=document.createElement('button');builderButton.type='button';builderButton.textContent='Builder';builderButton.title='Send using the model selected in the paired ChatGPT Web tab';builderButton.hidden=location.origin!=='http://127.0.0.1:5174';
  const builderSyncButton=document.createElement('button');builderSyncButton.type='button';builderSyncButton.hidden=builderButton.hidden;
  let creatingBuilderTab=false,builderNewTabPending=false,branchPending=false;
  const chatSubtitle=document.createElement('span');chatSubtitle.className='document-chat-subtitle';chatSubtitle.dir='auto';
  let documentName=actual.label?.trim()||'';
  let inheritNodeName=false;
  function renamePairedChat(event:MouseEvent){
    if(!builderLinked||!builderConversationTitle)return;
    event.preventDefault();event.stopPropagation();
    const title=window.prompt('Rename ChatGPT chat',builderConversationTitle)?.trim();
    if(!title||title===builderConversationTitle)return;
    if(title.length>200){feedback('Chat titles can contain up to 200 characters.');return;}
    inheritNodeName=false;
    if(!renameBuilderChat(builderDocumentId,title))feedback('Reconnect the ChatGPT tab to rename it.');
  }
  function applyWebsiteTitle(title:string){
    if(!workspace||!builderLinked||managedDelta||!title)return;
    inheritNodeName=false;
    const current=locate(read(),origin);
    if(!current||inherited(current,read()).label===title)return;
    try{
      workspace.change(world=>{
        const node=locate(world,origin);
        if(node)capabilities(node).find(item=>item.key==='label')!.properties[0].write(title);
      });
      documentName=title;
    }catch(error){feedback(error instanceof Error?error.message:'Could not rename the linked node.');}
  }
  function syncDocumentHeading(){
    const chatName=builderTitles.title(builderDocumentId);
    view.setTitle(documentName||chatName||'Document');
    const subtitle=documentName&&documentName!==chatName?chatName:'';
    if(chatSubtitle.textContent!==subtitle)chatSubtitle.textContent=subtitle;
  }
  const builderTabRoot=document.createElement('span'),builderTabSelect=document.createElement('select');builderTabRoot.append(builderSyncButton,builderTabSelect);
  const builderTabDropdown=bindDropdown(builderTabRoot,builderTabSelect,builderSyncButton,{renderGroup:group=>{
    if(group.label!=='Create chat')return;
    const row=document.createElement('span');row.style.display='flex';row.style.alignItems='center';row.style.gap='4px';row.style.padding='3px 6px';row.setAttribute('role','group');row.setAttribute('aria-label','Create chat');
    const icon=(shape:string)=>{const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.style.width='1.2em';svg.style.height='1.2em';svg.style.fill='none';svg.style.stroke='currentColor';svg.style.strokeWidth='2';const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',shape);svg.append(path);return svg;};
    const button=(value:string,label:string,shape:string)=>{const b=document.createElement('button');b.type='button';b.title=label;b.setAttribute('aria-label',label);b.classList.add('document-chat-icon');b.append(icon(shape));b.onmousedown=event=>event.preventDefault();b.onclick=event=>{event.stopPropagation();builderTabSelect.value=value;builderTabSelect.dispatchEvent(new Event('change',{bubbles:true}));};return b;};
    const temporary=document.createElement('span');temporary.style.display='inline-flex';temporary.style.alignItems='center';temporary.style.gap='1px';
    const signs=document.createElement('span');signs.style.display='inline-flex';signs.style.flexDirection='column';signs.style.alignItems='center';signs.style.gap='0';
    const plus=button('personalized','Temporary chat · personalized','M5 12h14M12 5v14'),minus=button('unpersonalized','Temporary chat · unpersonalized','M5 12h14');
    for(const sign of [plus,minus]){sign.style.setProperty('padding','0','important');sign.style.width='10px';sign.style.height='10px';sign.style.lineHeight='1';const svg=sign.querySelector('svg')!;svg.style.width='10px';svg.style.height='10px';}
    signs.append(plus,minus);
    temporary.append(icon('M3 11h18M6 11l2-7h8l2 7M3 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0M13 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0M11 16h2'),signs);
    row.append(button('new','Regular chat','M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l2-4a8.5 8.5 0 1 1 15-4.5Z'),temporary);return row;
  }});
  const builderImportRoot=document.createElement('span'),builderImportChoice=document.createElement('span'),builderImportSelect=document.createElement('select'),builderImportCount=document.createElement('input');
  builderImportSelect.setAttribute('aria-label','ChatGPT import scope');
  builderImportSelect.title='Choose existing ChatGPT history to import';
  builderImportSelect.replaceChildren(...[['1','Current'],['live','Live only'],['5','Last 5'],['10','Last 10'],['25','Last 25'],['50','Last 50'],['custom','Custom'],['all','All'],['check','Check direct history'],['reload-check','Reload ChatGPT & check'],['visualizations','Interactive outputs…']].map(([value,label])=>new Option(label,value)));
  builderImportSelect.value='1';
  builderImportChoice.append(builderImportSelect);builderImportRoot.append(builderImportChoice,builderImportCount);
  const builderImportButton=document.createElement('button');builderImportButton.type='button';builderImportRoot.append(builderImportButton);
  const builderImportDropdown=bindDropdown(builderImportChoice,builderImportSelect,undefined,{onReselect:requestHistoryImport});
  builderImportCount.type='number';builderImportCount.min='1';builderImportCount.max='1000';builderImportCount.step='1';builderImportCount.value='10';builderImportCount.style.width='4em';builderImportCount.hidden=true;builderImportCount.setAttribute('aria-label','Number of ChatGPT turns to import');
  let lastImportChoice=builderImportSelect.value,reloadCheckUntil=0;
  builderImportSelect.onchange=()=>{
   if(builderImportSelect.value==='check'||builderImportSelect.value==='reload-check'){
    const reload=builderImportSelect.value==='reload-check';
    builderImportSelect.value=lastImportChoice;builderImportDropdown.sync();
    if(reload&&(historyRequestPending||chatting||nativeBusy||voiceActive||voicePending)){feedback('Wait for ChatGPT to be idle before reloading.');return;}
    if(!builderLinked||!checkBuilderHistory(builderDocumentId,reload?'reload':'check')){feedback('Link Builder first.');return;}
    reloadCheckUntil=reload?Date.now()+45000:0;
    feedback(reload?'Reloading linked ChatGPT tab for direct history…':'Checking direct history…');
    return;
   }
   if(builderImportSelect.value==='visualizations'){
    builderImportSelect.value=lastImportChoice;builderImportDropdown.sync();
    if(!builderLinked||!openVisualizationSettings(builderDocumentId))feedback('Link Builder first or open the Builder extension options.');
    return;
   }
   lastImportChoice=builderImportSelect.value;syncImportIcons();
   builderImportCount.hidden=builderImportSelect.value!=='custom';builderImportDropdown.sync();if(builderImportSelect.value!=='custom')requestHistoryImport();};
  builderImportCount.onchange=requestHistoryImport;
  builderImportButton.onclick=()=>{if(builderLinked||stopBuilderSync)requestHistoryImport();else linkBuilder();};
  const selectedImportScope=():BuilderImportScope=>{const value=builderImportSelect.value;if(value==='live'||value==='all')return value;return Math.max(1,Math.min(1000,Math.floor(Number(value==='custom'?builderImportCount.value:value)||1)));};

  const controls=document.createElement('div');controls.className='document-tools document-chat-controls';
  const builderAvailable=!builderButton.hidden;
  const defaultMode=builderAvailable?'builder':'actor';
  let aiMode:'builder'|'actor'=defaultMode;
  const makeButton=(label:string)=>{const button=document.createElement('button');button.type='button';button.textContent=label;return button;};
  const modeButton=makeButton(builderAvailable?'Builder':'Actor');
  const messageCollapseToggle=makeButton('');
  messageCollapseToggle.title='Collapse or expand every You and Builder message. Shortcut: Ctrl+Alt+2';
  messageCollapseToggle.setAttribute('aria-pressed','false');
  function syncMessageCollapseToggle(target=editor){
    if(!target)return;
    const collapsed=areAllDocumentMessagesCollapsed(target);
    setIcon(messageCollapseToggle,collapsed?'Messages collapsed':'Messages expanded',collapsed?'Expand all messages':'Collapse all messages');
    if(messageCollapseToggle.getAttribute('aria-pressed')!==String(collapsed))messageCollapseToggle.setAttribute('aria-pressed',String(collapsed));
  }
  messageCollapseToggle.onclick=()=>{
    if(!editor)return;
    setAllDocumentMessagesCollapsed(editor,!areAllDocumentMessagesCollapsed(editor));
    editor.focus();
  };
  const isBuilder=()=>aiMode==='builder';
  const speedLabel=document.createElement('label'),speedSlider=document.createElement('input');
  speedLabel.className='scene-slider scene-value-box';
  speedLabel.style.cssText='display:inline-flex;align-items:center;gap:6px;white-space:nowrap';
  speedSlider.type='button';speedSlider.setAttribute('aria-label','Output speed');
  speedSlider.title='Controls displayed text speed, not model inference';
  speedLabel.append('Output speed',speedSlider);
  let speed=100,speedPreview:number|undefined;
  try{const saved=localStorage.getItem('omnia.outputSpeed');if(saved!==null&&Number.isFinite(Number(saved)))speed=Math.max(5,Math.min(400,Math.round(Number(saved))));}catch{}
  const outputRate=()=>speedPreview??speed;
  const speedControl=bindOperationValueControl(speedSlider,{label:'Output speed',min:5,max:400,step:1,integer:true,range:speedLabel,read:()=>speed,format:n=>Math.round(n)+' ch/s',feedback,loadDial:()=>import('../ui/operationMathDial.tsx'),preview:n=>{speedPreview=n;},commit:n=>{speed=n;speedPreview=undefined;try{localStorage.setItem('omnia.outputSpeed',String(n));}catch{}}});
  function pacedChunk(text:string,offset:number,budget:number){if(!Number.isFinite(budget))return text.slice(offset);let end=offset;while(end<text.length&&budget-->=1)end+=text.codePointAt(end)!>0xffff?2:1;return text.slice(offset,end);}
  function outputBudget(elapsed:number){return Math.min(250,Math.max(0,elapsed))*outputRate()/1000;}
  const account=document.createElement('select'),model=document.createElement('select'),effort=document.createElement('select');
  account.setAttribute('aria-label','ChatGPT account');model.setAttribute('aria-label','Native Actor model');model.title='Native Actor model (not Builder)';effort.setAttribute('aria-label','Native Actor thinking effort');effort.title='Native Actor thinking effort (not Builder)';

  const icons:Record<string,string[]>={
    'Read aloud':['M3 9h4l5-4v14l-5-4H3z','M16 9a4 4 0 0 1 0 6','M19 6a8 8 0 0 1 0 12'],
    'Action succeeded':['M5 12l4 4L19 6'],
    'Action failed':['M6 6l12 12','M18 6L6 18'],
    Regenerate:['M21 16A10 10 0 0 0 5 5','M3 8A10 10 0 0 0 19 19','M4 1V7H10Z','M20 23V17H14Z'],
    'Branch chat':['M6 6a3 3 0 1 0 0-6a3 3 0 0 0 0 6','M6 18a3 3 0 1 0 0-6a3 3 0 0 0 0 6','M18 6a3 3 0 1 0 0-6a3 3 0 0 0 0 6','M6 3v9a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V9'],
    'End Voice':['M6 6l12 12','M18 6L6 18'],
    'Start Voice':['M3 10v4','M7 6v12','M12 3v18','M17 6v12','M21 10v4'],
    Send:['M12 20V4','m5 11 7-7 7 7'],
    Stop:['M6 6h12v12H6z'],
    'Cancel capture':['M6 6l12 12M18 6 6 18'],
    Attach:['M21 11.5l-8.5 8.5a5 5 0 0 1-7-7L15 3.5a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8'],
    Account:['M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8','M4 21a8 8 0 0 1 16 0'],
    'Web search':['M11 3a8 8 0 1 0 0 16a8 8 0 0 0 0-16','M21 21l-4.35-4.35','M3 11h16','M11 3a14 14 0 0 1 0 16','M11 3a14 14 0 0 0 0 16'],
    Generation:['M4 6h16','M4 12h16','M4 18h16','M8 3v6','M16 9v6','M10 15v6'],
    'Messages expanded':['M4 5.5h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9l-5 3v-3H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z','M12 7v10','M8 13l4 4 4-4'],
    'Messages collapsed':['M4 5.5h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9l-5 3v-3H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z','M12 17V7','M8 11l4-4 4 4'],
    Context:['M12 3v6','M5 15v-3h14v3','M12 9v3','M9 3h6v6H9z','M2 15h6v6H2z','M16 15h6v6h-6z'],
    Tools:['M14 6a5 5 0 0 0-6 6L3 17l4 4 5-5a5 5 0 0 0 6-6l-4 4-4-4z'],
    Usage:['M4 20V4','M4 20h16','M8 16v-5','M13 16V7','M18 16V3'],
    Model:['M5 5h14v14H5z','M9 9h6v6H9z','M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3'],
    Effort:['M3 18a10 10 0 1 1 18 0','M12 15l5-6','M10 15a2 2 0 1 0 4 0a2 2 0 1 0-4 0','M5 12l2 1m5-7v2'],
    History:['M3 4v6h6','M3 10a9 9 0 1 1 2 8','M12 7v5l3 2'],
    Import:['M12 3v12m-5-5 5 5 5-5','M4 15v5h16v-5'],
    Log:['M5 3h10l4 4v14H5z','M14 3v5h5M8 12h8m-8 4h6'],
    DOM:['M7 6l-5 6 5 6m10-12 5 6-5 6M14 4l-4 16'],
    Connected:['M3 12l6 6L21 5'],
    Pending:['M12 3a9 9 0 1 0 9 9','M12 7v5l4 2'],
    Diagnostics:['M2 12h5l3-8 4 16 3-8h5'],
    Builder:[builderIconPath],
    Actor:['M13 2 4 14h7l-1 8 10-12h-7z'],
    'Builder link':['M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2','M14 11a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2'],
    'Workspace tools':['M3 7h18v13H3z','M7 7V4h10v3','M8 12h8','M12 8v8'],
    'Reasoning summary':['M9 18h6','M10 22h4','M8 14c-1.5-1.1-2.5-2.8-2.5-4.8a6.5 6.5 0 0 1 13 0c0 2-1 3.7-2.5 4.8-.8.6-1 1.1-1 2H9c0-.9-.2-1.4-1-2z'],
    'Generate image':['M4 4h16v16H4z','M4 16l5-5 4 4 3-3 4 4','M9 8h.01']
  };
  function setIcon(button:HTMLButtonElement,label:string,accessibleLabel=label){
    if(button.getAttribute('aria-label')===accessibleLabel&&button.firstElementChild?.tagName.toLowerCase()==='svg')return;
    button.title=accessibleLabel;button.setAttribute('aria-label',accessibleLabel);button.classList.add('document-chat-icon','document-chat-role');
    const svg=createPathIcon(icons[label]??[],label==='Regenerate',button.hasAttribute('data-response-action'));
    button.replaceChildren(svg);
  }
  function syncImportIcons(){
    const scope=builderImportSelect.selectedOptions[0]?.label??'Current';
    builderImportSelect.title='ChatGPT import scope · '+scope;
    builderImportSelect.setAttribute('aria-label',builderImportSelect.title);
    setIcon(builderImportDropdown.trigger,'History',builderImportSelect.title);
    setIcon(builderImportButton,'Import','Import ChatGPT history · '+scope);
  }
  syncImportIcons();
  type ResponseActionFeedback={label:string;success:boolean;expiresAt:number};
  const responseActionFeedback=new Map<string,ResponseActionFeedback>();
  const responseActionFeedbackTimers=new Map<string,ReturnType<typeof setTimeout>>();
  function paintResponseActionFeedback(button:HTMLButtonElement,state:ResponseActionFeedback){
    button.classList.remove('action-success','action-failure');
    button.classList.add(state.success?'action-success':'action-failure');
    setIcon(button,state.success?'Action succeeded':'Action failed',state.success?state.label+' succeeded':state.label+' failed');
    button.title=state.success?state.label+' completed':state.label+' failed';
  }
  function showResponseActionResult(button:HTMLButtonElement,label:string,success:boolean,identity:string,view:EditorView){
    const previous=responseActionFeedbackTimers.get(identity);if(previous)clearTimeout(previous);
    const state={label,success,expiresAt:Date.now()+1500};responseActionFeedback.set(identity,state);
    const paintCurrent=()=>{
      if(button.isConnected)paintResponseActionFeedback(button,state);
      for(const row of view.dom.querySelectorAll<HTMLElement>('.cm-builder-response-actions')){
        if(row.dataset.responseIdentity!==identity)continue;
        for(const current of row.querySelectorAll<HTMLButtonElement>('button[data-response-action="'+label+'"]'))paintResponseActionFeedback(current,state);
      }
    };
    paintCurrent();
    const timer=setTimeout(()=>{
      if(responseActionFeedback.get(identity)!==state)return;
      responseActionFeedback.delete(identity);responseActionFeedbackTimers.delete(identity);
      const reset=(target:HTMLButtonElement)=>{target.classList.remove('action-success','action-failure');setIcon(target,label,label);target.title=label;};
      if(button.isConnected)reset(button);
      for(const row of view.dom.querySelectorAll<HTMLElement>('.cm-builder-response-actions')){
        if(row.dataset.responseIdentity!==identity)continue;
        for(const current of row.querySelectorAll<HTMLButtonElement>('button[data-response-action="'+label+'"]'))reset(current);
      }
    },1500);
    responseActionFeedbackTimers.set(identity,timer);
  }
  const connect=makeButton('Refresh'),add=makeButton('Add account'),reconnect=makeButton('Reconnect'),remove=makeButton('Remove');
  const accountToggle=makeButton('Account'),accountPanel=document.createElement('div');
  accountPanel.className='document-chat-account';accountPanel.hidden=true;
  setIcon(accountToggle,'Account');accountToggle.setAttribute('aria-expanded','false');
  accountToggle.onclick=()=>{accountPanel.hidden=!accountPanel.hidden;accountToggle.setAttribute('aria-expanded',String(!accountPanel.hidden));};
  const apiToggle=makeButton('Add API key'),apiKey=document.createElement('input'),saveApi=makeButton('Save key');
  apiKey.type='password';apiKey.placeholder='OpenAI API key';apiKey.setAttribute('aria-label','OpenAI API key');apiKey.autocomplete='off';apiKey.hidden=saveApi.hidden=true;
  apiToggle.onclick=()=>{apiKey.hidden=saveApi.hidden=!apiKey.hidden;if(!apiKey.hidden)apiKey.focus();else apiKey.value='';};
  const fallbackAccount=document.createElement('select'),fallbackBudget=document.createElement('input');
  fallbackAccount.setAttribute('aria-label','Paid fallback account');
  fallbackBudget.type='number';fallbackBudget.min='0.000001';fallbackBudget.step='any';
  fallbackBudget.placeholder='Fallback USD/request';fallbackBudget.setAttribute('aria-label','Maximum estimated fallback cost in USD');
  fallbackBudget.title='Estimated per-request spending limit. Fallback uses up to 512 output tokens.';
  accountPanel.append(connect,account,add,reconnect,remove,apiToggle,apiKey,saveApi,fallbackAccount,fallbackBudget);
  const outputLimit=document.createElement('input');outputLimit.type='number';outputLimit.min='16';outputLimit.max='128000';outputLimit.step='1';outputLimit.placeholder='Output limit';outputLimit.setAttribute('aria-label','API maximum output tokens including reasoning');outputLimit.title='API maximum generated tokens (including reasoning); blank uses provider default';outputLimit.hidden=true;outputLimit.style.width='8em';
  let voiceActive=false,voicePending=false;
  setIcon(send,'Send');
  const options=(select:HTMLSelectElement,items:{value:string;label:string}[])=>select.replaceChildren(...items.map(item=>new Option(item.label,item.value)));
  let models:Awaited<ReturnType<typeof chat.models>>=[],accounts:Awaited<ReturnType<typeof chat.accounts>>['accounts']=[],loading=false;
  const selectedAccount=()=>accounts.find(a=>String(a.index)===account.value);
  const supportsManualCache=()=>selectedAccount()?.provider==='api'&&models.some(m=>m.slug===model.value&&m.cacheBreakpoints===true);
  let cacheModeChoice:'auto'|'marked'|'off'|undefined;
  function followUpAvailable(){
    return !attachments.length&&canFollowUp({running:builderRunning,submitted:captureSubmitted,linked:builderLinked,nativeBusy,manual:!!manualBuilder,chatting});
  }
  function updateControls(){
    const busy=chatting||loading||creatingBuilderTab||builderNewTabPending;
    const githubEligible=!!selectedAccount()?.connected&&['gpt-6.2-sol','gpt-6.3-astra'].includes(model.value);
    if(!githubEligible){workspaceToolsEnabled=false;githubScope=undefined;}
    // GitHub account authorization is independent of the inference provider.
    // Only actual repository use is gated on models with function tools.
    githubButton.disabled=busy&&!githubAuthorizing;githubButton.textContent=githubScope?'GitHub: '+githubScope.repository+' @ '+githubScope.ref:githubAuth.connected?'GitHub: '+githubAuth.login:'GitHub';
    githubButton.setAttribute('aria-expanded',String(!githubPanel.hidden));
    githubRepo.disabled=githubRef.disabled=busy||!!githubScope;
    githubConnect.disabled=busy||!githubAuth.connected||(!githubScope&&(!githubEligible||!githubRepo.value));githubConnect.textContent=githubScope?'Disconnect':'Connect read-only';
    if(githubScope){const account=selectedAccount();githubStatusMessage.textContent=account?.provider==='api'?'GitHub connected read-only. Repository contents may be sent to your paid API model and may incur API charges.':`GitHub connected read-only. Repository contents may be sent to your ChatGPT subscription model.${fallbackAccount.value?' Paid API fallback is enabled and may incur API charges.':''}`;}
    githubSupport.hidden=!githubAuth.connected||githubEligible;githubSupport.textContent='Select GPT-6.2 Sol or GPT-6.3 Astra on a connected ChatGPT subscription or API account to use this repository in chat.';
    githubClientId.disabled=busy;githubClientId.hidden=githubAuth.connected;
    githubAuthorize.disabled=busy&&!githubAuthorizing;githubAuthorize.textContent=githubAuthorizing?'Cancel':githubAuth.connected?'Reauthorize GitHub':'Authorize GitHub';
    githubForget.hidden=githubRefresh.hidden=!githubAuth.connected;githubForget.disabled=busy;githubRefresh.disabled=busy||!!githubScope;
    githubRepo.hidden=githubRef.hidden=githubConnect.hidden=!githubAuth.connected;
    if(selectedAccount()?.provider!=='api'||!models.some(m=>m.slug===model.value&&m.efforts.length>0))reasoningSummaryEnabled=false;
    const fallbackChoice=fallbackAccount.value;
    options(fallbackAccount,[{value:'',label:'Paid fallback off'},...accounts.filter(a=>a.connected&&a.provider==='api').map(a=>({value:String(a.index),label:'Fallback: '+a.name}))]);
    if([...fallbackAccount.options].some(option=>option.value===fallbackChoice))fallbackAccount.value=fallbackChoice;
    fallbackAccount.hidden=selectedAccount()?.provider!=='subscription'||fallbackAccount.options.length<2;
    fallbackBudget.hidden=fallbackAccount.hidden||!fallbackAccount.value;
    fallbackAccount.disabled=fallbackBudget.disabled=busy;
    account.disabled=model.disabled=effort.disabled=connect.disabled=busy;
    webSearch.hidden=selectedAccount()?.provider!=='api'||!models.some(m=>m.slug===model.value&&['gpt-6.2-sol','gpt-6.3-astra'].includes(m.slug));webSearch.disabled=busy;setIcon(webSearch,'Web search','Web search '+(webSearchEnabled?'on':'off'));webSearch.setAttribute('aria-pressed',String(webSearchEnabled));
    generateImageButton.hidden=selectedAccount()?.provider!=='api';generateImageButton.disabled=busy||!selectedAccount()?.connected||!draftText().trim();setIcon(generateImageButton,'Generate image');
    workspaceToolsButton.hidden=selectedAccount()?.provider!=='api'||!['gpt-6.2-sol','gpt-6.3-astra'].includes(model.value);
    workspaceToolsButton.disabled=busy;setIcon(workspaceToolsButton,'Workspace tools','Workspace tools '+(workspaceToolsEnabled?'on':'off'));workspaceToolsButton.setAttribute('aria-pressed',String(workspaceToolsEnabled));
    reasoningSummaryButton.hidden=selectedAccount()?.provider!=='api'||!models.some(m=>m.slug===model.value&&m.efforts.length>0);
    reasoningSummaryButton.disabled=busy;setIcon(reasoningSummaryButton,'Reasoning summary','Reasoning summary '+(reasoningSummaryEnabled?'on':'off'));reasoningSummaryButton.setAttribute('aria-pressed',String(reasoningSummaryEnabled));
    builderPicker.hidden=!builderLinked;if(!builderLinked){pickerQueue.reset();lastPickerSummary='';showBuilderModel('');confirmedPower=undefined;builderPicker.removeAttribute('aria-busy');builderEffortLabel.hidden=true;}
    if(!builderLinked||!isBuilder()||busy)builderDropdown.close();
    builderPicker.disabled=busy||!builderLinked;builderEffort.disabled=busy||!builderLinked;builderChoices.disabled=busy;builderDropdown.sync();
    if(!builderLinked){
      if(!builderUsage.hidden){builderUsage.hidden=true;builderUsage.replaceChildren();builderUsage.title='';builderUsage.removeAttribute('aria-label');}
    }else if(builderUsage.hidden)showBuilderUsage(null);
    readAloud.hidden=isBuilder();readAloud.disabled=busy||nativeBusy||!builderLinked;
    editor?.dom.querySelectorAll<HTMLButtonElement>('.cm-builder-response-actions button').forEach(button=>button.disabled=busy||nativeBusy||!builderLinked||deltaLocked()||(branchPending&&button.getAttribute('aria-label')==='Branch chat'));
    regenerate.disabled=busy||(isBuilder()?nativeBusy||!builderLinked:(!selectedAccount()?.connected||!model.value));
    add.disabled=busy&&!connectionAbort;add.textContent=connectionAbort?'Cancel':'Add account';
    remove.disabled=busy||!selectedAccount();reconnect.disabled=remove.disabled||selectedAccount()?.provider==='api';
    apiToggle.disabled=apiKey.disabled=saveApi.disabled=busy;outputLimit.hidden=selectedAccount()?.provider!=='api';outputLimit.disabled=busy;billingLabel.textContent=selectedAccount()?(selectedAccount()?.provider==='api'?'Paid API':'Subscription'):'';
    usageButton.title=selectedAccount()?.provider==='api'?'Open official API usage and spending':'Open official ChatGPT allowance and usage';
    send.disabled=voicePending||(isBuilder()?creatingBuilderTab||builderNewTabPending||followUpPending||
      ((chatting||nativeBusy)&&(!draftText().trim()||!followUpAvailable()))||(!voiceActive&&(loading||(!builderLinked&&!draftText().trim()&&!attachments.length))):!chatting&&(loading||!model.value));
    builderButton.style.display=isBuilder()&&builderRunning?'':'none';
    builderButton.disabled=!builderRunning;
    setIcon(builderButton,'Cancel capture','Cancel Omnium capture (ChatGPT continues)');
    nativeStopButton.hidden=!isBuilder()||!nativeBusy;
    nativeStopButton.disabled=!nativeBusy;
    setIcon(nativeStopButton,'Stop','Stop generation in ChatGPT');
    builderSyncButton.disabled=managedDelta||creatingBuilderTab;builderImportSelect.disabled=builderImportCount.disabled=busy||managedDelta;builderImportDropdown.sync();builderImportButton.disabled=busy||managedDelta||builderImportSelect.value==='live';
    setIcon(builderSyncButton,builderLinked?'Connected':builderLinkWanted?'Pending':'Builder link',builderLinked?'Builder connected'+(builderConnectionLabel?' · '+builderConnectionLabel:'')+(builderConversationTitle?' · '+builderConversationTitle:'')+' — left-click to unlink, right-click to select tab':builderLinkWanted?'Builder pending — cancel connection':'Link ChatGPT conversation to this document — right-click to select tab');
    syncDocumentHeading();
    builderSyncButton.setAttribute('aria-pressed',String(builderLinkWanted));
    estimateButton.disabled=busy||!selectedAccount()?.connected||!model.value;ledgerButton.disabled=busy||!selectedAccount()?.connected;
    const cacheAvailable=supportsManualCache();cacheModeSelect.disabled=busy;
    if(cacheModeSelect.hidden===cacheAvailable){cacheModeSelect.hidden=!cacheAvailable;if(!chatPanel.hidden)renderLinked();}
    diagnosticRun.disabled=!diagnosticsAbort&&(busy||!selectedAccount()?.connected||!model.value);
    diagnosticScenario.disabled=busy;
    setIcon(send,isBuilder()&&builderLinked&&voiceActive?'End Voice':!isBuilder()&&chatting?'Stop':isBuilder()&&builderLinked&&!draftText().trim()&&!attachments.length?'Start Voice':'Send');
    syncModeControls();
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
  fallbackAccount.onchange=updateControls;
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
        line.textContent=row.label+(row.effort?' ('+row.effort+')':'')+' · '+row.status+' · '+row.ms+' ms · '+(row.cached??'—')+' cached · '+(row.fresh??'—')+' fresh'+(api?' · '+(row.cost===undefined?'cost unavailable':'est. $'+row.cost.toFixed(6)):'');
        return line;
      }));
    }catch(error){diagnosticResult.textContent=controller.signal.aborted?'Diagnostics cancelled.':error instanceof Error?error.message:String(error);}
    finally{diagnosticsAbort=undefined;loading=false;diagnosticRun.textContent='Run';updateControls();}
  };
  const builderUsage=document.createElement('span');
  builderUsage.className='document-chat-usage document-chat-role';
  builderUsage.setAttribute('role','img');
  builderUsage.style.flex='none';
  builderUsage.hidden=true;
  function showBuilderUsage(usage:import('./webBuilder.ts').BuilderUsage|null){
    const label=usage?'5-hour · '+usage.fiveHour+'% left · Weekly · '+usage.weekly+'% left':'ChatGPT usage unavailable in the linked tab';
    if(builderUsage.title===label)return;
    builderUsage.hidden=false;
    builderUsage.title=label;
    builderUsage.setAttribute('aria-label',label);
    builderUsage.replaceChildren();
    if(!usage){
      builderUsage.append(createPathIcon(icons.Usage));
      return;
    }
    const meter=(name:string,remaining:number)=>{
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('role','img');svg.setAttribute('aria-label',name+' · '+remaining+'% left');svg.style.width='20px';svg.style.height='20px';svg.style.flex='none';
      const title=document.createElementNS(svg.namespaceURI,'title');title.textContent=name+' · '+remaining+'% left';svg.append(title);
      for(const track of [true,false]){const ring=document.createElementNS(svg.namespaceURI,'circle');ring.setAttribute('cx','12');ring.setAttribute('cy','12');ring.setAttribute('r','9');ring.setAttribute('fill','none');ring.setAttribute('stroke','currentColor');ring.setAttribute('stroke-width','2.5');ring.setAttribute('opacity',track?'.22':'1');if(!track){ring.setAttribute('pathLength','100');ring.setAttribute('stroke-dasharray',Math.max(0,Math.min(100,remaining))+' 100');ring.setAttribute('transform','rotate(-90 12 12)');ring.setAttribute('stroke-linecap','round');}svg.append(ring);}
      return svg;
    };
    builderUsage.append(meter('5-hour',usage.fiveHour),meter('Weekly',usage.weekly));
  }
  const builderPicker=makeButton('');
  let builderModelName='';
  function showBuilderModel(name:string){
    builderModelName=name;
    setIcon(builderPicker,'Model',name?'Builder model · '+name:'Open Builder model picker');
  }
  showBuilderModel('');
  const builderChoices=document.createElement('select');builderChoices.setAttribute('aria-label','Builder model menu');
  const builderChoiceRoot=document.createElement('span');builderChoiceRoot.append(builderChoices);builderChoiceRoot.style.display='contents';
  const builderDropdown=bindDropdown(builderChoiceRoot,builderChoices,builderPicker,{preferAbove:true});
  const pickerQueue=builderPickerQueue(({action,label})=>{
    tracePicker('send '+action+(action==='effort'?' target='+label:''));
    builderPicker.setAttribute('aria-busy','true');
    return requestBuilderPicker(action,label,builderDocumentId);
  },()=>{builderPicker.removeAttribute('aria-busy');feedback('Link Builder first.');restorePower();});
  const requestPicker=pickerQueue.request;
  const builderEffort=document.createElement('input');builderEffort.type='button';builderEffort.setAttribute('aria-label','Builder reasoning effort');
  const builderEffortLabel=document.createElement('label');builderEffortLabel.className='scene-slider scene-value-box';builderEffortLabel.hidden=true;builderEffortLabel.append(builderEffort);
  builderEffortLabel.classList.add('document-effort-icon','document-chat-icon');
  builderEffortLabel.append(createPathIcon(icons.Effort));
  let builderPower={min:1,max:5,value:1,label:''};
  let lastPickerSummary='';
  let confirmedPower:typeof builderPower|undefined;
  function applyPickerState(state:BuilderPickerState){
    if(state.current&&state.current!==builderModelName){
      confirmedPower=undefined;
      showBuilderModel(state.current);
    }
    if(state.effort)confirmedPower=state.effort;
    if(!pickerQueue.changingEffort)restorePower();
  }
  function restorePower(){
    builderEffortLabel.hidden=!confirmedPower;
    if(confirmedPower){builderPower=confirmedPower;builderPowerControl.sync();}
  }
  const builderPowerControl=bindOperationValueControl(builderEffort,{label:'Builder reasoning effort',min:()=>builderPower.min,max:()=>builderPower.max,step:1,integer:true,range:builderEffortLabel,read:()=>builderPower.value,format:n=>{
    const value=n===builderPower.value&&builderPower.label?builderPower.label:String(n);
    const title='Builder reasoning effort · '+value;
    if(builderEffort.title!==title){builderEffort.title=title;builderEffort.setAttribute('aria-label',title);}
    return '';
  },feedback,loadDial:()=>import('../ui/operationMathDial.tsx'),preview:()=>{},commit:n=>{const value=Math.round(n);
    builderPower={...builderPower,value,label:value===confirmedPower?.value?confirmedPower.label:String(value)};
    requestPicker('effort',String(value));queueMicrotask(()=>builderPowerControl.sync());}});
  builderPicker.onclick=()=>{if(builderPicker.getAttribute('aria-expanded')==='true')builderDropdown.close();else requestPicker('open');};
  builderChoices.onchange=()=>{if(builderChoices.value)requestPicker('choose',builderChoices.value);};
  const readAloud=makeButton('Read aloud');setIcon(readAloud,'Read aloud');readAloud.onclick=()=>{if(!readBuilderAloud(builderDocumentId))feedback('Link Builder to ChatGPT first.');};
  const regenerate=makeButton('Regenerate');setIcon(regenerate,'Regenerate');
  function visibleMessages(source:string){
    const markers=[...source.matchAll(/^\*\*(You|ChatGPT|Builder)\*\*[ \t]*$/gm)];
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
    if(isBuilder()){void retryBuilder();return;}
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
  const estimateButton=makeButton('Estimate'),ledgerButton=makeButton('Local usage');
  estimateButton.onclick=()=>{void sendChat(undefined,undefined,true);};
  const usd=(v:number|undefined)=>v===undefined?'—':'$'+v.toFixed(6);
  const prefixText=(prefix?:ChatPrefix)=>!prefix?.available?'No prior local request to compare':(prefix.matching??0)+' unchanged leading messages'+(prefix.sampleLimited?' (first 256 checked)':'')+(prefix.settingsChanged?' · request settings changed':'')+' · not a measured cache hit';
  function totalText(label:string,total:UsageTotal,api:boolean){
    const tokens=(key:string)=>total.reported[key]?(total.tokens[key]??0).toLocaleString()+(total.reported[key]<total.requests?' (partial)':''):'—';
    return label+' '+total.requests+' requests · In '+tokens('input')+' · Out '+tokens('output')+' · Cached '+tokens('cached')+' · Reasoning '+tokens('reasoning')+(api?' · Est. '+usd(total.knownCost)+(total.unknownCosts?' + '+total.unknownCosts+' unknown costs':''):'')+(total.missingUsage?' · '+total.missingUsage+' missing usage':'');
  }
  function ledgerText(ledger:UsageLedger,api:boolean){return totalText('Account',ledger.account,api)+' | '+(ledger.nodeTracked?totalText('Node',ledger.node,api):'Node ledger capacity reached')+' · Local Omnia requests only';}
  ledgerButton.onclick=async()=>{
    const selected=selectedAccount();if(!selected||loading||chatting)return;
    loading=true;updateControls();
    try{const ledger=await chat.usageLedger(selected.index);usageDetail.textContent=ledgerText(ledger,selected.provider==='api');}
    catch(error){feedback(error instanceof Error?error.message:String(error));}
    finally{loading=false;updateControls();}
  };
  const billingLabel=document.createElement('span');billingLabel.className='document-chat-usage';
  const cacheModeSelect=document.createElement('select');cacheModeSelect.setAttribute('aria-label','Prompt cache mode');cacheModeSelect.title='Auto uses the provider default. Marked caches only marked source prefixes. Off requests no prompt caching. Mode overrides apply while this document is open; source lifetimes are saved.';cacheModeSelect.hidden=true;
  options(cacheModeSelect,[{value:'auto',label:'Cache auto'},{value:'marked',label:'Cache marked'},{value:'off',label:'Cache off'}]);
  cacheModeSelect.onchange=()=>{cacheModeChoice=cacheModeSelect.value as 'auto'|'marked'|'off';renderLinked();};
  controls.append(accountToggle,billingLabel,model,effort,speedLabel,outputLimit,cacheModeSelect,regenerate,readAloud,builderPicker,builderChoiceRoot,builderEffortLabel,contextButton,estimateButton,ledgerButton,usageButton,usageDetail,accountPanel);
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
  let previousLinkedNodes:World['nodes']|undefined,linkedTexts=new Map<string,NodeText|undefined>();
  function changeLinked(edit:(world:World)=>void){
    try{workspace?.change(edit);renderLinked();}catch(error){feedback(error instanceof Error?error.message:String(error));}
  }
  let lastCacheUsage='Cache reuse: not measured';
  function renderLinked(){
    const world=read();previousRelations=world.relationships;previousLinkedNodes=world.nodes;
    const linked=connectedChat(world,origin);
    linkedTexts=new Map(linked?.sources.map(({node})=>[JSON.stringify(node.origin),inherited(node,world).text]));
    if(linked?.delta)linkedTexts.set(JSON.stringify(linked.delta.origin),linked.delta.text);
    linkedControls.hidden=!linked||!workspace;
    const cacheAvailable=supportsManualCache();
    const status=linked?connectedChatIndicators(read(),origin):undefined;
    const sourceStates=new Map(status?.sources.map(source=>[JSON.stringify(source.origin),source]));
    cacheModeSelect.value=cacheModeChoice??(cacheAvailable&&status?.sources.some(s=>s.inclusion!=='excluded'&&s.cacheTtl)?'marked':'auto');
    if(!linked||!workspace)return;
    const buttons:HTMLElement[]=[];
    const cacheLegend=document.createElement('span');cacheLegend.className='document-chat-cache-legend';
    cacheLegend.textContent=lastCacheUsage;
    cacheLegend.title='Provider-reported reuse is aggregate across the prompt, not a per-source measurement.';
    buttons.push(cacheLegend);
    const last=workspace.session.context(origin),coverageByNode=new Map<string,SourceCoverage>(last?.map(item=>[JSON.stringify(item.origin),item] as const));
    for(const {node,enabled} of linked.sources){
      const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=enabled;check.disabled=chatting;
      check.onchange=()=>changeLinked(world=>toggleConnectedSource(world,origin,node.origin));
      const open=makeButton(inherited(node,read()).label||'Source');open.onclick=()=>workspace.open(node.origin);
      label.append(check,open);
      const cacheState=document.createElement('span');cacheState.className='document-chat-cache-state';
      const sourceState=sourceStates.get(JSON.stringify(node.origin)),marked=sourceState?.cacheTtl;
      const inclusion=document.createElement('span');inclusion.textContent=sourceState?.invalid?'Invalid context':sourceState?.inclusion==='partial'?'Partial':sourceState?.inclusion==='excluded'||!enabled?'Excluded':'Included';if(sourceState?.stale)inclusion.textContent+=' · Out of sync';label.append(inclusion);
      const mode=cacheAvailable?cacheModeSelect.value:'auto';
      cacheState.textContent=!enabled?'Excluded':mode==='off'?'Cache off':mode==='auto'?'Auto eligible':marked?'Breakpoint':sourceState?.cachePrefix?'Prefix eligible':'Unmarked';
      cacheState.title='Planned snapshot eligibility only; actual reuse is reported for the whole request. Provider prefix limits and intervening messages may affect eligibility.';
      label.append(cacheState);
      const selectPassages=makeButton('Passages');selectPassages.disabled=chatting||!enabled;
      selectPassages.onclick=()=>workspace.open(node.origin,{kind:'select-context',owner:origin});label.append(selectPassages);
      if(cacheAvailable){
        const ttl=document.createElement('select');ttl.setAttribute('aria-label','Cache breakpoint for '+(node.label||'source'));
        ttl.title='Mark this snapshot and the preceding prompt. 30m writes cost 1.25× ordinary input; 12h writes cost 2.5×. The provider can write up to four breakpoints per request.';
        options(ttl,[{value:'',label:'No breakpoint'},{value:'30m',label:'Cache 30m'},{value:'12h',label:'Cache 12h'}]);
        ttl.value=marked??'';ttl.disabled=chatting||!enabled;
        ttl.onchange=()=>{
          const value=ttl.value as CacheTtl|'';
          try{workspace.change(world=>setConnectedCacheTtl(world,origin,node.origin,value||undefined));
            if(value)cacheModeChoice='marked';
          }catch(error){feedback(error instanceof Error?error.message:String(error));}
          renderLinked();
        };label.append(ttl);
      }
      if(last){const coverage=coverageByNode.get(JSON.stringify(node.origin));
        if(coverage){const amount=makeButton(!coverage.included?'0%':coverage.ranges?'Selected':'100%');amount.disabled=!coverage.included||!coverage.expected;if(coverage.included&&!coverage.expected)amount.textContent='Snapshot';amount.title=coverage.included?'Last request: '+coverage.characters+' source characters. Highlight included text.':'Excluded from last request';amount.onclick=()=>workspace.open(node.origin,{kind:'context',source:coverage});label.append(amount);}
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
    const syncMode=makeButton(linked.frozen?'Frozen':'Live');
    syncMode.title='Toggle automatic source updates before sending';
    syncMode.setAttribute('aria-pressed',String(linked.frozen));
    syncMode.disabled=chatting||!linked.delta;
    syncMode.onclick=()=>changeLinked(world=>setConnectedContextFrozen(world,origin,!linked.frozen));
    const syncNow=makeButton('Sync now');
    syncNow.disabled=chatting||!linked.delta;
    syncNow.onclick=()=>changeLinked(world=>{
      syncConnectedChat(world,origin,editor?visibleMessages(editor.state.doc.toString()).length:0,true);
    });
    linkedControls.replaceChildren(...buttons,addSource,delta,syncMode,...(linked.frozen?[syncNow]:[]),consolidate);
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
    const range=proposalRange(item.proposal,sourceText);if(!range)return undefined;
    try{const ranges=contextSelection(read(),item.owner,origin);return !ranges||ranges.some(r=>range.from>=r.from&&range.to<=r.to)?range:undefined;}catch{return undefined;}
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
  const picker=document.createElement('input');picker.type='file';picker.multiple=true;picker.hidden=true;
  const webSearch=makeButton('Web search off');webSearch.title='Enable provider web search for paid API requests';webSearch.hidden=true;
  const workspaceToolsButton=makeButton('Workspace tools off');workspaceToolsButton.title='Allow read-only search of workspace node labels and positions. Tool calls may add API usage.';workspaceToolsButton.hidden=true;
  let workspaceToolsEnabled=false;
  const githubButton=makeButton('GitHub');
  const githubPanel=document.createElement('div');githubPanel.className='document-tools document-chat-controls';githubPanel.hidden=true;
  const githubRepo=document.createElement('select'),githubRef=document.createElement('input'),githubConnect=makeButton('Connect read-only');githubConnect.title='Repository contents may be sent to the paid AI model; tool calls add usage.';
  const githubClientId=document.createElement('input'),githubAuthorize=makeButton('Authorize GitHub'),githubForget=makeButton('Forget account'),githubRefresh=makeButton('Refresh repositories'),githubInstall=makeButton('Install GitHub App');
  githubInstall.title='Open GitHub App settings to install this app on repositories';
  githubInstall.onclick=()=>{window.open('https://github.com/settings/apps','_blank','noopener,noreferrer');githubFeedback('On GitHub, open your GitHub App, choose Install App, select OmnirORax, grant access to Omnia, then return and refresh repositories.');};
  const githubIdentity=document.createElement('span'),githubCode=document.createElement('span'),githubVerification=document.createElement('a'),githubSupport=document.createElement('span'),githubStatusMessage=document.createElement('span');githubVerification.href='https://github.com/login/device';githubVerification.target='_blank';githubVerification.rel='noopener noreferrer';githubVerification.textContent='Open GitHub authorization';githubVerification.hidden=true;githubCode.hidden=true;githubCode.style.userSelect='text';githubStatusMessage.setAttribute('aria-live','polite');githubSupport.hidden=true;
  githubClientId.placeholder='GitHub App Client ID';githubClientId.setAttribute('aria-label','GitHub App Client ID');
  githubRepo.setAttribute('aria-label','GitHub repository');githubRepo.onchange=updateControls;githubRef.placeholder='Branch (default if blank)';githubRef.setAttribute('aria-label','GitHub branch');
  githubPanel.append(githubIdentity,githubClientId,githubAuthorize,githubCode,githubVerification,githubForget,githubInstall,githubRefresh,githubRepo,githubRef,githubConnect,githubSupport,githubStatusMessage);githubPanel.addEventListener('keydown',event=>event.stopPropagation());
  let githubScope:Awaited<ReturnType<typeof chat.githubConnect>>|undefined,githubConnectAbort:AbortController|undefined;
  let githubAuth:Awaited<ReturnType<typeof chat.githubStatus>>={connected:false},githubAuthorizing=false;
  function githubFeedback(message:string){githubStatusMessage.textContent=message;feedback(message);}
  function clearGithubCode(){githubCode.hidden=githubVerification.hidden=true;githubCode.textContent='';}
  async function githubTask(run:(signal:AbortSignal)=>Promise<void>,authorize=false){
    if(chatting||loading)return;
    const controller=new AbortController();githubConnectAbort=controller;githubAuthorizing=authorize;loading=true;githubStatusMessage.textContent='';updateControls();
    try{await run(controller.signal);}catch(error){if(view.root.isConnected)githubFeedback(controller.signal.aborted?'GitHub authorization cancelled.':error instanceof Error?error.message:String(error));}
    finally{clearGithubCode();githubConnectAbort=undefined;githubAuthorizing=false;loading=false;if(view.root.isConnected)updateControls();}
  }
  async function refreshGithub(signal:AbortSignal){
    const previous=githubRepo.value;
    githubAuth=await chat.githubStatus(signal);if(githubScope&&githubScope.connection!==githubAuth.connection)githubScope=undefined;
    githubIdentity.textContent=githubAuth.connected?'GitHub: '+githubAuth.login:'Connect your GitHub account';
    if(githubAuth.clientId)githubClientId.value=githubAuth.clientId;
    if(!githubAuth.connected){githubRepo.replaceChildren();return;}
    githubRepo.replaceChildren();const result=await chat.githubRepositories(signal);options(githubRepo,[{value:'',label:'Select repository'},...result.repositories.map(repository=>({value:repository,label:repository}))]);
    if(result.repositories.includes(previous))githubRepo.value=previous;
    if(!result.repositories.length)githubFeedback('Install the GitHub App on a repository, then refresh repositories.');else if(result.truncated)githubFeedback('Repository list was limited.');
  }
  githubButton.onclick=()=>{githubPanel.hidden=!githubPanel.hidden;updateControls();if(!githubPanel.hidden&&!githubScope&&!githubAuthorizing)void githubTask(refreshGithub);};
  githubRefresh.onclick=()=>{void githubTask(refreshGithub);};
  githubAuthorize.onclick=()=>{
    if(githubAuthorizing){githubConnectAbort?.abort();return;}
    const clientId=githubClientId.value.trim();if(!clientId){githubClientId.focus();return;}
    void githubTask(async signal=>{
      const device=await chat.githubDeviceStart(clientId,signal);
      githubCode.textContent='Code: '+device.userCode;githubCode.hidden=githubVerification.hidden=false;githubFeedback('Open GitHub authorization and enter the displayed code.');
      githubAuth=await chat.githubDeviceFinish(device.id,signal);await refreshGithub(signal);if(githubRepo.options.length>1)githubFeedback('GitHub authorized. Select a repository.');
    },true);
  };
  githubForget.onclick=()=>{void githubTask(async signal=>{githubAuth=await chat.githubForget(signal);githubScope=undefined;await refreshGithub(signal);githubFeedback('Local GitHub authorization removed.');});};
  githubConnect.onclick=()=>{
    if(chatting||loading)return;
    if(githubScope){githubScope=undefined;updateControls();feedback('GitHub disconnected from this chat.');return;}
    if(!selectedAccount()?.connected||!['gpt-6.2-sol','gpt-6.3-astra'].includes(model.value))return;
    const repository=githubRepo.value,ref=githubRef.value.trim();if(!repository){githubRepo.focus();return;}
    void githubTask(async signal=>{
      githubScope=await chat.githubConnect({repository,ref:ref||undefined},signal);if(signal.aborted)return;
      githubRef.value=githubScope.ref;updateControls();githubPanel.hidden=true;
    });
  };
  const reasoningSummaryButton=makeButton('Reasoning summary off');reasoningSummaryButton.title='Show the model-provided reasoning summary for paid API requests';reasoningSummaryButton.hidden=true;
  const reasoningSummaryPanel=document.createElement('details');reasoningSummaryPanel.className='document-chat-reasoning-summary';reasoningSummaryPanel.hidden=true;
  const reasoningSummaryTitle=document.createElement('summary');reasoningSummaryTitle.textContent='Reasoning summary';
  const reasoningSummaryText=document.createElement('div');reasoningSummaryText.className='document-chat-reasoning-text';reasoningSummaryPanel.append(reasoningSummaryTitle,reasoningSummaryText);
  const githubProposalPanel=document.createElement('details');githubProposalPanel.className='document-chat-reasoning-summary';githubProposalPanel.hidden=true;
  const githubProposalTitle=document.createElement('summary');githubProposalTitle.textContent='GitHub edit proposal · review only';
  const githubProposalMeta=document.createElement('div'),githubProposalDiff=document.createElement('pre'),githubProposalApprove=makeButton('Approve and commit to new branch'),githubProposalPr=makeButton('Open pull request');githubProposalPr.hidden=true;githubProposalMeta.className='document-chat-reasoning-text';githubProposalDiff.className='document-chat-reasoning-text';githubProposalDiff.style.whiteSpace='pre-wrap';githubProposalDiff.style.maxHeight='24rem';githubProposalDiff.style.overflow='auto';githubProposalPanel.append(githubProposalTitle,githubProposalMeta,githubProposalDiff,githubProposalApprove,githubProposalPr);
  let pendingGithubProposal:{id:string;repository:string;ref:string;path:string;summary:string;original:string;proposed:string}|undefined;
  githubProposalApprove.onclick=()=>{if(!pendingGithubProposal||chatting||loading)return;const proposal=pendingGithubProposal;void githubTask(async signal=>{const result=await chat.githubApprove(proposal.id,signal);pendingGithubProposal=undefined;githubProposalApprove.disabled=true;githubProposalPr.hidden=false;githubProposalPr.disabled=false;githubProposalPr.onclick=()=>{void githubTask(async prSignal=>{const pr=await chat.githubOpenPullRequest({repository:result.repository,head:result.branch,base:result.base,title:'AI: '+result.summary.slice(0,170),body:'## Summary\\n'+result.summary+'\\n\\nCreated from an explicitly approved Omnium AI edit.\\n\\nCommit: '+(result.commitSha??'')},prSignal);githubProposalPr.disabled=true;githubProposalPr.textContent='Pull request #'+pr.number+' opened';githubProposalMeta.textContent+='\\n'+pr.url;});};githubProposalMeta.textContent='Committed to '+result.repository+' / '+result.branch+' · '+(result.commitSha??'commit SHA unavailable')+(result.url?'\\n'+result.url:'');githubProposalDiff.textContent='The approved change is now on its own branch. The base branch was not modified.';});};
  function showGithubProposal(proposal:{id:string;repository:string;ref:string;path:string;summary:string;original:string;proposed:string}){pendingGithubProposal=proposal;githubProposalApprove.disabled=false;
    githubProposalPanel.hidden=false;githubProposalPanel.open=true;
    githubProposalMeta.textContent=proposal.repository+' @ '+proposal.ref+' · '+proposal.path+'\\n'+proposal.summary+'\\nNo repository changes have been made. Review this before requesting approval.';
    const before=proposal.original.split('\\n'),after=proposal.proposed.split('\\n');
    githubProposalDiff.textContent='--- '+proposal.path+' (current)\\n+++ '+proposal.path+' (proposed)\\n'+before.map(line=>'- '+line).join(String.fromCharCode(10))+'\\n'+after.map(line=>'+ '+line).join('\\n');
  }
  let reasoningSummaryEnabled=false;
  const generateImageButton=makeButton('Generate image · API billed');generateImageButton.title='Generate an image using the selected paid API account';
  const imagePreview=document.createElement('div');imagePreview.className='document-chat-attachments document-chat-image-preview';imagePreview.hidden=true;
  let generatedImage:{dataUrl:string;model:string;prompt:string}|undefined;let imageGenerationAbort:AbortController|undefined;
  let webSearchEnabled=false;
  webSearch.onclick=()=>{if(!chatting){webSearchEnabled=!webSearchEnabled;webSearch.textContent='Web search '+(webSearchEnabled?'on':'off');webSearch.setAttribute('aria-pressed',String(webSearchEnabled));}};
  const attachmentList=document.createElement('div');attachmentList.className='document-chat-attachments';
  const sentFiles=new Map<number,{body:string;files:(File|undefined)[]}>();
  function openSent(from:number,index:number){
    const source=editor?.state.doc.toString();if(!source)return;
    const range=builderMessageBodyRange(source,from);if(!range)return;
    const body=source.slice(range.from,range.to).trim(),row=sentAttachmentRows(body)[index];
    if(!row)return;
    const original=sentFiles.get(from),file=original?.body===body&&original.files[index];
    if(file){openSentFile(file,row.name);return;}
    if(!builderLinked||!openBuilderUpload(builderDocumentId,row.prompt,row.name))feedback('Link the original ChatGPT conversation to open this attachment.');
  }
  let attachments:{original?:File;name:string;text?:string;image?:string;data?:string}[]=[];
  function renderAttachments(){
    attachmentList.replaceChildren(...attachments.map((file,i)=>{const button=makeButton(file.name+' ×');button.title='Remove '+file.name;button.disabled=chatting;button.onclick=()=>{if(!chatting){attachments.splice(i,1);updateControls();renderAttachments();}};return button;}));
  }
  attach.onclick=()=>{if(!chatting&&!loading)picker.click();};
  async function addAttachmentFiles(files:File[]){
    if(chatting||loading||!files.length)return;
    loading=true;updateControls();
    try{
      for(const file of files){
        const imageFile=file.type.startsWith('image/'),csvFile=/\.csv$/i.test(file.name),maxSize=imageFile?20*1024*1024:csvFile?50*1024*1024:512*1024*1024;
        if(file.size>maxSize)throw Error(imageFile?'ChatGPT image limit: 20 MB per image.':csvFile?'ChatGPT spreadsheet limit: approximately 50 MB.':'ChatGPT document limit: 512 MB per file.');
        const name=(file.name||('pasted-'+(imageFile?'image':'file')+'.'+(file.type.split('/')[1]||'bin'))).replace(/[\r\n]/g,' ');
        if(/^image\/(png|jpeg|webp|gif)$/.test(file.type)){
          const image=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('Could not read image.'));reader.readAsDataURL(file);});
          attachments.push({name,image,original:file});
        }else if(/\.(pdf|doc|docx|rtf|odt|ppt|pptx|xls|xlsx|csv)$/i.test(name)||/\.(txt|md|json|xml|log|ts|js|py|html|css)$/i.test(name)){
          const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('Could not read document.'));reader.readAsDataURL(file);});
          attachments.push({name,data,original:file});
        }else{
          const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('Could not read file.'));reader.readAsDataURL(file);});
          attachments.push({name,data,original:file});
        }
      }
    }catch(error){feedback(error instanceof Error?error.message:String(error));}
    finally{loading=false;updateControls();renderAttachments();}
  }
  picker.onchange=async()=>{
    const files=Array.from(picker.files??[]);picker.value='';
    await addAttachmentFiles(files);
  };

  // The draft takes the full line. Only the actions wrap in narrow windows.
  const actions=document.createElement('div');actions.className='document-tools document-chat-actions';
  const promptRow=document.createElement('div');promptRow.className='document-prompt-row';
  const historyRow=document.createElement('div');historyRow.className='document-history-row';
  promptRow.append(attach,picker,send);
  historyRow.append(builderImportRoot,builderUsage,builderTabRoot);
  actions.append(promptRow,historyRow);
  composer.append(draftHost,actions);
  const builderDiagnostics=document.createElement('details');builderDiagnostics.className='document-builder-diagnostics';builderDiagnostics.hidden=true;builderDiagnostics.open=false;
  const builderDiagnosticsSummary=document.createElement('summary');builderDiagnosticsSummary.textContent='Builder diagnostics · waiting for a run';
  const builderDiagnosticsLatest=document.createElement('div');builderDiagnosticsLatest.className='document-builder-diagnostics-latest';
  const builderDiagnosticsActions=document.createElement('div');builderDiagnosticsActions.className='document-builder-diagnostics-actions';
  function diagnosticCopyButton(label:string,title:string,readText:()=>string){
    const button=document.createElement('button');button.type='button';setIcon(button,label,title);
    button.addEventListener('click',async()=>{
      const text=readText();let copied=false;
      try{await navigator.clipboard.writeText(text);copied=true;}
      catch{const area=document.createElement('textarea');area.value=text;area.style.position='fixed';area.style.opacity='0';document.body.append(area);area.select();copied=document.execCommand('copy');area.remove();if(!copied)feedback('Could not copy diagnostics.');}
      setIcon(button,copied?'Action succeeded':'Action failed',copied?'Copied':'Copy failed');
      setTimeout(()=>setIcon(button,label,title),1600);
    });
    builderDiagnosticsActions.append(button);
    return button;
  }
  diagnosticCopyButton('Log','Copy diagnostics — complete Builder trace',()=>[builderDiagnosticsSummary.textContent||'',diagnosticTrace()].join('\n'));
  const copyPicker=diagnosticCopyButton('DOM','Copy picker DOM — recent operations and filtered controls',()=>
    [BUILDER_BRIDGE_REVISION,...pickerTrace,...pickerSnapshots.values()].join('\n'));
  copyPicker.disabled=true;
  const builderDiagnosticsHistory=document.createElement('pre');builderDiagnosticsHistory.className='document-builder-diagnostics-history';
  builderDiagnosticsHistory.style.whiteSpace='pre-wrap';builderDiagnosticsHistory.style.maxHeight='180px';builderDiagnosticsHistory.style.overflow='auto';builderDiagnosticsHistory.style.margin='6px 0 0';
  builderDiagnostics.append(builderDiagnosticsSummary,builderDiagnosticsLatest,builderDiagnosticsHistory);
  let builderDiagnosticSamples:string[]=[];
  // Picker interactions are independent of turns. Keep their bounded trace
  // across beginBuilderDiagnostic, which resets the message transcript.
  const pickerTrace:string[]=[];
  const pickerSnapshots=new Map<string,string>();
  function tracePicker(detail:string){
    pickerTrace.push('APP model-picker '+Math.round(performance.now())+'ms '+detail);
    if(pickerTrace.length>16)pickerTrace.shift();
    builderDiagnosticsHistory.textContent=diagnosticTrace();
  }
  let diagnosticProgressIndex=-1,diagnosticProgressKey='',diagnosticProgressCount=0,diagnosticDropped=0;
  // Temporary widget-focused diagnostic view; other bridge features still run.
  const widgetFocusedDiagnostics=true;
  function recordBuilderDiagnostic(sample:string){
    if(widgetFocusedDiagnostics&&/^APP (waiting;|(?:native |retained )?activity |retained activity )/.test(sample))return;
    builderDiagnostics.hidden=chatPanel.hidden;
    const limit=150000;
    const key=(value:string)=>value.replace(/; appReceivedAt=\d+ms$/,'');
    const progress=/^t=\d+ms; generating=/.test(sample);
    const state=progress?sample.split('; ').filter(part=>/^(generating|userMatched|plainStream)=/.test(part)).join('; '):'';
    const last=builderDiagnosticSamples.at(-1);
    if(last&&key(last)===key(sample))return;
    if(progress&&diagnosticProgressIndex===builderDiagnosticSamples.length-1&&diagnosticProgressKey===state&&diagnosticProgressIndex>=0){
      diagnosticProgressCount++;
      builderDiagnosticSamples[diagnosticProgressIndex]=sample+'; progressSamples='+diagnosticProgressCount;
    }else{
      builderDiagnosticSamples.push(sample);
      diagnosticProgressIndex=progress?builderDiagnosticSamples.length-1:-1;
      diagnosticProgressKey=state;diagnosticProgressCount=1;
    }
    while(builderDiagnosticSamples.join('\n').length>limit&&builderDiagnosticSamples.length>1){
      let index=builderDiagnosticSamples.findIndex((entry,i)=>i>0&&i<builderDiagnosticSamples.length-1&&/^t=\d+ms; generating=/.test(entry));
      if(index<0)index=builderDiagnosticSamples.length>2?1:0;
      builderDiagnosticSamples.splice(index,1);diagnosticDropped++;
      if(diagnosticProgressIndex>=index)diagnosticProgressIndex--;
    }
    if(builderDiagnosticSamples[0]?.length>limit){builderDiagnosticSamples[0]=builderDiagnosticSamples[0].slice(0,limit-100)+' [oversized entry truncated]';diagnosticDropped++;}
    builderDiagnosticsSummary.textContent='Builder diagnostics · '+(builderRunning?'generating / observing':'last run');
    builderDiagnosticsLatest.textContent=sample;
    builderDiagnosticsHistory.textContent=diagnosticTrace();
  }
  function diagnosticTrace(){return (diagnosticDropped?'[Emergency limit: '+diagnosticDropped+' entries removed or truncated]\n':'')+[...builderDiagnosticSamples,...pickerTrace].join('\n');}
  function beginBuilderDiagnostic(source:'web'|'omnium'){
    builderDiagnosticSamples=[];diagnosticProgressIndex=-1;diagnosticProgressKey='';diagnosticProgressCount=0;diagnosticDropped=0;
    recordBuilderDiagnostic('APP start source='+source+'; submitted=no; responseChars=0');
    markBuilderDiagnosticState('starting');
    builderDiagnostics.open=true;
  }
  function showBuilderDiagnostic(message:string){
    if(!isBuilderDiagnosticProgress(message))return false;
    if(widgetFocusedDiagnostics){
      if(!message.startsWith('LIVE DIAG widget-')&&!message.startsWith('LIVE DIAG page=turn-match')&&!/error=|failure|failed/i.test(message))return true;
      if(message.startsWith('LIVE DIAG widget-dom ')){
        // Keep only the newest structural sample; a final snapshot supersedes streaming samples.
        builderDiagnosticSamples=builderDiagnosticSamples.filter(sample=>!sample.startsWith('widget-dom '));
        diagnosticProgressIndex=-1;
      }
    }
    let diagnostic=message.startsWith('LIVE DIAG ')?message.slice('LIVE DIAG '.length):message;
    // Once every matched widget was serialized, the full DOM details add
    // little to live binding diagnosis. Retain the count and route instead.
    if(widgetFocusedDiagnostics&&diagnostic.startsWith('widget-dom ')){
      try{const data=JSON.parse(diagnostic.slice('widget-dom '.length));if(data.matched===data.serialized&&data.serialized>0&&!data.controls?.some((control:{frame?:unknown})=>control.frame))diagnostic='widget-dom '+JSON.stringify({route:data.route,candidates:data.candidates,matched:data.matched,serialized:data.serialized});}catch{}
    }
    const sample=diagnostic+'; appReceivedAt='+Math.round(performance.now())+'ms';
    recordBuilderDiagnostic(sample);
    return true;
  }
  function markBuilderDiagnosticState(state:string){
    builderDiagnosticsSummary.textContent='Builder diagnostics · '+state;
  }
  const chatPanel=document.createElement('div');chatPanel.className='document-chat-panel';chatPanel.hidden=true;
  const chatToggle=makeButton('');chatToggle.className='document-chat-toggle';chatToggle.title='ChatGPT';chatToggle.setAttribute('aria-label','Toggle ChatGPT');chatToggle.setAttribute('aria-expanded','false');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 32 32');svg.setAttribute('aria-hidden','true');
  for(let i=0;i<6;i++){const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M16 5.5 C9 1 3 8 7 14 L16 19 L21 16');path.setAttribute('transform','rotate('+(i*60)+' 16 16)');path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','2.1');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');svg.append(path);}
  chatToggle.append(svg);
  const paintUnread=(active:boolean)=>chatToggle.classList.toggle('builder-unread',active);
  const viewingReply=()=>!document.hidden&&!closePending&&!view.root.hidden&&!chatPanel.hidden&&
    !document.documentElement.hasAttribute('data-window-pointer-bypass')&&
    (view.root.hasAttribute('data-front-document')||view.root.contains(document.activeElement));
  function acknowledgeReply(){if(viewingReply())builderUnread.open(builderDocumentId);}
  function completedReply(){
    // A new chat has no saved sidebar entry until the first turn.
    if(inheritNodeName){
      inheritNodeName=false;
      if(documentName&&documentName!==builderConversationTitle){
        if(documentName.length>200)feedback('Node name exceeds the 200-character ChatGPT title limit.');
        else if(!builderLinked||!renameBuilderChat(builderDocumentId,documentName))feedback('Reconnect the ChatGPT tab to rename it.');
      }
    }
    const closed=closePending||view.root.hidden||!view.root.isConnected;
    builderUnread.complete(builderDocumentId,!closed&&viewingReply(),closed?undefined:paintUnread);
  }
  document.addEventListener('visibilitychange',acknowledgeReply);
  view.root.addEventListener('focusin',acknowledgeReply);
  view.root.addEventListener('pointerdown',()=>{if(!chatPanel.hidden)builderUnread.open(builderDocumentId);},true);
  const panelSession=chatPanelSession(builderDocumentId);
  let chatConfigured=false;
  function showChat(open:boolean,remember=true){if(open&&managedDelta)return;
    if(remember)panelSession.save(open);
    if(open&&chatPanel.hidden&&!chatting&&!voiceActive&&!voicePending&&aiMode!==defaultMode){aiMode=defaultMode;updateControls();}
    if(!open)builderDropdown.close();
    if(open&&!document.hidden)builderUnread.open(builderDocumentId);
    chatPanel.hidden=!open;builderDiagnostics.hidden=!open;if(open){
    if(!draftEditor){
      draftPalettePaint=createDocumentPalettePaint(draftHost,true);
      draftEditor=new EditorView({parent:draftHost,state:createDraftState()});
    }
    refreshDraftPaint();renderLinked();
  }chatToggle.setAttribute('aria-expanded',String(open));if(open&&!chatConfigured){chatConfigured=true;void configure(true);}}
  chatToggle.onclick=()=>showChat(Boolean(chatPanel.hidden));
  const activityOutput=document.createElement('details');activityOutput.className='document-builder-activity';activityOutput.hidden=true;
  const activitySummary=document.createElement('summary');activitySummary.textContent='ChatGPT activity details';
  const activityText=document.createElement('pre');activityText.className='document-builder-activity-text';
  const activityTreeHost=document.createElement('div');activityTreeHost.className='document-builder-activity-tree';
  let builderActivityTree:ActivityTreeNode|undefined;
  const liveActivityControls=new Set<string>();
  function resetBuilderActivityTree(){
    builderActivityTree=undefined;liveActivityControls.clear();activityTreeHost.replaceChildren();activityText.textContent='';activityOutput.hidden=true;activityOutput.open=false;
  }
  function presentBuilderActivityTree(tree:ActivityTreeNode,label:string,source:'manual'|'outbound'){
    const control=findActivityControl(tree,label);
    if(!control?.id){
      builderActivity=undefined;lastBuilderTranscript?.setActivityDisclosure(false);setBuilderDisclosure(null);
      if(tree.kind!=='text'){resetBuilderActivityTree();return;}
    }else{
      builderActivity={type:'activity',activityId:control.id,label,expanded:Boolean(control.expanded),toggleable:true,source};
      lastBuilderTranscript?.setActivityDisclosure(true);
    }
    liveActivityControls.clear();
    const register=(node:ActivityTreeNode)=>{if(node.kind==='control'&&node.id)liveActivityControls.add(node.id);for(const child of node.children||[])register(child);};
    register(tree);
    builderActivityTree=tree;
    const shouldOpen=activityOutput.hidden;
    activitySummary.textContent='ChatGPT activity · '+label;
    activityTreeHost.replaceChildren(renderActivityTree(builderActivityTree,source));
    activityTreeHost.hidden=false;activityText.hidden=true;activityOutput.hidden=false;if(shouldOpen)activityOutput.open=true;
  }
  activityOutput.append(activitySummary,activityText,activityTreeHost);
  function findActivityControl(node:ActivityTreeNode,label:string):ActivityTreeNode|undefined{
    const clean=(value:string)=>Array.from(value).filter(char=>{const code=char.charCodeAt(0);return !((code>=0x200e&&code<=0x200f)||(code>=0x202a&&code<=0x202e)||(code>=0x2066&&code<=0x2069));}).join('').replace(/\s+/g,' ').trim().toLowerCase();
    if(node.kind==='control'&&clean(node.label)===clean(label))return node;
    for(const child of node.children||[]){const match=findActivityControl(child,label);if(match)return match;}
    return;
  }
  function renderActivityTree(node:ActivityTreeNode,source:'manual'|'outbound'):HTMLElement{
    if(node.kind==='control'){const details=document.createElement('details');details.className='document-builder-activity-node';details.open=Boolean(node.expanded);const summary=document.createElement('summary');summary.textContent=node.label;details.append(summary);summary.addEventListener('click',event=>{event.preventDefault();if(node.id&&liveActivityControls.has(node.id)){const toggle=source==='manual'?toggleBuilderActivity:toggleBuilderTaskActivity;toggle(node.id,builderDocumentId);}});for(const child of node.children||[])details.append(renderActivityTree(child,source));return details;}
    if(node.kind==='link'){const item=document.createElement('div');item.className='document-builder-activity-link';item.textContent=node.host?node.label+' · '+node.host:node.label;return item;}
    if(node.kind==='group'){const group=document.createElement('div');group.className='document-builder-activity-group';for(const child of node.children||[])group.append(renderActivityTree(child,source));return group;}
    const text=document.createElement('div');text.className='document-builder-activity-text-node';text.textContent=node.label;return text;
  }
  const categories=document.createElement('div');categories.className='document-chat-categories';
  const categoryBodies=document.createElement('div');categoryBodies.className='document-chat-category-bodies';
  const categoryTabs:Array<{heading:HTMLButtonElement;body:HTMLDivElement;name:string}>=[];
  function category(name:string,...items:HTMLElement[]){
    const heading=makeButton(name),body=document.createElement('div');
    setIcon(heading,name==='Accounts'?'Account':name,name);
    heading.classList.add('document-chat-category');heading.setAttribute('aria-expanded','false');body.className='document-tools document-chat-controls';body.hidden=true;body.append(...items);categories.append(heading);categoryBodies.append(body);
    categoryTabs.push({heading,body,name});
    heading.onclick=()=>{const open=body.hidden;for(const tab of categoryTabs){const active=open&&tab.heading===heading;tab.body.hidden=!active;tab.heading.setAttribute('aria-expanded',String(active));}};return heading;
  }
  accountPanel.hidden=false;
  controls.replaceChildren(modeButton,messageCollapseToggle,billingLabel,model,effort,regenerate,readAloud,builderPicker,builderChoiceRoot,builderEffortLabel,nativeStopButton,builderButton);
  category('Accounts',accountPanel);
  category('Generation',speedLabel,outputLimit,reasoningSummaryButton);
  category('Context',contextButton,cacheModeSelect,linkedControls);
  category('Tools',webSearch,workspaceToolsButton,githubButton,githubPanel,generateImageButton);
  category('Usage',estimateButton,ledgerButton,usageButton,usageDetail);
  const diagnosticHeading=category('Diagnostics',diagnosticPanel,builderDiagnostics);
  const diagnosticTab=document.createElement('div');
  diagnosticTab.className='document-diagnostics-tab';
  diagnosticHeading.replaceWith(diagnosticTab);
  diagnosticTab.append(diagnosticHeading,builderDiagnosticsActions);
  const modeCapabilities:Record<'actor'|'builder',HTMLElement[]>={actor:[regenerate,readAloud,billingLabel,model,effort,accountPanel,outputLimit,reasoningSummaryButton,contextButton,cacheModeSelect,linkedControls,webSearch,workspaceToolsButton,githubButton,githubPanel,generateImageButton,estimateButton,ledgerButton,usageButton,usageDetail,diagnosticPanel],builder:[builderPicker,builderChoiceRoot,builderEffortLabel,builderDiagnostics,builderDiagnosticsActions,historyRow]};
  const modeDisplays=new Map<HTMLElement,string>();
  for(const item of [...modeCapabilities.actor,...modeCapabilities.builder])modeDisplays.set(item,item.style.display);
  function syncModeControls(){
    const modeLabel=isBuilder()?'Builder':'Actor';setIcon(modeButton,modeLabel,'AI mode: '+modeLabel+' (switch mode)');modeButton.hidden=!builderAvailable;modeButton.disabled=chatting||loading||voiceActive||voicePending;

    for(const mode of ['actor','builder'] as const)for(const item of modeCapabilities[mode])item.style.display=mode===aiMode?(modeDisplays.get(item)??''):'none';
    for(const tab of categoryTabs){const applicable=[...tab.body.children].some(item=>!modeCapabilities[isBuilder()?'actor':'builder'].includes(item as HTMLElement));tab.heading.hidden=!applicable;if(!applicable){tab.body.hidden=true;tab.heading.setAttribute('aria-expanded','false');}}
  }
  modeButton.onclick=()=>{if(modeButton.disabled)return;aiMode=isBuilder()?'actor':'builder';updateControls();};
  let builderActivity:({type:'activity';activityId:string;label:string;expanded:boolean;toggleable:boolean;source:'manual'|'outbound'})|undefined;
  function toggleBuilderProgress(){
    const activity=builderActivity;
    if(!activity?.toggleable)return;
    activityOutput.open=true;
    recordBuilderDiagnostic('APP activity toggle requested label='+activity.label+'; expanded='+activity.expanded+'; source='+activity.source);
    const sent=activity.source==='manual'?toggleBuilderActivity(activity.activityId,builderDocumentId):toggleBuilderTaskActivity(activity.activityId,builderDocumentId);
    if(!sent)feedback('ChatGPT activity link is unavailable. Re-link the paired tabs.');
  }
  let lastBuilderTranscript:ReturnType<typeof builderTranscript>|undefined;
  function clearBuilderActivity(){builderActivity=undefined;resetBuilderActivityTree();lastBuilderTranscript?.setActivityDisclosure(false);setBuilderDisclosure(null);}
  function setBuilderDisclosure(position:number|null){
    if(editor&&view.root.isConnected)editor.dispatch({effects:builderDisclosurePosition.of(position),annotations:Transaction.addToHistory.of(false)});
  }
  categories.addEventListener('keydown',event=>event.stopPropagation());
  categoryBodies.addEventListener('keydown',event=>event.stopPropagation());
  view.body.append(activityOutput);
  const chatOptions=document.createElement('div');chatOptions.className='document-chat-options';
  chatOptions.append(controls,categories,categoryBodies,reviews,attachmentList,githubProposalPanel,reasoningSummaryPanel,imagePreview);
  chatPanel.append(chatOptions,composer);
  if(localChat){
    const edge=view.root.querySelector(':scope > .panel-edge')!;
    edge.append(chatSubtitle);
    edge.addEventListener('contextmenu',event=>{
      const target=chatSubtitle.textContent?chatSubtitle:edge.querySelector('span');
      if(event.target===target)renamePairedChat(event as MouseEvent);
    });
    view.body.append(chatPanel,chatToggle);chatToggle.hidden=managedDelta;}
  updateControls();
  send.onclick=()=>{if(isBuilder()&&builderLinked&&voiceActive){voicePending=startBuilderVoice(true,builderDocumentId);updateControls();return;}if(chatting&&!isBuilder()){stopCurrentGeneration();return;}if(isBuilder()){if(builderLinked&&!draftText().trim()&&!attachments.length){voicePending=startBuilderVoice(false,builderDocumentId);if(!voicePending)feedback('Link Builder to ChatGPT first.');updateControls();}else void buildWithWeb();}else void sendChat();};
  builderButton.onclick=()=>{if(builderRunning)stopCurrentGeneration();};
  nativeStopButton.onclick=()=>{if(nativeBusy&&!stopBuilderNative(builderDocumentId))feedback('Native ChatGPT Stop is unavailable. Check the linked tab.');};
  builderSyncButton.onclick=()=>{builderTabDropdown.close();if(builderLinkWanted)unlinkBuilder();else linkBuilder();};
  let tabMenuRequest=0;
  builderSyncButton.oncontextmenu=async event=>{
    event.preventDefault();event.stopPropagation();
    if(chatting||builderRunning||creatingBuilderTab||builderNewTabPending){feedback('Wait for the current Builder operation before switching tabs.');return;}
    const request=++tabMenuRequest;
    builderTabDropdown.close();
    try{
      const tabs=await listBuilderTabs(builderDocumentId);
      if(request!==tabMenuRequest||!view.root.isConnected||!isBuilder()||chatting||builderRunning)return;
      const tabOption=(tab:typeof tabs[number])=>new Option(tab.label+' · '+tab.title+(tab.busy?' (generating)':tab.linked&&!tab.current?' (linked)':''),String(tab.id));
      const group=(label:string,options:HTMLOptionElement[])=>{const result=document.createElement('optgroup');result.label=label;result.append(...options);return result;};
      const placeholder=new Option('Choose ChatGPT tab','');placeholder.disabled=true;
      const local=tabs.filter(tab=>!tab.otherWindow),other=tabs.filter(tab=>tab.otherWindow);
      builderTabSelect.replaceChildren(placeholder,group('Create chat',[new Option('+ Regular chat','new'),new Option('+ Temporary · personalized','personalized'),new Option('+ Temporary · unpersonalized','unpersonalized')]),...(local.length?[group('This window',local.map(tabOption))]:[]),...(other.length?[group('Other windows',other.map(tabOption))]:[]));builderTabSelect.value=String(tabs.find(tab=>tab.current)?.id??'');builderTabDropdown.sync();
      builderSyncButton.focus({preventScroll:true});builderTabDropdown.open();
    }catch(error){if(request===tabMenuRequest)feedback(error instanceof Error?error.message:String(error));}
  };
  builderTabSelect.onchange=async()=>{
    if(chatting||builderRunning||creatingBuilderTab||builderNewTabPending||!builderTabSelect.value)return;
    const choice=builderTabSelect.value;
    const mode:BuilderChatMode|undefined=choice==='new'?'regular':choice==='personalized'||choice==='unpersonalized'?choice:undefined;
    if(!mode){
      const targetId=Number(choice);if(!Number.isSafeInteger(targetId))return;
      unlinkBuilder(false);linkBuilder(true,targetId);return;
    }
    const request=++tabMenuRequest;
    creatingBuilderTab=true;builderTabDropdown.close();updateControls();feedback('Opening a new ChatGPT chat…');
    try{
      const targetId=await createBuilderTab(builderDocumentId,mode,detail=>{if(view.root.isConnected)recordBuilderDiagnostic('APP temporary-chat '+detail);});
      if(request!==tabMenuRequest||!view.root.isConnected||!isBuilder()||chatting||builderRunning||managedDelta)return;
      unlinkBuilder(false,true);builderNewTabPending=true;
      inheritNodeName=mode==='regular'&&!!documentName;
      linkBuilder(true,targetId,2);
    }catch(error){if(view.root.isConnected){const message=error instanceof Error?error.message:String(error);recordBuilderDiagnostic('APP create-chat '+mode+' failed: '+message);feedback(message);}}
    finally{creatingBuilderTab=false;if(view.root.isConnected)updateControls();}
  };
  generateImageButton.onclick=()=>{if(!chatting&&!loading)void generateWorkspaceImage();};
  reasoningSummaryButton.onclick=()=>{if(!chatting){reasoningSummaryEnabled=!reasoningSummaryEnabled;updateControls();}};
  workspaceToolsButton.onclick=()=>{if(!chatting){workspaceToolsEnabled=!workspaceToolsEnabled;updateControls();}};
  async function generateWorkspaceImage(){
    const prompt=draftText().trim(),accountIndex=Number(account.value);
    if(!prompt||selectedAccount()?.provider!=='api'||!selectedAccount()?.connected)return;
    const controller=new AbortController();imageGenerationAbort=controller;loading=true;updateControls();feedback('Generating image with the paid API…');
    try{
      const result=await chat.generateImage(prompt,controller.signal,accountIndex,'1024x1024','medium');
      if(controller.signal.aborted)return;
      generatedImage={dataUrl:result.dataUrl,model:result.model,prompt};
      const preview=document.createElement('img');preview.alt='Generated image preview';preview.src=result.dataUrl;preview.className='document-chat-generated-image';preview.style.maxWidth='100%';preview.style.maxHeight='320px';preview.style.objectFit='contain';
      const details=document.createElement('span');details.textContent=result.model+' · 1024 × 1024 · Medium quality · API billed';
      const download=makeButton('Download WebP');download.onclick=()=>{const link=document.createElement('a');link.href=result.dataUrl;link.download='ai-image.webp';link.click();};
      const insert=makeButton('Insert into workspace');insert.onclick=()=>{if(!generatedImage||chatting||loading)return;void insertGeneratedImage();};
      imagePreview.replaceChildren(preview,details,download,insert);imagePreview.hidden=false;feedback('Image generated. Review it, then choose Insert into workspace.');
    }catch(error){if(!controller.signal.aborted)feedback(error instanceof Error?error.message:String(error));}
    finally{if(imageGenerationAbort===controller)imageGenerationAbort=undefined;loading=false;updateControls();}
  }
  async function insertGeneratedImage(){
    if(!generatedImage||!workspace){feedback('Workspace insertion is unavailable.');return;}
    try{
      const blob=await (await fetch(generatedImage.dataUrl)).blob();
      const bitmap=await createImageBitmap(blob);let width=bitmap.width,height=bitmap.height,quality=0.82,packed:Blob|null=null;
      const canvas=document.createElement('canvas'),context=canvas.getContext('2d');if(!context)throw Error('Image conversion is unavailable.');
      for(let attempt=0;attempt<8;attempt++){
        canvas.width=width;canvas.height=height;context.clearRect(0,0,width,height);context.drawImage(bitmap,0,0,width,height);
        packed=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/webp',quality));
        if(packed&&packed.size<=900000)break;
        width=Math.max(256,Math.round(width*0.82));height=Math.max(256,Math.round(height*0.82));quality=Math.max(0.48,quality-0.06);
      }
      bitmap.close();if(!packed||packed.size>900000)throw Error('Generated image could not be compressed below the workspace 900 KB asset limit.');
      const dataUrl=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('Could not prepare generated image.'));reader.readAsDataURL(packed!);});
      const name='AI image '+new Date().toLocaleString();
      workspace.change(world=>{
        const owner=locate(world,origin);if(!owner)throw Error('The document node no longer exists.');
        const assets=world.assets??(world.assets=[]);if(assets.length>=100)throw Error('The workspace visual library is full.');
        const id='ai-image-'+crypto.randomUUID();assets.push({id,name,kind:'image',dataUrl});
        const node=addStructure(world,[owner.position[0]+1,owner.position[1],owner.position[2]]);node.label=generatedImage!.prompt.slice(0,120)||name;node.visual={assetId:id,size:1.4};
      });
      generatedImage=undefined;imagePreview.replaceChildren();imagePreview.hidden=true;feedback('Generated image inserted as a new visual node.');
    }catch(error){feedback(error instanceof Error?error.message:String(error));}
  }
  view.root.addEventListener('keydown',event=>{if(event.key==='Escape'&&chatting){event.preventDefault();event.stopPropagation();view.close();}else if(event.key==='Escape'&&imageGenerationAbort){event.preventDefault();event.stopPropagation();imageGenerationAbort.abort();}},true);
  composer.addEventListener('keydown',event=>event.stopPropagation());
  function builderTranscript(target:EditorView,prompt:string,disclosure:(position:number|null)=>void=()=>{},files:(File|undefined)[]=[]){
    let recorded=false,invalidated=false,completionPending=false,renderScheduled=false,hasActivity=false,committed=false;
    let responseFrom=0,responseText='',receivedText='',original='',prefix='',at=0,replaceTo=0,jobId:string|undefined;
    let settle:((ok:boolean)=>void)|undefined;
    let renderTimer:ReturnType<typeof setTimeout>|undefined,lastRender=performance.now(),credit=0;
    let preview:ReturnType<typeof createDocumentStreamPreview>|undefined;
    function currentDocumentMatches(){
      const world=read(),node=locate(world,origin);
      const documentText = fromSource(sliceSource(target.state));
      return view.root.isConnected&&editor===target&&!!node&&!deltaLocked()&&!failed&&
        JSON.stringify(inherited(node,world).text??{version:1,content:[]})===(recorded?original:JSON.stringify(documentText));
    }
    function restore(){
      const current=preview;preview=undefined;
      try{if(current)disclosure(null);}finally{if(current)current.restore(view.root.isConnected&&editor===target);}
    }
    function stop(ok=false){
      restore();invalidated=true;completionPending=false;settle?.(ok);settle=undefined;
      if(renderTimer!==undefined)clearTimeout(renderTimer);
      if(view.root.isConnected&&!ok)refreshAppearance();
    }
    function scheduleRender(){if(!renderScheduled&&!invalidated){renderScheduled=true;renderTimer=setTimeout(()=>{renderScheduled=false;try{renderNext();}catch(error){try{stop();}finally{setStreaming(false);settle?.(false);settle=undefined;feedback(error instanceof Error?error.message:String(error));}}},Number.isFinite(outputRate())?16:0);}}
    function renderNext(){
      if(invalidated||!recorded||!preview)return;
      if(!currentDocumentMatches()){
        stop();feedback('Document unavailable or changed. Builder response remains in the paired ChatGPT tab.');return;
      }
      const now=performance.now();credit=Number.isFinite(outputRate())?Math.min(1000,(Number.isFinite(credit)?credit:0)+outputBudget(now-lastRender)):Infinity;lastRender=now;
      if(completionPending){responseText=receivedText;}
      else if(!receivedText.startsWith(responseText)){
        let common=0;
        for(const letter of responseText){if(receivedText.slice(common,common+letter.length)!==letter)break;common+=letter.length;}
        preview.replace(responseFrom+common,responseFrom+responseText.length,'');
        responseText=responseText.slice(0,common);
      }else if(responseText.length<receivedText.length){
        const letter=pacedChunk(receivedText,responseText.length,Math.floor(credit));
        if(!letter){scheduleRender();return;}
        if(Number.isFinite(credit))credit-=Array.from(letter).length;
        const end=responseFrom+responseText.length;preview.replace(end,end,letter);
        responseText+=letter;
      }
      if(responseText.length<receivedText.length){scheduleRender();return;}
      credit=0;lastRender=performance.now();
      if(completionPending){
        // Restore the persistent baseline before the single committed turn.
        const finalText=prefix+responseText+'\n\n';
        restore();
        isolatedSave=true;generatedSave=at===replaceTo?{from:at,insert:finalText}:undefined;
        try{
          target.dispatch({changes:{from:at,to:replaceTo,insert:finalText},selection:{anchor:at+finalText.length},scrollIntoView:true,annotations:[Transaction.userEvent.of('input.complete'),Transaction.addToHistory.of(false)]});
          // Builder text is committed to the workspace during this dispatch.
          // Rebuild custom Markdown/glyph decorations from that committed world
          // immediately, rather than relying on a later window reload to repaint.
          target.dispatch({effects:refreshDocumentGlyphs.of()});
          target.requestMeasure();
        }finally{isolatedSave=false;generatedSave=undefined;}
        if(!failed){committed=true;if(jobId&&interruptedTurn?.id===jobId)setInterruptedTurn(undefined);disclosure(hasActivity?responseFrom-1:null);}
        if(!failed)feedback('Builder response received from ChatGPT Web.');
        stop(!failed);
      }
    }
    return {
      submit(id?:string){
        if(recorded||invalidated)return;jobId=id;
        if(!currentDocumentMatches())throw Error('Prompt submitted in ChatGPT, but the document is no longer available for recording. Check the paired tab before retrying.');
        const resuming=jobId&&interruptedTurn?.id===jobId?interruptedTurn:undefined;
        const range=resuming?locateInterruptedBuilderTurn(target.state.doc.toString(),resuming):undefined;
        if(resuming&&!range)throw Error('The interrupted Builder turn was edited or moved ambiguously. Kept the document unchanged; read the response in ChatGPT.');
        at=range?.from??target.state.doc.length;replaceTo=range?.to??at;
        prefix=range?.prefix??((at?'\n\n':'')+'**You**\n'+prompt+'\n\n**Builder**\n');
        responseText=receivedText=range?.response??'';
        original=JSON.stringify((target===editor?savedDocument(target.state):fromSource(sliceSource(target.state))));responseFrom=at+prefix.length;
        preview=createDocumentStreamPreview(target,setStreaming,dispatchStreamPreview,range);
        recorded=true;preview.begin(prefix+responseText);
        if(files.length){
          sentFiles.set(at+(at?2:0),{body:prompt,files});
          if(sentFiles.size>32)sentFiles.delete(sentFiles.keys().next().value!);
        }
      },
      followUp(text:string){
        if(!recorded||invalidated||!preview||completionPending||!currentDocumentMatches())return;
        const insert='\n\n**You**\n'+text;
        const at=responseFrom-'\n\n**Builder**\n'.length;
        preview.replace(at,at,insert);
        prefix=prefix.slice(0,-'\n\n**Builder**\n'.length)+insert+'\n\n**Builder**\n';
        responseFrom+=insert.length;
        if(hasActivity)disclosure(responseFrom-1);
      },
      update(reply:string){
        if(!recorded||invalidated||!currentDocumentMatches()){
          if(!invalidated)feedback('Document unavailable or changed. Builder response remains in the paired ChatGPT tab.');
          stop();return false;
        }
        receivedText=reply;scheduleRender();return true;
      },
      complete(reply:string){
        if(!this.update(reply))return Promise.resolve(false);
        completionPending=true;return new Promise<boolean>(resolve=>{settle=resolve;scheduleRender();});
      },
      setActivityDisclosure(active:boolean){const changed=active!==hasActivity;hasActivity=active;if(recorded&&(!invalidated||committed&&changed))disclosure(active?responseFrom-1:null);},
      cancel(){
        if(invalidated)return;
        // A stopped turn retains every received character, including paced output.
        const retain=recorded&&currentDocumentMatches();
        const finalText=prefix+(receivedText?receivedText+'\n\n':'');
        restore();
        if(retain){
          isolatedSave=true;generatedSave=at===replaceTo?{from:at,insert:finalText}:undefined;
          try{
            target.dispatch({changes:{from:at,to:replaceTo,insert:finalText},selection:{anchor:at+finalText.length},scrollIntoView:true,annotations:[Transaction.userEvent.of('input.complete'),Transaction.addToHistory.of(false)]});
            target.dispatch({effects:refreshDocumentGlyphs.of()});
            target.requestMeasure();
          }finally{isolatedSave=false;generatedSave=undefined;}
          if(!failed){committed=true;if(jobId)setInterruptedTurn(interruptedBuilderTurn(jobId,at,prefix,receivedText));}
        }
        stop(!failed&&retain);
        if(committed)disclosure(hasActivity?responseFrom-1:null);
      }
    };
  }
  let manualBuilder:{identifiedPrompt?:string;earlyFollowUps?:string[];id:string;controller:AbortController;transcript?:ReturnType<typeof builderTranscript>;replacement?:{target:EditorView;source:string;range:BuilderResponseRange};draining?:boolean;completed?:boolean;activity?:{activityId:string;label:string;expanded:boolean;toggleable:boolean}}|undefined;
  let retainedManualActivityId:string|undefined;
  const pendingManualEvents:BuilderSyncEvent[]=[];
  function stopCurrentGeneration(){
    if(manualBuilder){abandonBuilderManual(builderDocumentId,manualBuilder.id);finishManual();feedback('Omnium capture stopped. ChatGPT may continue generating.');return;}
    chatAbort?.abort();
  }
  function finishManual(){
    if(!manualBuilder)return;
    const manual=manualBuilder,controller=manual.controller;manualBuilder=undefined;
    if(manual.completed&&!controller.signal.aborted)completedReply();
    try{if(!manual.completed){if(builderActivity?.source==='manual')builderActivity=undefined;manual.transcript?.setActivityDisclosure(false);manual.transcript?.cancel();}}catch(error){feedback(error instanceof Error?error.message:String(error));setStreaming(false);}
    if(builderDiagnostics&&!builderDiagnostics.hidden&&!builderDiagnosticsSummary.textContent.includes('completed')&&!builderDiagnosticsSummary.textContent.includes('failed'))markBuilderDiagnosticState('stopped');
    if(chatAbort===controller){chatAbort=undefined;chatting=false;builderRunning=false;updateControls();renderAttachments();if(view.root.isConnected)refreshAppearance();finishDeferredClose();}
  }
  const builderLinkKey='omnium.builder-link.1:'+JSON.stringify(origin);
  const historyOwnershipKey='omnium.builder-history.1:'+builderDocumentId;
  const interruptedTurnKey='omnium.builder-interrupted.1:'+builderDocumentId;
  let interruptedTurn:InterruptedBuilderTurn|undefined;
  try{interruptedTurn=readInterruptedBuilderTurn(sessionStorage.getItem(interruptedTurnKey));}catch{}
  function setInterruptedTurn(turn:InterruptedBuilderTurn|undefined){interruptedTurn=turn;try{if(turn)sessionStorage.setItem(interruptedTurnKey,JSON.stringify(turn));else sessionStorage.removeItem(interruptedTurnKey);}catch{}}
  let skipRecoveredHistory:{prompt:string;text:string}|undefined;
  function completeInterruptedTurn(id:string,text:string,prompt:string){
    if(!editor||chatting||managedDelta||failed||interruptedTurn?.id!==id)return;
    const range=locateInterruptedBuilderTurn(editor.state.doc.toString(),interruptedTurn);
    if(!range){skipRecoveredHistory={prompt,text};feedback('The interrupted Builder turn was edited; preserved it without appending a duplicate.');return;}
    isolatedSave=true;
    try{editor.dispatch({changes:{from:range.from,to:range.to,insert:range.prefix+text+'\n\n'},annotations:Transaction.addToHistory.of(false)});editor.dispatch({effects:refreshDocumentGlyphs.of()});}
    finally{isolatedSave=false;}
    if(!failed){setInterruptedTurn(undefined);feedback('Recovered the completed ChatGPT response in its original turn.');refreshAppearance();}
  }
  let historyOwnership:BuilderHistoryOwnership|undefined,historyRequestPending=false,resumeHistoryImport=false;
  try{historyOwnership=readBuilderHistoryOwnership(sessionStorage.getItem(historyOwnershipKey));}catch{}
  function unlinkBuilder(announce=true,preserveIntent=false){
    if(announce){pickerSnapshots.clear();pickerTrace.length=0;copyPicker.disabled=true;}
    if(!preserveIntent){inheritNodeName=false;reloadCheckUntil=0;builderTitles.set(builderDocumentId,'');builderNewTabPending=false;builderLinkWanted=false;clearTimeout(builderLinkRetry);try{sessionStorage.removeItem(builderLinkKey);}catch{}}
    const stop=stopBuilderSync;stopBuilderSync=undefined;builderLinked=false;nativeBusy=false;builderConnectionLabel='';builderConversationTitle='';voiceActive=false;voicePending=false;pendingManualEvents.length=0;historyRequestPending=resumeHistoryImport=false;branchPending=false;skipRecoveredHistory=undefined;stop?.();
    // The subscribed native stream and the outbound task port are separate.
    // Explicit unlink detaches both immediately, retaining only received text.
    if(!preserveIntent&&builderRunning&&!manualBuilder){const controller=chatAbort;chatAbort=undefined;chatting=false;builderRunning=false;controller?.abort();}
    finishManual();updateControls();renderAttachments();
    if(announce)feedback('ChatGPT conversation unlinked from this document.');
  }
  let widgetDocCache:EditorState['doc']|undefined,widgetIdsCache:string[]=[];
  function linkedWidgetIds(){
    if(!editor||chatting||builderRunning||!view.root.isConnected)return [];
    if(editor.state.doc!==widgetDocCache){widgetDocCache=editor.state.doc;widgetIdsCache=responseWidgetIds(widgetDocCache.toString());}
    return widgetIdsCache;
  }
  function applyHistoryScope(turns:BuilderImportedTurn[],partial=false,liveOnly=false,scope?:BuilderImportScope){
    if(!editor||chatting||managedDelta||failed)return;
    // Empty/error replies are not authoritative deletion requests.
    if(!turns.length&&!liveOnly){feedback('No completed ChatGPT turns were detected; previous history retained.');return;}
    const target=editor,{changes,ownership,removed}=builderHistoryReconciliation(target.state.doc.toString(),turns,historyOwnership,partial,typeof scope==='number'?scope:undefined);
    if(changes.length){
      isolatedSave=true;
      try{target.dispatch({changes,annotations:Transaction.addToHistory.of(false)});target.dispatch({effects:refreshDocumentGlyphs.of()});}
      finally{isolatedSave=false;}
    }
    if(!failed){
      historyOwnership=ownership;try{sessionStorage.setItem(historyOwnershipKey,JSON.stringify(ownership));}catch{}
      feedback(liveOnly?'Live only · previous imported history removed; future ChatGPT turns will be captured.':'ChatGPT history synchronized ('+turns.length+' selected turns'+(removed?'; '+removed+' removed':'')+').'+(partial?' Import incomplete. Unconfirmed turns within the selection were retained.':''));
    }
    if(changes.length)refreshAppearance();
  }
  function requestHistoryImport(){
    const scope=selectedImportScope();
    if(chatting||managedDelta||failed||historyRequestPending)return;
    if(!builderLinked){
      if(stopBuilderSync)resumeHistoryImport=true;
      return;
    }
    if(scope==='live'){applyHistoryScope([],false,true);return;}
    if(importBuilderHistory(builderDocumentId,scope)){historyRequestPending=true;feedback('Importing selected ChatGPT history…');}else feedback('Link ChatGPT before importing history.');
  }
  function linkBuilder(announce=true,targetId?:number,newChatRetries=0){
    builderLinkWanted=true;
    try{sessionStorage.setItem(builderLinkKey,'1');}catch{}
    updateControls();
    if(stopBuilderSync||!editor||managedDelta||builderButton.hidden)return;
    clearTimeout(builderLinkRetry);
    let connectedOnce=false;
    stopBuilderSync=subscribeBuilder(event=>{
      if(event.type==='ready'){connectedOnce=true;builderNewTabPending=false;}
      // A new tab can still be initializing or briefly reload after creation.
      // Retry the exact selected ID only; never fall back to the old chat.
      if(event.type==='error'&&builderNewTabPending&&!connectedOnce&&targetId!==undefined){
        if(newChatRetries>0&&builderLinkWanted&&/not ready|did not connect|link disconnected|before delivery|receiving end does not exist|could not establish connection/i.test(event.message)&&!/outdated|stale|changed before linking|disabled/i.test(event.message)){
          stopBuilderSync=undefined;builderLinked=false;updateControls();
          recordBuilderDiagnostic('APP new-chat link retry: '+event.message);feedback('Waiting for the new ChatGPT chat to connect…');
          builderLinkRetry=setTimeout(()=>{if(builderLinkWanted&&view.root.isConnected)linkBuilder(announce,targetId,newChatRetries-1);},1200);
          return;
        }
        builderNewTabPending=false;
      }
      handleBuilderEvent(event,announce);
      if(event.type==='error'&&builderLinkWanted){
        // An unavailable saved conversation requires a deliberate tab selection, not another automatic retry.
        if(/Outdated Builder extension|Stale ChatGPT page bridge|The saved ChatGPT conversation is unavailable\./i.test(event.message)){unlinkBuilder(false);return;}
        if(targetId!==undefined&&!connectedOnce){unlinkBuilder(false);return;}
        builderLinked=false;updateControls();
        stopBuilderSync=undefined;
        builderLinkRetry=setTimeout(()=>{if(builderLinkWanted&&view.root.isConnected)linkBuilder(false);},1200);
      }
    },linkedWidgetIds,builderDocumentId,announce,targetId,announce?selectedImportScope():undefined,builderNewTabPending?undefined:interruptedTurn?.id);
  }
  function handleBuilderEvent(event:BuilderSyncEvent,announce=false){
    if(event.type==='native-state'){
      if(builderLinked&&!pickerQueue.busy&&event.picker){
        const {current,effortLabel,effort}=event.picker;
        const changed=current&&current!==builderModelName;
        applyPickerState(event.picker);
        const summary=current+' '+effortLabel;
        if(!effort&&summary!==lastPickerSummary&&(changed||effortLabel&&effortLabel!==confirmedPower?.label))requestPicker('read');
        lastPickerSummary=summary;
      }
      if(builderLinked)showBuilderUsage(event.usage);
      onNativeState(event.busy,event.message,event.idle);return;
    }
    if(event.type==='picker-result'){
      const completed=pickerQueue.complete();
      if(!completed||!builderLinked)return;
      if(event.pickerDom){
        copyPicker.disabled=false;
        const key=event.message?'failure-'+completed.action:completed.action;
        pickerSnapshots.set(key,'APP picker-dom '+Math.round(performance.now())+'ms '+completed.action+' '+(event.message?'failed':'ok')+' '+event.pickerDom);
      }
      if(!pickerQueue.busy)builderPicker.removeAttribute('aria-busy');
      if(event.message){
        tracePicker('failed '+completed.action+' · '+event.message.slice(0,1200));
        if(completed.action!=='read')feedback(event.message);
      }
      if(!event.message)tracePicker('done '+completed.action+' items='+event.items.length+' effort='+(event.effort?.value??'unavailable'));
      applyPickerState(event);
      if(completed.action==='choose'&&!event.message&&!event.items.length&&!event.effort&&!pickerQueue.busy)requestPicker('read');
      updateControls();
      if(event.items.length&&!pickerQueue.busy&&isBuilder()&&!chatPanel.hidden&&!builderPicker.disabled){
        const placeholder=new Option('Choose model','',true,true);placeholder.hidden=true;
        builderChoices.replaceChildren(placeholder,...event.items.map(item=>new Option(item,item)));
        builderDropdown.sync();builderDropdown.open();
      }
      return;
    }
    if(event.type==='rename-result'){if(event.message)feedback(event.message);return;}
    if(event.type==='start-voice-result'){voicePending=false;if(typeof event.active==='boolean')voiceActive=event.active;updateControls();if(event.message)feedback(event.message);return;}
    if(event.type==='branch-response-result'){branchPending=false;updateControls();recordBuilderDiagnostic('APP branch '+(event.accepted?'requested':'failed')+': '+event.message);feedback(event.message);return;}
    if(event.type==='upload-open-error'||event.type==='read-aloud-result'){feedback(event.message);return;}
    if(event.type==='file-action-result'){recordBuilderDiagnostic('file-action '+JSON.stringify(event).slice(0,800));feedback(event.message);return;}
      if(!view.root.isConnected||!editor){unlinkBuilder(false);return;}
      if(event.type==='resume-complete'){completeInterruptedTurn(event.id,event.text,event.prompt);return;}
      if(event.type==='history-check-result'){
        reloadCheckUntil=0;
        recordBuilderDiagnostic('APP direct-history '+event.message);
        feedback('Direct history · '+event.message);return;
      }
      if(event.type==='history-import'){
        historyRequestPending=false;
        if(chatting||managedDelta||failed){feedback('Document unavailable for ChatGPT history import.');return;}
        recordBuilderDiagnostic('APP history-import '+(event.diagnostic||JSON.stringify({received:event.turns.length,partial:event.partial})));
        if(event.scope!==undefined&&event.scope!==selectedImportScope()){requestHistoryImport();return;}
        const skip=skipRecoveredHistory;skipRecoveredHistory=undefined;
        applyHistoryScope(skip?event.turns.filter(turn=>!(turn.prompt.trim()===skip.prompt.trim()&&turn.response.trim()===skip.text.trim())):event.turns,event.partial||Boolean(skip),false,skip?undefined:event.scope);return;
      }
      if(event.type==='widget-action-diagnostic'){recordBuilderDiagnostic('widget-action '+event.message);return;}
      if(event.type==='widget-content'){
        if(!chatting&&!builderRunning){const changes=responseWidgetContentChanges(editor.state.doc.toString(),event.before,event.after);
          if(changes.length)editor.dispatch({changes,annotations:Transaction.addToHistory.of(false)});
          recordBuilderDiagnostic('widget-content edits='+changes.length+' before='+event.before.length+' after='+event.after.length);}
        return;
      }
      if(event.type==='widget-states'){
        if(!chatting&&!builderRunning){const changes=responseWidgetChanges(editor.state.doc.toString(),event.states);if(changes.length){editor.dispatch({changes,annotations:Transaction.addToHistory.of(false)});recordBuilderDiagnostic('widget-sync updated='+changes.length);}}
        return;
      }
      if(event.type==='pending'){
        // A suspended link can discard the outstanding reply before ready.
        resumeHistoryImport ||= historyRequestPending;
        historyRequestPending=false;
        branchPending=false;nativeBusy=false;voiceActive=false;voicePending=false;builderLinked=false;updateControls();if(!builderRunning&&!builderDiagnosticSamples.length){recordBuilderDiagnostic('APP paired bridge: connecting; responseChars=0');markBuilderDiagnosticState('connecting');}return;}
      if(event.type==='link-info'){
        builderConnectionLabel=event.connectionLabel;builderConversationTitle=event.conversationTitle||'';
        if(event.titleEdited)applyWebsiteTitle(builderConversationTitle);
        builderTitles.set(builderDocumentId,builderConversationTitle);updateControls();return;
      }
      if(event.type==='ready'){builderLinked=true;requestPicker('read');builderConnectionLabel=event.connectionLabel||'';builderConversationTitle=event.conversationTitle||'';builderTitles.set(builderDocumentId,builderConversationTitle);updateControls();if(announce&&!resumeHistoryImport&&selectedImportScope()==='live')applyHistoryScope([],false,true);if(!builderRunning&&(!builderDiagnosticSamples.length||builderDiagnosticsSummary.textContent?.endsWith('connecting'))){recordBuilderDiagnostic('APP paired bridge: connected; waiting for web submission; responseChars=0');markBuilderDiagnosticState('linked · waiting for a run');}if(announce)feedback('ChatGPT conversation linked'+(builderConnectionLabel?' · '+builderConnectionLabel:'')+(builderConversationTitle?' · '+builderConversationTitle:'')+'. Send from either tab.');
        if(reloadCheckUntil){
          const valid=Date.now()<reloadCheckUntil;reloadCheckUntil=0;
          if(valid&&checkBuilderHistory(builderDocumentId,'fresh'))feedback('Checking freshly loaded history…');
          else feedback('ChatGPT reload check expired. Run Check direct history.');
        }
        if(resumeHistoryImport){resumeHistoryImport=false;requestHistoryImport();}
        return;}
      if(event.type==='error'){unlinkBuilder(false,true);recordBuilderDiagnostic('APP paired bridge: connection error');markBuilderDiagnosticState('failed · bridge');feedback(event.message);return;}
      if(event.type==='outbound-progress'){recordBuilderDiagnostic(event.message);return;}
      if(event.type==='outbound-activity-clear'){clearBuilderActivity();recordBuilderDiagnostic('APP native activity cleared');return;}
      if(event.type==='outbound-activity-tree'){
        presentBuilderActivityTree(event.tree,event.label,'outbound');recordBuilderDiagnostic('APP outbound activity tree refreshed; label='+event.label+'; treeChars='+JSON.stringify(event.tree).length);
        return;
      }
      if(manualBuilder?.draining){pendingManualEvents.push(event);return;}
      if(event.type==='manual-start'){
        retainedManualActivityId=undefined;builderActivity=undefined;
        beginBuilderDiagnostic('web');
        recordBuilderDiagnostic('APP web capture started; documentChars='+editor.state.doc.length);
        if(chatting||managedDelta||failed){markBuilderDiagnosticState('document unavailable');feedback('Document busy or unavailable. Read this ChatGPT turn in its web tab.');return;}
        resetBuilderActivityTree();lastBuilderTranscript=undefined;const controller=new AbortController();manualBuilder={id:event.id,controller};chatAbort=controller;chatting=true;builderRunning=true;resetNativeCapture();
        controller.signal.addEventListener('abort',()=>abandonBuilderManual(builderDocumentId,event.id),{once:true});
        updateControls();renderAttachments();feedback('Waiting for the manually submitted ChatGPT turn…');return;
      }
      if((!manualBuilder||manualBuilder.id!==event.id)&&event.id===retainedManualActivityId){
        if(event.type==='manual-activity-tree'){presentBuilderActivityTree(event.tree,event.label,'manual');recordBuilderDiagnostic('APP retained activity tree refreshed; label='+event.label+'; treeChars='+JSON.stringify(event.tree).length);return;}
        if(event.type==='manual-activity-content'){if(!builderActivityTree){activitySummary.textContent='ChatGPT activity · '+event.label;activityText.textContent=event.text;activityText.hidden=false;activityTreeHost.hidden=true;activityOutput.hidden=false;activityOutput.open=true;}recordBuilderDiagnostic('APP retained activity contents received chars='+event.text.length+'; label='+event.label);return;}
        if(event.type==='manual-activity'){builderActivity={type:'activity',activityId:event.activityId,label:event.label,expanded:event.expanded,toggleable:event.toggleable,source:'manual'};recordBuilderDiagnostic('APP retained activity control updated label='+event.label+'; expanded='+event.expanded);return;}
        if(event.type==='manual-activity-clear'){clearBuilderActivity();return;}
      }
      const manual=manualBuilder;if(!manual||manual.id!==event.id)return;
      try{
        if(event.type==='manual-submitted'&&!manual.transcript&&!manual.replacement){
           captureSubmitted=true;
           if(event.retryResponse!==undefined){
             const source=editor.state.doc.toString(),matches=builderResponseRanges(source).filter(range=>range.prompt===event.prompt.trim()&&range.response===event.retryResponse!.trim());
             if(matches.length===1){manual.replacement={target:editor,source,range:matches[0]};feedback('Regenerating linked response…');}
             else if(matches.length>1){feedback('Multiple identical responses in this document; linked Retry remains in ChatGPT.');finishManual();return;}
           }
           if(!manual.replacement){manual.transcript=builderTranscript(editor,event.prompt,setBuilderDisclosure);lastBuilderTranscript=manual.transcript;manual.transcript.submit(event.id);
             manual.identifiedPrompt=event.prompt;
             const early=manual.earlyFollowUps??[];
             // ChatGPT may have exposed the follow-up itself as the first identifiable prompt.
             for(const text of early.slice(early.lastIndexOf(event.prompt)+1))manual.transcript.followUp(text);
             manual.earlyFollowUps=undefined;
             manual.transcript.setActivityDisclosure(Boolean(manual.activity?.toggleable));}
           updateControls();recordBuilderDiagnostic('APP submission acknowledged; responseChars=0');
         }
        else if(event.type==='manual-activity'){manual.activity={activityId:event.activityId,label:event.label,expanded:event.expanded,toggleable:event.toggleable};builderActivity={...manual.activity,type:'activity',source:'manual'};manual.transcript?.setActivityDisclosure(event.toggleable);recordBuilderDiagnostic('APP activity control received label='+event.label+'; expanded='+event.expanded+'; toggleable='+event.toggleable);}
        else if(event.type==='manual-activity-tree'){
          presentBuilderActivityTree(event.tree,event.label,'manual');recordBuilderDiagnostic('APP native activity tree received; label='+event.label);
        }
        else if(event.type==='manual-activity-content'){
          if(!builderActivityTree){activitySummary.textContent='ChatGPT activity · '+event.label;activityText.textContent=event.text;activityText.hidden=false;activityTreeHost.hidden=true;activityOutput.hidden=false;activityOutput.open=true;}
          recordBuilderDiagnostic('APP activity contents received chars='+event.text.length+'; label='+event.label);
        }
        else if(event.type==='manual-activity-clear'){manual.activity=undefined;clearBuilderActivity();}
        else if(event.type==='manual-progress'){if(!showBuilderDiagnostic(event.message))feedback(event.message);}
        else if(event.type==='manual-delta'){
          const updated=manual.transcript ? manual.transcript.update(event.text) : Boolean(manual.replacement);
          recordBuilderDiagnostic('APP delta received cumulativeChars='+event.text.length+'; transcriptUpdate='+(updated?'ok':'failed')+'; appReceivedAt='+Math.round(performance.now())+'ms');
        }
        else if(event.type==='manual-complete'){
          retainedManualActivityId=manual.id;nativeBusy=false;
          recordBuilderDiagnostic('APP web completion received; responseChars='+event.text.length+'; widgets='+(event.text.match(/<omnium-widget:/g)?.length??0));
          if(manual.replacement){
            const {target,source,range}=manual.replacement;
            if(editor!==target||target.state.doc.toString()!==source||deltaLocked()||failed){feedback('Document changed; replacement remains in ChatGPT.');markBuilderDiagnosticState('failed · document changed');finishManual();return;}
            isolatedSave=true;
            try{target.dispatch({changes:{from:range.from,to:range.to,insert:'**Builder**\n'+event.text},annotations:Transaction.addToHistory.of(false)});target.dispatch({effects:refreshDocumentGlyphs.of()});}
            finally{isolatedSave=false;}
            manual.completed=!failed;markBuilderDiagnosticState(manual.completed?'completed':'failed · document changed');finishManual();return;
          }
          if(!manual.transcript){markBuilderDiagnosticState('failed · missing transcript');finishManual();return;}
          manual.draining=true;
          void manual.transcript.complete(event.text).then(ok=>{if(manualBuilder!==manual)return;manual.completed=ok;recordBuilderDiagnostic('APP web transcript committed='+(ok?'yes':'no'));markBuilderDiagnosticState(ok?'completed':'failed · document changed');finishManual();while(pendingManualEvents.length&&!manualBuilder?.draining)handleBuilderEvent(pendingManualEvents.shift()!);});
        }
        else if(event.type==='manual-error'){markBuilderDiagnosticState(event.message==='ChatGPT generation stopped.'?'stopped':'failed · '+event.message);feedback(event.message);finishManual();}
      }catch(error){
        const message=error instanceof Error?error.message:String(error);
        recordBuilderDiagnostic('APP web error during '+event.type+': '+message);markBuilderDiagnosticState('failed');
        feedback(message);finishManual();
      }
  }
  function onNativeState(busy:boolean|undefined,message?:string,idle=false){
    if(typeof busy==='boolean'&&nativeBusy!==busy){nativeBusy=busy;updateControls();}
    if(message)feedback(message);
    if(!builderRunning){nativeIdleSince=0;return;}
    if(busy){captureSawNative=true;nativeIdleSince=0;return;}
    if(!idle||!captureSawNative&&!captureSubmitted){nativeIdleSince=0;return;}
    nativeIdleSince||=performance.now();
    // Independent liveness fallback if a terminal bridge notification is
    // lost. Only a genuinely idle native composer sustained for 20s qualifies.
    if(performance.now()-nativeIdleSince>=20000&&!manualBuilder?.draining){
      stopCurrentGeneration();feedback('ChatGPT finished; Omnium stopped waiting and retained received text. Reconnect using Current if the response is incomplete.');
    }
  }
  async function retryBuilder(from?:number):Promise<boolean>{
    if(!editor||chatting||nativeBusy||loading||deltaLocked())return false;
    if(!builderLinked){feedback('Link Builder to ChatGPT first.');return false;}
    const target=editor,source=target.state.doc.toString(),responses=builderResponseRanges(source);
    const last=visibleMessages(source).at(-1);
    const answer=from===undefined?responses.find(response=>response.from===last?.from):responses.find(response=>response.from===from);
    if(!answer){feedback('Could not identify the selected Builder response.');return false;}
    const controller=new AbortController();chatAbort=controller;chatting=true;builderRunning=true;resetNativeCapture();updateControls();beginBuilderDiagnostic('omnium');
    try{
      const reply=await sendBuilder(answer.prompt,controller.signal,message=>{if(!showBuilderDiagnostic(message))feedback(message);},()=>{captureSubmitted=true;},()=>{},[],()=>{},true,builderDocumentId,answer.response,onNativeState);
      if(controller.signal.aborted||editor!==target||target.state.doc.toString()!==source)throw Error('Document changed; replacement remains in ChatGPT.');
      nativeBusy=false;const insert='**Builder**\n'+reply;
      isolatedSave=true;
      try{target.dispatch({changes:{from:answer.from,to:answer.to,insert},annotations:Transaction.addToHistory.of(false)});target.dispatch({effects:refreshDocumentGlyphs.of()});}finally{isolatedSave=false;}
      if(!failed)completedReply();
      markBuilderDiagnosticState('completed');feedback('Builder response regenerated.');return true;
     }catch(error){if(!controller.signal.aborted||chatAbort===controller){const detail=error instanceof Error?error.message:String(error);showBuilderDiagnostic('LIVE DIAG retry failure: '+detail);markBuilderDiagnosticState('failed');feedback(detail);}return false;}
    finally{if(chatAbort===controller){chatAbort=undefined;chatting=false;builderRunning=false;if(!builderLinked)nativeBusy=false;updateControls();renderAttachments();if(view.root.isConnected)refreshAppearance();finishDeferredClose();}}
  }
  class BuilderResponseFooter extends WidgetType{
    from:number;to:number;readonly identity:string;
    constructor(from:number,to:number,identity:string){super();this.from=from;this.to=to;this.identity=identity;}
    eq(other:BuilderResponseFooter){
      if(this.identity!==other.identity)return false;
      this.from=other.from;this.to=other.to;return true;
    }
    toDOM(view:EditorView){
      const row=document.createElement('span');row.className='cm-builder-response-actions';row.dataset.responseIdentity=this.identity;
      const retry=makeButton('Regenerate'),read=makeButton('Read aloud'),branch=makeButton('Branch chat');
      for(const button of [retry,read,branch])button.dataset.uiPaintOwner='document';
      retry.dataset.responseAction='Regenerate';read.dataset.responseAction='Read aloud';branch.dataset.responseAction='Branch chat';
      setIcon(retry,'Regenerate');setIcon(read,'Read aloud');setIcon(branch,'Branch chat','Branch chat');branch.title='Branch chat from this response';
      retry.disabled=read.disabled=chatting||nativeBusy||loading||!builderLinked||deltaLocked();branch.disabled=retry.disabled||branchPending;
      const applySavedFeedback=(button:HTMLButtonElement,label:string)=>{
        const state=responseActionFeedback.get(this.identity);
        if(state&&state.expiresAt>Date.now()&&state.label===label)paintResponseActionFeedback(button,state);
      };
      applySavedFeedback(retry,'Regenerate');applySavedFeedback(read,'Read aloud');applySavedFeedback(branch,'Branch chat');
      const selected=()=>builderResponseRanges(view.state.doc.toString()).find(response=>response.from===this.from&&response.to===this.to);
      retry.onclick=()=>{const response=selected();if(!response){showResponseActionResult(retry,'Regenerate',false,this.identity,view);return;}void retryBuilder(response.from).then(success=>showResponseActionResult(retry,'Regenerate',success,this.identity,view));};
      read.onclick=()=>{const response=selected();const success=!!response&&readBuilderAloud(builderDocumentId,{prompt:response.prompt,response:response.response});if(!success)feedback('Could not send read-aloud request to the linked ChatGPT tab.');showResponseActionResult(read,'Read aloud',success,this.identity,view);};
      branch.onclick=()=>{const response=selected();const success=!!response&&branchBuilderResponse(builderDocumentId,{prompt:response.prompt,response:response.response});if(success){branchPending=true;updateControls();feedback('Branch request sent to ChatGPT.');}else feedback('Could not send branch request to the linked ChatGPT tab.');showResponseActionResult(branch,'Branch chat',success,this.identity,view);};
      row.append(retry,read,branch);return row;
    }
  }
  function builderResponseIdentity(prompt:string,response:string,occurrence:number){
    const source=prompt+String.fromCharCode(0)+response;let a=2166136261,b=0x9e3779b9;
    for(let i=0;i<source.length;i++){const code=source.charCodeAt(i);a=Math.imul(a^code,16777619);b=Math.imul(b^code,2246822519);}
    return a.toString(36)+'-'+b.toString(36)+'-'+occurrence.toString(36);
  }

  async function buildWithWeb(){
    const draft=draftText(),prompt=draft.trim();
    if(!editor||followUpPending||loading||creatingBuilderTab||builderNewTabPending||(!prompt&&!attachments.length)||builderButton.hidden)return;
    if(prompt.includes('\ufffc')){feedback('Builder requires plain text.');return;}
    if(chatting||nativeBusy){
      if(!prompt||!followUpAvailable())return;
      const controller=chatAbort,atSend=manualBuilder?.transcript;
      followUpPending=true;updateControls();
      try{
        const jobId=await sendBuilderFollowUp(builderDocumentId,prompt);
        if(draftText()===draft)clearDraft();
        const manual=manualBuilder;
        if(manual&&manual.id===jobId){
          if(!manual.transcript&&!manual.replacement)(manual.earlyFollowUps??=[]).push(prompt);
          else if(manual.identifiedPrompt!==prompt||manual.transcript===atSend)manual.transcript?.followUp(prompt);
        }else if(!manual&&controller&&controller===chatAbort)lastBuilderTranscript?.followUp(prompt);
        feedback('Follow-up sent to ChatGPT.');
      }catch(error){feedback(error instanceof Error?error.message:String(error));}
      finally{followUpPending=false;updateControls();}
      return;
    }
    const transcript=builderTranscript(editor,builderSentText(prompt,attachments),setBuilderDisclosure,attachments.map(file=>file.original));lastBuilderTranscript=transcript;
    const controller=new AbortController();chatAbort=controller;chatting=true;builderRunning=true;resetNativeCapture();builderActivity=undefined;resetBuilderActivityTree();updateControls();renderAttachments();
    beginBuilderDiagnostic('omnium');
    controller.signal.addEventListener('abort',()=>transcript.cancel(),{once:true});
    feedback(builderLinked?'Sending to linked ChatGPT…':'Connecting to paired ChatGPT Web using its selected model…');
    let completed=false,receivedChars=0,submitted=false;
    const startedAt=performance.now();
    const heartbeat=setInterval(()=>{if(controller.signal.aborted)return;recordBuilderDiagnostic('APP waiting; submitted='+(submitted?'yes':'no')+'; responseChars='+receivedChars+'; elapsed='+Math.round(performance.now()-startedAt)+'ms');},2000);
    try{
      const builderFiles=await Promise.all(attachments.map(async file=>{
        let data=file.image??file.data;
        if(!data&&typeof file.text==='string'){const text=file.text;data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result??''));reader.onerror=()=>reject(Error('Could not prepare '+file.name+' for Builder upload.'));reader.readAsDataURL(new Blob([text],{type:'text/plain;charset=utf-8'}));});}
        if(!data)throw Error('Could not prepare attachment '+file.name+' for Builder upload.');
        return {name:file.name,data};
      }));
      const reply=await sendBuilder(prompt,controller.signal,message=>{if(view.root.isConnected&&!showBuilderDiagnostic(message))feedback(message);},jobId=>{
        submitted=true;captureSubmitted=true;recordBuilderDiagnostic('APP submission acknowledged; responseChars=0');
        try{transcript.submit(jobId);}
        catch(error){throw Error('ChatGPT already received the prompt. Check the paired tab before retrying. '+(error instanceof Error?error.message:String(error)));}
        if(draftText()===draft)clearDraft();attachments=[];renderAttachments();updateControls();
      },text=>{const first=receivedChars===0;receivedChars=text.length;const updated=transcript.update(text);if(first||!updated)recordBuilderDiagnostic('APP delta received cumulativeChars='+receivedChars+'; transcriptUpdate='+(updated?'ok':'failed'));},builderFiles,event=>{
         if(!view.root.isConnected)return;
         if(event.type==='activity'){builderActivity={...event,source:'outbound'};transcript.setActivityDisclosure(event.toggleable);recordBuilderDiagnostic('APP activity control received label='+event.label+'; expanded='+event.expanded+'; source=omnium');}
         else if(event.type==='activity-tree'){presentBuilderActivityTree(event.tree,event.label,'outbound');recordBuilderDiagnostic('APP native activity tree received; label='+event.label+'; source=omnium');}
         else if(event.type==='activity-clear'){clearBuilderActivity();recordBuilderDiagnostic('APP native activity cleared; source=omnium');}
       },false,builderDocumentId,undefined,onNativeState);
      if(controller.signal.aborted||!view.root.isConnected)return;
      nativeBusy=false;completed=await transcript.complete(reply);
      if(completed&&!controller.signal.aborted)completedReply();
      recordBuilderDiagnostic('APP completion received; responseChars='+reply.length+'; transcriptUpdate='+(completed?'ok':'failed'));
      markBuilderDiagnosticState(completed?'completed':'failed · document changed');
    }catch(error){if(view.root.isConnected&&(!controller.signal.aborted||chatAbort===controller)){const message=error instanceof Error?error.message:String(error);recordBuilderDiagnostic('APP error: '+message);markBuilderDiagnosticState(controller.signal.aborted?'stopped':'failed');feedback(message);}}
    finally{clearInterval(heartbeat);try{transcript.cancel();}catch(error){if(chatAbort===controller){setStreaming(false);feedback(error instanceof Error?error.message:String(error));}}if(chatAbort===controller){if(controller.signal.aborted)markBuilderDiagnosticState('stopped');chatAbort=undefined;chatting=false;builderRunning=false;if(!builderLinked)nativeBusy=false;updateControls();renderAttachments();if(view.root.isConnected){refreshAppearance();if(completed&&!controller.signal.aborted)linkBuilder(false);if(!draftText()&&draftEditor?.hasFocus)editor?.focus();}finishDeferredClose();}}
  }
  function dispatchStreamPreview(spec:import('@codemirror/state').TransactionSpec){
    syncing=true;try{editor?.dispatch(spec);}finally{syncing=false;}
  }
  async function sendChat(override?:string,position?:number,preview=false){
    if(!editor||chatting||loading||!model.value)return;
    const billing=selectedAccount()?.provider==='api'?'api':'subscription',requestModel=model.value;
    const fallback=billing==='subscription'&&fallbackAccount.value!==''?Number(fallbackAccount.value):undefined;
    const fallbackLimit=Number(fallbackBudget.value);
    if(!preview&&fallback!==undefined&&(!Number.isFinite(fallbackLimit)||fallbackLimit<=0)){feedback('Enter a positive USD estimate limit for paid fallback.');return;}
    const cacheMode=supportsManualCache()?(cacheModeSelect.value==='marked'?'marked':cacheModeSelect.value==='off'?'off':undefined):undefined;
    const maxOutput=billing==='api'&&outputLimit.value!==''?Number(outputLimit.value):undefined;
    if(maxOutput!==undefined&&(!Number.isSafeInteger(maxOutput)||maxOutput<16||maxOutput>128000)){feedback('Enter an API output limit between 16 and 128000 tokens.');return;}
    const target=editor;
    const files=override===undefined?attachments.slice():[];
    const images=files.flatMap(file=>file.image?[file.image]:[]),documents=files.flatMap(file=>file.data?[{name:file.name,data:file.data}]:[]);
    const submittedDraft=draftText();
    const prompt=override??[submittedDraft.trim(),...files.map(file=>file.text!==undefined?'[File: '+file.name+']\n'+file.text:file.data!==undefined?'[Document attached for this request: '+file.name+']':'[Image attached for this request: '+file.name+']')].filter(Boolean).join('\n\n');
    if(!prompt){draftEditor?.focus();return;}
    if(prompt.includes('\ufffc')){feedback('Select plain text without glyphs for ChatGPT.');return;}
    const before=target.state.doc,at=before.length,selection=target.state.selection;
    const prefix=(at?'\n\n':'')+'**You**\n'+prompt+'\n\n**ChatGPT**\n';
    const messages=visibleMessages(before.toString());
    const visible=messages.map(({role,content})=>({role,content}));
    const replaceFrom=position===undefined?at:messages[position]?.from;
    if(replaceFrom===undefined)return;
    const original=JSON.stringify((target===editor?savedDocument(target.state):fromSource(sliceSource(target.state))));
    const controller=new AbortController();chatAbort=controller;
    const requestWorldForDisplay=read(),hideEditProtocol=!!connectedChat(requestWorldForDisplay,origin);
    let displayedLength=0,lastFlush=performance.now(),displayCredit=0;
    let received='',pending='',shown=false,timer:ReturnType<typeof setTimeout>|undefined;
    function transient(insert:string){
      dispatchStreamPreview({changes:{from:at,to:target.state.doc.length,insert},annotations:Transaction.addToHistory.of(false),selection:{anchor:at+insert.length},scrollIntoView:true});
    }
    function flush(){
      timer=undefined;if(!view.root.isConnected||controller.signal.aborted)return;
      if(!shown){setStreaming(true);shown=true;transient(prefix);}
      if(pending){const visible=hideEditProtocol?visibleEditReply(received,false):received;const now=performance.now();displayCredit=Number.isFinite(outputRate())?Math.min(1000,(Number.isFinite(displayCredit)?displayCredit:0)+outputBudget(now-lastFlush)):Infinity;lastFlush=now;const delta=pacedChunk(visible,displayedLength,Math.floor(displayCredit));displayedLength+=delta.length;if(Number.isFinite(displayCredit))displayCredit-=Array.from(delta).length;if(displayedLength<visible.length){timer=setTimeout(flush,16);}else{pending='';displayCredit=0;}if(delta){dispatchStreamPreview({changes:{from:target.state.doc.length,insert:delta},annotations:Transaction.addToHistory.of(false),selection:{anchor:target.state.doc.length+delta.length},scrollIntoView:true});}}
    }
    function restore(){
      if(timer!==undefined)clearTimeout(timer);
      try{if(shown&&view.root.isConnected){dispatchStreamPreview({changes:{from:at,to:target.state.doc.length,insert:''},selection,annotations:Transaction.addToHistory.of(false)});}}
      finally{setStreaming(false);shown=false;}
    }
    let usageReceived=false,usageRoute=billing,requestPrefix:ChatPrefix|undefined,requestCitations:{url:string;title:string}[]=[];
    if(!preview)lastCacheUsage='Cache reuse: pending';
    usageDetail.textContent=preview?'Estimating…':'Request usage pending';
    if(!preview){reasoningSummaryText.textContent='';reasoningSummaryPanel.hidden=true;reasoningSummaryPanel.open=false;}
    chatting=true;updateControls();renderAttachments();feedback(preview?'Preparing local estimate…':'responding...');
    try{
      let linked:LinkedMessage[]=[],coverage:SourceCoverage[]|undefined;
      if(workspace&&connectedChat(read(),origin)){
        const prepared=prepareConnectedChat(read(),origin,messages.length);
        linked=prepared.messages.map(({cacheTtl,...message})=>cacheMode==='marked'&&cacheTtl?{...message,cacheTtl}:message);coverage=prepared.coverage;
        if(prepared.update&&!preview){const update=prepared.update;workspace.change(world=>{const delta=locate(world,update.origin);if(!delta)throw Error('Delta node was removed.');delta.text=update.text;});}
        if(!connectedChat(read(),origin)?.frozen)linked.unshift({after:0,content:EDIT_INSTRUCTION});
      }
      const breakpointCount=linked.filter(message=>message.cacheTtl).length;
      const requestWorld=read();renderLinked();
      await chat.sync(Number(account.value),visible);
      controller.signal.throwIfAborted();
      if(preview){
        const estimate=await chat.estimate(prompt,controller.signal,Number(account.value),requestModel,effort.value||undefined,position,images,linked,billing,maxOutput,cacheMode,documents);
        const quote=estimate.quote;
        usageDetail.textContent='Text budget proxy '+estimate.context.used.toLocaleString()+' / '+estimate.context.budget.toLocaleString()+' · '+prefixText(estimate.prefix)+(billing==='api'?(quote?' · Illustrative input: fresh '+usd(quote.uncachedInput)+(quote.cachedInput===undefined?'':' / all cached '+usd(quote.cachedInput))+(quote.possibleWriteInput===undefined?'':' / full 12h write '+usd(quote.possibleWriteInput))+' · Output at '+quote.outputLimit.toLocaleString()+' '+(quote.explicitLimit?'cap':'model max')+': '+usd(quote.outputAtLimit)+' · Not a bill or guaranteed maximum':' · Price unavailable for images/files or unknown model'):' · Subscription allowance conversion unavailable');
        feedback('Estimate only; no inference sent.');return;
      }
      let length=0;
      const sendRequest=(requestAccount:number,route:'api'|'subscription',limit?:number,estimatedLimit?:number)=>chat.send(prompt,delta=>{
        if(!view.root.isConnected)return;
        if(!shown&&!target.state.doc.eq(before))throw Error('Document changed during generation.');
        length+=delta.length;if(length>200000)throw Error('Response exceeds the document size limit.');
        setStreaming(true);received+=delta;pending+=delta;if(timer===undefined){lastFlush=performance.now();timer=setTimeout(flush,Number.isFinite(outputRate())?16:0);}
      },controller.signal,requestAccount,requestModel,effort.value||undefined,position,(omitted,context,prefix)=>{requestPrefix=prefix;lastCacheUsage=prefixText(prefix);renderLinked();if(context){const first=messages[context.start];const source=before.toString();contextAnchor=first?source.indexOf(first.content,first.from)+context.offset:replaceFrom;contextSource=source.slice(0,replaceFrom);contextButton.disabled=false;contextButton.textContent='Context '+Math.round(context.used/context.budget*100)+'%';contextButton.title=omitted?'Jump to first included text':'Jump to context start';}feedback('responding... '+(context?'Context budget (conservative estimate): '+Math.round(context.used/context.budget*100)+'%. ':'')+(omitted?'Older context omitted or shortened ('+omitted+' messages).':''));},images,usage=>{
        usageReceived=true;
        lastCacheUsage=usage.cached===undefined?'Last request cache reuse: unavailable':'Last request cache reuse: '+usage.cached+' / '+(usage.input??'unknown')+' tokens'+(usage.input?' ('+Math.round(usage.cached/usage.input*100)+'%)':'');
        lastCacheUsage+=' · '+prefixText(requestPrefix);
        renderLinked();
        const fresh=usage.input!==undefined&&usage.cached!==undefined?usage.input-usage.cached:undefined;
        const cacheRate=usage.input&&usage.cached!==undefined?' ('+Math.round(usage.cached/usage.input*100)+'%)':'';
        const cacheDetail=billing===route&&route==='api'&&supportsManualCache()?' · '+(cacheMode==='off'?'Cache off':cacheMode==='marked'?breakpointCount+' marked prefixes':'Cache auto'):'';
        usageDetail.textContent=(route==='api'?'API ':'Plan ')+requestModel+' · Input '+(usage.input??'—')+' · Fresh '+(fresh??'—')+' · Cached '+(usage.cached??'—')+cacheRate+cacheDetail+' · Output '+(usage.output??'—')+' · Reasoning '+(usage.reasoning??'—')+(route==='api'?' · Writes '+(usage.cacheWrite??'—')+(usage.cacheWrite30m!==undefined||usage.cacheWrite12h!==undefined?' (30m '+(usage.cacheWrite30m??'—')+', 12h '+(usage.cacheWrite12h??'—')+')':'')+' · Est. '+usd(usage.cost):'')+(usage.missingUsage?' · Provider usage missing':'')+(usage.ledger?' · '+ledgerText(usage.ledger,route==='api'):' · Local ledger unavailable');
      },linked,route,limit,billing===route?cacheMode:undefined,estimatedLimit,route==='api'&&webSearchEnabled,(citations)=>{requestCitations=[...new Map([...requestCitations,...citations].map(c=>[c.url,c])).values()];},documents,route==='api'&&reasoningSummaryEnabled,(delta)=>{if(!view.root.isConnected)return;reasoningSummaryPanel.hidden=false;reasoningSummaryText.textContent=(reasoningSummaryText.textContent+delta).slice(0,12000);},route==='api'&&workspaceToolsEnabled,route==='api'&&workspaceToolsEnabled?read().nodes.map(node=>({label:node.label,position:[...node.position],origin:{born:node.origin.born,at:[...node.origin.at]}})):undefined,status=>{if(!view.root.isConnected)return;feedback(status.status==='running'?(status.name==='read_github_repository'?'Reading GitHub repository…':status.name==='propose_github_edit'?'Preparing GitHub edit proposal…':'Searching workspace nodes…'):(status.name==='propose_github_edit'?'GitHub edit proposal ready for review.':'Tool complete. responding...'));},githubScope?{repository:githubScope.repository,ref:githubScope.ref,connection:githubScope.connection}:undefined,proposal=>{if(view.root.isConnected)showGithubProposal(proposal);});
      let result;
      try{result=await sendRequest(Number(account.value),billing,maxOutput);}
      catch(error){
        const quota=error instanceof Error&&error.message.startsWith('ChatGPT inference: ')&&(/ChatGPT plan usage limit or rate limit reached\.|\(HTTP 429;|; error code=subscription_sharing_usage_limit_exceeded[;)]/.test(error.message));
        if(!quota||fallback===undefined||received||images.length||documents.length||workspaceToolsEnabled||githubScope||controller.signal.aborted)throw error;
        if(!target.state.doc.eq(before))throw Error('Document changed before paid fallback.');
        const catalog=await chat.models(fallback);
        const apiModel=catalog.find(candidate=>candidate.slug===requestModel);
        if(!apiModel||(effort.value&&!apiModel.efforts.includes(effort.value)))throw Error('Paid fallback requires the same model and reasoning effort on the API account.');
        controller.signal.throwIfAborted();
        await chat.sync(fallback,visible);
        controller.signal.throwIfAborted();
        if(!target.state.doc.eq(before))throw Error('Document changed before paid fallback.');
        feedback('Subscription usage limit reached. Checking paid API fallback…');
        usageReceived=false;usageRoute='api';usageDetail.textContent='API fallback request usage pending';
         result=await sendRequest(fallback,'api',512,fallbackLimit);
      }
      while(pending&&!controller.signal.aborted&&view.root.isConnected){await new Promise<void>(resolve=>setTimeout(resolve,16));}
      restore();
      if(controller.signal.aborted||!result||!view.root.isConnected)return;
      const node=locate(read(),origin);
      if(!node||JSON.stringify(inherited(node,read()).text??{version:1,content:[]})!==original||!target.state.doc.eq(before)){feedback('Document changed during generation. Response not inserted.');return;}
      const sources=requestCitations.length?'\n\n**Web sources**\n'+requestCitations.map(c=>'['+c.title.replace(/[\r\n\[\]]/g,' ').slice(0,180)+'](<'+c.url.replace(/[<>\s]/g,char=>encodeURIComponent(char))+'>)').join('\n')+'\n':'';
      const proposals=workspace&&coverage&&!connectedChat(requestWorld,origin)?.frozen?readEditProposals(requestWorld,origin,result.text):[];
      const clean=coverage?visibleEditReply(result.text).trimEnd():result.text;
      const reply=clean||(proposals.length?'Edit proposed. Review the highlighted changes.':'No readable reply.');
      const insert=(replaceFrom?'\n\n':'')+'**You**\n'+prompt+'\n\n**ChatGPT**\n'+reply+sources+'\n\n';
      
      generatedSave={from:replaceFrom,insert};try{target.dispatch({changes:{from:replaceFrom,to:at,insert},selection:{anchor:replaceFrom+insert.length},scrollIntoView:true,annotations:Transaction.addToHistory.of(false)});}finally{generatedSave=undefined;}
      if(!failed){
        if(workspace&&coverage){workspace.session.publishContext(origin,coverage);const omitted=workspace.session.publish(origin,proposals);if(omitted)feedback('Review existing edits. '+omitted+' additional proposals were not queued.');}
        if(override===undefined&&draftText()===submittedDraft)clearDraft();if(override===undefined)attachments=[];send.disabled=true;send.textContent='Saving…';send.setAttribute('aria-label','Saving');
        try{await result.accept();}catch(error){if(view.root.isConnected)feedback('Reply saved to document; context not saved: '+(error instanceof Error?error.message:String(error)));}
      }
      if(result.limited)feedback('API output limit reached. Partial response saved.');
       }catch(error){
      restore();
      if(view.root.isConnected){
        if(preview){feedback(controller.signal.aborted?'Estimate cancelled.':error instanceof Error?error.message:String(error));}
        else if(controller.signal.aborted){
          const node=locate(read(),origin);
          if(node&&JSON.stringify(inherited(node,read()).text??{version:1,content:[]})===original&&target.state.doc.eq(before)){
            const insert=(replaceFrom?'\n\n':'')+'**You**\n'+prompt+(received?'\n\n**ChatGPT**\n'+(connectedChat(requestWorldForDisplay,origin)?visibleEditReply(received,false):received):'')+'\n\n';
            {
              generatedSave={from:replaceFrom,insert};try{target.dispatch({changes:{from:replaceFrom,to:at,insert},selection:{anchor:replaceFrom+insert.length},scrollIntoView:true,annotations:Transaction.addToHistory.of(false)});}finally{generatedSave=undefined;}
              if(!failed&&override===undefined&&draftText()===submittedDraft){clearDraft();}
            }
          }
          feedback('ChatGPT generation stopped.');
        }else feedback(error instanceof Error?error.message:String(error));
      }
    }
    finally{setStreaming(false);if(!draftText()&&draftEditor?.hasFocus&&view.root.isConnected)editor?.focus();if(!preview&&!usageReceived)usageDetail.textContent='Request usage unavailable'+(usageRoute==='api'?' (charges may still apply)':'');chatAbort=undefined;chatting=false;updateControls();renderAttachments();if(!chatPanel.hidden)renderLinked();if(view.root.isConnected)refreshAppearance();finishDeferredClose();}
  }
  const editingBindings: import('@codemirror/view').KeyBinding[] = [
      ...documentFoldBindings,
      { key:'Mod-b',run:wrap('**') }, { key:'Mod-u',run:wrap('<u>','</u>') }, { key:'Mod-i',run:wrap('*') },
      { key:'Mod-ArrowUp',run:moveLines(-1) }, { key:'Mod-ArrowDown',run:moveLines(1) },
      { key:'Alt-Delete',run:deleteLines }, { key:'Mod-Delete',run:heading(0) },
      ...[1,2,3,4,5,6].map(n => ({ key:`Mod-F${n}`,run:heading(n) })), { key:'Mod-F7',run:chooseHeading },
      { key:'Mod-1',run:list('numbered') }, { key:'Mod-2',run:list('bullet') }, { key:'Mod-Shift-3',run:list('cycle') },
      { key:'Mod-Shift-4',run:wrap('~~') }, { key:'Mod-5',run:wrap('`') }, { key:'Alt-Mod-1',run:codeBlock },
      { key:'Mod-3',run:capitalizeSentence }, { key:'Mod-4',run:uppercaseSelection }, { key:'Alt-ArrowRight',run:regex },
      { key:'Mod-PageUp',run:font(1) }, { key:'Mod-PageDown',run:font(-1) },
      ...markdownKeymap, ...historyKeymap, ...searchKeymap, indentWithTab, ...defaultKeymap,
  ];
  const bindings=[
      { key:'Escape',run: (v:EditorView) => { if (headingMenu) { headingMenu.remove(); headingMenu=undefined; return true; } if (closeSearchPanel(v) || singleCursor(v)) return true; view.close(); return true; } },
      ...(localChat?[{key:'Mod-Enter',run:()=>{showChat(true);draftEditor?.focus();return true;}}]:[]),
    ...editingBindings,
  ];
  const effectiveBindings=documentHistoryBindings(bindings,direction=>{travelGlobalHistory(direction);});
  const shortcutMap=new Compartment();
  // Keep prose ink inside formatting and outside replacement widgets, whose glyphs enroll independently.
  const documentInk=Prec.high(documentPalette);
  const documentEditing=[
    history(),documentAutocorrect,EditorView.domEventHandlers({focus:(_,view)=>rememberCorrectionTarget(view)}),compactDocumentPaste,documentBrackets,EditorView.clickAddsSelectionRange.of(event=>event.altKey),
    documentMouseSelection(),drawSelection({drawRangeCursor:true,cursorBlinkRate:1000}),EditorView.lineWrapping,
    markdown({extensions:[Autolink,Strikethrough,TaskList,Table,documentMathSyntax,documentUnderline],addKeymap:false}),
    codeFolding(),documentListLayout,documentPresentation(read),search({top:true}),
    syntaxHighlighting(HighlightStyle.define([
      { tag:tags.strong,fontSize:'calc(1em + var(--document-bold-offset, 0px))',fontWeight:'var(--document-run-bold-weight)','--document-run-bold-weight':'var(--document-bold-weight, bold)',fontSynthesis:'weight',WebkitTextStroke:'var(--document-bold-stroke, 0em currentColor)',paintOrder:'stroke fill' }, { tag:tags.emphasis,fontStyle:'italic' }, { tag:tags.strikethrough,textDecoration:'line-through' },
      { tag:tags.monospace,fontFamily:'ui-monospace, monospace',backgroundColor:'#ffffff08' },
      { tag:tags.heading1,fontSize:'1.7em',fontWeight:'var(--document-run-bold-weight, bold)' }, { tag:tags.heading2,fontSize:'1.5em',fontWeight:'var(--document-run-bold-weight, bold)' },
      { tag:tags.heading3,fontSize:'1.3em',fontWeight:'var(--document-run-bold-weight, bold)' }, { tag:tags.heading4,fontSize:'1.15em',fontWeight:'var(--document-run-bold-weight, bold)' },
      { tag:tags.heading5,fontWeight:'var(--document-run-bold-weight, bold)' }, { tag:tags.heading6,fontWeight:'var(--document-run-bold-weight, bold)' }, { tag:tags.processingInstruction,color:'var(--document-text-color)',textShadow:'var(--document-text-shadow)' },
    ])),
    EditorView.theme({ '&':{ backgroundColor:'transparent',fontSize:'inherit',color:'inherit' },'.cm-content':{fontFamily:'inherit',padding:'0'},'.cm-builder-response-actions':{display:'flex',gap:'2px',alignItems:'center'},'.cm-scroller':{overflow:'auto',fontFamily:'inherit'},'&.cm-focused':{outline:'none'},'.cm-cursorLayer':{mixBlendMode:'difference'},'.cm-cursor, &.cm-focused .cm-cursor':{borderLeft:'2px solid #ffffff',marginLeft:'-1px',filter:'brightness(0) invert(1)'},'&.cm-editor .cm-scroller > .cm-selectionLayer .cm-selectionBackground, &.cm-editor.cm-focused .cm-scroller > .cm-selectionLayer .cm-selectionBackground':{backgroundColor:'var(--document-highlight-fill)',outline:'1px solid var(--document-highlight-edge)',outlineOffset:'-1px',boxShadow:'var(--document-highlight-glow)'},'&.cm-editor .cm-searchMatch':{backgroundColor:'color-mix(in srgb,var(--document-highlight-fill),transparent 50%)'},'&.cm-editor .cm-searchMatch-selected':{backgroundColor:'var(--document-highlight-fill)',outline:'1px solid var(--document-highlight-edge)',boxShadow:'var(--document-highlight-glow)'},'.cm-panels':{backgroundColor:'#191c1b',color:'inherit'},'.cm-search':{fontSize:'calc(11px * var(--visual-text-scale, 1))',padding:'4px'},'.cm-search label':{display:'inline-flex'},'.cm-search input':{width:'90px'},'.cm-search input[type=checkbox]':{width:'auto'} }, {dark:true}),
  ];
  const draftShortcuts=new Compartment();
  const draftBindings=()=>Prec.highest(keymap.of([
    {key:'Mod-Enter',run:()=>{if((isBuilder()||!chatting)&&(draftText().trim()||attachments.length))send.click();return true;}},
    {key:'Escape',run:v=>{if(headingMenu){headingMenu.remove();headingMenu=undefined;return true;}return closeSearchPanel(v)||singleCursor(v);}},
    ...remapDocumentBindings(editingBindings.map(binding=>{
      const route=(run:typeof binding.run):typeof binding.run=>run===undo||run===redo?v=>{
        if(draftText()&&run(v))return true;
        travelGlobalHistory(run===undo?'undo':'redo');
        return true;
      }:run;
      return {...binding,run:route(binding.run),...(binding.shift?{shift:route(binding.shift)}:{})};
    })),
  ]));
  function createDraftState(){
    return EditorState.create({doc:draftHint?'Prompt...':'',extensions:[
      ...documentEditing,documentTablePresentation(read),glyphField,documentInk,
      EditorView.editorAttributes.of({'data-ui-paint-owner':'document'}),
      draftShortcuts.of(draftBindings()),
      EditorView.contentAttributes.of({'aria-label':'Prompt',spellcheck:'true',autocorrect:'off'}),
      EditorView.domEventHandlers({
        focus:(_event,v)=>{
          if(draftHint&&!v.state.readOnly){draftHint=false;v.dispatch({changes:{from:0,to:v.state.doc.length},annotations:Transaction.addToHistory.of(false)});}
          return false;
        },
        blur:(_event,v)=>{
          if(!draftHint&&!v.state.doc.length&&!v.state.readOnly){draftHint=true;v.dispatch({changes:{from:0,insert:'Prompt...'},annotations:Transaction.addToHistory.of(false)});}
          return false;
        },
        paste:event=>{
          const clipboard=event.clipboardData;
          if(!clipboard)return false;
          const files=Array.from(clipboard.files??[]);
          if(!files.length)for(const item of Array.from(clipboard.items??[])){
            if(item.kind==='file'){const file=item.getAsFile();if(file)files.push(file);}
          }
          if(!files.length)return false;
          event.preventDefault();void addAttachmentFiles(files);return true;
        },
      }),
      EditorView.updateListener.of(update=>{if(update.docChanged)updateControls();}),
    ]});
  }
  editor = new EditorView({ parent:host, state:EditorState.create({ doc:source.text, selection:{anchor:0}, extensions:[
    EditorView.editorAttributes.of({'data-ui-paint-owner':'document'}),
    documentBuilderContext.of({documentId:builderDocumentId,openSent,onError:(id,action,error)=>{recordBuilderDiagnostic('widget-local '+JSON.stringify({id,action,error}).slice(0,800));if(action==='file-download')feedback(error);},responseActions:(from,_to,responseView)=>{const source=responseView.state.doc.toString(),response=builderResponseRanges(source).find(range=>range.from===from);if(!response)return document.createElement('span');const occurrences=builderResponseRanges(source).filter(range=>range.from<=from&&range.prompt===response.prompt&&range.response===response.response).length-1;return new BuilderResponseFooter(from,response.to,builderResponseIdentity(response.prompt,response.response,occurrences)).toDOM(responseView);}}),
    deltaAccess.of(EditorState.readOnly.of(deltaLocked())),
    EditorState.transactionFilter.of(tr=>(streaming||deltaLocked())&&tr.docChanged&&!syncing?[]:tr),
    EditorState.allowMultipleSelections.of(true), documentAiReview, documentContextSelection, glyphField.init(() => source.glyphs), glyphHistory,lexiconAnnotations(read),
    ...documentEditing, documentTablePresentation(read), documentBlockPresentation, documentMathPresentation, documentDisclosure(toggleBuilderProgress), scrollPastEnd(), documentWordCounter(view.setTitleDetail),documentInk,
    shortcutMap.of(Prec.highest(keymap.of(remapDocumentBindings(effectiveBindings)))),

    EditorView.contentAttributes.of({ 'aria-label':'Node document',spellcheck:'true',autocorrect:'off' }),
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
    EditorView.updateListener.of(update => {
      if(update.docChanged&&!streaming&&!generatedSave&&sentFiles.size){
        const entries=[...sentFiles];sentFiles.clear();
        for(const [from,entry] of entries){
          const end=from+'**You**\n'.length+entry.body.length;
          if(end>update.startState.doc.length||update.changes.touchesRange(from,end))continue;
          sentFiles.set(update.changes.mapPos(from,1),entry);
        }
      }
      if(update.docChanged){save(update.transactions.some(tr=>tr.isUserEvent('input.autocorrect')));queueSourceReview();}
      if(update.docChanged||update.startState.field(documentMessageCollapseState)!==update.state.field(documentMessageCollapseState))syncMessageCollapseToggle(update.view);
    }),
  ] }) });
  syncMessageCollapseToggle(editor);
  releaseShortcuts=shortcuts.subscribe(()=>{draftEditor?.dispatch({effects:draftShortcuts.reconfigure(draftBindings())});if(editor)editor.dispatch({effects:shortcutMap.reconfigure(Prec.highest(keymap.of(remapDocumentBindings(effectiveBindings))))});});
  const labels=new Map(documentShortcutCatalog().map(item=>[item.id,item.label]));
  releaseActions=registerContextActions({label:'Document',owns:element=>view.root.contains(element),read:()=>{
    const seen=new Set<string>();return documentBindings(effectiveBindings).flatMap(({definition,binding})=>{if(seen.has(definition.id))return [];seen.add(definition.id);const label=labels.get(definition.id)??definition.label;return [{id:definition.id,defaultKey:definition.defaultKey,label,key:shortcutBinding('Document',definition.id,definition.defaultKey),run:()=>{if(editor){binding.run?.(editor);editor.focus();}}}];});
  }});
  let previousLexicon=workspaceLexicon(read()),previousGlyphs=createGlyphPresentation(read());
  const paintSession=createDocumentPaintSession(applyDocumentPaint);
  function refreshAppearance(){
    const nextManaged=isConnectedDelta(read(),origin);
    if(nextManaged!==managedDelta){managedDelta=nextManaged;deltaUnlocked=false;updateDeltaAccess();chatToggle.hidden=managedDelta;if(managedDelta){unlinkBuilder(false);showChat(false,false);}}
    if(editor&&!failed&&!syncing&&!streaming){
      const node=locate(read(),origin),latest=node&&inherited(node,read()),text=latest?.text;
      if(latest){documentName=latest.label?.trim()||'';syncDocumentHeading();}
      const current=savedDocument(editor.state);
      if(node&&JSON.stringify(current)!==JSON.stringify(text??{version:1,content:[]})){
        queueMicrotask(()=>{if(!view.root.isConnected||!editor||streaming)return;const world=read(),currentNode=locate(world,origin);if(!currentNode)return;const next=toSource(inherited(currentNode,world).text??{version:1,content:[]});syncing=true;try{editor.dispatch(editor.state.update(sourceRefreshSpec(editor.state,next),{annotations:Transaction.addToHistory.of(false)}));}finally{syncing=false;}});
      }
    }

    if(!locate(read(),origin))return;
    const world=read(),relationsChanged=previousRelations!==world.relationships;
    if(relationsChanged){previousRelations=world.relationships;showProposals();}
    if(!chatPanel.hidden&&(relationsChanged||previousLinkedNodes!==world.nodes&&linkedTexts.size&&world.nodes.some(node=>linkedTexts.has(JSON.stringify(node.origin))&&linkedTexts.get(JSON.stringify(node.origin))!==inherited(node,world).text)))renderLinked();
    previousLinkedNodes=world.nodes;
    if(sourceItems.length&&reviewRelations!==read().relationships)queueSourceReview();
    const dictionary=workspaceLexicon(read());if(dictionary!==previousLexicon){previousLexicon=dictionary;queueMicrotask(()=>{if(view.root.isConnected)editor?.dispatch({effects:refreshLexicon.of()});});}
    const glyphs=createGlyphPresentation(read());if(glyphs!==previousGlyphs){previousGlyphs=glyphs;queueMicrotask(()=>{if(view.root.isConnected)editor?.dispatch({effects:refreshDocumentGlyphs.of()});});}
    refreshPaint(read());
  }
  function refreshPaint(world:World){
    const node=readPaint(world,'nodes',origin);
    const color=brightHex(node.color!,node.brightness??1);
    draftHost.style.setProperty('--document-highlight-fill',paintColor({...node,color}));
    host.style.setProperty('--document-highlight-fill',paintColor({...node,color}));
    host.style.setProperty('--document-highlight-edge',paintColor({color,opacity:node.opacity}));
    draftHost.style.setProperty('--document-highlight-edge',paintColor({color,opacity:node.opacity}));
    const rule=world.appearance?.imageColors?.default,palette=world.appearance?.text?.palette;
    const autoGlow=ruleAuto(rule,'textGlow')&&!palette?.debugPattern?palette?.colors[0]:undefined;
    host.style.setProperty('--document-highlight-glow',textGlowShadow(node.glow??0,paintColor({color:autoGlow??node.glowColor??color,opacity:node.opacity})));
    draftHost.style.setProperty('--document-highlight-glow',textGlowShadow(node.glow??0,paintColor({color:autoGlow??node.glowColor??color,opacity:node.opacity})));
    paintSession.render(readPaint(world,'nodeText',origin));
  }
  function applyDocumentPaint(paint:ResolvedPaint){
    lastDocumentPaint=paint;
    const size=documentFontPixels(paint,fontSizeOffset);
    const nativeMath=nativeDocumentTextPaint(paint);
    const nativeMathColor=paintColor({color:nativeMath.color,opacity:nativeMath.opacity});
    const nativeMathShadow=textGlowShadow(nativeMath.glow,paintColor({color:nativeMath.glowColor}),nativeMath.glowSpread);
    for(const surface of [host,draftHost]){
      setDOMTextPaint(surface.style,paint);
      surface.style.fontSize=`${size}px`;
      surface.style.setProperty('--document-text-color',surface.style.color);
      surface.style.setProperty('--document-text-shadow',surface.style.textShadow);
      surface.style.setProperty('--document-math-font',surface.style.fontFamily);
      surface.style.setProperty('--document-math-color',nativeMathColor);
      surface.style.setProperty('--document-math-shadow',nativeMathShadow);
      const singleFace=!!paint.font&&isImportedFont(paint.font);
      surface.style.setProperty('--document-bold-offset',`${paint.boldSizeOffset??0}px`);
      const stroke=documentBoldStroke(paint.embolden,singleFace);
      surface.style.setProperty('--document-bold-weight',stroke.opacity&&!singleFace?'bold':'normal');
      surface.style.setProperty('--document-bold-stroke',`${stroke.widthEm}em color-mix(in srgb, currentColor ${stroke.opacity*100}%, transparent)`);
      surface.style.setProperty('--document-bold-stroke-opacity',String(stroke.opacity));
    }
    if(editor)applyEditorPalette(editor,palettePaint,paint);
    refreshDraftPaint();
  }
  function refreshDraftPaint(){
    if(draftEditor&&draftPalettePaint&&lastDocumentPaint&&!chatPanel.hidden){
      applyEditorPalette(draftEditor,draftPalettePaint,lastDocumentPaint);
    }
  }
  function applyEditorPalette(target:EditorView,painter:ReturnType<typeof createDocumentPalettePaint>,paint:ResolvedPaint){
    const plugin=target.plugin(documentPalette);
    if(!plugin)return;
    painter.render(paint);
    const palette=paint.palette??paint.fieldPalette??(painter.enabled?paint.inactiveFieldPalette:undefined);
    const typography=JSON.stringify([paint.font,documentFontPixels(paint,fontSizeOffset),paint.embolden,paint.boldSizeOffset??0]);
    const effects=[];
    if(!!palette!==!!plugin.palette)effects.push(setDocumentPalette.of(palette));
    if(typography!==plugin.typography){effects.push(setDocumentInkTypography.of(typography));target.requestMeasure();}
    if(painter.enabled!==plugin.enabled)effects.push(showDocumentPalette.of(painter.enabled));
    if(!!painter.gpuPixelGlow!==!!plugin.gpuGlow)effects.push(useDocumentGpuGlow.of(painter.gpuPixelGlow));
    if(effects.length)target.dispatch({effects});
    else plugin.gpuGlow?.requestPosition();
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
      if(!focus.source.included||!expected||JSON.stringify(savedDocument(editor.state))!==JSON.stringify(expected)){feedback('Source changed since the last request. Send again to refresh context.');return;}
      const range=focus.source.ranges?.[0];
      from=range?range.from:0;to=range?range.to:editor.state.doc.length;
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
  // Restore an explicitly linked document after an Omnium page reload.
  // sessionStorage scopes this intent to this browser tab and explicit unlink clears it.
  try{if(sessionStorage.getItem(builderLinkKey)==='1')linkBuilder(false);}catch{}
  refreshAppearance();
  if(localChat&&(panelSession.read()??connectedChat(read(),origin)))showChat(true,false);
  queueMicrotask(()=>{if(view.root.isConnected)editor?.dispatch({effects:refreshLexicon.of()});}); return {...view,show(){const wasPending=closePending;closePending=false;view.show();if(!document.hidden)builderUnread.open(builderDocumentId);if(wasPending){editor?.requestMeasure();refreshAppearance();}},refreshAppearance,revealSearchMatch,revealLinked,canApplyAiEdit:()=>!managedDelta&&!failed&&!streaming&&!chatting,previewAppearance:refreshPaint};
}

const DOCUMENT_SHORTCUT_LABELS:Record<string,string>={'Mod-Enter':'Focus ChatGPT message','Alt-1':'Fold all headings','Alt-2':'Unfold all headings','Mod-b':'Bold','Mod-u':'Underline','Mod-i':'Italic','Mod-ArrowUp':'Move line up','Mod-ArrowDown':'Move line down','Alt-Delete':'Delete line','Mod-Delete':'Remove heading','Mod-F7':'Choose heading','Mod-1':'Numbered list','Mod-2':'Bullet list','Mod-Shift-3':'Cycle list','Mod-Shift-4':'Strikethrough','Mod-5':'Inline code','Alt-Mod-1':'Code block','Mod-3':'Capitalize','Mod-4':'Uppercase','Alt-ArrowRight':'Regex search','Mod-PageUp':'Increase font size','Mod-PageDown':'Decrease font size','Escape':'Close / cancel'};
export function documentShortcutCatalog(){
 const custom=Object.entries(DOCUMENT_SHORTCUT_LABELS).map(([key,label])=>({key,run:Object.assign(()=>true,{shortcutLabel:label})}));
 const headings=[1,2,3,4,5,6].map(n=>({key:`Mod-F${n}`,run:Object.assign(()=>true,{shortcutLabel:`Heading ${n}`})}));
 const seen=new Set<string>();return documentBindings([...custom,...headings,...markdownKeymap,...historyKeymap,...searchKeymap,indentWithTab,...defaultKeymap]).filter(({definition})=>{if(seen.has(definition.id))return false;seen.add(definition.id);return true;}).map(({definition,binding})=>({...definition,label:(binding.run as {shortcutLabel?:string})?.shortcutLabel??definition.label}));
}
