import {createDocumentPixelPainter} from './imagePixelPresentation.ts';
import {createDocumentGpuGlow} from './documentGpuGlow.ts';
import {observeDocumentTextCenter} from './documentTextCenter.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import {StateEffect} from '@codemirror/state';
import {Decoration,EditorView,ViewPlugin,type ViewUpdate,type DecorationSet} from '@codemirror/view';
import {glyphField,glyphIndexAt} from './source.ts';
export const setDocumentInkTypography=StateEffect.define<string>();
export const setDocumentPalette=StateEffect.define<TextPalette|undefined>();
export const showDocumentPalette=StateEffect.define<boolean>();
export const useDocumentGpuGlow=StateEffect.define<'field'|undefined>();
const emojiPattern=(()=>{try{return new RegExp('\\p{RGI_Emoji}','gv');}catch{return /(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?(?:[\u{E0020}-\u{E007E}]+\u{E007F})?(?:\u200D\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?)*)/gu;}})();
const gradientMark=Decoration.mark({class:'cm-image-palette'}),emojiMark=Decoration.mark({class:'cm-native-emoji'});
export const documentPalette=ViewPlugin.fromClass(class{
 enabled=false;palette:TextPalette|undefined;pixels=createDocumentPixelPainter();queued=false;closed=false;typography='';decorations:DecorationSet=Decoration.none;
 center:ReturnType<typeof observeDocumentTextCenter>;gpuGlow:ReturnType<typeof createDocumentGpuGlow>|undefined;
 fontSet:FontFaceSet|undefined;onFont=()=>{};
 constructor(view:EditorView){
  this.center=observeDocumentTextCenter(view);
  this.fontSet=typeof document==='undefined'?undefined:document.fonts;
  this.onFont=()=>{this.gpuGlow?.invalidateMask();this.measure(view);this.center.refresh();};
  this.fontSet?.addEventListener('loadingdone',this.onFont);
 }
 measure(view:EditorView){
  if(this.closed||!this.enabled||!this.palette||this.queued||typeof view.requestMeasure!=='function')return;
  this.queued=true;
  this.pixels.watch(view,()=>{if(!this.queued)this.gpuGlow?.requestPosition();});
  view.requestMeasure({key:this,read:view=>{
   if(this.closed)return;const layout=this.pixels.read(view);return this.gpuGlow?.read(layout);
  },write:measured=>{this.queued=false;if(!this.closed&&this.enabled)this.gpuGlow?.update(measured);}});
 }
 update(update:ViewUpdate){
  let changed=false,paintChanged=false,maskChanged=false;
  for(const tr of update.transactions)for(const effect of tr.effects){
   if(effect.is(setDocumentInkTypography)&&this.typography!==effect.value){this.typography=effect.value;paintChanged=maskChanged=true;}
   if(effect.is(setDocumentPalette)){this.palette=effect.value;paintChanged=true;}
   if(effect.is(showDocumentPalette)){this.enabled=effect.value;changed=true;}
   if(effect.is(useDocumentGpuGlow)){
    const host=update.view.dom.parentElement;
    if(effect.value&&host){
     if(this.gpuGlow)this.gpuGlow.requestPosition();
     else{this.gpuGlow=createDocumentGpuGlow(update.view,host,()=>this.measure(update.view),()=>true);paintChanged=maskChanged=true;}
    }else{this.gpuGlow?.dispose();this.gpuGlow=undefined;}
   }
  }
  if(changed||update.docChanged||update.viewportChanged)this.decorations=this.build(update.view);
  if(!this.enabled)this.pixels.clear();
  const redraw=changed||update.docChanged||update.viewportChanged||update.geometryChanged||update.selectionSet||update.focusChanged;
  if(paintChanged||redraw)this.center.refresh();
  if(this.enabled&&(paintChanged||redraw)){
   if(!redraw&&!maskChanged)this.gpuGlow?.requestPosition();else this.measure(update.view);
  }
 }
 docViewUpdate(view:EditorView){if(this.gpuGlow)this.measure(view);}
 destroy(){this.closed=true;this.gpuGlow?.dispose();this.center.dispose();this.pixels.clear();this.fontSet?.removeEventListener('loadingdone',this.onFont);}
 build(view:EditorView){if(!this.enabled)return Decoration.none;const ranges:ReturnType<typeof gradientMark.range>[]=[],glyphs=view.state.field(glyphField);
  const gradient=(from:number,to:number)=>{ranges.push(gradientMark.range(from,to));};
  const textRun=(from:number,to:number)=>{let start=from;for(const match of view.state.sliceDoc(from,to).matchAll(emojiPattern)){const at=from+match.index;if(start<at)gradient(start,at);start=at+match[0].length;ranges.push(emojiMark.range(at,start));}if(start<to)gradient(start,to);};
  for(const visible of view.visibleRanges){let at=visible.from;while(at<visible.to){const line=view.state.doc.lineAt(at),end=Math.min(line.to,visible.to);let start=at;for(let i=glyphIndexAt(glyphs,at);i<glyphs.length&&glyphs[i].at<end;i++){if(glyphs[i].at>start)textRun(start,glyphs[i].at);start=glyphs[i].at+1;}if(start<end)textRun(start,end);at=line.to+1;}}
  return Decoration.set(ranges,true);
 }
},{decorations:plugin=>plugin.decorations});
export {createPalettePaint as createDocumentPalettePaint} from '../ui/palettePaint.ts';
