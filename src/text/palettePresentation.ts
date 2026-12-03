import {createIdleTextWork} from './idleTextWork.ts';
import {createDocumentPixelPainter} from './imagePixelPresentation.ts';
import {documentPixelGlowBatches,noPixelGlowBatches,paintDocumentPixelGlowBatches} from './documentPixelGlow.ts';
import {createDocumentGpuGlow} from './documentGpuGlow.ts';
import {observeDocumentTextCenter} from './documentTextCenter.ts';
import {createDocumentFieldPainter} from './fieldPresentation.ts';
import {isImageField} from '../properties/focusPalette.ts';
import {createStartEndPainter} from './startEndProgression.ts';
import {createInkTextPainter,readInkRows} from './inkProgression.ts';
import type {GpuPixelGlowMode,TextPalette} from '../properties/textPalette.ts';
import {StateEffect} from '@codemirror/state';
import {Decoration,EditorView,ViewPlugin,type ViewUpdate,type DecorationSet} from '@codemirror/view';
import {glyphField,glyphIndexAt} from './source.ts';
const usesPixelCoordinates=(p?:TextPalette)=>p?.distribution==='pixels';
const setFieldCuts=StateEffect.define<readonly number[]>();
function remapPixelCuts(cuts:readonly number[],update:ViewUpdate){
 const touched:{from:number;to:number}[]=[];
 update.changes.iterChangedRanges((from,to)=>touched.push({
  from:update.startState.doc.lineAt(from).from,to:update.startState.doc.lineAt(to).to,
 }));
 const mapped:number[]=[];
 let range=0;
 for(const cut of cuts){
  while(range<touched.length&&touched[range].to<cut)range++;
  if(range===touched.length||cut<touched[range].from)mapped.push(update.changes.mapPos(cut));
 }
 return mapped;
}
export const setDocumentInkTypography=StateEffect.define<string>();
export const setDocumentPalette=StateEffect.define<TextPalette|undefined>();
export const showDocumentPalette=StateEffect.define<boolean>();
export const batchDocumentPixelGlow=StateEffect.define<boolean>();
export const useDocumentGpuGlow=StateEffect.define<GpuPixelGlowMode|undefined>();
/** Only visible text runs are decorated; glyph widgets and native emoji keep their own paint. */
const emojiPattern=(()=>{try{return new RegExp('\\p{RGI_Emoji}','gv');}catch{return /(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?(?:[\u{E0020}-\u{E007E}]+\u{E007F})?(?:\u200D\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?)*)/gu;}})();
const gradientMark=Decoration.mark({class:'cm-image-palette'}),emojiMark=Decoration.mark({class:'cm-native-emoji'});
export const documentPalette=ViewPlugin.fromClass(class{
 enabled=false;palette:TextPalette|undefined;ink=createInkTextPainter();stream=createStartEndPainter();field=createDocumentFieldPainter();pixels=createDocumentPixelPainter();cuts:readonly number[]=[];queued=false;closed=false;dirty=true;typography='';rows:ReturnType<typeof readInkRows>=[];fontSet:FontFaceSet|undefined;onFont=()=>{};decorations:DecorationSet=Decoration.none;
 center:ReturnType<typeof observeDocumentTextCenter>;
 pixelWork:ReturnType<typeof createIdleTextWork>;
 batchGlow=false;
 glowBatches=noPixelGlowBatches;
 gpuGlow:ReturnType<typeof createDocumentGpuGlow>|undefined;
 private editingPixels=false;
 private scrollingPixels=false;
 private deferPixelScroll=()=>{
  if(this.gpuGlow?.mode==='field'||this.palette?.pixelWaitForIdle===false)return false;
  this.scrollingPixels=true;
  this.gpuGlow?.suspend();
  this.pixelWork.request();
  return true;
 };
 constructor(view:EditorView){
  this.center=observeDocumentTextCenter(view);
  this.pixelWork=createIdleTextWork(()=>{
   this.editingPixels=false;
   this.scrollingPixels=false;
   this.measure(view,true,true);
  });
  this.fontSet=typeof document==='undefined'?undefined:document.fonts;
  this.onFont=()=>{this.ink.invalidate();this.stream.invalidate();this.field.invalidate();this.gpuGlow?.invalidateMask();this.measure(view,true);this.center.refresh();};
  this.fontSet?.addEventListener('loadingdone',this.onFont);
 }
 measure(view:EditorView,rebuild:boolean,refinePixels=false){this.dirty ||= rebuild;const progression=this.palette?.progression;if(this.closed||!usesPixelCoordinates(this.palette)&&!isImageField(this.palette)&&!['ink-serpentine','start-end'].includes(progression??'')||!this.enabled||this.queued||typeof view.requestMeasure!=='function')return;this.queued=true;
  if(usesPixelCoordinates(this.palette)){
   this.pixels.watch(view,this.deferPixelScroll,()=>{if(!this.queued)this.gpuGlow?.requestPosition();},this.gpuGlow?.mode==='field');
   view.requestMeasure({key:this,read:view=>{
    if(this.closed||this.scrollingPixels)return;
    const field=this.gpuGlow?.mode==='field';
    const splitWrapped=!field&&(refinePixels||this.palette?.pixelWaitForIdle===false);
    const layout=this.pixels.read(view,splitWrapped,field);
    return {layout,splitWrapped,field,glow:this.gpuGlow?.read(layout)};
   },write:measured=>{
    this.queued=false;
    if(this.closed||!this.enabled||!measured)return;
    if(!usesPixelCoordinates(this.palette)){this.measure(view,true);return;}
    const {layout,splitWrapped,field,glow}=measured;
    if(this.gpuGlow?.mode!=='field')this.pixels.render(view,layout);
    this.gpuGlow?.update(glow);
    if(this.batchGlow)paintDocumentPixelGlowBatches(view.contentDOM);
    if(field)return;
    if(layout.wrapped&&!splitWrapped&&this.palette?.pixelWaitForIdle!==false)this.pixelWork.request();
    if(!layout.cuts.length)return;
    const cuts=[...new Set([...this.cuts,...layout.cuts])].sort((a,b)=>a-b);
    if(cuts.length!==this.cuts.length){
     const doc=view.state.doc;
     queueMicrotask(()=>{if(this.closed||!this.enabled)return;if(doc===view.state.doc&&usesPixelCoordinates(this.palette)&&this.gpuGlow?.mode!=='field')view.dispatch({effects:setFieldCuts.of(cuts)});else this.measure(view,true);});
    }
   }});
   return;
  }
  if(isImageField(this.palette)){view.requestMeasure({key:this,read:view=>this.closed?[]:this.field.read(view),write:slices=>{this.queued=false;if(this.closed||!this.enabled)return;if(!isImageField(this.palette)){this.measure(view,true);return;}const cuts=[...new Set(slices.flatMap(s=>[s.from,s.to]))].sort((a,b)=>a-b);if(JSON.stringify(cuts)!==JSON.stringify(this.cuts)){const doc=view.state.doc;queueMicrotask(()=>{if(this.closed||!this.enabled)return;if(doc===view.state.doc&&isImageField(this.palette))view.dispatch({effects:setFieldCuts.of(cuts)});else this.measure(view,true);});return;}this.ink.clear();this.stream.clear();this.field.render(slices,this.palette!);}});return;}
  if(progression==='start-end'){view.requestMeasure({key:this,read:view=>this.closed?undefined:this.stream.read(view),write:data=>{this.queued=false;if(data&&!this.closed&&this.palette?.progression==='start-end'&&!isImageField(this.palette)){this.field.clear();this.ink.clear();this.stream.render(data,this.palette);}else if(!this.closed)this.measure(view,true);}});return;}
  view.requestMeasure({key:this,read:view=>{if(this.closed)return [];if(this.dirty){this.rows=readInkRows(view.dom);this.dirty=false;}return this.rows;},write:rows=>{this.queued=false;if(!this.closed&&this.palette?.progression==='ink-serpentine'&&!isImageField(this.palette)){this.field.clear();this.stream.clear();this.ink.render(rows,this.palette);}else if(!this.closed)this.measure(view,true);}});}

 update(update:ViewUpdate){let changed=false,paintChanged=false,maskChanged=false;if(update.docChanged)this.cuts=usesPixelCoordinates(this.palette)&&this.cuts.length?remapPixelCuts(this.cuts,update):[];for(const tr of update.transactions)for(const effect of tr.effects)if(effect.is(setFieldCuts)){this.cuts=effect.value;changed=true;}for(const tr of update.transactions)for(const effect of tr.effects)if(effect.is(setDocumentInkTypography)&&this.typography!==effect.value){this.typography=effect.value;this.dirty=true;paintChanged=maskChanged=true;}for(const tr of update.transactions)for(const effect of tr.effects)if(effect.is(setDocumentPalette)){if(isImageField(this.palette)!==isImageField(effect.value))changed=true;if(usesPixelCoordinates(this.palette)!==usesPixelCoordinates(effect.value)){changed=true;this.cuts=[];}this.palette=effect.value;paintChanged=true;}for(const tr of update.transactions)for(const effect of tr.effects)if(effect.is(showDocumentPalette)){this.enabled=effect.value;changed=true;}
  let batchChanged=false;
  for(const tr of update.transactions)for(const effect of tr.effects)if(effect.is(batchDocumentPixelGlow)){
   this.batchGlow=effect.value;
   batchChanged=true;
  }
  if(batchChanged||this.batchGlow&&(update.docChanged||update.viewportChanged))
   this.glowBatches=this.batchGlow?documentPixelGlowBatches(update.view):noPixelGlowBatches;
  for(const tr of update.transactions)for(const effect of tr.effects)if(effect.is(useDocumentGpuGlow)){
   const view=update.view,host=view.dom.parentElement;
   const field=this.gpuGlow?.mode==='field',nextField=!!host&&effect.value==='field';
   if(field!==nextField){this.pixels.clear();this.cuts=[];changed=true;}
   if(effect.value&&host){
    if(this.gpuGlow?.mode===effect.value)this.gpuGlow.requestPosition();
    else{
     this.gpuGlow?.dispose();
     this.gpuGlow=createDocumentGpuGlow(effect.value,view,host,()=>this.measure(view,false),()=>!this.scrollingPixels&&!this.editingPixels);
     paintChanged=maskChanged=true;
    }
   }else{
    if(field)paintChanged=true;
    this.gpuGlow?.dispose();
    this.gpuGlow=undefined;
   }
  }
  if(changed||update.docChanged||update.viewportChanged)this.decorations=this.build(update.view);
  const pixels=this.enabled&&usesPixelCoordinates(this.palette);
  const waitForPixels=pixels&&this.palette?.pixelWaitForIdle!==false;
  if(!waitForPixels){this.editingPixels=this.scrollingPixels=false;this.pixelWork.cancel();}
  if(!pixels)this.pixels.clear();
  if(usesPixelCoordinates(this.palette)){this.field.clear();this.ink.clear();this.stream.clear();}
  // Selection-dependent formatting can replace spans without changing document geometry.
  // Rebind the painters to the mounted DOM after that redraw; keep their raster caches.
  const redraw=changed||update.docChanged||update.viewportChanged||update.geometryChanged||update.selectionSet||update.focusChanged;
  if(paintChanged||redraw)this.center.refresh();
  if(pixels){
   if(waitForPixels&&update.docChanged){
    this.editingPixels=true;
    this.gpuGlow?.suspend();
    this.pixelWork.request();
   }else if(!this.scrollingPixels&&(paintChanged||redraw)&&(!this.editingPixels||update.viewportMoved||update.selectionSet||update.focusChanged)){
    // Clicks can position existing rows without splitting wrapped spans.
    if(this.gpuGlow?.mode==='field'&&!redraw&&!maskChanged)this.gpuGlow.requestPosition();
    else this.measure(update.view,!!redraw);
   }
  }else if(this.enabled&&(isImageField(this.palette)||['ink-serpentine','start-end'].includes(this.palette?.progression??''))){
   if(paintChanged||redraw)this.measure(update.view,!!redraw);
  }
  else{this.field.clear();this.ink.clear();this.stream.clear();this.rows=[];this.dirty=true;}
 }
 docViewUpdate(view:EditorView){if(this.batchGlow||this.gpuGlow&&!this.scrollingPixels&&!this.editingPixels)this.measure(view,false);}
 destroy(){this.closed=true;this.gpuGlow?.dispose();this.pixelWork.dispose();this.center.dispose();this.pixels.clear();this.field.clear();this.ink.clear();this.stream.clear();this.rows=[];this.fontSet?.removeEventListener('loadingdone',this.onFont);}
 build(view:EditorView){if(!this.enabled)return Decoration.none;const ranges:ReturnType<typeof gradientMark.range>[]=[],glyphs=view.state.field(glyphField);
  const gradient=(from:number,to:number)=>{
   if(this.gpuGlow?.mode==='field'||!isImageField(this.palette)&&!usesPixelCoordinates(this.palette)){ranges.push(gradientMark.range(from,to));return;}
   const cuts=this.cuts;
   let low=0,high=cuts.length;
   while(low<high){
    const mid=(low+high)>>>1;
    if(cuts[mid]<=from)low=mid+1;else high=mid;
   }
   let at=from;
   for(let index=low;index<cuts.length&&cuts[index]<to;index++){
    ranges.push(Decoration.mark({class:'cm-image-palette',attributes:{'data-field-fragment':String(at)}}).range(at,cuts[index]));
    at=cuts[index];
   }
   if(at<to)ranges.push(Decoration.mark({class:'cm-image-palette',attributes:{'data-field-fragment':String(at)}}).range(at,to));
  };
  const textRun=(from:number,to:number)=>{let start=from;for(const match of view.state.sliceDoc(from,to).matchAll(emojiPattern)){const at=from+match.index;if(start<at)gradient(start,at);start=at+match[0].length;ranges.push(emojiMark.range(at,start));}if(start<to)gradient(start,to);};
  for(const visible of view.visibleRanges){let at=visible.from;while(at<visible.to){const line=view.state.doc.lineAt(at),end=Math.min(line.to,visible.to);let start=at;for(let i=glyphIndexAt(glyphs,at);i<glyphs.length&&glyphs[i].at<end;i++){if(glyphs[i].at>start)textRun(start,glyphs[i].at);start=glyphs[i].at+1;}if(start<end)textRun(start,end);at=line.to+1;}}
  return Decoration.set(ranges,true);
 }
},{
 decorations:plugin=>plugin.decorations,
 provide:plugin=>EditorView.blockWrappers.of(view=>view.plugin(plugin)?.glowBatches??noPixelGlowBatches),
});

export {createPalettePaint as createDocumentPalettePaint} from '../ui/palettePaint.ts';
