/**
 * Experimental Image Pixels text glow, for Three.js r186 / WebGL2.
 * Suggested location: src/scene/mipmapTextGlow.ts
 *
 * Input: glyph-clipped, resolved emission in premultiplied RGBA, in the same
 * numerical sRGB space as the legacy SVG filter (NOT the encoded wallpaper).
 * Output: a premultiplied RGBA halo directly on the transparent canvas.
 * Three generates the mip chain at the end of the emission draw.
 */
import * as THREE from 'three';
import {textGlowLayers} from '../properties/textGlow.ts';

/**
 * Initial calibration, not an exact Gaussian. Approximate a box-downsampled,
 * bilinearly reconstructed mip level n >= 1 by variance (2^n)^2 / 4.
 * Level 0 is the original pixel (variance zero at aligned pixel centers).
 * Blend adjacent levels by variance, rather than snapping to integer LODs.
 * The phase-dependent footprint must be checked visually against SVG.
 */
export function sigmaToMipmapLod(sigma: number, maxLod: number): number {
  const variance = Math.max(0, sigma) ** 2;
  if (variance <= 1) return Math.min(maxLod, variance);
  const low = Math.floor(Math.log2(2 * Math.sqrt(variance)));
  const lowVariance = 2 ** (2 * low - 2);
  const highVariance = 4 * lowVariance;
  return Math.min(maxLod, low + (variance - lowVariance) / (highVariance - lowVariance));
}

/** Conservative transparent guard band, in physical render-target pixels. */
export function mipmapGlowPadding(spread: number, pixelRatio = 1): number {
  if (!(spread > 0) || !(pixelRatio > 0)) return 0;
  const sigma = textGlowLayers(1, spread).at(-1)!.blur * .5 * pixelRatio;
  return 2 * 2 ** Math.ceil(sigmaToMipmapLod(sigma, Infinity));
}

export const mipmapGlowVertex = /* glsl */ `
precision highp float;
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position, 1.0);
}
`;

// The texture and all intermediate values are premultiplied, so transparent
// neighboring pixels cannot inject a black fringe or an unrelated RGB hue.
const mipmapGlowGLSL = /* glsl */ `
vec4 glowOver(vec4 top, vec4 bottom) {
  return top + bottom * (1.0 - top.a);
}
vec4 sampleMipmapGlow(sampler2D emission, vec2 uv, vec3 lod, vec3 opacity) {
  vec4 inner = textureLod(emission, uv, lod.x) * opacity.x;
  vec4 middle = textureLod(emission, uv, lod.y) * opacity.y;
  vec4 outer = textureLod(emission, uv, lod.z) * opacity.z;
  // feMergeNode ordering in palettePaint.ts: inner, middle, outer.
  return glowOver(outer, glowOver(middle, inner));
}
`;

const haloFragment = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D uEmission;
uniform vec3 uLod;
uniform vec3 uOpacity;
uniform int uCoverageMode;
in vec2 vUv;
out vec4 outColor;
${mipmapGlowGLSL}
void main() {
  if(uCoverageMode==2){
    outColor=vec4(textureLod(uEmission,vUv,uLod.x).a,
      textureLod(uEmission,vUv,uLod.y).a,textureLod(uEmission,vUv,uLod.z).a,1.0);
    return;
  }
  vec4 halo = sampleMipmapGlow(uEmission, vUv, uLod, uOpacity);
  outColor = uCoverageMode==1 ? vec4(halo.a) : halo;
}
`;

export type MipmapGlowOptions = {
  /** Same glow and glowSpread values as properties/textGlow.ts. */
  glow: number;
  spread: number;
  /** Physical target pixels per CSS pixel, normally the renderer DPR. */
  pixelRatio?: number;
};

export function mipmapGlowParameters(
  options: MipmapGlowOptions, width: number, height: number,
): { lod: [number, number, number]; opacity: [number, number, number] } {
  const { glow, spread, pixelRatio = 1 } = options;
  const maxLod = Math.max(0, Math.floor(Math.log2(Math.min(width, height))));
  const layers = pixelRatio > 0 ? textGlowLayers(glow, spread) : [];
  const lod: [number, number, number] = [0, 0, 0];
  const opacity: [number, number, number] = [0, 0, 0];
  for (const [index, layer] of layers.entries()) {
    lod[index] = sigmaToMipmapLod(layer.blur * .5 * pixelRatio, maxLod);
    opacity[index] = layer.opacity;
  }
  return { lod, opacity };
}

function createEmissionTarget() {
  const result = new THREE.WebGLRenderTarget(1, 1, {
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
    samples: 0,
    generateMipmaps: true,
  });
  // Legacy feGaussianBlur is explicitly sRGB; do not silently linearize RGB.
  result.texture.colorSpace = THREE.NoColorSpace;
  result.texture.name = 'text-emission-mips';
  return result;
}

export function createMipmapTextGlow(renderer: THREE.WebGLRenderer) {
  const emissionTarget = createEmissionTarget();
  const geometry = new THREE.BufferGeometry();
  // One oversized fullscreen triangle; no quad seam or redundant draw calls.
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -1, -1, 0, 3, -1, 0, -1, 3, 0,
  ], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([
    0, 0, 2, 0, 0, 2,
  ], 2));

  const common = {
    glslVersion: THREE.GLSL3,
    vertexShader: mipmapGlowVertex,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    toneMapped: false,
  };
  const halo = new THREE.RawShaderMaterial({
    ...common,
    fragmentShader: haloFragment,
    uniforms: {
      uEmission: { value: emissionTarget.texture },
      uLod: { value: new THREE.Vector3() },
      uOpacity: { value: new THREE.Vector3() },
      uCoverageMode: { value: 0 },
    },
  });
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const triangle = new THREE.Mesh(geometry, halo);
  triangle.frustumCulled = false;
  scene.add(triangle);
  let disposed = false;

  function assertAlive() {
    if (disposed) throw new Error('Mipmap text glow has been disposed');
  }
  function draw(material: THREE.RawShaderMaterial, destination: THREE.WebGLRenderTarget|null) {
    assertAlive();
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const mip = renderer.getActiveMipmapLevel();
    const autoClear = renderer.autoClear;
    const xrEnabled = renderer.xr.enabled;
    try {
      renderer.xr.enabled = false;
      renderer.autoClear = false; // every destination pixel is overwritten
      triangle.material = material;
      renderer.setRenderTarget(destination);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(previous, face, mip);
      renderer.autoClear = autoClear;
      renderer.xr.enabled = xrEnabled;
    }
  }

  function renderHalo(source: THREE.Texture, width: number, height: number, options: MipmapGlowOptions,
    destination: THREE.WebGLRenderTarget|null, separated=false) {
    const { lod, opacity } = mipmapGlowParameters(options, width, height);
    halo.uniforms.uEmission.value = source;
    halo.uniforms.uLod.value.set(...lod);
    halo.uniforms.uOpacity.value.set(...opacity);
    halo.uniforms.uCoverageMode.value = separated?2:destination===null?0:1;
    draw(halo, destination);
  }

  function resizeTarget(target: THREE.WebGLRenderTarget, width: number, height: number) {
    assertAlive();
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
      throw new RangeError('Invalid mipmap glow target size');
    }
    const w = Math.ceil(width), h = Math.ceil(height);
    if (w > renderer.capabilities.maxTextureSize || h > renderer.capabilities.maxTextureSize) {
      throw new RangeError('Mipmap glow target exceeds GPU texture limit');
    }
    if (w !== target.width || h !== target.height) target.setSize(w, h);
  }

  return {
    /** Include transparent padding; no reallocations on normal motion. */
    setSize(width: number, height: number) {
      resizeTarget(emissionTarget, width, height);
    },
    renderEmission(material: THREE.RawShaderMaterial) {
      draw(material, emissionTarget);
    },
    renderToScreen(options: MipmapGlowOptions) {
      renderHalo(emissionTarget.texture, emissionTarget.width, emissionTarget.height, options, null);
    },
    bakeCoverage(mask: THREE.CanvasTexture, destination: THREE.WebGLRenderTarget, options: MipmapGlowOptions, separated=false, scale=1) {
      const { width, height } = mask.image;
      resizeTarget(destination, width*scale, height*scale);
      renderHalo(mask, width, height, options, destination, separated);
    },
    renderColor(material: THREE.RawShaderMaterial) {
      draw(material, null);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      emissionTarget.dispose();
      halo.dispose();
      geometry.dispose();
    },
  };
}
