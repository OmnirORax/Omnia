/* Native Quest controller mouse bridge.
 * Only non-primary controller edges are injected. The SDK's real trigger,
 * cursor hover, scrolling, and physical mouse events remain untouched.
 */
(() => {
  if (window.__omniumQuestMouse) return;
  document.documentElement.dataset.omniumQuest = 'true';
  // The host owns the virtual keyboard in both preference modes. Chromium
  // keeps its real caret, selection and hardware key handling.
  let editor = null, originalMode = null;
  let voicePress = null, voiceTarget = null, voiceSequence = 0;
  const restoreInputMode = () => {
    if (editor && editor.getAttribute('inputmode') === 'none') {
      if (originalMode === null) editor.removeAttribute('inputmode');
      else editor.setAttribute('inputmode', originalMode);
    }
    editor = null; originalMode = null;
  };
  const editorFrom = target => {
    const el = target instanceof Element ? target.closest('input,textarea,[contenteditable]') : null;
    if (!el || el.disabled || el.readOnly) return null;
    if (el instanceof HTMLInputElement && !['text','email','password','search','tel','url','number'].includes(el.type)) return null;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el.isContentEditable)) return null;
    // Numeric/decimal text controls are Omnium's slider activation surface.
    // They own pointer input and must retain that classification.
    if (el.inputMode === 'decimal' || el.inputMode === 'numeric') return null;
    return el;
  };
  const suppressBrowserKeyboard = target => {
    const next = editorFrom(target);
    if (!next || next === editor) return;
    restoreInputMode();
    editor = next; originalMode = next.getAttribute('inputmode');
    if (originalMode !== 'none') next.setAttribute('inputmode','none');
  };
  window.addEventListener('pointerdown', event => { if (event.button === 0) suppressBrowserKeyboard(event.target); }, true);
  window.addEventListener('focusin', event => suppressBrowserKeyboard(event.target), true);
  window.addEventListener('focusout', event => { if (voiceTarget && voiceTarget.el.contains(event.target) && !(event.relatedTarget instanceof Node && voiceTarget.el.contains(event.relatedTarget))) voiceTarget = null; if (editor && editor.contains(event.target) && !(event.relatedTarget instanceof Node && editor.contains(event.relatedTarget))) restoreInputMode(); }, true);
  suppressBrowserKeyboard(document.activeElement);
  const POINTER_ID = 920121, masks = [1, 4, 2, 8, 16];
  let last = null, active = null, capture = null, flipY = true;
  let pendingGrip = null;
  const keyboardGrips = new Set();
  // Bounded diagnostics, only records actual browser long tasks, never frame polling.
  const longTasks = [];
  if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) longTasks.push({at:e.startTime,duration:e.duration});
      if (longTasks.length > 16) longTasks.splice(0,longTasks.length-16);
    }).observe({entryTypes:['longtask']});
  }
  const held = new Set();
  const native = {
    set: Element.prototype.setPointerCapture,
    release: Element.prototype.releasePointerCapture,
    has: Element.prototype.hasPointerCapture
  };
  // Match the existing WebXR pointer-capture shim, scoped to only our reserved id.
  Element.prototype.setPointerCapture = function(id) {
    if (id === POINTER_ID && active) { capture = this; return; }
    return native.set.call(this, id);
  };
  Element.prototype.releasePointerCapture = function(id) {
    if (id === POINTER_ID) { if (capture === this) capture = null; return; }
    return native.release.call(this, id);
  };
  Element.prototype.hasPointerCapture = function(id) {
    return id === POINTER_ID ? capture === this : native.has.call(this, id);
  };
  const emit = (target, type, p, button, buttons, mods, pointer = true) => {
    const init = {clientX:p.x, clientY:p.y, button, buttons, bubbles:true,
      cancelable:true, composed:true, ...mods};
    return target.dispatchEvent(pointer
      ? new PointerEvent(type,{...init,pointerId:POINTER_ID,pointerType:'mouse',isPrimary:true})
      : new MouseEvent(type,init));
  };
  const point = (x, y, flippedY) => {
    const v = window.visualViewport;
    const w = v?.width || innerWidth, h = v?.height || innerHeight;
    const ox = v?.offsetLeft || 0, oy = v?.offsetTop || 0;
    const a = {x:x*w+ox,y:y*h+oy}, b = {x:x*w+ox,y:flippedY*h+oy};
    // Calibrate the SDK's UV orientation against its own trusted browser hover.
    // Use the ray corresponding to this button, not another controller's old cursor.
    if (last) {
      const da = Math.hypot(last.x-a.x,last.y-a.y), db = Math.hypot(last.x-b.x,last.y-b.y);
      if (Math.min(da,db) < 60) flipY = db < da;
      if (Math.min(da,db) < 12) return {x:last.x,y:last.y};
    }
    return flipY ? b : a;
  };
  const hit = p => document.elementFromPoint(p.x,p.y);
  const targetFor = (p) => capture?.isConnected ? capture :
    active?.target?.isConnected ? active.target : hit(p);
  const beginMouse = gesture => {
    const {target,start,button,mods} = gesture;
    active = gesture;
    gesture.compat = emit(target,'pointerdown',start,button,masks[button],mods);
    if (active !== gesture) return;
    if (gesture.compat) emit(target,'mousedown',start,button,masks[button],mods,false);
    if (button === 2 && active === gesture) emit(target,'contextmenu',start,button,masks[button],mods,false);
  };
  const cancel = (source = null) => {
    if (active && (source === null || source === active.source)) {
      const gesture = active;
      const target = targetFor(gesture.last);
      if (target) emit(target,'pointercancel',gesture.last,gesture.button,0,gesture.mods);
      active = null; capture = null;
    }
    if (pendingGrip && (source === null || source === pendingGrip.source)) pendingGrip = null;
    if (source === null) keyboardGrips.clear(); else keyboardGrips.delete(source);
    if (voicePress && (source === null || source === voicePress.source)) voicePress = null;
    if (source === null) { held.clear(); voiceTarget = null; }
  };
  window.addEventListener('pointermove', event => {
    if (!event.isTrusted) return;
    last = {x:event.clientX,y:event.clientY};
    if (pendingGrip && Math.hypot(last.x-pendingGrip.start.x,last.y-pendingGrip.start.y)>=12) {
      const gesture = pendingGrip; pendingGrip = null;
      if (gesture.target.isConnected) beginMouse(gesture);
    }
    if (!active) return;
    const p = last;
    // Small ray jitter must not turn a stationary right click into a camera drag.
    if (active.button === 2 && !active.moved && Math.hypot(p.x-active.start.x,p.y-active.start.y) < 5) return;
    if (p.x === active.last.x && p.y === active.last.y) return;
    const target = targetFor(p);
    if (!target) { cancel(); return; }
    active.moved ||= Math.hypot(p.x-active.start.x,p.y-active.start.y) >= 5;
    active.last = p;
    // Reuse Chromium's hover stream. No JS injection or Android callback per frame.
    event.stopImmediatePropagation();
    const gesture = active;
    emit(target,'pointermove',p,-1,masks[gesture.button],gesture.mods);
    if (active === gesture && gesture.compat) emit(target,'mousemove',p,0,masks[gesture.button],gesture.mods,false);
  },true);
  window.addEventListener('blur', () => cancel());
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
  window.__omniumQuestMouse = {
    diagnostics() {
      const v = window.visualViewport, recent = longTasks.filter(t => performance.now()-t.at < 60000);
      return 'Viewport '+innerWidth+'×'+innerHeight+' · visible '+Math.round(v?.width||innerWidth)+'×'+Math.round(v?.height||innerHeight)+
        ' · zoom '+(v?.scale||1).toFixed(2)+' · DPR '+devicePixelRatio.toFixed(2)+
        ' · longest JS task (60s): '+(recent.length ? Math.round(Math.max(...recent.map(t=>t.duration)))+' ms' : 'none')+
        (window.__omniumQuestTiming?.() || '');
    },
    keyboardChord(source, x, y, flippedY, open) {
      const el = editorFrom(hit(point(x,y,flippedY)));
      if (!el || el.type === 'number' || active || (pendingGrip && pendingGrip.source !== source)) return false;
      if (open && editorFrom(document.activeElement) !== el) el.focus({preventScroll:true});
      if (open && editorFrom(document.activeElement) !== el) return false;
      if (pendingGrip?.source === source) pendingGrip = null;
      keyboardGrips.add(source);
      return true;
    },
    edge(source, bit, button, down, x, y, flippedY, ctrlKey, shiftKey, altKey, metaKey, voiceEnabled = false) {
      const p = point(x,y,flippedY);
      const mods = {ctrlKey,shiftKey,altKey,metaKey};
      const identity = source + ':' + bit;
      if (down) {
        if (held.has(identity)) return;
        if (button === 2 && keyboardGrips.has(source)) { held.add(identity); return; }
        held.add(identity);
        // Omnium already owns one mouse drag at a time; don't reinterpret a held
        // controller button after a different gesture releases.
        if (active || voicePress || pendingGrip || ![1,2,3,4].includes(button)) return;
        const target = hit(p);
        if (!target) return;
        const field = voiceEnabled && button === 1 && editorFrom(target);
        if (field && field.type !== 'password' && field.type !== 'number') {
          voicePress = {source,identity,el:field,start:p};
          return;
        }
        const gesture = {source,identity,button,target,start:p,last:p,mods,moved:false,compat:false};
        // A text-field grip can be the first half of the keyboard chord.
        // Keep ordinary grip clicks and drags everywhere else immediate.
        if (button === 2 && editorFrom(target)) pendingGrip = gesture;
        else beginMouse(gesture);
      } else {
        held.delete(identity);
        if (button === 2 && keyboardGrips.delete(source)) return;
        if (pendingGrip?.identity === identity) {
          const gesture = pendingGrip; pendingGrip = null;
          if (gesture.target.isConnected) beginMouse(gesture);
        }
        if (voicePress?.identity === identity) {
          const press = voicePress; voicePress = null;
          if (!voiceEnabled || Math.hypot(p.x-press.start.x,p.y-press.start.y)>12 ||
              editorFrom(hit(p)) !== press.el || !press.el.isConnected) return;
          const el = press.el;
          if (editorFrom(document.activeElement) !== el) el.focus({preventScroll:true});
          if (editorFrom(document.activeElement) !== el) return;
          if (voiceTarget?.el !== el) voiceTarget = {el,id:'voice-'+(++voiceSequence)};
          return voiceTarget.id;
        }
        if (!active || active.identity !== identity) return;
        const gesture = active;
        const end = gesture.button === 2 && !gesture.moved &&
          Math.hypot(p.x-gesture.start.x,p.y-gesture.start.y) < 5 ? gesture.start : p;
        const target = targetFor(end);
        if (target) {
          emit(target,'pointerup',end,button,0,mods);
          if (gesture.compat) emit(target,'mouseup',end,button,0,mods,false);
          if (!gesture.moved && Math.hypot(end.x-gesture.start.x,end.y-gesture.start.y)<5)
            emit(target,'auxclick',end,button,0,mods,false);
        }
        active = null; capture = null;
      }
    },
    finishVoice(id, text) {
      if (voiceTarget?.id !== id) return false;
      const {el} = voiceTarget; voiceTarget = null;
      if (!text || document.hidden || !el.isConnected || editorFrom(document.activeElement) !== el ||
          el.type === 'password' || el.disabled || el.readOnly) return false;
      // Use the live caret: hardware typing and navigation stay entirely native.
      if (el.closest('.cm-content')) {
        const data = new DataTransfer();
        data.setData('text/plain', text);
        data.setData('application/x-omnium-node-text', JSON.stringify({version:1,content:[text]}));
        return !el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true,composed:true}));
      }
      return document.execCommand('insertText', false, text);
    },
    cancelButton(source, bit) {
      const identity = source + ':' + bit;
      if (pendingGrip?.identity === identity) pendingGrip = null;
      if (voicePress?.identity === identity) voicePress = null;
      if (active?.identity === identity) cancel(source);
      held.delete(identity);
    },
    cancel(source = null) {
      cancel(source);
      if (source !== null) for (const id of held) if (id.startsWith(source+':')) held.delete(id);
    }
  };
})();
