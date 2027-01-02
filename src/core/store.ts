import {normalizeText,validateNodeText,type NodeText,type TextPart} from '../text/model.ts';
import { emptyWorld, validateWorld,locate,type Origin,type World } from './model.ts';
import {rememberImportedFont} from './appearance.ts';
import { WEBSITE_DEFAULTS } from './websiteDefaults.ts';
import { checkedWorld } from './transfer.ts';
import { startHistory, recordHistory, undoHistory, redoHistory } from './history.ts';
import type {ActionHistory} from '../composer/runtime/ui/actionHistory.ts';
import {sameValue} from './equality.ts';
import {editState} from './editState.ts';
import {validateCameraState,type CameraState} from './cameraState.ts';

const slot2 = 'omnium.v2.world.2',slot3='omnium.v2.world.3';

function withCamera(world:World,camera:CameraState|undefined):World{const {camera:_,...data}=world;return camera===undefined?data:{...data,camera};}
// Node identity projections are shared by ordinary history and branches. A
// scene/settings edit no longer rebuilds or compares the node index.
const nodeMaps=new WeakMap<World['nodes'],Record<string,World['nodes'][number]>>();
function nodeMap(nodes:World['nodes']){
 let value=nodeMaps.get(nodes);
 if(!value){value=Object.fromEntries(nodes.map(node=>[JSON.stringify(node.origin),node]));nodeMaps.set(nodes,value);}
 return value;
}
// Automatic palettes are generated from image rules, not independently edited
// properties. Do not record a second action when the analysis queue finishes.
const authoredNodeMaps=new WeakMap<World['nodes'],WeakMap<object,Record<string,World['nodes'][number]>>>();
function snapshot(world:World){
 const {version:_,camera:_camera,...value}=world,rules=world.appearance?.imageColors;
 let appearance=world.appearance,nodes=nodeMap(world.nodes);
 if(rules?.default?.imageV2&&appearance?.text?.palette!==undefined){
  const {palette:_,...text}=appearance.text;appearance={...appearance,text};
 }
 if(rules){
  let byRules=authoredNodeMaps.get(world.nodes);if(!byRules){byRules=new WeakMap();authoredNodeMaps.set(world.nodes,byRules);}
  const cached=byRules.get(rules);
  if(cached)nodes=cached;
  else{
   for(const [key,rule]of Object.entries(rules)){
    const node=nodes[key];if(key==='default'||!rule.imageV2||node?.textAppearance?.palette===undefined)continue;
    if(nodes===nodeMap(world.nodes))nodes={...nodes};
    const {palette:_,...textAppearance}=node.textAppearance;nodes[key]={...node,textAppearance};
   }
   byRules.set(rules,nodes);
  }
 }
 return {...value,appearance,nodes};
}

function branchSnapshot(world:World,value=snapshot(world)){const {session:_,...rest}=value;return {...rest,version:world.version};}
/** Only brand-new browser workspaces get the website profile. Legacy saves and
 * transfer scaffolding continue to use the schema's neutral empty world. */
export function newWebsiteWorld():World {
  const base=emptyWorld(), profile=structuredClone(WEBSITE_DEFAULTS);
  return validateWorld({...base,settings:profile.settings,scene:{...base.scene,...profile.scene},appearance:{...profile.appearance,text:{...profile.appearance.text,font:base.appearance?.text?.font}}});
}
/** Opt in to the current website profile without replacing personal content. */
export function resetWebsiteSettings(world:World):void {
  const defaults=newWebsiteWorld(),scene=world.scene;
  world.settings=defaults.settings;
  world.scene={...defaults.scene!,...(scene?{image:scene.image,presets:scene.presets, ...(scene.autoColorPresets?{autoColorPresets:scene.autoColorPresets}:{})}:{})};
  rememberImportedFont(world,world.appearance?.text);
  world.appearance={...defaults.appearance,...(world.appearance?.importedFonts?{importedFonts:world.appearance.importedFonts}:{}),imageColors:{...world.appearance?.imageColors,...defaults.appearance?.imageColors}};
  if(world.session)world.session.shortcuts={};
}
export function createStore(storage: Pick<Storage, 'getItem' | 'setItem'>,journal?:ActionHistory,initialWorld:()=>World=emptyWorld) {
  let recovery = false, message = '';
  let world = emptyWorld();
  try {
    const saved = storage.getItem(slot3) ?? storage.getItem(slot2) ?? storage.getItem('omnium.v2.world.1');
    if (saved !== null) {
      if (saved.length > 4e6) throw new Error('Saved world exceeds this version’s limit.');
      world = validateWorld(JSON.parse(saved));
      world = { ...emptyWorld(), ...world, version: world.version===3?3:2 };
    } else {
      world = initialWorld();
    }
  } catch (error) { recovery = true; message = `${error instanceof Error ? error.message : 'Storage unavailable.'} The original save is preserved; saving is paused.`; }
  let history = startHistory(world),promoted=world.version===3,mainWorld=world;
  const branching=()=>!!journal&&(journal.branches.active!==null||journal.branches.transitioning);
  const retainVersion=(next:typeof history)=>{if(branching())return next;if(next.present.version===3)promoted=true;return promoted&&next.present.version!==3?{...next,present:{...next.present,version:3 as const}}:next;};
  const listeners = new Set<(reason?:'document') => void>(),cameraListeners=new Set<()=>void>(),replaceListeners=new Set<()=>void>();
  let comparisonWorld:World|undefined;
  const mainListeners=new Set<()=>void>();
  const presentationListeners=new Set<()=>void>();
  const publishPresentation=()=>presentationListeners.forEach(listener=>listener());
  const slot=()=>promoted?slot3:slot2;
  const record=(before:World,after:World,group?:string)=>{
    if(!journal)return;
    if(group?.startsWith('composer:')||group==='derived:auto-palette'){journal.branches.changed('workspace');return;}
    const next=snapshot(after);
    journal.record('workspace',snapshot(before),next,['omnium',...(!sameValue(before.appearance,after.appearance)?['appearance' as const]:[]),...(!sameValue(before.settings,after.settings)||!sameValue(before.scene,after.scene)?['settings' as const]:[])],journal.contextPath,group,branchSnapshot(after,next));
  };
  function publish(cameraOnly=false,reason?:'document') {
    if (!branching()&&!recovery) {
      try { storage.setItem(slot(), JSON.stringify(history.present)); message = ''; }
      catch { message = 'Saving failed. This world remains in this tab; keep it open.'; }
    }
    if(!branching()){mainWorld=history.present;mainListeners.forEach(listener=>listener());}
    if(cameraOnly)cameraListeners.forEach(listener=>listener());else listeners.forEach(listener=>listener(reason));
  }
  function replace(value: unknown) {
    if(branching())throw Error("Return to Main before replacing the workspace.");
    const previous=history.present;
    const candidate = structuredClone(checkedWorld(value));
    journal?.comparison.clear();
    if(promoted)candidate.version=3;
    // Save recovery first. A quota/storage failure must leave the active world untouched.
    const before = recovery ? storage.getItem(slot3) ?? storage.getItem(slot2) ?? storage.getItem('omnium.v2.world.1') ?? JSON.stringify(history.present) : JSON.stringify(history.present);
    const targetSlot=candidate.version===3?slot3:slot2;
    storage.setItem(`${targetSlot}.before-import`, before);
    storage.setItem(candidate.version===3?slot3:slot2, JSON.stringify(candidate));
    history = retainVersion(journal?startHistory(candidate):recordHistory(history, candidate)); recovery = false; message = '';
    record(previous,history.present);mainWorld=history.present;mainListeners.forEach(listener=>listener());
    listeners.forEach(listener => listener());
    replaceListeners.forEach(listener=>listener());
  }
  // A branch projection is an immutable patch result. Reuse its unchanged
  // validated fields and detach only fields that might be normalized.
  function branchWorld(value:any,camera:CameraState|undefined,previous=history.present,session=mainWorld.session,checkBytes=true){
    const map=nodeMap(previous.nodes),authored=snapshot(previous),rules=value.appearance?.imageColors;
    const nodes=value.nodes===authored.nodes?previous.nodes:(Object.values(value.nodes) as World['nodes']).map(node=>{
      const key=JSON.stringify(node.origin),prior=map[key];
      if(prior&&sameValue(authored.nodes[key],node)&&!!rules?.[key]?.imageV2===!!previous.appearance?.imageColors?.[key]?.imageV2)return prior;
      const copy=structuredClone(node);
      if(rules?.[key]?.imageV2&&copy.textAppearance&&prior?.textAppearance?.palette!==undefined)
        copy.textAppearance.palette=prior.textAppearance.palette;
      return copy;
    });
    const next=withCamera({...value,session,nodes} as World,camera);
    if(sameValue(authored.appearance,next.appearance))next.appearance=previous.appearance;
    else if(next.appearance!==undefined){
      next.appearance=structuredClone(next.appearance);
      if(rules?.default?.imageV2&&next.appearance.text&&previous.appearance?.text?.palette!==undefined)
        next.appearance.text.palette=previous.appearance.text.palette;
    }
    if(next.settings!==previous.settings&&next.settings!==undefined)next.settings=structuredClone(next.settings);
    return checkBytes?checkedWorld(next,previous):validateWorld(next,previous);
  }
  function saveMainWorld(value:World){
    if(value.version===3)promoted=true;
    mainWorld=promoted&&value.version!==3?{...value,version:3}:value;
    if(!recovery)try{storage.setItem(slot(),JSON.stringify(mainWorld));message='';}catch{message='Saving failed. This world remains in this tab; keep it open.';}
    mainListeners.forEach(listener=>listener());
  }
  journal?.register('workspace',{read:()=>snapshot(history.present),branch:{immutable:true,read:()=>branchSnapshot(history.present),validate:value=>{const checked=branchSnapshot(branchWorld(value,history.present.camera));if(!sameValue(checked,value))throw Error('Some values are no longer accepted by the workspace schema.');},saveMain:value=>saveMainWorld(branchWorld(value,mainWorld.camera,mainWorld)),write:value=>{
    history=retainVersion(startHistory(branchWorld(value,history.present.camera)));publish();
  }},comparison:{read:()=>history.present,show:(value:World)=>{
    // Keep the live session and camera; only the presented workspace is replaced.
    comparisonWorld=withCamera({...value,version:history.present.version,session:history.present.session},history.present.camera);publishPresentation();
  },clear:()=>{comparisonWorld=undefined;publishPresentation();}},write:value=>{
    const previous=history.present,restored=branchWorld({...value,version:previous.version},previous.camera,previous,previous.session,false);
    history=retainVersion(startHistory(restored));publish();
  }});
  function commitCandidate(candidate:World,group?:string,reason?:'document'){
    const next=journal?sameValue(history.present,candidate)?history:startHistory(candidate):group==='derived:auto-palette'?{...history,present:candidate}:recordHistory(history,candidate,group);
    if(next!==history){const previous=history.present;history=retainVersion(next);record(previous,history.present,group);publish(false,reason);}
  }
  return {
    replace,
    recover() {
      const saved = storage.getItem(`${slot()}.before-import`);
      if (saved === null) throw Error('No workspace replacement backup exists.');
      replace(JSON.parse(saved));
    },
    get world() { return history.present; },
    get mainWorld(){return mainWorld;},
    saveMainCamera(value:CameraState){validateCameraState(value);if(!sameValue(mainWorld.camera,value))saveMainWorld(withCamera(mainWorld,structuredClone(value)));},
    subscribeMain(listener:()=>void){mainListeners.add(listener);return()=>mainListeners.delete(listener);},
    get presentationWorld(){return comparisonWorld??history.present;},
    subscribePresentation(listener:()=>void){presentationListeners.add(listener);return()=>{presentationListeners.delete(listener);};},
    get message() { return journal?.message || message; },
    get canUndo() { return journal?journal.candidates('undo').length>0:history.past.length > 0; },
    get canRedo() { return journal?journal.candidates('redo').length>0:history.future.length > 0; },
    subscribe(listener: (reason?:'document') => void) { listeners.add(listener); return () => listeners.delete(listener); },
    subscribeCamera(listener:()=>void){cameraListeners.add(listener);return()=>cameraListeners.delete(listener);},
    subscribeReplace(listener:()=>void){replaceListeners.add(listener);return()=>replaceListeners.delete(listener);},
    setCamera(value:CameraState){if(comparisonWorld)return;validateCameraState(value);if(sameValue(history.present.camera,value))return;history={...history,present:{...history.present,camera:structuredClone(value)}};publish(true);},
    change(edit: (candidate: World) => void, group?: string) {
      const previous=history.present,candidate=editState(previous,edit);
      if(candidate===previous)return;
      if(!sameValue(candidate.appearance?.importedFonts,previous.appearance?.importedFonts))checkedWorld(candidate,previous);
      else validateWorld(candidate,previous);
      commitCandidate(candidate,group);
    },
    changeDocument(origin:Origin,text:NodeText,group?:string,generated?:{from:number;insert:string}){
      const previous=history.present,node=locate(previous,origin);if(!node)throw Error('This node was removed. Copy the document before closing.');
      validateNodeText(text,new Set(previous.nodes.map(node=>JSON.stringify(node.origin))));
      const updated={...node,text:structuredClone(text),...(node.variantOf?{overrides:[...new Set([...(node.overrides??[]),'text'])]}:{})};
      const candidate={...previous,nodes:previous.nodes.map(value=>value===node?updated:value)};
      if(generated&&journal&&!node.variantOf){
        const before=node.text,old=before?.content??[],prefix:TextPart[]=[],removed:TextPart[]=[];let offset=0;
        for(const part of old){const size=typeof part==='string'?part.length:1,cut=Math.max(0,Math.min(size,generated.from-offset));if(typeof part==='string'){if(cut)prefix.push(part.slice(0,cut));if(cut<size)removed.push(part.slice(cut));}else (cut?prefix:removed).push(part);offset+=size;}
        const transform=(value:unknown)=>{const prior=(value as NodeText|undefined)?.content??[];if(!removed.length)return normalizeText([...prior,generated.insert]);
          const parts=[...prior];let matches=true;for(const part of [...removed].reverse()){const last=parts.pop();if(typeof part==='string'&&typeof last==='string'&&last.endsWith(part)){if(last.length>part.length)parts.push(last.slice(0,-part.length));}else if(!sameValue(last,part)){matches=false;break;}}
          return normalizeText([...(matches?parts:prior),generated.insert]);};
        history=retainVersion(startHistory(candidate));journal.rebase('workspace',['nodes',JSON.stringify(origin),'text'],transform,before,text,branchSnapshot(candidate));publish(false,'document');
      }else commitCandidate(candidate,group,'document');
    },
    undo() {if(journal){journal.travel('undo');return;} const next = undoHistory(history); if (next !== history) { history = retainVersion({...next,present:withCamera(next.present,history.present.camera)}); publish(); } },
    redo() {if(journal){journal.travel('redo');return;} const next = redoHistory(history); if (next !== history) { history = retainVersion({...next,present:withCamera(next.present,history.present.camera)}); publish(); } },
  };
}
