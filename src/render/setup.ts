import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Engine } from '@babylonjs/core/Engines/engine';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { Camera } from '@babylonjs/core';
import { PS1, crtOverlay, setupPs1 } from './ps1';

/** Engine, scene, lights and fog shared by every page. Call `attach(camera)` once a camera exists. */
export function createScene(canvas: HTMLCanvasElement, bg = '#17151a') {
  const engine = new Engine(canvas, false, { stencil: false, preserveDrawingBuffer: false }, false);
  const scene = new Scene(engine);
  const BG = Color3.FromHexString(bg);
  scene.clearColor = Color4.FromColor3(BG);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = BG;
  scene.fogStart = 8;
  scene.fogEnd = 22;

  const hemi = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
  hemi.diffuse = Color3.FromHexString('#c8c0b0');
  hemi.groundColor = Color3.FromHexString('#2a2430');
  hemi.intensity = 0.75;
  const sun = new DirectionalLight('sun', new Vector3(-0.5, -1, 0.6), scene);
  sun.intensity = 0.8;

  const crt = crtOverlay(document.body);
  let reapply = () => {};
  return {
    engine, scene, hemi, sun, crt,
    attach(camera: Camera) { reapply = setupPs1(engine, camera); },
    togglePs1(on = !PS1.enabled) { PS1.enabled = on; reapply(); },
    toggleCrt(on = crt.style.display === 'none') { crt.style.display = on ? '' : 'none'; },
  };
}
