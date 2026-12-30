import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { PostProcess } from '@babylonjs/core/PostProcesses/postProcess';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { RegisterClass } from '@babylonjs/core/Misc/typeStore';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { AbstractEngine, Camera, Scene, UniformBuffer } from '@babylonjs/core';

/**
 * The PS1 look, in three parts:
 *  1. Low internal resolution (~240 lines) scaled up with hard pixels (CSS image-rendering).
 *  2. Vertex snapping: the PS1 had no sub-pixel precision, so vertices jumped between pixel
 *     positions and models "wobble" as they move. We round each vertex's screen position.
 *  3. Colour quantisation with ordered (Bayer) dithering, like its 15-bit framebuffer.
 * The CRT look is a stack of CSS layers over the whole page, see crt.ts.
 */

export const PS1 = {
  enabled: true,
  lines: 240,                       // internal vertical resolution when enabled
  snap: { x: 160, y: 120 },         // vertex grid; updated from the render size
  /**
   * Affine texture mapping, 0..1: the PS1 interpolated UVs linearly in screen space (no perspective
   * correction), so textures bend and swim across big polygons as the camera moves. 1 = the real
   * thing; less keeps faces and the floor steadier. Dev: &affine=0.5
   */
  affine: 0.7,
};

export class Ps1VertexSnap extends MaterialPluginBase {
  /** Pulls the written depth toward the camera (NDC units): for things lying on the floor. */
  depthBias = 0;
  /** 0..1: screen-door fade (a 4x4 ordered dither discards this share of pixels). Unlike alpha it stays
   *  opaque and writes depth, so faded pieces never swap draw order (and flicker) as the camera moves. */
  fade = 0;
  constructor(material: Material, depthBias = 0) {
    super(material, 'Ps1VertexSnap', 200);
    this.depthBias = depthBias;
    this._enable(true);
  }
  override getClassName(): string { return 'Ps1VertexSnap'; }
  override getUniforms() {
    return { ubo: [{ name: 'ps1SnapRes', size: 2, type: 'vec2' }, { name: 'ps1Affine', size: 1, type: 'float' }, { name: 'ps1Fade', size: 1, type: 'float' }],
      vertex: 'uniform vec2 ps1SnapRes;\nuniform float ps1Affine;\nuniform float ps1Fade;', fragment: 'uniform float ps1Affine;\nuniform float ps1Fade;' };
  }
  override bindForSubMesh(ubo: UniformBuffer): void {
    // A huge grid = effectively no snapping when the effect is off.
    const on = PS1.enabled;
    ubo.updateFloat2('ps1SnapRes', on ? PS1.snap.x : 1e5, on ? PS1.snap.y : 1e5);
    ubo.updateFloat('ps1Affine', on ? PS1.affine : 0);
    ubo.updateFloat('ps1Fade', this.fade);
  }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    // Snapping moves vertices on screen; left alone, the GPU would also take depth from the snapped
    // triangles, so on big triangles (the floor) and close layers (vest over kimono) depth wobbles by
    // centimetres: the drop shadow flickers into the floor and inner layers show through outer ones.
    // So the true (unsnapped) clip z and w ride along to the fragment shader, which writes the depth.
    if (shaderType === 'vertex') return {
      CUSTOM_VERTEX_DEFINITIONS: 'varying vec2 vPs1ZW;\n#if defined(DIFFUSE) && defined(UV1)\nvarying vec3 vPs1Aff;\n#endif',
      CUSTOM_VERTEX_MAIN_END: `
        // Affine texturing: carry uv * w (and w) so the fragment can divide per pixel, linearly.
        #if defined(DIFFUSE) && defined(UV1)
        vPs1Aff = vec3(uvUpdated * gl_Position.w, gl_Position.w);
        #endif
        {
          vec4 p = gl_Position;
          vPs1ZW = p.zw;
          vec2 grid = ps1SnapRes * 0.5;
          p.xy = floor(p.xy / p.w * grid + 0.5) / grid * p.w;
          gl_Position = p;
        }`,
    };
    if (shaderType === 'fragment') return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying vec2 vPs1ZW;\n#if defined(DIFFUSE) && defined(UV1)\nvarying vec3 vPs1Aff;\n#endif\n'
        + 'float ps1Bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }\n'
        + 'float ps1Bayer4(vec2 a) { return ps1Bayer2(0.5 * a) * 0.25 + ps1Bayer2(a); }',
      CUSTOM_FRAGMENT_MAIN_BEGIN: 'if (ps1Fade > 0.0 && ps1Bayer4(gl_FragCoord.xy) < ps1Fade) discard;',
      // Re-sample the diffuse texture between the perspective-correct UV and the affine one.
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
        #if defined(DIFFUSE) && defined(UV1)
        if (ps1Affine > 0.0) baseColor = texture2D(diffuseSampler, mix(vDiffuseUV, vPs1Aff.xy / vPs1Aff.z, ps1Affine) + uvOffset);
        #endif`,
      CUSTOM_FRAGMENT_MAIN_END: `gl_FragDepth = clamp(0.5 * (vPs1ZW.x / vPs1ZW.y) + 0.5 - ${(this.depthBias ?? 0).toFixed(6)}, 0.0, 1.0);`,
    };
    return null;
  }
}
// Cloning a material (e.g. the player-2 tint) re-creates its plugins by class name, so register ours.
RegisterClass('BABYLON.Ps1VertexSnap', Ps1VertexSnap);

/**
 * Make a material a floor decal (drop shadows, blood pools): it writes the same corrected depth as
 * the floor, nudged toward the camera, and doesn't write depth itself (so decals never fight each
 * other). Polygon offset (zOffset) can't do this: it's ignored once a shader writes gl_FragDepth.
 */
export function makeDecal(mat: StandardMaterial, bias = 0.0015): StandardMaterial {
  new Ps1VertexSnap(mat, bias);
  mat.disableDepthWrite = true;
  return mat;
}

/** Flat-coloured, non-shiny material with vertex snapping. Cached per colour per scene. */
const cache = new WeakMap<Scene, Map<string, StandardMaterial>>();
/** A flat material of its own (not shared through flat's cache), for scenery that changes colour. */
export function flatOwn(scene: Scene, hex: string, name = 'flat-own'): StandardMaterial {
  const mat = new StandardMaterial(`${name}-${hex}`, scene);
  mat.diffuseColor = Color3.FromHexString(hex);
  mat.specularColor = Color3.Black();
  new Ps1VertexSnap(mat);
  return mat;
}

/** Is this one of flat()'s shared, cached materials (not to be disposed by whoever used it)? */
export function isSharedFlat(scene: Scene, mat: Material): boolean {
  return [...(cache.get(scene)?.values() ?? [])].includes(mat as StandardMaterial);
}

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

/**
 * Colour grading for the whole scene (applied before the PS1 dither): black-and-white, keeping only
 * strong reds (blood) when keepRed is on, plus contrast and saturation. Presets live in LOOKS.
 */
export interface LookSettings { mono: number; keepRed: number; contrast: number; saturation: number; grain: number }
export const LOOKS = {
  film:   { name: 'Kurosawa film', sub: 'Black & white, only the blood in colour, film grain.', mono: 1, keepRed: 1, contrast: 1.28, saturation: 1, grain: 0.16 },
  noir:   { name: 'Noir', sub: 'Hard black & white, no colour at all.', mono: 1, keepRed: 0, contrast: 1.45, saturation: 1, grain: 0.2 },
  game:   { name: 'Video game', sub: 'Full colour, clean.', mono: 0, keepRed: 0, contrast: 1.06, saturation: 1.05, grain: 0 },
  colour: { name: 'Colour film', sub: 'Rich colour with grain, like a 60s print.', mono: 0, keepRed: 0, contrast: 1.12, saturation: 1.25, grain: 0.13 },
} as const;
export type LookId = keyof typeof LOOKS;
/** Player colours for HUD marks: amber/blue in colour looks; red/bone white in black-and-white ones. */
export function playerColors(): readonly string[] {
  // Fighters 3 and 4 (brawl): grey and a dark red in mono looks, green and pink in colour.
  return LOOK.mono ? ['#d8202a', '#ece6d8', '#8a8478', '#7a1018'] : ['#d8a24a', '#6fa0ff', '#7ccf6a', '#e07ab8'];
}

export const LOOK: LookSettings = { ...LOOKS.game };   // the game page applies the player's preset

ShaderStore.ShadersStore['ps1DitherFragmentShader'] = `
  precision highp float;
  varying vec2 vUV;
  uniform sampler2D textureSampler;
  uniform vec2 screenSize;
  uniform float levels;
  uniform vec4 look;   // mono, keepRed, contrast, saturation
  float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
  float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
  void main() {
    vec4 s = texture2D(textureSampler, vUV);
    vec3 c = s.rgb;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    // Blood: strongly red pixels (red well above green and blue) keep their colour in the mono look.
    float red = look.y * smoothstep(0.22, 0.38, c.r - max(c.g, c.b)) * (1.0 - smoothstep(0.07, 0.16, abs(c.g - c.b)));   // deep red, not orange/skin
    // Pixels written with alpha 0 (keepColourMaterial: player marks) keep their colour in every look.
    float keep = 1.0 - step(0.5, s.a);
    red = max(red, keep);
    vec3 g = mix(vec3(l), c, look.w);
    g = mix(g, vec3(l), look.x * (1.0 - red));
    g = pow(max(g, 0.0), vec3(1.0 - 0.2 * look.x));   // B&W: lift the mid-tones (skin) before the contrast
    c = clamp((g - 0.5) * look.z + 0.5, 0.0, 1.0);
    float d = bayer4(vUV * screenSize) - 0.5;
    c = floor(c * levels + d + 0.5) / levels;
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
  }`;

ShaderStore.ShadersStore['keepColourVertexShader'] = `
  precision highp float;
  attribute vec3 position;
  uniform mat4 worldViewProjection;
  void main() { gl_Position = worldViewProjection * vec4(position, 1.0); }`;
ShaderStore.ShadersStore['keepColourFragmentShader'] = `
  precision highp float;
  uniform vec3 colour;
  uniform float dither;
  void main() {
    // Screen-door transparency: every other pixel in a checkerboard (chunky at PS1 resolution).
    if (dither > 0.5 && mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) < 1.0) discard;
    gl_FragColor = vec4(colour, 0.0);   // alpha 0 tells the ps1Dither pass to leave this pixel in colour
  }`;
/**
 * An unlit, opaque material whose colour survives the black-and-white looks (for player marks that must
 * match the HUD's colours). dither = a checkerboard screen door, so it reads as half see-through.
 */
export function keepColourMaterial(scene: Scene, name: string, hex: string, dither = false): ShaderMaterial {
  const m = new ShaderMaterial(name, scene, 'keepColour', { attributes: ['position'], uniforms: ['worldViewProjection', 'colour', 'dither'] });
  m.setColor3('colour', Color3.FromHexString(hex));
  m.setFloat('dither', dither ? 1 : 0);
  return m;
}

/** Sets up low-res rendering + dithering for a camera. Returns a function to re-apply settings. */
export function setupPs1(engine: AbstractEngine, camera: Camera): () => void {
  const canvas = engine.getRenderingCanvas()!;
  const dither = new PostProcess('ps1Dither', 'ps1Dither', ['screenSize', 'levels', 'look'], null, 1.0, camera,
    Texture.NEAREST_SAMPLINGMODE, engine);
  dither.onApply = (e) => {
    e.setFloat4('look', LOOK.mono, LOOK.keepRed, LOOK.contrast, LOOK.saturation);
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

