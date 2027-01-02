import {defaultWindowPulse,windowPulseControls,pulseWindow} from '../properties/windowPulse.ts';
import {autocorrectEnabled,correctLastSelection,setAutocorrect} from '../text/autocorrect.ts';
import {dropdown} from '../ui/dropdown.ts';
import type {PaletteSettings} from '../properties/textPalette.ts';
import {uiEmissionControls} from './uiEmissionControls.ts';
import {paintForm} from '../ui/visualControls.ts';
import {autoColorPresetControls} from './autoColorPresets.ts';
import {appearanceStateControls} from './appearanceStateControls.ts';
import type {Paint} from '../properties/visual.ts';
import {imageTrash} from './imageTrash.ts';
import {localSceneStorage,type SceneStorage,type SceneImage} from './storage.ts';
import {watchFields} from '../ui/formState.ts';
import {VIEW_ROUTE} from '../ui/viewHistory.ts';
import { DEFAULT_BACKGROUND } from './defaultBackground.ts';
import { audioControls } from './audioControls.ts';
import {normalizeRipples,RIPPLE_CONTROLS,isRefractionSharedKey,isRefractionControlKey,refractionControlValue,rippleLinkMode,setRippleLinkMode,setRippleControl,setRippleEffectEnabled,type RippleKey} from './rippleSettings.ts';
import {resolveMouseTrailSettings,MOUSE_TRAIL_LIMITS,type MouseTrailSettings} from '../properties/mouseTrailSettings.ts';
import {ruleAutoGlow,paintHierarchyKeys,setPaintHierarchyActive} from './autoColors.ts';
import {sceneSlider} from './sceneSlider.ts';
import { normalizeSceneVfx } from './vfx.ts';
import { panel } from '../ui/panel.ts';
import { field } from '../ui/fields.ts';
import { liveForm } from '../ui/liveForm.ts';
import { property, type Property, type Value } from '../properties/pool.ts';
import vfxFunction from './vfx.function.ts';
import { defaultScene, type SceneSettings } from './state.ts';
import { NORMALIZATION_FIELDS, normalizationProperty, editNormalization } from './normalization.ts';
import { WAVE_CONTROLS, WAVE_PRESETS, serializeSceneVfx } from './vfx.ts';
import { readWavePresets, appendWavePreset } from './wavePresets.ts';
import { importLocalScene, downloadScene, saveCopiedPrompt, type ScenePromptSnapshot } from './library.ts';
import { sceneAudioSnapshot, subscribeSceneAudio, toggleSceneSystemAudio, forgetSceneSystemAudio } from './audio.ts';
import { readSystemAudioPreference } from './systemAudioPreference.ts';
import { resolveScenePrompt } from './contracts.ts';
import { locate, sameOrigin, type Origin, type World } from '../core/model.ts';
import type { createSceneSession } from './session.ts';

type Host = { exposeIntensity?:(origin?:Origin)=>void; previewTheme?:(origin:Origin|undefined,settings?:PaletteSettings)=>Paint|undefined; previewText?:(origin:Origin|undefined,patch?:Paint)=>void; account?:()=>void; subscribe:(listener:()=>void)=>()=>void; read: () => World; selected: () => readonly Origin[]; change: (edit: (world: World) => void, group?: string) => void; preview: (world: World) => void; previewAppearance?: (world:World)=>void; session: ReturnType<typeof createSceneSession>; feedback: (text: string) => void };
export const SCENE_TABS=[['image','AC'],['font','Text'],['waves','Waves'],['ripples','Ripples'],['refraction','Refraction'],['world','World'],['pulse','Pulse'],['audio','Audio'],['normalization','Normalize'],['prompt','Image'],['experiments','Experiments']]as const;
export type SceneTab=typeof SCENE_TABS[number][0];
export function scenePanel(host: Host,initialTab:SceneTab='image') {
  let live = true, imageVersion=0;let storage:SceneStorage=localSceneStorage,accountImages=false;const materialized=new Map<string,string>(),generationRetry:import('../backend/sceneGenerationControls.ts').GenerationRetry={}; let target: Origin | undefined = initialTab==='prompt'||initialTab==='experiments'?host.selected()[0]:undefined;
  let currentTab:SceneTab=initialTab;
  const subscriptions: (() => void)[] = [];
  const view = panel('Systems', () => { live = false; for (const stop of subscriptions.splice(0)) stop(); host.previewTheme?.(target);host.preview(host.read()); });
  const navigation = document.createElement('nav'), body = document.createElement('div'); navigation.className = 'scene-tabs'; body.className = 'scene-content'; view.body.append(navigation, body);
  function attempt(action: () => void | Promise<void>) { try{void Promise.resolve(action()).catch(error => host.feedback(error instanceof Error ? error.message : String(error)));}catch(error){host.feedback(error instanceof Error ? error.message : String(error));} }
  function button(label: string, action: () => void | Promise<void>, parent: HTMLElement = body) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => attempt(action); parent.append(b); return b; }
  function clear() { imageVersion++; for (const stop of subscriptions.splice(0)) stop(); body.replaceChildren(); }
  function update(edit: (settings: SceneSettings) => void, group?: string) { host.change(world => { world.scene ??= defaultScene(); edit(world.scene); }, group); }
  function currentImage() { const w = host.read(), node = target && locate(w, target); return node?.scene !== undefined ? node.scene : w.scene?.image ?? null; }
  function assign(image: string | null) { host.change(world => { if (target) { const node = locate(world, target); if (!node) throw Error('Image destination no longer exists.'); node.scene = image; } else { world.scene ??= defaultScene(); world.scene.image = image; } }); }
  function promptSnapshot(): ScenePromptSnapshot {
    const world = host.read(), origin=target??host.selected()[0],node = origin && locate(world, origin); if (!node) throw Error('Select a node for the prompt input.');
    const settings = world.scene ?? defaultScene(), input = { id: JSON.stringify(node.origin), label: node.label, notes: node.text?.content.map(part => typeof part === 'string' ? part : part.word ?? '').join('') ?? '' };
    return { prompt: settings.prompt, variable: settings.variable, source: settings.source, node: input, resolved: resolveScenePrompt(settings.prompt, settings.variable, settings.source, input), copiedAt: new Date().toISOString() };
  }
  async function applyImage(library:SceneStorage,image:SceneImage,captured:Origin|undefined,previous:string|null,input:ScenePromptSnapshot|null){
    if(!live||!library.current()||image.state&&image.state!=='ready')return;
    const id=library===localSceneStorage?image.id:image.localId??(await importLocalScene(new File([await library.download(image)],image.name,{type:image.media_type??'image/png'}),input)).id;
    if(!live||!library.current())return;materialized.set(`${library.key}:${image.id}`,id);
    if ((captured === undefined && target === undefined || captured && target && sameOrigin(captured, target)) && currentImage() === previous && (!captured || locate(host.read(), captured))) assign(id);
    else host.feedback('Image saved in the library; its destination changed. Apply it when ready.');
  }
  async function receive(file: File, captured: Origin | undefined, previous: string | null,refresh:()=>Promise<void>) {
    const input = captured ? (() => { try { return promptSnapshot(); } catch { return null; } })() : null;
    const library=storage,image=await library.upload(file,input);await applyImage(library,image,captured,previous,input);if(live&&currentTab==='prompt')await refresh();
  }
  function destination(refresh:()=>void|Promise<void>){
    const scope = document.createElement('select'); scope.setAttribute('aria-label', 'Scene destination');
    for (const [value, label] of [['default','Default background'],['node','Selected node']]) { const option = document.createElement('option'); option.value = value; option.textContent = label; if (value === 'node') option.disabled = !host.selected().length; scope.append(option); }
    scope.value = target ? 'node' : 'default'; scope.onchange = () => { target = scope.value === 'node' ? host.selected()[0] : undefined; attempt(refresh); }; body.append(dropdown(scope));
  }
  function autoColors(){
    clear();destination(autoColors);
    subscriptions.push(autoColorPresetControls(host,body,target,'image',attempt));
    const emitter=uiEmissionControls(host,body,subscriptions,attempt,'ac',target);
    if(emitter)body.append(emitter.tail,emitter.header);
  }
  function worldControls(){
    clear();
    const label=document.createElement('label'),toggle=document.createElement('input');
    toggle.type='checkbox';label.append('Hide nodes behind windows',toggle);body.append(label);
    const sync=()=>{toggle.checked=host.read().settings?.hideNodesBehindWindows!==false;};
    toggle.onchange=()=>attempt(()=>{
      try{
        host.change(world=>{
          world.settings??={latticeScale:1,names:'expanded'};
          if(toggle.checked)delete world.settings.hideNodesBehindWindows;
          else world.settings.hideNodesBehindWindows=false;
        });
      }finally{sync();}
    });
    subscriptions.push(host.subscribe(sync));sync();
  }
  function experiments(){
    clear();if(!target&&host.selected().length)target=host.selected()[0];destination(experiments);
    subscriptions.push(appearanceStateControls(host,body,target,attempt));
    if(host.exposeIntensity)button('Expose intensity in world',()=>host.exposeIntensity?.(target));
  }
  async function images(){
    if(!live||currentTab!=='prompt')return;
    clear();const version=++imageVersion;
    destination(images);
    controls('prompt',false);
    const location=document.createElement('select');location.setAttribute('aria-label','Image storage');
    for(const [value,label] of [['local','Local'],['account','Account cloud']]){const option=document.createElement('option');option.value=value;option.textContent=label;location.append(option);}location.value=accountImages?'account':'local';location.onchange=()=>{accountImages=location.value==='account';if(!accountImages)storage=localSceneStorage;attempt(images);};body.append(dropdown(location));
    if(accountImages){
      const {workspacePicker}=await import('../backend/workspacePicker.ts'),{privateSceneStorage}=await import('../backend/sceneLibrary.ts');if(!live||version!==imageVersion)return;
      let initial=true;const picker=workspacePicker(body,context=>{if(initial){storage=privateSceneStorage(context);return;}if(live)attempt(images);},{account:host.account,error:error=>host.feedback(String(error))});initial=false;subscriptions.push(picker.dispose);
      if(!picker.context.state.id)return;
    }
    const library=storage;
    const importButton=button('Import image',()=>{
      const file=document.createElement('input');file.type='file';file.accept='image/png,image/jpeg,image/webp';
      const captured=target,previous=currentImage();file.onchange=()=>{if(file.files?.[0]&&library===storage)attempt(()=>receive(file.files![0],captured,previous,refreshLibrary));};file.click();
    });
    importButton.disabled=!library.writable();
    button('Paste image', async () => {
      const captured = target, previous = currentImage(), clipboard = await navigator.clipboard.read();
      for (const item of clipboard) { const type = item.types.find(type => ['image/png','image/jpeg','image/webp'].includes(type)); if (type) { if(library===storage)await receive(new File([await item.getType(type)], 'Pasted scene', { type }), captured, previous,refreshLibrary); return; } }
      throw Error('No image found on the clipboard.');
    }).disabled=!library.writable();
    button('Clear background', () => assign(null));
    const clearImages=button('Delete all images',async()=>{
      if(!library.current()||!library.writable())return;
      clearImages.disabled=true;
      try{
        const items=(await library.list()).filter(item=>item.id!==DEFAULT_BACKGROUND.id);
        if(!items.length||!library.current()||library!==storage)return;
        if(!window.confirm(`Delete all ${items.length} images from ${library===localSceneStorage?'the local library':'this cloud library'}? The built-in background will be kept. Older deletions may not be undoable.`))return;
        for(const item of items){
          if(!library.current())break;
          await library.remove(item,library===localSceneStorage?()=>host.change(world=>{if(world.scene?.image===item.id)world.scene.image=null;for(const node of world.nodes)if(node.scene===item.id)delete node.scene;}):undefined);
        }
      }finally{clearImages.disabled=!library.writable();if(live)await refreshLibrary();}
    });
    clearImages.disabled=!library.writable();
    if (target) button('Use default background', () => host.change(world => { const node = locate(world, target!); if (node) delete node.scene; }));
    const list = document.createElement('div');list.dataset.uiArrowScope='';body.append(list);
    let listVersion=0,syncImageLabels=()=>{};
    if(library===localSceneStorage)subscriptions.push(imageTrash().subscribe(()=>{if(live)queueMicrotask(()=>attempt(refreshLibrary));}));
    async function refreshLibrary(){
      if(!live||version!==imageVersion||!list.isConnected||!library.current())return;
      const request=++listVersion;
      const items = await library.list(); if (!live || !list.isConnected||version!==imageVersion||request!==listVersion||!library.current()) return;
      const focused=document.activeElement instanceof HTMLElement&&list.contains(document.activeElement)?document.activeElement:undefined;
      const oldRow=focused?.closest<HTMLElement>('[data-scene-image-id]'),imageId=oldRow?.dataset.sceneImageId,action=focused?.dataset.sceneImageAction,index=oldRow?[...list.children].indexOf(oldRow):0;
      list.replaceChildren();
      const imageLabels:(()=>void)[]=[];syncImageLabels=()=>{for(const sync of imageLabels)sync();};
      for (const item of items) {
        const row = document.createElement('div'); row.className = 'scene-image-row';row.dataset.sceneImageId=item.id;
        const imageButton=(label:string,action:string,run:()=>void|Promise<void>)=>{const control=button(label,run,row);control.dataset.sceneImageAction=action;return control;};
        const selected=()=>currentImage()===(library===localSceneStorage?item.id:materialized.get(`${library.key}:${item.id}`));
        const apply=imageButton('','apply',async()=>{await applyImage(library,item,target,currentImage(),null);if(live&&version===imageVersion)syncImageLabels();});
        apply.disabled=!!item.state&&item.state!=='ready';
        const sync=()=>{apply.textContent=`${selected()?'✓ ':''}${item.name}${item.state&&item.state!=='ready'?` · ${item.state}`:''}`;};imageLabels.push(sync);sync();
        imageButton('↓','download',async () => {const blob=await library.download(item);if(live&&library.current())downloadScene(blob,item.name);}).disabled=!!item.state&&item.state!=='ready';
        if(library.finalize&&item.state==='pending')imageButton('Finish upload','finalize',async()=>{await library.finalize!(item);if(live)await refreshLibrary();}).disabled=!library.canFinalize?.(item);
        if(item.id!==DEFAULT_BACKGROUND.id)imageButton('×','remove',async () => {
          if(!library.current())return;
          await library.remove(item,library===localSceneStorage?()=>host.change(world=>{if(world.scene?.image===item.id)world.scene.image=null;for(const node of world.nodes)if(node.scene===item.id)delete node.scene;}):undefined);
          if(live)await refreshLibrary();
        }).disabled=!library.writable();list.append(row);
      }
      if(imageId&&action){
        const row=[...list.children].find(child=>(child as HTMLElement).dataset.sceneImageId===imageId)??list.children[Math.min(index,list.children.length-1)];
        const control=row&&[...row.querySelectorAll<HTMLButtonElement>('button')].find(button=>button.dataset.sceneImageAction===action&&!button.disabled);
        (control??row?.querySelector<HTMLButtonElement>('button:not(:disabled)')??list.querySelector<HTMLButtonElement>('button:not(:disabled)')??importButton).focus({preventScroll:true});
      }
    }
    await refreshLibrary();
  }
  function controls(group: 'waves' | 'pulse' | 'normalization' | 'prompt',reset=true) {
    if(reset)clear();
    if (group === 'waves') {
      const row = document.createElement('div'); row.className = 'preset-row';
      button('+', () => { update(settings => { settings.presets = appendWavePreset(settings.presets, settings.vfx.waves, settings.vfx); }); controls('waves'); }, row);
      for (const [index, preset] of WAVE_PRESETS.entries()) button(String(index + 1), () => { update(settings => { Object.assign(settings.vfx, preset); }); controls('waves'); }, row);
      for (const preset of readWavePresets(host.read().scene?.presets)) button(preset.id.slice(6), () => { update(settings => { Object.assign(settings.vfx, preset.values, { waves: preset.waves }); }); controls('waves'); }, row);
      body.append(row);
    }
    const form = document.createElement('form'), values: { key: string; get: () => Value; input: HTMLInputElement|HTMLSelectElement }[] = [];
    const syncs:(()=>void)[]=[];
    const slider=sceneSlider(body,subscriptions,attempt,syncs,()=>{},()=>false,{feedback:host.feedback,loadDial:()=>import('../ui/operationMathDial.tsx')});
    if(group==='pulse'){
      const read=()=>host.read().settings?.windowPulse??defaultWindowPulse;
      let sample:Animation|undefined;
      subscriptions.push(()=>sample?.cancel());
      for(const {key,label,min,max,step} of windowPulseControls){
        slider(label,min,max,()=>read()[key],n=>host.change(world=>{
          world.settings??={latticeScale:1,names:'expanded'};
          world.settings.windowPulse={...(world.settings.windowPulse??defaultWindowPulse),[key]:n};
        }),{step,preferenceId:'windows:pulse:'+key,preview:n=>{
          if(n===undefined){sample?.cancel();sample=undefined;return;}
          sample=pulseWindow(view.root,{...read(),[key]:n},sample);
        }});
      }
    }
    const readScene=()=>host.read().scene??defaultScene();
    const addNumeric=(p:Property,read:()=>number,edit:(settings:SceneSettings,n:number)=>void,livePreview:boolean)=>{
      if(p.kind!=='number'||p.min===undefined||p.max===undefined)return false;
      slider(p.label,p.min,p.max,read,n=>update(settings=>edit(settings,n)),{parent:form,step:p.step??1,preview:livePreview?n=>{
        const world=host.read();if(n===undefined){host.preview(world);return;}
        const scene={...readScene()};edit(scene,n);host.preview({...world,scene});
      }:undefined});return true;
    };
    if (group === 'normalization') {
      const settings = host.read().scene ?? defaultScene();
      for (const definition of NORMALIZATION_FIELDS) {
        const p = property({ key: normalizationProperty(definition.key), label: definition.label, kind: definition.kind, ...(definition.kind === 'number' ? { min: definition.min, max: definition.max, step: .01 } : {}) });
        if(addNumeric(p,()=>Number(readScene().normalization[definition.key]),(scene,n)=>{scene.normalization=editNormalization(scene.normalization,{[definition.key]:n});},false))continue;
        const input = field(p, settings.normalization[definition.key]); form.append(input.row); values.push({ key: p.key, get: input.value, input:input.input });
      }
    } else if (group === 'prompt') {
      const settings = host.read().scene ?? defaultScene();
      const definitions: Property[] = [{ key:'prompt',label:'Prompt',kind:'text' },{ key:'variable',label:'Variable',kind:'text' },{ key:'source',label:'Input',kind:'select',options:[{id:'label',label:'Label'},{id:'notes',label:'Document'},{id:'label-and-notes',label:'Label + document'}] }];
      for (const p of definitions) { const input = field(property({ ...p, key: `scene.${p.key}` }), settings[p.key as 'prompt' | 'variable' | 'source']); form.append(input.row); values.push({ key: p.key, get: input.value, input:input.input }); }
    } else {
      const state = { sceneVfx: host.read().scene?.vfx ?? defaultScene().vfx };
      for (const [key, binding] of Object.entries(vfxFunction.inputs)) {
        const wave = key === 'scene.waves' || key === 'scene.maxFps' || WAVE_CONTROLS.some(control => `scene.${control.key}` === key);
        if(wave !== (group === 'waves')) continue;
        if(addNumeric({...binding.definition,key},()=>Number(binding.read({sceneVfx:readScene().vfx})),(scene,n)=>{scene.vfx=binding.write({sceneVfx:scene.vfx},n).sceneVfx;},true))continue;
        const input = field({ ...binding.definition, key }, binding.read(state)); form.append(input.row); values.push({ key, get: input.value, input:input.input });

      }
    }
    const apply = (settings: SceneSettings) => {
      const entries = Object.fromEntries(values.map(input => [input.key, input.get()]));
      if (group === 'normalization') settings.normalization = editNormalization(settings.normalization,Object.fromEntries(NORMALIZATION_FIELDS.filter(field=>normalizationProperty(field.key) in entries&&entries[normalizationProperty(field.key)]!==settings.normalization[field.key]).map(field=>[field.key,entries[normalizationProperty(field.key)]])));
      else if (group === 'prompt') Object.assign(settings, entries);
      else for (const [key, value] of Object.entries(entries)) settings.vfx = vfxFunction.inputs[key].write({ sceneVfx: settings.vfx }, value).sceneVfx;
    };
    subscriptions.push(liveForm(form, undoGroup => { try { update(apply, undoGroup); } catch (error) { host.feedback(error instanceof Error ? error.message : String(error)); } }));
    subscriptions.push(watchFields(form,values.map(control=>({input:control.input,read:()=>{const settings=readScene();if(group==='normalization')return settings.normalization[control.key.slice('scene.normalize.'.length) as keyof typeof settings.normalization];if(group==='prompt')return settings[control.key as 'prompt'|'variable'|'source'];return vfxFunction.inputs[control.key].read({sceneVfx:settings.vfx});}}))));
    const sync=()=>{for(const update of syncs)update();};subscriptions.push(host.subscribe(sync));sync();
    body.append(form);
    if(group==='prompt'){const mount=document.createElement('div');body.append(mount);const open=button('Cloud generation',async()=>{open.disabled=true;try{const module=await import('../backend/sceneGenerationControls.ts');if(live&&mount.isConnected){subscriptions.push(module.sceneGenerationControls(mount,promptSnapshot,generationRetry,host.account,error=>host.feedback(String(error))));open.remove();}}catch(error){open.disabled=false;throw error;}});}
    if (group === 'prompt') button('Copy resolved prompt', async () => { const input = promptSnapshot(); await navigator.clipboard.writeText(input.resolved); saveCopiedPrompt(input); host.feedback('Prompt copied. Import or paste the resulting image.'); });
    if (group === 'normalization') {
      const output = document.createElement('output'); body.append(output);
      const report = () => { const r = host.session.report; output.textContent = r ? `Luminance ${r.after.luminance.toFixed(2)} · Contrast ${r.after.contrast.toFixed(2)} · Saturation ${r.after.saturation.toFixed(2)}${r.unmet.length ? ` · Unmet: ${r.unmet.join(', ')}` : ''}` : ''; };
      const unsubscribe = host.session.subscribe(() => { if (!output.isConnected) unsubscribe(); else report(); }); subscriptions.push(unsubscribe); report();
    }
  }
  function ripples(mode:'movement'|'click'|'trail'='movement',effect:'emission'|'refraction'='emission'){
    clear();const tabs=document.createElement('div');tabs.className='preset-row';
    button(mode==='movement'?'✓ Movement':'Movement',()=>ripples('movement',effect),tabs);button(mode==='click'?'✓ Click':'Click',()=>ripples('click',effect),tabs);if(effect==='emission')button(mode==='trail'?'✓ Trail':'Trail',()=>ripples('trail'),tabs);body.append(tabs);
    const syncs:(()=>void)[]=[];
    const slider=sceneSlider(body,subscriptions,attempt,syncs,()=>{},()=>false,{feedback:host.feedback,loadDial:()=>import('../ui/operationMathDial.tsx')});
    const sync=()=>{for(const update of syncs)update();};
    const bindSync=()=>{subscriptions.push(host.subscribe(sync));sync();};
    if(mode==='trail'){
      const readTrail=()=>resolveMouseTrailSettings(host.read().settings?.mouseTrail);
      const trailWorld=(world:World,delta:Partial<MouseTrailSettings>):World=>({...world,settings:{...(world.settings??{latticeScale:1,names:'expanded'}),mouseTrail:{...resolveMouseTrailSettings(world.settings?.mouseTrail),...delta}}});
      const writeTrail=(delta:Partial<MouseTrailSettings>)=>host.change(world=>{world.settings=trailWorld(world,delta).settings;
       if(delta.enabled&&!ruleAutoGlow(world.appearance?.imageColors?.default,'trailGlow'))setPaintHierarchyActive(world,undefined,paintHierarchyKeys('ordinary',['trailGlow']),true);
      });
      const activation=document.createElement('label'),enabled=document.createElement('input');
      enabled.type='checkbox';activation.append('Mouse trail',enabled);body.append(activation);
      enabled.onchange=()=>attempt(()=>writeTrail({enabled:enabled.checked}));
      syncs.push(()=>{enabled.checked=readTrail().enabled;});
      for(const [key,label,scale,step] of [['thickness','Trail thickness (px)',1,1],['lifetime','Trail lifetime (ms)',1,10],['taper','Trail taper %',100,1],['fade','Trail fade',1,.05],['opacity','Trail opacity %',100,1]] as const){
       const [min,max]=MOUSE_TRAIL_LIMITS[key];
       const row=slider(label,min*scale,max*scale,()=>readTrail()[key]*scale,n=>writeTrail({[key]:n/scale}),{step,preview:n=>{
        const world=host.read();host.previewAppearance?.(n===undefined?world:trailWorld(world,{[key]:n/scale}));
       }});
       syncs.push(()=>{row.querySelector('input')!.disabled=!readTrail().enabled;});
      }
      bindSync();return;
    }
    const readAll=()=>normalizeRipples(host.read().scene?.vfx.ripples);
    const read=()=>readAll()[mode];
    const activation=document.createElement('form');activation.className='preset-row';
    const effectEnabled=(kind:'movement'|'click')=>{const p=readAll()[kind];return p.enabled&&p[effect];};
    const toggles=(['movement','click'] as const).map(kind=>{
      const control=field({key:'scene.ripples.'+kind+'.'+effect,label:kind==='movement'?'Movement enabled':'Click enabled',kind:'toggle'},effectEnabled(kind));
      activation.append(control.row);return {kind,control};
    });
    subscriptions.push(liveForm(activation,group=>update(settings=>{const next=normalizeRipples(settings.vfx.ripples);for(const {kind,control} of toggles){const p=next[kind],enabled=Boolean(control.value());if(enabled!==(p.enabled&&p[effect]))setRippleEffectEnabled(p,effect,enabled);}settings.vfx={...settings.vfx,ripples:next};},group)));
    subscriptions.push(watchFields(activation,toggles.map(({kind,control})=>({input:control.input,read:()=>effectEnabled(kind)}))));
    body.append(activation);
    const independent=()=>read().refractionConfig?.mode==='independent';
    const modes=document.createElement('div');modes.className='preset-row';body.append(modes);
    const choose=(selection:'linked'|'independent')=>update(settings=>{const next=normalizeRipples(settings.vfx.ripples);setRippleLinkMode(next,selection);settings.vfx={...settings.vfx,ripples:next};});
    const linked=button('Linked',()=>choose('linked'),modes),separate=button('Independent',()=>choose('independent'),modes);
    syncs.push(()=>{const link=rippleLinkMode(readAll());linked.textContent=link==='linked'?'✓ Linked':'Linked';separate.textContent=link==='independent'?'✓ Independent':'Independent';});
    const editedVfx=(settings:SceneSettings,key:RippleKey,n:number)=>{
      const next=normalizeRipples(settings.vfx.ripples);
      if(!setRippleControl(next[mode],effect,key,n))return settings.vfx;
      return {...settings.vfx,ripples:normalizeRipples(next)};
    };
    for(const {key,label,min,max,step} of RIPPLE_CONTROLS){
      if(mode==='click'&&(key==='spacing'||key==='velocity'))continue;
      if(effect==='emission'&&key==='distortion')continue;
      if(effect==='refraction'&&!isRefractionControlKey(key))continue;
      const readValue=()=>{const p=read();return effect==='refraction'&&isRefractionControlKey(key)?refractionControlValue(p,key):p[key];};
      const row=slider(label,min,max,readValue,n=>update(settings=>{settings.vfx=editedVfx(settings,key,n);}),{step,preferenceId:'scene:ripples:'+mode+':'+effect+':'+key,preview:n=>{
        const world=host.read();
        if(n===undefined){host.preview(world);return;}
        const scene=world.scene??defaultScene();
        host.preview({...world,scene:{...scene,vfx:editedVfx(scene,key,n)}});
      }});
      if(effect==='refraction'&&isRefractionSharedKey(key))syncs.push(()=>{const hidden=!independent();row.hidden=hidden;row.querySelector('input')!.disabled=hidden;});
    }
    bindSync();
  }
  function fonts() {
    clear();
    const typography=paintForm('text',[],host.read,host.change,host.feedback,patch=>host.previewText?.(undefined,patch),undefined,['font','fontSize','documentFontSize','embolden','boldSizeOffset','color'],true);
    body.append(typography.root);subscriptions.push(()=>typography.dispose());
    const correction=field({key:'document.autocorrect',label:'Autocorrect',kind:'toggle'},autocorrectEnabled(),true);
    correction.row.title='Correct common English typos as you type in documents.';
    correction.input.onchange=()=>setAutocorrect(Boolean(correction.value()));
    body.append(correction.row);
    button('Autocorrect selection',async()=>host.feedback(await correctLastSelection()));
    uiEmissionControls(host,body,subscriptions,attempt,'text');
  }
  function audio() {
    clear();
    const code = document.createElement('input'); code.type = 'password'; code.placeholder = 'Helper pairing code'; code.setAttribute('aria-label', 'System audio pairing code'); code.autocomplete = 'off'; code.value = readSystemAudioPreference()?.code ?? ''; body.append(code);
    button('System audio', () => toggleSceneSystemAudio(code.value)); button('Forget connection', () => { forgetSceneSystemAudio(); code.value = ''; });
    button('Light settings',()=>controls('pulse'));
    const response=audioControls({
      read:()=>normalizeSceneVfx(host.read().scene?.vfx).audioResponse,
      write:value=>update(settings=>{settings.vfx={...normalizeSceneVfx(settings.vfx),audioResponse:value};}),
      preview:value=>{const world=host.read();if(!value){host.preview(world);return;}const scene=world.scene??defaultScene();host.preview({...world,scene:{...scene,vfx:{...scene.vfx,audioResponse:value}}});},
      loadDial:()=>import('../ui/operationMathDial.tsx'),
      subscribe:host.subscribe,
      error:error=>host.feedback(error instanceof Error?error.message:String(error)),
    });
    body.append(response.root);subscriptions.push(()=>response.dispose());
    button('Copy settings',async()=>{await navigator.clipboard.writeText(serializeSceneVfx(host.read().scene?.vfx));host.feedback('Audio settings copied');});
    const output = document.createElement('output'); body.append(output);
    const statusUpdate = () => { output.textContent = sceneAudioSnapshot().status; };
    const unsubscribe = subscribeSceneAudio(() => { if (!output.isConnected) unsubscribe(); else statusUpdate(); }); subscriptions.push(unsubscribe); statusUpdate();
  }
  const show=(tab:SceneTab)=>{currentTab=tab;view.root.dispatchEvent(new CustomEvent(VIEW_ROUTE,{detail:[tab]}));if(tab==='image')autoColors();else if(tab==='world')worldControls();else if(tab==='experiments')experiments();else if(tab==='prompt')attempt(images);else if(tab==='font')fonts();else if(tab==='audio')audio();else if(tab==='ripples')ripples();else if(tab==='refraction')ripples('movement','refraction');else controls(tab);};
  for(const [tab,label]of SCENE_TABS)button(label,()=>show(tab),navigation);
  show(initialTab);return view;
}

