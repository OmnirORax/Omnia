import {dropdown} from './dropdown.ts';
import type { Property, Value } from '../properties/pool.ts';
/** Ordinary DOM paint over the native control; the boolean remains owned by the input. */
export function checkboxFill(input:HTMLInputElement){
  const root=document.createElement('span'),mark=document.createElement('span');
  root.className='dom-checkbox';mark.className='dom-checkbox-fill';mark.setAttribute('aria-hidden','true');mark.setAttribute('data-spatial-exclude','');
  root.append(input,mark);
  const sync=()=>{mark.hidden=!input.checked&&!input.indeterminate;mark.classList.toggle('mixed',input.indeterminate);};
  input.addEventListener('change',sync);sync();
  return {root,sync};
}
export function field(property: Property, value: Value,domCheckbox=false) {
  const row = document.createElement('label'), caption = document.createElement('span'); caption.textContent = property.label;
  const input = property.kind === 'select' ? document.createElement('select') : document.createElement('input');
  if (input instanceof HTMLSelectElement) {
    for (const choice of property.options ?? []) { const option = document.createElement('option'); option.value = choice.id; option.textContent = choice.label; input.append(option); }
  } else {
    input.type = property.kind === 'toggle' ? 'checkbox' : property.kind === 'number' && property.presentation === 'slider' ? 'range' : property.kind;
    if (property.kind === 'toggle') input.checked = Boolean(value);
    if (property.kind === 'number') { input.step = String(property.step ?? 'any'); if (property.min !== undefined) input.min = String(property.min); if (property.max !== undefined) input.max = String(property.max); input.required = true; }
  }
  input.value = String(value); input.setAttribute('aria-label', property.label);
  const checkbox=domCheckbox&&input instanceof HTMLInputElement&&input.type==='checkbox'?checkboxFill(input):undefined;
  row.append(caption,checkbox?.root??(input instanceof HTMLSelectElement ? dropdown(input) : input));
  return { row, input, syncPresentation:checkbox?.sync, value: (): Value => property.kind === 'toggle' ? (input as HTMLInputElement).checked : property.kind === 'number' ? Number(input.value) : input.value };
}
