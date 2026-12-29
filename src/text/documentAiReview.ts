import {StateEffect,StateField,type Range} from '@codemirror/state';
import {Decoration,EditorView,WidgetType,type DecorationSet} from '@codemirror/view';

export type ReviewSpan={from:number;to:number;added:string};
export const setReviewSpans=StateEffect.define<readonly ReviewSpan[]>();
class ReviewMarker extends WidgetType {
 readonly value:string;
 constructor(value:string){super();this.value=value;}
 eq(other:ReviewMarker){return this.value===other.value;}
 get lineBreaks(){return this.value.split('\n').length-1;}
 toDOM(){const span=document.createElement('span');span.className='document-ai-review-marker';for(const part of this.value.split(/(🟥|🟩)/u)){if(!part)continue;if(part==='🟥'||part==='🟩'){const square=document.createElement('span');square.className='document-ai-review-square '+(part==='🟥'?'removed':'added');square.setAttribute('aria-label',part==='🟥'?'Removed':'Added');span.append(square);}else span.append(document.createTextNode(part));}return span;}
}
function decorations(spans:readonly ReviewSpan[],length:number){
 const ranges:Range<Decoration>[]=[];
 for(const span of spans){
  if(span.from<0||span.to<span.from||span.to>length)continue;
  if(span.from<span.to){
   ranges.push(Decoration.widget({widget:new ReviewMarker('🟥'),side:1}).range(span.from));
   ranges.push(Decoration.widget({widget:new ReviewMarker('🟥'),side:-1}).range(span.to));
  }
  if(span.added)ranges.push(Decoration.widget({widget:new ReviewMarker('🟩'+span.added+'🟩'),side:1}).range(span.to));
 }
 return Decoration.set(ranges,true);
}
/** Decorations never change the authored document or enter undo history.
 * A local/remote edit invalidates all markers before the session rechecks them. */
export const documentAiReview=StateField.define<DecorationSet>({
 create:()=>Decoration.none,
 update(value,tr){
  if(tr.docChanged)value=Decoration.none;
  for(const effect of tr.effects)if(effect.is(setReviewSpans))value=decorations(effect.value,tr.newDoc.length);
  return value;
 },
 provide:field=>EditorView.decorations.from(field)
});
