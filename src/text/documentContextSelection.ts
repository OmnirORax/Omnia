import {StateEffect,StateField,type Range} from '@codemirror/state';
import {Decoration,EditorView,type DecorationSet} from '@codemirror/view';
import type {ContextRange} from './connectedChat.ts';

export const setContextMarks=StateEffect.define<readonly ContextRange[]>();
export const documentContextSelection=StateField.define<DecorationSet>({
 create:()=>Decoration.none,
 update(value,tr){
  if(tr.docChanged)value=value.map(tr.changes);
  for(const effect of tr.effects)if(effect.is(setContextMarks)){
   const marks:Range<Decoration>[]=[];
   for(const {from,to} of effect.value)if(from>=0&&to>from&&to<=tr.newDoc.length)
    marks.push(Decoration.mark({class:'cm-ai-context-selection'}).range(from,to));
   value=Decoration.set(marks,true);
  }
  return value;
 },
 provide:field=>EditorView.decorations.from(field)
});
