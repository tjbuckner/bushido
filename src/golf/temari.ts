/**
 * Temari balls (presentation only): the traditional thread-wrapped Japanese ball. Cream thread, a
 * chrysanthemum (kiku) of dark lines from pole to pole, and a ring of diamonds round the middle in the
 * player's colour (the same colour as their ring and the standings). The diamonds keep their colour in
 * the black-and-white looks, like the rings (ps1.ts keepColourMaterial: alpha-0 pixels skip the grade).
 * Other players' balls are dithered (every other pixel), so yours stands out. `roll` spins the ball by
 * how far it moved, so you can see it turn (and how fast).
 */
import type { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';

ShaderStore.ShadersStore['temariVertexShader'] = `
  precision highp float;
  attribute vec3 position; attribute vec3 normal; attribute vec2 uv;
  uniform mat4 world; uniform mat4 worldViewProjection;
  varying vec3 vN; varying vec2 vUV;
  void main() { vN = normalize(mat3(world) * normal); vUV = uv; gl_Position = worldViewProjection * vec4(position, 1.0); }`;
ShaderStore.ShadersStore['temariFragmentShader'] = `
  precision highp float;
  varying vec3 vN; varying vec2 vUV;
  uniform sampler2D pattern; uniform float dither;
  void main() {
    if (dither > 0.5 && mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) < 1.0) discard;
    vec4 t = texture2D(pattern, vUV);
    float light = 0.62 + 0.38 * max(dot(normalize(vN), normalize(vec3(-0.4, 0.85, -0.35))), 0.0);
    // The texture's alpha marks the player-colour thread: write alpha 0 there so the B&W grade leaves it in colour.
    gl_FragColor = vec4(t.rgb * light, t.a < 0.5 ? 0.0 : 1.0);
  }`;

const W = 64, H = 32;
const CREAM: [number, number, number] = [240, 234, 218], NAVY: [number, number, number] = [32, 36, 58];

/** The pattern as an equirectangular texture (u = longitude, v = latitude), alpha 0 = player colour. */
function pattern(hex: string): Uint8Array {
  const c = Color3.FromHexString(hex), col: [number, number, number] = [c.r * 255, c.g * 255, c.b * 255];
  const px = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x + 0.5) / W, v = (y + 0.5) / H, lat = (v - 0.5) * Math.PI;
    // Kiku: 8 lines from pole to pole, the same width all the way (narrower in u near the poles).
    const du = Math.abs(((u * 8 + 0.5) % 1) - 0.5) / 8, onLine = du * 2 * Math.PI * Math.cos(lat) < 0.055;
    // Diamonds round the middle, between the lines; a thin dark equator through them.
    const tri = Math.abs(((u * 8) % 1) - 0.5) * 2, diamond = Math.abs(lat) < 0.62 * tri;
    const equator = Math.abs(lat) < 0.04;
    let rgb = CREAM, a = 255;
    if (diamond) { rgb = col; a = 0; }
    if (onLine || equator || Math.abs(lat) > 1.42) { rgb = NAVY; a = 255; }   // and dark pole caps
    const i = (y * W + x) * 4;
    px[i] = rgb[0]; px[i + 1] = rgb[1]; px[i + 2] = rgb[2]; px[i + 3] = a;
  }
  return px;
}

export function temariMaterial(scene: Scene, name: string, hex: string, dither = false): ShaderMaterial {
  const m = new ShaderMaterial(name, scene, 'temari', {
    attributes: ['position', 'normal', 'uv'], uniforms: ['world', 'worldViewProjection', 'dither'], samplers: ['pattern'], needAlphaBlending: false,
  });
  setTemariColour(m, hex);
  m.setFloat('dither', dither ? 1 : 0);
  return m;
}

/** Repaint the ball in a player's colour (online colours are only known once the party is up). */
export function setTemariColour(m: ShaderMaterial, hex: string): void {
  const old = (m as ShaderMaterial & { _temari?: RawTexture })._temari;
  if ((m as ShaderMaterial & { _hex?: string })._hex === hex) return;
  old?.dispose();
  const t = RawTexture.CreateRGBATexture(pattern(hex), W, H, m.getScene(), false, false, Texture.NEAREST_SAMPLINGMODE);
  t.wrapU = Texture.WRAP_ADDRESSMODE;
  m.setTexture('pattern', t);
  Object.assign(m, { _temari: t, _hex: hex });
}

const last = new WeakMap<Mesh, { x: number; z: number }>();
/** Spin the ball by how far it has moved on the ground since the last call (jumps, e.g. a new hole or a water drop, don't spin it). */
export function roll(mesh: Mesh, r: number): void {
  const p = mesh.position, prev = last.get(mesh);
  last.set(mesh, { x: p.x, z: p.z });
  if (!prev) return;
  const dx = p.x - prev.x, dz = p.z - prev.z, d = Math.sqrt(dx * dx + dz * dz);
  if (d < 1e-5 || d > 0.5) return;
  mesh.rotationQuaternion ??= Quaternion.Identity();
  // Rolling toward (dx, dz) turns the ball about the horizontal axis across that direction.
  Quaternion.RotationAxis(new Vector3(dz / d, 0, -dx / d), d / r).multiplyToRef(mesh.rotationQuaternion, mesh.rotationQuaternion);
}
