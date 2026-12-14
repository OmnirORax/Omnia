import {StateEffect,StateField} from '@codemirror/state';
import {createGlyphPresentation} from '../omnic/presentation.ts';
export const refreshDocumentGlyphs=StateEffect.define<void>();
const formattingMarker=/^(EmphasisMark|StrikethroughMark|HeaderMark|CodeMark)$/;
const escapeHTML=(text:string)=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { fromSource,glyphField,glyphIndexAt,sliceSource } from './source.ts';
import { markdownHTML } from './markdown.ts';
import type { TextPart } from './model.ts';
import type { World,Structure } from '../core/model.ts';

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
    wrapper.addEventListener('mousedown',event=>{
      if(event.button!==0)return;
      const cell=event.target instanceof Element?event.target.closest<HTMLElement>('[data-node-md-from]'):null;
      const position=this.from+Number(cell?.dataset.nodeMdFrom??0);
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
  const editing=(state:import('@codemirror/state').EditorState,from:number,to:number)=>state.selection.ranges.some(range=>range.empty?range.head>from&&range.head<to:range.from<to&&range.to>from);
  const render=(state:import('@codemirror/state').EditorState,from:number,to:number)=>{
    const value=fromSource(sliceSource(state,from,to));let glyphs:ReturnType<typeof createGlyphPresentation>|undefined;
    return markdownHTML(value,part=>{
      const node=nodes.get(part.glyph);glyphs??=createGlyphPresentation(world!);
      const asset=(node&&glyphs(node)?.asset)??(node?.visual?.assetId?assets.get(node.visual.assetId):undefined);
      const label=node?.label||'Glyph',body=asset?.kind==='image'?'<img src="'+escapeHTML(asset.dataUrl)+'" alt="'+escapeHTML(label)+'">':escapeHTML(node?.visual?.character||node?.label||'•');
      const word=part.word===null?' data-node-detached="true"':part.word!==undefined?' data-node-word="'+escapeHTML(part.word)+'"':'';
      return '<span class="document-glyph" data-node-glyph="'+escapeHTML(part.glyph)+'"'+word+' aria-label="'+escapeHTML(label)+'">'+body+'</span>';
    });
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
  return StateField.define<DecorationSet>({
    create(state){
      world=read();nodes=new Map(world.nodes.map(node=>[JSON.stringify(node.origin),node]));assets=new Map((world.assets??[]).map(asset=>[asset.id,asset]));
      scan(state);renderMissing(state);return decorations(state);
    },
    update(value,tr){
      const currentWorld=read(),refresh=tr.effects.some(effect=>effect.is(refreshDocumentGlyphs)),worldChanged=currentWorld!==world||refresh;
      if(worldChanged){
        world=currentWorld;nodes=new Map(world.nodes.map(node=>[JSON.stringify(node.origin),node]));assets=new Map((world.assets??[]).map(asset=>[asset.id,asset]));
        cache.clear();scan(tr.state);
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
      }
      if(worldChanged||tr.docChanged||tr.selectionSet){renderMissing(tr.state);return decorations(tr.state);}
      return value;
    }
  }).provide(field=>EditorView.decorations.from(field));
}
export function documentPresentation(read: () => World) {
  return ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    world:World|undefined;nodes=new Map<string,Structure>();assets=new Map<string,import('../graph/assets.ts').VisualAsset>();
    constructor(view: EditorView) { this.decorations = this.build(view); }
    update(update: import('@codemirror/view').ViewUpdate) {
      if(update.docChanged){
        const next=new Map<number,{from:number;to:number;html:string}>();
        for(const entry of this.tableCache.values()){
          if(update.changes.touchesRange(entry.from,entry.to))continue;
          const from=update.changes.mapPos(entry.from,1),to=update.changes.mapPos(entry.to,-1);
          if(to>=from)next.set(from,{...entry,from,to});
        }
        this.tableCache=next;
      }
      if (update.transactions.some(tr=>tr.effects.some(effect=>effect.is(refreshDocumentGlyphs))) || update.docChanged || update.selectionSet || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.decorations = this.build(update.view);
    }
    build(view: EditorView) {
      const world=read();if(world!==this.world){this.world=undefined;this.nodes.clear();this.assets.clear();}
      let glyphs:ReturnType<typeof createGlyphPresentation>|undefined;
      const allGlyphs=view.state.field(glyphField),tree=syntaxTree(view.state),selectedLines=view.state.selection.ranges.map(r=>({from:view.state.doc.lineAt(r.from).from,to:view.state.doc.lineAt(r.to).to}));
      const ranges: import('@codemirror/state').Range<Decoration>[] = [],renderedTables:{from:number;to:number}[]=[];
      for (const visible of view.visibleRanges) {
        tree.iterate({from:visible.from,to:visible.to,enter:node=>{
          if(node.name!=='Table'||node.to<=node.from)return;
          const editing=view.state.selection.ranges.some(range=>range.empty?range.head>node.from&&range.head<node.to:range.from<node.to&&range.to>node.from);
          if(!editing)renderedTables.push({from:node.from,to:node.to});
          return false;
        }});
        tree.iterate({from:visible.from,to:visible.to,enter:node=>{
          if(!formattingMarker.test(node.name)||node.to<=node.from||renderedTables.some(table=>node.from>=table.from&&node.to<=table.to))return;
          const active=selectedLines.some(r=>r.from<=node.to&&r.to>=node.from);
          if(!active){
            let to=node.to;
            if(node.name==='HeaderMark'&&node.from===view.state.doc.lineAt(node.from).from){
              const line=view.state.doc.lineAt(node.from);
              to+=/^[ \t]*/.exec(view.state.sliceDoc(to,line.to))![0].length;
            }
            ranges.push(Decoration.replace({}).range(node.from,to));
          }
        }});
        for(let i=glyphIndexAt(allGlyphs,visible.from);i<allGlyphs.length&&allGlyphs[i].at<visible.to;i++){
          const glyph=allGlyphs[i];
          if(renderedTables.some(table=>glyph.at>=table.from&&glyph.at<table.to))continue;
          if(this.world!==world){this.world=world;this.nodes=new Map(world.nodes.map(node=>[JSON.stringify(node.origin),node]));this.assets=new Map((world.assets??[]).map(asset=>[asset.id,asset]));}
          glyphs??=createGlyphPresentation(world);
          const node=this.nodes.get(glyph.part.glyph),asset=(node&&glyphs(node)?.asset)??(node?.visual?.assetId?this.assets.get(node.visual.assetId):undefined);
          ranges.push(Decoration.replace({widget:new GlyphWidget(glyph.part,node,asset,glyphs)}).range(glyph.at,glyph.at+1));
        }
      }
      return Decoration.set(ranges,true);
    }

    }
  }, { decorations: value => value.decorations });
}
