import {StateEffect, StateField} from '@codemirror/state';
import {Decoration, EditorView, WidgetType} from '@codemirror/view';

export const setDocumentActivity = StateEffect.define<string|null>();

class ActivityWidget extends WidgetType {
  readonly message:string;
  constructor(message:string) { super(); this.message=message; }
  eq(other:ActivityWidget) { return this.message===other.message; }
  toDOM() {
    const label=document.createElement('span');
    label.className='document-builder-activity-label';
    label.textContent=this.message;
    label.setAttribute('aria-live','polite');
    label.style.cssText='display:inline-block;opacity:.7;font:inherit;font-style:italic;user-select:none;pointer-events:none';
    return label;
  }
}

type ActivityState={message:string|null;position:number|null;decorations:ReturnType<typeof Decoration.set>};
const empty=()=>Decoration.set([]);

export const documentActivity=StateField.define<ActivityState>({
  create:()=>({message:null,position:null,decorations:empty()}),
  update(value,transaction){
    let {message,position}=value;
    if(transaction.docChanged&&position!==null)position=transaction.changes.mapPos(position,-1);
    for(const effect of transaction.effects){
      if(!effect.is(setDocumentActivity))continue;
      message=effect.value;
      if(message===null)position=null;
      else if(position===null)position=transaction.newDoc.length;
    }
    const decorations=message!==null&&position!==null
      ?Decoration.set([Decoration.widget({widget:new ActivityWidget(message),side:-1,block:true}).range(position)])
      :empty();
    return {message,position,decorations};
  },
  provide:field=>EditorView.decorations.from(field,value=>value.decorations),
});
