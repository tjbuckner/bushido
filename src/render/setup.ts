import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Engine } from '@babylonjs/core/Engines/engine';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { Camera } from '@babylonjs/core';
import { PS1, setupPs1 } from './ps1';
import { CrtScreen } from './crt';

/** Contrast: fill (ambient) down, key (sun) up. Every stage's light levels are multiplied by these. */
// `model` is extra unlit fill on character models (their textures carry painted shading, so
// shadowed sides would otherwise go near black), like a fighting game's character light rig.
export const LIGHT = { fill: 0.75, key: 1.7, model: 0.5, face: 1.0 };   // model: fill on fighters (brighter than the set, so they read)

/** Engine, scene, lights and fog shared by every page. Call `attach(camera)` once a camera exists. */
export function createScene(canvas: HTMLCanvasElement, bg = '#17151a') {
  // high-performance: laptops with two GPUs use the dedicated one (the integrated one can't hold 60 fps on some).
  const engine = new Engine(canvas, false, { stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }, false);
  const scene = new Scene(engine);
  const BG = Color3.FromHexString(bg);
  scene.clearColor = Color4.FromColor3(BG);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = BG;
  scene.fogStart = 8;
  scene.fogEnd = 22;

  const hemi = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
  hemi.diffuse = Color3.FromHexString('#c8c0b0');
  hemi.groundColor = Color3.FromHexString('#1c1820');
  hemi.intensity = 0.75 * LIGHT.fill;
  // Key light from the front-left and above: hard, warm, like the PS1 fighters' character lighting.
  const sun = new DirectionalLight('sun', new Vector3(-0.45, -0.85, 0.55), scene);
  sun.diffuse = Color3.FromHexString('#fff2dc');
  sun.intensity = 0.8 * LIGHT.key;

  const crt = new CrtScreen(document.body);
  let reapply = () => {};
  return {
    engine, scene, hemi, sun, crt,
    attach(camera: Camera) { reapply = setupPs1(engine, camera); },
    togglePs1(on = !PS1.enabled) { PS1.enabled = on; reapply(); },
    toggleCrt(on = !crt.enabled) { crt.enabled = on; },
  };
}
