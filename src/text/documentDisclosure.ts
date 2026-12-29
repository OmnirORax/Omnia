import {Decoration, EditorView, MatchDecorator, ViewPlugin, WidgetType, type DecorationSet} from '@codemirror/view';

// Placement-only milestone: match the rendered response-status line, not a document offset.
class DisclosureWidget extends WidgetType {
  toDOM() {
    const arrow = document.createElement('span');
    arrow.className = 'document-inline-disclosure-toggle';
    arrow.textContent = '›';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.style.cssText = 'display:inline-block;margin-inline-start:.25em;color:inherit;font:inherit';
    return arrow;
  }
}
const matcher = new MatchDecorator({
  regexp: /^\s*(?:\*\*)?(?:ChatGPT is responding|responding)(?:\.{3}|…)?(?:\*\*)?[^\S\n]*$/gi,
  decorate(add, _from, to) {
    add(to, to, Decoration.widget({widget: new DisclosureWidget(), side: 1}));
  },
});
export const documentDisclosure = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = matcher.createDeco(view); }
  update(update: import('@codemirror/view').ViewUpdate) {
    this.decorations = matcher.updateDeco(update, this.decorations);
  }
}, {decorations: value => value.decorations});
