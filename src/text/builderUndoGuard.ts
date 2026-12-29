import type {KeyBinding} from '@codemirror/view';

/** Consume document Undo/Redo while this editor's Builder response is generating. */
export function guardBuilderHistoryKeymap(bindings:readonly KeyBinding[],isGenerating:()=>boolean):KeyBinding[]{
  return bindings.map(binding=>({
    ...binding,
    ...(binding.run?{run:(view)=>isGenerating()?true:binding.run!(view)}:{}),
    ...(binding.shift?{shift:(view)=>isGenerating()?true:binding.shift!(view)}:{})
  }));
}
