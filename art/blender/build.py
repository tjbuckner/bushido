"""
Build character models headless:
  blender --background --factory-startup --python art/blender/build.py -- musashi [more ids...]
  npm run models            (builds everything)
Outputs public/models/<id>.glb. `axes` builds a tiny test model for checking orientation.
"""
import os
import sys

sys.path.append(os.path.dirname(__file__))
import lib  # noqa: E402
import characters  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'models')


def build_axes():
    """Three markers at game-space +x, +y, +z of a 'torso' part, to verify the axis conversion."""
    lib.reset_scene()
    atlas = lib.Atlas('axes_atlas', (1, 1, 1)).save()
    mat = lib.make_material('axes', atlas)
    p = lib.Part('torso')
    p.box((0.5, 0, 0), (0.1, 0.1, 0.1), lib.hexrgb('#ff0000'))
    p.box((0, 0.5, 0), (0.1, 0.1, 0.1), lib.hexrgb('#00ff00'))
    p.box((0, 0, 0.5), (0.1, 0.1, 0.1), lib.hexrgb('#0000ff'))
    p.box((0, -0.5, 0), (0.1, 0.1, 0.1), lib.hexrgb('#808080'))   # mid grey: checks colour space
    p.build(mat)
    lib.export_glb(os.path.join(OUT, 'axes-test.glb'))


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ids = args or list(characters.BUILDERS.keys())
    os.makedirs(OUT, exist_ok=True)
    for cid in ids:
        if cid == 'axes':
            build_axes()
        else:
            for costume, path in characters.build(cid, OUT):
                print(f'BUILT {cid} costume {costume} -> {os.path.relpath(path, ROOT)}')


main()
