import {dropdown} from './dropdown.ts';
import {withWorkspaceImages,prepareWorkspaceImages,prepareBinaryWorkspaceImages,preparedWorkspacePictures,
  localWorkspaceImages,withBinaryWorkspaceImages,type WorkspaceImage} from '../core/workspaceImages.ts';
import { panel } from './panel.ts';
import { checkedWorld, sceneReferences, TRANSFER_BYTES } from '../core/transfer.ts';
import { availableChoice, createPartsFile, fullChoice, hasChoice, inspectPartsFile, preparePartsImport, scenesForChoice, type PartsFile, type TransferChoice, type ExcludedTransferPart } from '../core/transferParts.ts';
import type { World } from '../core/model.ts';
import { listLocalScenes, saveLocalScenes, downloadScene, deleteLocalScene } from '../scene/library.ts';
import {IMAGE_ID} from '../scene/imageIdentity.ts';

type Host = { account?:()=>void; omnic?:()=>void;atlas?:()=>void;draft?: HTMLElement; read: () => World; replace: (world: World) => void; recover: () => void; resetDefaults: () => void; beforeReplace: () => void; selected?: () => string[] };
export function workspacePanel(host: Host) {
  let live = true, busy = false, stopCloud=()=>{};
  let cloudContext:import('../backend/workspaceContext.ts').WorkspaceContext|undefined;
  const view = panel('Workspace', () => { if (busy) return false; live = false; stopCloud(); });
  const actions = document.createElement('div'), output = document.createElement('output'); output.setAttribute('role', 'status'); view.body.append(actions, output);
  const buttons: HTMLButtonElement[] = [];
  if(host.draft)actions.append(host.draft);
  const options = document.createElement('fieldset'), filename = document.createElement('input');
  options.className = 'transfer-parts';
  filename.value = 'omnium-workspace'; filename.setAttribute('aria-label', 'File name'); filename.maxLength = 100;
  const destination=document.createElement('select'),cloudRoot=document.createElement('div');destination.setAttribute('aria-label','Workspace storage');
  for(const [value,label] of [['file','File'],['account','Account cloud']]){const option=document.createElement('option');option.value=value;option.textContent=label;destination.append(option);}
  view.body.prepend(dropdown(destination),cloudRoot,filename, options);
  destination.onchange=()=>{if(busy)return;stopCloud();cloudContext=undefined;cloudRoot.replaceChildren();filename.hidden=destination.value!=='file';if(destination.value==='account')void run(async()=>{const {workspacePicker}=await import('../backend/workspacePicker.ts');if(!live)return;const picker=workspacePicker(cloudRoot,context=>{cloudContext=context;},{create:true,account:host.account,error:error=>{output.textContent=String(error);}});stopCloud=picker.dispose;});};
  let source: PartsFile | undefined, sourcePictures: ReadonlyMap<string,WorkspaceImage>|undefined,
    baseline: World | undefined, choice: TransferChoice, excluded:ExcludedTransferPart[]=[];
  function choices() {
    options.replaceChildren();
    const world = source?.world ?? host.read(), available = source ? availableChoice(source) : fullChoice(world);
    choice = structuredClone(available);
    function check(label: string, checked: boolean, change: (value: boolean) => void) {
      const row = document.createElement('label'), input = document.createElement('input'); input.type = 'checkbox'; input.checked = checked;
      input.onchange = () => change(input.checked); row.append(input, document.createTextNode(label)); options.append(row); return input;
    }
    const availableNodes = new Set(available.nodes), nodeInputs = new Map<string, HTMLInputElement>();
    const partInputs = new Map<'settings' | 'scene' | 'appearance', HTMLInputElement>();
    const all = check('All', true, value => { choice = value ? structuredClone(available) : { nodes: [], settings: false, scene: false, appearance: false }; draw(); });
    const allRow = document.createElement('div'); allRow.className = 'transfer-all';
    all.parentElement!.before(allRow); allRow.append(all.parentElement!);
    const rows = document.createElement('div'); options.append(rows);
    const content = document.createElement('details'), summary = document.createElement('summary'), nodeRows = document.createElement('div');
    const contentInput = check('Node contents', true, value => { choice.nodes = value ? [...available.nodes] : []; draw(); });
    contentInput.disabled = !available.nodes.length;
    // The disclosure marker precedes the compact checkbox label.
    summary.style.display = 'flex';
    summary.style.alignItems = 'center';
    summary.style.gap = '4px';
    const arrow = document.createElement('span');
    arrow.textContent = '▸'; arrow.setAttribute('aria-hidden', 'true');
    content.ontoggle = () => { arrow.textContent = content.open ? '▾' : '▸'; };
    summary.append(arrow, contentInput.parentElement!);
    content.append(summary, nodeRows); rows.append(content);
    nodeRows.style.paddingInlineStart = '1em';
    world.nodes.forEach((node, index) => {
      const id = JSON.stringify(node.origin); if (!availableNodes.has(id)) return;
      const input = check(node.label || `Node ${index + 1}`, true, value => { choice.nodes = value ? [...choice.nodes, id] : choice.nodes.filter(key => key !== id); draw(); });
      nodeRows.append(input.parentElement!); nodeInputs.set(id, input);
    });
    for (const [part, label] of [['settings','World settings'],['scene','Scene settings'],['appearance','Appearance']] as const) if (available[part]) {
      const input = check(label, true, value => { choice[part] = value; draw(); }); rows.append(input.parentElement!); partInputs.set(part, input);
    }
    function draw() {
      all.checked = choice.nodes.length === available.nodes.length && ['settings','scene','appearance'].every(part => choice[part as 'settings'] === available[part as 'settings']);
      all.indeterminate = hasChoice(choice) && !all.checked;
      contentInput.checked = available.nodes.length > 0 && choice.nodes.length === available.nodes.length;
      contentInput.indeterminate = choice.nodes.length > 0 && !contentInput.checked;
      const chosen = new Set(choice.nodes);
      nodeInputs.forEach((input, id) => { input.checked = chosen.has(id); });
      partInputs.forEach((input, part) => { input.checked = choice[part]; });
    }
    draw();
    for(const part of excluded){const disabled=check(part.label+' (incompatible)',false,()=>{});disabled.disabled=true;disabled.parentElement!.title=part.reason;}
    all.disabled=!hasChoice(available);
    if (!source && host.selected) {
      const selected = document.createElement('button'); selected.textContent = 'cur'; selected.setAttribute('aria-label','Current selection'); selected.onclick = () => { choice = { nodes: host.selected!().filter(id => available.nodes.includes(id)), settings: false, scene: false, appearance: false }; draw(); }; allRow.append(selected);
    }
  }
  choices();
  async function run(action: () => void | Promise<void>) {
    if (busy) return;
    busy = true; destination.disabled=true; cloudRoot.inert=true; options.disabled = true; filename.disabled = true; buttons.forEach(button => button.disabled = true); output.textContent = '';
    try { await action(); } catch (error) { output.textContent = error instanceof Error ? error.message : String(error); }
    finally { busy = false; destination.disabled=false; cloudRoot.inert=false; options.disabled = false; filename.disabled = false; buttons.forEach(button => button.disabled = false); }
  }
  function button(label: string, action: () => void, glyph?:string) { const b = document.createElement('button'); b.textContent = glyph??label; if(glyph==='⤒'||glyph==='⤓'){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','1.25em');svg.setAttribute('height','1.25em');svg.setAttribute('aria-hidden','true');svg.style.verticalAlign='middle';const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',glyph==='⤒'?'M2 3H22 M12 21V7 M7 12L12 7L17 12':'M2 21H22 M12 3V17 M7 12L12 17L17 12');path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.6');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');svg.append(path);b.replaceChildren(svg);} if(glyph){b.title=label;b.setAttribute('aria-label',label);} b.onclick = action; buttons.push(b); actions.append(b); return b; }
  if(host.omnic)button('Omnic',host.omnic);if(host.atlas)button('Atlas',host.atlas);
  function selectedFile(){
    const file=createPartsFile(structuredClone(checkedWorld(source?.world??host.read())),choice);
    if(source){const required=scenesForChoice(source,choice);file.scenes=source.scenes.filter(image=>required.has(image.id));if(source.parts?.complete===false)file.parts!.complete=false;return file;}
    return file;
  }
  const saveButton=button('Save', () => void run(async () => {
    const context=cloudContext,valid=context?.current(),id=context?.state.id;
    if(destination.value==='account'&&(!context||!id||!context.state.canWrite))throw Error('Choose an account workspace with write access.');
    let file=selectedFile();
    if(context&&id&&valid){
      const {loadPrivateWorkspace,savePrivateWorkspace}=await import('../backend/workspaces.ts');
      const expected=await loadPrivateWorkspace(context.client,id);
      if(!live||!valid())return;
      let pictures=sourcePictures;
      if(source&&!pictures){
        const prepared=await prepareWorkspaceImages(file);
        file=prepared.file;pictures=preparedWorkspacePictures(prepared.prepared);
      }else if(pictures&&[...sceneReferences(file.world)].some(id=>!IMAGE_ID.test(id))){
        const prepared=await prepareBinaryWorkspaceImages(file,pictures);
        file=prepared.file;pictures=preparedWorkspacePictures(prepared.prepared);
      }
      pictures??=await localWorkspaceImages(sceneReferences(file.world));
      await savePrivateWorkspace(context.client,id,file,pictures,expected,crypto.randomUUID(),()=>live&&valid());
      if(valid())output.textContent='Saved';
      return;
    }
    if(sourcePictures)await withBinaryWorkspaceImages(file,sourcePictures);
    else if(!source)await withWorkspaceImages(file);
    const blob=new Blob([JSON.stringify(file)],{type:'application/json'});if(blob.size>TRANSFER_BYTES)throw Error('Workspace file exceeds 145 MiB.');
    downloadScene(blob,`${filename.value.trim().replace(/[^a-zA-Z0-9 _.-]/g,'_').replace(/\.json$/i,'')||'omnium-workspace'}.json`);output.textContent='Saved';
  }), '⤒');
  const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json'; input.hidden = true; view.body.append(input);
  const loadButton=button('Load', () => {if(destination.value==='file'){input.click();return;}void run(async()=>{const context=cloudContext,id=context?.state.id;if(!context||!id)throw Error('Choose an account workspace.');const valid=context.current(),{openPrivateWorkspace}=await import('../backend/workspaces.ts'),{file,pictures}=await openPrivateWorkspace(context.client,id);if(live&&valid())stage(file,pictures);});}, '⤓');
  input.onchange = () => {
    const file = input.files?.[0]; input.value = ''; if (!file) return;
    void run(async () => {
      if (file.size > TRANSFER_BYTES) throw Error('Workspace file exceeds 145 MiB.');
      const inspected=inspectPartsFile(await file.text());stage(inspected.file,undefined,inspected.excluded);
    });
  };
  function stage(candidate:PartsFile,pictures?:ReadonlyMap<string,WorkspaceImage>,rejected:ExcludedTransferPart[]=[]){if(!live)return;source=candidate;sourcePictures=pictures;baseline=host.read();excluded=rejected;choices();syncStage();output.textContent=rejected.length?(hasChoice(choice)?'Choose compatible parts. Incompatible categories are excluded: ':'No compatible transferable categories: ')+rejected.map(part=>part.label+' ('+part.reason+')').join('; '):'Choose parts to replace';}
  function clearStage(){source=undefined;sourcePictures=undefined;baseline=undefined;excluded=[];choices();syncStage();}
  const cancelButton=button('Cancel load', () => {clearStage();output.textContent='';}, '×');
  const confirmButton=button('Confirm selected replacement', () => void run(async () => {
      if (!source || !baseline) throw Error('Open an import file first.');
      if (!hasChoice(choice)) throw Error('Choose at least one part.');
      const required = scenesForChoice(source, choice);
      const selection={...source,world:createPartsFile(source.world,choice).world,scenes:source.scenes.filter(image=>required.has(image.id))};
      const {file:selectedFile,prepared}=sourcePictures?await prepareBinaryWorkspaceImages(selection,sourcePictures):await prepareWorkspaceImages(selection);
      const world = preparePartsImport(baseline, selectedFile, choice, 'selected');
      if (host.read() !== baseline) throw Error('Workspace changed during import. Retry.');
      const existing = new Set((prepared.length ? await listLocalScenes(true) : []).map(item => item.id));
      await saveLocalScenes(prepared);
      try {
        if (host.read() !== baseline) throw Error('Workspace changed during import. Retry.');
        host.beforeReplace(); host.replace(world); clearStage(); output.textContent = 'Imported';
      } catch (error) {
        if (host.read() === baseline) await Promise.allSettled([...new Set(prepared.map(item => item.id))].filter(id => !existing.has(id)).map(id=>deleteLocalScene(id)));
        throw error;
      }
    }), '✓');
  const resetButton=button('Reset to defaults', () => void run(() => {
    if (!confirm('Reset global settings and shortcuts to the website defaults? Nodes, documents, images and saved presets will be kept.')) return;
    const before=host.read();
    host.resetDefaults();
    if(source&&baseline===before)baseline=host.read();
    output.textContent='Website defaults applied';
  }), '⟳');
  const recoverButton=button('Recover previous', () => void run(() => {
    if (!confirm('Restore the workspace from before the last replacement?')) return;
    host.beforeReplace(); host.recover(); output.textContent = 'Recovered';
  }), '←');
  function syncStage(){const staged=!!source;confirmButton.hidden=cancelButton.hidden=!staged;saveButton.hidden=loadButton.hidden=resetButton.hidden=recoverButton.hidden=staged;}
  syncStage();
  return view;
}
