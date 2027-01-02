import {sentAttachmentRows} from './sentAttachments.ts';
import {createPathIcon} from '../ui/pathIcon.ts';
import {documentPalette} from './palettePresentation.ts';
import {documentPaintRuns} from './paintRuns.ts';
import {refreshDocumentMath,renderDocumentMath} from './mathPresentation.ts';
import {widgetDisplayText,parseResponseWidget,responseWidgetValue,responseWidgetChanges,responseWidgetContentChanges,type ResponseWidget} from './responseWidgets.ts';
import {parseFileArtifactTitle,parseResponseTextAppearance,fileArtifactIcon,type FileArtifactMetadata} from './fileArtifacts.ts';
import {activateBuilderFile,selectBuilderWidget,setBuilderWidgetValue,openBuilderWidgetOptions,chooseBuilderWidgetOption,holdBuilderWidgetRefresh,activateBuilderWidget,editBuilderWidget} from './webBuilder.ts';
import {bindDropdown} from '../ui/dropdown.ts';
import {bindOperationValueControl} from '../ui/operationValueControl.ts';
import {UI_DECORATION} from '../composer/runtime/appearance/registry.ts';
import {builderIconPath} from './builderIcon.ts';
import {builderMessageBodyRange} from './builderResponseActions.ts';
import {Facet,StateEffect,StateField,Transaction} from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type {SyntaxNode} from '@lezer/common';
import type {Text} from '@codemirror/state';
import {createGlyphPresentation} from '../omnic/presentation.ts';
import { fromSource,glyphField,glyphIndexAt,sliceSource } from './source.ts';
import { markdownHTML } from './markdown.ts';
import type { TextPart } from './model.ts';
import type { World,Structure } from '../core/model.ts';

// Bind the actual response editor to its Builder document, independently of
// the prompt editor and of presentation DOM attributes.
type DocumentBuilderContext={documentId:string;openSent?:(from:number,index:number)=>void;onError:(widgetId:string,action:string,error:string)=>void;responseActions?:(from:number,to:number,view:EditorView)=>HTMLElement};
export const documentBuilderContext=Facet.define<DocumentBuilderContext,DocumentBuilderContext|undefined>({combine:values=>values[0]});
function builderDocumentId(view:EditorView):string{
 const context=view.state.facet(documentBuilderContext);
 if(!context?.documentId)throw Error('Missing Builder document connection identity.');
 return context.documentId;
}
function reportWidgetError(view:EditorView,id:string,action:string,error:unknown):string{
 const message=error instanceof Error?error.message:String(error);
 view.state.facet(documentBuilderContext)?.onError(id,action,message);
 return message;
}
export const refreshDocumentGlyphs=StateEffect.define<void>();
const setOneMessageCollapsed=StateEffect.define<{from:number;collapsed:boolean}>();
const setAllMessagesCollapsed=StateEffect.define<boolean>();
export const documentMessageCollapseState=StateField.define<ReadonlySet<number>>({
 create:()=>new Set<number>(),
 update(value,tr){
  if(!tr.docChanged&&!tr.effects.some(effect=>effect.is(setOneMessageCollapsed)||effect.is(setAllMessagesCollapsed)))return value;
  const next=new Set<number>(tr.docChanged?[...value].map(position=>tr.changes.mapPos(position,1)):value);
  for(const effect of tr.effects){
   if(effect.is(setOneMessageCollapsed)){
    if(effect.value.collapsed)next.add(effect.value.from);else next.delete(effect.value.from);
   }else if(effect.is(setAllMessagesCollapsed)){
    next.clear();
    if(!effect.value)continue;
    const source=tr.state.doc.toString();
    for(let number=1;number<=tr.state.doc.lines;number++){
     const line=tr.state.doc.line(number);
     if(/^\*\*(?:You|Builder)\*\*[ \t]*$/.test(line.text)&&builderMessageBodyRange(source,line.from))next.add(line.from);
    }
   }
  }
  return next;
 }
});
export function setAllDocumentMessagesCollapsed(view:EditorView,collapsed:boolean){view.dispatch({effects:setAllMessagesCollapsed.of(collapsed)});}
function documentRangeIsCollapsed(state:import('@codemirror/state').EditorState,from:number,to:number){
 const collapsed=state.field(documentMessageCollapseState,false);
 if(!collapsed?.size)return false;
 const source=state.doc.toString();
 for(const position of collapsed){
  const range=builderMessageBodyRange(source,position);
  if(range&&from>=range.from&&to<=range.to)return true;
 }
 return false;
}
export function areAllDocumentMessagesCollapsed(view:EditorView){
 const collapsed=view.state.field(documentMessageCollapseState,false);
 if(!collapsed?.size)return false;
 const source=view.state.doc.toString();
 let found=false;
 for(let number=1;number<=view.state.doc.lines;number++){
  const line=view.state.doc.line(number);
  if(/^\*\*(?:You|Builder)\*\*[ \t]*$/.test(line.text)&&builderMessageBodyRange(source,line.from)){
   if(!collapsed.has(line.from))return false;
   found=true;
  }
 }
 return found;
}
const formattingMarker=/^(EmphasisMark|UnderlineMark|StrikethroughMark|HeaderMark|CodeMark)$/;
const escapeHTML=(text:string)=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);

function documentLink(doc:Text,node:SyntaxNode){
 const url=node.name==='URL'?node:node.getChild('URL');
 if(!url)return;
 const raw=doc.sliceString(url.from,url.to).replace(/^<|>$/g,'');
 const destination=/^[a-z][a-z0-9+.-]*:/i.test(raw)?raw:/^www\./i.test(raw)?'https://'+raw:node.name==='Autolink'&&raw.includes('@')?'mailto:'+raw:'';
 let from=url.from,to=url.to;
 if(node.name==='Link'){
  const [open,close]=node.getChildren('LinkMark');
  if(!open||!close)return;
  from=open.to;to=close.from;
 }
 if(from>=to)return;
 const titleNode=node.getChild('LinkTitle');
 const title=titleNode?doc.sliceString(titleNode.from+1,titleNode.to-1).replace(/\\(["\\])/g,'$1'):destination;
 const citation=title.startsWith('omnium-citation:'),file=parseFileArtifactTitle(title),icon=file?.presentation==='card'?fileArtifactIcon(file):undefined;
 let href:string;
 const fileAction=Boolean(file?.action)&&raw==='#';
 try{
  if(fileAction)href='#';
  else{
   const parsed=new URL(destination);
   const sandboxFile=Boolean(file)&&parsed.protocol==='sandbox:'&&parsed.pathname.startsWith('/mnt/data/')&&!parsed.search&&!parsed.hash&&
    !parsed.pathname.split('/').some(part=>part==='.'||part==='..');
   if(!['http:','https:','mailto:'].includes(parsed.protocol)&&!sandboxFile)return;
   href=parsed.href;
  }
 }catch{return;}
 return {from,to,citation,file,attributes:{href,...(file?{download:file.name,'data-document-file':'true','data-file-id':file.id,'data-file-name':file.name,...(file.presentation?{'data-file-presentation':file.presentation}:{}),...(icon?{'data-file-icon':icon.label}:{}),...(file.action?{'data-file-action':'true'}:{}),...(file.kind?{'data-artifact-kind':file.kind}:{}),...(file.mimeType?{'data-file-type':file.mimeType}:{}),...(file.size!==undefined?{'data-file-size':String(file.size)}:{}),...(icon?{'style':'--document-file-accent:'+icon.color+';--document-file-icon:url(\"data:image/svg+xml,'+fileCardIconData(file)+'\")'}:{}),'aria-label':'Open or download '+file.name}:{}),target:'_blank',rel:'noopener noreferrer',tabindex:'0',
  title:citation?title.slice('omnium-citation:'.length):file?file.name:title}};
}

function documentLinkElement(target:EventTarget|null){
 const anchor=(target instanceof Element?target.closest('a.document-external-link'):null);
 return anchor instanceof HTMLAnchorElement?anchor:undefined;
}

function activateDocumentFile(view:EditorView,anchor:HTMLAnchorElement){
 const id=anchor.dataset.fileId||'',context=view.state.facet(documentBuilderContext);
 if(anchor.dataset.sentIndex!==undefined){
  context?.openSent?.(Number(anchor.dataset.sentFrom),Number(anchor.dataset.sentIndex));
  return;
 }
 if(!context||!activateBuilderFile(id,context.documentId)){
  const message='Link the original ChatGPT conversation before downloading.';
  context?.onError(id,'file-download',message);
  anchor.title=message;
 }
}
const documentLinkEvents=EditorView.domEventHandlers({
 mousedown(event){
  if(event.button!==0||event.altKey||event.shiftKey||!documentLinkElement(event.target))return false;
  event.preventDefault();
  return true;
 },
 click(event,view){
  const anchor=documentLinkElement(event.target);
  if(!anchor)return false;
  if(anchor.dataset.fileAction==='true'){
   event.preventDefault();
   if(!event.altKey&&!event.shiftKey)activateDocumentFile(view,anchor);
   return true;
  }
  if(anchor.dataset.documentFile==='true')return false;
  event.preventDefault();
  if(!event.altKey&&!event.shiftKey)window.open(anchor.href,'_blank','noopener,noreferrer');
  return true;
 },

});
const documentLinkTheme=EditorView.theme({
 '.document-external-link':{color:'var(--document-text-color, inherit)',textDecoration:'underline dotted var(--document-text-color,currentColor)',textDecorationThickness:'max(1px, 0.10em)',textDecorationSkipInk:'none',textUnderlineOffset:'0.26em',cursor:'pointer'},
 '.document-external-link.document-file-artifact:not(.document-file-inline):not(.document-file-card)':{display:'inline-flex',alignItems:'center',gap:'0.4em',padding:'0.22em 0.55em',marginInline:'0.12em',border:'1px solid currentColor',borderRadius:'0.45em',textDecoration:'none',fontWeight:'600',maxWidth:'100%',overflowWrap:'anywhere'},
 '.document-external-link.document-file-artifact:not(.document-file-inline):not(.document-file-card)::before':{content:'"↧"',fontWeight:'700'},
 '.document-external-link.document-file-inline':{fontWeight:'inherit',padding:'0',margin:'0',border:'none'},
 '.document-external-link.document-file-card':{display:'inline-flex',alignItems:'center',verticalAlign:'middle',gap:'0.65em',boxSizing:'border-box',width:'100%',maxWidth:'100%',margin:'0',padding:'0.32em 0.55em',border:'1px solid color-mix(in srgb, currentColor 24%, transparent)',borderRadius:'0.32em',background:'color-mix(in srgb, currentColor 5%, transparent)',textDecoration:'none',fontWeight:'inherit',overflowWrap:'anywhere'},
 '.document-external-link.document-file-card:hover':{background:'color-mix(in srgb, currentColor 12%, transparent)'},
 '.document-file-card::before':{content:'\"\"',width:'1.4em',height:'1.4em',display:'inline-block',flexShrink:'0',backgroundImage:'var(--document-file-icon)',backgroundSize:'contain',backgroundPosition:'center',backgroundRepeat:'no-repeat'},
 '.cm-line.document-file-card-line':{paddingBlock:'1px'},
 '.document-response-color':{boxDecorationBreak:'clone'},
 '.document-response-badge':{borderRadius:'0.35em',padding:'0.12em 0.44em',fontSize:'0.9em',fontWeight:'600',boxDecorationBreak:'clone'},
 '.document-external-link.document-citation':{
  border:'2px solid '+UI_DECORATION.color,borderRadius:'0.55em',boxShadow:UI_DECORATION.shadow,
  paddingInline:'0.32em',marginInline:'0.12em',textDecoration:'none',boxDecorationBreak:'clone',
 },
});

// Keep file names as ordinary CodeMirror text so native document paint,
// glyph enrollment and selection all work. The adjacent icon is a compact SVG
// data image, leaving the filename itself in the editor's text layer.
function fileCardIconData(file:FileArtifactMetadata){
 const icon=fileArtifactIcon(file);
 const paths=['M5 3h9l5 5v13H5z','M14 3v6h5'];
 if(icon.label==='PDF')paths.push('M8 16c3-2 5-6 4-6s-1 5 4 6c2 1-4-1-8 1-2 1-2-1 0-1Z');
 else if(icon.label==='XLS')paths.push('M8 12h8v6H8z','M12 12v6M8 15h8');
 else if(icon.label==='DOC')paths.push('M8 12h8M8 15h8M8 18h5');
 else if(icon.label==='PPT')paths.push('M8 12h8v6H8z','M10 15l2-2 2 2');
 else paths.push('M8 13h8M8 16h6');
 const body=paths.map(d=>'<path d="'+d+'"/>').join('');
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="'+icon.color+'" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">'+body+'</svg>';
 return encodeURIComponent(svg);
}
function widgetInk(){
 const span=document.createElement('span');span.className='cm-image-palette';return span;
}
function widgetLabel(text:string){
 const label=document.createElement('span');
 documentPaintRuns(text,(part,emoji)=>{
  const run=widgetInk();if(emoji)run.className='cm-native-emoji';
  run.textContent=part;label.append(run);
 });
 return label;
}
class ResponseIndent extends WidgetType {
 eq(){return true;}
 toDOM(){const spacer=document.createElement('span');spacer.style.cssText='display:inline-block;width:1.4em';return spacer;}
}
class ResponseProgress extends WidgetType {
 readonly percent:number;
 constructor(percent:number){super();this.percent=percent;}
 eq(other:ResponseProgress){return this.percent===other.percent;}
 toDOM(){
  const bar=document.createElement('progress');bar.max=100;bar.value=this.percent;
  bar.setAttribute('aria-label','Progress');bar.className='document-response-progress';bar.style.cssText='max-width:100%;height:.55em;vertical-align:middle;accent-color:currentColor';
  return bar;
 }
}
class DocumentResponseWidget extends WidgetType {
 private dropdowns=new WeakMap<HTMLElement,()=>void>();
 readonly snapshot:ResponseWidget;
 constructor(snapshot:ResponseWidget){super();this.snapshot=snapshot;}
 eq(other:DocumentResponseWidget){return JSON.stringify(this.snapshot)===JSON.stringify(other.snapshot);}
 toDOM(view:EditorView){
  const root=this.createControl(view),dispose=this.dropdowns.get(root);
  // Local feedback, dropdown changes and slider previews can precede a document transaction.
  const refresh=()=>{if(root.isConnected)view.plugin(documentPalette)?.measure(view);};
  const field=root.querySelector<HTMLInputElement|HTMLTextAreaElement>('.document-widget-input, .value-range-box > input');
  let sync=()=>{};
  if(field){
   const box=document.createElement('span'),ink=widgetInk();
   ink.classList.add('document-value-ink');box.className='document-control-ink';box.setAttribute('aria-hidden','true');box.append(ink);
   field.parentElement!.append(box);
   sync=()=>{
    const text=widgetDisplayText(field);
    if(ink.textContent!==text)ink.textContent=text;
   };
   sync();
   field.addEventListener('focus',sync);field.addEventListener('blur',sync);
  }
  const observer=new MutationObserver(()=>{sync();refresh();});
  observer.observe(root,{subtree:true,childList:true,characterData:true,attributeFilter:['aria-valuetext']});
  this.dropdowns.set(root,()=>{observer.disconnect();dispose?.();});
  return root;
 }
 private createControl(view:EditorView){
  const w=this.snapshot;
  const span=document.createElement('span');span.className='document-response-widget';span.dataset.widgetKind=w.kind;
  const interactive=!w.disabled||w.kind==='input'&&w.readOnly;
  if(interactive){span.contentEditable='false';span.dataset.inputOwner='';span.dataset.uiControl='';}
  span.title=interactive?'Change this control in the linked ChatGPT reply':'Saved '+w.kind+' state (not interactive)'+(w.disabled?' · source disabled':'');
  span.style.cssText='display:inline-flex;align-items:center;gap:0.4em;max-width:100%;overflow-wrap:anywhere;vertical-align:middle';
  if(w.kind==='action'||w.kind==='input'||w.kind==='dropdown'&&w.multiple){
   const status=widgetInk();status.setAttribute('aria-live','polite');
   let pending=false,releaseRefresh:(()=>void)|undefined;
   const release=()=>{releaseRefresh?.();releaseRefresh=undefined;};
   const hold=()=>{releaseRefresh??=holdBuilderWidgetRefresh(builderDocumentId(view));};
   const run=async(action:string,request:()=>Promise<ResponseWidget[]>)=>{
    if(pending||w.disabled)return false;
    pending=true;status.textContent=' · …';
    try{
     hold();
     const states=await request();
     if(!states.some(state=>state.id===w.id))throw Error('ChatGPT did not return this control.');
     if(view.dom.isConnected){const changes=responseWidgetChanges(view.state.doc.toString(),states);if(changes.length)view.dispatch({changes,annotations:Transaction.addToHistory.of(false)});}
     status.textContent='';return true;
    }catch(error){status.textContent=' · failed';span.title=reportWidgetError(view,w.id,action,error);return false;}
    finally{pending=false;release();}
   };
   if(w.kind==='dropdown'){
    const group=document.createElement('span');group.style.display='inline-grid';
    group.setAttribute('role','group');group.setAttribute('aria-label',w.label);
    for(const option of w.options){
     const item=document.createElement('button');item.type='button';item.disabled=w.disabled||option.disabled;
     item.setAttribute('aria-pressed',String(option.selected));item.style.textAlign='start';
     item.append(widgetLabel((option.selected?'✓ ':'')+option.label));
     item.addEventListener('mousedown',event=>event.stopPropagation());
     item.addEventListener('click',event=>{
      event.stopPropagation();
      void run('choose-option',()=>chooseBuilderWidgetOption(w.id,option.value,builderDocumentId(view),!option.selected));
     });
     group.append(item);
    }
    span.append(group,status);
   }else if(w.kind==='action'){
    const button=document.createElement('button');button.type='button';button.disabled=w.disabled||w.busy;
    button.className='document-widget-action';button.style.cssText='font:inherit;color:inherit;border:1px solid currentColor;border-radius:0.35em;padding:0.12em 0.45em;background:transparent;cursor:pointer;opacity:'+(button.disabled?'0.5':'1');
    if(w.variant==='tab'){button.setAttribute('role','tab');button.setAttribute('aria-selected',String(w.selected));}
    else if(w.variant==='disclosure'){button.setAttribute('aria-expanded',String(w.selected));}
    else if(w.variant==='toggle')button.setAttribute('aria-pressed',String(w.selected));
    if(w.symbol){button.setAttribute('aria-label',w.label);button.title=w.label;}
    button.append(widgetLabel(w.symbol||((w.variant==='disclosure'?(w.selected?'▾ ':'▸ '):'')+w.label)));
    if(w.variant==='disclosure'&&w.selected)button.style.background='color-mix(in srgb,currentColor 15%,transparent)';
    if(w.busy)button.setAttribute('aria-busy','true');
    if(w.tooltip)button.title=w.tooltip;
    button.addEventListener('mousedown',event=>event.stopPropagation());
    button.addEventListener('click',async event=>{
     event.preventDefault();event.stopPropagation();if(pending||button.disabled)return;
     button.disabled=true;await run('activate',()=>activateBuilderWidget(w.id,builderDocumentId(view)));button.disabled=w.disabled||w.busy;
    });
    span.append(button,status);
    if(w.tooltip){
     const hint=widgetLabel(w.tooltip);hint.hidden=true;hint.setAttribute('role','tooltip');
     button.addEventListener('click',()=>{hint.hidden=!hint.hidden;});
     button.addEventListener('blur',()=>{hint.hidden=true;});
     span.append(hint);
    }
   }else{
    const field=w.variant==='textarea'?document.createElement('textarea'):document.createElement('input');
    if(field instanceof HTMLInputElement){field.type=w.variant==='textarea'?'text':w.variant;for(const attr of ['min','max','step'] as const){if(w[attr]!==undefined)field.setAttribute(attr,w[attr]!);}}
    else field.rows=2;
    field.className='document-widget-input';field.setAttribute('aria-label',w.label);
    field.style.cssText='font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:0.35em;padding:0.1em 0.3em;width:12em;max-width:100%;';
    field.value=w.value;field.placeholder=w.placeholder;field.readOnly=!!w.readOnly;field.disabled=w.disabled&&!w.readOnly;field.required=w.required;field.maxLength=4096;
    if(w.variant==='password')field.autocomplete='off';
    if(w.invalid)field.setAttribute('aria-invalid','true');
    // Keep the focused DOM node and selection alive while the remote editor
    // acknowledges changes. Coalesce keystrokes, never overlap requests.
    let confirmed=w.value,focused=false,composing=false,disposed=false;
    let timer:ReturnType<typeof setTimeout>|undefined,states:ResponseWidget[]=[];
    let patch:{before:string;after:string}|undefined;
    const finish=()=>{
     if(disposed||focused||pending)return;
     release();
     if(!view.dom.isConnected)return;
     const edits=patch&&responseWidgetContentChanges(view.state.doc.toString(),patch.before,patch.after);
     patch=undefined;
     if(edits?.length)view.dispatch({changes:edits,annotations:Transaction.addToHistory.of(false)});
     const changes=responseWidgetChanges(view.state.doc.toString(),states);states=[];
     if(changes.length)view.dispatch({changes,annotations:Transaction.addToHistory.of(false)});
    };
    const commit=async()=>{
     clearTimeout(timer);
     if(disposed||pending||composing||w.disabled)return;
     const value=field.value;
     if(value===confirmed){finish();return;}
     pending=true;status.textContent=' · …';
     try{
      states=await editBuilderWidget(w.id,value,builderDocumentId(view),content=>{
       if(!disposed)patch={before:patch?.before??content.before,after:content.after};
      });
      if(!states.some(state=>state.id===w.id))throw Error('ChatGPT did not return this field.');
      confirmed=value;status.textContent='';
     }catch(error){
      status.textContent=' · failed';span.title=reportWidgetError(view,w.id,'edit-text',error);
      if(field.value===value)field.value=confirmed;
     }finally{
      pending=false;
      if(w.variant==='password'){field.value='';confirmed='';}
      if(!disposed&&field.value!==confirmed&&!composing)timer=setTimeout(commit,focused?180:0);
      else finish();
     }
    };
    field.addEventListener('focus',()=>{focused=true;hold();});
    field.addEventListener('mousedown',event=>event.stopPropagation());
    const schedule=()=>{
     clearTimeout(timer);
     if(!composing&&w.variant!=='password')timer=setTimeout(commit,180);
    };
    field.addEventListener('compositionstart',()=>{composing=true;clearTimeout(timer);});
    field.addEventListener('compositionend',()=>{composing=false;schedule();});
    field.addEventListener('input',schedule);
    field.addEventListener('change',()=>{void commit();});
    field.addEventListener('blur',()=>{focused=false;composing=false;void commit();});
    field.addEventListener('keydown',event=>{event.stopPropagation();if((event as KeyboardEvent).key==='Enter'&&!composing&&w.variant!=='textarea'){event.preventDefault();field.blur();}});
    const holder=document.createElement('span');holder.className='document-field-holder';
    holder.append(field);span.append(holder,status);
    if(w.readOnly&&!w.value.length)field.disabled=true;
    if(w.readOnly&&w.value&&w.variant==='textarea'){
     const copy=document.createElement('button');copy.type='button';copy.className='document-widget-action';
     copy.append(widgetLabel('Copy'));copy.setAttribute('aria-label','Copy '+w.label);
     copy.addEventListener('click',async event=>{
      event.stopPropagation();event.preventDefault();
      try{await navigator.clipboard.writeText(field.value);status.textContent='Copied';}
      catch{field.focus({preventScroll:true});field.select();status.textContent='Select and copy';}
     });
     span.append(copy);
    }
    this.dropdowns.set(span,()=>{disposed=true;clearTimeout(timer);release();});
    return span;
   }
   this.dropdowns.set(span,release);
   return span;
  }
  if(w.kind==='dropdown'){
   span.classList.add('scene-content');
   const select=document.createElement('select'),status=widgetInk();
   select.setAttribute('aria-label',w.label);select.disabled=w.disabled;
   select.append(new Option(responseWidgetValue(w),'',true,true));
   status.setAttribute('aria-live','polite');span.append(select,status);
   span.style.cssText='display:inline-flex;align-items:center;gap:0.25em;max-width:100%;vertical-align:middle';
   let busy=false,releaseRefresh:(()=>void)|undefined;
   const release=()=>{releaseRefresh?.();releaseRefresh=undefined;};
   const report=(action:string,error:unknown)=>{status.textContent=' · failed';span.title=reportWidgetError(view,w.id,action,error);};
   const requestOpen=async(open:()=>void)=>{
    if(busy||w.disabled)return;busy=true;status.textContent=' · …';
    try{
     releaseRefresh=holdBuilderWidgetRefresh(builderDocumentId(view));
     const state=w.optionsKnown&&w.options.length?w:(await openBuilderWidgetOptions(w.id,builderDocumentId(view))).find(item=>item.id===w.id);
     if(state?.kind!=='dropdown'||!state.optionsKnown||!state.options.length)throw Error('ChatGPT did not expose dropdown options.');
     if(!span.isConnected){release();return;}
     const options=state.options.map((option,i)=>{const item=new Option(option.label,String(i));item.disabled=option.disabled;return item;});
     select.replaceChildren(...options);
     const selected=state.options.findIndex(option=>option.selected);select.selectedIndex=selected;
     select.onchange=async()=>{
      const option=state.options[Number(select.value)];if(!option||option.disabled||busy)return;
      busy=true;status.textContent=' · …';
      try{
       releaseRefresh=holdBuilderWidgetRefresh(builderDocumentId(view));
       const states=await chooseBuilderWidgetOption(w.id,option.value,builderDocumentId(view)),confirmed=states.find(item=>item.id===w.id);
       if(confirmed?.kind!=='dropdown')throw Error('ChatGPT did not confirm the dropdown selection.');
       status.textContent='';
       if(view.dom.isConnected){const changes=responseWidgetChanges(view.state.doc.toString(),states);if(changes.length)view.dispatch({changes,annotations:Transaction.addToHistory.of(false)});}
      }catch(error){select.selectedIndex=selected;dropdown.sync();report('choose-option',error);}
      finally{busy=false;release();}
     };
     dropdown.sync();status.textContent='';open();if(dropdown.trigger.getAttribute('aria-expanded')!=='true')release();
    }catch(error){release();report('open-options',error);}
    finally{busy=false;}
   };
   const dropdown=bindDropdown(span,select,undefined,{embedded:true,onClose:release,requestOpen});this.dropdowns.set(span,()=>{dropdown.dispose();release();});
   for(const part of dropdown.trigger.children)part.classList.add('cm-image-palette');
   dropdown.trigger.addEventListener('mousedown',event=>event.stopPropagation());
   return span;
  }
  if(w.kind==='slider'){
   const row=document.createElement('label'),button=document.createElement('input'),status=widgetInk();
   span.classList.add('scene-content');row.className='scene-slider scene-value-box';button.type='button';button.disabled=w.disabled;button.setAttribute('aria-label',w.label);
   row.append(widgetLabel(w.label),button);status.setAttribute('aria-live','polite');span.append(row,status);
   span.style.cssText='display:inline-flex;align-items:center;gap:0.3em;max-width:100%;vertical-align:middle';
   let confirmedValue=w.value,displayValue=w.value,pending=false,releaseRefresh:(()=>void)|undefined;
   const release=()=>{releaseRefresh?.();releaseRefresh=undefined;};
   const hold=()=>{releaseRefresh??=holdBuilderWidgetRefresh(builderDocumentId(view));};
   const format=(n:number)=>n===w.value&&w.valueText?w.valueText:String(Number(n.toPrecision(8)));
   const control=bindOperationValueControl(button,{label:w.label,min:w.min,max:w.max,step:w.step??Math.max((w.max-w.min)/100,0.000001),integer:Number.isInteger(w.min)&&Number.isInteger(w.max)&&Number.isInteger(w.step??(w.max-w.min)/100),range:row,read:()=>displayValue,format,feedback:message=>{span.title=message;},loadDial:()=>import('../ui/operationMathDial.tsx'),
    preview:n=>{if(n!==undefined){try{hold();}catch{}}else if(!pending)release();},
    commit:requested=>{
     if(pending||w.disabled)return;pending=true;displayValue=requested;button.disabled=true;status.textContent=' · …';
     void (async()=>{
      try{
       hold();
       const states=await setBuilderWidgetValue(w.id,requested,builderDocumentId(view)),confirmed=states.find(item=>item.id===w.id);
       if(confirmed?.kind!=='slider')throw Error('ChatGPT did not return this slider.');
       confirmedValue=displayValue=confirmed.value;status.textContent='';
       if(view.dom.isConnected){const changes=responseWidgetChanges(view.state.doc.toString(),states);if(changes.length)view.dispatch({changes,annotations:Transaction.addToHistory.of(false)});}
      }catch(error){displayValue=confirmedValue;status.textContent=' · failed';span.title=reportWidgetError(view,w.id,'set-value',error);}
      finally{pending=false;button.disabled=w.disabled;release();if(span.isConnected)control.sync();}
     })();
    }});
   this.dropdowns.set(span,()=>{control();release();});
   return span;
  }
  const content=document.createElement('span');
  content.style.cssText='display:inline-flex;align-items:center;gap:0.5em;color:inherit;font:inherit;background:none;border:0;box-shadow:none;padding:0;text-align:left';
  span.append(content);
  const label=widgetLabel(w.label);
  if(w.kind==='choice'){
   const indicator=document.createElement('span');indicator.className='document-choice-indicator';indicator.setAttribute('aria-hidden','true');
   indicator.style.cssText='display:inline-grid;place-items:center;box-sizing:border-box;width:1em;height:1em;flex:none;border:1px solid currentColor;border-radius:'+(w.variant==='radio'?'50%':'2px');
   if(w.checked!==false){
    const fill=document.createElement('span');fill.className='dom-checkbox-fill';fill.style.cssText='grid-area:auto;width:60%;height:'+(w.checked==='mixed'?'20%':'60%')+';border-radius:'+(w.variant==='radio'?'50%':'1px');indicator.append(fill);
   }
   content.append(indicator,label);
   if(w.disabled)indicator.style.opacity='0.5';
  }else{
   content.append(label);
   content.append(widgetLabel(responseWidgetValue(w)));
  }
  if(interactive&&w.kind==='choice'){
   let busy=false;content.tabIndex=0;content.style.cursor='pointer';content.setAttribute('role',w.variant);content.setAttribute('aria-checked',String(w.checked));content.setAttribute('aria-label',w.label);
   const status=widgetInk();status.setAttribute('aria-live','polite');content.append(status);
   content.addEventListener('mousedown',event=>event.stopPropagation());
   content.addEventListener('keydown',event=>{if(event.key===' '||event.key==='Enter'){event.preventDefault();event.stopPropagation();content.click();}});
   content.addEventListener('click',async event=>{
    event.preventDefault();event.stopPropagation();if(busy)return;
    busy=true;status.textContent=' · …';
    try{
     const states=await selectBuilderWidget(w.id,w.variant==='radio'?true:w.checked!==true,builderDocumentId(view));
     if(!states.some(state=>state.id===w.id))throw Error('ChatGPT did not return this choice.');
     if(!view.dom.isConnected)return;
     const changes=responseWidgetChanges(view.state.doc.toString(),states);
     if(changes.length)view.dispatch({changes,annotations:Transaction.addToHistory.of(false)});
     status.textContent='';span.title='Change this choice in the linked ChatGPT reply';
    }catch(error){status.textContent=' · failed';span.title=reportWidgetError(view,w.id,'select',error);content.setAttribute('aria-label',w.label+'; '+span.title);}
    finally{busy=false;}
   });
  }else span.setAttribute('aria-label',w.label+': '+responseWidgetValue(w)+'. Saved state, not interactive.');
  return span;
 }
 destroy(dom:HTMLElement){this.dropdowns.get(dom)?.();this.dropdowns.delete(dom);}
 ignoreEvent(){return !this.snapshot.disabled;}
}

type ResponseMediaSource={url:string;type?:string};
type ResponseMediaTrack={src:string;kind?:string;srclang?:string;label?:string;default?:boolean};
type ResponseMediaMetadata={version:1;kind:'audio'|'video'|'embed';sources?:ResponseMediaSource[];poster?:string;tracks?:ResponseMediaTrack[];width?:number;height?:number;provider?:string;allowFullscreen?:boolean};
class DocumentMediaWidget extends WidgetType {
 readonly kind:string;readonly url:string;readonly label:string;readonly metadata?:ResponseMediaMetadata;
 constructor(kind:string,url:string,label:string,metadata?:ResponseMediaMetadata){super();this.kind=kind;this.url=url;this.label=label;this.metadata=metadata;}
 eq(other:DocumentMediaWidget){return this.kind===other.kind&&this.url===other.url&&this.label===other.label&&JSON.stringify(this.metadata)===JSON.stringify(other.metadata);}
 toDOM(){
  const wrapper=document.createElement('span');wrapper.className='document-response-media';wrapper.dataset.mediaKind=this.kind;
  wrapper.style.cssText='display:inline-flex;vertical-align:top;max-width:100%;flex-direction:column;gap:0';
  if(this.kind==='image'){
   wrapper.style.cssText+='width:clamp(120px,calc((100% - 24px)/3),180px);margin:0 6px 6px 0;overflow:hidden;border-radius:8px';
   const image=document.createElement('img');image.alt=this.label;image.loading='lazy';image.referrerPolicy='no-referrer';image.style.cssText='display:block;width:100%;height:auto;aspect-ratio:4/3;object-fit:cover;cursor:zoom-in';image.src=this.url;
   const link=document.createElement('a');link.href=this.url;link.target='_blank';link.rel='noopener noreferrer';link.style.cssText='display:block;width:100%;height:100%';link.append(image);wrapper.append(link);
  }else if(this.kind==='embed'){
   const frame=document.createElement('iframe');frame.src=this.url;frame.title=this.label;frame.loading='lazy';frame.referrerPolicy='strict-origin-when-cross-origin';
   frame.allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';if(this.metadata?.allowFullscreen)frame.allowFullscreen=true;
   frame.style.cssText='display:block;width:100%;max-width:100%;aspect-ratio:16/9;height:auto;border:0;border-radius:8px';
   wrapper.style.cssText+='display:block;width:min(100%,560px);';wrapper.append(frame);
   const open=document.createElement('a');open.href=this.url;open.target='_blank';open.rel='noopener noreferrer';open.textContent='Open video';open.style.color='inherit';wrapper.append(open);
   if(this.metadata?.provider==='youtube'){
    const videoId=this.url.match(/youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{11})/)?.[1];
    if(videoId){
     const fallback=()=>{if(!frame.isConnected)return;const card=document.createElement('a');card.href='https://www.youtube.com/watch?v='+videoId;card.target='_blank';card.rel='noopener noreferrer';card.style.cssText='display:flex;position:relative;align-items:center;justify-content:center;aspect-ratio:16/9;width:100%;overflow:hidden;border-radius:8px;background:#111;color:white;text-decoration:none';
      const image=document.createElement('img');image.src='https://i.ytimg.com/vi/'+videoId+'/hqdefault.jpg';image.alt=this.label;image.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.72';card.append(image);
      const play=document.createElement('span');play.textContent='▶  Watch on YouTube';play.style.cssText='position:relative;padding:12px 18px;border-radius:24px;background:#c00;color:white;font-weight:600';card.append(play);frame.replaceWith(card);open.textContent='Watch on YouTube';};
     const w=window as any,attach=(api:any)=>{try{new api.Player(frame,{events:{onError:(event:any)=>{if([100,101,150].includes(event.data))fallback();}}});}catch{}};
     if(w.YT?.Player)attach(w.YT);else{
      const key='__omniumYouTubeIframeApi';
      if(!w[key])w[key]=new Promise<void>(resolve=>{const previous=w.onYouTubeIframeAPIReady;w.onYouTubeIframeAPIReady=()=>{try{previous?.();}finally{resolve();}};const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';script.async=true;document.head.append(script);});
      w[key].then(()=>{if(frame.isConnected&&w.YT?.Player)attach(w.YT);});
     }
    }
   }
  }else{
   const media=document.createElement(this.kind==='audio'?'audio':'video');media.controls=true;media.preload='none';media.setAttribute('aria-label',this.label);
   if(this.kind==='audio')media.style.cssText='display:block;width:100%;max-width:100%';
   else {media.style.cssText='display:block;width:100%;max-width:100%;max-height:min(60vh,32rem);height:auto;object-fit:contain';media.setAttribute('playsinline','');if(this.metadata?.poster)media.setAttribute('poster',this.metadata.poster);}
   if(this.metadata?.width)media.setAttribute('width',String(this.metadata.width));
   if(this.metadata?.height)media.setAttribute('height',String(this.metadata.height));
   const sources=this.metadata?.sources?.length?this.metadata.sources:[{url:this.url}];
   for(const source of sources){const child=document.createElement('source');child.src=source.url;if(source.type)child.type=source.type;media.append(child);}
   for(const track of this.metadata?.tracks??[]){const child=document.createElement('track');child.src=track.src;if(track.kind)child.kind=track.kind;if(track.srclang)child.srclang=track.srclang;if(track.label)child.label=track.label;if(track.default)child.default=true;media.append(child);}
   wrapper.append(media);
   const open=document.createElement('a');open.href=this.url;open.target='_blank';open.rel='noopener noreferrer';open.textContent='Open '+this.kind;open.style.color='inherit';wrapper.append(open);
  }
  return wrapper;
 }
 ignoreEvent(){return true;}
}

class ChatRoleWidget extends WidgetType {
  readonly role:string;readonly collapsed:boolean;readonly showArrow:boolean;readonly from:number;readonly to:number;readonly toggle?:()=>void;
  constructor(role:string,collapsed=false,showArrow=false,from=0,to=0,toggle?:()=>void){super();this.role=role;this.collapsed=collapsed;this.showArrow=showArrow;this.from=from;this.to=to;this.toggle=toggle;}
  eq(other:ChatRoleWidget){return this.role===other.role&&this.collapsed===other.collapsed&&this.showArrow===other.showArrow&&this.from===other.from&&this.to===other.to;}
  toDOM(view:EditorView){
    const span=document.createElement('span');span.className='document-chat-role';span.setAttribute('aria-label',this.role);span.title=this.role;
    if(this.role==='ChatGPT'){
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 32 32');svg.setAttribute('aria-hidden','true');
      for(let i=0;i<6;i++){
        const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M16 5.5 C9 1 3 8 7 14 L16 19 L21 16');
        path.setAttribute('transform','rotate('+(i*60)+' 16 16)');svg.append(path);
      }
      span.append(svg);
    }else span.append(createPathIcon(this.role==='You'?['M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8','M4 21a8 8 0 0 1 16 0']:[builderIconPath]));
    if(this.role==='Builder'){
      const header=document.createElement('span');header.className='document-message-header-actions';header.style.cssText='display:inline-flex;align-items:center;vertical-align:middle;gap:.3em;white-space:nowrap';
      if(this.showArrow&&this.toggle){
        const button=document.createElement('button');button.type='button';button.className='document-message-fold';
        const arrow=document.createElement('span');arrow.className='cm-image-palette document-message-fold-glyph';arrow.textContent=this.collapsed?'↑':'↓';button.append(arrow);
        for(const [name,value] of Object.entries({all:'unset',appearance:'none',display:'inline-grid','place-items':'center',width:'1.25em',height:'1.25em','min-width':'1.25em',padding:'0',margin:'0',border:'0',outline:'0','box-shadow':'none',background:'transparent',color:'inherit',font:'inherit','font-size':'.95em','font-weight':'600','line-height':'1',cursor:'pointer'}))button.style.setProperty(name,value,'important');
        button.setAttribute('aria-expanded',String(!this.collapsed));button.setAttribute('aria-label',(this.collapsed?'Expand ':'Collapse ')+this.role+' message');button.title=button.getAttribute('aria-label')!;
        button.addEventListener('mousedown',event=>{event.preventDefault();event.stopPropagation();});
        button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();this.toggle?.();});
        header.append(button);
      }
      const actions=view.state.facet(documentBuilderContext)?.responseActions?.(this.from,this.to,view);
      if(actions)header.append(actions);
      if(header.childNodes.length)span.append(header);
    }
    return span;
  }
}
class MessageFoldWidget extends WidgetType {
  readonly role:string;readonly collapsed:boolean;readonly toggle:()=>void;readonly showArrow:boolean;readonly from:number;readonly to:number;
  constructor(role:string,collapsed:boolean,toggle:()=>void,showArrow:boolean,from:number,to:number){super();this.role=role;this.collapsed=collapsed;this.toggle=toggle;this.showArrow=showArrow;this.from=from;this.to=to;}
  eq(other:MessageFoldWidget){return this.role===other.role&&this.collapsed===other.collapsed&&this.showArrow===other.showArrow&&this.from===other.from&&this.to===other.to;}
  toDOM(view:EditorView){
    const header=document.createElement('span');header.className='document-message-header-actions';header.style.cssText='display:inline-flex;align-items:center;vertical-align:middle;gap:.3em;white-space:nowrap';
    if(this.showArrow){
      const button=document.createElement('button');button.type='button';button.className='document-message-fold';
      const arrow=document.createElement('span');arrow.className='cm-image-palette document-message-fold-glyph';arrow.textContent=this.collapsed?'↑':'↓';button.append(arrow);
      for(const [name,value] of Object.entries({all:'unset',appearance:'none',display:'inline-grid','place-items':'center',width:'1.25em',height:'1.25em','min-width':'1.25em',padding:'0',margin:'0',border:'0',outline:'0','box-shadow':'none',background:'transparent',color:'inherit',font:'inherit','font-size':'.95em','font-weight':'600','line-height':'1',cursor:'pointer'}))button.style.setProperty(name,value,'important');
      button.setAttribute('aria-expanded',String(!this.collapsed));button.setAttribute('aria-label',(this.collapsed?'Expand ':'Collapse ')+this.role+' message');button.title=button.getAttribute('aria-label')!;
      button.addEventListener('mousedown',event=>{event.preventDefault();event.stopPropagation();});
      button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();this.toggle();});
      header.append(button);
    }
    if(this.role==='Builder') {
      const actions=view.state.facet(documentBuilderContext)?.responseActions?.(this.from,this.to,view);
      if(actions)header.append(actions);
    }
    return header;
  }
  ignoreEvent(){return true;}
}
class GlyphWidget extends WidgetType {
  readonly part:Exclude<TextPart,string>;readonly node:Structure|undefined;readonly asset:import('../graph/assets.ts').VisualAsset|undefined;readonly glyphs:ReturnType<typeof createGlyphPresentation>;
  constructor(part:Exclude<TextPart,string>,node:Structure|undefined,asset:import('../graph/assets.ts').VisualAsset|undefined,glyphs:ReturnType<typeof createGlyphPresentation>){super();this.part=part;this.node=node;this.asset=asset;this.glyphs=glyphs;}
  eq(other: GlyphWidget) { return this.part.glyph === other.part.glyph && this.part.word === other.part.word && this.glyphs===other.glyphs&&this.node?.label===other.node?.label&&this.node?.visual?.character===other.node?.visual?.character&&this.asset?.kind===other.asset?.kind&&this.asset?.dataUrl===other.asset?.dataUrl; }
  toDOM() {
    const {node,asset}=this;
    const span = document.createElement('span'); span.className = 'document-glyph'; span.setAttribute('aria-label', node?.label || 'Glyph');
    if (asset?.kind === 'image') { const image = document.createElement('img'); image.src = asset.dataUrl; image.alt = node?.label || 'Glyph'; span.append(image); }
    else span.textContent = node?.visual?.character || node?.label || '•';
    return span;
  }
}
class TableWidget extends WidgetType {
  readonly from:number;readonly html:string;
  constructor(from:number,html:string){super();this.from=from;this.html=html;}
  eq(other:TableWidget){return this.from===other.from&&this.html===other.html;}
  toDOM(view:EditorView){
    const wrapper=document.createElement('div');wrapper.className='document-table-preview';wrapper.setAttribute('aria-label','Markdown table');wrapper.innerHTML=this.html;
    for(const element of wrapper.querySelectorAll<HTMLElement>('[data-document-math]'))
      renderDocumentMath(element,element.dataset.documentMath??'',element.classList.contains('document-math-display'),()=>refreshDocumentMath(view));
    wrapper.addEventListener('mousedown',event=>{
      if(event.button!==0)return;
      const cell=event.target instanceof Element?event.target.closest<HTMLElement>('[data-node-md-from]'):null;
      const position=this.from+Number(cell?.dataset.nodeMdFrom??1);
      if(!Number.isFinite(position))return;
      event.preventDefault();event.stopPropagation();
      view.dispatch({selection:{anchor:position},scrollIntoView:true});view.focus();
    });
    return wrapper;
  }
  ignoreEvent(_event:Event){return true;}
}

export function documentTablePresentation(read:()=>World){
  let world:World|undefined;
  let nodes=new Map<string,Structure>(),assets=new Map<string,import('../graph/assets.ts').VisualAsset>();
  // A transaction filter can evaluate a candidate state without committing
  // it. Only map table offsets owned by this transaction's starting state.
  type TableCache=Map<number,{readonly from:number;readonly to:number;readonly html?:string}>;
  const getWorld=():World=>{
    if(world===undefined){world=read();nodes=new Map(world.nodes.map(node=>[JSON.stringify(node.origin),node]));assets=new Map((world.assets??[]).map(asset=>[asset.id,asset]));}
    return world!;
  };
  const editing=(state:import('@codemirror/state').EditorState,from:number,to:number)=>state.selection.ranges.some(range=>range.empty?range.head>from&&range.head<to:range.from<to&&range.to>from);
  const render=(state:import('@codemirror/state').EditorState,from:number,to:number)=>{
    const value=fromSource(sliceSource(state,from,to));let glyphs:ReturnType<typeof createGlyphPresentation>|undefined;
    return markdownHTML(value,part=>{
      const currentWorld=getWorld(),node=nodes.get(part.glyph);glyphs??=createGlyphPresentation(currentWorld);
      const asset=(node&&glyphs(node)?.asset)??(node?.visual?.assetId?assets.get(node.visual.assetId):undefined);
      const label=node?.label||'Glyph',body=asset?.kind==='image'?'<img src="'+escapeHTML(asset.dataUrl)+'" alt="'+escapeHTML(label)+'">':escapeHTML(node?.visual?.character||node?.label||'•');
      const word=part.word===null?' data-node-detached="true"':part.word!==undefined?' data-node-word="'+escapeHTML(part.word)+'"':'';
      return '<span class="document-glyph" data-node-glyph="'+escapeHTML(part.glyph)+'"'+word+' aria-label="'+escapeHTML(label)+'">'+body+'</span>';
    },0,true);
  };
  const scan=(cache:TableCache,state:import('@codemirror/state').EditorState,from=0,to=state.doc.length)=>{
    syntaxTree(state).iterate({from,to,enter:node=>{
      if(node.name!=='Table'||node.to<=node.from)return;
      for(const [key,entry] of cache)if(key!==node.from&&entry.from<node.to&&node.from<entry.to)cache.delete(key);
      if(cache.get(node.from)?.to!==node.to)cache.set(node.from,{from:node.from,to:node.to});
      return false;
    }});
  };
  const present=(state:import('@codemirror/state').EditorState,cache:TableCache,shared=false)=>{
    const ranges:import('@codemirror/state').Range<Decoration>[]=[];
    for(const entry of cache.values()){
      const {from,to,html}=entry;
      if(editing(state,from,to))continue;
      const rendered=html??render(state,from,to);
      if(html===undefined){
        if(shared){cache=new Map(cache);shared=false;}
        cache.set(from,{from,to,html:rendered});
      }
      if(!documentRangeIsCollapsed(state,entry.from,entry.to))
        ranges.push(Decoration.replace({widget:new TableWidget(from,rendered),block:true}).range(from,to));
    }
    return {cache,decorations:Decoration.set(ranges,true)};
  };
  const field=StateField.define<{cache:TableCache;decorations:DecorationSet}>({
    create(state){
      const cache:TableCache=new Map();
      scan(cache,state);return present(state,cache);
    },
    update(value,tr){
      const refresh=tr.effects.some(effect=>effect.is(refreshDocumentGlyphs)),collapseChanged=tr.effects.some(effect=>effect.is(setOneMessageCollapsed)||effect.is(setAllMessagesCollapsed)),syntaxChanged=syntaxTree(tr.startState)!==syntaxTree(tr.state);
      let cache=value.cache;
      if(refresh){
        world=undefined;nodes.clear();assets.clear();cache=new Map();scan(cache,tr.state);
      }else if(tr.docChanged){
        const next:TableCache=new Map();
        for(const entry of cache.values()){
          if(tr.changes.touchesRange(entry.from,entry.to))continue;
          const from=tr.changes.mapPos(entry.from,1),to=tr.changes.mapPos(entry.to,-1);
          if(to>=from)next.set(from,{...entry,from,to});
        }
        cache=next;
        tr.changes.iterChangedRanges((_fromA,_toA,fromB,toB)=>{
          const doc=tr.state.doc,start=doc.lineAt(Math.min(fromB,doc.length)),end=doc.lineAt(Math.min(toB,doc.length));
          const scanFrom=start.number>1?doc.line(start.number-1).from:start.from;
          scan(cache,tr.state,scanFrom,Math.min(doc.length,end.to+2));
        });
      }else if(syntaxChanged){cache=new Map(cache);scan(cache,tr.state);}
      if(refresh||collapseChanged||tr.docChanged||tr.selection!==tr.startState.selection||syntaxChanged)return present(tr.state,cache,cache===value.cache);
      return value;
    }
  });
  return [field,EditorView.decorations.from(field,value=>value.decorations)];
}

export function documentPresentation(read: () => World) {
  return [documentLinkEvents,documentLinkTheme,ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    world:World|undefined;nodes=new Map<string,Structure>();assets=new Map<string,import('../graph/assets.ts').VisualAsset>();
    openFocusedLink=(event:KeyboardEvent)=>{
      if(event.key!=='Enter')return;
      const anchor=documentLinkElement(this.view.dom.ownerDocument.activeElement);
      if(!anchor||!this.view.dom.contains(anchor))return;
      event.preventDefault();
      event.stopPropagation();
      if(anchor.dataset.fileAction==='true')activateDocumentFile(this.view,anchor);
      else if(anchor.dataset.documentFile==='true')anchor.click();
      else window.open(anchor.href,'_blank','noopener,noreferrer');
    };
    // Capture marked file links before CodeMirror or document-level click
    // handling can consume clicks inside non-editable decorations.
    openFileLink=(event:MouseEvent)=>{
      const anchor=documentLinkElement(event.target);
      if(!anchor||!this.view.dom.contains(anchor)||event.button!==0)return;
      if(anchor.dataset.fileAction!=='true'||event.altKey||event.shiftKey)return;
      event.preventDefault();event.stopPropagation();
      activateDocumentFile(this.view,anchor);
    };
    readonly view:EditorView;
    constructor(view:EditorView){
      this.view=view;
      this.decorations=this.build(view);
      // A focused link takes Enter before the editor's newline key binding.
      view.dom.addEventListener('keydown',this.openFocusedLink,true);
      view.dom.addEventListener('click',this.openFileLink,true);
    }
    destroy(){this.view.dom.removeEventListener('keydown',this.openFocusedLink,true);this.view.dom.removeEventListener('click',this.openFileLink,true);}
    update(update: import('@codemirror/view').ViewUpdate) {
      const collapseChanged=update.transactions.some(tr=>tr.effects.some(effect=>effect.is(setOneMessageCollapsed)||effect.is(setAllMessagesCollapsed)));
      if (collapseChanged || update.focusChanged || update.transactions.some(tr=>tr.effects.some(effect=>effect.is(refreshDocumentGlyphs))) || update.docChanged || update.selectionSet || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.decorations = this.build(update.view);
      // display:none changes complete CodeMirror line geometry. Re-measure after
      // fold transitions so expanding restores lines previously removed from viewport.
      if(collapseChanged)update.view.requestMeasure();
    }
    build(view: EditorView) {
      const world=read();if(world!==this.world){this.world=undefined;this.nodes.clear();this.assets.clear();}
      let glyphs:ReturnType<typeof createGlyphPresentation>|undefined;
      const doc=view.state.doc,allGlyphs=view.state.field(glyphField),tree=syntaxTree(view.state),selectedLines=view.state.selection.ranges.map(r=>({from:doc.lineAt(r.from).from,to:doc.lineAt(r.to).to}));
      const collapsedRanges:{from:number;to:number}[]=[];
      const source=doc.toString();
      const collapsedMessages=view.state.field(documentMessageCollapseState,false)??new Set<number>();
      for(const position of collapsedMessages){
        const range=builderMessageBodyRange(source,position);
        if(range)collapsedRanges.push(range);
      }
      const isCollapsed=(from:number,to:number)=>collapsedRanges.some(range=>from>=range.from&&to<=range.to);
      const ranges: import('@codemirror/state').Range<Decoration>[] = [];
      // Keep exactly the first visual row visible. Clamp that source line,
      // then hide every subsequent source line without a multi-line replacement.
      for(const range of collapsedRanges){
        const firstLine=doc.lineAt(range.from);
        ranges.push(Decoration.line({class:'document-message-first-row-collapsed'}).range(firstLine.from));
        for(let number=firstLine.number+1;number<=doc.lines;number++){
          const bodyLine=doc.line(number);
          if(bodyLine.from>=range.to)break;
          ranges.push(Decoration.line({class:'document-message-collapsed'}).range(bodyLine.from));
        }
      }
      // Keep role widgets and fold arrows independent of viewport visibility.
      // Collapsing body blocks can otherwise make CodeMirror omit their headings
      // from visibleRanges, which removes the only control that can expand them.
      const allRoleLines:{from:number;to:number}[]=[];
      for(let n=1;n<=doc.lines;n++){
        const line=doc.line(n),match=/^\*\*(You|ChatGPT|Builder)\*\*[ \t]*$/.exec(line.text);
        if(match){
          allRoleLines.push(line);
          const foldable=match[1]==='You'||match[1]==='Builder',bodyRange=foldable?builderMessageBodyRange(source,line.from):undefined;
          const bodyText=bodyRange?source.slice(bodyRange.from,bodyRange.to).trim():'';
          if(match[1]==='You'&&bodyRange&&bodyText.endsWith(']')&&bodyText.includes('[Attachment: ')&&view.state.facet(documentBuilderContext)?.openSent){
            const start=bodyRange.from+source.slice(bodyRange.from,bodyRange.to).indexOf(bodyText);
            for(const row of sentAttachmentRows(bodyText)){
              if(!isCollapsed(start+row.from,start+row.to))ranges.push(Decoration.mark({tagName:'a',class:'document-external-link',attributes:{
                'data-file-action':'true',tabindex:'0','data-sent-from':String(line.from),'data-sent-index':String(row.index),role:'link',title:'Open '+row.name
              }}).range(start+row.from,start+row.to));
            }
          }
          const firstBodyLine=bodyRange?doc.lineAt(bodyRange.from):undefined;const renderedFirstLine=firstBodyLine?view.lineBlockAt(firstBodyLine.from):undefined;const hasMultipleRows=Boolean(bodyRange&&(bodyText.includes('\\n')||(renderedFirstLine&&renderedFirstLine.height>view.defaultLineHeight*1.5)));
          const collapsed=collapsedMessages.has(line.from);
          const toggle=()=>this.view.dispatch({effects:setOneMessageCollapsed.of({from:line.from,collapsed:!collapsed})});
          ranges.push(Decoration.replace({widget:new ChatRoleWidget(match[1],collapsed,match[1]==='Builder'&&hasMultipleRows,line.from,bodyRange?.to??line.to,toggle)}).range(line.from,line.to));
          if(match[1]==='You'&&hasMultipleRows){
            ranges.push(Decoration.widget({widget:new MessageFoldWidget(match[1],collapsed,toggle,true,line.from,bodyRange?.to??line.to),side:1}).range(line.to));
          }
        }
        if(!line.text&&n>1&&/^\*\*(You|ChatGPT|Builder)\*\*[ \t]*$/.test(doc.line(n-1).text)&&!isCollapsed(line.from,line.to))ranges.push(Decoration.line({class:'document-chat-role-gap'}).range(line.from));
      }
      const linksSeen=new Set<number>();
      for (const visible of view.visibleRanges) {
        const roleLines:{from:number;to:number}[]=allRoleLines.filter(line=>line.from>=visible.from&&line.to<=visible.to);
        for(let n=doc.lineAt(visible.from).number;n<=doc.lineAt(visible.to).number;n++){
          const line=doc.line(n),match=/^\*\*(You|ChatGPT|Builder)\*\*[ \t]*$/.exec(line.text);
          if(match)roleLines.push(line);
        }
        const renderedTables:{from:number;to:number}[]=[];
        tree.iterate({from:visible.from,to:visible.to,enter:node=>{
          if(node.name!=='Table'||node.to<=node.from)return;
          const editing=view.state.selection.ranges.some(range=>range.empty?range.head>node.from&&range.head<node.to:range.from<node.to&&range.to>node.from);
          if(!editing)renderedTables.push({from:node.from,to:node.to});
          return false;
        }});
        tree.iterate({ from: visible.from, to: visible.to, enter: node => {
          if(isCollapsed(node.from,node.to))return false;
          if(renderedTables.some(table=>node.from>=table.from&&node.to<=table.to))return false;
          if(node.name==='Image'){
            const url=node.node.getChild('URL'),title=node.node.getChild('LinkTitle');
            const titleText=title?doc.sliceString(title.from+1,title.to-1):'';
            const mediaMatch=titleText.match(/^omnium-media:(image|audio|video|embed)(?::(.+))?$/),kind=mediaMatch?.[1]??(titleText?'': 'image');
            const editing=view.state.selection.ranges.some(range=>range.from<node.to&&range.to>node.from);
            if(url&&kind&&!editing){
              try{
                const parsed=new URL(doc.sliceString(url.from,url.to).replace(/^<|>$/g,''));
                if(parsed.protocol==='https:'&&!parsed.username&&!parsed.password){
                  if(kind==='embed'&&!['youtube.com','www.youtube.com','youtube-nocookie.com','www.youtube-nocookie.com','player.vimeo.com','www.dailymotion.com','player.twitch.tv'].includes(parsed.hostname.toLowerCase()))return false;
                  let metadata:ResponseMediaMetadata|undefined;
                  if(mediaMatch?.[2])try{
                    const value=JSON.parse(decodeURIComponent(mediaMatch[2]));
                    const safe=(input:unknown)=>{if(typeof input!=='string')return;const candidate=new URL(input);return candidate.protocol==='https:'&&!candidate.username&&!candidate.password?candidate.href:undefined;};
                    if(value?.version===1&&value.kind===kind&&kind==='embed'&&['youtube','vimeo','dailymotion','twitch'].includes(value.provider)){
                      metadata={version:1,kind:'embed',provider:value.provider,...(Number.isFinite(value.width)&&value.width>0?{width:value.width}:{}),...(Number.isFinite(value.height)&&value.height>0?{height:value.height}:{}),...(value.allowFullscreen===true?{allowFullscreen:true}:{})};
                    }else if(value?.version===1&&value.kind===kind&&(kind==='audio'||kind==='video')&&Array.isArray(value.sources)){
                      const sources=value.sources.flatMap((source:unknown)=>{const item=source as {url?:unknown;type?:unknown};const href=safe(item?.url);return href?[{url:href,...(typeof item.type==='string'?{type:item.type}:{})}]:[];});
                      const tracks=Array.isArray(value.tracks)?value.tracks.flatMap((track:unknown)=>{const item=track as {src?:unknown;kind?:unknown;srclang?:unknown;label?:unknown;default?:unknown};const src=safe(item?.src);return src?[{src,...(typeof item.kind==='string'?{kind:item.kind}:{}),...(typeof item.srclang==='string'?{srclang:item.srclang}:{}),...(typeof item.label==='string'?{label:item.label}:{}),...(item.default===true?{default:true}:{})}]:[];}):[];
                      metadata={version:1,kind:kind as 'audio'|'video',sources:sources.length?sources:[{url:parsed.href}],...(safe(value.poster)?{poster:safe(value.poster)}:{}),tracks,...(Number.isFinite(value.width)&&value.width>0?{width:value.width}:{}),...(Number.isFinite(value.height)&&value.height>0?{height:value.height}:{})};
                    }
                  }catch{}
                  const marks=node.node.getChildren('LinkMark');
                  const label=marks.length>=2?doc.sliceString(marks[0].to,marks[1].from):kind;
                  ranges.push(Decoration.replace({widget:new DocumentMediaWidget(kind,parsed.href,label,metadata)}).range(node.from,node.to));
                  return false;
                }
              }catch{}
            }
            return false;
          }
          if(node.name==='Link'||node.name==='Autolink'||node.name==='URL'&&node.node.parent?.name==='Paragraph'){
            if(!linksSeen.has(node.from)){
              linksSeen.add(node.from);
              const editing=view.state.selection.ranges.some(range=>range.from<node.to&&range.to>node.from);
              if(!editing&&node.name==='Link'){
                const url=node.node.getChild('URL'),title=node.node.getChild('LinkTitle');
                const surface=url&&!title&&/^omnium-surface:(card|indent|progress-(100|[1-9]?[0-9]))$/.exec(doc.sliceString(url.from,url.to));
                if(surface){
                  const line=doc.lineAt(node.from);
                  if(surface[1]==='card')ranges.push(Decoration.line({class:'document-response-card'}).range(line.from));
                  const widget=surface[2]?new ResponseProgress(Number(surface[2])):surface[1]==='indent'?new ResponseIndent():undefined;
                  ranges.push(Decoration.replace({widget}).range(node.from,node.to));
                  return false;
                }
                const snapshot=url&&title?parseResponseWidget(doc.sliceString(url.from,url.to).replace(/^<|>$/g,''),doc.sliceString(title.from+1,title.to-1)):undefined;
                if(snapshot){
                  ranges.push(Decoration.replace({widget:new DocumentResponseWidget(snapshot)}).range(node.from,node.to));
                  return false;
                }
              }
              if(node.name==='Link'){
                const url=node.node.getChild('URL'),title=node.node.getChild('LinkTitle');
                const appearance=url&&title&&doc.sliceString(url.from,url.to).replace(/^<|>$/g,'')==='#'?parseResponseTextAppearance(doc.sliceString(title.from+1,title.to-1)):undefined;
                const marks=node.node.getChildren('LinkMark');
                if(appearance&&marks.length>=2&&marks[0].to<marks[1].from){
                  const from=marks[0].to,to=marks[1].from;
                  const style=[appearance.color?'color:'+appearance.color:'',appearance.background?'background-color:'+appearance.background:''].filter(Boolean).join(';');
                  ranges.push(Decoration.mark({tagName:'span',class:appearance.badge?'document-response-color document-response-badge':'document-response-color',attributes:{style}}).range(from,to));
                  ranges.push(Decoration.replace({}).range(node.from,from),Decoration.replace({}).range(to,node.to));
                  for(const escape of node.node.getChildren('Escape'))if(escape.from>=from&&escape.to<=to)ranges.push(Decoration.replace({}).range(escape.from,escape.from+1));
                  return false;
                }
              }
              const parsedLink=documentLink(doc,node.node);
              // File markers are opaque transport metadata, not visible source.
              const link=editing&&!parsedLink?.file?undefined:parsedLink;
              if(link){
                if(link.file?.presentation&&node.name==='Link'){
                  // Only the link decoration is custom. The filename remains
                  // native editor text and therefore receives normal document paint.
                  ranges.push(Decoration.mark({tagName:'a',class:'document-external-link document-file-artifact document-file-'+link.file.presentation,attributes:link.attributes}).range(link.from,link.to));
                  // Hide Markdown delimiters, URL and encoded artifact metadata,
                  // while leaving only the filename as native editor text.
                  if(link.from>node.from)ranges.push(Decoration.replace({}).range(node.from,link.from));
                  if(link.to<node.to)ranges.push(Decoration.replace({}).range(link.to,node.to));
                  for(const escape of node.node.getChildren('Escape')){
                    if(escape.from>=link.from&&escape.to<=link.to)ranges.push(Decoration.replace({}).range(escape.from,escape.from+1));
                  }
                  if(link.file.presentation==='card'){
                    const line=doc.lineAt(node.from);
                    if(line.from===node.from&&line.to===node.to)ranges.push(Decoration.line({class:'document-file-card-line'}).range(line.from));
                  }
                  return false;
                }
                ranges.push(Decoration.mark({tagName:'a',class:link.file?'document-external-link document-file-artifact'+(link.file.presentation?' document-file-'+link.file.presentation:''):link.citation?'document-external-link document-citation':'document-external-link',attributes:link.attributes}).range(link.from,link.to));
                if(link.file?.presentation==='card'){
                  const line=doc.lineAt(node.from);
                  if(line.from===node.from&&line.to===node.to)ranges.push(Decoration.line({class:'document-file-card-line'}).range(line.from));
                }
                if(link.from>node.from)ranges.push(Decoration.replace({}).range(node.from,link.from));
                if(link.to<node.to)ranges.push(Decoration.replace({}).range(link.to,node.to));
                for(const escape of node.node.getChildren('Escape')){
                  if(escape.from>=link.from&&escape.to<=link.to)ranges.push(Decoration.replace({}).range(escape.from,escape.from+1));
                }
              }
            }
          }
          if(node.name==='Underline'&&node.to-node.from>7)
            ranges.push(Decoration.mark({class:'document-underline'}).range(node.from+3,node.to-4));
          if(roleLines.some(line=>node.from>=line.from&&node.to<=line.to)||!formattingMarker.test(node.name)||node.to<=node.from)return;
          const span=node.name==='EmphasisMark'?node.node.parent:null;
          const active=span
            ? view.hasFocus&&view.state.selection.ranges.some(r=>r.from<span.to&&r.to>span.from)
            : selectedLines.some(r=>r.from<=node.to&&r.to>=node.from);
          if (!active) {
            let to=node.to;
            if(node.name==='HeaderMark'&&node.from===view.state.doc.lineAt(node.from).from){
              const line=view.state.doc.lineAt(node.from);
              to+=/^[ \t]*/.exec(view.state.sliceDoc(to,line.to))![0].length;
            }
            ranges.push(Decoration.replace({}).range(node.from,to));
          }
        } });
        for(let i=glyphIndexAt(allGlyphs,visible.from);i<allGlyphs.length&&allGlyphs[i].at<visible.to;i++){
          const glyph=allGlyphs[i];
          if(isCollapsed(glyph.at,glyph.at+1))continue;
          if(renderedTables.some(table=>glyph.at>=table.from&&glyph.at<table.to))continue;
          if(this.world!==world){this.world=world;this.nodes=new Map(world.nodes.map(node=>[JSON.stringify(node.origin),node]));this.assets=new Map((world.assets??[]).map(asset=>[asset.id,asset]));}
          glyphs??=createGlyphPresentation(world);
          const node=this.nodes.get(glyph.part.glyph),asset=(node&&glyphs(node)?.asset)??(node?.visual?.assetId?this.assets.get(node.visual.assetId):undefined);
          ranges.push(Decoration.replace({ widget: new GlyphWidget(glyph.part,node,asset,glyphs) }).range(glyph.at,glyph.at+1));
        }
      }
      return Decoration.set(ranges, true);
    }
  }, { decorations: value => value.decorations }),documentMessageCollapseState];
}
