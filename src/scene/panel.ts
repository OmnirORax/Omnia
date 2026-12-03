import {PIXEL_CONTOUR_TUNING,pixelContourParameters,pixelContourValue} from '../properties/imagePixelContour.ts';
import {beginWallpaperSliderPreview,useDocumentWallpaper} from './documentWallpaper.ts';
import {focusPaletteCSS,isImageField,FOCUS_DISTRIBUTIONS} from '../properties/focusPalette.ts';
import {bindOperationValueControl} from '../ui/operationValueControl.ts';
import {readPaint,writePaint} from '../core/appearance.ts';
import {motifSwatches} from './motifSwatches.ts';
import {cropColorSettings,type MotifCandidate} from './colorCombo.ts';
import {focusTheme,setThemeFocus,setMotifMembership} from './themeControls.ts';
import {palettePaleAmount,paletteFillOpacity,imagePixelContrastFills,PALETTE_INKS,PALETTE_SCALE,PALETTE_SATURATION_MAX,PALETTE_PROGRESSIONS,PALETTE_DISTRIBUTION_AXES,PIXEL_GLOW_MODES,PIXEL_BRIGHTNESS_MAX,PIXEL_DENSITY_RADIUS_DEFAULT,PIXEL_DENSITY_SUPPRESSION_DEFAULT,type PaletteSettings} from '../properties/textPalette.ts';
import {TEXT_GLOW_MAX,TEXT_GLOW_SPREAD} from '../properties/textGlow.ts';
import type {Paint} from '../properties/visual.ts';
import {configureAutoColors,setAutoColorsEnabled,autoColorKey,autoColorImage} from './autoColors.ts';
import {openMotifCropPicker,type MotifPickerMode} from './motifCropPicker.ts';
import {MOTIF_COPY_MODES,MOTIF_EXTENTS,MOTIF_GROUPINGS,MOTIF_TUNING,type MotifTuning} from '../properties/pixelMotifs.ts';
import {imageTrash} from './imageTrash.ts';
import {localSceneStorage,type SceneStorage,type SceneImage} from './storage.ts';
import {watchFields} from '../ui/formState.ts';
import {VIEW_ROUTE} from '../ui/viewHistory.ts';
import { DEFAULT_BACKGROUND } from './defaultBackground.ts';
import { audioControls } from './audioControls.ts';
import { normalizeSceneVfx } from './vfx.ts';
import { panel } from '../ui/panel.ts';
import { field } from '../ui/fields.ts';
import {bindColorSession} from '../ui/colorSession.ts';
import {color,glowColor,glowSpread} from '../properties/visual.ts';
import { liveForm } from '../ui/liveForm.ts';
import { property, type Property, type Value } from '../properties/pool.ts';
import vfxFunction from './vfx.function.ts';
import { defaultScene, type SceneSettings } from './state.ts';
import { NORMALIZATION_FIELDS, normalizationProperty, editNormalization } from './normalization.ts';
import { WAVE_CONTROLS, WAVE_PRESETS, serializeSceneVfx } from './vfx.ts';
import { readWavePresets, appendWavePreset } from './wavePresets.ts';
import { importLocalScene, downloadScene, localSceneBlob, saveCopiedPrompt, type ScenePromptSnapshot } from './library.ts';
import { sceneAudioSnapshot, subscribeSceneAudio, toggleSceneSystemAudio, forgetSceneSystemAudio } from './audio.ts';
import { readSystemAudioPreference } from './systemAudioPreference.ts';
import { resolveScenePrompt } from './contracts.ts';
import { locate, sameOrigin, type Origin, type World } from '../core/model.ts';
import type { createSceneSession } from './session.ts';

type Host = { motifs?:(origin?:Origin,settings?:PaletteSettings)=>readonly MotifCandidate[];subscribeMotifs?:(listener:()=>void)=>()=>void; previewTheme?:(origin:Origin|undefined,settings?:PaletteSettings)=>Paint|undefined; previewText?:(origin:Origin|undefined,patch?:Paint)=>void; account?:()=>void; subscribe:(listener:()=>void)=>()=>void; read: () => World; selected: () => readonly Origin[]; change: (edit: (world: World) => void, group?: string) => void; preview: (world: World) => void; session: ReturnType<typeof createSceneSession>; feedback: (text: string) => void };
export const SCENE_TABS=[['image','Image'],['waves','Waves'],['pulse','Pulse'],['audio','Audio'],['normalization','Normalize'],['prompt','Prompt']]as const;
export type SceneTab=typeof SCENE_TABS[number][0];
export function scenePanel(host: Host,initialTab:SceneTab='image') {
  let live = true, imageVersion=0;let storage:SceneStorage=localSceneStorage,accountImages=false;const materialized=new Map<string,string>(),generationRetry:import('../backend/sceneGenerationControls.ts').GenerationRetry={}; let target: Origin | undefined = host.selected()[0];
  const subscriptions: (() => void)[] = [];
  const view = panel('Scene', () => { live = false; for (const stop of subscriptions.splice(0)) stop(); host.previewTheme?.(target);host.preview(host.read()); });
  const navigation = document.createElement('nav'), body = document.createElement('div'); navigation.className = 'scene-tabs'; body.className = 'scene-content'; view.body.append(navigation, body);
  function attempt(action: () => void | Promise<void>) { try{void Promise.resolve(action()).catch(error => host.feedback(error instanceof Error ? error.message : String(error)));}catch(error){host.feedback(error instanceof Error ? error.message : String(error));} }
  function button(label: string, action: () => void | Promise<void>, parent: HTMLElement = body) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => attempt(action); parent.append(b); return b; }
  function clear() { imageVersion++; for (const stop of subscriptions.splice(0)) stop(); body.replaceChildren(); }
  function update(edit: (settings: SceneSettings) => void, group?: string) { host.change(world => { world.scene ??= defaultScene(); edit(world.scene); }, group); }
  function currentImage() { const w = host.read(), node = target && locate(w, target); return node?.scene !== undefined ? node.scene : w.scene?.image ?? null; }
  function assign(image: string | null) { host.change(world => { if (target) { const node = locate(world, target); if (!node) throw Error('Image destination no longer exists.'); node.scene = image; } else { world.scene ??= defaultScene(); world.scene.image = image; } }); }
  function promptSnapshot(): ScenePromptSnapshot {
    const world = host.read(), node = target && locate(world, target); if (!node) throw Error('Select a node for the prompt input.');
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
  async function receive(file: File, captured: Origin | undefined, previous: string | null) {
    const input = captured ? (() => { try { return promptSnapshot(); } catch { return null; } })() : null;
    const library=storage,image=await library.upload(file,input);await applyImage(library,image,captured,previous,input);if(live)await images();
  }
  async function images() {
    clear();const version=++imageVersion;
    const location=document.createElement('select');location.setAttribute('aria-label','Image storage');
    for(const [value,label] of [['local','Local'],['account','Account cloud']]){const option=document.createElement('option');option.value=value;option.textContent=label;location.append(option);}location.value=accountImages?'account':'local';location.onchange=()=>{accountImages=location.value==='account';if(!accountImages)storage=localSceneStorage;attempt(images);};body.append(location);
    if(accountImages){
      const {workspacePicker}=await import('../backend/workspacePicker.ts'),{privateSceneStorage}=await import('../backend/sceneLibrary.ts');if(!live||version!==imageVersion)return;
      let initial=true;const picker=workspacePicker(body,context=>{if(initial){storage=privateSceneStorage(context);return;}if(live)attempt(images);},{account:host.account,error:error=>host.feedback(String(error))});initial=false;subscriptions.push(picker.dispose);
      if(!picker.context.state.id)return;
    }
    const library=storage;
    const scope = document.createElement('select'); scope.setAttribute('aria-label', 'Scene destination');
    for (const [value, label] of [['default','Default background'],['node','Selected node']]) { const option = document.createElement('option'); option.value = value; option.textContent = label; if (value === 'node') option.disabled = !host.selected().length; scope.append(option); }
    scope.value = target ? 'node' : 'default'; scope.onchange = () => { target = scope.value === 'node' ? host.selected()[0] : undefined; attempt(images); }; body.append(scope);
    button('Import image', () => { const file = document.createElement('input'); file.type = 'file'; file.accept = 'image/png,image/jpeg,image/webp'; const captured = target, previous = currentImage(); file.onchange = () => { if (file.files?.[0]&&library===storage) attempt(() => receive(file.files![0], captured, previous)); }; file.click(); }).disabled=!library.writable();
    button('Paste image', async () => {
      const captured = target, previous = currentImage(), clipboard = await navigator.clipboard.read();
      for (const item of clipboard) { const type = item.types.find(type => ['image/png','image/jpeg','image/webp'].includes(type)); if (type) { if(library===storage)await receive(new File([await item.getType(type)], 'Pasted scene', { type }), captured, previous); return; } }
      throw Error('No image found on the clipboard.');
    }).disabled=!library.writable();
    const autoRow=document.createElement('label'),auto=document.createElement('input');auto.type='checkbox';auto.checked=!!host.read().appearance?.imageColors?.[autoColorKey(target)]?.enabled;autoRow.append(document.createTextNode('Auto image colors'),auto);body.append(autoRow);
    const paletteControls:(HTMLSelectElement|HTMLInputElement|HTMLButtonElement)[]=[],numberSync:(()=>void)[]=[];
    const current=()=>host.read().appearance?.imageColors?.[autoColorKey(target)]?.palette??{};
    const textPaint=()=>readPaint(host.read(),target?'nodeText':'text',target);
    const appearance=document.createElement('fieldset');
    const legend=document.createElement('legend');legend.textContent='Text appearance';appearance.append(legend);
    appearance.className='scene-text-appearance';body.insertBefore(appearance,autoRow);
    const textOrigin=target;
    const writeText=(patch:Paint)=>host.change(world=>writePaint(world,textOrigin?'nodeText':'text',textOrigin?[textOrigin]:[],patch));
    for(const [key,definition] of [['color',{...color,label:'Text color'}],['glowColor',glowColor]] as const){
      const read=()=>textPaint()[key]!;
      const {row,input}=field(definition,read());appearance.append(row);
      if(!(input instanceof HTMLInputElement))continue;
      const session=bindColorSession(input,{
        read,preview:value=>host.previewText?.(textOrigin,{[key]:value}),
        cancel:()=>host.previewText?.(textOrigin),
        commit:value=>attempt(()=>{try{writeText({[key]:value});}finally{host.previewText?.(textOrigin);}}),
      });
      subscriptions.push(()=>session.cancel());
      numberSync.push(()=>{if(!session.editing)input.value=read();});
    }
    const resolved=()=>textPaint().palette;
    const manual=(delta:PaletteSettings)=>focusTheme(current(),delta);
    function edit(delta:PaletteSettings){host.change(world=>setThemeFocus(world,target,delta));syncTheme();}
    auto.onchange=()=>{host.change(world=>setAutoColorsEnabled(world,target,auto.checked));syncTheme();};
    function selectRow(label:string,options:readonly(readonly[string,string])[],read:()=>string|undefined,commit:(id:string)=>void){
      const row=document.createElement('label'),input=document.createElement('select');
      row.append(label,input);input.setAttribute('aria-label',label);
      for(const [id,text] of options){const option=document.createElement('option');option.value=id;option.textContent=text;input.append(option);}
      input.onchange=()=>commit(input.value);paletteControls.push(input);body.append(row);
      numberSync.push(()=>{input.value=read()??options[0][0];});
      return row;
    }
    function select(key:'distribution'|'ink'|'progression'|'distributionAxis'|'motifCopies'|'motifExtent'|'motifGrouping',label:string,options:readonly(readonly[string,string])[]){
      return selectRow(label,options,()=>current()[key],id=>edit({[key]:id} as PaletteSettings));
    }
    const swatches=motifSwatches((candidate,enabled)=>attempt(()=>host.change(world=>setMotifMembership(world,target,candidate.id,enabled,host.motifs?.(target)??[]))));body.append(swatches.root);
    function numeric(label:string,read:()=>number,min:number,max:()=>number,write:(n:number)=>PaletteSettings,step=1,parent:HTMLElement=body){
      const row=document.createElement('label'),input=document.createElement('input');input.type='button';input.setAttribute('aria-label',label);row.append(label,input);parent.append(row);paletteControls.push(input);
      subscriptions.push(bindOperationValueControl(input,{label,min,get max(){return max();},integer:step===1,step,read,preview:n=>host.previewTheme?.(target,n===undefined?undefined:manual(write(n))),commit:n=>edit(write(n)),feedback:host.feedback,loadDial:()=>import('../ui/operationMathDial.tsx')}));
      numberSync.push(()=>{input.value=String(read());input.setAttribute('aria-valuemax',String(max()));});return row;
    }
    let previewPalette:Paint['palette'];
    function showThemePreview(delta?:PaletteSettings){
      previewPalette=host.previewTheme?.(target,delta?manual(delta):undefined)?.palette;
      if(live&&version===imageVersion)renderStrip();
    }
    function slider(label:string,min:number,max:number|(()=>number),read:()=>number,commit:(n:number)=>void,options:{
      format?:(n:number)=>string;preview?:(n?:number)=>void;bitmap?:boolean;parent?:HTMLElement;step?:number;
    }={}){
      const {format=(n:number)=>String(n),preview,bitmap,parent=body,step=1}=options;
      const row=document.createElement('label'),input=document.createElement('input'),value=document.createElement('output');
      row.className='scene-slider';input.type='range';input.min=String(min);input.step=String(step);
      input.setAttribute('aria-label',label);row.append(label,input,value);parent.append(row);
      if(parent===body)paletteControls.push(input);
      const display=(n:number)=>{value.value=format(n);input.setAttribute('aria-valuetext',value.value);};
      let active=false,pending=0,lastSent=-Infinity,timer:ReturnType<typeof setTimeout>|undefined,releaseBitmap:(()=>void)|undefined;
      const sync=()=>{if(!active){const n=read();input.max=String(typeof max==='number'?max:max());input.value=String(n);display(n);}};
      const finish=()=>{
        if(!active)return;
        active=false;clearTimeout(timer);timer=undefined;lastSent=-Infinity;
        releaseBitmap?.();releaseBitmap=undefined;preview?.();
      };
      const cancel=()=>{finish();sync();};
      function show(){timer=undefined;if(active){lastSent=performance.now();preview?.(pending);}}
      input.oninput=()=>{
        pending=input.valueAsNumber;display(pending);
        if(!preview)return;
        if(!active){active=true;if(bitmap&&current().distribution==='pixels')releaseBitmap=beginWallpaperSliderPreview();}
        const delay=110-(performance.now()-lastSent);
        if(timer===undefined){if(delay<=0)show();else timer=setTimeout(show,delay);}
      };
      input.onchange=()=>attempt(()=>{const n=input.valueAsNumber;try{finish();if(n!==read())commit(n);}finally{sync();}});
      input.onpointercancel=input.onblur=cancel;
      input.onpointerup=()=>setTimeout(cancel,0);
      subscriptions.push(finish);numberSync.push(sync);
      return row;
    }
    select('ink','Ink mode',[PALETTE_INKS[1],PALETTE_INKS[0]]);
    const pale=numeric('Pale %',()=>Math.round(palettePaleAmount(current())*100),0,()=>99,n=>({paleAmount:n/100}));
    numberSync.push(()=>{pale.hidden=(current().ink??'color')!=='pale';});
    const absoluteSaturation=()=>{
      const {distribution,absolutePixelSaturation}=current();
      return distribution==='pixels'?absolutePixelSaturation:undefined;
    };
    const saturationMode=selectRow('Saturation mode',[['gain','Gain'],['absolute','Absolute']],
      ()=>absoluteSaturation()===undefined?'gain':'absolute',
      id=>edit({absolutePixelSaturation:id==='absolute'?1:undefined}));
    const saturationDelta=(n:number)=>absoluteSaturation()===undefined?{saturation:n/100}:{absolutePixelSaturation:n/100};
    slider('Saturation',0,()=>absoluteSaturation()===undefined?PALETTE_SATURATION_MAX*100:100,
      ()=>Math.round((absoluteSaturation()??current().saturation??1)*100),n=>edit(saturationDelta(n)),{
        format:n=>absoluteSaturation()===undefined?`${(n/100).toFixed(2)}×`:`${n}%`,
        preview:n=>showThemePreview(n===undefined?undefined:saturationDelta(n)),bitmap:true,
      });
    const brightnessDelta=(n:number)=>({pixelBrightness:n*PIXEL_BRIGHTNESS_MAX/100});
    const brightness=slider('Brightness %',0,100,
      ()=>Math.round((current().pixelBrightness??1)*100/PIXEL_BRIGHTNESS_MAX),n=>edit(brightnessDelta(n)),{
        preview:n=>showThemePreview(n===undefined?undefined:brightnessDelta(n)),bitmap:true,
      });
    slider('Glow intensity %',0,100,
      ()=>Math.round((textPaint().glow??0)*100/TEXT_GLOW_MAX),n=>writeText({glow:n*TEXT_GLOW_MAX/100}),{
        parent:appearance,preview:n=>host.previewText?.(textOrigin,n===undefined?undefined:{glow:n*TEXT_GLOW_MAX/100}),
      });
    slider(glowSpread.label,TEXT_GLOW_SPREAD.min,TEXT_GLOW_SPREAD.max,
      ()=>textPaint().glowSpread??TEXT_GLOW_SPREAD.initial,n=>writeText({glowSpread:n}),{
        parent:appearance,step:TEXT_GLOW_SPREAD.step,
        preview:n=>host.previewText?.(textOrigin,n===undefined?undefined:{glowSpread:n}),
      });
    numberSync.push(()=>{
      saturationMode.hidden=brightness.hidden=current().distribution!=='pixels';
    });
    const idleRow=document.createElement('label'),idle=document.createElement('input');
    idle.type='checkbox';idleRow.append('Wait for idle',idle);body.append(idleRow);paletteControls.push(idle);
    idle.onchange=()=>edit({pixelWaitForIdle:idle.checked});
    numberSync.push(()=>{idleRow.hidden=current().distribution!=='pixels';idle.checked=current().pixelWaitForIdle!==false;});
    const glowMode=selectRow('Document rendering',PIXEL_GLOW_MODES,
      ()=>current().pixelGlowMode??'svg',id=>edit({pixelGlowMode:PIXEL_GLOW_MODES.find(([mode])=>mode!=='svg'&&mode===id)?.[0]}));
    numberSync.push(()=>{glowMode.hidden=current().distribution!=='pixels';});
    const contrastMode=()=>{
      const {pixelContourV2,pixelContrast}=current();
      return pixelContourV2?'v2':pixelContrast===false?'off':'v1';
    };
    const contrast=selectRow('Contrast mode',[['off','Off'],['v1','V1 · Blend'],['v2','V2 · Contour']],
      contrastMode,id=>edit({pixelContrast:id==='v1',pixelContourV2:id==='v2'}));
    const contrastDelta=(n:number)=>({pixelContrastStrength:n/100});
    const contrastStrength=slider('Contrast strength %',0,100,
      ()=>Math.round((current().pixelContrastStrength??1)*100),n=>edit(contrastDelta(n)),{
        preview:n=>showThemePreview(n===undefined?undefined:contrastDelta(n)),bitmap:true,
      });
    const densityMode=()=>current().pixelVariationMode==='density';
    const variationMode=selectRow('Variation suppression',[['smooth','Correction smoothness'],['density','Color variation density']],
      ()=>densityMode()?'density':'smooth',id=>edit({pixelVariationMode:id==='density'?'density':undefined}));
    const correctionDelta=(n:number)=>({pixelCorrectionSmoothness:n/100});
    const correctionSmoothness=slider('Correction smoothness',0,100,
      ()=>Math.round((current().pixelCorrectionSmoothness??0)*100),n=>edit(correctionDelta(n)),{
        format:n=>`${n}%`,preview:n=>showThemePreview(n===undefined?undefined:correctionDelta(n)),bitmap:true,
      });
    const densityDelta=(n:number)=>({pixelVariationDensitySuppression:(100-n)/100});
    const densitySuppression=slider('Variation allowed',0,100,
      ()=>Math.round((1-(current().pixelVariationDensitySuppression??PIXEL_DENSITY_SUPPRESSION_DEFAULT))*100),n=>edit(densityDelta(n)),{
        format:n=>`${n}%`,preview:n=>showThemePreview(n===undefined?undefined:densityDelta(n)),bitmap:true,
      });
    const densityRadius=()=>current().pixelVariationDensityRadius??PIXEL_DENSITY_RADIUS_DEFAULT;
    // The full viewport is available while retaining control over small radii.
    const radiusLimit=()=>Math.max(2,window.innerWidth,window.innerHeight,densityRadius()[1]);
    const radiusAt=(position:number)=>Math.round(radiusLimit()**(position/100));
    const radiusDelta=(edge:0|1,position:number):PaletteSettings=>{
      const radius=radiusAt(position),[min,max]=densityRadius();
      return {pixelVariationDensityRadius:edge===0?[radius,Math.max(radius,max)]:[Math.min(radius,min),radius]};
    };
    const radiusRows=([0,1] as const).map(edge=>slider(edge===0?'Min radius':'Max radius',0,100,
      ()=>100*Math.log(densityRadius()[edge])/Math.log(radiusLimit()),n=>edit(radiusDelta(edge,n)),{
        format:n=>`${radiusAt(n)} px`,preview:n=>showThemePreview(n===undefined?undefined:radiusDelta(edge,n)),bitmap:true,step:.25,
      }));
    numberSync.push(()=>{
      contrast.hidden=contrastStrength.hidden=variationMode.hidden=current().distribution!=='pixels';
      correctionSmoothness.hidden=variationMode.hidden||densityMode();
      densitySuppression.hidden=variationMode.hidden||!densityMode();
      const suppression=current().pixelVariationDensitySuppression??PIXEL_DENSITY_SUPPRESSION_DEFAULT;
      for(const row of radiusRows){
        row.hidden=densitySuppression.hidden;
        row.querySelector('input')!.disabled=!auto.checked||suppression===0||suppression===1;
      }
      contrastStrength.querySelector('input')!.disabled=!auto.checked||contrastMode()==='off';
      correctionSmoothness.querySelector('input')!.disabled=contrastStrength.querySelector('input')!.disabled||(current().pixelContrastStrength??1)===0;
    });
    const contrastStyles=[['Black / white contrast','pixelContourFullFill','blackWhite'],['Color contrast','pixelContourColorFullFill','color']] as const;
    for(const [label,key,region] of contrastStyles){
      const row=selectRow(label,[['contour','Contour'],['fill','Full fill']],()=>imagePixelContrastFills(current())[region]?'fill':'contour',
        id=>edit({[key]:id==='fill'}));
      numberSync.push(()=>{row.hidden=current().distribution!=='pixels'||contrastMode()!=='v2';});
    }
    const allContrastFilled=()=>{const {blackWhite,color}=imagePixelContrastFills(current());return blackWhite&&color;};
    const contourTuning=document.createElement('details'),contourSummary=document.createElement('summary');
    contourSummary.textContent='Contour tuning';contourTuning.append(contourSummary);body.append(contourTuning);
    for(const key of pixelContourParameters){
      const {label,min,max,scale,step}=PIXEL_CONTOUR_TUNING[key];
      const row=numeric(label,()=>Number((pixelContourValue(key,current().pixelContourTuning)*scale).toFixed(2)),min*scale,()=>max*scale,
        n=>({pixelContourTuning:{...current().pixelContourTuning,[key]:n/scale}}),step,contourTuning);
      if(key==='width')numberSync.push(()=>{row.querySelector('input')!.disabled=!auto.checked||allContrastFilled();});
    }
    numberSync.push(()=>{contourTuning.hidden=current().distribution!=='pixels'||contrastMode()!=='v2';});
    const textFill=numeric('Text fill %',()=>Math.round(paletteFillOpacity(current())*100),0,()=>100,n=>({fillOpacity:n/100}));
    numberSync.push(()=>{textFill.querySelector('input')!.disabled=!auto.checked||allContrastFilled();});
    const inverse=(label:string,key:'inverseDistribution'|'inverseOccupation',row?:HTMLElement)=>{const input=button('Inverse',()=>edit({[key]:!current()[key]}),row);input.className='theme-inverse';input.setAttribute('aria-label',`Inverse ${label}`);paletteControls.push(input);numberSync.push(()=>input.setAttribute('aria-pressed',String(!!current()[key])));};
    inverse('distribution','inverseDistribution',select('distribution','Distribution',FOCUS_DISTRIBUTIONS));
    const occupation=document.createElement('label');occupation.append('% occupation');body.append(occupation);inverse('occupation','inverseOccupation',occupation);
    const direction=select('distributionAxis','Distribution direction',PALETTE_DISTRIBUTION_AXES);
    const progression=select('progression','Progression',PALETTE_PROGRESSIONS);numberSync.push(()=>{direction.hidden=progression.hidden=isImageField(resolved());});
    const debug=button('Show pattern',()=>edit({debugPattern:!current().debugPattern}));paletteControls.push(debug);numberSync.push(()=>{debug.setAttribute('aria-pressed',String(!!current().debugPattern));});
    const strip=document.createElement('div');strip.className='theme-pattern-preview';strip.dataset.uiPaintOwner='geometry';body.append(strip);
    function renderStrip(){const p=previewPalette??resolved();strip.hidden=!current().debugPattern||!p;const pixels=!strip.hidden&&p?.distribution==='pixels';useDocumentWallpaper(strip,pixels?p:undefined);if(!strip.hidden&&p){strip.style.backgroundImage=pixels?'var(--document-image-frame)':focusPaletteCSS(p,true);strip.style.height=pixels||isImageField(p)?'96px':'18px';}}
    numberSync.push(renderStrip);
    subscriptions.push(()=>useDocumentWallpaper(strip));
    const motifRow=document.createElement('div');body.append(motifRow);
    const repeat=button('Repeat motifs',()=>edit({repeatMotifs:!current().repeatMotifs,centerImagePixels:undefined,motifFit:undefined}),motifRow);
    const centered=button('Center on text',()=>edit({centerImagePixels:!current().centerImagePixels||!!current().motifFit,repeatMotifs:undefined,motifFit:undefined}),motifRow);
    const fitted=button('Fit motifs',()=>{
      const active=!!(current().centerImagePixels&&current().motifFit);
      edit({centerImagePixels:!active,repeatMotifs:undefined,motifFit:active?undefined:true});
    },motifRow);
    repeat.className=centered.className=fitted.className='theme-inverse';
    const cropping=()=>!!(current().repeatMotifs||current().centerImagePixels);
    let cropRevision=0,closeCrop:(()=>void)|undefined,cropSource:string|undefined;
    let shapePicker=false;
    const cancelCrop=()=>{cropRevision++;closeCrop?.();closeCrop=undefined;cropSource=undefined;shapePicker=false;};
    subscriptions.push(cancelCrop);
    const pickRegion=async(mode:MotifPickerMode)=>{
      const image=autoColorImage(host.read(),autoColorKey(target));if(!image)return;
      cancelCrop();cropSource=image;shapePicker=mode!=='crop';const revision=cropRevision;
      const active=()=>live&&version===imageVersion&&revision===cropRevision&&image===autoColorImage(host.read(),autoColorKey(target))&&current().distribution==='pixels'&&cropping()&&(mode==='crop'||!!current().centerImagePixels);
      const saved=current().motifCrop,previous=saved?.image===image?saved:undefined;
      const close=await openMotifCropPicker(await localSceneBlob(image),previous,active,
        selection=>attempt(()=>edit({motifCrop:{...selection,image}})),()=>{if(revision===cropRevision){closeCrop=undefined;cropSource=undefined;}},mode,{
          candidates:ids=>host.motifs?.(target,cropColorSettings(current(),ids))??[],
          subscribe:host.subscribeMotifs,feedback:host.feedback,
        });
      if(revision===cropRevision)closeCrop=close;else close?.();
    };
    const crop=button('Pick crop',()=>pickRegion('crop'),motifRow);
    const lasso=button('Lasso',()=>pickRegion('lasso'),motifRow);
    const wand=button('Magic wand',()=>pickRegion('wand'),motifRow);
    const automatic=button('Auto crop',()=>{cancelCrop();edit({motifCrop:undefined});},motifRow);
    const copies=select('motifCopies','Motif copies',MOTIF_COPY_MODES);
    const grouping=select('motifGrouping','Boundary grouping',MOTIF_GROUPINGS);
    const extent=select('motifExtent','Motif extent',MOTIF_EXTENTS);
    const tune=(key:keyof MotifTuning,n:number):PaletteSettings=>({motifTuning:{...current().motifTuning,[key]:n}});
    const tuningValue=(key:keyof MotifTuning)=>current().motifTuning?.[key]??MOTIF_TUNING[key].initial;
    function motifSlider(key:Exclude<keyof MotifTuning,'limit'>){
      const {label,min,max}=MOTIF_TUNING[key];
      return slider(label,min,max,()=>tuningValue(key),n=>edit(tune(key,n)),{
        format:n=>key==='uniform'&&!n?'Auto':String(n),
        preview:n=>showThemePreview(n===undefined?undefined:tune(key,n)),bitmap:true,
      });
    }
    const copySliders=[motifSlider('spacing'),motifSlider('detail')];
    const copyLimit=numeric(MOTIF_TUNING.limit.label,()=>tuningValue('limit'),0,()=>MOTIF_TUNING.limit.max,n=>tune('limit',n));
    const uniform=motifSlider('uniform'),pitch=motifSlider('pitch');
    paletteControls.push(repeat,centered,fitted,crop,lasso,wand,automatic);
    numberSync.push(()=>{
      const {distribution,repeatMotifs,motifCrop,centerImagePixels,motifFit}=current(),image=autoColorImage(host.read(),autoColorKey(target));
      motifRow.hidden=distribution!=='pixels';repeat.setAttribute('aria-pressed',String(!!repeatMotifs));
      centered.setAttribute('aria-pressed',String(!!centerImagePixels&&!motifFit));
      fitted.setAttribute('aria-pressed',String(!!centerImagePixels&&!!motifFit));
      crop.hidden=!cropping()||!image;lasso.hidden=wand.hidden=crop.hidden||!centerImagePixels;
      copies.hidden=extent.hidden=grouping.hidden=motifRow.hidden||!centerImagePixels;automatic.hidden=crop.hidden||motifCrop?.image!==image;
      for(const row of copySliders)row.hidden=copies.hidden;
      copyLimit.hidden=copies.hidden||!!motifFit;
      uniform.hidden=copies.hidden||current().motifCopies!=='uniform';
      pitch.hidden=extent.hidden||!current().motifExtent||current().motifExtent==='finite';
      if(cropSource&&(motifRow.hidden||crop.hidden||!auto.checked||cropSource!==image||shapePicker&&lasso.hidden))cancelCrop();
    });
    numeric('Scale ×',()=>current().scale??1,PALETTE_SCALE.min,()=>PALETTE_SCALE.max,n=>({scale:n}),PALETTE_SCALE.step);
    function syncTheme(){auto.checked=!!host.read().appearance?.imageColors?.[autoColorKey(target)]?.enabled;for(const input of paletteControls)input.disabled=!auto.checked;for(const sync of numberSync)sync();swatches.render(host.motifs?.(target)??[],!auto.checked);}
    button('Restore auto colors',()=>{host.change(world=>configureAutoColors(world,target,true,true,{motifOverrides:undefined}));syncTheme();});
    if(host.subscribeMotifs)subscriptions.push(host.subscribeMotifs(syncTheme));
    syncTheme();let lastTheme='';subscriptions.push(host.subscribe(()=>{const world=host.read(),key=autoColorKey(target),paint=textPaint(),next=JSON.stringify([world.appearance?.imageColors?.[key],paint.palette,paint.color,paint.glowColor,paint.glow,paint.glowSpread,autoColorImage(world,key)]);if(next!==lastTheme){lastTheme=next;syncTheme();}}));
    button('Clear background', () => assign(null));
    if (target) button('Use default background', () => host.change(world => { const node = locate(world, target!); if (node) delete node.scene; }));
    const list = document.createElement('div'); body.append(list);
    if(library===localSceneStorage)subscriptions.push(imageTrash().subscribe(()=>{if(live)queueMicrotask(()=>attempt(images));}));
    const items = await library.list(); if (!live || !list.isConnected||version!==imageVersion||!library.current()) return;
    for (const item of items) {
      const row = document.createElement('div'); row.className = 'scene-image-row';
      const localId=library===localSceneStorage?item.id:materialized.get(`${library.key}:${item.id}`);
      button(`${currentImage() === localId ? '✓ ' : ''}${item.name}${item.state&&item.state!=='ready'?` · ${item.state}`:''}`,async()=>{await applyImage(library,item,target,currentImage(),null);if(live)await images();},row).disabled=!!item.state&&item.state!=='ready';
      button('↓', async () => {const blob=await library.download(item);if(live&&library.current())downloadScene(blob,item.name);}, row).disabled=!!item.state&&item.state!=='ready';
      if(library.finalize&&item.state==='pending')button('Finish upload',async()=>{await library.finalize!(item);if(live)await images();},row).disabled=!library.canFinalize?.(item);
      if(item.id!==DEFAULT_BACKGROUND.id)button('×', async () => {
        if(!library.current())return;
        await library.remove(item,library===localSceneStorage?()=>host.change(world=>{if(world.scene?.image===item.id)world.scene.image=null;for(const node of world.nodes)if(node.scene===item.id)delete node.scene;}):undefined);
        if(live)await images();
      }, row).disabled=!library.writable();list.append(row);
    }
  }
  function controls(group: 'waves' | 'pulse' | 'normalization' | 'prompt') {
    clear();
    if (group === 'waves') {
      const row = document.createElement('div'); row.className = 'preset-row';
      button('+', () => { update(settings => { settings.presets = appendWavePreset(settings.presets, settings.vfx.waves, settings.vfx); }); controls('waves'); }, row);
      for (const [index, preset] of WAVE_PRESETS.entries()) button(String(index + 1), () => { update(settings => { Object.assign(settings.vfx, preset); }); controls('waves'); }, row);
      for (const preset of readWavePresets(host.read().scene?.presets)) button(preset.id.slice(6), () => { update(settings => { Object.assign(settings.vfx, preset.values, { waves: preset.waves }); }); controls('waves'); }, row);
      body.append(row);
    }
    const form = document.createElement('form'), values: { key: string; get: () => Value; input: HTMLInputElement|HTMLSelectElement }[] = [];
    if (group === 'normalization') {
      const settings = host.read().scene ?? defaultScene();
      for (const definition of NORMALIZATION_FIELDS) {
        const p = property({ key: normalizationProperty(definition.key), label: definition.label, kind: definition.kind, ...(definition.kind === 'number' ? { min: definition.min, max: definition.max, step: .01 } : {}) });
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
        const input = field({ ...binding.definition, key }, binding.read(state)); form.append(input.row); values.push({ key, get: input.value, input:input.input });

      }
    }
    const apply = (settings: SceneSettings) => {
      const entries = Object.fromEntries(values.map(input => [input.key, input.get()]));
      if (group === 'normalization') settings.normalization = editNormalization(settings.normalization,Object.fromEntries(NORMALIZATION_FIELDS.filter(field=>entries[normalizationProperty(field.key)]!==settings.normalization[field.key]).map(field=>[field.key,entries[normalizationProperty(field.key)]])));
      else if (group === 'prompt') Object.assign(settings, entries);
      else for (const [key, value] of Object.entries(entries)) settings.vfx = vfxFunction.inputs[key].write({ sceneVfx: settings.vfx }, value).sceneVfx;
    };
    liveForm(form, undoGroup => { try { update(apply, undoGroup); } catch (error) { host.feedback(error instanceof Error ? error.message : String(error)); } });
    watchFields(form,values.map(control=>({input:control.input,read:()=>{const settings=host.read().scene??defaultScene();if(group==='normalization')return settings.normalization[control.key.slice('scene.normalize.'.length) as keyof typeof settings.normalization];if(group==='prompt')return settings[control.key as 'prompt'|'variable'|'source'];return vfxFunction.inputs[control.key].read({sceneVfx:settings.vfx});}})));
    body.append(form);
    if(group==='prompt'){const mount=document.createElement('div');body.append(mount);const open=button('Cloud generation',async()=>{open.disabled=true;try{const module=await import('../backend/sceneGenerationControls.ts');if(live&&mount.isConnected){subscriptions.push(module.sceneGenerationControls(mount,promptSnapshot,generationRetry,host.account,error=>host.feedback(String(error))));open.remove();}}catch(error){open.disabled=false;throw error;}});}
    if (group === 'prompt') button('Copy resolved prompt', async () => { const input = promptSnapshot(); await navigator.clipboard.writeText(input.resolved); saveCopiedPrompt(input); host.feedback('Prompt copied. Import or paste the resulting image.'); });
    if (group === 'normalization') {
      const output = document.createElement('output'); body.append(output);
      const report = () => { const r = host.session.report; output.textContent = r ? `Luminance ${r.after.luminance.toFixed(2)} · Contrast ${r.after.contrast.toFixed(2)} · Saturation ${r.after.saturation.toFixed(2)}${r.unmet.length ? ` · Unmet: ${r.unmet.join(', ')}` : ''}` : ''; };
      const unsubscribe = host.session.subscribe(() => { if (!output.isConnected) unsubscribe(); else report(); }); subscriptions.push(unsubscribe); report();
    }
  }
  function audio() {
    clear();
    const code = document.createElement('input'); code.type = 'password'; code.placeholder = 'Helper pairing code'; code.setAttribute('aria-label', 'System audio pairing code'); code.autocomplete = 'off'; code.value = readSystemAudioPreference()?.code ?? ''; body.append(code);
    button('System audio', () => toggleSceneSystemAudio(code.value)); button('Forget connection', () => { forgetSceneSystemAudio(); code.value = ''; });
    button('Light settings',()=>controls('pulse'));
    const response=audioControls({
      read:()=>normalizeSceneVfx(host.read().scene?.vfx).audioResponse,
      write:(value,group)=>update(settings=>{settings.vfx={...normalizeSceneVfx(settings.vfx),audioResponse:value};},group),
      subscribe:host.subscribe,
      error:error=>host.feedback(error instanceof Error?error.message:String(error)),
    });
    body.append(response.root);subscriptions.push(()=>response.dispose());
    button('Copy settings',async()=>{await navigator.clipboard.writeText(serializeSceneVfx(host.read().scene?.vfx));host.feedback('Audio settings copied');});
    const output = document.createElement('output'); body.append(output);
    const statusUpdate = () => { output.textContent = sceneAudioSnapshot().status; };
    const unsubscribe = subscribeSceneAudio(() => { if (!output.isConnected) unsubscribe(); else statusUpdate(); }); subscriptions.push(unsubscribe); statusUpdate();
  }
  const show=(tab:SceneTab)=>{view.root.dispatchEvent(new CustomEvent(VIEW_ROUTE,{detail:[tab]}));if(tab==='image')attempt(images);else if(tab==='audio')audio();else controls(tab);};
  for(const [tab,label]of SCENE_TABS)button(label,()=>show(tab),navigation);
  show(initialTab);return {...view,themeTarget:()=>target};
}
