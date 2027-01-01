import {builderTitles} from './text/builderTitles.ts';
import {builderUnread} from './text/builderUnread.ts';
import {finishBuilderPreview} from './text/builderPreview.ts';
import {acTextureGlowEnabled} from './properties/uiEmission.ts';
import {functionalDegree,hasFunctionalDegree,exposeACIntensity,acIntensityOrigins,functionalCaption,functionalSelection} from './scene/functionalNodes.ts';
import {createHoverPreview} from './composer/runtime/ui/hoverPreview.ts';
import {installHoverPreviewDriver} from './composer/runtime/ui/hoverPreviewDriver.ts';
import {createScalarDegreeHover} from './composer/runtime/omnic/degreeHover.ts';
import {createAutoColors} from './scene/autoColors.ts';
import {glyphSmoothing,setGlyphSmoothing} from './scene/documentWallpaper.ts';
import {acReadMaterial,acEditMaterialWorld,acApplyAppearance,acReadGlow,acEditGlowWorld} from './scene/acIntensity.ts';
import {carrierPickerColorEdit} from './scene/imageV2Settings.ts';
import {selectedDocumentText} from './text/export.ts';
import {bindColorSession} from './ui/colorSession.ts';
import {nextMenuLayer} from './composer/runtime/ui/layers.ts';
import {SYSTEM_MESSAGE} from './ui/systemMessage.ts';
import {DEFAULT_ORIGIN_DIRECTIONS,planarOriginDirections,originSides,sideAxes,toggleOriginSide,type OriginDirections} from './core/originDirections.ts';
import {ARROW_NUDGES} from './world/axisNudge.ts';
import {selectionLatch} from './ui/selectionLatch.ts';
import {capturingShortcut,validateShortcutOverrides} from './ui/shortcuts.ts';
import {installPointerBindings,pointerActivation,lastSliderModifier} from './ui/pointerBindings.ts';
import {nativeLayout,nativeAppearance} from './composer/runtime/historyBridge.ts';
import {navigationState} from './ui/navigationState.ts';
import {releaseShortcuts,installReleaseShortcuts,createHeldCommands} from './ui/releaseShortcuts';
import {reconnectBinder} from './core/connections';
import {WORLD_GESTURES,DOCUMENT_GESTURES} from './ui/gestureShortcuts';
import {shortcuts,assignAvailableDefault,installShortcutCapture,normalizeShortcut,shortcutEvent,worldBinding,worldShortcutId,matchesShortcut,type ShortcutDefinition} from './ui/shortcuts';
import {activeWindowElement} from './ui/windowDismissal.ts';
import {activateWindowExpansion,selectCollateralExpansion,restoreCollateralExpansion} from './ui/windowExpansion.ts';
import {shortcutWindow} from './ui/shortcutWindow';
import {shortcutFocusOverrideActive,toggleShortcutFocusOverride,isShortcutFocusToggle} from './ui/shortcutFocusOverride.ts';
// PageDown toggles global Omnium shortcut routing without moving DOM focus.
window.addEventListener('keydown',event=>{
 if(!isShortcutFocusToggle(event)||capturingShortcut())return;
 toggleShortcutFocusOverride();event.preventDefault();event.stopImmediatePropagation();
},true);
// F2 directly invokes the active window's own expansion control. Keep this
// ahead of the general world shortcut dispatcher so function-key handling
// cannot be swallowed by its context/typing guards.
window.addEventListener('keydown',event=>{
 if((event.code!=='F2'&&event.key!=='F2')||event.repeat||event.defaultPrevented||event.metaKey||event.altKey||event.ctrlKey||capturingShortcut())return;
 const active=activeWindowElement();
 if(event.shiftKey){if(!selectCollateralExpansion(active))return;}else if(!restoreCollateralExpansion(false)&&!activateWindowExpansion(active))return;
 event.preventDefault();event.stopImmediatePropagation();
},true);

import {selectionCenter,applyGroupTargets} from './core/groupPlacement';
import {controlShortcutDefinitions,registerControlShortcutCatalog,shortcutContextFor,assignedShortcuts,installContextActions,registerContextActions,refreshContextActions} from './ui/contextActions';
import {aimFrame,aimFramePoint,axisCenter,activeWorldAxes,createAxis,shiftAxisOrigin,setSpatialOrigin,slotNode} from './core/axes.ts';
import {parseBrush,brushShape,SINGLE_BRUSH,type Brush} from './core/brush.ts';
import {handleContentViewShortcut} from './ui/contentViewShortcut.ts';
import {createImmersiveMode,handleImmersiveShortcut,type KeyboardLock} from './ui/immersiveMode.ts';
import {createSettingsCatalog} from './ui/settingsCatalog.ts';
import {createPerformanceOverlay} from './ui/performanceOverlay.ts';
import {installBrowserShortcutGuard,browserShortcutsEnabled,enableBrowserShortcuts} from './ui/browserShortcuts.ts';
import {installUIArrowNavigation} from './ui/arrowNavigation.ts';
import {viewHistory,VIEW_CLOSE,type ViewSpec} from './ui/viewHistory.ts';
import {loadEditorModule} from './ui/moduleLoader.ts';
import {sameValue} from './core/equality.ts';
import {updateNativeLayout,onNativeAppearanceEdit} from './composer/runtime/historyBridge.ts';
import {windowDrag,bindWindowPulse} from './ui/windowDrag';
import {CAMERA_ACTIONS} from './world/cameraHUD.ts';
import {NODE_VISUAL_PROPERTIES} from './properties/nodeVisuals.ts';
import {searchMatches,searchIndex,searchNodeNames} from './ui/search.ts';
import type {Property,Value} from './properties/pool.ts';
import {watchFields,requestFormSync,syncLiveForms} from './ui/formState.ts';
import {showTransientCursorReadout} from './ui/cursorReadout.ts';
import {installCursorTracking,cursorPosition} from './composer/runtime/ui/cursorPosition.ts';
import {installQuestPointer} from './ui/questPointer.ts';
import {installValueDrag,setValueDragShortcutTarget} from './ui/valueDrag.ts';
import {sceneSlider,sceneSliderArgs} from './scene/sceneSlider.ts';
import {globalACShortcutBinding,type ACSliderField} from './scene/acSliderBindings.ts';
import {closeActiveWindow} from './ui/windowDismissal.ts';
import {uiPointerHeld} from './composer/runtime/ui/pointerOwnership.ts';
import {universalHistory,travelGlobalHistory} from './core/universalHistory.ts';
import {COMPARISON_SHORTCUTS,installComparisonControls,reserveComparisonShortcuts} from './ui/stateComparisonControls.ts';
import {installHistoryBindings} from './ui/historyBindings.ts';
import { transformNodes } from './core/navigation.ts';
import {NAV_DEFAULTS,NAVIGATION_PROPERTIES,type NavigationOptions} from './navigation/options.ts';
import {visibleInAtlas} from './omnic/atlas.ts';
import type {composerPanel} from './omnic/editor.ts';
import type {libraryPanel} from './omnic/library.ts';
import {createDraftSync} from './cloud/sync.ts';
import {createLocalDraftActions} from '../scripts/local-draft-actions.ts';
import {createHostedDraftClient,draftMarkers} from './cloud/hostedDraft.ts';
import {createDraftClient} from './cloud/client.ts';
import {panel,revealDocumentPanel} from './ui/panel.ts';
import {readPaint,writePaint,resolveNodeSettings,worldTextPaint,type VisualTarget} from './core/appearance.ts';
import {visualProperties,type Paint,type PaintField} from './properties/visual.ts';
import vfxFunction from './scene/vfx.function.ts';
import {definitions as audioDefinitions} from './scene/audioControls.ts';
import {defaultScene} from './scene/state.ts';
import {NORMALIZATION_FIELDS,normalizationProperty,editNormalization} from './scene/normalization.ts';
import './style.css';
import './ui/dropdown.css';
import {dismissDropdown, dropdown, setDropdownValue} from './ui/dropdown.ts';
import { installPrimaryClickGate } from './ui/primaryClick.ts';
import { paintForm } from './ui/visualControls.ts';
import { TARGETS,spatialPaintChannel } from './composer/runtime/appearance/registry.ts';
import { updateUIAppearance } from './ui/appearance.ts';
import { resolvedInkSettings } from './scene/presetInkLibrary.ts';
import { bind, locate, resolve, sameOrigin, setInvariant, type Binding, type Origin, type Vec3, type World } from './core/model.ts';
import { capabilities, translate } from './core/capabilities.ts';
import { createSelection } from './core/selection.ts';
import { createStore, newWebsiteWorld, resetWebsiteSettings } from './core/store.ts';
import { createWorld, type Edge } from './world.ts';
import { inherited } from './core/lattice.ts';
import { paintNodes, adoptNodes, connectNodes, childNode, detachNode, removeNodes, toggleSubtree, toggleChildLevel, hierarchyAction } from './core/nodeOperations.ts';
import {connectedChat,connectedChatIndicators,createConnectedChat,addConnectedSource} from './text/connectedChat.ts';
import {createConnectedChatSession,type LinkedFocus} from './text/connectedChatSession.ts';
import type { editDocument } from './text/editor.ts';
import {scenePanel,SCENE_TABS,type SceneTab} from './scene/panel.ts';
import { validateAsset, MAX_ASSET_BYTES, type VisualAsset } from './graph/assets.ts';
import { workspacePanel } from './ui/workspace.ts';
import { field } from './ui/fields.ts';
import { liveForm,flushLiveForms } from './ui/liveForm.ts';

// Route browser-bound keys before any app shortcut capture handlers.
installBrowserShortcutGuard();
try{shortcuts.initialize({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>{if(!universalHistory.branches.active&&!universalHistory.branches.transitioning)localStorage.setItem(key,value);}});}catch{/* Session-only bindings when storage is unavailable. */}
/* Restore Open Omnium to F1, migrating any customized F3 binding back when F1 is unused. */
{
 const previous=worldShortcutId('F3'),next=worldShortcutId('F1'),saved=shortcuts.getSnapshot();
 if(saved.Omnium?.[previous]!==undefined&&saved.Omnium?.[next]===undefined){
  const migrated=structuredClone(saved);migrated.Omnium??={};migrated.Omnium[next]=migrated.Omnium[previous];delete migrated.Omnium[previous];shortcuts.restore(migrated);
 }
}
let writingBranchShortcuts=false,lastShortcutState=shortcuts.getSnapshot();
universalHistory.register('ui.shortcuts',{read:shortcuts.getSnapshot,validate:validateShortcutOverrides,saveMain:next=>{try{localStorage.setItem('omnium.shortcuts.1',JSON.stringify(next));}catch{/* Session-only bindings. */}},write:next=>{
 writingBranchShortcuts=true;try{shortcuts.restore(next);}finally{writingBranchShortcuts=false;}
}});
shortcuts.subscribe(()=>{
 const before=lastShortcutState,after=shortcuts.getSnapshot();lastShortcutState=after;
 if(!writingBranchShortcuts){if(universalHistory.branches.active||window.event?.isTrusted)universalHistory.record('ui.shortcuts',before,after,['settings'],universalHistory.contextPath);else universalHistory.branches.changed('ui.shortcuts');}
});
const comparisonControls=installComparisonControls(universalHistory.comparison,universalHistory.branches,()=>{
 dismissDropdown();
 const active=document.activeElement;if(active instanceof HTMLElement&&active.closest('input,textarea,select,[role=combobox],[contenteditable],.cm-editor'))active.blur();
 flushLiveForms();releaseShortcuts.cancel();worldDegreeSession.cancel();view?.cancel();
},feedback);
installQuestPointer();
const SCREEN_COLOR_PICKER_ID='world:screen-color';
// G is a held prefix; an unused press retains the screen picker.
let gGlowKey:'d'|'h'|'i'|'o'|undefined;
let gHeld=false,gUsed=false,gS=false,gSClicked=false,gConsumedButtons=new Set<number>();
const consumeG=(event:Event)=>{event.preventDefault();event.stopImmediatePropagation();};
const finishGS=()=>{if(gS&&!gSClicked){setGlyphSmoothing(!glyphSmoothing().enabled);showTransientCursorReadout(`Smooth glyph colors · ${glyphSmoothing().enabled?'On':'Off'}`,cursorPosition());}gS=false;gSClicked=false;};
const endG=()=>{setValueDragShortcutTarget();finishGS();gGlowKey=undefined;gHeld=false;};
const resetG=()=>{gGlowKey=undefined;gHeld=false;gUsed=false;gS=false;gSClicked=false;gConsumedButtons.clear();setValueDragShortcutTarget(undefined,undefined,true);};
window.addEventListener('blur',resetG);
document.addEventListener('visibilitychange',()=>{if(document.hidden)resetG();});
window.addEventListener('keyup',event=>{if(!gHeld)return;if(gGlowKey&&event.key.toLowerCase()===gGlowKey){consumeG(event);setValueDragShortcutTarget();gGlowKey=undefined;const point=cursorPosition();if(store.presentationWorld===store.world)setValueDragShortcutTarget(positionGSlider(point.x,point.y,gS),point);return;}if(event.key.toLowerCase()==='s'&&gS){consumeG(event);setValueDragShortcutTarget();finishGS();const point=cursorPosition();if(store.presentationWorld===store.world)setValueDragShortcutTarget(positionGSlider(point.x,point.y),point);return;}if(event.key.toLowerCase()!=='g')return;consumeG(event);endG();if(!gUsed)pickScreenColor();},true);
window.addEventListener('pointermove',event=>{if(gHeld)positionGSlider(event.clientX,event.clientY,gS,false);},true);
window.addEventListener('pointerdown',event=>{
 if(!gHeld){gConsumedButtons.clear();return;}
 if(event.pointerType==='touch'||capturingShortcut())return;
 gUsed=true;if(gS)gSClicked=true;if(!(event.target instanceof Element&&event.target.closest('[data-input-owner]')))gConsumedButtons.add(event.button);
 if(store.presentationWorld!==store.world){consumeG(event);return;}
 const root=positionGSlider(event.clientX,event.clientY,gS);
 setValueDragShortcutTarget(root,{x:event.clientX,y:event.clientY});
},true);
// Keep existing picker modifier commands.
window.addEventListener('keydown',event=>{
 if(event.defaultPrevented||capturingShortcut()||event.isComposing)return;
 const target=event.target instanceof Element?event.target:undefined;
 const binding=shortcuts.get({category:'Omnium',id:SCREEN_COLOR_PICKER_ID,label:'Pick screen color',defaultKey:'G'});
 if(cancelWallpaperPicker){
  const action=worldShortcutActions(true).find(action=>['Shift+G','Alt+G','Ctrl+G','Ctrl+Shift+G'].includes(action.defaultKey)&&matchesShortcut(event,action.key));
  if(action){
   event.preventDefault();event.stopImmediatePropagation();
   if(!event.repeat){action.execute();rebaseWallpaperPicker?.();}
   return;
  }
 }
 if(gHeld&&['d','h','i','o'].includes(event.key.toLowerCase())&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey){consumeG(event);gUsed=true;if(!event.repeat){setValueDragShortcutTarget();gGlowKey=event.key.toLowerCase() as 'd'|'h'|'i'|'o';const point=cursorPosition();if(store.presentationWorld===store.world)setValueDragShortcutTarget(positionGSlider(point.x,point.y,gS),point);}return;}
 if(gHeld&&event.key.toLowerCase()==='s'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey){consumeG(event);gUsed=true;if(!event.repeat&&!gS){gS=true;gSClicked=false;const point=cursorPosition();if(store.presentationWorld===store.world)setValueDragShortcutTarget(positionGSlider(point.x,point.y,true),point);}return;}
 if(gHeld&&event.key.toLowerCase()==='t'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey){consumeG(event);gUsed=true;if(!event.repeat&&store.presentationWorld===store.world){const keys=['ordinary:glyphGlow'] as const;attempt(()=>store.change(world=>{const enabled=!acTextureGlowEnabled(acReadGlow(world,undefined,keys));acApplyAppearance(world,acEditGlowWorld(world,undefined,keys,{textureGlowEnabled:enabled},true));showTransientCursorReadout(`Texture glow · ${enabled?'On':'Off'}`,cursorPosition());}));}return;}
 if(!matchesShortcut(event,binding)){if(gHeld)gUsed=true;return;}
 if(!cancelWallpaperPicker&&!shortcutFocusOverrideActive()){
  if(target?.closest('.cm-editor,textarea,select,[role=combobox],[role=textbox],[contenteditable]:not([contenteditable="false"]),input:not([type=color],[type=checkbox],[type=radio],[type=button],[type=range],[type=submit],[type=reset])'))return;
  if(target&&['Omnic','Document'].includes(shortcutContextFor(target)??''))return;
 }
 event.preventDefault();event.stopImmediatePropagation();
 if(!event.repeat){if(cancelWallpaperPicker||event.key.toLowerCase()!=='g')pickScreenColor();else{gHeld=true;gUsed=false;const point=cursorPosition();if(store.presentationWorld===store.world)setValueDragShortcutTarget(positionGSlider(point.x,point.y),point);}}
},true);
// G establishes its target before the ordinary value-drag listener receives input.
installValueDrag(()=>import('./ui/operationMathDial.tsx'),event=>{
 if(capturingShortcut()||cancelWallpaperPicker||view?.inputContext!=='world'||store.presentationWorld!==store.world||!(event.target instanceof Element)||!event.target.closest('#world')||event.target.closest('input,textarea,select,button,[contenteditable],[data-input-owner],.cm-editor'))return false;
 const modifier=[event.ctrlKey?'Ctrl':'',event.altKey?'Alt':'',event.shiftKey?'Shift':''].filter(Boolean).join('+');
 return !event.metaKey&&!!modifier&&modifier===lastSliderModifier();
});
// The slider receives its click tail first so it can clear its own suppression.
for(const type of ['click','contextmenu','auxclick'])window.addEventListener(type,event=>{if(gConsumedButtons.has((event as MouseEvent).button))consumeG(event);},true);
window.addEventListener('pointerup',event=>{if(gConsumedButtons.has(event.button))consumeG(event);},true);
installUIArrowNavigation(()=>capturingShortcut()||shortcutFocusOverrideActive());
const questGripShortcut=new URLSearchParams(location.search).has('questGrip');
const worldDegreeSession=createHoverPreview(()=>!document.documentElement.classList.contains('value-dragging'));
installHoverPreviewDriver(worldDegreeSession);
installPointerBindings(()=>view?.inputContext==='rotate'?'world':view?.inputContext??'world');
const hierarchyCommands=createHeldCommands(releaseShortcuts,()=>[
 {binding:worldBinding('V'),run:command=>attempt(()=>view?.toggleHierarchy(command==='next',true))},
 {binding:worldBinding('Shift+V'),run:command=>attempt(()=>view?.toggleHierarchy(command==='next',false,true))},
],()=>[{id:'all',binding:worldBinding('Q')},{id:'next',binding:worldBinding('Shift+Q')}]);
installReleaseShortcuts(event=>{
 if(capturingShortcut())return false;
 if(/^(Control|Shift|Alt|Meta|AltGraph)$/.test(event.key)||event.isComposing)return false;
 if(matchesShortcut(event,worldBinding('Ctrl+S')))return true;
 if(event.target instanceof Element&&event.target.closest('button,a[href]')&&(event.key==='Enter'||event.key===' '))return false;
 const override=shortcutFocusOverrideActive(),element=override?undefined:event.target instanceof Element?event.target:undefined,editor=element?.closest('.cm-editor'),typing=element?.closest('input,textarea,select,[role=combobox],[contenteditable]:not([contenteditable="false"]),[role="textbox"]');
 if(!override&&(element?.closest('input,textarea,select,[role=combobox]')||typing&&!editor))return matchesShortcut(event,worldBinding('Esc'));
 if(editor&&(event.ctrlKey||event.metaKey)&&!event.altKey&&/^[cxv]$/i.test(event.key))return false;
 if(editor&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&/^(Arrow|Home|End|Page)/.test(event.key))return false;
 if(editor&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&event.key!=='Escape'&&!/^F\d+$/.test(event.key)&&!Object.values(shortcuts.getSnapshot().Document??{}).some(binding=>!!binding&&binding===shortcutEvent(event,'Document')))return false;
 if(!typing&&!element?.closest('[data-input-owner]')&&hierarchyCommands.match(event))return true;
 if(!typing&&!element?.closest('[data-input-owner]')&&Object.keys(ARROW_NUDGES).some(key=>matchesShortcut(event,worldBinding(key))))return false;
 if(!typing&&/^\d$/.test(event.key))return true;
 if(view?.selectingRange&&!typing&&matchesShortcut({...event,key:event.key,ctrlKey:false,metaKey:false,altKey:false,shiftKey:false} as KeyboardEvent,worldBinding('V')))return true;
 const omnic=!!element&&shortcutContextFor(element)==='Omnic';
 if(omnic&&!typing&&event.key.length===1&&event.key!==' ')return true;
 const keys=[...(!editor&&!omnic?worldShortcutActions(true).map(action=>({key:action.key??'',category:'Omnium' as const})):[]),...assignedShortcuts().filter(action=>editor?action.context==='Document':omnic?action.context==='Omnic':action.context==='Omnium').map(action=>({key:action.key,category:action.context==='Document'?'Document' as const:'Omnium' as const})),...(!editor?['V','Esc','.','F11','Ctrl+Z','Ctrl+Y','Ctrl+Shift+Z','Enter']:['F11']).map(key=>({key:worldBinding(key),category:'Omnium' as const}))];
 return keys.some(action=>matchesShortcut(event,action.key,action.category));
},event=>{const chord=hierarchyCommands.match(event);return chord?[chord.prefix]:[];},event=>{const chord=hierarchyCommands.match(event);if(chord)return {release:chord.run,cancel:()=>{}};const element=event.target instanceof Element?event.target:undefined;if(!matchesShortcut(event,originShortcutBinding())||element?.closest('input,textarea,select,[contenteditable],[data-input-owner],.cm-editor')||element&&shortcutContextFor(element)==='Omnic')return;return view?.beginOriginSet()??{release:()=>feedback('Point inside the world to set its origin.'),cancel:()=>{}};});
installShortcutCapture();
installPrimaryClickGate();
installCursorTracking();
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const tools = element('tools'), status = element('status'), search = document.createElement('input');
const performanceOverlay = createPerformanceOverlay(element('performance-overlay'));
type NodeSearchScope='names'|'documents';
let nodeSearchScope:NodeSearchScope='names';
let nodeSearchOriginKeys:Set<string>|undefined;
search.id='find';search.type='search';search.placeholder='Find nodes…';search.setAttribute('aria-label','Find nodes');search.autocomplete='off';
type Target = Origin | Edge;
const isNode = (target: Target): target is Origin => 'born' in target;
const selection = createSelection<Target>((a, b) => isNode(a) && isNode(b) ? sameOrigin(a, b) : !isNode(a) && !isNode(b) && JSON.stringify(a) === JSON.stringify(b));
const selectedOrigins = () => selection.targets.filter(isNode);
const storage = { getItem: (key: string) => localStorage.getItem(key), setItem: (key: string, value: string) => localStorage.setItem(key, value),removeItem:(key:string)=>localStorage.removeItem(key) };
const store = createStore(storage,universalHistory,newWebsiteWorld);
bindWindowPulse(()=>store.presentationWorld.settings?.windowPulse);
const connectedChatSession=createConnectedChatSession(storage,item=>
 connectedChat(store.world,item.owner)?.sources.some(({node})=>JSON.stringify(node.origin)===item.proposal.node)??false
);
universalHistory.branches.attachStorage(storage);
window.addEventListener('pagehide',()=>universalHistory.branches.flush());
document.addEventListener('visibilitychange',()=>{if(document.hidden)universalHistory.branches.flush();});
onNativeAppearanceEdit((before,after)=>{
 const rule=store.world.appearance?.imageColors?.default;
 if(!rule?.enabled||!rule.imageV2)return;
 const targets=new Map(TARGETS.map(target=>[target.id,target]));
 const manual=new Set(rule.manual);
 for(const [id,values] of Object.entries(after.values)){
  const target=targets.get(id);
  const channel=target&&spatialPaintChannel(target);
  if(channel&&typeof values.color==='string'&&values.color!==before?.values[id]?.color)manual.add(channel);
 }
 if(manual.size!==rule.manual.length)store.change(world=>{
  const rules=world.appearance!.imageColors!;
  world.appearance!.imageColors={...rules,default:{...rules.default,manual:[...manual]}};
 });
});
let updateSpatialInk:((world:World)=>void)|undefined;
const enableSpatialPaint=()=>{
 if(!import.meta.env.DEV&&!store.presentationWorld.appearance?.imageColors?.default?.enabled)return;
 stopSpatialStart();stopSpatialPreview();
 void Promise.all([import('./ui/spatialGpuChrome.ts'),import('./ui/spatialNativeInk.ts'),import('./ui/spatialPaintDiscovery.ts'),import('./ui/mouseTrail.ts')])
 .then(([{spatialGpuChrome},{createSpatialNativeInk},{createSpatialPaintDiscovery},{createMouseTrail}])=>{
  const inputs=(world:World)=>[world.appearance?.imageColors?.default,world.appearance?.text,world.settings?.mouseTrail] as const;
  const trail=createMouseTrail();
  if(import.meta.env.DEV)Object.assign(window,{omniumMouseTrailAudit:()=>trail.metrics()});
  const discovery=createSpatialPaintDiscovery();
  const chrome=spatialGpuChrome(discovery),ink=createSpatialNativeInk(discovery);
  if(import.meta.env.DEV)void import('./ui/spatialPaintAudit.ts').then(({installSpatialPaintAudit})=>
   installSpatialPaintAudit(discovery,chrome?[ink.report,chrome.report]:[ink.report],()=>({glyph:ink.metrics,box:chrome?.metrics})));
  let inkInputs:ReturnType<typeof inputs>|undefined,committedInputs:ReturnType<typeof inputs>|undefined;
  updateSpatialInk=world=>{
   const next=inputs(world);
   if(sameValue(next,inkInputs))return;
   const previous=inkInputs;inkInputs=next;
   trail.update(next[0],next[1]?.palette,next[2]);
   if(previous&&sameValue(previous[0],next[0])&&sameValue(previous[1],next[1]))return;
   const paint=worldTextPaint(world);
   ink.update(next[0],next[1]?.palette,paint);
   chrome?.update(next[0],next[1]?.palette,paint);
  };
  const update=()=>{
   const world=store.presentationWorld,next=inputs(world),[rule]=next;
   if(sameValue(next,committedInputs)){
    if(inkInputs!==committedInputs)updateSpatialInk?.(world);
    inkInputs=committedInputs;
    return;
   }
   updateSpatialInk?.(world);
   inkInputs=committedInputs=next;
   if(import.meta.env.DEV||rule?.enabled)discovery.start();
   else discovery.stop();
  };
  store.subscribe(update);store.subscribePresentation(update);update();
 });
};
const stopSpatialStart=store.subscribe(enableSpatialPaint),stopSpatialPreview=store.subscribePresentation(enableSpatialPaint);
enableSpatialPaint();
let disposeTools:(()=>void)|undefined;
let message = '', menuPoint = { x: 20, y: 60 }, shown: Set<string> | undefined;
let reloadForModule=false;
const statusText=document.createTextNode(''),reloadModuleButton=document.createElement('button');
reloadModuleButton.textContent='Reload';reloadModuleButton.type='button';reloadModuleButton.hidden=true;reloadModuleButton.style.marginLeft='5px';
reloadModuleButton.onclick=()=>{flushLiveForms();location.reload();};status.replaceChildren(statusText,reloadModuleButton);
const systemMessageLog=document.createElement('section');systemMessageLog.id='system-message-log';systemMessageLog.hidden=true;systemMessageLog.setAttribute('aria-label','Chronological system message log');
const systemMessageLogHeader=document.createElement('header'),systemMessageLogTitle=document.createElement('strong'),systemMessageLogClose=document.createElement('button');
systemMessageLogTitle.textContent='System log';systemMessageLogClose.type='button';systemMessageLogClose.textContent='×';systemMessageLogClose.title='Close system log';systemMessageLogClose.setAttribute('aria-label','Close system log');
systemMessageLogHeader.append(systemMessageLogTitle,systemMessageLogClose);
const systemMessageLogEntries=document.createElement('ol');systemMessageLogEntries.setAttribute('role','log');systemMessageLogEntries.setAttribute('aria-live','off');
systemMessageLog.append(systemMessageLogHeader,systemMessageLogEntries);document.body.append(systemMessageLog);
let systemMessageTimer:ReturnType<typeof setTimeout>|undefined;
async function copySystemMessage(text:string,fromLog=false){
 const timer=systemMessageTimer;
 try{await navigator.clipboard.writeText(text);}
 catch(error){showTransientCursorReadout(String(error),cursorPosition());return;}
 if(fromLog)systemMessageLog.hidden=true;
 if(timer===systemMessageTimer&&statusText.data===text&&message===text)showSystemMessage('');
 showTransientCursorReadout('Copied',cursorPosition());
}
function openSystemMessageLog(){
 systemMessageLog.style.zIndex=String(nextMenuLayer());
 systemMessageLog.hidden=false;
 systemMessageLogEntries.lastElementChild?.scrollIntoView({block:'nearest'});
}
status.title='Click to open system log · Right-click to copy';
status.addEventListener('click',event=>{
 if(event.button!==0||status.hidden||!statusText.data||event.target===reloadModuleButton)return;
 event.stopPropagation();
 openSystemMessageLog();
});
status.addEventListener('contextmenu',event=>{
 if(status.hidden||!statusText.data||event.target===reloadModuleButton)return;
 event.preventDefault();event.stopPropagation();
 copySystemMessage(statusText.data);
});
function showSystemMessage(text:string){
 if(!text){message='';clearTimeout(systemMessageTimer);statusText.data=store.message||'';status.hidden=!statusText.data;return;}
 message=text;status.hidden=false;statusText.data=text;
 const now=new Date(),time=now.toLocaleTimeString();
 const item=document.createElement('li'),stamp=document.createElement('time'),content=document.createElement('span');
 stamp.dateTime=now.toISOString();stamp.textContent=time;content.textContent=text;item.title='Click to copy message';item.style.cursor='pointer';item.onclick=()=>copySystemMessage(text,true);item.append(stamp,content);systemMessageLogEntries.append(item);if(!systemMessageLog.hidden)item.scrollIntoView({block:'nearest'});
 clearTimeout(systemMessageTimer);
 systemMessageTimer=setTimeout(()=>{if(statusText.data===text){message='';statusText.data=store.message||'';status.hidden=!statusText.data;}},4500);
}
systemMessageLogClose.onclick=()=>{systemMessageLog.hidden=true;};
window.addEventListener('keydown',event=>{
 const target=event.target instanceof Element?event.target:undefined;
 if(event.defaultPrevented||event.repeat||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||
   (event.key!=='<'&&event.code!=='IntlBackslash')||
   target?.closest('input,textarea,select,[contenteditable="true"],.cm-editor,[data-input-owner]'))return;
 event.preventDefault();event.stopImmediatePropagation();
 if(systemMessageLog.hidden)openSystemMessageLog();else systemMessageLog.hidden=true;
},true);
const loadEditor=<T,>(load:()=>Promise<T>)=>loadEditorModule(load,()=>{reloadForModule=true;});
const key = (origin: Origin) => JSON.stringify(origin);
function feedback(text: string) { showSystemMessage(text); refresh(); }
function backgroundPickerKeys(_world:World){return ['ordinary:background'] as const;}
const gInputs=new Map<ACSliderField,{input:HTMLInputElement;sync:()=>void}>();
const gSliderField=(saturation:boolean):ACSliderField=>gGlowKey==='d'?'backgroundBrightness':gGlowKey==='h'?'hue':gGlowKey==='i'?'intensity':gGlowKey==='o'?'spread':saturation?'saturation':'transparency';
function positionGSlider(x:number,y:number,saturation=false,syncNow=true){
 const field=gSliderField(saturation);
 let projection=gInputs.get(field);
 if(!projection){
  const syncs:(()=>void)[]=[],subscriptions:(()=>void)[]=[];
  const binding=globalACShortcutBinding(field,{read:()=>store.world,change:edit=>store.change(edit),
   canEdit:()=>store.presentationWorld===store.world,preview:candidate=>{if(view)showAppearancePreview(view.previewAppearance(candidate));}});
  const slider=sceneSlider(document.body,subscriptions,attempt,syncs,()=>{},()=>false,{feedback,loadDial:()=>import('./ui/operationMathDial.tsx')});
  const preview=binding.preview;
  const row=slider(...sceneSliderArgs({...binding,preview:n=>{
   preview?.(n);
   if(n!==undefined)showTransientCursorReadout((field==='backgroundBrightness'?'Background brightness · ':field==='intensity'?'Text intensity · ':field==='spread'?'Text spread · ':field==='saturation'?'Text saturation · ':field==='hue'?'Text hue offset · ':'Window background transparency · ')+input.value,cursorPosition());
  }}));
  row.style.cssText='position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;padding:0;border:0;overflow:hidden;';
  row.setAttribute('aria-hidden','true');row.setAttribute('data-spatial-exclude','');
  row.setAttribute('data-ui-paint-owner','');
  const input=row.querySelector('input')!;
  input.tabIndex=-1;input.style.cssText='position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;padding:0;border:0;';
  const sync=()=>syncs.forEach(update=>update());
  projection={input,sync};gInputs.set(field,projection);
  store.subscribe(()=>{if(gHeld&&field===gSliderField(gS))sync();});
 }
 projection.input.style.left=x+'px';projection.input.style.top=y+'px';
 if(syncNow)projection.sync();
 return projection.input;
}
function toggleNativeWindowContourGlow(){
 if(store.presentationWorld!==store.world){feedback('Return to B to edit glow.');return;}
 const keys=['ordinary:borderGlow'] as const;
 attempt(()=>store.change(world=>{
  const glow=acReadGlow(world,undefined,keys);
  const mode=glow.clipInterior&&(glow.clipInteriorMode??'native')==='native'?'spatial':'native';
  acApplyAppearance(world,acEditGlowWorld(world,undefined,keys,{clipInterior:true,clipInteriorMode:mode},true));
  showTransientCursorReadout(`Contour glow · ${mode==='native'?'Native':'Spatial'}`,cursorPosition());
 }));
}
function toggleWindowContourRawHue(){
 if(store.presentationWorld!==store.world){feedback('Return to B to edit glow.');return;}
 const keys=['ordinary:borderGlow'] as const;
 attempt(()=>store.change(world=>{
  const glow=acReadGlow(world,undefined,keys);
  const mode=glow.sourceMode==='hue'?'rgb':'hue';
  acApplyAppearance(world,acEditGlowWorld(world,undefined,keys,{sourceMode:mode},true));
  showTransientCursorReadout(`Contour glow · ${mode==='hue'?'Raw hue':'RGB'}`,cursorPosition());
 }));
}
function toggleBackgroundRawHue(){
 if(store.presentationWorld!==store.world){feedback('Return to B to edit colors.');return;}
 attempt(()=>store.change(world=>{
  const keys=backgroundPickerKeys(world);
  const material=acReadMaterial(world,undefined,keys);
  const enabled=!material.backgroundRawHue;
  acApplyAppearance(world,acEditMaterialWorld(world,undefined,keys,{backgroundRawHue:enabled},true));
  showTransientCursorReadout(`Background raw hue · ${enabled?'On':'Off'}`,cursorPosition());
 }));
}
function toggleBackgroundAutoColor(){
 if(store.presentationWorld!==store.world){feedback('Return to B to edit colors.');return;}
 if(!backgroundPickerKeys(store.world).length){feedback('Enable and unlock AC window backgrounds to use Auto.');return;}
 attempt(()=>store.change(world=>{
  const keys=backgroundPickerKeys(world);
  if(!keys.length)return;
  const material=acReadMaterial(world,undefined,keys);
  const enabled=!material.backgroundAutoColor;
  acApplyAppearance(world,acEditMaterialWorld(world,undefined,keys,{backgroundAutoColor:enabled},true));
  showTransientCursorReadout(`Background Auto · ${enabled?'On':'Off'}`,cursorPosition());
 }));
}
let cancelWallpaperPicker:(()=>void)|undefined,rebaseWallpaperPicker:(()=>void)|undefined;
let cycleWallpaperPicker:(()=>void)|undefined,acceptWallpaperPicker:(()=>void)|undefined;
function pickScreenColor(){
 if(cancelWallpaperPicker){cycleWallpaperPicker?.();return;}
 if(store.presentationWorld!==store.world){feedback('Return to B to edit colors.');return;}
 const pickerView=view;if(!pickerView){feedback('Select a wallpaper first.');return;}
 let base=store.world;const point=cursorPosition();
 const edit=(world:World,color:string)=>{
  const keys=backgroundPickerKeys(world),material=acReadMaterial(world,undefined,keys);
  return acEditMaterialWorld(world,undefined,keys,carrierPickerColorEdit(color,!!material.backgroundAutoColor),true);
 };
 if(!pickerView.session.pickColor(point.x,point.y)){feedback('Select a wallpaper first.');return;}
 const overlay=document.createElement('div');
 overlay.style.cssText='position:fixed;inset:0;z-index:2147483647;cursor:none;touch-action:none;background:transparent;';
 overlay.setAttribute('data-spatial-exclude','');
 const reticle=document.createElement('div'),dot=document.createElement('div');
 reticle.style.cssText='position:fixed;width:28px;height:28px;box-sizing:border-box;border:1px solid white;box-shadow:0 0 0 1px black;pointer-events:none;transform:translate(-50%,-50%);';
 dot.style.cssText='position:absolute;width:4px;height:4px;background:white;border-radius:50%;box-shadow:0 0 0 1px black;transform:translate(-50%,-50%);';
 const hueStrip=document.createElement('div');
 hueStrip.style.cssText='position:absolute;left:-1px;right:-1px;bottom:-1px;height:2px;background:linear-gradient(to right,red,yellow,lime,cyan,blue,magenta,red);';
 const center=document.createElement('div');
 center.style.cssText='position:absolute;left:50%;top:50%;width:2px;height:2px;background:white;box-shadow:0 0 0 1px black;border-radius:50%;transform:translate(-50%,-50%);pointer-events:none;';
 reticle.append(hueStrip,center,dot);overlay.append(reticle);document.body.append(overlay);
 let frame=0,x=point.x,y=point.y,mouseX=x,mouseY=y,last:string|undefined;
 let manual=false,hue=0,saturation=0,value=0,manualColor='#000000',drag:'sv'|'hue'|undefined,editingClick=false,dragMoved=false;
 const clamp=(n:number)=>Math.max(0,Math.min(1,n));
 const hsv=(color:string)=>{
  const [r,g,b]=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255),hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo;
  return {h:d?((hi===r?(g-b)/d:hi===g?(b-r)/d+2:(r-g)/d+4)*60+360)%360:0,s:hi?d/hi:0,v:hi};
 };
 const hex=()=>{
  const f=(n:number)=>{const k=(n+hue/60)%6;return Math.round(255*value*(1-saturation*Math.max(0,Math.min(k,4-k,1)))).toString(16).padStart(2,'0');};
  return '#'+f(5)+f(3)+f(1);
 };
 const hueMarker=document.createElement('div');hueMarker.style.cssText='position:absolute;top:-2px;bottom:-2px;width:2px;background:white;box-shadow:0 0 0 1px black;transform:translateX(-50%);display:none;';hueStrip.append(hueMarker);
 const moveReticle=()=>{reticle.style.left=x+'px';reticle.style.top=y+'px';};
 const sampledPosition=(u:number,v:number)=>{dot.style.left=(u*100)+'%';dot.style.top=(v*100)+'%';};
 moveReticle();
 const finish=(color?:string)=>{
  if(!cancelWallpaperPicker)return;
  cancelWallpaperPicker=cycleWallpaperPicker=acceptWallpaperPicker=rebaseWallpaperPicker=undefined;
  cancelAnimationFrame(frame);overlay.remove();
  if(color&&store.world===base&&store.presentationWorld===store.world)
   attempt(()=>store.change(world=>acApplyAppearance(world,edit(world,color))));
  showAppearancePreview(pickerView.previewAppearance(store.world));
 };
 cancelWallpaperPicker=()=>finish();
 rebaseWallpaperPicker=()=>{
  if(store.presentationWorld!==store.world){finish();return;}
  base=store.world;
  const color=manual?manualColor:last;
  if(color)showAppearancePreview(pickerView.previewAppearance(edit(base,color)));
 };
 const preview=()=>{
  frame=0;
  if(store.world!==base||store.presentationWorld!==store.world){finish();return;}
  try{
   const color=manual?manualColor:pickerView.session.pickColor(x,y);
   if(color){
    const sample=hsv(color);
    sampledPosition(manual?saturation:sample.s,1-(manual?value:sample.v));
    dot.style.backgroundColor=color;
   }
   if(color&&color!==last){last=color;showAppearancePreview(pickerView.previewAppearance(edit(base,color)));}
  }catch(error){finish();feedback(String(error));}
 };
 const refreshManual=()=>{
  manualColor=hex();reticle.style.background=`linear-gradient(to top,black,transparent),linear-gradient(to right,white,hsl(${hue} 100% 50%))`;
  hueMarker.style.left=(hue/360*100)+'%';sampledPosition(saturation,1-value);dot.style.backgroundColor=manualColor;
  if(!frame)frame=requestAnimationFrame(preview);
 };
 cycleWallpaperPicker=()=>{
  cancelAnimationFrame(frame);frame=0;drag=undefined;editingClick=false;dragMoved=false;
  if(!manual){
   try{
    const color=last;if(!color)return;
    const sample=hsv(color);hue=sample.h;saturation=sample.s;value=sample.v;manual=true;
    x=Math.max(86,Math.min(innerWidth-86,x));y=Math.max(86,Math.min(innerHeight-106,y));moveReticle();
    Object.assign(reticle.style,{width:'164px',height:'164px'});Object.assign(hueStrip.style,{bottom:'-18px',height:'12px'});
    dot.style.width=dot.style.height='8px';center.style.display='none';hueMarker.style.display='block';overlay.style.cursor='crosshair';refreshManual();
   }catch(error){finish();feedback(String(error));}
  }else{
   manual=false;x=mouseX;y=mouseY;moveReticle();
   Object.assign(reticle.style,{width:'28px',height:'28px',background:'transparent'});Object.assign(hueStrip.style,{bottom:'-1px',height:'2px'});
   dot.style.width=dot.style.height='4px';center.style.display='';hueMarker.style.display='none';overlay.style.cursor='none';preview();
  }
 };
 acceptWallpaperPicker=()=>{
  // Commit the displayed sample, not a new read of a potentially animated wallpaper.
  try{finish(last);}catch(error){finish();feedback(String(error));}
 };
 const adjustManual=(event:PointerEvent)=>{
  if(drag==='sv'){const box=reticle.getBoundingClientRect();saturation=clamp((event.clientX-box.left)/box.width);value=1-clamp((event.clientY-box.top)/box.height);}
  else if(drag==='hue'){const box=hueStrip.getBoundingClientRect();hue=360*clamp((event.clientX-box.left)/box.width);}
  refreshManual();
 };
 overlay.onpointermove=event=>{
  if(manual){mouseX=event.clientX;mouseY=event.clientY;if(drag){dragMoved=true;adjustManual(event);}return;}
  const speed=event.shiftKey ? 0.2 : 1;
  x=Math.max(0,Math.min(innerWidth-1,x+(event.clientX-mouseX)*speed));
  y=Math.max(0,Math.min(innerHeight-1,y+(event.clientY-mouseY)*speed));
  mouseX=event.clientX;mouseY=event.clientY;
  moveReticle();if(!frame)frame=requestAnimationFrame(preview);
 };
 // Keep the shield mounted through pointerup and click, so the
 // confirmation gesture cannot focus or activate the document underneath.
 overlay.onpointerdown=event=>{
  event.preventDefault();event.stopImmediatePropagation();
  if(event.button===0){
   overlay.setPointerCapture(event.pointerId);
   if(manual){
    const contains=(element:HTMLElement)=>{const box=element.getBoundingClientRect();return event.clientX>=box.left&&event.clientX<=box.right&&event.clientY>=box.top&&event.clientY<=box.bottom;};
    drag=contains(hueStrip)?'hue':contains(reticle)?'sv':undefined;editingClick=!!drag;dragMoved=false;
    if(drag)adjustManual(event);
   }
  }
 };
 overlay.onpointerup=event=>{event.preventDefault();event.stopImmediatePropagation();drag=undefined;};
 overlay.onpointercancel=()=>finish();
 overlay.onclick=event=>{
  event.preventDefault();event.stopImmediatePropagation();
  if(manual&&editingClick&&dragMoved){editingClick=false;return;}
  if(manual){finish(manualColor);return;}
  acceptWallpaperPicker?.();
 };
 overlay.oncontextmenu=event=>{event.preventDefault();finish();};
 preview();
}
// Status-only browser input diagnostics must not rebuild the scene or forms.
window.addEventListener(SYSTEM_MESSAGE,event=>{showSystemMessage((event as CustomEvent<string>).detail);});
void finishBuilderPreview();
function attempt(action: () => void) { try { universalHistory.transaction(()=>{view?.commitSelection();action();}); } catch (error) { feedback(error instanceof Error ? error.message : String(error)); } }
function nativeSliderSettings(world:World){
 const rule=world.appearance?.imageColors?.default;
 // The independent slider-text limit must be resolved even while its AC carrier is inactive.
 return resolvedInkSettings(world,rule?.imageV2);
}
function renderClose() { disposeTools?.();disposeTools=undefined;tools.hidden = true;if(store.presentationWorld!==store.world){refresh();return;}updateSpatialInk?.(store.world);updateUIAppearance(store.world.appearance,worldTextPaint(store.world),false,nativeSliderSettings(store.world));for(const document of documents.values())document?.previewAppearance(store.world); view?.update(store.world, selectedOrigins(), shown, selection.targets.filter((target): target is Edge => !isNode(target))); }
function close(){if(viewHistory.rendering){renderClose();return;}viewHistory.hideMenu();}
const menuFactories=new Map<string,(args:unknown[])=>void>();
function defineMenu<Args extends unknown[]>(kind:string,render:(...args:Args)=>void,atCursor=false,dismissOnOutside=true){
 menuFactories.set(kind,args=>render(...args as Args));
 return(...args:Args)=>{if(viewHistory.rendering){render(...args);return;}if(atCursor)menuPoint={...cursorPosition()};viewHistory.menu({kind,args,dismissOnOutside,point:{...menuPoint},selection:selection.targets as Target[]});};
}
function pick(origin: Origin, extend = false, toggle = false) { universalHistory.activeContext=`node:${key(origin)}`;universalHistory.contextPath=['omnium',universalHistory.activeContext]; selection.pick(origin, extend, toggle);followSelectionOrigin();refresh(); }
function selectedNodes(world: World) { const ids=new Set(selectedOrigins().map(key));return world.nodes.filter(node=>ids.has(key(node.origin))); }
let comparisonTransition=false;
const view = (() => {
  try {
    return createWorld(element('world'), {
      toggleAllContent(){store.change(world=>{world.settings??={latticeScale:1,names:'selection'};world.settings.names=world.settings.names==='all'?'selection':'all';});},
      aiReviewCounts:(origin,source)=>({owner:source?connectedChatSession.forConnection(origin,source).length:connectedChatSession.forOwner(origin).length,source:connectedChatSession.forSource(origin).length}),
      subscribeAIReviews:listener=>connectedChatSession.subscribeAll(listener),
      cameraChanged:state=>{if(!comparisonTransition)store.setCamera(state);},
      saveMainCamera:state=>store.saveMainCamera(state),
      placeOrigin(plan){attempt(()=>store.change(world=>{const reference=view!.reference,directions=planarOriginDirections(reference.directions,activeWorldAxes(reference)),frame=setSpatialOrigin(world,plan.anchor,plan.position,plan.right,plan.up,'camera');frame.directions=structuredClone(directions);frame.activeAxes=sideAxes(directions.sides!);delete frame.packing;if(plan.aim)aimFramePoint(world,frame.id,plan.aim);}));},
      originChord(){if(pointerActivation()==='gesture:origin-rotation'){releaseShortcuts.consume(originShortcutBinding());return true;}const binding=originShortcutBinding();if(!releaseShortcuts.held(binding))return false;releaseShortcuts.consume(binding);return true;},
      degreeActive:()=>worldDegreeSession.active(),
      committedSelection:()=>selection.committed.filter(isNode),
      hover(origin,edge){selection.hover(edge??origin);return selectedOrigins();},
      pick, picking: () => selection.requesting,
      range(origins, extend) { if (!selection.requesting) { selection.hover(undefined);selection.set(extend ? [...selection.committed.filter(isNode), ...origins] : origins);followSelectionOrigin();refresh(); } },
      clear() {
        if (selection.requesting) return;
        // Both menu teardown and selection refresh update the entire world.
        if (viewHistory.state.menu || !tools.hidden) viewHistory.hideMenu(true);
        if (selection.targets.length) { selection.clear(); refresh(); }
      },
      menu(origin, point, edge) { if (selection.requesting) {if(edge)selection.cancel();else return;} if(edge)selection.set([edge]);else if(origin)selection.set(selection.has(origin)?selectedOrigins():[origin]);else if(selection.committed.length<2)selection.clear(); menuPoint = point; refresh(); context(undefined,origin,edge); },
      navigationSettings:()=>openNavigation(),
      rotateCommit(nodes,frame){store.change(world=>{if(nodes.size){applyGroupTargets(world,new Map([...nodes].map(([id,n])=>[id,n.position])));for(const node of world.nodes){const next=nodes.get(key(node.origin));if(next)node.orientation={...next.orientation};}}if(frame){const found=world.axes?.find(f=>f.id===frame.id);if(!found&&frame.id==='@user'){const basis=view!.frameBasis();const created=setSpatialOrigin(world,undefined,frame.state.origin,basis.right,basis.up);Object.assign(created,frame.state,{directed:true});}else if(!found)throw Error('The frame was removed.');else Object.assign(found,frame.state,{directed:true});}});},
      transform(origins,rotation,pivot,layout){store.change(world=>transformNodes(world,origins,rotation,pivot,layout));},
      groupMove(targets){store.change(world=>{applyGroupTargets(world,targets);});followSelectionOrigin();},
      move(origins, delta) { store.change(world => {translate(view!.operationWorld(world), origins, delta);});followSelectionOrigin(); },
      connectDrag(source,target,position){let child:Origin|undefined;store.change(world=>{child=connectNodes(world,source,target,position);});if(child)selection.set([child]);refresh();},
      adopt(origins, owner, delta) { store.change(world => adoptNodes(view!.operationWorld(world), origins, owner, delta)); },
      park(origin, position,origins) { message = ''; store.change(world => {const node=locate(world,origin)!;translate(view!.operationWorld(world),origins,position.map((v,i)=>v-node.position[i]) as Vec3);});followSelectionOrigin(); return store.world; },
      paint(positions,source,axis,parent){store.change(world=>{paintNodes(world,positions,source,axis,parent);});},
      selectionOrigin(ids,position){assignOrigin(ids[0],position);},
      nodeOrigin(origin){assignOrigin(origin,locate(store.world,origin)!.position);},
      origin(id,position){const frame=store.world.axes?.find(frame=>frame.id===id)??view?.reference;if(frame)assignOrigin(frame.ends[0],position);},
      axis(first,second,up){store.change(world=>{createAxis(world,first,second,up);});selection.clear();refresh();},
      slot(origins,axis,point){store.change(world=>{slotNode(view!.operationWorld(world),origins[0],axis,point,origins);});},
      focusAxis(id){selection.clear();store.change(world=>{world.activeAxis=id;});},
      connect(origin){connectNode(origin);},
      hierarchy(origins,nextOnly=false,contentOnly=false){if(contentOnly)return hierarchyAction(store.world,origins,nextOnly,true);let affected:Origin[]=[];store.change(world=>{affected=hierarchyAction(world,origins,nextOnly);});return affected;},
      subtree(origin,nextOnly=false) { store.change(world => nextOnly?toggleChildLevel(world,origin):toggleSubtree(world, origin)); },
      edge(edge) { selection.cancel();selection.set([edge]); refresh(); reconnectEdge(edge); },
      feedback,
    });
  } catch { status.textContent = 'The 3D renderer could not start. WebGL is required; your saved world is preserved.'; return undefined; }
})();

function selectedFunctionalNode(){return functionalSelection(store.world,selection.committed.filter(isNode),view?.hoveredOrigin);}
function adjustFunctionalDegree(){
 const node=selectedFunctionalNode();if(!view)return;if(!node)throw Error('Point at or select an intensity child (% or −) first.');
 if(store.presentationWorld!==store.world)throw Error('Exit comparison before editing.');
 if(view.inputContext!=='world')throw Error('Finish the current world operation first.');
 worldDegreeSession.cancel();selection.hover(undefined);selection.set([node.origin]);renderClose();view.focusInput();
 const binding=functionalDegree(store.world,node)!;
 const point=cursorPosition();
 const restore=()=>{showAppearancePreview(view.previewAppearance(store.world));statusText.data=store.message||message;};
 const gesture=createScalarDegreeHover({kind:'number',min:binding.min,max:binding.max,step:binding.step},binding.value,n=>{
  try{showAppearancePreview(view.previewAppearance(binding.preview(store.world,n)));statusText.data=node.label+' '+binding.format(n)+' · Click to confirm · Esc to cancel';}
  catch(error){worldDegreeSession.cancel();feedback(String(error));}
 },n=>{
  try{if(n!==binding.value)universalHistory.transaction(()=>store.change(w=>binding.commit(w,n)));restore();}
  catch(error){restore();feedback(String(error));}
 },restore);
 if(gesture){worldDegreeSession.enter({},gesture,point.x,point.y);statusText.data=node.label+' '+binding.format(binding.value)+' · Move mouse · Click to confirm';}
}
function previewPaint(target:VisualTarget,origins:readonly Origin[],patch?:Paint,mode:'manual'|'automatic'='manual'){
 if(store.presentationWorld!==store.world)return;
 showAppearancePreview(view?.previewPaint(target,origins,patch,mode)??store.world);
}
function showAppearancePreview(candidate:World){
 if(store.presentationWorld!==store.world)return;
 updateSpatialInk?.(candidate);
 updateUIAppearance(candidate.appearance,worldTextPaint(candidate),candidate!==store.world,nativeSliderSettings(candidate));for(const document of documents.values())document?.previewAppearance(candidate);
}
let comparisonCamera:ReturnType<NonNullable<typeof view>['cameraState']>|undefined;
function refresh(reason?:'document') {
  const world=store.presentationWorld,comparing=world!==store.world,entering=comparing&&!comparisonCamera,leaving=!comparing&&!!comparisonCamera;
  if(entering)comparisonCamera=view?.cameraState();
  refreshContextActions();
  requestFormSync();
  updateUIAppearance(world.appearance,worldTextPaint(world),false,nativeSliderSettings(world));
  for (const document of documents.values()) document?.refreshAppearance();
  const query = nodeSearchScope==='names'?search.value.trim().toLocaleLowerCase():'';
  const atlas=visibleInAtlas(world);
  shown = query ? searchNodeNames(world.nodes,query,nodeSearchOriginKeys) : atlas;
  if(atlas&&shown)shown=new Set([...shown].filter(id=>atlas.has(id)));
  const exists=(target:Target)=>isNode(target) ? !!locate(world, target) : target.kind === 'part' ? !!locate(world, target.owner)?.parts[target.index] : target.kind === 'variant' ? !!locate(world,target.owner)?.variantOf : target.kind === 'child'?!!locate(world,target.child)?.parent&&sameOrigin(locate(world,target.child)!.parent!,target.owner):!!world.relationships?.[target.index];
  if(!comparing)selection.retain(exists);
  if(reason==='document'&&!comparing&&!leaving)view?.documentChanged(world);else view?.update(world, selectedOrigins().filter(exists), shown, selection.targets.filter((target): target is Edge => !isNode(target)&&exists(target)));
  if((entering||leaving)&&comparisonCamera)view?.restoreComparisonCamera(comparisonCamera);
  if(leaving)comparisonCamera=undefined;
  if (view){statusText.data=store.message||message;reloadModuleButton.hidden=!reloadForModule;}
}
store.subscribe(refresh);
store.subscribePresentation(()=>{comparisonTransition=true;try{refresh();}finally{comparisonTransition=false;}});
store.subscribeReplace(()=>{builderTitles.clear();builderUnread.clear();connectedChatSession.clear();worldDegreeSession.cancel();view?.restoreCamera(store.world.camera);});
universalHistory.subscribe(requestFormSync,owners=>!owners?.every(owner=>owner==='ui.geometry'||owner.startsWith('panel:')));
function open(title: string,scopeSearch?:(query:string)=>void,globalOnly=false) {
  disposeTools?.();disposeTools=undefined;tools.replaceChildren(); tools.hidden = false;
  const row = document.createElement('div'); row.className = 'title';
  const caption = document.createElement('span'); caption.textContent = title;
  const back = document.createElement('button'); back.textContent = '×'; back.setAttribute('aria-label', 'Close'); back.onclick = close;
  row.append(caption, back); tools.append(row);windowDrag(tools,row,()=>{menuPoint={x:parseFloat(tools.style.left)||0,y:parseFloat(tools.style.top)||0};});
  const find = document.createElement('input'); find.type = 'search';find.value=viewHistory.state.menu?.query??''; find.placeholder = globalOnly?'Global search…':'Section search…'; find.setAttribute('aria-label',globalOnly?'Global search':'Search current section');
  const globalResults=document.createElement('div');globalResults.className='settings-search-results';
  const filter = () => {
    const query = find.value.trim().toLocaleLowerCase();viewHistory.query(find.value);
    if(scopeSearch){scopeSearch(find.value);positionMenu();return;}
    for (const item of Array.from(tools.children)) if (item instanceof HTMLButtonElement) item.hidden = item.dataset.searchOnly === 'true' && !query || !!query && !`${item.textContent} ${item.dataset.keywords ?? ''}`.toLocaleLowerCase().includes(query);
    for(const form of tools.querySelectorAll('form'))if(!globalResults.contains(form))for(const row of form.children)if(row instanceof HTMLElement)row.hidden=!!query&&!searchMatches(row.textContent??'',query);
    globalResults.replaceChildren();
    positionMenu();
  };
  find.oninput = filter;
  find.onkeydown = event => { if (event.key === 'Enter') { const match = Array.from(tools.children).find(item => item instanceof HTMLButtonElement && !item.hidden) as HTMLButtonElement | undefined; if (match) { event.preventDefault(); match.click(); } } };
  const searchRow=document.createElement('div');searchRow.className='menu-searches';searchRow.append(find);if(!globalOnly){const globalFind=document.createElement('input');globalFind.type='search';globalFind.placeholder='Global search…';globalFind.setAttribute('aria-label','Global search');let globalRender:ReturnType<typeof searchRenderer>|undefined;globalFind.oninput=()=>{if(globalFind.value.trim()){globalRender??=searchRenderer(globalResults);globalRender(globalFind.value);}else globalResults.replaceChildren();positionMenu();};searchRow.prepend(globalFind);}tools.append(searchRow,globalResults);
  requestAnimationFrame(() => { if (!find.isConnected) return; filter(); });
  positionMenu();return find;
}
function positionMenu() {
  requestAnimationFrame(() => {
    tools.style.left = `${Math.max(8, Math.min(menuPoint.x, innerWidth - tools.offsetWidth - 8))}px`;
    tools.style.top = `${Math.max(8, Math.min(menuPoint.y, innerHeight - tools.offsetHeight - 8))}px`;
  });
}
function shortcutCaption(control:HTMLElement,label:string,defaultKey?:string){
 if(defaultKey){control.dataset.shortcutLabel=label;control.dataset.worldShortcut=defaultKey;}
 const binding=defaultKey?(worldBinding(defaultKey)||(!normalizeShortcut(defaultKey)?defaultKey:'')):'';control.textContent=binding?`${label} (${binding})`:label;
}
function button(label: string, action: () => void, parent = tools, defaultKey?:string) {
  const b = document.createElement('button'); shortcutCaption(b,label,defaultKey); b.onclick = () => attempt(action); parent.append(b); return b;
}
const editCapability=defineMenu('capability',(capabilityKey: string)=>{
  const origins = [...selectedOrigins()], first = locate(store.world, origins[0]); if (!first) return;
  const capability = capabilities(resolveNodeSettings(store.world,inherited(first, store.world))).find(item => item.key === capabilityKey); if (!capability) return;
  open(capability.label);
  const form = document.createElement('form'), inputs: HTMLInputElement[] = [];
  for (const binding of capability.properties) {
    const entry = field({ ...binding.property, label: `${capabilityKey === 'move' && origins.length > 1 ? 'Δ' : ''}${binding.property.label}` }, capabilityKey === 'move' && origins.length > 1 ? 0 : binding.read());
    const input = entry.input as HTMLInputElement;
    if (input.type === 'text') input.maxLength = 160;
    inputs.push(input); form.append(entry.row);
  }
  const start = [...first.position];
  const apply = (world: World) => {
    if (capabilityKey === 'move') {
      const before = locate(world, origins[0])!.position;
      translate(world, origins, inputs.map((input, axis) => Number(input.value) - (origins.length === 1 ? before[axis] : before[axis] - start[axis])) as Vec3);
    } else for (const origin of origins) {
      const node = locate(world, origin); if (!node) continue;
      const coupled = capabilities(node).find(item => item.key === capabilityKey)!;
      coupled.properties.forEach((binding, i) => binding.write(inputs[i].value));
      if (node.variantOf) node.overrides = [...new Set([...(node.overrides ?? []), ...coupled.properties.map(binding => binding.property.key)])];
    }
  };
  liveForm(form, group => attempt(() => store.change(apply, group)),()=>{close();view?.focusInput();});
  watchFields(form,inputs.map((input,index)=>({input,read:()=>{const node=locate(store.world,origins[0]);if(!node)return undefined;if(capabilityKey==='move'&&origins.length>1)return node.position[index]-start[index];return capabilities(resolveNodeSettings(store.world,inherited(node,store.world))).find(c=>c.key===capabilityKey)?.properties[index].read();}})));
  tools.append(form); positionMenu(); inputs[0].focus(); if (inputs[0].type === 'text') inputs[0].select();
});
function toggleOriginAxis(axis:number,sign?:1|-1){const frame=view?.reference;if(!frame)return;changeOriginDirections(toggleOriginSide(frame.directions??DEFAULT_ORIGIN_DIRECTIONS,activeWorldAxes(frame),axis,sign));}
function changeOriginDirections(next:OriginDirections){store.change(world=>{const frame=view?.reference;if(!frame)return;const saved=world.axes?.find(f=>f.id===frame.id);if(saved){saved.directions=structuredClone(next);saved.activeAxes=sideAxes(next.sides??[]);}else world.userDirections=structuredClone(next);});}
const openOriginDirections=defineMenu('origin-directions',()=>{if(!view)return;open('Origin directions');const host=document.createElement('div');tools.append(host);void loadEditor(()=>import('./ui/originDirections.tsx')).then(({mountOriginDirections})=>{if(!host.isConnected)return;disposeTools=mountOriginDirections(host,()=>view!.reference,store.subscribe,changeOriginDirections,()=>store.world,(axis,sign)=>attempt(()=>toggleOriginAxis(axis,sign)));positionMenu();}).catch(error=>feedback(String(error)));positionMenu();},false,false);
function toggleOriginSymmetry(){if(!view)return;const directions=view.reference.directions??DEFAULT_ORIGIN_DIRECTIONS;changeOriginDirections({...directions,symmetry:!directions.symmetry});openOriginDirections();}
function editLabel(){
 selection.commitTargets();
 const edge=selection.targets.find((target):target is Edge=>!isNode(target));if(edge){edgeContext(edge);const input=tools.querySelector<HTMLInputElement>('form input[type=text]');input?.focus();input?.select();return;}
 const hovered=view?.hoveredOrigin;view?.cancel();
 if(hovered&&selectedOrigins().length<2&&!selection.has(hovered))pick(hovered);
 if(!selectedOrigins().length){feedback('Point to or select a node to name.');return;}
 editCapability('label');
}
function reference(mode: Binding['mode']) {
  const owners = [...selectedOrigins()]; close();
  selection.request(target => {
    if (!isNode(target)) return false;
    try {
      store.change(world => {
        const node = locate(world, target); if (!node) throw new Error('Target is no longer available.');
        const binding = bind(node, mode, world);
        for (const origin of owners) {
          const owner = locate(world, origin); if (!owner) throw new Error('Composition is no longer available.');
          owner.parts.push(structuredClone(binding));
        }
      });
      message = ''; return true;
    } catch (error) { message = error instanceof Error ? error.message : String(error); return false; }
  });
  message = 'Choose a component · Esc cancels'; refresh();
}
function followSelectionOrigin(){const group=selection.committed.filter(isNode);if(group.length>1)assignOrigin(group[0],selectionCenter(store.world,group));}
function assignOrigin(anchor:Origin|undefined,position:Vec3){const basis=view!.frameBasis(),axes=[...activeWorldAxes(view!.reference)],directions=view!.reference.directions;store.change(world=>{const frame=setSpatialOrigin(world,anchor,position,basis.right,basis.up);frame.activeAxes=axes;delete frame.packing;if(directions)frame.directions=structuredClone(directions);});}
function focusSelection(){view?.positionUser();}
function relationFrame(origin?:Origin){
 const world=store.world,active=world.axes?.find(frame=>frame.id===world.activeAxis),anchor=origin??active?.ends[0];
 return active?.ends.length===2&&(!origin||active.ends.some(end=>sameOrigin(end,origin)))?active:[...(world.axes??[])].reverse().find(frame=>frame.ends.length===2&&anchor&&frame.ends.some(end=>sameOrigin(end,anchor)));
}
function enterNodePerspective(origin:Origin){
 const relation=relationFrame(origin);if(!view||!relation)return;view.enterNode(origin,relation.id);
}
function aimOrigin(target?:Origin|Vec3){const point=target??view?.originAimPoint();let id=store.world.activeAxis;if(!id&&view){const reference=view.reference,basis=view.frameBasis();store.change(world=>{const frame=setSpatialOrigin(world,undefined,axisCenter(world,reference),basis.right,basis.up);frame.directions=structuredClone(reference.directions);frame.activeAxes=[...activeWorldAxes(reference)];});id=store.world.activeAxis;}if(!id)return;if(point){store.change(world=>Array.isArray(point)?aimFramePoint(world,id!,point as Vec3):aimFrame(world,id!,point));return;}requestNode(node=>store.change(world=>aimFrame(world,id!,node)));}

const openBrush=defineMenu('brush',()=>{
 open('Brush');let unit:Brush|undefined=store.world.brush?.unit;
 const form=document.createElement('form'),input=document.createElement('input'),count=document.createElement('output');input.type='text';input.setAttribute('aria-label','Brush geometry');input.placeholder='2×2×2 / sphere 2';
 const current=store.world.brush??SINGLE_BRUSH;input.value=current.kind==='cube'?current.size.join('×'):`sphere ${current.radius}`;
 const render=()=>{try{const brush=parseBrush(input.value,unit);count.textContent=`${brushShape(brush).points.length} nodes${unit?' · composed':''}`;}catch(error){count.textContent=error instanceof Error?error.message:String(error);}};
 input.oninput=render;form.append(input,count);tools.append(form);
 form.onsubmit=event=>{event.preventDefault();attempt(()=>{const brush=parseBrush(input.value,unit);store.change(world=>{world.brush=brush;});close();view?.focusInput();});};
 button('Apply',()=>form.requestSubmit());
 button('Use as unit',()=>attempt(()=>{unit=parseBrush(input.value,unit);input.value='1';render();}));
 button('Reset unit',()=>{unit=undefined;input.value='1';render();});render();input.focus();input.select();positionMenu();
});
const parts=defineMenu('parts',()=>{
  const origin = selectedOrigins()[0], node = origin && locate(store.world, origin); if (!node) return;
  open(node.label || 'Composition');
  if (!node.parts.length) { const text = document.createElement('div'); text.className = 'muted'; text.textContent = '•'; tools.append(text); }
  node.parts.forEach((binding, index) => {
    const row = document.createElement('div'); row.className = 'part';
    const targets = resolve(binding, store.world), mark = binding.mode === 'follow' ? '↫' : binding.mode === 'position' ? '●' : '⚬';
    const target = button(`${index + 1} ${mark} ${targets.length ? targets.map(n => n.label || '•').join(', ') : 'Unresolved'}`, () => {
      if (targets.length) { selection.set(targets.map(node => node.origin)); close(); refresh(); }
    }, row); target.className = `target${targets.length ? '' : ' warning'}`;
    for (const [symbol, offset] of [['↑', -1], ['↓', 1]] as const) {
      const b = button(symbol, () => { store.change(world => { const owner = locate(world, origin)!; const [part] = owner.parts.splice(index, 1); owner.parts.splice(index + offset, 0, part); }); parts(); }, row);
      b.disabled = index + offset < 0 || index + offset >= node.parts.length;
    }
    button('×', () => { store.change(world => { locate(world, origin)!.parts.splice(index, 1); }); parts(); }, row);
    tools.append(row);
  });
  button('Include…', chooseReference); positionMenu();
});
const chooseReference=defineMenu('include',()=>{
  open('Reference');
  button('↫ Follow chosen structure', () => reference('follow'));
  button('● Match this position', () => reference('position'));
  button('⚬ Shared structure', () => reference('structure'));
});
function remove() {
  store.change(world => {
    for (const edge of selection.targets.filter((value): value is Edge => !isNode(value)).sort((a,b) => ('index' in b?b.index:-1)-('index' in a?a.index:-1))) {
      if (edge.kind === 'relationship') world.relationships?.splice(edge.index,1);
      else if (edge.kind === 'variant') detachNode(world,edge.owner);
      else if(edge.kind==='child')detachNode(world,edge.child);
      else locate(world,edge.owner)?.parts.splice(edge.index,1);
    }
    removeNodes(world, selectedOrigins());
  });
  selection.hover(undefined);selection.clear(); close(); refresh();
}
const composers=new Set<ReturnType<typeof composerPanel>>(),openingComposers=new Set<string>();
function openComposer(origin?:Origin,restore?:ViewSpec){
 renderClose();if(origin){const node=locate(store.world,origin);if(node?.visual?.omnicEntityId&&!node.omnic&&!node.omnicEdits)origin=JSON.parse(node.visual.omnicEntityId);}
 for(const composer of composers)if(!composer.root.isConnected)composers.delete(composer);
 const existing=[...composers].find(c=>origin&&c.origin?sameOrigin(origin,c.origin):!origin&&!c.origin);if(existing){close();existing.root.focus();return;}
 const id=origin?key(origin):'new';if(openingComposers.has(id))return;openingComposers.add(id);const epoch=documentEpoch,actionId=universalHistory.currentActionId;
 void loadEditor(()=>import('./omnic/editor.ts')).then(({composerPanel})=>{if(epoch!==documentEpoch||origin&&!locate(store.world,origin)||restore&&!viewHistory.wants(restore))return;viewHistory.perform(()=>{if(!restore){const point=cursorPosition();updateNativeLayout(layout=>({...layout,windows:{...layout.windows,'omnic-composer':{...(layout.windows['omnic-composer']??{width:360,height:360,collapsed:false,pinned:false}),x:point.x,y:point.y,closed:false}}}));}const spec=restore??viewHistory.reserve({kind:'composer'});const composer=composerPanel({historyScope:`window:${spec.instance}`,restorePlacement:true,makeRoomOnOpen:!restore,openingActionId:actionId,library:openLibrary,surface:surface=>view?.editOmnic(surface)??(()=>{}),redraw:()=>view?.request(),read:()=>store.world,change:store.change,select:origin=>{const node=locate(store.world,origin);if(node?.variantOf)view?.variants(node.variantOf,true);pick(origin);},feedback,subscribe:store.subscribe},origin);composers.add(composer);viewHistory.adopt(`composer:${key(composer.origin!)}`,{...spec,args:[composer.origin]},composer,restore);},actionId);}).catch(error=>{viewHistory.failed(restore,error);feedback(String(error));}).finally(()=>openingComposers.delete(id));
}
let library:ReturnType<typeof libraryPanel>|undefined,openingLibrary=false;
function openLibrary(restore?:ViewSpec){renderClose();if(library?.root.isConnected){close();library.root.focus();return;}if(openingLibrary)return;openingLibrary=true;const epoch=documentEpoch,actionId=universalHistory.currentActionId;
 void loadEditor(()=>import('./omnic/library.ts')).then(({libraryPanel})=>{if(epoch!==documentEpoch||restore&&!viewHistory.wants(restore))return;viewHistory.perform(()=>{const spec=restore??viewHistory.reserve({kind:'library'});library=libraryPanel({read:()=>store.world,change:store.change,open:origin=>openComposer(origin),focus:origin=>{pick(origin);view?.focus([origin],true);},feedback,subscribe:store.subscribe},`window:${spec.instance}`);viewHistory.adopt('library',spec,library,restore);},actionId);}).catch(error=>{viewHistory.failed(restore,error);feedback(String(error));}).finally(()=>{openingLibrary=false;});
}

// The unused first argument keeps saved context-menu view descriptors readable.
const context=defineMenu('context',(_position: Vec3|undefined,origin?:Origin,edge?:Edge)=>{
  if (edge) { edgeContext(edge); return; }
  open(origin ? `${selectedOrigins().length} selected` : 'Omnium');
  if (!origin) { button('Create structure', () => {close();view?.toggleCreation();},tools,'W'); button('Omnic',()=>openComposer(undefined)); button('Library · Atlas',openLibrary); button('👁', appearance).setAttribute('aria-label', 'Appearance'); return; }
  const node = selectedNodes(store.world)[0]; if (!node) return;
  if(selectedOrigins().length===1&&hasFunctionalDegree(node))button('Adjust value · '+functionalCaption(store.world,node),adjustFunctionalDegree,tools,'-');
  for (const capability of capabilities(node).filter(c => !['color','carrier','move'].includes(c.key))) button(capability.label, () => editCapability(capability.key),tools,capability.key==='label'?'L':undefined);
  button('👁', appearance).setAttribute('aria-label', 'Appearance');
  for (const capability of capabilities(node).filter(c => ['color','carrier'].includes(c.key))) {
    const shortcut = button(`👁 ${capability.label}`, () => editCapability(capability.key)); shortcut.dataset.searchOnly = 'true'; shortcut.dataset.keywords = capability.properties.map(p => p.property.label).join(' ');
  }
  if (selectedOrigins().length === 1) { const shortcut = button('👁 Visual', visuals); shortcut.dataset.searchOnly = 'true'; shortcut.dataset.keywords = 'image SVG GLB character size text'; }
  if (selectedOrigins().length === 1) { button('Omnic',()=>openComposer(selectedOrigins()[0])); button('Library · Atlas',openLibrary); button('Composition', parts); button('Document', openDocument,tools,'D'); button('Node tools…', nodeTools); }
  if(import.meta.env.DEV&&['127.0.0.1','localhost','[::1]'].includes(location.hostname))button('AI',()=>{
    const origins=[...selectedOrigins()];let ai:Origin|undefined;
    store.change(world=>{ai=createConnectedChat(world,origins);});
    if(ai){selection.set([ai]);close();refresh();openDocument(ai);}
  });
  button('Include…', chooseReference);
  button(node.invariant ? '⚬ Release invariant' : '⚬ Activate invariant', () => {
    if(!node.invariant&&!node.parts.length&&!node.omnic&&!node.omnicEdits){openComposer(node.origin);return;}
    store.change(world => { for (const target of selectedNodes(world)) setInvariant(world, target, !node.invariant); }); close();
  });
  for (const [name, action] of [['Scene', openScene], ['World', worldControls]] as const) { const shortcut = button(`👁 ${name}`, action); shortcut.dataset.searchOnly = 'true'; }
  button('Position User', () => {focusSelection();close();},tools,'P');
  if(relationFrame(selectedOrigins()[0]))button('View from node',()=>{enterNodePerspective(selectedOrigins()[0]);close();});
});
const immersive=createImmersiveMode({
 keyboard:(navigator as Navigator&{keyboard?:KeyboardLock}).keyboard,
 fullscreen:()=>!!document.fullscreenElement,
 enter:()=>document.documentElement.requestFullscreen(),exit:()=>document.exitFullscreen(),
 changed:()=>{requestFormSync();for(const control of document.querySelectorAll<HTMLButtonElement>('[data-immersive-mode]')){control.textContent=immersiveLabel();control.disabled=immersive.phase==='entering'||immersive.phase==='leaving';}},
});
function immersiveLabel(){return immersive.phase==='entering'?'Starting immersive mode…':`${immersive.phase==='active'?'Exit':'Enter'} immersive mode · ${worldBinding('F11')||'—'}`;}
function immersiveAction():SearchAction{return {label:immersiveLabel(),keywords:'world immersive fullscreen keyboard lock chrome ctrl f4 f11',available:immersive.supported,run:()=>{if(immersive.phase==='off')enableBrowserShortcuts(false);void (immersive.phase==='active'?immersive.leave():immersive.enter()).catch(error=>feedback(error.message));}};}
function xrAction():SearchAction{return {label:'Enter VR · controller preview',keywords:'webxr quest controller mouse immersive virtual reality',available:!!view?.xrSupported,run:()=>{close();void view?.enterXR()?.catch(error=>feedback(error instanceof Error?error.message:String(error)));}};}
document.addEventListener('fullscreenchange',()=>immersive.fullscreenChanged());
window.addEventListener('pagehide',()=>{void immersive.leave().catch(()=>{});void view?.leaveXR()?.catch(()=>{});});
// Probe once before the key gesture: requestSession must run on that gesture, not after an awaited support check.
let xrShortcutSupported=false;
if(view?.xrSupported)void navigator.xr?.isSessionSupported('immersive-vr').then(supported=>{xrShortcutSupported=supported;}).catch(()=>{});
// Capture F11 before local handlers; prefer real VR where supported, otherwise keep desktop fullscreen and keyboard lock.
window.addEventListener('keydown',event=>{if((xrShortcutSupported||immersive.supported)&&!browserShortcutsEnabled())handleImmersiveShortcut(event,()=>{if(xrShortcutSupported)xrAction().run();else immersiveAction().run();},worldBinding('F11'));},true);
const settingsCatalog=createSettingsCatalog<SearchSetting>();
const worldSettings=settingsCatalog.define('world',()=>[
    {label:'Lattice scale',keywords:'world lattice',definition:{key:'latticeScale',label:'Lattice scale',kind:'number' as const,min:1e-9},read:()=>store.world.settings?.latticeScale??1,write:(world:World,value:string|number|boolean)=>{world.settings??={latticeScale:1,names:'expanded'};world.settings.latticeScale=Number(value);}},
    {label:'Content view',keywords:'world names labels glyph contents visibility contour expansion all on off focused selection v shortcut',definition:{key:'names',label:'Content view',kind:'toggle'},read:()=>store.world.settings?.names==='all',write:(world:World,value:Value)=>{world.settings??={latticeScale:1,names:'expanded'};world.settings.names=value?'all':'selection';}},
    {label:'Browser shortcuts',keywords:'world browser chrome keyboard shortcuts',definition:{key:'browserShortcuts',label:'Browser shortcuts',kind:'toggle'},read:browserShortcutsEnabled,set:value=>{enableBrowserShortcuts(Boolean(value));if(value)void immersive.leave().catch(error=>feedback(error.message));}},
    {label:'Performance overlay',keywords:'world fps frame time interval monitor stats latency',definition:{key:'performanceOverlay',label:'Performance overlay',kind:'toggle'},read:performanceOverlay.enabled,set:value=>performanceOverlay.setEnabled(Boolean(value))},
]);

function hierarchyShortcut(nextOnly=false){view?.toggleHierarchy(nextOnly);}
window.addEventListener('keydown',event=>{
 const target=event.target,typing=target instanceof Element&&!!target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],.cm-editor,[data-input-owner]');
 if(!typing&&matchesShortcut(event,worldBinding('Shift+V'))){event.preventDefault();event.stopImmediatePropagation();if(!event.repeat)attempt(()=>view?.toggleHierarchyIsolation());return;}
 handleContentViewShortcut(event,typing,()=>attempt(()=>view?.toggleContentView()),worldBinding('V'),view?.selectingRange);
},true);
const historySettings=settingsCatalog.define('history',()=>[
    {label:'History · Scope',keywords:'history scope selective context categories recent all actions',definition:HISTORY_MODE,read:()=>universalHistory.options.mode,set:value=>universalHistory.configure({mode:value as typeof universalHistory.options.mode})},
    {label:'History · Steps',keywords:'history undo redo count steps',definition:HISTORY_STEPS,read:()=>universalHistory.options.steps,set:value=>universalHistory.configure({steps:Number(value)})},
    ...HISTORY_CATEGORIES.map(id=>({label:`History · ${id}`,keywords:'history selected categories filter',definition:{key:`history.${id}`,label:id==='omnium'?'Nodes / documents':id,kind:'toggle' as const},read:()=>universalHistory.options.categories.includes(id),set:(value:Value)=>universalHistory.configure({categories:value?[...new Set([...universalHistory.options.categories,id])]:universalHistory.options.categories.filter(category=>category!==id)})})),
]);
const navigationSettings=settingsCatalog.define('navigation',()=>NAVIGATION_PROPERTIES.map(definition=>({label:`Camera · ${definition.label}`,keywords:'world navigation 3d rotation',definition,read:()=>({...NAV_DEFAULTS,...store.world.settings?.navigation})[definition.key.slice('navigation.'.length) as keyof NavigationOptions],write:(world:World,value:Value)=>{world.settings??={latticeScale:1,names:'expanded'};world.settings.navigation={...NAV_DEFAULTS,...world.settings.navigation,[definition.key.slice('navigation.'.length)]:value};}})));
settingsCatalog.define('workspace',searchSettingsEntries);
function searchSettingsEntries(){
  const origins=[...selectedOrigins()],selected=origins[0]&&locate(store.world,origins[0]);
  let nodeWorld=store.world,nodeCapabilities=selected?capabilities(resolveNodeSettings(store.world,inherited(selected,store.world))):[];
  const readNode=(key:string,index:number)=>{if(nodeWorld!==store.world){nodeWorld=store.world;const node=locate(nodeWorld,origins[0]);nodeCapabilities=node?capabilities(resolveNodeSettings(nodeWorld,inherited(node,nodeWorld))):[];}return nodeCapabilities.find(c=>c.key===key)?.properties[index].read();};
  const nodeEntries=selected?nodeCapabilities.flatMap(capability=>capability.properties.map((binding,index)=>({label:`${capability.label} · ${binding.property.label}`,keywords:'selected node',definition:binding.property,read:()=>readNode(capability.key,index),write:(world:World,value:string|number|boolean)=>{if(capability.key==='move'){const first=locate(world,origins[0]);if(first){const delta:Vec3=[0,0,0];delta[index]=Number(value)-first.position[index];translate(world,origins,delta);}return;}for(const origin of origins){const node=locate(world,origin);if(!node)continue;const target=capabilities(node).find(item=>item.key===capability.key);if(!target)continue;target.properties[index].write(String(value));if(node.variantOf)node.overrides=[...new Set([...(node.overrides??[]),binding.property.key])];}}}))):[];
  const visualEntries=(['nodeDefaults','text','background',...(origins.length?['nodeText' as const,'nodes' as const]:[])] as const).flatMap(target=>(target==='nodeDefaults'||target==='nodes'?NODE_VISUAL_PROPERTIES.map(p=>({...p,key:p.id})):visualProperties(target==='text'||target==='nodeText',readPaint(store.world,target,origins[0]))).map(definition=>({label:`${target} · ${definition.label}`,keywords:`eye appearance visuals ${target==='nodeDefaults'?'global nodes sphere body':''}`,definition,preview:(value:Value|undefined)=>previewPaint(target,origins,value===undefined?undefined:{[definition.key]:value}),read:()=>readPaint(store.world,target,origins[0])[definition.key as PaintField]!,write:(world:World,value:string|number|boolean)=>writePaint(world,target,origins,{[definition.key]:value})})));
  const entries:SearchSetting[]=[
    ...nodeEntries,...visualEntries,

    ...([{key:'prompt',label:'Scene prompt',kind:'text'},{key:'variable',label:'Scene variable',kind:'text'},{key:'source',label:'Scene prompt input',kind:'select',options:[{id:'label',label:'Label'},{id:'notes',label:'Document'},{id:'label-and-notes',label:'Label + document'}]}] as Property[]).map(definition=>({label:definition.label,keywords:'scene image generation prompt source variable',definition,read:()=>(store.world.scene??defaultScene())[definition.key as 'prompt'|'variable'|'source'],write:(world:World,value:Value)=>{world.scene??=defaultScene();Object.assign(world.scene,{[definition.key]:value});}})),
    ...Object.entries(vfxFunction.inputs).map(([key,binding])=>({label:binding.definition.label,keywords:`scene ${key}`,definition:{...binding.definition,key},read:()=>binding.read({sceneVfx:(store.world.scene??defaultScene()).vfx}),write:(world:World,value:string|number|boolean)=>{world.scene??=defaultScene();world.scene.vfx=binding.write({sceneVfx:world.scene.vfx},value).sceneVfx;}})),
    ...audioDefinitions.map(d=>({label:d.property.label,keywords:'scene audio sound pulse bounce blinking flash delay cooldown',definition:d.property,read:()=>((store.world.scene??defaultScene()).vfx.audioResponse[d.key] as number)*d.scale,write:(world:World,value:string|number|boolean)=>{world.scene??=defaultScene();world.scene.vfx.audioResponse[d.key]=Number(value)/d.scale;}})),
    ...NORMALIZATION_FIELDS.map(d=>({label:d.label,keywords:'scene normalization normalize correction threshold limit',definition:{key:normalizationProperty(d.key),label:d.label,kind:d.kind,...(d.kind==='number'?{min:d.min,max:d.max,step:.01}:{})},read:()=>(store.world.scene??defaultScene()).normalization[d.key],write:(world:World,value:string|number|boolean)=>{world.scene??=defaultScene();world.scene.normalization=editNormalization(world.scene.normalization,{[d.key]:value});}})),
  ];
  return entries;
}
type SearchSetting={label:string;keywords:string;definition:Property;read:()=>Value|undefined;write?:(world:World,value:Value)=>void;set?:(value:Value)=>void;preview?:(value:Value|undefined)=>void};
type SearchAction={label:string;key?:string;keywords:string;run:()=>void;available?:boolean};
function spaceActions():SearchAction[]{
 const relation=relationFrame(),frame=view?.reference,active=!!store.world.activeAxis;
 return [
 {label:'Face origin toward position',key:'Ctrl+X',keywords:'world origin axes direction aim face align',run:aimOrigin,available:active},
 {label:'Brush',key:'Shift+X',keywords:'world paint cube sphere geometry recursive unit',run:openBrush},
 {label:view?.hierarchyIsolated?'Show all hierarchies':'Hide nodes outside active hierarchy',key:'Shift+V',keywords:'isolate hierarchy visibility hide show branch',run:()=>view?.toggleHierarchyIsolation()},
 {label:'Coordinates',key:'C',keywords:'world cursor brush coordinates xy xyz readout labels',run:()=>view?.toggleCoordinates()},
 {label:'Position User',key:'P',keywords:'world camera node axis reference origin focus align',run:focusSelection,available:true},
 {label:'View from first node',keywords:'world camera perspective occupy endpoint depth z',run:()=>{if(relation)enterNodePerspective(relation.ends[0]);},available:!!relation},
 {label:'View from second node',keywords:'world camera perspective occupy endpoint depth z',run:()=>{if(relation?.ends[1])enterNodePerspective(relation.ends[1]);},available:!!relation},
 {label:'Return to user view',keywords:'world camera perspective user leave node',run:()=>view?.leaveNode(),available:!!view?.inNodeView},
 ...(frame?[0,1].map(axis=>({label:`${sideAxes(originSides(frame.directions,activeWorldAxes(frame))).includes(axis)?'✓ ':''}${'XYZ'[axis]} axis`,keywords:'world active axes plane line volume constrain',run:()=>toggleOriginAxis(axis)})):[]),
 ...([{label:`Selection depth · ${view?.selectionDepth??8}`,keywords:'selection volume box depth',run:()=>{const value=prompt('Selection depth',String(view?.selectionDepth??8));if(value!==null)view?.setSelectionDepth(Number(value));}}]),
 {label:'Shift origin…',keywords:'world plane origin elevation level offset xyz',available:active,run:()=>{const value=prompt('Origin shift: X Y Z','0 0 0');if(value===null)return;const offset=value.trim().split(/[ ,]+/).map(Number);if(offset.length!==3||offset.some(n=>!Number.isSafeInteger(n)))throw Error('Use three whole numbers.');store.change(world=>shiftAxisOrigin(world,world.activeAxis!,offset as Vec3));}},
 {label:'Origin directions',keywords:'origin axes symmetry half unit dial placement',run:openOriginDirections},
 {label:'Use User reference',keywords:'world axis origin reference deactivate',run:()=>store.change(world=>{delete world.activeAxis;}),available:active},
 {label:'Delete origin frame',keywords:'world axis origin reference remove constraints',run:()=>store.change(world=>{world.axes=world.axes?.filter(frame=>frame.id!==world.activeAxis);delete world.activeAxis;}),available:active},
 ];
}
const openShortcuts=defineMenu('shortcuts',()=>{
 view?.cancel();let shortcutView:ReturnType<typeof shortcutWindow>|undefined;const find=open('Shortcuts',query=>shortcutView?.filter(query));let defaults:ShortcutDefinition[]=[],omnicDefaults:()=>ShortcutDefinition[]=()=>[],ready=false;
 const read=()=>{const native=worldShortcutActions(true).flatMap(action=>(action.defaultKey||action.key===''||action.id===worldShortcutId('R')||action.id===worldShortcutId('W')||action.id===worldShortcutId('O'))?[{category:'Omnium' as const,id:action.id,label:action.label,defaultKey:action.defaultKey,scope:action.scope,gesture:'gesture' in action?action.gesture:undefined}]:[]);
 const global:ShortcutDefinition[]=[['V','Content view'],['F11','Fullscreen'],['Esc','Cancel'],['.','Toggle actions'],['Ctrl+Z','Undo'],['Ctrl+Y','Redo'],['Ctrl+Shift+Z','Redo (alternate)'],['Enter','Apply alignment'],['ArrowUp','Move along axes · up'],['ArrowDown','Move along axes · down'],['ArrowLeft','Move along axes · left'],['ArrowRight','Move along axes · right']].map(([key,label])=>({category:'Omnium',id:worldShortcutId(key),defaultKey:key,label,scope:key==='F11'?'application':key.includes('Ctrl')||key==='.'?'applicationExceptDocument':undefined}));
 return [...new Map([...native,...global,...COMPARISON_SHORTCUTS,...controlShortcutDefinitions(),...WORLD_GESTURES.map(item=>item.id==='gesture:hierarchy-contents'?{...item,gesture:worldBinding('V')&&worldBinding('Q')?`Hold ${worldBinding('V')} + ${worldBinding('Q')}`:''}:item),...DOCUMENT_GESTURES,...defaults,...omnicDefaults()].map(item=>[`${item.category}/${item.id}`,item])).values()].sort((a,b)=>a.label.localeCompare(b.label));};
 const root=document.createElement('div');root.className='shortcut-window';tools.append(root);const window=shortcutWindow(root,read,()=>ready,find);shortcutView=window;disposeTools=window.dispose;
 void Promise.all([import('./text/editor'),import('./composer/runtime/featureActions'),import('./composer/runtime/workspaceActions')]).then(([doc,features,workspace])=>{
 defaults=doc.documentShortcutCatalog();omnicDefaults=()=>features.FEATURE_ACTIONS.filter(action=>!action.id.startsWith('document.')&&!action.id.startsWith('world.')).flatMap(action=>{const key=normalizeShortcut(workspace.shortcutBinding(action.id,{})),current=normalizeShortcut(workspace.shortcutBinding(action.id,shortcuts.getSnapshot().Omnic??{}));return key||current?[{category:'Omnic' as const,id:action.id,label:action.label,defaultKey:key??'',currentKey:current??'',scope:action.scope}]:[];});ready=true;
 if(root.isConnected)window.refresh();}).catch(error=>feedback(String(error)));
});
function openAccount(){void import('./backend/panel.ts').then(module=>module.openAccountPanel()).catch(error=>feedback(String(error)));}
function searchActions():SearchAction[]{return [
 {label:'Account / Cloud',keywords:'account login sign in sign out cloud permissions members',run:openAccount},
 ...['Score tracker','Questboard','Leaderboard'].map(tab=>({label:`♾️ · ${tab}`,keywords:`infinity ∞ metrics timer score quests stars leaderboard ${tab}`,run:()=>{void import('./metrics/panel.ts').then(module=>module.openInfinityPanel(tab,openAccount)).catch(error=>feedback(String(error)));}})),
 {label:'Shortcuts',keywords:'keyboard shortcuts hotkeys keybindings controls bindings',run:openShortcuts},
 {label:'Pick screen color',keywords:'eyedropper color picker window background sample pixel',run:pickScreenColor},
 immersiveAction(),xrAction(),
 ...spaceActions(),
 ...SCENE_TABS.map(([tab,label])=>({label:`Scene · ${label}`,keywords:`scene ${tab} ${tab==='world'?'hide nodes contents behind windows occlusion':tab==='audio'?'system audio sound connect code import':tab==='image'?'ui text images wallpaper background import paste download library private cloud files upload pixels color field glow palette theme colors':tab==='font'?'font size bold embolden typography import font':tab==='normalization'?'normalization correction thresholds':tab==='prompt'?'cloud generate generation history':''}`,run:()=>openScene(tab)})),
 ...VISUAL_TARGETS.map(([target,label])=>({label:`Visuals · ${label}`,keywords:`eye appearance visuals ${target==='nodeDefaults'?'global node sphere body':target==='text'?'font import typeface':target==='background'?'background ui surfaces':''}`,run:()=>openVisualSettings(target,[...selectedOrigins()],label),available:(target!=='nodes'&&target!=='nodeText')||!!selectedOrigins().length})),
 ...CAMERA_ACTIONS.map(([id,label])=>({label:`Camera · ${label}`,keywords:`camera navigation ${id}`,run:()=>view?.camera(id)})),
 {label:'Workspace · import / export / restore',keywords:'workspace file json backup download upload everything cloud private shared draft save load',run:openWorkspace},
 {label:'Omnic composer',keywords:'node object composition create edit',run:()=>openComposer(selectedOrigins()[0])},
 {label:'Library · Atlas',keywords:'library atlas objects presets',run:openLibrary},
 {label:'Appearance · Visuals',keywords:'eye visuals colour color text nodes sphere body backgrounds font typeface',run:appearance},
 {label:'Scene',keywords:'scene wallpaper image audio normalization normalize waves pulse prompt',run:openScene},
 {label:'World',keywords:'world lattice names labels visibility',run:worldControls},
 {label:'Camera & rotation',keywords:'camera navigation 3d orbit look pan walk rotation sensitivity',run:openNavigation},
 {label:'History',keywords:'history undo redo scope steps',run:openHistory},
 {label:'State branches & comparison',keywords:'branch version control Main merge deltas',run:comparisonControls.open},
 {label:'Comparison · Capture A',keywords:'freeze checkpoint baseline before after',run:comparisonControls.capture},
 {label:'Comparison · Toggle A/B',keywords:'freeze change compare before after baseline',run:comparisonControls.toggle},
 {label:'Undo',keywords:'undo history mb4 ctrl z control z',run:()=>travelHistory('undo')},
 {label:'Redo',keywords:'redo history mb5 ctrl y control y',run:()=>travelHistory('redo')},
 {label:'Create structure',key:'W',keywords:'add new node structure',run:()=>view?.toggleCreation(),available:!!view},
 {label:'Document',key:'D',keywords:'node document text notes writing',run:openDocument,available:!!selectedOrigins().length},
 {label:'Find in node documents',key:'Ctrl+S',keywords:'search world text content notes',run:()=>openNodeSearch('documents')},
 {label:'Composition',keywords:'node parts include references invariants',run:parts,available:!!selectedOrigins().length},
 {label:'Node tools',keywords:'node child parent copy variants attach detach hide connect remove',run:nodeTools,available:!!selectedOrigins().length},
 {label:'Node visual',keywords:'import image svg glb character object mesh show text size',run:visuals,available:!!selectedOrigins().length},
 {label:'Show all nodes',keywords:'show hidden visibility expand collapse',run:()=>{store.change(world=>{for(const node of world.nodes){node.hidden=false;node.collapsed=false;}});close();refresh();}},
 {label:'Fit all',keywords:'camera zoom fit all world',run:()=>{view?.focus(store.world.nodes.map(node=>node.origin),true);close();}},
];}
function appendSetting(parent:HTMLElement,item:SearchSetting,label=item.definition.label){
 const form=document.createElement('form'),control=field({...item.definition,label},item.read()??'',item.definition.key==='performanceOverlay');form.append(control.row);parent.append(form);
 if(control.input instanceof HTMLInputElement&&control.input.type==='color'&&item.preview){bindColorSession(control.input,{read:()=>String(item.read()),preview:value=>item.preview!(value),cancel:()=>item.preview!(undefined),commit:value=>attempt(()=>{if(item.set)item.set(value);else store.change(world=>item.write!(world,value));})});}else liveForm(form,group=>attempt(()=>{if(item.set)item.set(control.value());else store.change(world=>item.write!(world,control.value()),group);}));
 watchFields(form,[{input:control.input,read:item.read,onSync:control.syncPresentation}]);
}
function searchRenderer(results:HTMLElement){
 return(query:string)=>{
  const settings=settingsCatalog.all().map(item=>({item,index:searchIndex(item)})),actions=searchActions().map(item=>({item,index:searchIndex(item)}));
  results.replaceChildren();if(!query.trim())return;let count=0;
  for(const {item,index}of actions)if(searchMatches(index,query)){const control=document.createElement('button');control.type='button';shortcutCaption(control,item.label,item.key);control.disabled=item.available===false;control.onclick=()=>attempt(item.run);if(item.keywords.includes('keyboard lock'))control.dataset.immersiveMode='';results.append(control);count++;}
  for(const {item,index}of settings)if(searchMatches(index,query)){
   appendSetting(results,item,item.label);count++;
  }
  if(!count){const empty=document.createElement('output');empty.textContent='No matches';results.append(empty);}
  requestFormSync();positionMenu();
 };
}
const searchSettings=defineMenu('search',()=>{
 const results=document.createElement('div');results.className='settings-search-results';const render=searchRenderer(results),input=open('Search',render,true);tools.append(results);if(input.value)render(input.value);input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();results.querySelector<HTMLElement>(':is(input,select,button):not([hidden],:disabled)')?.focus();}});positionMenu();input.focus();
},true);
let nodeSearchView:(ReturnType<typeof panel>&{setScope:(scope:NodeSearchScope)=>void;searchDocuments:()=>void;openFirst:()=>void})|undefined;
const createNodeSearch=viewHistory.defineWindow('nodeSearch',(initialScope:NodeSearchScope='names')=>{
 let timer:ReturnType<typeof setTimeout>|undefined,revision=0;
 const window=panel('Find nodes',()=>{
  clearTimeout(timer);revision++;stop();search.value='';nodeSearchScope='names';nodeSearchOriginKeys=undefined;nodeSearchView=undefined;refresh();
 });
 const fields=document.createElement('div'),scope=document.createElement('select'),results=document.createElement('div'),status=document.createElement('output');
 fields.className='node-search-fields';scope.setAttribute('aria-label','Search scope');
 scope.append(new Option('Names','names'),new Option('Documents','documents'));
 results.className='node-search-results';status.hidden=true;
 fields.append(search,dropdown(scope));window.body.append(fields,results,status);window.root.classList.add('node-search-panel');
 function searchDocuments(){
  clearTimeout(timer);
  const request=++revision,query=search.value.trim(),scope=nodeSearchOriginKeys;
  results.replaceChildren();status.hidden=true;
  if(nodeSearchScope!=='documents'||!query)return;
  timer=setTimeout(async()=>{
   try{
    const {searchNodeDocuments}=await import('./text/worldSearch.ts');
    if(request!==revision)return;
    const {matches,truncated}=searchNodeDocuments(store.world,query,scope);
    for(const {origin,label,snippet}of matches){
     const button=document.createElement('button'),title=document.createElement('strong'),excerpt=document.createElement('span');
     button.type='button';title.textContent=label;excerpt.textContent=snippet;button.append(title,excerpt);
     button.onclick=()=>openDocument(origin,undefined,query);results.append(button);
    }
    status.textContent=truncated?`Showing the first ${matches.length} matching documents`:matches.length?'':'No matching documents';
    status.hidden=!status.textContent;
   }catch(error){if(request===revision)feedback(String(error));}
  },120);
 }
 function setScope(next:NodeSearchScope){
  nodeSearchScope=next;setDropdownValue(scope,next);
  const selectedOnly=!!nodeSearchOriginKeys?.size;
  const label=next==='documents'?(selectedOnly?'Find in selected node documents':'Find in node documents'):(selectedOnly?'Find nodes in selection':'Find nodes');
  search.placeholder=`${label}…`;search.setAttribute('aria-label',label);
  refresh();searchDocuments();
 }
 const stop=store.subscribe(()=>{if(nodeSearchScope==='documents'&&search.value.trim())searchDocuments();});
 scope.onchange=()=>{setScope(scope.value==='documents'?'documents':'names');search.focus();};
 nodeSearchView={...window,setScope,searchDocuments,openFirst:()=>results.querySelector('button')?.click()};
 setScope(initialScope);
 requestAnimationFrame(()=>{if(search.isConnected){search.focus();search.select();}});
 return window;
});
function openNodeSearch(scope?:NodeSearchScope){
 view?.cancel();close();
 const selected=selection.committed.filter(isNode);
 nodeSearchOriginKeys=selected.length?new Set(selected.map(key)):undefined;
 if(nodeSearchView?.root.isConnected){
  nodeSearchView.setScope(scope??nodeSearchScope);
  search.focus();search.select();return;
 }
 createNodeSearch(scope);
}
function clearNodeSearch(){search.value='';nodeSearchOriginKeys=undefined;if(nodeSearchView?.root.isConnected)nodeSearchView.setScope(nodeSearchScope);else refresh();}
window.addEventListener('keydown',event=>{
 if(capturingShortcut()||event.isComposing||event.defaultPrevented||!matchesShortcut(event,worldBinding('Ctrl+S')))return;
 event.preventDefault();event.stopImmediatePropagation();if(!event.repeat)runWorldAction(worldShortcutId('Ctrl+S'));
},true);
let draftControl:HTMLElement|undefined;
let saveSharedDraft:(()=>Promise<void>)|undefined;
let workspaceView: ReturnType<typeof workspacePanel> | undefined;
function openWorkspace(restore?:ViewSpec) {
  if(!viewHistory.performing){viewHistory.perform(()=>openWorkspace(restore));return;}
  renderClose(); if (workspaceView?.root.isConnected) { close();workspaceView.root.focus(); return; }
  workspaceView = workspacePanel({ account:openAccount, omnic:()=>openComposer(),atlas:openLibrary,draft:draftControl, resetDefaults:()=>{
    if(universalHistory.branches.active||universalHistory.branches.transitioning)throw Error('Return to Main before resetting website defaults.');
    if(store.presentationWorld!==store.world)throw Error('Return to B before resetting website defaults.');
    flushLiveForms();
    universalHistory.transaction(()=>{
      store.change(resetWebsiteSettings);
      shortcuts.restore({});reserveWebsiteShortcuts();
      if(store.world.session)store.change(world=>{world.session!.shortcuts=structuredClone(shortcuts.getSnapshot());});
    });
  }, selected: () => selectedOrigins().map(origin => JSON.stringify(origin)), read: () => store.world, replace: world => { store.replace(world); selection.clear(); clearNodeSearch(); refresh(); }, recover: () => { store.recover(); selection.clear(); clearNodeSearch(); refresh(); }, beforeReplace: () => {
    for(const composer of composers.values())composer.close(); library?.close();
    documentEpoch++; view?.cancel(); close(); selection.cancel(); closeScenes();
    for (const document of documents.values()) document?.close();
    if ([...documents.values()].some(document => document?.root.isConnected)) throw Error('An open document could not close. Preserve it before importing.');
  } });
  viewHistory.adopt('workspace',{kind:'workspace'},workspaceView,restore);
}
const sceneViews=new Set<ReturnType<typeof scenePanel>>();
function closeScenes(){for(const scene of sceneViews)scene.close();}
function openScene(tab:SceneTab='image',restore?:ViewSpec) {
  if(!viewHistory.performing){viewHistory.perform(()=>openScene(tab,restore));return;}
  renderClose(); if (!view) return;
  const sceneView = scenePanel({exposeIntensity:destination=>{let origin:Origin|undefined;const anchor=destination&&locate(store.world,destination),position=anchor?.position??view.center(),basis=view.frameBasis();store.change(world=>{origin=exposeACIntensity(world,destination,position,basis);});if(!origin)return;const origins=acIntensityOrigins(store.world,origin);sceneView.close();selection.hover(undefined);pick(origin);view.revealContent(origins);view.focus(origins,true);feedback('Point at % or − and press '+worldBinding('-')+' to adjust intensity.');},previewTheme:(origin,settings)=>{const patch=settings?autoImageColors.preview(store.world,origin,settings):undefined;previewPaint(origin?'nodeText':'text',origin?[origin]:[],patch,'automatic');return patch;},previewText:(origin,patch)=>previewPaint(origin?'nodeText':'text',origin?[origin]:[],patch),account:openAccount, subscribe:store.subscribe, read: () => store.world, selected: ()=>restore?.selection as Origin[]??selectedOrigins(), change: (edit, group) => store.change(edit, group), preview: candidate => {if(store.presentationWorld===store.world)view.session.update(candidate, selectedOrigins()[0]);}, previewAppearance: candidate=>{if(store.presentationWorld===store.world)showAppearancePreview(view.previewAppearance(candidate));}, session: view.session, feedback },tab);
  sceneViews.add(sceneView);
  sceneView.root.addEventListener(VIEW_CLOSE,()=>sceneViews.delete(sceneView),{once:true});
  viewHistory.adoptInstance({kind:'scene',args:[tab],selection:[...selectedOrigins()]},sceneView,restore);
}
const documents = new Map<string, ReturnType<typeof editDocument>>(), openingDocuments = new Map<string,{query?:string;linkedFocus?:LinkedFocus}>();
let documentEpoch = 0;
function openDocument(requested?:Origin,restore?:ViewSpec,query?:string,linkedFocus?:LinkedFocus) {
  const origin = requested??selectedOrigins()[0]; if (!origin) return; renderClose();
  // Exit Caps window hiding immediately, including while the editor module loads.
  if(locate(store.world,origin))document.documentElement.removeAttribute('data-window-pointer-bypass');
  const id = key(origin), existing = documents.get(id);
  if (existing?.root.isConnected) { close();restoreCollateralExpansion();existing.show();revealDocumentPanel(existing.root);if(query)existing.revealSearchMatch(query);if(linkedFocus)existing.revealLinked(linkedFocus);return; }
  const pending=openingDocuments.get(id);
  if(pending){if(query)pending.query=query;if(linkedFocus)pending.linkedFocus=linkedFocus;return;}
  const opening={query,linkedFocus};openingDocuments.set(id,opening);const epoch = documentEpoch,actionId=universalHistory.currentActionId;
  void loadEditor(()=>import('./text/editor.ts')).then(({ editDocument }) => {
    if (epoch !== documentEpoch || !locate(store.world, origin)||restore&&!viewHistory.wants(restore)) return;
    viewHistory.perform(()=>{const document=editDocument(origin, () => store.presentationWorld, (text,isolated,generated) => {if(store.presentationWorld!==store.world)throw Error('Return to B to edit the document.');store.changeDocument(origin,text,isolated?undefined:`document:${id}`,generated);}, feedback, () => documents.delete(id),{change:edit=>{if(store.presentationWorld!==store.world)throw Error('Return to B to edit connected context.');store.change(edit);},session:connectedChatSession,canReview:node=>documents.get(node)?.canApplyAiEdit()??true,open:(source,focus)=>openDocument(source,undefined,undefined,focus),highlight:origins=>{selection.hover(undefined);selection.set(origins.filter(origin=>!!locate(store.presentationWorld,origin)));refresh();},add:after=>requestNode(source=>store.change(world=>{addConnectedSource(world,origin,source,after);}))});documents.set(id,document);if(document){if(!restore)restoreCollateralExpansion();viewHistory.adopt(`document:${id}`,{kind:'document',args:[origin]},document,restore);if(opening.query)document.revealSearchMatch(opening.query);if(opening.linkedFocus)document.revealLinked(opening.linkedFocus);}},actionId);
  }).catch(error => {viewHistory.failed(restore,error);feedback(error instanceof Error ? error.message : String(error));}).finally(() => openingDocuments.delete(id));
}

function requestNode(accept: (target: Origin) => void) {
  close(); selection.request(target => { if (!isNode(target)) return false; try { accept(target); message = ''; return true; } catch (error) { message = error instanceof Error ? error.message : String(error); return false; } });
  message = 'Choose a node · Esc cancels'; refresh();
}
function connectNode(origin:Origin){
  requestNode(target=>{if(key(origin)===key(target))throw Error('Choose another node.');store.change(world=>{connectNodes(world,origin,target);});});
  view?.connect(origin);
}
const nodeTools=defineMenu('nodeTools',()=>{
  const origin = selectedOrigins()[0], node = origin && locate(store.world, origin); if (!node) return;
  open(node.label || 'Node');
  button('Variants', () => { view?.variants(origin); close(); });
  button('Add variant', () => { let child: Origin | undefined; store.change(world => { child = childNode(world, origin, true).origin; }); selection.set([child!]); view?.variants(origin, true); close(); refresh(); });

  button('Connect to…', () => connectNode(origin));
  button('Attach to…', () => requestNode(target => store.change(world => { const source = locate(world, origin)!; source.parent = structuredClone(target); })));
  if (node.parent || node.variantOf) button('Detach', () => { store.change(world => detachNode(world, origin)); close(); });
});
const VISUAL_TARGETS=[['nodeDefaults','Nodes'],['text','Text'],['background','UI backgrounds'],['nodes','Selected nodes'],['nodeText','Selected node text']]as const;
const openVisualSettings=defineMenu('visualSettings',(target:VisualTarget,origins:readonly Origin[],title:string)=>{
 open(title);
 if(target==='nodes'||target==='nodeDefaults'){
  const root=document.createElement('div');root.className='node-body-editor';tools.append(root);
  void loadEditor(()=>import('./ui/nodeVisuals.tsx')).then(({nodeVisualEditor})=>{if(!root.isConnected)return;disposeTools=nodeVisualEditor(root,{read:()=>store.world,subscribe:store.subscribe,change:store.change,error:feedback,preview:patch=>previewPaint(target,origins,patch)},target,origins);positionMenu();}).catch(error=>feedback(String(error)));
 }else{const editor=paintForm(target,origins,()=>store.world,(edit,group)=>store.change(edit,group),feedback,patch=>previewPaint(target,origins,patch));tools.append(editor.root);disposeTools=editor.dispose;}positionMenu();
});
const appearance=defineMenu('appearance',()=>{
  open('👁');
  button('Scene', openScene); button('World', worldControls);
  button('Visuals',visualTargets);
});
const visualTargets=defineMenu('visualTargets',()=>{
    open('👁 Visuals');
    const origins=[...selectedOrigins()];
    for(const [target,title] of VISUAL_TARGETS){
      if((target==='nodes'||target==='nodeText')&&!origins.length)continue;
      button(title,()=>openVisualSettings(target,origins,title));
    }
    if(origins.length===1)button('Node visual',visuals);
    positionMenu();
});


const HISTORY_MODE:Property={key:'history.mode',label:'Scope',kind:'select',options:[{id:'recent',label:'All actions'},{id:'context',label:'Current context'},{id:'selective',label:'Selected categories'}]};
const HISTORY_STEPS:Property={key:'history.steps',label:'Steps',kind:'number',min:1,max:10,step:1};
const HISTORY_CATEGORIES=['omnium','ui','appearance','settings','camera']as const;
const openHistory=defineMenu('history',()=>{
  open('History');for(const item of historySettings())appendSetting(tools,item);
  button('Undo',()=>store.undo());button('Redo',()=>store.redo());positionMenu();
},true);
const openNavigation=defineMenu('navigation',()=>{
  open('Camera & rotation');for(const item of navigationSettings())appendSetting(tools,item);
  for(const [id,label]of [['zoom100','100%'],['cameraOrigin','Origin'],['front','Front'],['all','Fit all'],['back','Back']]as const)button(label,()=>view?.camera(id));positionMenu();
});
const worldControls=defineMenu('world',()=>{
  open('World');for(const action of spaceActions())if(action.available!==false)button(action.label,action.run,tools,action.key);
  for(const item of worldSettings())appendSetting(tools,item);
  const immersion=immersiveAction(),immersiveButton=button(immersion.label,immersion.run);immersiveButton.disabled=immersion.available===false;immersiveButton.dataset.immersiveMode='';
  const xr=xrAction();if(xr.available)button(xr.label,xr.run);
  button('History',openHistory);
  button('Camera & rotation',openNavigation);
  button('Show all nodes', () => { store.change(world => { for (const node of world.nodes) {node.hidden=false;node.collapsed=false;} });clearNodeSearch();close();refresh(); });
  button('Fit all', () => { view?.focus(store.world.nodes.map(node => node.origin),true);close(); });positionMenu();
});
const visuals=defineMenu('visualAsset',()=>{
  const origin=selectedOrigins()[0];if(!origin)return;open('Visual');
  button('Import image / SVG / GLB', () => {
    const file=document.createElement('input');file.type='file';file.accept='.png,.jpg,.jpeg,.webp,.svg,.glb';
    file.onchange=()=>{const selected=file.files?.[0];if(!selected)return;void (async()=>{
      if(selected.size>MAX_ASSET_BYTES)throw Error('Visual assets support files up to 900 KB.');
      const bytes=await selected.arrayBuffer(),digest=await crypto.subtle.digest('SHA-256',bytes),id=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
      const dataUrl=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(selected);});
      const asset:VisualAsset={id,name:selected.name,kind:selected.name.toLowerCase().endsWith('.glb')?'glb':'image',dataUrl:dataUrl.replace(/^data:application\/octet-stream/,selected.name.toLowerCase().endsWith('.glb')?'data:model/gltf-binary':'data:application/octet-stream')};validateAsset(asset);
      store.change(world=>{world.assets??=[];if(!world.assets.some(a=>a.id===id))world.assets.push(asset);const node=locate(world,origin);if(!node)throw Error('Visual destination was removed.');node.visual={assetId:id};if(node.variantOf)node.overrides=[...new Set([...(node.overrides??[]),'visual'])];});close();
    })().catch(error=>feedback(error instanceof Error?error.message:String(error)));};file.click();
  });
  const node=inherited(locate(store.world,origin)!,store.world),form=document.createElement('form'),character=field({key:'character',label:'Character',kind:'text'},node.visual?.character??''),size=field({key:'visual.size',label:'Size',kind:'number',min:.1,max:5,step:.1},node.visual?.size??1.4),showText=field({key:'visual.showText',label:'Show text',kind:'toggle'},node.visual?.showText??true);form.append(character.row,size.row,showText.row);
  liveForm(form, group=>attempt(()=>store.change(world=>{const target=locate(world,origin)!,text=String(character.value());const visual={...inherited(target,world).visual};if(text){visual.character=text;delete visual.assetId;delete visual.omnicEntityId;}else delete visual.character;target.visual={...visual,size:Number(size.value()),showText:Boolean(showText.value())};if(target.variantOf)target.overrides=[...new Set([...(target.overrides??[]),'visual'])];}, group)));tools.append(form);
  watchFields(form,[{input:character.input,read:()=>{const n=locate(store.world,origin);return n?inherited(n,store.world).visual?.character??'':undefined;}},{input:size.input,read:()=>{const n=locate(store.world,origin);return n?inherited(n,store.world).visual?.size??1.4:undefined;}},{input:showText.input,read:()=>{const n=locate(store.world,origin);return n?inherited(n,store.world).visual?.showText??true:undefined;}}]);
  if(node.visual)button('Clear visual',()=>{store.change(world=>{delete locate(world,origin)!.visual;});close();});positionMenu();
});
function reconnectEdge(edge:Edge){
 requestNode(target=>store.change(world=>reconnectBinder(world,edge,target)));
}
const edgeContext=defineMenu('edge',(edge: Edge)=>{
  open('Connection');
  const relation=edge.kind==='relationship'?store.world.relationships?.[edge.index]:undefined;
  if(relation && edge.kind === 'relationship'){
    if(relation.from.mode==='follow'&&relation.to.mode==='follow'&&['ai-context','ai-context-off','ai-delta','ai-delta-frozen'].includes(relation.kind)){
      const owner=relation.from.origin,source=relation.to.origin,state=connectedChatIndicators(store.world,owner),status=state?.sources.find(item=>sameOrigin(item.origin,source));
      if(state){
        button('AI · '+(state.frozen?'Frozen':'Live')+(state.invalid?' · Invalid Delta':''),()=>openDocument(owner));
        if(status){
          button('Source · '+status.inclusion+(status.stale?' · Out of sync':'')+(status.cacheTtl?' · Marked '+status.cacheTtl:status.cachePrefix?' · Configured prefix':''),()=>openDocument(source));
          if(status.inclusion!=='excluded')button('Select context passages',()=>openDocument(source,undefined,undefined,{kind:'select-context',owner}));
          const pending=connectedChatSession.forConnection(owner,source);if(pending.length)button('Review edits · '+pending.length,()=>openDocument(source,undefined,undefined,{kind:'review',item:pending[0]}));
        }else button('Open Delta',()=>openDocument(source));
      }
    }
    const form=document.createElement('form'),label=field({key:'relation.label',label:'Label',kind:'text'},relation.label),kind=field({key:'relation.kind',label:'Type',kind:'text'},relation.kind);form.append(label.row,kind.row);
    liveForm(form, group=>attempt(()=>store.change(world=>{const r=world.relationships![edge.index];r.label=String(label.value());r.kind=String(kind.value());}, group)),()=>{close();view?.focusInput();});tools.append(form);
    button('Reverse',()=>{store.change(world=>{const r=world.relationships![edge.index];[r.from,r.to]=[r.to,r.from];});close();});
    for(const [key,label] of [['from','Reconnect source…'],['to','Reconnect target…']] as const)button(label,()=>requestNode(target=>store.change(world=>{world.relationships![edge.index][key]=bind(locate(world,target)!,'follow',world);})));
  }else if(edge.kind==='part')button('Reconnect target…',()=>requestNode(target=>store.change(world=>{locate(world,edge.owner)!.parts[edge.index]=bind(locate(world,target)!,'follow',world);})));
  if(edge.kind==='child')button('Reconnect parent…',()=>reconnectEdge(edge));
  if(edge.kind==='variant')button('Reconnect template…',()=>reconnectEdge(edge));
  button('Remove',remove,tools,'Delete');positionMenu();
});
element('workspace').onclick = ()=>openWorkspace();
function travelHistory(direction:'undo'|'redo',steps?:number){
  if(universalHistory.grouping){feedback('Resume undo recording to undo or redo edits.');return;}
  if(cancelWallpaperPicker){cancelWallpaperPicker();return;}
  dismissDropdown();
  const field=document.activeElement,editing=field instanceof HTMLInputElement||field instanceof HTMLTextAreaElement||field instanceof HTMLSelectElement||field instanceof HTMLElement&&field.matches('[role=combobox]');
  if(editing)field.blur();flushLiveForms();worldDegreeSession.cancel();view?.cancel();selection.cancel();
  const count=travelGlobalHistory(direction,steps);if(count)syncLiveForms(true);
  if(editing&&field.isConnected)field.focus({preventScroll:true});refresh();
}
search.oninput = () => { if(nodeSearchScope==='documents')nodeSearchView?.searchDocuments();else {close();refresh();} };
search.onkeydown = event => {
 if(event.key!=='Enter'||event.isComposing)return;
 if(nodeSearchScope==='documents'){event.preventDefault();nodeSearchView?.openFirst();return;}
 if(shown&&!selection.requesting){selection.set(store.world.nodes.filter(node=>shown!.has(key(node.origin))).map(node=>node.origin));search.blur();refresh();}
};
tools.addEventListener('contextmenu', event => { event.preventDefault(); event.stopPropagation(); });
window.addEventListener('keydown',event=>{
  if(event.defaultPrevented)return;
  if(cancelWallpaperPicker&&matchesShortcut(event,worldBinding('Esc'))){cancelWallpaperPicker();event.preventDefault();event.stopImmediatePropagation();return;}
  if(acceptWallpaperPicker&&event.key==='Enter'){event.preventDefault();event.stopImmediatePropagation();if(!event.repeat)acceptWallpaperPicker();return;}
  if(event.key==='Escape'&&dismissDropdown()){event.preventDefault();event.stopImmediatePropagation();return;}
  if(!matchesShortcut(event,worldBinding('Esc')))return;
  // The document owns its search panel and editor Escape hierarchy.
  if(event.target instanceof Element&&event.target.closest('.node-document-panel .document-content'))return;
  releaseShortcuts.cancel();
  if(event.repeat){event.preventDefault();event.stopImmediatePropagation();return;}
  const gesture=view?.cancel();
  if(!gesture&&uiPointerHeld())return;
  flushLiveForms();
  if(gesture||selection.cancel()){ /* Cancel the current gesture before closing its window. */ }
  else if(!tools.hidden)close();
  else if(!closeActiveWindow())selection.clear();
  event.preventDefault();event.stopImmediatePropagation();message='';refresh();
},true);
function originShortcutBinding(){return shortcuts.get({category:'Omnium',id:worldShortcutId('O'),label:'Set origin',defaultKey:'X'});}
function runWorldAction(id:string):void{if(id!==worldShortcutId('-')&&worldDegreeSession.active())worldDegreeSession.cancel();if(id!==worldShortcutId('O'))releaseShortcuts.consume(originShortcutBinding());attempt(()=>worldShortcutActions(true).find(action=>action.id===id)?.execute());}
async function copySelectedDocuments(){
 try{
  flushLiveForms();const origins=selection.committed.filter(isNode),text=selectedDocumentText(store.world,origins);
  if(!navigator.clipboard?.writeText)throw Error('Clipboard writing is unavailable in this browser.');
  await navigator.clipboard.writeText(text);feedback(`Copied ${origins.length} node document${origins.length===1?'':'s'} in hierarchy order.`);
 }catch(error){feedback(error instanceof Error?error.message:String(error));}
}

function worldShortcutActions(includeUnavailable=false){return [
 ...spaceActions().filter(action=>includeUnavailable||action.available!==false).map(action=>({label:action.label,key:action.key,run:action.run})),
 {id:worldShortcutId('O'),label:'Set origin',gesture:undefined,key:'X',run:()=>view?.pickOrigin()},
 {label:'Copy selected node documents',key:'Ctrl+Shift+C',run:()=>{void copySelectedDocuments();}},
 {label:'Toggle origin symmetry',key:'+',run:toggleOriginSymmetry},
 {label:'Expand/collapse hierarchy',key:'Q',run:()=>hierarchyShortcut()},
 {label:'Expand/collapse next level',key:'Shift+Q',run:()=>hierarchyShortcut(true)},
 {label:'Toggle contents facing camera',key:'F',run:()=>view?.toggleContentsFacing()},
 {id:worldShortcutId('R'),label:'Rotate node / orbit camera',gesture:'MB3, then move mouse',key:'',run:()=>view?.rotateHovered()},
 {id:worldShortcutId('move'),label:'Move selection / hovered',gesture:'Left click',key:'',run:()=>view?.moveHovered()},
 ...(questGripShortcut&&includeUnavailable?[{id:'world:quest-grip-menu',label:'Quest grip · context menu',gesture:'MB2',key:'F8',run:()=>view?.menuHovered()}]:[]),
 {label:'Mount hovered / dismount',key:'M',run:()=>view?.mountTarget()},
 {label:'Save workspace state',key:'5',run:()=>{
  flushLiveForms();view?.saveCamera();
  if(universalHistory.branches.active){feedback(universalHistory.branches.flush()?'Branch saved locally.':universalHistory.branches.message);return;}
  const session={version:1 as const,views:viewHistory.snapshot(),layout:nativeLayout.getSnapshot(),appearance:nativeAppearance.getCommittedSnapshot(),details:navigationState.snapshot(),shortcuts:shortcuts.getSnapshot(),selection:[...selection.targets]};
  store.change(world=>{world.session=structuredClone(session);});void saveSharedDraft?.();feedback('Workspace state saved locally.');
 }},
 {label:'Open Omnium',key:'F1',scope:'application',run:openWorkspace},
 {label:'Expand active window',key:'F2',scope:'application',run:()=>activateWindowExpansion(activeWindowElement())},
 {label:'Create nodes',key:'W',run:()=>view?.toggleCreation()},
 {label:'Search',key:'S',run:searchSettings},
 {label:'Scene · UI',key:'U',run:()=>openScene('image')},
 ...((includeUnavailable||hasFunctionalDegree(selectedFunctionalNode()))?[{label:'Adjust value',key:'-',run:adjustFunctionalDegree}]:[]),
 {label:'Find nodes',key:'Ctrl+S',scope:'application',run:openNodeSearch},
 ...((includeUnavailable||selectedOrigins().length>1)?[{label:'Align selection',key:'I',run:()=>view?.alignSelection()}]:[]),
 ...((includeUnavailable||selectedOrigins().length||view?.hoveredOrigin)?[{label:'Document',key:'D',run:()=>openDocument()}]:[]),
 ...((includeUnavailable||selection.values.length)?[{label:'Remove',key:'Delete',run:remove}]:[]),
 {label:'Label',key:'L',run:editLabel},
 {id:SCREEN_COLOR_PICKER_ID,label:'Pick screen color',key:'G',run:pickScreenColor},
 {label:'Toggle window background Auto',key:'Shift+G',run:toggleBackgroundAutoColor},
 {label:'Toggle window background Raw hue',key:'Alt+G',run:toggleBackgroundRawHue},
 {label:'Toggle window contour Raw hue',key:'Ctrl+G',run:toggleWindowContourRawHue},
 {label:'Toggle native window contour glow',key:'Ctrl+Shift+G',run:toggleNativeWindowContourGlow},
  {label:'Toggle performance overlay',key:'å',run:()=>performanceOverlay.setEnabled(!performanceOverlay.enabled())},
 ].map(action=>{const defaultKey=action.key&&normalizeShortcut(action.key),id=('id' in action?action.id:undefined)??worldShortcutId(defaultKey??action.key??action.label);return {...action,id,scope:'scope' in action?String(action.scope):undefined,defaultKey:defaultKey??'',execute:action.run,run:()=>runWorldAction(id),key:shortcuts.get({category:'Omnium',id,label:action.label,defaultKey:defaultKey??''})};});}
installContextActions();
registerControlShortcutCatalog(()=>[...COMPARISON_SHORTCUTS,...worldShortcutActions(true).map(action=>({category:'Omnium' as const,id:action.id,label:action.label,defaultKey:action.defaultKey,scope:action.scope}))]);
registerContextActions({label:'Omnium',owns:element=>!!element.closest('#world,header'),read:()=>{
 const mode=view?.inputContext;
 if(worldDegreeSession.active())return [{label:'Adjust value',key:'Move mouse'},{label:'Confirm',key:'Click',run:()=>worldDegreeSession.commit()},{label:'Cancel',key:'Esc',run:()=>worldDegreeSession.cancel()}];
 if(mode==='rotate')return [{label:'Confirm rotation',key:'MB3',run:()=>view?.confirmRotation()},{label:'Aim at node',key:'MB3 on node'},{label:'Rotate preview',key:'Move mouse'},{label:'Step settings · math dial',key:'Shift'},{label:'Cancel',key:'Esc',run:()=>view?.cancel()}];
 if(mode==='align')return [{label:'Rotate alignment axis',key:'Right drag'},{label:`Gap ${view?.alignmentGap??0} (0 = adjacent)`,key:'0–9'},{label:'Face origin toward node',key:worldBinding('Ctrl+X'),run:aimOrigin},{label:'Apply alignment',key:'Enter'},{label:'Cancel',key:'Esc',run:()=>view?.cancel()}];
 if(mode==='origin')return [{label:'Choose origin slot',key:'Click'},{label:'Cancel origin picker',key:'X / Esc'}];
 if(mode==='axis-first'||mode==='axis-second')return [{label:mode==='axis-first'?'Choose first axis node':'Choose second axis node',key:'Click'},{label:'Cancel axis picker',key:'Esc'}];
 if(mode==='create')return [{label:'Expand/collapse hierarchy',key:worldBinding('Q')},{label:'Pick up / place',key:'Click'},{label:'Rotate camera',key:'Shift + right drag'},{label:'Place nodes',key:'Click'},{label:'Paint nodes',key:'W, then Alt'},{label:'Toggle painting',key:'W, then Alt'},{label:'Exit creation',key:'W / Esc',run:()=>view?.toggleCreation()}];
 return [
 {label:`Selection ${selectionLatch.depth?'depth':selectionLatch.control?'plane':selectionLatch.shift?'line':'off'}`,key:'Tap Ctrl / Shift'},
 ...worldShortcutActions(),
 {label:'Expand/collapse next level',key:worldBinding('Shift+Q')},{label:'Select in plane',key:'Ctrl + move'},{label:'Select along line',key:'Shift + move'},{label:'Select with depth',key:'Ctrl + Shift + move'},{label:'Expand/collapse hierarchy',key:worldBinding('Q')}, {label:'Pick up / place',key:'Click'},{label:'Rotate camera',key:'Shift + right drag'},{label:'Toggle painting',key:'W, then Alt'},{label:'Rotate node / orbit camera',key:'MB3, then move mouse'},{label:'Look / orbit empty space',key:'Right drag'},{label:'Undo',key:'Ctrl+Z',run:()=>travelHistory('undo')},{label:'Redo',key:'Ctrl+Y',run:()=>travelHistory('redo')},
 {label:'Cancel',key:'Esc',run:()=>view?.cancel()},{label:'Toggle actions',key:'.'}
];}});
document.addEventListener('keydown', event => {
  const override=shortcutFocusOverrideActive();
  const editing = !override&&event.target instanceof Element && (!!event.target.closest('[data-input-owner]') || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement);
  if (!override&&event.target instanceof Element && event.target.closest('[data-input-owner]')) return;
  if (editing || !override&&event.target instanceof HTMLElement && event.target.isContentEditable) return;
  if(selection.requesting&&selection.values.some(target=>!isNode(target))&&(matchesShortcut(event,worldBinding('Delete'))||matchesShortcut(event,worldBinding('L')))){event.preventDefault();selection.cancel();attempt(()=>matchesShortcut(event,worldBinding('Delete'))?remove():editLabel());return;}
  if(!override&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!matchesShortcut(event,worldBinding('5'))&&view?.userPositionKey(event.key)){event.preventDefault();return;}
  if(!event.defaultPrevented&&!event.repeat&&!selection.requesting){
    const action=worldShortcutActions(true).find(action=>action.id!==SCREEN_COLOR_PICKER_ID&&action.key&&matchesShortcut(event,action.key));
    if(action){event.preventDefault();action.run();return;}
  }


});
viewHistory.menuRenderer(spec=>{
 if(!spec){renderClose();return;}menuPoint={...(spec.point??cursorPosition())};
 if(spec.selection&&!sameValue(selection.values,spec.selection)){selection.set(spec.selection as Target[]);refresh();}
 menuFactories.get(spec.kind)?.((spec.args??[]) as unknown[]);
});
viewHistory.factory('workspace',spec=>openWorkspace(spec));
viewHistory.factory('library',spec=>openLibrary(spec));
viewHistory.factory('scene',spec=>openScene((spec.args as string[])[0]==='imageV2'||(spec.args as string[])[0]==='image-v2'?'image':(spec.args as SceneTab[])[0],spec));
viewHistory.factory('document',spec=>openDocument((spec.args as Origin[])[0],spec));
viewHistory.factory('composer',spec=>openComposer((spec.args as Origin[])[0],spec));
installHistoryBindings({undo:steps=>travelHistory('undo',steps),redo:steps=>travelHistory('redo',steps),configure:openHistory,flush:flushLiveForms,toggleGrouping:()=>{
 const grouping=universalHistory.toggleGrouping();
 feedback(grouping?'Undo recording paused. Edits will count as one undo step.':'Undo recording resumed.');
}});
shortcuts.subscribe(()=>{for(const control of document.querySelectorAll<HTMLElement>('[data-world-shortcut]'))shortcutCaption(control,control.dataset.shortcutLabel!,control.dataset.worldShortcut);refreshContextActions();for(const control of document.querySelectorAll<HTMLButtonElement>('[data-immersive-mode]'))control.textContent=immersiveLabel();});

refresh();

// The catalog reads the renderer reference; reserve new defaults only after refresh.
function reserveScreenColorShortcut(catalog:readonly ShortcutDefinition[]){
 const definition=catalog.find(item=>item.id===SCREEN_COLOR_PICKER_ID);
 if(definition&&shortcuts.getSnapshot().Omnium?.[definition.id]===undefined)
  assignAvailableDefault(shortcuts,definition,['G','C'],catalog);
}
function reserveWebsiteShortcuts(){const actions=worldShortcutActions(true),catalog=[...actions.map(action=>({category:'Omnium' as const,id:action.id,label:action.label,defaultKey:action.defaultKey,scope:action.scope})),...WORLD_GESTURES,...COMPARISON_SHORTCUTS,...controlShortcutDefinitions()];
 reserveComparisonShortcuts(catalog);
 reserveScreenColorShortcut(catalog);
 for(const [key,candidates,message] of [
 ['U',['U'],'U is already assigned; bind Scene · UI in Shortcuts.'],
 ['Ctrl+X',['Ctrl+X'],'Ctrl+X is already assigned; bind Aim origin in Shortcuts.'],
 ['Shift+V',['Shift+V','Ctrl+V','Alt+V'],'Assign Hide nodes outside active hierarchy in Shortcuts.'],
 ] as const){const definition=catalog.find(item=>item.id===worldShortcutId(key));if(definition&&shortcuts.getSnapshot().Omnium?.[definition.id]===undefined&&!assignAvailableDefault(shortcuts,definition,candidates,catalog))feedback(message);}
}
reserveWebsiteShortcuts();

// Builds share one draft; production retains its published starting state.
const hostedSharedDraft=location.hostname==='omnium.nexus'||location.hostname==='omnia-web-bae.pages.dev'||location.hostname.endsWith('.omnia-web-bae.pages.dev');
const localSharedDraft=import.meta.env.DEV&&['localhost','127.0.0.1','[::1]'].includes(location.hostname);
if(hostedSharedDraft||localSharedDraft){
 const api=hostedSharedDraft?createHostedDraftClient(storage):createDraftClient(),markers=draftMarkers(storage,api.group);
 const indicator=document.createElement('button');indicator.type='button';indicator.setAttribute('aria-label','Shared draft');const draftRoot=document.createElement('div'),draftDetails=document.createElement('div');draftDetails.hidden=true;draftRoot.append(indicator,draftDetails);draftControl=draftRoot;
 let issue='',hasLocal=true;try{hasLocal=!!(localStorage.getItem('omnium.v2.world.3')??localStorage.getItem('omnium.v2.world.2')??localStorage.getItem('omnium.v2.world.1'));}catch{/* Preserve recovery mode. */}
 const sync=createDraftSync({
  read:()=>store.mainWorld,hasLocal:hasLocal&&document.documentElement.dataset.omniumWorkspaceInherited!=='true',autoLoad:localSharedDraft||location.hostname.endsWith('.omnia-web-bae.pages.dev'),
  autoCreate:()=>hasLocal,canSave:()=>!store.message,
  load:choice=>api.load(choice??(localSharedDraft||location.hostname.endsWith('.omnia-web-bae.pages.dev')?'auto':undefined)),save:(world,revision)=>api.save(world,revision),
  marker:markers.current,remember:markers.remember,cleanCopy:markers.cleanCopy,
  replace:async world=>{if(universalHistory.branches.active)throw Error('Return to Main before pulling the shared draft.');const before=store.world;await api.restore(world);if(universalHistory.branches.active||store.world!==before)throw Error('Workspace changed while loading.');for(const doc of documents.values())doc?.close();closeScenes();if(store.world!==before)throw Error('Finish local edits before loading the shared draft.');markers.beforeReplace();selection.clear();store.replace(world);refresh();},
  status:(phase,error)=>{indicator.textContent=`Draft · ${phase}`;issue=error??'';renderDraftDetails();},
 });
 const localActions=localSharedDraft?createLocalDraftActions(sync,(connecting,error)=>{
  if(connecting){indicator.textContent='Draft · Connecting';issue='Complete Cloudflare Access sign-in in your browser.';}
  else if(error){indicator.textContent='Draft · Failed';issue=error;}
  renderDraftDetails();
 }):undefined;
 saveSharedDraft=sync.save;store.subscribeMain(sync.changed);
 if(localActions){indicator.textContent='Draft · Local';issue='Ready';}
 function renderDraftDetails(){
  const output=document.createElement('output');output.setAttribute('aria-live','polite');output.textContent=issue||sync.phase;draftDetails.replaceChildren(output);
  if(localActions?.busy()||sync.phase==='Saving'||!localActions&&sync.phase==='Loading')return;
  if(sync.phase==='Failed'||localActions){const retry=document.createElement('button');retry.textContent=localActions?'Connect':'Retry';retry.onclick=()=>{void (localActions?localActions.start(true):sync.load());};draftDetails.append(retry);}
  for(const [label,choice] of [['Pull','remote'],['Push','local']] as const){const button=document.createElement('button');button.textContent=label;button.onclick=()=>{void (localActions?localActions.run(choice):sync.load(choice));};draftDetails.append(button);}
 }
 viewHistory.factory('sharedDraft',()=>{openWorkspace();draftDetails.hidden=false;});
 indicator.onclick=()=>{draftDetails.hidden=!draftDetails.hidden;renderDraftDetails();};
 window.addEventListener('online',()=>{if(sync.phase==='Failed'||localActions)void (localActions?localActions.start():sync.load());});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)void sync.save();});
 if(localActions){if(location.port==='5174')void localActions.start();}
 else void sync.load().finally(restoreWorkspaceSession);
}

// Restore data owners before reconstructing their windows, including lazy editors.
let restoredWorkspaceSession:unknown;
function restoreWorkspaceSession(){
 const session=store.world.session;if(!session||session===restoredWorkspaceSession)return;
 restoredWorkspaceSession=session;
 nativeLayout.set(session.layout);nativeAppearance.set(session.appearance);universalHistory.branches.changed('interface');
 navigationState.restore(session.details);shortcuts.restore(session.shortcuts);
 const catalog=[...worldShortcutActions(true).map(action=>({category:'Omnium' as const,id:action.id,label:action.label,defaultKey:action.defaultKey,scope:action.scope})),...WORLD_GESTURES,...COMPARISON_SHORTCUTS,...controlShortcutDefinitions()];
 reserveComparisonShortcuts(catalog);
 reserveScreenColorShortcut(catalog);
 const sceneUi=catalog.find(item=>item.id===worldShortcutId('U'));
 if(sceneUi)assignAvailableDefault(shortcuts,sceneUi,['U'],catalog);
 selection.set(session.selection as Target[]);viewHistory.restore(session.views);refresh();
}
store.subscribeReplace(restoreWorkspaceSession);
if(!hostedSharedDraft)restoreWorkspaceSession();

const autoImageColors=createAutoColors({read:()=>store.world,change:edit=>store.change(edit,'derived:auto-palette'),sample:async image=>{const [{localSceneBlob},{sceneSourceSample}]=await Promise.all([import('./scene/library.ts'),import('./scene/normalizationCache.ts')]);return await sceneSourceSample(await localSceneBlob(image));},error:error=>feedback(String(error))});
store.subscribe(autoImageColors.update);autoImageColors.update();

