"""
Split a turnaround sheet (views side by side on a white background) into one PNG per view,
by finding the white gaps between figures. Run headless:
  blender --background --factory-startup --python art/blender/split_turnaround.py -- in.png outDir name
"""
import os
import sys

import bpy
import numpy as np

src, out_dir, name = sys.argv[sys.argv.index('--') + 1:][:3]
out_dir = os.path.abspath(out_dir)   # Blender resolves relative paths against its own folder
img = bpy.data.images.load(os.path.abspath(src))
w, h = img.size
px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
ink = (px[:, :, :3].min(axis=2) < 0.9)            # non-white pixels
cols = ink.sum(axis=0)
filled = cols > h * 0.01
# Runs of filled columns = figures.
runs, start = [], None
for x, f in enumerate(filled):
    if f and start is None:
        start = x
    if not f and start is not None:
        if x - start > w * 0.08:
            runs.append((start, x))
        start = None
if start is not None:
    runs.append((start, w))
os.makedirs(out_dir, exist_ok=True)
labels = ['front', 'side', 'back', 'view4', 'view5']
for i, (x0, x1) in enumerate(runs):
    pad = 12
    x0, x1 = max(0, x0 - pad), min(w, x1 + pad)
    crop = px[:, x0:x1, :].copy()
    out = bpy.data.images.new(f'{name}-{i}', x1 - x0, h, alpha=False)
    out.pixels[:] = crop.ravel()
    path = os.path.join(out_dir, f'{name}-{labels[i]}.png')
    out.filepath_raw = path
    out.file_format = 'PNG'
    out.save()
    print(f'SPLIT {labels[i]}: x {x0}-{x1} -> {path}')
