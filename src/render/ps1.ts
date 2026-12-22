import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { PostProcess } from '@babylonjs/core/PostProcesses/postProcess';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { RegisterClass } from '@babylonjs/core/Misc/typeStore';
import type { AbstractEngine, Camera, Scene, UniformBuffer } from '@babylonjs/core';

/**
 * The PS1 look, in three parts:
 *  1. Low internal resolution (~240 lines) scaled up with hard pixels (CSS image-rendering).
 *  2. Vertex snapping: the PS1 had no sub-pixel precision, so vertices jumped between pixel
 *     positions and models "wobble" as they move. We round each vertex's screen position.
 *  3. Colour quantisation with ordered (Bayer) dithering, like its 15-bit framebuffer.
 * The CRT look (scanlines, vignette) is a CSS overlay on top, see crtOverlay().
 */

export const PS1 = {
  enabled: true,
  lines: 240,                       // internal vertical resolution when enabled
  snap: { x: 160, y: 120 },         // vertex grid; updated from the render size
};

class Ps1VertexSnap extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'Ps1VertexSnap', 200);
    this._enable(true);
  }
  override getClassName(): string { return 'Ps1VertexSnap'; }
  override getUniforms() {
    return { ubo: [{ name: 'ps1SnapRes', size: 2, type: 'vec2' }], vertex: 'uniform vec2 ps1SnapRes;' };
  }
  override bindForSubMesh(ubo: UniformBuffer): void {
    // A huge grid = effectively no snapping when the effect is off.
    const on = PS1.enabled;
    ubo.updateFloat2('ps1SnapRes', on ? PS1.snap.x : 1e5, on ? PS1.snap.y : 1e5);
  }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    // Snapping moves vertices on screen; left alone, the GPU would also take depth from the snapped
    // triangles, so on big triangles (the floor) and close layers (vest over kimono) depth wobbles by
    // centimetres: the drop shadow flickers into the floor and inner layers show through outer ones.
    // So the true (unsnapped) clip z and w ride along to the fragment shader, which writes the depth.
    if (shaderType === 'vertex') return {
      CUSTOM_VERTEX_DEFINITIONS: 'varying vec2 vPs1ZW;',
      CUSTOM_VERTEX_MAIN_END: `
        {
          vec4 p = gl_Position;
          vPs1ZW = p.zw;
          vec2 grid = ps1SnapRes * 0.5;
          p.xy = floor(p.xy / p.w * grid + 0.5) / grid * p.w;
          gl_Position = p;
        }`,
    };
    if (shaderType === 'fragment') return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying vec2 vPs1ZW;',
      CUSTOM_FRAGMENT_MAIN_END: 'gl_FragDepth = clamp(0.5 * (vPs1ZW.x / vPs1ZW.y) + 0.5, 0.0, 1.0);',
    };
    return null;
  }
}
// Cloning a material (e.g. the player-2 tint) re-creates its plugins by class name, so register ours.
RegisterClass('BABYLON.Ps1VertexSnap', Ps1VertexSnap);

/** Flat-coloured, non-shiny material with vertex snapping. Cached per colour per scene. */
const cache = new WeakMap<Scene, Map<string, StandardMaterial>>();
export function flat(scene: Scene, hex: string): StandardMaterial {
  let m = cache.get(scene);
  if (!m) cache.set(scene, (m = new Map()));
  let mat = m.get(hex);
  if (!mat) {
    mat = new StandardMaterial(`flat-${hex}`, scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = Color3.Black();
    new Ps1VertexSnap(mat);
    m.set(hex, mat);
  }
  return mat;
}

/** A non-shiny material with PS1 vertex snapping, for textured / vertex-coloured models. */
export function ps1Material(scene: Scene, name: string): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.specularColor = Color3.Black();
  new Ps1VertexSnap(mat);
  return mat;
}

ShaderStore.ShadersStore['ps1DitherFragmentShader'] = `
  precision highp float;
  varying vec2 vUV;
  uniform sampler2D textureSampler;
  uniform vec2 screenSize;
  uniform float levels;
  float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
  float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
  void main() {
    vec3 c = texture2D(textureSampler, vUV).rgb;
    float d = bayer4(vUV * screenSize) - 0.5;
    c = floor(c * levels + d + 0.5) / levels;
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
  }`;

/** Sets up low-res rendering + dithering for a camera. Returns a function to re-apply settings. */
export function setupPs1(engine: AbstractEngine, camera: Camera): () => void {
  const canvas = engine.getRenderingCanvas()!;
  const dither = new PostProcess('ps1Dither', 'ps1Dither', ['screenSize', 'levels'], null, 1.0, camera,
    Texture.NEAREST_SAMPLINGMODE, engine);
  dither.onApply = (e) => {
    e.setFloat2('screenSize', dither.width, dither.height);
    e.setFloat('levels', PS1.enabled ? 31 : 255);
  };
  const apply = () => {
    const h = canvas.clientHeight || 1;
    engine.setHardwareScalingLevel(PS1.enabled ? h / PS1.lines : 1 / (window.devicePixelRatio || 1));
    engine.resize();
    PS1.snap.x = engine.getRenderWidth() / 1.5;
    PS1.snap.y = engine.getRenderHeight() / 1.5;
    canvas.style.imageRendering = PS1.enabled ? 'pixelated' : 'auto';
  };
  window.addEventListener('resize', apply);
  apply();
  return apply;
}

/** CSS scanlines + vignette over the canvas. Cheap, and easy to toggle. */
export function crtOverlay(parent: HTMLElement): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'crt';
  parent.appendChild(el);
  return el;
}
