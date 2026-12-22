import '@babylonjs/loaders/glTF/2.0';                      // side effect: registers the .glb loader
import { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { BaseTexture, Mesh, Scene } from '@babylonjs/core';
import { ps1Material } from './ps1';
import { LIGHT } from './setup';

/**
 * Character models built in Blender (art/blender) and exported as .glb. Each mesh is named after
 * the bone it belongs to and authored in that bone's local space, so after loading we bake away
 * the glTF root transform and the mesh can be parented to the puppet's bone as-is.
 */

export interface ModelTemplate { parts: Map<string, Mesh>; material: StandardMaterial; headMaterial: StandardMaterial }

const cache = new Map<string, Promise<ModelTemplate>>();

export function loadModel(scene: Scene, url: string): Promise<ModelTemplate> {
  let p = cache.get(url);
  if (!p) {
    p = (async () => {
      const c = await LoadAssetContainerAsync(url, scene);
      c.addAllToScene();
      let atlas: BaseTexture | null = null;
      const parts = new Map<string, Mesh>();
      for (const m of c.meshes as Mesh[]) {
        if (!m.getTotalVertices()) continue;
        const name = m.name.replace(/_primitive\d+$/, '');
        const world = m.computeWorldMatrix(true).clone();
        m.setParent(null);
        m.position.setAll(0); m.scaling.setAll(1); m.rotationQuaternion = null; m.rotation.setAll(0);
        m.bakeTransformIntoVertices(world);                  // flips winding itself if needed
        // glTF vertex colours are linear; our palette (and StandardMaterial) are sRGB.
        const col = m.getVerticesData('color');
        if (col) {
          for (let i = 0; i < col.length; i++) if (i % 4 !== 3) col[i] = Math.pow(col[i]!, 1 / 2.2);
          m.setVerticesData('color', col);
        }
        const pbr = m.material as unknown as { albedoTexture?: BaseTexture } | null;
        atlas ??= pbr?.albedoTexture ?? null;
        m.setEnabled(false);
        parts.set(name, m);
      }
      for (const n of c.transformNodes) n.dispose();
      const mat = ps1Material(scene, `model-${url}`);
      mat.diffuseColor = Color3.White();
      // Double-sided: sleeves, cuffs and hems are open tubes; with back faces culled you could look
      // into an opening and straight out through the far side ("see-through arms").
      mat.backFaceCulling = false;
      mat.twoSidedLighting = true;
      mat.emissiveColor = new Color3(LIGHT.model, LIGHT.model, LIGHT.model);   // multiplied by the texture: a soft fill
      // Rim light: a pale glow on edges facing away from the camera, so the silhouette separates
      // from any background (vital in the black-and-white look, helps in colour too).
      mat.emissiveFresnelParameters = new FresnelParameters({ leftColor: new Color3(0.8, 0.8, 0.76), rightColor: Color3.Black(), power: 1.8, bias: 0 });
      // The atlas PNG sits beside the .glb. Loading it directly keeps it in plain sRGB (the copy
      // embedded in the glTF comes through the PBR pipeline's colour conversion and looks too dark).
      atlas?.dispose();
      mat.diffuseTexture = new Texture(url.replace(/\.glb$/, '.png'), scene, true, false, Texture.NEAREST_SAMPLINGMODE);
      // Projected paint carries the target painting's own shading; lit again in game it went too dark.
      mat.diffuseTexture.level = 1.18;
      // Vertex colours come as RGBA; without this Babylon treats the mesh as transparent (no depth
      // writes), and you see the inside of the body through itself.
      // The head gets its own, brighter fill: faces must read at every angle and in the B&W look.
      const headMat = mat.clone(`${mat.name}-head`);
      headMat.emissiveColor = new Color3(LIGHT.face, LIGHT.face, LIGHT.face);
      for (const [name, m] of parts) { m.material?.dispose(); m.material = name === 'head' ? headMat : mat; m.useVertexColors = true; m.hasVertexAlpha = false; }
      return { parts, material: mat, headMaterial: headMat };
    })();
    cache.set(url, p);
  }
  return p;
}

/** Already-loaded template, or undefined (Puppet uses this synchronously after a preload). */
const ready = new Map<string, ModelTemplate>();
export async function preloadModel(scene: Scene, url: string): Promise<ModelTemplate> {
  const t = await loadModel(scene, url);
  ready.set(url, t);
  return t;
}
export const loadedModel = (url: string) => ready.get(url);
