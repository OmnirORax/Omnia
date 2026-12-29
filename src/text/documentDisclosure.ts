import {StateEffect, StateField} from '@codemirror/state';
import {Decoration, EditorView, WidgetType, type DecorationSet} from '@codemirror/view';

// The active Builder transcript supplies the position; never infer a native
// ChatGPT control from reply text or arbitrary page buttons.
export const builderDisclosurePosition = StateEffect.define<number|null>();

class DisclosureWidget extends WidgetType {
  constructor(private readonly toggle:()=>void){super();}
  eq(other:DisclosureWidget){return this.toggle===other.toggle;}
  toDOM() {
    const arrow = document.createElement('button');
    arrow.type = 'button';
    arrow.className = 'document-inline-disclosure-toggle';
    arrow.textContent = '›';
    arrow.setAttribute('aria-label', 'Toggle Builder progress log');
    arrow.style.cssText = 'display:inline-block;margin-inline-start:.25em;padding:0 .2em;color:inherit;font:inherit;background:none;border:0;cursor:pointer';
    arrow.addEventListener('mousedown',event=>event.preventDefault());
    arrow.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();this.toggle();});
    return arrow;
  }
}
export function documentDisclosure(toggle:()=>void){
  return StateField.define<DecorationSet>({
    create:()=>Decoration.none,
    update(value,tr){
      if(tr.docChanged)value=value.map(tr.changes);
      for(const effect of tr.effects)if(effect.is(builderDisclosurePosition)){
        const position=effect.value;
        value=position===null||position<0||position>tr.newDoc.length?Decoration.none:Decoration.set([
          Decoration.widget({widget:new DisclosureWidget(toggle),side:-1}).range(position)
        ]);
      }
      return value;
    },
    provide:field=>EditorView.decorations.from(field)
  });
}
