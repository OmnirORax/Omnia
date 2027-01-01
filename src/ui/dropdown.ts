import {popupBelowButton} from '../composer/runtime/ui/popupPlacement.ts';
import {registerTopLayerPriority, TOP_LAYER_PRIORITY} from '../composer/runtime/ui/topLayerOrder.ts';

const bindings = new WeakMap<Pick<HTMLSelectElement, 'value'>, () => void>();
let nextMenu = 0;
let watchingReset = false;
let expanded: {close: () => void} | undefined;

export function dismissDropdown() {
  if (!expanded) return false;
  expanded.close();
  return true;
}

/** Programmatic writes to a native select do not fire input or change. */
export function setDropdownValue(select: Pick<HTMLSelectElement, 'value'> & Partial<Pick<HTMLSelectElement, 'selectedIndex'>>, value: string) {
  if (select.value === value && (value !== '' || select.selectedIndex !== -1)) return;
  select.value = value;
  bindings.get(select)?.();
}

export function dropdown(select: HTMLSelectElement) {
  const root = document.createElement('span');
  select.before(root);
  root.append(select);
  bindDropdown(root, select);
  return root;
}

type Row = {option: HTMLOptionElement; element: HTMLSpanElement; mark: HTMLSpanElement};
const available = (option: HTMLOptionElement) => !option.hidden && !option.closest('optgroup[hidden]') && !option.matches(':disabled');
const setText = (element: HTMLElement, value: string) => {
  if (element.textContent !== value) element.textContent = value;
};

export function bindDropdown(root: HTMLElement, select: HTMLSelectElement, externalTrigger?:HTMLButtonElement,options?:{preferAbove?:boolean;embedded?:boolean;onReselect?:()=>void;onClose?:()=>void;requestOpen?:(open:()=>void)=>void;renderGroup?:(group:HTMLOptGroupElement)=>HTMLElement|undefined}) {
  const id = `omnium-dropdown-${++nextMenu}`;
  const trigger = externalTrigger ?? document.createElement('button');
  const value = document.createElement('span'), arrow = document.createElement('span');
  root.classList.add('omnium-dropdown');
  root.dataset.inputOwner = '';
  root.dataset.uiControl = '';
  root.dataset.uiNativeTag = 'select';
  select.hidden = true;
  trigger.type = 'button';
  if(!externalTrigger){trigger.className = 'omnium-dropdown-trigger';trigger.setAttribute('role', 'combobox');}
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  value.className = 'omnium-dropdown-value';
  arrow.className = 'omnium-dropdown-arrow';
  arrow.setAttribute('aria-hidden', 'true');
  arrow.textContent = '▾';
  if(!externalTrigger){trigger.append(value, arrow);root.prepend(trigger);}

  let menu: HTMLSpanElement | undefined;
  let rows: Row[] = [];
  let active: Row | undefined, selected: Row | undefined;
  let search = '', searchedAt = 0;
  let release: (() => void) | undefined;

  function highlight(row?: Row, scroll = false) {
    if (active !== row) {
      active?.element.removeAttribute('data-active');
      active = row;
      if (row) {
        row.element.dataset.active = '';
        trigger.setAttribute('aria-activedescendant', row.element.id);
      } else trigger.removeAttribute('aria-activedescendant');
    }
    if (!row || !menu || !scroll) return;
    const item = row.element.getBoundingClientRect(), viewport = menu.getBoundingClientRect();
    const zoom = menu.currentCSSZoom || 1;
    const top = viewport.top + menu.clientTop * zoom, bottom = top + menu.clientHeight * zoom;
    if (item.top < top) menu.scrollTop += (item.top - top) / zoom;
    else if (item.bottom > bottom) menu.scrollTop += (item.bottom - bottom) / zoom;
  }

  function paintSelection(row: Row, checked: boolean) {
    row.element.setAttribute('aria-selected', String(checked));
    setText(row.mark, checked ? '✓' : '');
  }

  function sync() {
    const option = select.selectedOptions[0];
    setText(value, option?.label ?? '');
    value.title = option?.label ?? '';
    if (!externalTrigger&&trigger.disabled !== select.disabled) trigger.disabled = select.disabled;
    if(!externalTrigger)for (const name of ['aria-label', 'aria-labelledby', 'aria-describedby', 'title'] as const) {
      const current = select.getAttribute(name);
      if (current === trigger.getAttribute(name)) continue;
      if (current === null) trigger.removeAttribute(name);
      else trigger.setAttribute(name, current);
    }
    if (!menu) return;
    if (select.matches(':disabled')) { close(); return; }
    if (selected?.option === option) return;
    if (selected) paintSelection(selected, false);
    selected = rows.find(row => row.option === option);
    if (selected) paintSelection(selected, true);
  }

  function choose(option: HTMLOptionElement) {
    if (select.matches(':disabled') || !available(option) || option.closest('select') !== select) return;
    close();
    if (option.selected) { options?.onReselect?.(); return; }
    select.selectedIndex = option.index;
    select.dispatchEvent(new Event('input', {bubbles: true, composed: true}));
    select.dispatchEvent(new Event('change', {bubbles: true}));
    sync();
  }

  function rebuild() {
    if (!menu) return;
    const previous = active?.option;
    const contents = document.createDocumentFragment();
    const groups = new Map<HTMLOptGroupElement, HTMLElement>();
    const customGroups = new Set<HTMLOptGroupElement>();
    rows = [];
    selected = undefined;
    for (const option of select.options) {
      const group = option.parentElement;
      if (option.hidden || group instanceof HTMLOptGroupElement && group.hidden) continue;
      let parent: Node = contents;
      if (group instanceof HTMLOptGroupElement) {
        if(customGroups.has(group))continue;
        if(!groups.has(group)){
          const custom=options?.renderGroup?.(group);
          if(custom){customGroups.add(group);contents.append(custom);continue;}
        }
        let section = groups.get(group);
        if (!section) {
          section = document.createElement('span');
          section.setAttribute('role', 'group');
          section.setAttribute('aria-label', group.label);
          const title = document.createElement('span');
          title.className = 'omnium-dropdown-group';
          title.setAttribute('aria-hidden', 'true');
          title.textContent = group.label;
          section.append(title);
          groups.set(group, section);
          contents.append(section);
        }
        parent = section;
      }
      const element = document.createElement('span');
      element.id = `${id}-${rows.length}`;
      element.className = 'omnium-dropdown-option';
      element.setAttribute('role', 'option');
      if (!available(option)) element.setAttribute('aria-disabled', 'true');
      const label = document.createElement('span'), mark = document.createElement('span');
      label.textContent = option.label;
      mark.setAttribute('aria-hidden', 'true');
      const row = {option, element, mark};
      paintSelection(row, option.selected);
      if (option.selected) selected = row;
      rows.push(row);
      element.append(label, mark);
      parent.appendChild(element);
    }
    menu.replaceChildren(contents);
    highlight(rows.find(row => row.option === previous && available(row.option)) ??
      (selected && available(selected.option) ? selected : rows.find(row => available(row.option))));
  }

  function fit() {
    if (!menu) return;
    const bounds = trigger.getBoundingClientRect();
    if (!bounds.width || !bounds.height) { close(); return; }
    const gap = 3, margin = 4;
    const zoom = menu.currentCSSZoom || 1;
    const below = Math.max(0, innerHeight - bounds.bottom - gap - margin);
    const above = Math.max(0, bounds.top - gap - margin);
    const availableWidth=Math.max(0,innerWidth-2*margin)/zoom;
    menu.style.maxWidth = `min(36ch, ${availableWidth}px)`;
    menu.style.minWidth = `min(36ch, ${Math.min(bounds.width/zoom,availableWidth)}px)`;
    menu.style.setProperty('--dropdown-available-height', `${Math.max(below, above) / zoom}px`);
    const size = menu.getBoundingClientRect();
    const point = popupBelowButton(bounds, size, [], gap);
    const x = Math.max(margin, Math.min(point.x - size.width / 2, innerWidth - size.width - margin));
    const y = (options?.preferAbove && size.height <= above || size.height > below && above > below) ? bounds.top - size.height - gap : point.y - size.height / 2;
    menu.style.left = `${x / zoom}px`;
    menu.style.top = `${Math.max(margin, y) / zoom}px`;
  }

  function open() {
    if (menu || select.matches(':disabled') || !select.options.length) return;
    dismissDropdown();
    const popup = document.createElement('span');
    menu = popup;
    popup.id = id;
    popup.className = 'omnium-dropdown-menu';
    popup.setAttribute('role', 'listbox');
    popup.dataset.uiPopupInterior = '';
    popup.popover = options?.embedded?'manual':'auto';
    if (!trigger.id) trigger.id = `${id}-trigger`;
    popup.setAttribute('aria-labelledby', trigger.id);
    trigger.setAttribute('aria-controls', id);
    trigger.setAttribute('aria-expanded', 'true');
    const listeners = new AbortController();
    const {signal} = listeners;
    const resize = new ResizeObserver(fit);
    const stopLayer = registerTopLayerPriority(popup, TOP_LAYER_PRIORITY.cursor - 1);
    release = () => { listeners.abort(); resize.disconnect(); stopLayer(); };
    expanded = {close};
    rebuild();
    root.append(popup);
    popup.showPopover({source: trigger});
    fit();
    highlight(active, true);
    resize.observe(trigger);
    resize.observe(popup);
    window.addEventListener('resize', fit, {signal});
    if(!options?.embedded)window.addEventListener('blur', close, {signal});
    window.addEventListener('scroll', event => {
      const target = event.target;
      if (target === document || target instanceof Element && target.contains(trigger)) fit();
    }, {capture: true, passive: true, signal});
    if(options?.embedded){
      // Inline editor controls can legitimately lose focus when CodeMirror
      // restores its selection. Dismiss only an intentional outside press.
      document.addEventListener('pointerdown',event=>{if(!event.composedPath().includes(root)&&!event.composedPath().includes(popup))close();},{capture:true,signal});
      document.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();close();}},{capture:true,signal});
    }else document.addEventListener('focusin', event => { if (!root.contains(event.target as Node)) close(); }, {signal});
    popup.addEventListener('toggle', () => { if (!popup.matches(':popover-open')) close(); }, {signal});
    const rowAt = (event: Event) => {
      const element = (event.target as Element).closest<HTMLElement>('.omnium-dropdown-option');
      return element && rows[Number(element.id.slice(id.length + 1))];
    };
    popup.addEventListener('mousedown', event => { if (rowAt(event)) event.preventDefault(); }, {signal});
    popup.addEventListener('pointerover', event => {
      const row = rowAt(event);
      if (event.pointerType === 'mouse' && row && available(row.option)) highlight(row);
    }, {signal});
    popup.addEventListener('click', event => {
      event.preventDefault();
      const row = rowAt(event);
      if (row) choose(row.option);
    }, {signal});
  }

  const requestOpen=()=>{if(options?.requestOpen)options.requestOpen(open);else open();};

  function close() {
    if (!menu) return;
    const popup = menu;
    menu = undefined;
    if (expanded?.close === close) expanded = undefined;
    if (popup.matches(':popover-open')) popup.hidePopover();
    release?.();
    release = undefined;
    popup.remove();
    rows = [];
    active = selected = undefined;
    trigger.removeAttribute('aria-activedescendant');
    trigger.removeAttribute('aria-controls');
    trigger.setAttribute('aria-expanded', 'false');
    search = '';
    options?.onClose?.();
  }

  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.shiftKey && event.key.length !== 1) return;
    const key = event.key;
    if (key === 'Tab') { close(); return; }
    if (event.altKey && key !== 'ArrowUp' && key !== 'ArrowDown') return;
    if (key === 'Enter' || key === ' ') {
      if (!event.repeat) {
        if (!menu) requestOpen();
        else if (active) choose(active.option);
      }
    } else if (menu && (key === 'Escape' || event.altKey && key === 'ArrowUp')) close();
    else if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'].includes(key)) {
      const wasOpen = !!menu;
      if(!menu)requestOpen();
      const choices = rows.filter(row => available(row.option));
      const index = active ? choices.indexOf(active) : -1;
      const last = choices.length - 1;
      if (key === 'Home') highlight(choices[0], true);
      else if (key === 'End') highlight(choices[last], true);
      else if (wasOpen && !event.altKey) {
        const step = key === 'PageDown' ? 10 : key === 'PageUp' ? -10 : key === 'ArrowDown' ? 1 : -1;
        highlight(choices[Math.max(0, Math.min(last, index + step))], true);
      }
    } else if (key.length === 1) {
      if(!menu&&options?.requestOpen){requestOpen();event.preventDefault();event.stopPropagation();return;}
      const letter = key.toLocaleLowerCase();
      const now = performance.now();
      if (now - searchedAt > 700) search = '';
      const cycle = !search || search === letter;
      search = cycle ? letter : search + letter;
      searchedAt = now;
      const candidates = Array.from(select.options);
      const start = (active?.option.index ?? select.selectedIndex) + Number(cycle);
      for (let offset = 0; offset < candidates.length; offset++) {
        const option = candidates[(Math.max(0, start) + offset) % candidates.length];
        if (!available(option) || !option.label.trimStart().toLocaleLowerCase().startsWith(search)) continue;
        if (menu) highlight(rows.find(row => row.option === option), true);
        else choose(option);
        break;
      }
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  if(!externalTrigger)trigger.addEventListener('click', () => {
    trigger.focus({preventScroll: true});
    if (menu) close();
    else requestOpen();
  });
  const handleKeydown=(event:KeyboardEvent)=>{if(!externalTrigger||menu)keydown(event);};
  trigger.addEventListener('keydown', handleKeydown);
  select.addEventListener('change', sync);
  const observer = new MutationObserver(records => {
    if (records.every(record => record.attributeName && record.target instanceof Element &&
      record.oldValue === record.target.getAttribute(record.attributeName))) return;
    sync();
    if (menu && records.some(record => record.target !== select || record.type === 'childList')) {
      rebuild();
      fit();
      highlight(active, true);
    }
  });
  observer.observe(select, {subtree: true, childList: true, characterData: true, attributes: true, attributeOldValue: true,
    attributeFilter: ['label', 'value', 'selected', 'hidden', 'disabled', 'aria-label', 'aria-labelledby', 'aria-describedby', 'title']});
  bindings.set(select, sync);
  if (!watchingReset) {
    watchingReset = true;
    document.addEventListener('reset', event => {
      if (!(event.target instanceof HTMLFormElement)) return;
      const form = event.target;
      queueMicrotask(() => {
        if (!event.defaultPrevented) for (const control of form.elements) {
          if (control instanceof HTMLSelectElement) bindings.get(control)?.();
        }
      });
    });
  }
  sync();
  return {sync,open,close,trigger,dispose() {
    close();
    observer.disconnect();
    select.removeEventListener('change', sync);
    bindings.delete(select);
    trigger.removeEventListener('keydown',handleKeydown);
    if(!externalTrigger)trigger.remove();
  }};
}
