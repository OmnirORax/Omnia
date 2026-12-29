let active=false;

/** Temporarily route ordinary keys to Omnium shortcuts without stealing DOM focus. */
export function shortcutFocusOverrideActive(){return active;}
export function toggleShortcutFocusOverride(){
 active=!active;
 document.documentElement.toggleAttribute('data-shortcut-focus-override',active);
 return active;
}
