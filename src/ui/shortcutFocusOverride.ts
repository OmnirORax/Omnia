let active=false;

export const SHORTCUT_FOCUS_TOGGLE_KEY='PageDown';
export function isShortcutFocusToggle(event:Pick<KeyboardEvent,'code'|'key'|'repeat'|'defaultPrevented'|'ctrlKey'|'metaKey'|'altKey'|'shiftKey'>){
 return (event.code===SHORTCUT_FOCUS_TOGGLE_KEY||event.key===SHORTCUT_FOCUS_TOGGLE_KEY)&&!event.repeat&&!event.defaultPrevented&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey;
}

/** Temporarily route ordinary keys to Omnium shortcuts without stealing DOM focus. */
export function shortcutFocusOverrideActive(){return active;}
export function toggleShortcutFocusOverride(){
 active=!active;
 document.documentElement.toggleAttribute('data-shortcut-focus-override',active);
 return active;
}
