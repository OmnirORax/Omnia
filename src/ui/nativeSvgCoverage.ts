import {parseSpatialInk} from './spatialPaintDiscovery.ts';

const paint = `color display visibility opacity fill fill-rule fill-opacity stroke stroke-opacity
 stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset
 paint-order vector-effect clip-rule overflow color-interpolation shape-rendering
 x y cx cy r rx ry width height d`.split(/\s+/);
const unsupportedContent = 'a,foreignObject,image,style,script,text,use,animate,animateMotion,animateTransform,set';
const urlPaint = /url\s*\(/i;
const strokeLengths = ['stroke-width','stroke-dasharray','stroke-dashoffset'];
const pixelLengths = /^-?[\d.]+px(?:, -?[\d.]+px)*$/;

export function snapshotSvgCoverage(svg: SVGSVGElement, width: number, height: number, ratio: number) {
 const root = getComputedStyle(svg);
 if (root.position === 'fixed' || root.position === 'sticky' || root.zIndex !== 'auto' ||
     root.overflowX === 'visible' || root.overflowY === 'visible' ||
     root.backgroundImage !== 'none' || parseSpatialInk(root.backgroundColor)?.[3] !== 0 ||
     root.boxShadow !== 'none' || root.outlineStyle !== 'none' ||
     ['top','right','bottom','left'].some(side => parseFloat(root.getPropertyValue('border-' + side + '-width')) ||
       parseFloat(root.getPropertyValue('padding-' + side)))) {
  return {reason:'SVG viewport overflow, decoration or stacking cannot share the glyph presentation.'};
 }
 if (svg.querySelector(unsupportedContent)) {
  return {reason:'SVG text, references, embedded content or animation needs live native paint.'};
 }
 const nodes = [svg, ...svg.querySelectorAll<SVGElement>('*')];
 if (nodes.length > 128) return {reason:'The SVG exceeds the coverage snapshot complexity budget.'};
 const clone = svg.cloneNode(true) as SVGSVGElement;
 const copies = [clone, ...clone.querySelectorAll<SVGElement>('*')];
 const hidden = new Set<Element>();
 let ink: string | undefined;
 for (const [index, node] of nodes.entries()) {
  const style = index ? getComputedStyle(node) : root;
  if (style.animationName !== 'none' || style.transitionDuration.split(',').some(value => parseFloat(value) > 0)) {
   return {reason:'SVG CSS animation or transitions require live native paint.'};
  }
  const copy = copies[index];
  if (index && (hidden.has(node.parentElement!) || style.display === 'none' || style.opacity === '0')) {
   hidden.add(node);
   copy.remove();
   continue;
  }
  if (node.hasAttribute('data-spatial-exclude') || node.hasAttribute('data-ui-paint-owner') ||
      style.getPropertyValue('--omnium-native-spatial-manual').trim() === 'yes') {
   return {reason:'The SVG includes explicit native ink or another paint owner.'};
  }
  if (style.filter !== 'none' || style.maskImage !== 'none' || style.clipPath !== 'none' ||
      style.mixBlendMode !== 'normal' || style.outlineStyle !== 'none') {
   return {reason:'The SVG uses a native filter, mask, clip, blend mode or outline.'};
  }
  if (node.hasAttribute('href') || node.hasAttribute('xlink:href') ||
      ['marker-start','marker-mid','marker-end'].some(name => style.getPropertyValue(name) !== 'none') ||
      urlPaint.test(style.fill) || urlPaint.test(style.stroke)) {
   return {reason:'The SVG uses referenced paint, geometry or markers.'};
  }
  const stroke = style.stroke !== 'none' && style.strokeOpacity !== '0' && parseFloat(style.strokeWidth) !== 0 &&
   parseSpatialInk(style.stroke)?.[3] !== 0;
  const scaleStroke = ratio !== 1 && stroke && node instanceof SVGGeometryElement &&
   style.getPropertyValue('vector-effect') === 'non-scaling-stroke';
  if (node instanceof SVGGeometryElement && style.visibility === 'visible') {
   const colors = [];
   if (!(node instanceof SVGLineElement) && style.fill !== 'none' && style.fillOpacity !== '0') colors.push(style.fill);
   if (stroke) colors.push(style.stroke);
   for (const color of colors) {
    const rgba = parseSpatialInk(color);
    if (!rgba) return {reason:'The SVG ink format cannot be verified as one shared color.'};
    if (!rgba[3]) continue;
    const key = rgba.slice(0, 3).join();
    if (ink && ink !== key) return {reason:'The SVG has independently colored paint regions.'};
    ink = key;
   }
  }
  if (index && !node.hasAttribute('transform') && style.transform !== 'none' ||
      style.rotate !== 'none' || style.scale !== 'none' || index && style.translate !== 'none') {
   return {reason:'The SVG uses a transform outside the supported native snapshot.'};
  }
  for (const property of paint) {
   if (!index && /^(width|height|x|y)$/.test(property)) continue;
   let value = style.getPropertyValue(property);
   if (scaleStroke && strokeLengths.includes(property) && value !== 'none') {
    // The image viewport is in raster pixels. Non-scaling strokes bypass its viewBox scale.
    if (!pixelLengths.test(value)) return {reason:'The non-scaling stroke uses lengths relative to its live viewport.'};
    value = value.split(', ').map(length => `${parseFloat(length)*ratio}px`).join(', ');
   }
   if (property === 'color' || property === 'fill' || property === 'stroke') {
    // All admitted paint shares a hue. Hue-only changes do not replace the alpha bitmap.
    copy.removeAttribute(property);
    if (property === 'color') value = '#f00';
    else if (value !== 'none') {
     const rgba = parseSpatialInk(value);
     if (!rgba) return {reason:'The SVG ink format cannot be verified as one shared color.'};
     value = `rgba(255,0,0,${rgba[3]})`;
    }
   }
   if (value) copy.style.setProperty(property, value, 'important');
  }
  for (const attribute of Array.from(copy.attributes)) {
   if (/^(?:data-|aria-|on)/.test(attribute.name) || attribute.name === 'class') copy.removeAttribute(attribute.name);
  }
 }
 if (!ink) return {reason:'The SVG has no verified visible ink.'};
 // Without a viewBox the live SVG uses CSS pixels as its user coordinates.
 if (!svg.hasAttribute('viewBox')) {
  clone.setAttribute('viewBox', `0 0 ${parseFloat(root.width)} ${parseFloat(root.height)}`);
  clone.setAttribute('preserveAspectRatio', 'none');
 }
 clone.removeAttribute('transform');
 for (const property of ['width','height','position','left','right','top','bottom','transform','translate']) {
  clone.style.removeProperty(property);
 }
 clone.setAttribute('width', String(width));
 clone.setAttribute('height', String(height));
 const markup = new XMLSerializer().serializeToString(clone);
 return markup.length > 131_072 ? {reason:'The SVG exceeds the serialized coverage budget.'} : {markup};
}

export async function decodeSvgCoverage(markup: string, canvas: HTMLCanvasElement) {
 const url = URL.createObjectURL(new Blob([markup], {type:'image/svg+xml;charset=utf-8'}));
 try {
  const image = new Image();
  image.src = url;
  await image.decode();
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  // Red is coverage. Green and blue carry text stroke metadata in the shared mask.
  ctx.fillStyle = '#f00';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return await createImageBitmap(canvas);
 } finally {
  URL.revokeObjectURL(url);
  canvas.width = canvas.height = 0;
 }
}

type Entry = {
 width: number; height: number; ratio: number;
 dirty: boolean; markup?: string; bitmap?: ImageBitmap; reason?: string;
};
const maxCachePixels = 1_048_576;
const maxCacheMarkup = 1_048_576;
const maxSvgEdge = 512;
const translation = /^(?:none|matrix\(1, 0, 0, 1, -?[\d.]+, -?[\d.]+\))$/;

// One decode at a time. Bitmaps are coverage data shared by the existing pane mask.
export function createNativeSvgCoverage(onChange: (svg: SVGSVGElement) => void) {
 const entries = new WeakMap<SVGSVGElement, Entry>();
 const pending = new Set<SVGSVGElement>();
 let scratch: HTMLCanvasElement | undefined, busy = false, queued = false;
 let pixels = 0, markupUnits = 0, snapshots = 0, decodes = 0;

 function release(entry: Entry) {
  if (entry.markup) markupUnits -= entry.markup.length;
  entry.markup = undefined;
  if (!entry.bitmap) return;
  pixels -= entry.bitmap.width * entry.bitmap.height;
  entry.bitmap.close();
  entry.bitmap = undefined;
 }

 function schedule() {
  if (busy || queued || !pending.size) return;
  queued = true;
  const start = () => { queued = false; void next(); };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(start, {timeout: 200});
  else setTimeout(start, 0);
 }

 async function next() {
  const svg = pending.values().next().value;
  if (!svg) return;
  pending.delete(svg);
  const entry = entries.get(svg);
  if (!entry || !svg.isConnected) { schedule(); return; }
  busy = true;
  entry.dirty = false;
  try {
   // Ignore eligibility from the old presentation while inspecting live paint.
   const wasHidden = svg.hasAttribute('data-spatial-gpu-svg');
   if (wasHidden) svg.setAttribute('data-spatial-native-read','');
   let snapshot;
   try {
    snapshots++;
    const style = getComputedStyle(svg);
    const rect = svg.getBoundingClientRect();
    const screen = svg.getScreenCTM();
    const transformed = !Number.isFinite(parseFloat(style.width)) || !Number.isFinite(parseFloat(style.height)) ||
      Math.abs(rect.width - parseFloat(style.width)) > .2 ||
      Math.abs(rect.height - parseFloat(style.height)) > .2 || !translation.test(style.transform) ||
      !screen || screen.is2D === false || screen.a <= 0 || screen.d <= 0 ||
      Math.abs(screen.b) > .0001 || Math.abs(screen.c) > .0001;
    let manual = false;
    for (let parent = svg.parentElement; parent && !manual; parent = parent.parentElement) {
     manual = getComputedStyle(parent).getPropertyValue('--omnium-native-spatial-manual').trim() === 'yes';
    }
    snapshot = transformed ? {reason:'SVG viewport rotation or scaling needs live native paint.'}
      : manual ? {reason:'An ancestor supplies explicit manual ink.'}
      : snapshotSvgCoverage(svg, entry.width, entry.height, entry.ratio);
   } finally {
    if (wasHidden) svg.removeAttribute('data-spatial-native-read');
   }
   if (snapshot.reason) {
    release(entry);
    entry.reason = snapshot.reason;
   } else if (snapshot.markup && snapshot.markup !== entry.markup) {
    release(entry);
    entry.reason = undefined;
    if (pixels + entry.width * entry.height > maxCachePixels || markupUnits + snapshot.markup.length > maxCacheMarkup) {
     entry.reason = 'The shared SVG coverage cache is at its budget.';
    } else {
     entry.markup = snapshot.markup;
     markupUnits += snapshot.markup.length;
     decodes++;
     const bitmap = await decodeSvgCoverage(snapshot.markup, scratch ??= document.createElement('canvas'));
     if (entries.get(svg) !== entry || entry.dirty || !svg.isConnected) {
      bitmap.close();
      release(entry);
     } else {
      entry.bitmap = bitmap;
      pixels += bitmap.width * bitmap.height;
     }
    }
   }
  } catch {
   release(entry);
   entry.reason = 'The browser could not decode the SVG snapshot.';
  } finally {
   busy = false;
   if (entries.get(svg) === entry && !entry.dirty && svg.isConnected) onChange(svg);
   schedule();
  }
 }

 return {
  read(svg: SVGSVGElement, rect: DOMRect, ratio: number) {
   const width = Math.round(rect.width * ratio), height = Math.round(rect.height * ratio);
   if (!width || !height || Math.max(width,height) > maxSvgEdge) {
    this.remove(svg);
    return;
   }
   let entry = entries.get(svg);
   if (!entry || entry.width !== width || entry.height !== height || entry.ratio !== ratio) {
    if (entry) release(entry);
    entries.set(svg, entry = {width,height,ratio,dirty:true});
    pending.add(svg);
    schedule();
   }
   return entry.dirty ? undefined : entry.bitmap;
  },
  invalidate(svg: SVGSVGElement) {
   const entry = entries.get(svg);
   if (!entry) return;
   entry.dirty = true;
   pending.add(svg);
   schedule();
  },
  remove(svg: SVGSVGElement) {
   const entry = entries.get(svg);
   if (entry) release(entry);
   entries.delete(svg);
   pending.delete(svg);
  },
  reason(svg: SVGSVGElement) { return entries.get(svg)?.reason; },
  get metrics() { return {snapshots, decodes, pixels, markupUnits}; },
 };
}
