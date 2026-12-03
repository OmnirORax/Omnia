import {pixelColoredContourMaskTable,pixelContourEndpointTable,pixelContourOutlineTable,pixelContourPendingRedTable,pixelContourRedTable,pixelContourValue} from '../properties/imagePixelContour.ts';
import {useDocumentWallpaper} from '../scene/documentWallpaper.ts';
import {isFocusPalette,focusPaletteCSS,focusPaletteGeometry,isImageField} from '../properties/focusPalette.ts';
import {generatedTextPaletteCSS} from '../properties/generatedTextPalette.ts';
import {textPaletteCSS,paletteInk,paletteFillOpacity,imagePixelContrastFills,imagePixelDensitySuppression,weightedPaletteRGB,type GpuPixelGlowMode} from '../properties/textPalette.ts';
import {paletteRGB} from '../scene/palette.ts';
import {textGlowLayers,TEXT_EMISSION_THRESHOLD,hasTextEmission} from '../properties/textGlow.ts';
import {IMAGE_PIXEL_FILL_SPLIT,imagePixelFillTable} from '../properties/imagePixelContrast.ts';
import type {ResolvedPaint} from '../properties/visual.ts';
import {MAX_TEXT_CONTOUR_SCALE} from '../properties/embolden.ts';
let sequence=0;
const opaqueRGB='1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1';
const element=(name:string,attributes:Record<string,string|number>)=>{const node=document.createElementNS('http://www.w3.org/2000/svg',name);for(const [key,value]of Object.entries(attributes))node.setAttribute(key,String(value));return node;};
function rgbTransfer(source:string,result:string,slope:number,intercept:number){
 const transfer=element('feComponentTransfer',{in:source,result});
 for(const channel of ['R','G','B'])transfer.append(element(`feFunc${channel}`,{type:'linear',slope,intercept}));
 return transfer;
}
function alphaTransfer(source:string,result:string,slope:number){
 const transfer=element('feComponentTransfer',{in:source,result});
 transfer.append(element('feFuncA',{type:'linear',slope}));
 return transfer;
}
function mixMaskedColor(original:string,adjusted:string,mask:string,result:string){
 const rest=`${result}Original`,replacement=`${result}Adjusted`;
 // The two branches retain glyph coverage and their weights sum to one.
 return [
  element('feComposite',{in:original,in2:mask,operator:'out',result:rest}),
  element('feComposite',{in:adjusted,in2:mask,operator:'in',result:replacement}),
  element('feComposite',{in:rest,in2:replacement,operator:'arithmetic',k2:1,k3:1,result}),
 ];
}
function paletteGlowLayers(paint:ResolvedPaint){
 return paint.fixedGlow&&paint.glowColor&&!hasTextEmission(paint.glowColor)?[]:textGlowLayers(paint.glow??0,paint.glowSpread);
}
let supportsBatchRegion:boolean|undefined;
function canBoundBatchFilter(){
 if(supportsBatchRegion===undefined){
  const probe=element('filter',{width:'calc(100% + 8px)'}) as SVGFilterElement;
  supportsBatchRegion=probe.width?.baseVal.valueAsString.startsWith('calc(')??false;
 }
 return supportsBatchRegion;
}
/** The same filter profile handles ordinary ink, palette indices and live image pixels. */
function paletteFilter(batch=false,contourScale=1){const id=`document-palette-${++sequence}`;let svg:SVGSVGElement|undefined,filter:SVGElement|undefined,key='';return {
 render(paint:ResolvedPaint,indexed=false,fill=1,rawPixels=false,pending=false){const p=paint.palette!,fills=imagePixelContrastFills(rawPixels&&!pending?p:undefined);
  const fullFill=fills.blackWhite&&fills.color,splitStyles=fills.blackWhite!==fills.color;
  if(fullFill)fill=1;
  const strength=paletteInk(p),suppression=rawPixels&&p.pixelContourV2?imagePixelDensitySuppression(p):0;
  const flatEncoded=suppression===1?weightedPaletteRGB(p).map(c=>strength===1?c:IMAGE_PIXEL_FILL_SPLIT+(1-IMAGE_PIXEL_FILL_SPLIT)*c):undefined;
  const fixedGlow=paint.fixedGlow?paint.glowColor:undefined,layers=pending?[]:paletteGlowLayers(paint),black=!fixedGlow&&(p.distribution==='pixels'||p.colors.some(c=>!hasTextEmission(c))),contourV2=rawPixels&&p.distribution==='pixels'&&!!p.pixelContourV2,contourStrength=contourV2&&!pending?p.pixelContrastStrength??1:0,hasContour=contourStrength>0&&!fullFill,hasFilled=contourStrength>0&&(fills.blackWhite||fills.color),contourWidth=hasContour?pixelContourValue('width',p.pixelContourTuning):1,outlined=fill<1||hasContour,solidOutline=p.colors.length===1&&p.distribution!=='pixels'?paint.color??p.colors[0]:undefined,next=JSON.stringify([layers,strength,black,indexed,indexed?p.colors:undefined,fill,rawPixels,contourV2,pending,fills,contourStrength,contourWidth,suppression,flatEncoded,outlined?solidOutline:undefined,layers.length?fixedGlow:undefined]);if(!layers.length&&!indexed&&!outlined&&(!rawPixels||strength===1)&&!contourV2)return 'none';
  if(next!==key){key=next;if(!svg){svg=element('svg',{width:0,height:0,'aria-hidden':'true'}) as SVGSVGElement;svg.style.position='absolute';svg.style.pointerEvents='none';filter=element('filter',{id,x:'-50%',y:'-200%',width:'200%',height:'500%','color-interpolation-filters':'sRGB'});svg.append(filter);document.body.append(svg);}filter!.replaceChildren();let source='SourceGraphic';
   if(batch){
    // Leave four standard deviations plus room for glyph overhang. A
    // percentage margin on a group would enlarge its surface by whole rows.
    const pad=Math.ceil(2*(layers.at(-1)?.blur??0))+8;
    const size=`calc(100% + ${2*pad}px)`;
    filter!.setAttribute('filterUnits','userSpaceOnUse');
    filter!.setAttribute('x',String(-pad));
    filter!.setAttribute('y',String(-pad));
    filter!.setAttribute('width',size);
    filter!.setAttribute('height',size);
   }
   if(indexed){const colors=p.colors.map(paletteRGB),lookup=element('feComponentTransfer',{in:source,result:'paletteInk'});for(const [k,channel]of ['R','G','B'].entries())lookup.append(element(`feFunc${channel}`,{type:'discrete',tableValues:colors.map(c=>1-strength+c[k]/255*strength).join(' ')}));filter!.append(lookup);
    // Smooth the resolved colors, then restore the original glyph alpha exactly.
    // Interpolating index IDs would pick unrelated colors from larger palettes.
    filter!.append(element('feGaussianBlur',{in:'paletteInk',stdDeviation:.5,result:'softPaletteInk'}));
    filter!.append(element('feColorMatrix',{in:'softPaletteInk',type:'matrix',values:opaqueRGB,result:'opaquePaletteInk'}));
    filter!.append(element('feComposite',{in:'opaquePaletteInk',in2:'SourceGraphic',operator:'in',result:'smoothPaletteInk'}));source='smoothPaletteInk';}
   function decodedInk(result:string,tableValues:string){
    const unpack=element('feComponentTransfer',{in:source,result});
    if(flatEncoded){
     for(const [i,channel] of ['R','G','B'].entries())unpack.append(element(`feFunc${channel}`,{type:'linear',slope:0,intercept:flatEncoded[i]}));
    }else unpack.append(element('feFuncR',{type:'table',tableValues}));
    return unpack;
   }
   if(contourV2&&pending){
    filter!.append(decodedInk('cachedInk',pixelContourPendingRedTable));source='cachedInk';
   }else if(contourV2){
    const mask=element('feComponentTransfer',{in:'contourMark',result:'contourMask'});
    mask.append(element('feFuncA',{type:'discrete',tableValues:'0 1'}));
    const endpoints=element('feComponentTransfer',{in:'contourEndpointRed',result:'contourEndpointInk'});
    for(const channel of ['R','G','B'])endpoints.append(element(`feFunc${channel}`,{type:'discrete',tableValues:pixelContourEndpointTable(strength)}));
    const unpack=decodedInk('contourOrdinaryInk',pixelContourRedTable);
    filter!.append(
     element('feColorMatrix',{in:source,type:'matrix',values:'0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0',result:'contourMark'}),
     mask,
     unpack,
     element('feColorMatrix',{in:source,type:'matrix',values:'1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 0 1',result:'contourEndpointRed'}),
     endpoints,
    );
    let markedInk='contourEndpointInk';
    if(contourStrength>0){
     filter!.append(decodedInk('adjacentInk',pixelContourOutlineTable));
     const mixNeutralInk=suppression<1&&(contourStrength<1||suppression>0);
     if(mixNeutralInk||splitStyles){
      const colored=element('feComponentTransfer',{in:'contourMark',result:'coloredContourMask'});
      colored.append(element('feFuncA',{type:'discrete',tableValues:pixelColoredContourMaskTable}));
      filter!.append(colored);
     }
     if(suppression===1)markedInk='adjacentInk';
     else if(mixNeutralInk){
      const neutral=suppression>0?'filteredEndpointInk':'contourEndpointInk';
      if(suppression>0)filter!.append(element('feComposite',{
       in:'contourEndpointInk',in2:'adjacentInk',operator:'arithmetic',k2:1-suppression,k3:suppression,result:neutral,
      }));
      filter!.append(
       element('feComposite',{in:'adjacentInk',in2:'coloredContourMask',operator:'in',result:'coloredContourInk'}),
       element('feComposite',{in:neutral,in2:'coloredContourMask',operator:'out',result:'neutralContourInk'}),
       element('feComposite',{in:'coloredContourInk',in2:'neutralContourInk',operator:'arithmetic',k2:1,k3:1,result:'mixedContourInk'}),
      );
      markedInk='mixedContourInk';
     }
    }
    filter!.append(
     element('feComposite',{in:markedInk,in2:'contourMask',operator:'in',result:'markedContourInk'}),
     element('feComposite',{in:'contourOrdinaryInk',in2:'contourMask',operator:'out',result:'unmarkedOrdinaryInk'}),
     element('feComposite',{in:'markedContourInk',in2:'unmarkedOrdinaryInk',operator:'arithmetic',k2:1,k3:1,result:'contourInk'}),
    );
    source='contourInk';
   }
   let contourRegion='contourMask',filledRegion='contourMask';
   let contrastMask='contourMask',hollowMask='contourMask',filledMask='contourMask';
   let adjacent='adjacentInk';
   if(contourStrength>0){
    if(splitStyles){
     filter!.append(element('feComposite',{in:'contourMask',in2:'coloredContourMask',operator:'out',result:'blackWhiteContourMask'}));
     contourRegion=fills.color?'blackWhiteContourMask':'coloredContourMask';
     filledRegion=fills.color?'coloredContourMask':'blackWhiteContourMask';
    }
    hollowMask=contourRegion;filledMask=filledRegion;
    if(contourStrength<1){
     contrastMask='weightedContourMask';
     filter!.append(alphaTransfer('contourMask',contrastMask,contourStrength));
     if(splitStyles){
      hollowMask='weightedHollowMask';filledMask='weightedFilledMask';
      filter!.append(alphaTransfer(contourRegion,hollowMask,contourStrength),alphaTransfer(filledRegion,filledMask,contourStrength));
     }else hollowMask=filledMask=contrastMask;
    }
    if(strength<1){
     const display=element('feComponentTransfer',{in:adjacent,result:'visibleAdjacentInk'});
     const tableValues=imagePixelFillTable(strength);
     for(const channel of ['R','G','B'])display.append(element(`feFunc${channel}`,{type:'table',tableValues}));
     filter!.append(display);adjacent='visibleAdjacentInk';
    }
    if(hasContour){
     // Find the edge before masking by image region so color transitions cannot cut a new edge.
     const edgeMask=contourWidth<1?'thinContourEdges':'contourEdges';
     filter!.append(
      element('feMorphology',{in:'SourceAlpha',operator:'erode',radius:Math.max(1,contourWidth)*contourScale,result:'contourCore'}),
      element('feComposite',{in:'SourceAlpha',in2:'contourCore',operator:'arithmetic',k2:1,k3:-1,result:'contourEdges'}),
     );
     if(contourWidth<1)filter!.append(alphaTransfer('contourEdges',edgeMask,contourWidth));
     filter!.append(
      element('feComposite',{in:edgeMask,in2:hollowMask,operator:'in',result:'contourEdgeMask'}),
      element('feColorMatrix',{in:adjacent,type:'matrix',values:opaqueRGB,result:'adjacentEdgeColor'}),
      element('feComposite',{in:'adjacentEdgeColor',in2:'contourEdgeMask',operator:'in',result:'automaticOutline'}),
     );
    }
   }
   const usesRawGlow=!fixedGlow&&layers.length>0;
   const rawInk=rawPixels&&strength<1&&usesRawGlow?'pixelGlow':source;
   if(rawInk!==source)filter!.append(rgbTransfer(source,rawInk,1/(1-IMAGE_PIXEL_FILL_SPLIT),-IMAGE_PIXEL_FILL_SPLIT/(1-IMAGE_PIXEL_FILL_SPLIT)));
   const merge=element('feMerge',{});
   if(layers.length){
    // Live image pixels provide the original ink before any Pale fill is applied.
    let glowSource=!fixedGlow&&rawPixels?rawInk:'glowColor';
    if(fixedGlow)filter!.append(element('feFlood',{'flood-color':fixedGlow,result:'fixedGlow'}),element('feComposite',{in:'fixedGlow',in2:'SourceAlpha',operator:'in',result:glowSource}));
    else if(!rawPixels)filter!.append(rgbTransfer(source,glowSource,1/strength,-(1-strength)/strength));
    if(!fixedGlow&&contourStrength>0){
     filter!.append(...mixMaskedColor(glowSource,adjacent,contrastMask,'contrastGlow'));
     glowSource='contrastGlow';
    }
    if(black){filter!.append(element('feColorMatrix',{in:glowSource,type:'matrix',values:`1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 ${1/TEXT_EMISSION_THRESHOLD} ${1/TEXT_EMISSION_THRESHOLD} ${1/TEXT_EMISSION_THRESHOLD} 0 0`,result:'glowEnergy'}));filter!.append(element('feComposite',{in:'glowEnergy',in2:glowSource,operator:'in',result:'luminousGlow'}));}
    const haloSource=black?'luminousGlow':glowSource;
    for(const [i,layer]of layers.entries()){
     filter!.append(element('feGaussianBlur',{in:haloSource,stdDeviation:layer.blur/2,result:`blur${i}`}));
     filter!.append(alphaTransfer(`blur${i}`,`halo${i}`,layer.opacity));
     merge.append(element('feMergeNode',{in:`halo${i}`}));
    }
   }
   if(rawPixels&&strength<1){
    const fill=element('feComponentTransfer',{in:source,result:'pixelFill'});
    const tableValues=imagePixelFillTable(strength);
    for(const channel of ['R','G','B'])fill.append(element(`feFunc${channel}`,{type:'table',tableValues}));
    filter!.append(fill);
    source='pixelFill';
   }
   let filledInterior:string|undefined;
   if(hasFilled){
    filter!.append(...mixMaskedColor(source,adjacent,filledMask,'filledContrast'));
    source='filledContrast';
   }
   if(hasFilled&&fill<1){
    filledInterior='filledInterior';
    filter!.append(
     element('feComposite',{in:source,in2:filledRegion,operator:'in',result:filledInterior}),
     element('feComposite',{in:source,in2:filledRegion,operator:'out',result:'manualInterior'}),
    );
    source='manualInterior';
   }
   if(outlined){
    if(layers.length){
     merge.setAttribute('result','textHalo');
     filter!.append(merge,element('feComposite',{in:'textHalo',in2:'SourceAlpha',operator:'out',result:'outerHalo'}));
    }
    if(fill<1){
     let manualGlyphs='SourceAlpha';
     if(filledInterior){
      manualGlyphs='manualGlyphs';
      filter!.append(element('feComposite',{in:'SourceAlpha',in2:filledRegion,operator:'out',result:manualGlyphs}));
     }
     if(hasContour){
      filter!.append(element('feComposite',{in:manualGlyphs,in2:hollowMask,operator:'out',result:'manualContourGlyphs'}));
      manualGlyphs='manualContourGlyphs';
     }
     filter!.append(
      element('feMorphology',{in:manualGlyphs,operator:'dilate',radius:1,result:'expanded'}),
      element('feComposite',{in:'expanded',in2:'SourceAlpha',operator:'arithmetic',k2:1,k3:-1,result:'outlineMask'}),
     );
     if(solidOutline!==undefined){
      filter!.append(element('feFlood',{'flood-color':solidOutline,result:'outlineColor'}));
     }else{
      // Carry the neighboring ink colors across the edge before applying the stroke alpha.
      filter!.append(
       element('feGaussianBlur',{in:source,stdDeviation:1,result:'edgeInk'}),
       element('feColorMatrix',{in:'edgeInk',type:'matrix',values:opaqueRGB,result:'outlineColor'}),
      );
     }
     filter!.append(element('feComposite',{in:'outlineColor',in2:'outlineMask',operator:'in',result:'outline'}));
    }
    const result=element('feMerge',{});if(layers.length)result.append(element('feMergeNode',{in:'outerHalo'}));
    let glyphInk=hasContour?'automaticOutline':undefined;
    if(fill>0){
     if(hasContour){
      filter!.append(element('feComposite',{in:source,in2:hollowMask,operator:'out',result:'unmaskedInterior'}));
      source='unmaskedInterior';
     }
     filter!.append(alphaTransfer(source,'interior',fill));
     if(hasContour){
      // These are complementary coverage weights, including on antialiased pixels.
      filter!.append(element('feComposite',{in:'interior',in2:'automaticOutline',operator:'arithmetic',k2:1,k3:1,result:'contouredInterior'}));
      glyphInk='contouredInterior';
     }else glyphInk='interior';
    }
    if(filledInterior)result.append(element('feMergeNode',{in:filledInterior}));
    if(glyphInk)result.append(element('feMergeNode',{in:glyphInk}));
    if(fill<1)result.append(element('feMergeNode',{in:'outline'}));
    filter!.append(result);
   }else if(layers.length){merge.append(element('feMergeNode',{in:source}));filter!.append(merge);}
  }return `url(#${id})`;
 },dispose(){svg?.remove();}};}
/** Palette tiles and glow filters update only when their owning paint changes. */
const gpuGlowPaints=new WeakMap<HTMLElement,ResolvedPaint>();
const contourFilters=new WeakMap<HTMLElement,(scale:number)=>string>();
export function documentContourFilters(element:HTMLElement){
 for(let host:HTMLElement|null=element;host;host=host.parentElement){
  const filters=contourFilters.get(host);if(filters)return filters;
 }
}
export function documentGpuGlowPaint(frameHost:HTMLElement){return gpuGlowPaints.get(frameHost);}
export function createPalettePaint(host:HTMLElement,inkEnabled=false,frameHost=host){const normal=paletteFilter(),ink=paletteFilter(),pixel=paletteFilter(),pending=paletteFilter(),batch=paletteFilter(true),sharp=paletteFilter(),weighted=new Map<number,ReturnType<typeof paletteFilter>>();let enabled=false,batchPixelGlow=false;let gpuPixelGlow:GpuPixelGlowMode|undefined;return {
 get enabled(){return enabled;},
 get batchPixelGlow(){return batchPixelGlow;},
 get gpuPixelGlow(){return gpuPixelGlow;},
 render(paint:ResolvedPaint){
  const p=paint.palette,patterned=!!p&&p.colors.length>1;
  const pixels=inkEnabled&&p?.distribution==='pixels',debug=(patterned||pixels)&&!!p?.debugPattern;
  const fills=imagePixelContrastFills(p);
  const fullFill=fills.blackWhite&&fills.color;
  const outlined=!fullFill&&(paletteFillOpacity(p)<1||p?.pixelContourV2&&(p.pixelContrastStrength??1)>0);
  const emits=pixels&&!debug&&paletteGlowLayers(paint).length>0;
  const mode=p?.pixelGlowMode??'svg';
  const colorField=pixels&&!debug&&mode==='field';
  if(pixels&&!colorField&&!debug&&p.pixelContourV2&&!fullFill){
   const resolve=(scale:number)=>{
    // At most 33 shared filters per document, created only for weights in use.
    const key=Math.round(Math.max(1,Math.min(MAX_TEXT_CONTOUR_SCALE,scale))*16)/16;
    if(key===1)return pixel.render(paint,false,paletteFillOpacity(p),true);
    let filter=weighted.get(key);
    if(!filter){filter=paletteFilter(false,key);weighted.set(key,filter);}
    return filter.render(paint,false,paletteFillOpacity(p),true);
   };
   contourFilters.set(frameHost,resolve);
   for(const filter of weighted.values())filter.render(paint,false,paletteFillOpacity(p),true);
  }else contourFilters.delete(frameHost);
  gpuPixelGlow=colorField?'field':emits&&!outlined&&mode!=='svg'&&mode!=='field'?mode:undefined;
  batchPixelGlow=emits&&mode==='svg'&&p?.pixelWaitForIdle===false&&fullFill&&canBoundBatchFilter();
  if(colorField)gpuGlowPaints.set(frameHost,paint);
  else if(!gpuPixelGlow)gpuGlowPaints.delete(frameHost);
  let presented=false;
  const presentPixels=pixels&&!colorField?()=>{
   if(presented)return;
   host.style.setProperty('--document-image-filter',debug?'none':pixel.render(paint,false,paletteFillOpacity(p),true));
   host.style.setProperty('--document-image-pending-filter',debug?'none':pending.render(paint,false,1,true,true));
   if(batchPixelGlow)host.style.setProperty('--document-image-batch-filter',batch.render(paint,false,1,true));
   if(gpuPixelGlow){
    gpuGlowPaints.set(frameHost,paint);
    host.style.setProperty('--document-image-sharp-filter',sharp.render({...paint,glow:0},false,paletteFillOpacity(p),true));
   }
   host.toggleAttribute('data-pattern-debug',debug);
   presented=true;
  }:undefined;
  host.toggleAttribute('data-document-image-pixels',pixels);
  if(inkEnabled)useDocumentWallpaper(frameHost,pixels?p:undefined,presentPixels,colorField);
  const fill=inkEnabled&&!debug?paletteFillOpacity(p):1;
  const active=patterned||pixels||fill<1,changed=active!==enabled;enabled=active;
  if(active&&p){
   const focus=patterned&&isFocusPalette(p),geometry=focus?focusPaletteGeometry(p):undefined;
   host.toggleAttribute('data-focus-theme',focus);if(!pixels||colorField)host.toggleAttribute('data-pattern-debug',debug);
   host.style.setProperty('--document-palette-size',geometry?.size??'100% 100%');host.style.setProperty('--document-palette-repeat',geometry?.repeat??'no-repeat');
   host.style.setProperty('--document-palette-gradient',colorField?'none':!patterned?'linear-gradient(currentColor,currentColor)':focus?focusPaletteCSS(p):p.pattern==='generated'?generatedTextPaletteCSS(p):textPaletteCSS(p));
   host.style.setProperty('--document-palette-filter',colorField?'none':normal.render(paint,false,fill));
   host.style.setProperty('--document-ink-filter',inkEnabled&&!pixels&&patterned&&!isImageField(p)&&p.progression==='ink-serpentine'?ink.render(paint,true,fill):'none');
  }else{host.toggleAttribute('data-focus-theme',false);host.toggleAttribute('data-pattern-debug',false);for(const name of ['--document-palette-gradient','--document-palette-filter','--document-ink-filter'])host.style.removeProperty(name);}return changed;
 },dispose(){gpuGlowPaints.delete(frameHost);contourFilters.delete(frameHost);for(const filter of weighted.values())filter.dispose();if(inkEnabled)useDocumentWallpaper(frameHost);normal.dispose();ink.dispose();pixel.dispose();pending.dispose();batch.dispose();sharp.dispose();}};}
