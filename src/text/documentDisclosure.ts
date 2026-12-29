import {StateEffect, StateField} from '@codemirror/state';
import {Decoration, EditorView, WidgetType} from '@codemirror/view';

const toggle = StateEffect.define<void>();

class DisclosureWidget extends WidgetType {
  constructor(readonly expanded: boolean) { super(); }

  eq(other: DisclosureWidget) { return this.expanded === other.expanded; }

  toDOM(view: EditorView) {
    const root = document.createElement('div');
    const row = root.appendChild(document.createElement('div'));
    row.append('Disclosure test');
    const button = row.appendChild(document.createElement('button'));
    button.type = 'button';
    button.textContent = this.expanded ? '⌄' : '›';
    button.setAttribute('aria-label', 'Toggle disclosure test');
    button.setAttribute('aria-expanded', String(this.expanded));
    button.style.cssText = 'margin-inline-start:.25em;padding:0 .2em;border:0;background:none;color:inherit;font:inherit;cursor:pointer;pointer-events:auto';
    button.addEventListener('click', () => {
      view.dispatch({effects: toggle.of()});
      view.dom.querySelector<HTMLButtonElement>('[aria-label="Toggle disclosure test"]')?.focus();
    });
    if (this.expanded) {
      root.appendChild(document.createElement('div')).textContent = 'This is fixed sample content inside the document.';
    }
    return root;
  }
}

function disclosure(expanded: boolean) {
  return {
    expanded,
    decorations: Decoration.set(Decoration.widget({
      widget: new DisclosureWidget(expanded),
      block: true,
      side: -1,
    }).range(0)),
  };
}

export const documentDisclosure = StateField.define({
  create: () => disclosure(false),
  update(value, transaction) {
    return transaction.effects.some(effect => effect.is(toggle)) ? disclosure(!value.expanded) : value;
  },
  provide: field => EditorView.decorations.from(field, value => value.decorations),
});
