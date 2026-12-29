import {StateEffect, StateField} from '@codemirror/state';
import {Decoration, EditorView, WidgetType} from '@codemirror/view';

const label = 'Disclosure test';
const sample = 'This is fixed sample content inside the document.';
export const disclosurePrefix = label + '\n' + sample + '\n';

const toggle = StateEffect.define<void>();
export const setDocumentDisclosureVisible = StateEffect.define<boolean>();

class DisclosureWidget extends WidgetType {
  constructor(readonly expanded: boolean) { super(); }

  eq(other: DisclosureWidget) { return this.expanded === other.expanded; }

  toDOM(view: EditorView) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = this.expanded ? '⌄' : '›';
    button.setAttribute('aria-label', 'Toggle disclosure test');
    button.setAttribute('aria-expanded', String(this.expanded));
    button.style.cssText = 'margin-inline-start:.25em;padding:0 .2em;border:0;background:none;color:inherit;font:inherit;cursor:pointer;pointer-events:auto';
    button.addEventListener('click', () => {
      view.dispatch({effects: toggle.of()});
      view.dom.querySelector<HTMLButtonElement>('[aria-label="Toggle disclosure test"]')?.focus();
    });
    return button;
  }
}

function disclosure(visible: boolean, expanded: boolean) {
  if (!visible) return {visible, expanded: false, decorations: Decoration.set([Decoration.replace({}).range(0, disclosurePrefix.length)])};
  const arrow = Decoration.widget({widget: new DisclosureWidget(expanded), side: -1}).range(label.length);
  const hidden = Decoration.replace({}).range(label.length, disclosurePrefix.length - 1);
  return {visible, expanded, decorations: Decoration.set(expanded ? [arrow] : [arrow, hidden], true)};
}

export const documentDisclosure = StateField.define({
  create: () => disclosure(false, false),
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setDocumentDisclosureVisible) && effect.value !== value.visible) value = disclosure(effect.value, false);
      else if (effect.is(toggle) && value.visible) value = disclosure(true, !value.expanded);
    }
    return value;
  },
  provide: field => EditorView.decorations.from(field, value => value.decorations),
});
