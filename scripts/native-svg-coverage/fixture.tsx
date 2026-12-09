import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import * as THREE from 'three';
import {SelectorSymbol} from '../../src/composer/runtime/appearance/SelectorSymbol.tsx';
import {AxisWheelDrawing} from '../../src/composer/runtime/ui/AxisWheelDrawing.tsx';
import {VISUAL_FREEDOM_GROUP} from '../../src/properties/editableDegrees.ts';
import {DEFAULT_AC_GLOW, DEFAULT_UI_EMISSION} from '../../src/properties/uiEmission.ts';
import {configureACSurface, createGlyphPaintSurface} from '../../src/text/documentGpuGlow.ts';
import {colorFieldTextures, createUiEmissionField} from '../../src/scene/uiEmissionField.ts';
import {createWallpaperSampling} from '../../src/scene/wallpaperSample.ts';
import {decodeSvgCoverage,snapshotSvgCoverage} from '../../src/ui/nativeSvgCoverage.ts';

// Scope of the snapshot: resolved SVG paint, text and effect styles used by the fixtures.
const properties = `color display visibility opacity fill fill-rule fill-opacity stroke stroke-opacity
 stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset
 paint-order vector-effect clip-path clip-rule mask filter overflow font-family font-size
 font-style font-weight font-stretch font-feature-settings font-variation-settings
 letter-spacing word-spacing text-anchor dominant-baseline alignment-baseline
 stop-color stop-opacity flood-color flood-opacity lighting-color color-interpolation
 color-interpolation-filters shape-rendering text-rendering image-rendering`.split(/\s+/);

async function snapshot(svg: SVGSVGElement, width: number, height: number, resolved = true) {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  if (resolved) {
    const originals = [svg, ...svg.querySelectorAll<SVGElement>('*')];
    [clone, ...clone.querySelectorAll<SVGElement>('*')].forEach((copy, index) => {
      const style = getComputedStyle(originals[index]);
      for (const property of properties) {
        const value = style.getPropertyValue(property);
        if (value) copy.style.setProperty(property, value, 'important');
      }
    });
  }
  // CSS size and placement belong to the embedding page. Preserve the SVG's own coordinate system.
  clone.style.removeProperty('width');
  clone.style.removeProperty('height');
  clone.style.removeProperty('position');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  const blob = new Blob([new XMLSerializer().serializeToString(clone)], {type: 'image/svg+xml;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return {image, bytes: blob.size};
  } finally {
    URL.revokeObjectURL(url);
  }
}

function install(surface: ReturnType<typeof createGlyphPaintSurface>, image: HTMLImageElement) {
  surface.rasterizeCoverage(canvas => {
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    // The existing premultiplied red channel carries coverage. Preserve alpha and drop source hue.
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-over';
  });
}

const stage = document.querySelector<HTMLElement>('#fixture')!;
stage.style.cssText = 'position:fixed;left:8px;top:8px;color:#2453d2;--omnium-accent:#4477dd;';
const root = createRoot(stage);
const layer = document.createElement('div');
const eye = decodeURIComponent(VISUAL_FREEDOM_GROUP.symbolMask.split(',')[1]);
const favicon = await (await fetch('/favicon.svg')).text();
const fixtureSizes: Record<string, [number, number]> = {
  'appearance-eye': [24, 24], 'selector-symbol': [160, 150], 'axis-wheel': [140, 140],
  favicon: [48, 48], 'local-use': [48, 48], 'external-image': [48, 48], 'embedded-image': [48, 48],
  'axis-wheel-coverage': [140, 140], 'css-pixel-viewport': [48, 48],
};

async function mount(name: string) {
  const [width, height] = fixtureSizes[name];
  stage.style.width = width + 'px';
  stage.style.height = height + 'px';
  stage.style.color = '#2453d2';
  const svg = (body: string) => '<svg viewBox="0 0 48 48">' + body + '</svg>';
  const content = name === 'selector-symbol'
    ? <SelectorSymbol configuration={{contour: true, region: 'both', pattern: 'rectangle', patternRole: null, bounded: false, stopAtPaint: false, closed: false, rotation: 0}} precision />
    : name === 'axis-wheel'
      ? <AxisWheelDrawing areas={[true, false, false, true]} hub hubColor="#e57353"
           rays={[{id: 'x', point: {x: 1, y: 0}, kind: 'axis', label: 'X', selected: true},
                  {id: 'y', point: {x: 0, y: 1}, kind: 'axis', label: 'Y', selected: false}]} />
      : name === 'axis-wheel-coverage'
        ? <AxisWheelDrawing areas={[true,false,false,true]}
             rays={[{id:'x',kind:'axis',point:{x:1,y:0},selected:true}]}
           ><line x1="-.6" y1="0" x2="-.1" y2="0" strokeWidth="2" strokeDasharray="3 2" strokeDashoffset="1"
             vectorEffect="non-scaling-stroke"/></AxisWheelDrawing>
      : name === 'css-pixel-viewport'
        ? <svg><line x1="7" y1="12" x2="38" y2="12" stroke="currentColor" strokeWidth="2"/></svg>
      : <div dangerouslySetInnerHTML={{__html: name === 'appearance-eye' ? eye : name === 'favicon' ? favicon
          : name === 'local-use' ? svg('<defs><g id="eye">' + eye + '</g></defs><use href="#eye" width="48" height="48"/>')
          : svg('<image width="48" height="48" href="' + (name === 'external-image'
            ? location.origin + '/favicon.svg' : 'data:image/svg+xml,' + encodeURIComponent(favicon)) + '"/>')}} />;
  flushSync(() => root.render(content));
  const source = stage.querySelector('svg')!;
  source.style.width = width + 'px';
  source.style.height = height + 'px';
  source.style.display = 'block';
  await document.fonts.ready;
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  const {left: x, top: y} = source.getBoundingClientRect();
  return {x, y, width, height};
}

async function png(data: string) {
  const image = new Image();
  image.src = 'data:image/png;base64,' + data;
  await image.decode();
  return image;
}

function pixels(image: HTMLImageElement, width = image.naturalWidth, height = image.naturalHeight) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0, width, height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}

function compare(reference: Uint8ClampedArray, actual: Uint8ClampedArray) {
  if (reference.length !== actual.length) throw Error('Coverage dimensions differ.');
  let count = 0, alpha = 0, rgb = 0, alphaDistance = 0, referenceAlpha = 0;
  for (let i = 0; i < reference.length; i += 4) {
    const a = reference[i + 3], b = actual[i + 3];
    if (a || b) count++;
    if (Math.abs(a - b) > 2) alpha++;
    if (a > 8 && b > 8 && [0, 1, 2].some(channel => Math.abs(reference[i + channel] - actual[i + channel]) > 4)) rgb++;
    alphaDistance += Math.abs(a - b);
    referenceAlpha += a;
  }
  return {paintedPixels: count, alphaDiffOver2: alpha, rgbDiffOver4: rgb, relativeAlphaError: +(alphaDistance / Math.max(1, referenceAlpha)).toFixed(5)};
}

let failed = false;
function withSurface<T>(run: (surface: ReturnType<typeof createGlyphPaintSurface>) => Promise<T>) {
  const surface = createGlyphPaintSurface(layer, () => { failed = true; });
  return run(surface).finally(() => surface.dispose());
}

const verify = (name: string, referencePng: string) => withSurface(async surface => {
  const [cssWidth, cssHeight] = fixtureSizes[name], ratio = devicePixelRatio;
  const width = cssWidth * ratio, height = cssHeight * ratio;
  const source = stage.querySelector('svg')!;
  const reference = pixels(await png(referencePng));
  if (name === 'axis-wheel-coverage' || name === 'css-pixel-viewport') {
    const snapshot = snapshotSvgCoverage(source,width,height,ratio);
    if (!snapshot.markup) throw Error(snapshot.reason);
    const canvas = document.createElement('canvas');
    const bitmap = await decodeSvgCoverage(snapshot.markup,canvas);
    try {
      canvas.width=width;
      canvas.height=height;
      const context=canvas.getContext('2d')!;
      context.drawImage(bitmap,0,0);
      const fidelity=compare(reference,context.getImageData(0,0,width,height).data);
      if (fidelity.relativeAlphaError>.04) throw Error(`${name} production coverage differs: ${JSON.stringify(fidelity)}`);
      return {fidelity};
    } finally {bitmap.close();}
  }
  const resolved = await snapshot(source, width, height);
  const actual = pixels(resolved.image);
  const fidelity = compare(reference, actual);
  const raw = compare(reference, pixels((await snapshot(source, width, height, false)).image));
  const cssViewportScaledDraw = name === 'axis-wheel' && ratio === 2
    ? compare(reference, pixels((await snapshot(source, cssWidth, cssHeight)).image, width, height))
    : undefined;
  // Axis strokes with vector-effect are checked separately at the two viewport scales.
  const expectedMatch = name !== 'external-image' && !(name === 'axis-wheel' && ratio === 2);
  if (fidelity.paintedPixels === 0 || (expectedMatch && fidelity.relativeAlphaError > .04)) {
    throw Error(`${name} native coverage differs from live paint: ${JSON.stringify(fidelity)}`);
  }

  const timings: number[][] = [];
  for (let i = 0; i < 28; i++) {
    const start = performance.now(), pending = snapshot(source, width, height);
    const serialized = performance.now(), result = await pending, decoded = performance.now();
    install(surface, result.image);
    const submitted = performance.now();
    surface.canvas.getContext('2d')!.getImageData(0, 0, width, height);
    if (i >= 3) timings.push([serialized - start, decoded - serialized, submitted - decoded, submitted - start, performance.now() - start]);
  }
  const percentile = (channel: number, p: number) => +(timings.map(row => row[channel]).sort((a, b) => a - b)[Math.ceil(timings.length * p) - 1].toFixed(3));
  const timeMs = Object.fromEntries(['snapshot', 'decodeWait', 'canvasSubmit', 'totalToSubmit', 'totalWithReadback'].map((key, i) =>
    [key, {median: percentile(i, .5), p95: percentile(i, .95)}]));
  let mipPixels = 0;
  for (let w = width, h = height; ; w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)) {
    mipPixels += w * h;
    if (w === 1 && h === 1) break;
  }
  return {size: [width, height], fidelity, raw, cssViewportScaledDraw, timeMs, bytes: {
    svgBlob: resolved.bytes, canvasRGBA: reference.byteLength, textureRGBAWithMipmaps: mipPixels * 4,
  }};
});

const lifecycle = () => withSurface(async surface => {
  await mount('selector-symbol');
  const source = stage.querySelector('svg')!;
  const width = 160 * devicePixelRatio, height = 150 * devicePixelRatio;
  const read = () => surface.canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
  let revision = 0;
  async function replace(gate = Promise.resolve()) {
    const current = ++revision;
    const {image} = await snapshot(source, width, height);
    await gate;
    if (current !== revision) return false;
    install(surface, image);
    return true;
  }
  await replace();
  const before = read();
  let finishOld!: () => void;
  const old = replace(new Promise<void>(resolve => { finishOld = resolve; }));
  const pendingRetainsMask = read().every((byte, i) => byte === before[i]);
  source.querySelector<SVGElement>('.selector-ring')!.style.opacity = '.05';
  const newApplied = await replace();
  const after = read();
  finishOld();
  const staleDiscarded = !await old && read().every((byte, i) => byte === after[i]);
  const paintInvalidatesAlpha = compare(before, after).alphaDiffOver2 > 0;
  const original = pixels((await snapshot(source, width, height)).image);
  stage.style.color = '#ce2211';
  const recolored = compare(original, pixels((await snapshot(source, width, height)).image));
  const inheritedColorChangesRgb = recolored.rgbDiffOver4 > 0;

  // Test source for the ordinary shared field and the same uniforms wired by renderAC().
  const {uniforms} = createWallpaperSampling();
  const image = new THREE.DataTexture(new Uint8Array([48, 178, 224, 255]), 1, 1);
  image.needsUpdate = true;
  uniforms.image.value = image;
  uniforms.imageAspect.value = 160 / 150;
  uniforms.pulseTintLow.value.set(1, 1, 1);
  uniforms.imageTintEnabled.value = 0;
  uniforms.sceneCorrectionEnabled.value = 0;
  const field = createUiEmissionField(surface.renderer, uniforms);
  const target = colorFieldTextures(width, height);
  const settings = {...DEFAULT_UI_EMISSION, enabled: true};
  try {
    field.render(target, settings, {mapped: false, pattern: false, debug: false, scale: 1,
      centered: false, layered: false, extent: 'finite', pitch: 1, fit: false}, undefined, 160 / 150,
      {left: 0, top: 0, right: 1, bottom: 1}, undefined, false);
    surface.setSize(width, height);
    const u = surface.composite;
    u.baseFill.value = target.textures[0];
    u.baseContour.value = target.textures[1];
    u.emissionFill.value = target.textures[0];
    u.surface.value.set(0, 0, width, height);
    u.maskBounds.value.set(0, 0, width, height);
    u.backdropSize.value.set(width, height);
    configureACSurface(u, settings, DEFAULT_AC_GLOW);
    const version = u.mask.value.version;
    u.hasGlow.value = false;
    surface.render(devicePixelRatio, DEFAULT_AC_GLOW, 1, 1);
    const ctx = surface.output.getContext('2d')!;
    const ink = ctx.getImageData(0, 0, width, height).data;
    u.hasGlow.value = true;
    surface.render(devicePixelRatio, DEFAULT_AC_GLOW, 1, 1);
    const glowed = ctx.getImageData(0, 0, width, height).data;
    let opaque = 0, outsideBefore = 0, outsideAfter = 0;
    for (let i = 0; i < ink.length; i += 4) {
      if (ink[i + 3] === 255 && ink[i + 2] > ink[i]) opaque++;
      if (!after[i + 3] && ink[i + 3]) outsideBefore++;
      if (!after[i + 3] && glowed[i + 3]) outsideAfter++;
    }
    const acReady = u.acReady.value, glowReusesUpload = version === u.mask.value.version;
    const ring = source.querySelector('.selector-ring')!;
    ring.setAttribute('r', '72');
    await replace();
    const geometryInvalidatesAlpha = compare(after, read()).alphaDiffOver2 > 0;
    const texture = u.mask.value;
    install(surface, (await snapshot(source, width + 2, height + 2)).image);
    const resizeReplacesUpload = u.mask.value !== texture && surface.canvas.width === width + 2;
    const result = {pendingRetainsMask, newApplied, staleDiscarded, paintInvalidatesAlpha, inheritedColorChangesRgb,
      geometryInvalidatesAlpha, resizeReplacesUpload,
      inheritedColorAlphaDiff: recolored.alphaDiffOver2, acColoredOpaquePixels: opaque,
      acOutsidePixelsWithoutGlow: outsideBefore, acOutsidePixelsWithGlow: outsideAfter,
      acReady, glowReusesUpload};
    if (failed || !pendingRetainsMask || !newApplied || !staleDiscarded || !paintInvalidatesAlpha || !inheritedColorChangesRgb
        || !geometryInvalidatesAlpha || !resizeReplacesUpload || !opaque || outsideBefore || outsideAfter === 0 || !result.glowReusesUpload) throw Error(JSON.stringify(result));
    return result;
  } finally {
    field.dispose();
    target.dispose();
    image.dispose();
  }
});

// Hold decoded images only for the memory probe. The extractor itself retains no cache.
let held: Awaited<ReturnType<typeof snapshot>>[] = [];
async function holdSnapshots(count: number) {
  held = [];
  if (!count) return;
  await mount('selector-symbol');
  const source = stage.querySelector('svg')!;
  const width = 160 * devicePixelRatio, height = 150 * devicePixelRatio;
  for (let i = 0; i < count; i++) {
    // Change the serialized bytes so a single identical URL cannot stand in for all snapshots.
    source.setAttribute('data-benchmark-sample', String(i));
    held.push(await snapshot(source, width, height));
  }
  return {count: held.length, totalSerializedBytes: held.reduce((total, item) => total + item.bytes, 0)};
}
Object.assign(window, {svgCoverage: {mount, verify, lifecycle, holdSnapshots}});
