import {refreshDocumentMath,renderDocumentMath} from './mathPresentation.ts';
import {parseResponseWidget,responseWidgetValue,responseWidgetChanges,responseSliderPointerValue,type ResponseWidget} from './responseWidgets.ts';
import {parseFileArtifactTitle,parseResponseTextAppearance,fileArtifactIcon,type FileArtifactMetadata} from './fileArtifacts.ts';
import {activateBuilderFile,selectBuilderWidget,setBuilderWidgetValue,openBuilderWidgetOptions,chooseBuilderWidgetOption,holdBuilderWidgetRefresh} from './webBuilder.ts';
import {bindDropdown} from '../ui/dropdown.ts';
import {UI_DECORATION} from '../composer/runtime/appearance/registry.ts';
import {builderIconPath} from './builderIcon.ts';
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
type DocumentBuilderContext={documentId:string;onError:(widgetId:string,action:string,error:string)=>void};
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
const formattingMarker=/^(EmphasisMark|StrikethroughMark|HeaderMark|CodeMark)$/;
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
 return {from,to,citation,file,attributes:{href,...(file?{download:file.name,'data-document-file':'true','data-file-id':file.id,'data-file-name':file.name,...(file.presentation?{'data-file-presentation':file.presentation}:{}),...(icon?{'data-file-icon':icon.label,style:'--document-file-accent:'+icon.color}:{}),...(file.action?{'data-file-action':'true'}:{}),...(file.kind?{'data-artifact-kind':file.kind}:{}),...(file.mimeType?{'data-file-type':file.mimeType}:{}),...(file.size!==undefined?{'data-file-size':String(file.size)}:{}),'aria-label':'Open or download '+file.name}:{}),target:'_blank',rel:'noopener noreferrer',tabindex:'0',contenteditable:'false',
  title:citation?title.slice('omnium-citation:'.length):file?file.name:title}};
}

function documentLinkElement(target:EventTarget|null){
 const anchor=(target instanceof Element?target.closest('a.document-external-link'):null);
 return anchor instanceof HTMLAnchorElement?anchor:undefined;
}

function activateDocumentFile(view:EditorView,anchor:HTMLAnchorElement){
 const id=anchor.dataset.fileId||'',context=view.state.facet(documentBuilderContext);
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
 '.document-external-link':{color:'var(--document-text-color, inherit)',textDecoration:'underline dotted var(--document-text-color,currentColor)',textDecorationThickness:'max(3px, 0.19em)',textDecorationSkipInk:'none',textUnderlineOffset:'0.26em',cursor:'pointer'},
 '.document-external-link.document-file-artifact:not(.document-file-inline):not(.document-file-card)':{display:'inline-flex',alignItems:'center',gap:'0.4em',padding:'0.22em 0.55em',marginInline:'0.12em',border:'1px solid currentColor',borderRadius:'0.45em',textDecoration:'none',fontWeight:'600',maxWidth:'100%',overflowWrap:'anywhere'},
 '.document-external-link.document-file-artifact:not(.document-file-inline):not(.document-file-card)::before':{content:'"↧"',fontWeight:'700'},
 '.document-external-link.document-file-inline':{fontWeight:'inherit',padding:'0',margin:'0',border:'none'},
 '.document-external-link.document-file-card':{display:'inline-flex',alignItems:'center',verticalAlign:'middle',gap:'0.65em',boxSizing:'border-box',width:'100%',maxWidth:'100%',margin:'0',padding:'0.32em 0.55em',border:'1px solid color-mix(in srgb, currentColor 24%, transparent)',borderRadius:'0.32em',background:'color-mix(in srgb, currentColor 5%, transparent)',textDecoration:'none',fontWeight:'600',overflowWrap:'anywhere'},
 '.document-external-link.document-file-card:hover':{background:'color-mix(in srgb, currentColor 12%, transparent)'},
 '.document-file-card-icon':{width:'1.4em',height:'1.4em',display:'inline-block',flexShrink:'0',overflow:'visible'},
 '.document-file-card-name':{minWidth:'0',overflowWrap:'anywhere'},
 '.cm-line.document-file-card-line':{paddingBlock:'1px'},
 '.document-response-color':{boxDecorationBreak:'clone'},
 '.document-response-badge':{borderRadius:'0.35em',padding:'0.12em 0.44em',fontSize:'0.9em',fontWeight:'600',boxDecorationBreak:'clone'},
 '.document-external-link.document-citation':{
  border:'2px solid '+UI_DECORATION.color,borderRadius:'0.55em',boxShadow:UI_DECORATION.shadow,
  paddingInline:'0.32em',marginInline:'0.12em',textDecoration:'none',boxDecorationBreak:'clone',
 },
});

// Real, independently painted vector symbols rather than generated pseudo-text.
function fileCardIcon(doc:Document,file:FileArtifactMetadata){
 const icon=fileArtifactIcon(file),svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','document-file-card-icon');
 svg.setAttribute('aria-hidden','true');svg.setAttribute('fill','none');svg.setAttribute('stroke',icon.color);
 svg.setAttribute('stroke-width','1.75');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
 const paths=['M5 3h9l5 5v13H5z','M14 3v6h5'];
 if(icon.label==='PDF')paths.push('M8 16c3-2 5-6 4-6s-1 5 4 6c2 1-4-1-8 1-2 1-2-1 0-1Z');
 else if(icon.label==='XLS')paths.push('M8 12h8v6H8z','M12 12v6M8 15h8');
 else if(icon.label==='DOC')paths.push('M8 12h8M8 15h8M8 18h5');
 else if(icon.label==='PPT')paths.push('M8 12h8v6H8z','M10 15l2-2 2 2');
 else paths.push('M8 13h8M8 16h6');
 for(const d of paths){const path=doc.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',d);svg.append(path);}
 return svg;
}
class DocumentFileWidget extends WidgetType {
 constructor(readonly file:FileArtifactMetadata,readonly label:string,readonly attributes:Record<string,string|undefined>){super();}
 eq(other:DocumentFileWidget){return this.label===other.label&&JSON.stringify(this.attributes)===JSON.stringify(other.attributes);}
 toDOM(view:EditorView){
  const doc=view.dom.ownerDocument,anchor=doc.createElement('a');
  anchor.className='document-external-link document-file-artifact document-file-'+this.file.presentation;
  for(const [name,value] of Object.entries(this.attributes))if(value!==undefined)anchor.setAttribute(name,value);
  anchor.dataset.inputOwner='';anchor.dataset.uiControl='';
  if(this.file.presentation==='card'){
   const label=doc.createElement('span');label.className='document-file-card-name';label.textContent=this.file.name;
   anchor.append(fileCardIcon(doc,this.file),label);
  }else anchor.textContent=this.label;
  // The editor's capture handler normally handles native actions. This
  // listener also works when an editor extension ignores widget events.
  anchor.addEventListener('click',event=>{
   if(anchor.dataset.fileAction!=='true')return;
   event.preventDefault();event.stopPropagation();
   if(!event.altKey&&!event.shiftKey)activateDocumentFile(view,anchor);
  });
  return anchor;
 }
 ignoreEvent(){return true;}
}
class DocumentResponseWidget extends WidgetType {
 private dropdowns=new WeakMap<HTMLElement,()=>void>();
 constructor(readonly snapshot:ResponseWidget){super();}
 eq(other:DocumentResponseWidget){return JSON.stringify(this.snapshot)===JSON.stringify(other.snapshot);}
 toDOM(view:EditorView){
  const w=this.snapshot;
  const span=document.createElement('span');span.className='document-response-widget';span.dataset.widgetKind=w.kind;
  const interactive=!w.disabled;
  if(interactive){span.contentEditable='false';span.dataset.inputOwner='';span.dataset.uiControl='';}
  span.title=interactive?'Change this control in the linked ChatGPT reply':'Saved '+w.kind+' state (not interactive)'+(w.disabled?' · source disabled':'');
  span.style.cssText='display:inline-flex;align-items:center;gap:0.4em;border:1px solid currentColor;border-radius:0.4em;padding:0.08em 0.4em;max-width:100%;overflow-wrap:anywhere;vertical-align:middle';
  if(w.kind==='dropdown'&&interactive){
   const trigger=document.createElement('button'),select=document.createElement('select'),status=document.createElement('span');
   trigger.type='button';trigger.textContent=w.label+' · '+responseWidgetValue(w)+' ▾';trigger.setAttribute('aria-label',w.label+': '+responseWidgetValue(w));
   trigger.style.cssText='display:inline-flex;align-items:center;align-self:stretch;flex:1;min-height:1.3em;color:inherit;font:inherit;background:none;border:0;padding:0.05em 0.15em;cursor:pointer;text-align:left;pointer-events:auto';
   status.setAttribute('aria-live','polite');span.append(trigger,select,status);
   let releaseRefresh:(()=>void)|undefined;
   const release=()=>{releaseRefresh?.();releaseRefresh=undefined;};
   const dropdown=bindDropdown(span,select,trigger,{embedded:true,onClose:release});this.dropdowns.set(span,()=>{dropdown.dispose();release();});
   let busy=false;
   const report=(action:string,error:unknown)=>{status.textContent=' · failed';span.title=reportWidgetError(view,w.id,action,error);};
   span.addEventListener('click',event=>{if(event.target===span)trigger.click();});
   trigger.addEventListener('pointerdown',event=>event.stopPropagation());
   trigger.addEventListener('mousedown',event=>{event.preventDefault();event.stopPropagation();});
   trigger.addEventListener('click',async event=>{
    event.preventDefault();event.stopPropagation();if(busy)return;
    if(trigger.getAttribute('aria-expanded')==='true'){dropdown.close();return;}
    busy=true;status.textContent=' · …';
    try{
     releaseRefresh=holdBuilderWidgetRefresh(builderDocumentId(view));
     const states=await openBuilderWidgetOptions(w.id,builderDocumentId(view)),state=states.find(item=>item.id===w.id);
     if(state?.kind!=='dropdown'||!state.optionsKnown||!state.options.length)throw Error('ChatGPT did not expose dropdown options.');
     if(!span.isConnected){release();return;}
     const options=state.options.map((option,i)=>{const item=new Option(option.label,String(i));item.disabled=option.disabled;item.selected=option.selected;return item;});
     select.replaceChildren(...options);
     const selected=state.options.findIndex(option=>option.selected);select.selectedIndex=selected;
     select.onchange=async()=>{
      const option=state.options[Number(select.value)];if(!option||option.disabled||busy)return;
      busy=true;status.textContent=' · …';
      try{
       releaseRefresh=holdBuilderWidgetRefresh(builderDocumentId(view));
       const states=await chooseBuilderWidgetOption(w.id,option.value,builderDocumentId(view)),confirmed=states.find(item=>item.id===w.id);
       if(confirmed?.kind!=='dropdown')throw Error('ChatGPT did not confirm the dropdown selection.');
       trigger.textContent=w.label+' · '+responseWidgetValue(confirmed)+' ▾';status.textContent='';
       if(view.dom.isConnected){const changes=responseWidgetChanges(view.state.doc.toString(),states);if(changes.length)view.dispatch({changes,annotations:Transaction.addToHistory.of(false)});}
      }catch(error){select.selectedIndex=selected;dropdown.sync();report('choose-option',error);}
      finally{busy=false;release();}
     };
     dropdown.sync();status.textContent='';dropdown.open();if(trigger.getAttribute('aria-expanded')!=='true')release();
    }catch(error){release();report('open-options',error);}
    finally{busy=false;}
   });
   return span;
  }
  const content=interactive&&w.kind==='choice'?document.createElement('button'):document.createElement('span');
  content.style.cssText='display:inline-flex;align-items:center;gap:0.4em;color:inherit;font:inherit;background:none;border:0;padding:0;text-align:left';
  span.append(content);
  const label=document.createElement('span');label.textContent=w.label;content.append(label);
  if(w.kind==='choice'){
   const indicator=document.createElement('span');indicator.textContent=w.checked==='mixed'?'◩':w.checked?'✓':'○';indicator.setAttribute('aria-hidden','true');content.append(indicator);
  }
  if(w.kind==='slider'&&!interactive){
   const meter=document.createElement('meter');meter.min=w.min;meter.max=w.max;meter.value=w.value;meter.style.width='4em';meter.setAttribute('aria-hidden','true');content.append(meter);
  }
  const value=document.createElement('span');value.textContent=responseWidgetValue(w);content.append(value);
  if(w.kind==='slider'&&interactive){
   const range=document.createElement('input');range.type='range';range.min=String(w.min);range.max=String(w.max);range.step=w.step===undefined?'any':String(w.step);range.value=String(w.value);
   range.setAttribute('aria-label',w.label);range.style.cssText='width:7em;max-width:100%;accent-color:currentColor;cursor:pointer;margin:0;touch-action:none';
   content.insertBefore(range,value);
   const status=document.createElement('span');status.setAttribute('aria-live','polite');content.append(status);
   let pointer:number|undefined,confirmedValue=w.value,releaseRefresh:(()=>void)|undefined;
   const release=()=>{releaseRefresh?.();releaseRefresh=undefined;};
   const hold=()=>{releaseRefresh??=holdBuilderWidgetRefresh(builderDocumentId(view));};
   this.dropdowns.set(span,release);
   const preview=(requested:number)=>{range.value=String(requested);value.textContent=String(Number(range.value));};
   const previewPointer=(event:PointerEvent)=>{
    const rect=range.getBoundingClientRect(),inset=Math.min(rect.height/2,rect.width/4);
    if(rect.width>0)preview(responseSliderPointerValue(w.min,w.max,(event.clientX-rect.left-inset)/Math.max(1,rect.width-2*inset),w.step));
   };
   const commit=async()=>{
    if(range.disabled)return;const requested=Number(range.value);
    if(requested===confirmedValue){release();return;}
    range.disabled=true;status.textContent=' · …';
    try{
     hold();
     const states=await setBuilderWidgetValue(w.id,requested,builderDocumentId(view));
     const confirmed=states.find(state=>state.id===w.id);if(!confirmed||confirmed.kind!=='slider')throw Error('ChatGPT did not return this slider.');
     confirmedValue=confirmed.value;range.step=confirmed.step===undefined?'any':String(confirmed.step);range.value=String(confirmed.value);value.textContent=responseWidgetValue(confirmed);
     if(view.dom.isConnected){const changes=responseWidgetChanges(view.state.doc.toString(),states);if(changes.length)view.dispatch({changes,annotations:Transaction.addToHistory.of(false)});}
     status.textContent='';span.title='Change this slider in the linked ChatGPT reply';
    }catch(error){range.value=String(confirmedValue);value.textContent=confirmedValue===w.value?responseWidgetValue(w):String(confirmedValue);status.textContent=' · failed';span.title=reportWidgetError(view,w.id,'set-value',error);}
    finally{range.disabled=false;release();}
   };
   range.addEventListener('pointerdown',event=>{
    if(event.button!==0||range.disabled)return;
    event.preventDefault();event.stopPropagation();pointer=event.pointerId;
    try{hold();range.setPointerCapture(pointer);previewPointer(event);}catch(error){pointer=undefined;release();span.title=reportWidgetError(view,w.id,'set-value',error);}
   });
   range.addEventListener('pointermove',event=>{if(pointer===event.pointerId){event.preventDefault();event.stopPropagation();previewPointer(event);}});
   range.addEventListener('pointerup',event=>{
    if(pointer!==event.pointerId)return;event.preventDefault();event.stopPropagation();previewPointer(event);pointer=undefined;void commit();
   });
   range.addEventListener('pointercancel',event=>{if(pointer===event.pointerId){pointer=undefined;preview(confirmedValue);release();}});
   range.addEventListener('lostpointercapture',event=>{if(pointer===event.pointerId){pointer=undefined;void commit();}});
   range.addEventListener('mousedown',event=>{event.preventDefault();event.stopPropagation();});
   range.addEventListener('keydown',event=>event.stopPropagation());
   range.addEventListener('input',()=>{value.textContent=range.value;});
   range.addEventListener('change',()=>{if(pointer===undefined)void commit();});
  }else if(content instanceof HTMLButtonElement&&w.kind==='choice'){
   content.type='button';content.style.cursor='pointer';content.setAttribute('role',w.variant);content.setAttribute('aria-checked',String(w.checked));content.setAttribute('aria-label',w.label);
   const status=document.createElement('span');status.setAttribute('aria-live','polite');content.append(status);
   content.addEventListener('mousedown',event=>event.stopPropagation());
   content.addEventListener('click',async event=>{
    event.preventDefault();event.stopPropagation();if(content.disabled)return;
    content.disabled=true;status.textContent=' · …';
    try{
     const states=await selectBuilderWidget(w.id,w.variant==='radio'?true:w.checked!==true,builderDocumentId(view));
     if(!states.some(state=>state.id===w.id))throw Error('ChatGPT did not return this choice.');
     if(!view.dom.isConnected)return;
     const changes=responseWidgetChanges(view.state.doc.toString(),states);
     if(changes.length)view.dispatch({changes,annotations:Transaction.addToHistory.of(false)});
     status.textContent='';span.title='Change this choice in the linked ChatGPT reply';
    }catch(error){status.textContent=' · failed';span.title=reportWidgetError(view,w.id,'select',error);content.setAttribute('aria-label',w.label+'; '+span.title);}
    finally{content.disabled=false;}
   });
  }else span.setAttribute('aria-label',w.label+': '+responseWidgetValue(w)+'. Saved state, not interactive.');
  return span;
 }
 destroy(dom:HTMLElement){this.dropdowns.get(dom)?.();this.dropdowns.delete(dom);}
 ignoreEvent(){return !this.snapshot.disabled;}
}

class DocumentMediaWidget extends WidgetType {
 readonly kind:string;readonly url:string;readonly label:string;
 constructor(kind:string,url:string,label:string){super();this.kind=kind;this.url=url;this.label=label;}
 eq(other:DocumentMediaWidget){return this.kind===other.kind&&this.url===other.url&&this.label===other.label;}
 toDOM(){
  const wrapper=document.createElement('span');wrapper.className='document-response-media';
  wrapper.style.cssText='display:inline-flex;vertical-align:middle;max-width:100%;flex-direction:column;gap:4px';
  const open=document.createElement('a');open.href=this.url;open.target='_blank';open.rel='noopener noreferrer';open.textContent='Open '+this.kind;open.style.color='inherit';
  if(this.kind==='image'){
   const image=document.createElement('img');image.alt=this.label;image.loading='lazy';image.referrerPolicy='no-referrer';image.style.cssText='max-width:100%;max-height:60vh;object-fit:contain;cursor:zoom-in';image.src=this.url;
   const link=document.createElement('a');link.href=this.url;link.target='_blank';link.rel='noopener noreferrer';link.append(image);wrapper.append(link);
  }else{
   const media=document.createElement(this.kind==='audio'?'audio':'video');media.controls=true;media.preload='none';media.style.maxWidth='100%';media.setAttribute('aria-label',this.label);media.src=this.url;wrapper.append(media);
  }
  wrapper.append(open);return wrapper;
 }
 ignoreEvent(){return true;}
}

class ChatRoleWidget extends WidgetType {
  readonly role:string;
  constructor(role:string){super();this.role=role;}
  eq(other:ChatRoleWidget){return this.role===other.role;}
  toDOM(){
    const span=document.createElement('span');span.className='document-chat-role';span.setAttribute('aria-label',this.role);span.title=this.role;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox',this.role==='ChatGPT'?'0 0 32 32':'0 0 24 24');svg.setAttribute('aria-hidden','true');
    const paths=this.role==='You'?['M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8','M4 21a8 8 0 0 1 16 0']:this.role==='Builder'?[builderIconPath]:Array(6).fill('M16 5.5 C9 1 3 8 7 14 L16 19 L21 16');
    paths.forEach((d,i)=>{const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',d);if(this.role==='ChatGPT')path.setAttribute('transform','rotate('+(i*60)+' 16 16)');svg.append(path);});
    span.append(svg);return span;
  }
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
  let cache=new Map<number,{from:number;to:number;html?:string}>();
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
  const scan=(state:import('@codemirror/state').EditorState,from=0,to=state.doc.length)=>{
    syntaxTree(state).iterate({from,to,enter:node=>{
      if(node.name!=='Table'||node.to<=node.from)return;
      for(const [key,entry] of cache)if(key!==node.from&&entry.from<node.to&&node.from<entry.to)cache.delete(key);
      const cached=cache.get(node.from);
      if(cached?.to===node.to){
        if(cached.html===undefined&&!editing(state,node.from,node.to))cached.html=render(state,node.from,node.to);
        return false;
      }
      const entry:{from:number;to:number;html?:string}={from:node.from,to:node.to};
      if(!editing(state,node.from,node.to))entry.html=render(state,node.from,node.to);
      cache.set(node.from,entry);
      return false;
    }});
  };
  const renderMissing=(state:import('@codemirror/state').EditorState)=>{
    for(const entry of cache.values())if(entry.html===undefined&&!editing(state,entry.from,entry.to))entry.html=render(state,entry.from,entry.to);
  };
  const decorations=(state:import('@codemirror/state').EditorState)=>{
    const ranges:import('@codemirror/state').Range<Decoration>[]=[];
    for(const entry of cache.values())if(entry.html!==undefined&&!editing(state,entry.from,entry.to))
      ranges.push(Decoration.replace({widget:new TableWidget(entry.from,entry.html),block:true}).range(entry.from,entry.to));
    return Decoration.set(ranges,true);
  };
  const field=StateField.define<DecorationSet>({
    create(state){
      scan(state);renderMissing(state);return decorations(state);
    },
    update(value,tr){
      const refresh=tr.effects.some(effect=>effect.is(refreshDocumentGlyphs)),syntaxChanged=syntaxTree(tr.startState)!==syntaxTree(tr.state);
      if(refresh){
        world=undefined;nodes.clear();assets.clear();cache.clear();scan(tr.state);
      }else if(tr.docChanged){
        const next=new Map<number,{from:number;to:number;html?:string}>();
        for(const entry of cache.values()){
          if(tr.changes.touchesRange(entry.from,entry.to))continue;
          const from=tr.changes.mapPos(entry.from,1),to=tr.changes.mapPos(entry.to,-1);
          if(to>=from)next.set(from,{...entry,from,to});
        }
        cache=next;
        tr.changes.iterChangedRanges((_fromA,_toA,fromB,toB)=>{
          const doc=tr.state.doc,start=doc.lineAt(Math.min(fromB,doc.length)),end=doc.lineAt(Math.min(toB,doc.length));
          const scanFrom=start.number>1?doc.line(start.number-1).from:start.from;
          scan(tr.state,scanFrom,Math.min(doc.length,end.to+2));
        });
      }else if(syntaxChanged)scan(tr.state);
      if(refresh||tr.docChanged||tr.selection!==tr.startState.selection||syntaxChanged){renderMissing(tr.state);return decorations(tr.state);}
      return value;
    }
  });
  return [field,EditorView.decorations.from(field)];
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
      if(!anchor||!this.view.dom.contains(anchor)||anchor.dataset.fileAction!=='true'||event.button!==0||event.altKey||event.shiftKey)return;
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
      if (update.transactions.some(tr=>tr.effects.some(effect=>effect.is(refreshDocumentGlyphs))) || update.docChanged || update.selectionSet || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.decorations = this.build(update.view);
    }
    build(view: EditorView) {
      const world=read();if(world!==this.world){this.world=undefined;this.nodes.clear();this.assets.clear();}
      let glyphs:ReturnType<typeof createGlyphPresentation>|undefined;
      const allGlyphs=view.state.field(glyphField),tree=syntaxTree(view.state),selectedLines=view.state.selection.ranges.map(r=>({from:view.state.doc.lineAt(r.from).from,to:view.state.doc.lineAt(r.to).to}));
      const ranges: import('@codemirror/state').Range<Decoration>[] = [];
      const linksSeen=new Set<number>();
      for (const visible of view.visibleRanges) {
        const roleLines:{from:number;to:number}[]=[];
        const doc=view.state.doc;
        for(let n=doc.lineAt(visible.from).number;n<=doc.lineAt(visible.to).number;n++){
          const line=doc.line(n),match=/^\*\*(You|ChatGPT|Builder)\*\*[ \t]*$/.exec(line.text);
          if(match){roleLines.push(line);ranges.push(Decoration.replace({widget:new ChatRoleWidget(match[1])}).range(line.from,line.to));}
          if(!line.text&&n>1&&/^\*\*(You|ChatGPT|Builder)\*\*[ \t]*$/.test(doc.line(n-1).text))ranges.push(Decoration.line({class:'document-chat-role-gap'}).range(line.from));
        }
        const renderedTables:{from:number;to:number}[]=[];
        tree.iterate({from:visible.from,to:visible.to,enter:node=>{
          if(node.name!=='Table'||node.to<=node.from)return;
          const editing=view.state.selection.ranges.some(range=>range.empty?range.head>node.from&&range.head<node.to:range.from<node.to&&range.to>node.from);
          if(!editing)renderedTables.push({from:node.from,to:node.to});
          return false;
        }});
        tree.iterate({ from: visible.from, to: visible.to, enter: node => {
          if(renderedTables.some(table=>node.from>=table.from&&node.to<=table.to))return false;
          if(node.name==='Image'){
            const url=node.node.getChild('URL'),title=node.node.getChild('LinkTitle');
            const kind=title?doc.sliceString(title.from+1,title.to-1).match(/^omnium-media:(image|audio|video)$/)?.[1]:'image';
            const editing=view.state.selection.ranges.some(range=>range.from<node.to&&range.to>node.from);
            if(url&&kind&&!editing){
              try{
                const parsed=new URL(doc.sliceString(url.from,url.to).replace(/^<|>$/g,''));
                if(parsed.protocol==='https:'){
                  const marks=node.node.getChildren('LinkMark');
                  const label=marks.length>=2?doc.sliceString(marks[0].to,marks[1].from):kind;
                  ranges.push(Decoration.replace({widget:new DocumentMediaWidget(kind,parsed.href,label)}).range(node.from,node.to));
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
                  const label=doc.sliceString(link.from,link.to).replace(/\\([\\\[\]*_~])/g,'$1');
                  ranges.push(Decoration.replace({widget:new DocumentFileWidget(link.file,label,link.attributes)}).range(node.from,node.to));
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
          if(roleLines.some(line=>node.from>=line.from&&node.to<=line.to)||!formattingMarker.test(node.name)||node.to<=node.from)return;
          const active=selectedLines.some(r=>r.from<=node.to&&r.to>=node.from);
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
          if(renderedTables.some(table=>glyph.at>=table.from&&glyph.at<table.to))continue;
          if(this.world!==world){this.world=world;this.nodes=new Map(world.nodes.map(node=>[JSON.stringify(node.origin),node]));this.assets=new Map((world.assets??[]).map(asset=>[asset.id,asset]));}
          glyphs??=createGlyphPresentation(world);
          const node=this.nodes.get(glyph.part.glyph),asset=(node&&glyphs(node)?.asset)??(node?.visual?.assetId?this.assets.get(node.visual.assetId):undefined);
          ranges.push(Decoration.replace({ widget: new GlyphWidget(glyph.part,node,asset,glyphs) }).range(glyph.at,glyph.at+1));
        }
      }
      return Decoration.set(ranges, true);
    }
  }, { decorations: value => value.decorations })];
}
