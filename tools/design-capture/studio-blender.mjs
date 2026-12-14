// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Blender for Kinetic Scenes: an AI agent writes Blender Python (bpy), and the kit runs it in Blender in the background
// (no window, no add-on, nothing to start) and brings the result into a scene:
//   - blenderModel: whatever the script builds becomes a glTF model (GLB) for a 3D layer. The objects are centred and
//     sized to a 2-unit cube, modifiers applied, textures packed, and four views are rendered so the agent can look.
//   - blenderRender: an animated shot (simulations, particles, smoke, a camera flight… anything glTF can't carry) is
//     rendered with a transparent background to a WebM for a footage layer, with a few frames to look at.
// Simple objects built from boxes, spheres and rings are quicker with studio-object3d.mjs; this is for everything else.
// For hands-on work in a live Blender window, the official Blender connector (Claude Desktop / Claude Code) is the tool.

import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const FFMPEG = () => process.env.FFMPEG || 'ffmpeg';
const r2 = (x) => Math.round(x * 100) / 100;

/** Where Blender is: BLENDER, then the usual install places (newest first), then `blender` on the PATH. */
export function findBlender() {
  if (process.env.BLENDER && existsSync(process.env.BLENDER)) return process.env.BLENDER;
  const roots = process.platform === 'win32'
    ? [join(process.env.ProgramFiles || 'C:/Program Files', 'Blender Foundation')]
    : process.platform === 'darwin' ? ['/Applications'] : ['/opt', '/usr/local'];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    // Newest first, but a 4.x before a 5.x: Blender 5's Eevee renders about three times slower in the background
    // (measured 2026-11-25 on a GTX 1660 Ti: 3.5 s a frame against 1.3 s on 4.2). BLENDER picks one by hand.
    const major = (d) => Number((/(\d+)\.\d+/.exec(d) || [])[1]) || 0;
    const dirs = readdirSync(root).filter((d) => /blender/i.test(d))
      .sort((a, b) => (major(a) === 4 ? 0 : 1) - (major(b) === 4 ? 0 : 1) || b.localeCompare(a, undefined, { numeric: true }));
    for (const d of dirs) {
      const exe = process.platform === 'win32' ? join(root, d, 'blender.exe') : process.platform === 'darwin' ? join(root, d, 'Contents/MacOS/Blender') : join(root, d, 'blender');
      if (existsSync(exe)) return exe;
    }
  }
  return 'blender';
}

function run(cmd, args, { timeout = 600000 } = {}) {
  return new Promise((ok, bad) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    // UPW_BLENDER_LOG=<file>: also write Blender's own output there as it runs (for finding out why a run stalls).
    const logTo = process.env.UPW_BLENDER_LOG;
    const keep = (d) => { out = (out + d).slice(-400000); if (logTo) { try { appendFileSync(logTo, d); } catch { /* the log is optional */ } } };
    p.stdout.on('data', keep);
    p.stderr.on('data', keep);
    const timer = setTimeout(() => { p.kill(); bad(new Error(`${basename(cmd)} took longer than ${timeout / 1000} s`)); }, timeout);
    p.on('error', (e) => { clearTimeout(timer); bad(e.code === 'ENOENT' ? new Error('Blender was not found. Install Blender 4.2 or later (blender.org), or set BLENDER to its path.') : e); });
    p.on('exit', (c) => { clearTimeout(timer); ok({ code: c, out }); });
  });
}

/** The Python that wraps the agent's script: a clean scene, the script, then the kit's own steps. */
function wrapper({ script, after, clear = true }) {
  return `
import bpy, math, json, sys, traceback, mathutils
${clear ? 'for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)' : '# An opened .blend file: its objects stay.'}
REPORT = {}
# Eevee's name: BLENDER_EEVEE_NEXT in Blender 4.2 to 4.x, BLENDER_EEVEE again from 5.0.
EEVEE = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in {e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items} else 'BLENDER_EEVEE'
def hex_color(h, alpha=1.0):
    """A web colour ('#00B295') as Blender's linear RGBA, so brand colours come out as given."""
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c) + (alpha,)
try:
    exec(compile(${JSON.stringify(script)}, 'agent-script.py', 'exec'), globals())
except Exception:
    print('UPW_SCRIPT_ERROR ' + json.dumps(traceback.format_exc()[-3000:]))
    sys.exit(3)

def bounds(objs):
    lo = [1e9] * 3; hi = [-1e9] * 3
    dg = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        if o.type not in ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT'): continue
        ev = o.evaluated_get(dg)
        for c in ev.bound_box:
            w = ev.matrix_world @ mathutils.Vector(c)
            for i in range(3): lo[i] = min(lo[i], w[i]); hi[i] = max(hi[i], w[i])
    return lo, hi

def add_light_rig(target_size):
    if any(o.type == 'LIGHT' for o in bpy.data.objects): return
    for name, loc, energy in (('Key', (3, -3, 4), 500), ('Fill', (-4, -2, 2), 150), ('Rim', (0, 4, 3), 350)):
        d = bpy.data.lights.new(name, 'AREA'); d.energy = energy * target_size; d.size = 3
        o = bpy.data.objects.new(name, d); o.location = loc; bpy.context.collection.objects.link(o)
        o.rotation_euler = (mathutils.Vector((0, 0, 0)) - mathutils.Vector(loc)).to_track_quat('-Z', 'Y').to_euler()

def web_glass():
    # Glass made with transmission renders as a white disc in Eevee without its ray-traced refraction, and Model
    # Viewer shows glass see-through rather than refracting: render it the same way, a faint see-through layer.
    for m in bpy.data.materials:
        if not m.use_nodes: continue
        for n in m.node_tree.nodes:
            if n.bl_idname != 'ShaderNodeBsdfPrincipled': continue
            t = n.inputs.get('Transmission Weight') or n.inputs.get('Transmission')
            if t is None or t.is_linked or t.default_value < 0.3: continue
            t.default_value = 0
            n.inputs['Alpha'].default_value = 0.16
            n.inputs['Roughness'].default_value = max(0.03, n.inputs['Roughness'].default_value)
            if hasattr(m, 'surface_render_method'): m.surface_render_method = 'BLENDED'
            else: m.blend_method = 'BLEND'

${after}
`;
}

const MODEL_AFTER = (glb, previewDir) => `
objs = [o for o in bpy.data.objects if o.type in ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT', 'EMPTY')]
meshes = [o for o in objs if o.type != 'EMPTY']
if not meshes:
    print('UPW_SCRIPT_ERROR ' + json.dumps('The script made no mesh objects.')); sys.exit(3)
lo, hi = bounds(meshes)
size = max(hi[i] - lo[i] for i in range(3)) or 1
center = [(lo[i] + hi[i]) / 2 for i in range(3)]
root = bpy.data.objects.new('Model', None); bpy.context.collection.objects.link(root)
for o in objs:
    if o.parent is None and o is not root: o.parent = root
root.location = (-center[0] * 2 / size, -center[1] * 2 / size, -center[2] * 2 / size)
root.scale = (2 / size,) * 3
bpy.context.view_layer.update()
tris = 0
dg = bpy.context.evaluated_depsgraph_get()
for o in meshes:
    if o.type == 'MESH':
        m = o.evaluated_get(dg).to_mesh(); m.calc_loop_triangles(); tris += len(m.loop_triangles); o.evaluated_get(dg).to_mesh_clear()
bpy.ops.export_scene.gltf(filepath=${JSON.stringify(glb)}, export_format='GLB', use_selection=False, export_apply=True, export_yup=True, export_cameras=False, export_lights=False, export_animations=True)
print('UPW_STATS ' + json.dumps({'tris': tris, 'objects': len(meshes), 'materials': len({s.material.name for o in meshes for s in o.material_slots if s.material})}))
# Model checks: what reads wrong on the web even when the four views look fine.
import bmesh
qa = []
PROC = {'ShaderNodeTexNoise', 'ShaderNodeTexVoronoi', 'ShaderNodeTexWave', 'ShaderNodeTexMagic', 'ShaderNodeTexGradient',
        'ShaderNodeTexBrick', 'ShaderNodeTexChecker', 'ShaderNodeTexMusgrave', 'ShaderNodeValToRGB', 'ShaderNodeBevel', 'ShaderNodeAmbientOcclusion'}
proc_mats, bare, bevelled, smooth_faces, all_faces = set(), [], False, 0, 0
for o in meshes:
    if o.type != 'MESH':
        continue
    if any(md.type in ('BEVEL', 'SUBSURF') for md in o.modifiers):
        bevelled = True
    if not any(s.material for s in o.material_slots):
        bare.append(o.name)
    for s in o.material_slots:
        if s.material and s.material.use_nodes and any(n.bl_idname in PROC for n in s.material.node_tree.nodes):
            proc_mats.add(s.material.name)
    me = o.evaluated_get(dg).to_mesh()
    bm = bmesh.new(); bm.from_mesh(me)
    # Imported files (glTF above all) split vertices along seams: weld them on this copy so seams don't count as holes.
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    all_faces += len(bm.faces); smooth_faces += sum(1 for f in bm.faces if f.smooth)
    open_e = sum(1 for e in bm.edges if e.is_boundary)
    loose = sum(1 for v in bm.verts if not v.link_edges)
    tiny = sum(1 for f in bm.faces if f.calc_area() < 1e-12)
    n_edges = len(bm.edges)
    closed = n_edges > 0 and open_e == 0 and all(e.is_manifold for e in bm.edges)
    vol = bm.calc_volume(signed=True) if closed else 0
    bm.free(); o.evaluated_get(dg).to_mesh_clear()
    # A flat part (a plane, a label) is open on purpose; a part with depth and open edges has a hole, and on the web
    # faces are one-sided, so its inside is invisible through it.
    if open_e and min(o.dimensions) > 1e-6:
        qa.append(f'"{o.name}" has {open_e} open edges (a hole): on the web its inside is invisible through the hole. Close it, or give a thin sheet a Solidify modifier.')
    if closed and vol < 0:
        qa.append(f'"{o.name}" is inside out (its normals point inwards): it renders dark or see-through. Recalculate the normals outside (bmesh.ops.recalc_face_normals).')
    if loose:
        qa.append(f'"{o.name}" has {loose} loose vertices: remove them (merge by distance, delete loose).')
    if tiny:
        qa.append(f'"{o.name}" has {tiny} faces with no area: merge by distance 0.0001.')
if bare:
    qa.append('No material on ' + ', '.join(f'"{n}"' for n in bare[:6]) + ': it shows plain white. Give every part a Principled BSDF material.')
if proc_mats:
    qa.append('Procedural texture nodes in ' + ', '.join(f'"{n}"' for n in sorted(proc_mats)[:6]) + " won't reach the GLB (the web gets the plain Principled values). Use flat colours per part, vertex colours, or an image texture instead.")
if not bevelled and tris < 60000 and not REPORT.get('imported'):
    qa.append('Note: no Bevel modifier on any part. Hard edges with no bevel catch no light and read as computer-made: a Bevel (about 1% of the size, 2-3 segments, limit by angle) on the hard parts helps.')
if all_faces and smooth_faces == 0:
    qa.append('Note: every face is flat-shaded. Curved parts look faceted: shade them smooth (shade_smooth, or smooth by angle at 30-40 degrees for hard surfaces) unless a low-poly look is wanted.')
print('UPW_QA ' + json.dumps(qa))
# Four views for the agent to look at.
add_light_rig(1)
sc = bpy.context.scene
sc.render.engine = EEVEE
sc.render.resolution_x = sc.render.resolution_y = 512
sc.render.film_transparent = True
sc.view_settings.view_transform = 'Standard'
sc.render.image_settings.file_format = 'PNG'
sc.render.image_settings.color_mode = 'RGBA'
w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = 0.6
cam_d = bpy.data.cameras.new('Cam'); cam_d.lens = 50; cam = bpy.data.objects.new('Cam', cam_d); bpy.context.collection.objects.link(cam); sc.camera = cam
for i, (name, az, el) in enumerate((('front', 0, 12), ('three-quarter', 40, 22), ('side', 90, 10), ('above', 200, 48))):
    r = 4.3; a = math.radians(az); e = math.radians(el)
    cam.location = (r * math.sin(a) * math.cos(e), -r * math.cos(a) * math.cos(e), r * math.sin(e))
    cam.rotation_euler = (mathutils.Vector((0, 0, 0)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = ${JSON.stringify(previewDir.replace(/\\/g, '/'))} + '/view-' + str(i) + '-' + name + '.png'
    bpy.ops.render.render(write_still=True)
print('UPW_DONE')
`;

const RENDER_AFTER = ({ frames, fps, width, height, dir }) => `
sc = bpy.context.scene
sc.render.fps = ${fps}
if sc.frame_end <= sc.frame_start or REPORT.get('keep_frames') is None:
    sc.frame_start = 1; sc.frame_end = ${frames}
sc.render.engine = EEVEE
sc.render.resolution_x = ${width}; sc.render.resolution_y = ${height}; sc.render.resolution_percentage = 100
sc.render.film_transparent = True
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
if sc.camera is None:
    meshes = [o for o in bpy.data.objects if o.type in ('MESH', 'CURVE', 'FONT', 'META')]
    lo, hi = bounds(meshes) if meshes else ([-1] * 3, [1] * 3)
    size = max(hi[i] - lo[i] for i in range(3)) or 2
    c = mathutils.Vector([(lo[i] + hi[i]) / 2 for i in range(3)])
    cd = bpy.data.cameras.new('Cam'); cam = bpy.data.objects.new('Cam', cd); bpy.context.collection.objects.link(cam); sc.camera = cam
    cam.location = c + mathutils.Vector((0, -size * 2.2, size * 0.6))
    cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
if sc.world is None:
    w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = 0.3
add_light_rig(1)
sc.view_settings.view_transform = 'Standard'  # brand colours come out as given, not desaturated
sc.render.filepath = ${JSON.stringify(dir.replace(/\\/g, '/'))} + '/f'
bpy.ops.render.render(animation=True)
print('UPW_DONE')
`;

async function runBlender(py, timeout, blend = null) {
  const file = join(tmpdir(), `upw-blender-${Date.now()}-${Math.random().toString(36).slice(2)}.py`);
  writeFileSync(file, py);
  try {
    const r = await run(findBlender(), ['-b', '--factory-startup', ...(blend ? [blend] : []), '--python-exit-code', '4', '--python', file], { timeout });
    const err = r.out.match(/UPW_SCRIPT_ERROR (.+)/);
    if (err) throw new Error(`The Blender script failed:\n${JSON.parse(err[1])}`);
    if (!/UPW_DONE/.test(r.out)) throw new Error(`Blender stopped early:\n${r.out.split('\n').filter((l) => /Error|error|Traceback/.test(l)).slice(-8).join('\n') || r.out.slice(-1200)}`);
    return r.out;
  } finally {
    rmSync(file, { force: true });
  }
}

/** Tiles PNG frames (same size) into one contact sheet, 2 columns, each 480 px wide on a neutral grey. */
async function sheet(files, out, w, h) {
  if (!files.length) return null;
  const tw = 480, th = Math.max(2, Math.round((tw * h) / w / 2) * 2);
  const parts = files.map((_, i) => `color=c=0x3a3f47:s=${tw}x${th}[c${i}];[${i}:v]scale=${tw}:${th}[s${i}];[c${i}][s${i}]overlay=format=auto,format=rgb24[t${i}]`);
  const pos = files.map((_, i) => `${(i % 2) * tw}_${Math.floor(i / 2) * th}`).join('|');
  const tail = files.length === 1 ? '[t0]null[o]' : `${files.map((_, i) => `[t${i}]`).join('')}xstack=inputs=${files.length}:layout=${pos}:fill=0x3a3f47[o]`;
  await run(FFMPEG(), ['-y', '-v', 'error', ...files.flatMap((f) => ['-i', f]), '-filter_complex', `${parts.join(';')};${tail}`, '-map', '[o]', '-frames:v', '1', out]);
  return out;
}

/** Saves a file into a workspace project's media/ when a project is given; returns the path a scene should use. */
async function intoProject(file, project) {
  if (!project) return resolve(file);
  const ws = await import('./studio-workspace.mjs');
  const id = ws.projectId(project);
  // A new project starts empty; the agent then adds the layer to its scene.json.
  try { ws.projectDir(id); } catch { ws.createProject(project, { format: 'unysonplus-scene', version: 1, title: project, duration: 6, stage: { breakpoints: [{ id: 'desktop', label: 'Desktop', minWidth: 0, aspect: [16, 9] }], background: '#0d1117' }, playback: { trigger: 'load', loop: false }, layers: [] }); }
  return ws.addMedia(id, basename(file), readFileSync(file));
}

/**
 * Builds a 3D model in Blender from an agent's bpy script. Returns the GLB path, a ready 3D layer, stats and a preview
 * sheet (four views). Options: out (the .glb), project (a workspace project to put it in), name, timeout (ms).
 */
export async function blenderModel({ script, out, project = null, name = 'Blender model', timeout = 300000, blend = null }) {
  if (!script || typeof script !== 'string') throw new Error('Give the Blender Python (bpy) that builds the object.');
  const glb = resolve(out || join(tmpdir(), `blender-model-${Date.now()}.glb`));
  mkdirSync(join(glb, '..'), { recursive: true });
  const prev = join(tmpdir(), `upw-bl-prev-${Date.now()}`);
  mkdirSync(prev, { recursive: true });
  const log = await runBlender(wrapper({ script, after: MODEL_AFTER(glb.replace(/\\/g, '/'), prev), clear: !blend }), timeout, blend);
  const stats = JSON.parse((log.match(/UPW_STATS (.+)/) || [, '{}'])[1]);
  stats.bytes = statSync(glb).size;
  const views = readdirSync(prev).filter((f) => f.endsWith('.png')).sort().map((f) => join(prev, f));
  const preview = await sheet(views, glb.replace(/\.glb$/i, '') + '.preview.png', 512, 512);
  rmSync(prev, { recursive: true, force: true });
  const warnings = [];
  if (stats.tris > 150000) warnings.push(`${stats.tris.toLocaleString()} triangles is heavy for a web page: aim for under 100,000 (a Decimate modifier in the script).`);
  if (stats.bytes > 6e6) warnings.push(`The file is ${(stats.bytes / 1e6).toFixed(1)} MB: large for a web page. Smaller textures (1024 px) or fewer triangles help.`);
  // The model checks (holes, inside-out parts, missing materials, procedural textures the GLB drops, no bevels…).
  try { warnings.push(...JSON.parse((log.match(/UPW_QA (.+)/) || [, '[]'])[1])); } catch { /* an older Blender printed nothing usable */ }
  const src = await intoProject(glb, project);
  const layer = { id: `blender-${Date.now().toString(36)}`, name, type: 'model', model: { kind: 'gltf', src }, box: { x: 50, y: 50, w: 40, h: 60 }, pose: { rx: -8, ry: 25, rz: 0, scale: 1 }, light: 1.1, alt: name, clips: [] };
  return { glb, src, layer, stats, warnings, preview };
}

/**
 * A path-traced still of a 3D layer: the GLB rendered in Cycles at exactly the pose and camera the player draws it with
 * (same normalising, resting pose, 3D state, 22° lens and fitting distance), on a transparent film the size of the
 * layer's 3D canvas (its box plus 35% bleed on each side), so the picture lines up with the live layer.
 * state: the player's State3D at the moment; pose: the layer's resting pose; canvas: { w, h } in pixels; light: the
 * layer's light (1 = normal); samples: Cycles samples (denoised).
 */
export async function blenderStill({ glb, state = {}, pose = {}, canvas, light = 1, samples = 48, out, timeout = 300000 }) {
  if (!glb || !existsSync(glb)) throw new Error(`No model at ${glb}.`);
  if (!canvas || !(canvas.w > 0) || !(canvas.h > 0)) throw new Error('Give the canvas size in pixels ({ w, h }).');
  const png = resolve(out || join(tmpdir(), `blender-still-${Date.now()}.png`));
  mkdirSync(join(png, '..'), { recursive: true });
  const P = { glb: resolve(glb).replace(/\\/g, '/'), png: png.replace(/\\/g, '/'), state, pose, w: Math.round(canvas.w), h: Math.round(canvas.h), light, samples: Math.max(8, Math.min(1024, samples | 0)) };
  const script = `
P = json.loads(${JSON.stringify(JSON.stringify(P))})
from mathutils import Matrix, Vector, Euler
bpy.ops.import_scene.gltf(filepath=P['glb'])
for o in list(bpy.data.objects):
    if o.type in ('CAMERA', 'LIGHT'): bpy.data.objects.remove(o, do_unlink=True)
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
if not meshes: raise RuntimeError('The model has no meshes.')
D = math.pi / 180
# three.js is y-up, Blender z-up: the glTF importer maps (x, y, z) to (x, -z, y). C does the same for transforms.
C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))); Ci = C.inverted()
def box(M):
    # three's Box3.setFromObject: each mesh's own bounding box, its 8 corners moved by the full transform.
    lo = [1e9] * 3; hi = [-1e9] * 3
    for o in meshes:
        for c in o.bound_box:
            w = M @ o.matrix_world @ Vector(c)
            for i in range(3): lo[i] = min(lo[i], w[i]); hi[i] = max(hi[i], w[i])
    return Vector(lo), Vector(hi)
def yxz(rx, ry, rz):
    # three's Euler order 'YXZ': R = Ry Rx Rz.
    return (Matrix.Rotation(ry * D, 4, 'Y') @ Matrix.Rotation(rx * D, 4, 'X') @ Matrix.Rotation(rz * D, 4, 'Z'))
lo, hi = box(Matrix.Identity(4))
size = max(hi[i] - lo[i] for i in range(3)) or 1
centre = (lo + hi) / 2
W = Matrix.Scale(1 / size, 4) @ Matrix.Translation(-centre)               # normalised: largest side 1, centred (Blender axes)
pose = P['pose']; st = P['state']
POSED = yxz(pose.get('rx', 0), pose.get('ry', 0), pose.get('rz', 0)) @ Matrix.Scale(pose.get('scale', 1), 4)
PIVOT = Matrix.Translation((st.get('px', 0), st.get('py', 0), 0)) @ yxz(st.get('rx', 0), st.get('ry', 0), st.get('rz', 0)) @ Matrix.Scale(max(0.0001, st.get('s', 1)), 4)
# Half extents in the resting pose (three's axes), for the camera's fitting distance.
plo, phi = box(C @ POSED @ Ci @ W)
hb = (phi - plo) / 2
half = (hb.x, hb.z, hb.y)
M = C @ PIVOT @ POSED @ Ci @ W
root = bpy.data.objects.new('Still', None); bpy.context.collection.objects.link(root)
for o in list(bpy.data.objects):
    if o.parent is None and o is not root:
        o.parent = root; o.matrix_parent_inverse = Matrix.Identity(4)
root.matrix_world = M
# The player's camera: a 22° vertical lens, at the distance that fits the resting object in 80% of the box.
FOV = 22; BLEED = 0.35; aspect = P['w'] / P['h']
v = FOV / 2 * D; hv = math.atan(math.tan(v) * aspect); k = 1 + 2 * BLEED
fit = max(half[1] * k / math.tan(v), half[0] * k / math.tan(hv)) * 1.25 + half[2]
d = fit * max(0.05, st.get('dolly', 1)); o_ = st.get('orbit', 0) * D; t_ = st.get('tilt', 0) * D
cam_t = Vector((math.sin(o_) * math.cos(t_) * d, math.sin(t_) * d, math.cos(o_) * math.cos(t_) * d))
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')); bpy.context.collection.objects.link(cam)
cam.location = (C @ cam_t.to_4d()).to_3d()
cam.rotation_euler = (-cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.sensor_fit = 'VERTICAL'; cam.data.angle_y = FOV * D; cam.data.clip_start = 0.01; cam.data.clip_end = 100
sc = bpy.context.scene; sc.camera = cam
`;
  const after = `
# Light like the player's studio (a soft room, a key light up and to the right), only path-traced.
L = P['light']
world = bpy.data.worlds.new('Room'); sc.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (0.8, 0.8, 0.82, 1); bg.inputs['Strength'].default_value = 0.4 * L
def area(name, loc, energy, size):
    ld = bpy.data.lights.new(name, 'AREA'); ld.energy = energy * L; ld.size = size
    ob = bpy.data.objects.new(name, ld); bpy.context.collection.objects.link(ob)
    ob.location = (C @ Vector(loc).to_4d()).to_3d(); ob.rotation_euler = (-ob.location).to_track_quat('-Z', 'Y').to_euler()
area('Key', (2, 3, 4), 190, 3)
area('Fill', (-4, 1, 3), 55, 4)
area('Rim', (0, 2, -4), 70, 3)
sc.render.engine = 'CYCLES'
sc.cycles.samples = P['samples']; sc.cycles.use_denoising = True
# A time limit, so a still always arrives: when the graphics card is busy (a browser drawing live 3D on a small card)
# Blender falls back to the processor, where the samples would take minutes; it stops at the limit and denoises.
sc.cycles.time_limit = P.get('limit', 45); sc.cycles.use_adaptive_sampling = True
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
        try:
            prefs.compute_device_type = kind; prefs.get_devices()
        except Exception:
            continue
        if any(dv.type == kind for dv in prefs.devices):
            for dv in prefs.devices: dv.use = dv.type == kind
            sc.cycles.device = 'GPU'
            print('UPW_DEVICE ' + kind)
            break
except Exception:
    pass
sc.render.film_transparent = True
sc.view_settings.view_transform = 'Standard'
sc.render.resolution_x = P['w']; sc.render.resolution_y = P['h']; sc.render.resolution_percentage = 100
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
sc.render.filepath = P['png']
bpy.ops.render.render(write_still=True)
print('UPW_DONE')
`;
  const t0 = Date.now();
  const log = await runBlender(wrapper({ script, after }), timeout);
  const device = (log.match(/UPW_DEVICE (\w+)/) || [, 'CPU'])[1];
  return { png, seconds: Math.round((Date.now() - t0) / 100) / 10, device, width: P.w, height: P.h };
}

const IMPORTERS = {
  '.glb': 'bpy.ops.import_scene.gltf(filepath=F)', '.gltf': 'bpy.ops.import_scene.gltf(filepath=F)',
  '.fbx': 'bpy.ops.import_scene.fbx(filepath=F)', '.obj': 'bpy.ops.wm.obj_import(filepath=F)',
  '.stl': 'bpy.ops.wm.stl_import(filepath=F)', '.ply': 'bpy.ops.wm.ply_import(filepath=F)',
  '.usd': 'bpy.ops.wm.usd_import(filepath=F)', '.usdz': 'bpy.ops.wm.usd_import(filepath=F)', '.usdc': 'bpy.ops.wm.usd_import(filepath=F)',
};

/**
 * Brings a model made elsewhere into a scene through the same pipeline as blenderModel: a .blend saved from a live
 * Blender session (Blender's own MCP connector, or by hand), or a GLB, FBX, OBJ, STL, PLY or USD file. It is centred
 * and sized, checked, exported as a web GLB with four views, and returned as a 3D layer. objects: keep only these
 * object names (their children come along). Objects hidden from render, cameras and lights are left out.
 */
export async function blenderImport({ file, objects = null, out, project = null, name, timeout = 300000 }) {
  if (!file || !existsSync(file)) throw new Error(`No file at ${file}.`);
  const ext = extname(file).toLowerCase();
  const isBlend = ext === '.blend';
  if (!isBlend && !IMPORTERS[ext]) throw new Error(`Can't import ${ext} files: use .blend, .glb, .gltf, .fbx, .obj, .stl, .ply or .usd (usdz, usdc).`);
  const keep = Array.isArray(objects) && objects.length ? objects : null;
  const script = `
F = ${JSON.stringify(resolve(file).replace(/\\/g, '/'))}
${isBlend ? '' : IMPORTERS[ext]}
KEEP = ${keep ? JSON.stringify(keep) : 'None'}
REPORT['imported'] = True
def wanted(o):
    if KEEP is None: return True
    while o is not None:
        if o.name in KEEP: return True
        o = o.parent
    return False
# Only what the scene would render: not other scenes, not objects hidden from render, not cameras or lights.
scene_objs = set(bpy.context.scene.objects)
for o in list(bpy.data.objects):
    if o not in scene_objs or o.hide_render or o.type in ('CAMERA', 'LIGHT', 'LIGHT_PROBE', 'SPEAKER') or not wanted(o):
        bpy.data.objects.remove(o, do_unlink=True)
if KEEP and not any(o.type == 'MESH' for o in bpy.data.objects):
    raise RuntimeError('None of these objects is in the file: ' + ', '.join(KEEP))
`;
  return blenderModel({ script, out, project, name: name || basename(file).replace(/\.[^.]+$/, ''), timeout, blend: isBlend ? resolve(file) : null });
}

/**
 * Renders an animated Blender shot to a transparent WebM for a footage layer. The script builds the shot (objects,
 * animation, and a camera if it wants one; otherwise the kit frames everything). Options: seconds, fps, width, height,
 * out (the .webm), project, name, timeout (ms).
 */
export async function blenderRender({ script, out, seconds = 4, fps = 30, width = 1080, height = 1080, project = null, name = 'Blender shot', timeout = 1200000 }) {
  if (!script || typeof script !== 'string') throw new Error('Give the Blender Python (bpy) that builds the animated shot.');
  const webm = resolve(out || join(tmpdir(), `blender-shot-${Date.now()}.webm`));
  mkdirSync(join(webm, '..'), { recursive: true });
  const dir = join(tmpdir(), `upw-bl-frames-${Date.now()}`);
  mkdirSync(dir, { recursive: true });
  const frames = Math.max(1, Math.round(seconds * fps));
  try {
    await runBlender(wrapper({ script, after: RENDER_AFTER({ frames, fps, width: Math.round(width), height: Math.round(height), dir }) }), timeout);
    const pngs = readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
    if (!pngs.length) throw new Error('Blender rendered no frames.');
    await run(FFMPEG(), ['-y', '-v', 'error', '-framerate', String(fps), '-i', join(dir, 'f%04d.png'), '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '30', '-row-mt', '1', webm]);
    const picks = [0, Math.floor(pngs.length / 3), Math.floor((2 * pngs.length) / 3), pngs.length - 1].filter((v, i, a) => a.indexOf(v) === i).map((i) => join(dir, pngs[i]));
    const preview = await sheet(picks, webm.replace(/\.webm$/i, '') + '.preview.png', width, height);
    const src = await intoProject(webm, project);
    const layer = { id: `blender-${Date.now().toString(36)}`, name, type: 'video', src, fit: 'contain', box: { x: 50, y: 50, w: 60, ratio: width / height }, alt: name, clips: [] };
    return { webm, src, layer, frames: pngs.length, seconds: r2(pngs.length / fps), preview };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Importing a file as a script: only what its scene would render (no cameras, lights or hidden objects). */
function importScript(file) {
  const ext = extname(file).toLowerCase();
  if (ext !== '.blend' && !IMPORTERS[ext]) throw new Error(`Can't use ${ext} files: use .py, .blend, .glb, .gltf, .fbx, .obj, .stl, .ply or .usd (usdz, usdc).`);
  return `
F = ${JSON.stringify(resolve(file).replace(/\\/g, '/'))}
${ext === '.blend' ? '' : IMPORTERS[ext]}
scene_objs = set(bpy.context.scene.objects)
for o in list(bpy.data.objects):
    if o not in scene_objs or o.hide_render or o.type in ('CAMERA', 'LIGHT', 'LIGHT_PROBE', 'SPEAKER'):
        bpy.data.objects.remove(o, do_unlink=True)
`;
}

const FRAMES_AFTER = (P) => `
P = json.loads(${JSON.stringify(JSON.stringify(P))})
sc = bpy.context.scene
objs = [o for o in bpy.data.objects if o.type in ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT', 'EMPTY', 'ARMATURE')]
meshes = [o for o in objs if o.type in ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT') and not o.hide_render]
if not meshes:
    print('UPW_SCRIPT_ERROR ' + json.dumps('There is no object to render.')); sys.exit(3)
sc.render.engine = EEVEE
sc.render.resolution_x = P['w']; sc.render.resolution_y = P['h']; sc.render.resolution_percentage = 100
sc.render.film_transparent = True
sc.view_settings.view_transform = 'Standard'
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
if sc.world is None:
    wd = bpy.data.worlds.new('W'); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes['Background'].inputs[1].default_value = 0.5
bpy.context.view_layer.update()
if P['spin']:
    # A turntable: the object turns about its own middle under a camera and lights that stay still, sized so that it
    # never leaves the picture on the way round.
    lo, hi = bounds(meshes)
    mid = mathutils.Vector([(lo[i] + hi[i]) / 2 for i in range(3)])
    size = max(hi[i] - lo[i] for i in range(3)) or 1
    root = bpy.data.objects.new('Turntable', None); bpy.context.collection.objects.link(root)
    for o in objs:
        if o.parent is None and o is not root: o.parent = root
    root.scale = (2 / size,) * 3
    base = mathutils.Vector([-c * 2 / size for c in mid])
    root.location = base
    bpy.context.view_layer.update()
    pts = []
    dg = bpy.context.evaluated_depsgraph_get()
    for o in meshes:
        ev = o.evaluated_get(dg)
        pts += [ev.matrix_world @ mathutils.Vector(c) for c in ev.bound_box]
    rad = max(math.hypot(p.x, p.y) for p in pts); half = max(abs(p.z) for p in pts)
    cd = bpy.data.cameras.new('Cam'); cd.sensor_fit = 'VERTICAL'; cd.angle_y = math.radians(28); cd.clip_start = 0.01
    cam = bpy.data.objects.new('Cam', cd); bpy.context.collection.objects.link(cam); sc.camera = cam
    e = math.radians(P['elevation'])
    # The swept cylinder's outline: half its width, and half its height as seen from the camera's elevation.
    tv = math.tan(cd.angle_y / 2); th = tv * P['w'] / P['h']
    d = max(rad / th, (half * math.cos(e) + rad * abs(math.sin(e))) / tv) * P['margin'] + rad
    cam.location = (0, -d * math.cos(e), d * math.sin(e))
    cam.rotation_euler = (-cam.location).to_track_quat('-Z', 'Y').to_euler()
    add_light_rig(0.55)
    n = P['frames']
    for i in range(n):
        # Minus: in the Image Sequence element a drag to the right goes back through the frames, so the front of the
        # object follows the hand. Nothing repeats at the join: frame 1 comes after the last one.
        a = -math.radians(P['turn']) * i / (n if P['turn'] >= 360 else max(1, n - 1))
        root.rotation_euler = (0, 0, a)
        root.location = mathutils.Matrix.Rotation(a, 3, 'Z') @ base
        sc.render.filepath = P['dir'] + '/f%04d' % (i + 1)
        bpy.ops.render.render(write_still=True)
else:
    # The object's own animation, spread over the frames asked for.
    if sc.camera is None:
        lo, hi = bounds(meshes); size = max(hi[i] - lo[i] for i in range(3)) or 2
        c = mathutils.Vector([(lo[i] + hi[i]) / 2 for i in range(3)])
        cd = bpy.data.cameras.new('Cam'); cam = bpy.data.objects.new('Cam', cd); bpy.context.collection.objects.link(cam); sc.camera = cam
        cam.location = c + mathutils.Vector((0, -size * 2.2, size * 0.6))
        cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
    add_light_rig(1)
    ends = [k for act in bpy.data.actions for k in act.frame_range]
    if ends: sc.frame_start = int(min(ends)); sc.frame_end = int(max(ends))
    n = P['frames']
    for i in range(n):
        t = sc.frame_start + (sc.frame_end - sc.frame_start) * i / max(1, n - 1)
        sc.frame_set(int(t), subframe=t - int(t))
        sc.render.filepath = P['dir'] + '/f%04d' % (i + 1)
        bpy.ops.render.render(write_still=True)
print('UPW_DONE')
`;

/** A .zip of files that are already compressed (stored as they are). files: [{ name, data }]. */
function zipStore(files) {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const local = [], central = [];
  let at = 0;
  for (const { name, data } of files) {
    const nm = Buffer.from(name, 'utf8'), h = Buffer.alloc(30), c = Buffer.alloc(46), sum = crc(data);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x21, 12); // dated 1980-01-01
    h.writeUInt32LE(sum, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nm.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x21, 14);
    c.writeUInt32LE(sum, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(at, 42);
    local.push(h, nm, data); central.push(c, nm);
    at += 30 + nm.length + data.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, dir, end]);
}

/**
 * A numbered set of pictures for the Unyson+ Image Sequence element, as one .zip to upload: a model turned full circle
 * (a 360° product viewer), or its own animation (spin: false). Give a bpy script, or a file (.blend, .glb, .fbx, .obj,
 * .stl, .ply, .usd). Transparent WebP, so the element's own background shows. Options: frames (2-600), width, height,
 * turn (degrees, 360), elevation (how far above the object the camera is, degrees), margin (1 = fills the picture),
 * quality (WebP, 1-100), out (the .zip), timeout (ms).
 */
export async function blenderFrames({ script = null, file = null, out, frames = 48, width = 1000, height = 1000, spin = true, turn = 360, elevation = 14, margin = 1.08, quality = 82, timeout = 1800000 }) {
  if (!script && !file) throw new Error('Give a Blender script (bpy) or a model file.');
  if (file && !existsSync(file)) throw new Error(`No file at ${file}.`);
  const num = (v, d, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(Number(v)) ? Number(v) : d));
  const even = (v) => Math.round(v / 2) * 2;
  const zip = resolve(out || join(tmpdir(), `blender-frames-${Date.now()}.zip`));
  mkdirSync(join(zip, '..'), { recursive: true });
  const dir = join(tmpdir(), `upw-bl-seq-${Date.now()}`);
  mkdirSync(dir, { recursive: true });
  const P = { dir: dir.replace(/\\/g, '/'), frames: Math.round(num(frames, 48, 2, 600)), w: even(num(width, 1000, 64, 4096)), h: even(num(height, 1000, 64, 4096)), spin: spin !== false, turn: num(turn, 360, 1, 360), elevation: num(elevation, 14, -80, 80), margin: num(margin, 1.08, 1, 4) };
  const blend = file && extname(file).toLowerCase() === '.blend' ? resolve(file) : null;
  try {
    await runBlender(wrapper({ script: file ? importScript(file) : script, after: FRAMES_AFTER(P), clear: !blend }), timeout, blend);
    const pngs = readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
    if (pngs.length !== P.frames) throw new Error(`Blender rendered ${pngs.length} of ${P.frames} frames.`);
    const enc = await run(FFMPEG(), ['-y', '-v', 'error', '-i', join(dir, 'f%04d.png'), '-c:v', 'libwebp', '-pix_fmt', 'yuva420p', '-quality', String(Math.round(num(quality, 82, 1, 100))), '-f', 'image2', join(dir, 'frame-%04d.webp')]);
    const webps = readdirSync(dir).filter((f) => f.endsWith('.webp')).sort();
    if (webps.length !== pngs.length) throw new Error(`The frames could not be turned into WebP:\n${enc.out.slice(-800)}`);
    const data = zipStore(webps.map((name) => ({ name, data: readFileSync(join(dir, name)) })));
    writeFileSync(zip, data);
    const picks = [0, 1, 2, 3].map((i) => Math.floor((i * pngs.length) / 4)).filter((v, i, a) => a.indexOf(v) === i).map((i) => join(dir, pngs[i]));
    const preview = await sheet(picks, zip.replace(/\.zip$/i, '') + '.preview.png', P.w, P.h);
    const warnings = [];
    if (data.length > 12e6) warnings.push(`The set is ${(data.length / 1e6).toFixed(1)} MB, which visitors download: use fewer or smaller frames, or a lower quality.`);
    return { zip, frames: webps.length, width: P.w, height: P.h, bytes: data.length, preview, warnings };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Web exports for Unyson+ pages (roadmap 12i): a compressed GLB that keeps its named parts (Model Viewer, its Parts
// tab), and a seamless looping hero video (a Section's background video).
// ---------------------------------------------------------------------------------------------------------------

/** The objects of a script or a file, ready to export: hidden objects, lights and (unless kept) cameras removed. */
function exportSource({ script, file, blend, objects, cameras, lights = false }) {
  const keep = Array.isArray(objects) && objects.length ? objects : null;
  const ext = file ? extname(file).toLowerCase() : '';
  if (file && ext !== '.blend' && !IMPORTERS[ext]) throw new Error(`Can't use ${ext} files: use .py, .blend, .glb, .gltf, .fbx, .obj, .stl, .ply or .usd (usdz, usdc).`);
  return `
${blend ? '# An opened .blend file.' : file ? `F = ${JSON.stringify(resolve(file).replace(/\\/g, '/'))}\n${IMPORTERS[ext]}` : `exec(compile(${JSON.stringify(script)}, 'agent-script.py', 'exec'), globals())`}
KEEP = ${keep ? JSON.stringify(keep) : 'None'}
KEEP_CAMERAS = ${cameras ? 'True' : 'False'}
def wanted(o):
    if KEEP is None: return True
    while o is not None:
        if o.name in KEEP: return True
        o = o.parent
    return False
scene_objs = set(bpy.context.scene.objects)
for o in list(bpy.data.objects):
    drop = o not in scene_objs or o.hide_render or o.type in ('LIGHT_PROBE', 'SPEAKER') or (o.type == 'LIGHT' and not ${lights ? 'True' : 'False'}) or (o.type == 'CAMERA' and not KEEP_CAMERAS)
    if drop or (o.type not in ('CAMERA', 'LIGHT') and not wanted(o)):
        bpy.data.objects.remove(o, do_unlink=True)
if not any(o.type in ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT') for o in bpy.data.objects):
    raise RuntimeError('There is no object to export' + (': none of these is in the file: ' + ', '.join(KEEP) if KEEP else '.'))
`;
}

const GLB_AFTER = (P) => `
P = json.loads(${JSON.stringify(JSON.stringify(P))})
import re, bmesh
sc = bpy.context.scene
dg = bpy.context.evaluated_depsgraph_get()
GEOM = ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT')
def tri_count(o):
    if o.type not in GEOM: return 0
    try:
        m = o.evaluated_get(dg).to_mesh(); m.calc_loop_triangles(); n = len(m.loop_triangles); o.evaluated_get(dg).to_mesh_clear(); return n
    except Exception:
        return 0
def tree(o):
    return [o] + [x for c in o.children for x in tree(c)]
BAKED = {'objects': [], 'skipped': [], 'size': 0, 'seconds': 0, 'device': ''}
def name_hit(name, pats):
    n = re.sub(r'[\\s_.\\-]+', '', name.lower())
    for p in pats:
        q = re.sub(r'[\\s_.\\-]+', '', p.lower())
        if q.endswith('*') and q[:-1] and n.startswith(q[:-1]): return True
        if n == q or re.sub(r'\\d{3}$', '', n) == q: return True
    return False
def see_through(m):
    if m is None: return False
    # Blender 4.2+ marks every material 'HASHED' / 'DITHERED' by default, so only an explicit blend counts.
    if getattr(m, 'surface_render_method', None) == 'BLENDED' or getattr(m, 'blend_method', 'OPAQUE') == 'BLEND': return True
    if m.use_nodes:
        for n in m.node_tree.nodes:
            if n.bl_idname == 'ShaderNodeBsdfPrincipled':
                t = n.inputs.get('Transmission Weight') or n.inputs.get('Transmission'); a = n.inputs.get('Alpha')
                if (t is not None and not t.is_linked and t.default_value > 0.4) or (a is not None and not a.is_linked and a.default_value < 0.98): return True
    return False
def bake_lighting():
    # Bake every light in the scene (lamps, sky, glowing surfaces, bounced light) into ONE picture spread over all the
    # solid objects, so the web page draws the room with no lights at all: rich light that costs a phone nothing.
    import numpy as np, time
    t0 = time.time()
    skip = P.get('no_bake') or []
    targets, skipped = [], []
    for o in list(bpy.data.objects):
        if o.type not in GEOM: continue
        if name_hit(o.name, skip) or (o.data and hasattr(o.data, 'materials') and o.data.materials and all(see_through(m) for m in o.data.materials)):
            skipped.append(o.name); continue
        targets.append(o)
    if not targets: return
    bpy.ops.object.select_all(action='DESELECT')
    for o in targets:
        if o.type == 'MESH' and o.data.users > 1: o.data = o.data.copy()  # a linked copy needs its own light
        o.select_set(True)
    bpy.context.view_layer.objects.active = targets[0]
    bpy.ops.object.convert(target='MESH')  # applies modifiers (an Array would stack copies on one patch of the picture)
    targets = [o for o in bpy.context.selected_objects if o.type == 'MESH']
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    white = None
    for o in targets:
        if not o.data.materials:
            if white is None:
                white = bpy.data.materials.new('Plain'); white.use_nodes = True
            o.data.materials.append(white)
        uv = o.data.uv_layers.new(name='BakeUV') if 'BakeUV' not in o.data.uv_layers else o.data.uv_layers['BakeUV']
        o.data.uv_layers.active = uv
        for l in o.data.uv_layers: l.active_render = l.name != 'BakeUV' and l is o.data.uv_layers[0]
    bpy.context.view_layer.objects.active = targets[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.002)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.003, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    S = int(P.get('bake_size') or 2048)
    img = bpy.data.images.new('upw-baked-light-raw', S, S, alpha=False, float_buffer=True)
    added = []
    mats = {m for o in targets for m in o.data.materials if m}
    for m in mats:
        m.use_nodes = True
        nt = m.node_tree
        tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = img
        un = nt.nodes.new('ShaderNodeUVMap'); un.uv_map = 'BakeUV'
        nt.links.new(un.outputs[0], tn.inputs[0]); nt.nodes.active = tn
        added.append((m, tn, un))
    sc.render.engine = 'CYCLES'
    dev = 'CPU'
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for kind in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
            try:
                prefs.compute_device_type = kind; prefs.get_devices()
                found = [d for d in prefs.devices if d.type == kind]
                if found:
                    for d in prefs.devices: d.use = d.type == kind
                    sc.cycles.device = 'GPU'; dev = kind; break
            except Exception:
                pass
    except Exception:
        pass
    sc.cycles.samples = int(P.get('bake_samples') or 256)
    sc.render.bake.margin = 6
    # Cycles bakes object by object, each a full start-up: one joined stand-in bakes everything in one pass.
    bpy.ops.object.select_all(action='DESELECT')
    copies = []
    for o in targets:
        c = o.copy(); c.data = o.data.copy(); c.parent = None
        bpy.context.collection.objects.link(c); c.matrix_world = o.matrix_world.copy(); copies.append(c)
        o.hide_render = True
    for c in copies: c.select_set(True)
    bpy.context.view_layer.objects.active = copies[0]
    if len(copies) > 1: bpy.ops.object.join()
    stand_in = bpy.context.view_layer.objects.active
    bpy.ops.object.select_all(action='DESELECT'); stand_in.select_set(True)
    bpy.ops.object.bake(type='COMBINED', use_clear=True, margin=6)
    bpy.data.objects.remove(stand_in, do_unlink=True)
    for o in targets: o.hide_render = False
    # Linear light -> a picture: set the exposure (automatic, or the number given), roll off the highlights instead of
    # clipping them, and encode for the screen. The web page shows these colours as they are.
    px = np.empty(S * S * 4, dtype=np.float32); img.pixels.foreach_get(px); px = px.reshape(-1, 4)
    rgb = np.maximum(px[:, :3], 0)
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    lit = lum[lum > 1e-4]
    ex = float(P.get('bake_exposure') or 0)
    if ex <= 0:
        # As lit in Blender (exposure 1), so dark rooms stay dark; only a scene far too dark to read is lifted.
        key = float(np.exp(np.mean(np.log(lit + 1e-4)))) if lit.size else 0.18
        ex = 1.0 if key >= 0.025 else min(4.0, 0.05 / max(key, 1e-4))
    x = rgb * ex
    W = 3.0
    x = x * (1 + x / (W * W)) / (1 + x)
    x = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.clip(x, 0.0031308, None), 1 / 2.4) - 0.055)
    out = np.concatenate([np.clip(x, 0, 1), np.ones((x.shape[0], 1), dtype=np.float32)], axis=1).astype(np.float32)
    lm = bpy.data.images.new('upw-baked-light', S, S, alpha=False)
    lm.pixels.foreach_set(out.ravel())
    lm.pack()
    bpy.data.images.remove(img)
    for m, tn, un in added:
        m.node_tree.nodes.remove(tn); m.node_tree.nodes.remove(un)
    # One material for everything baked: the picture through BakeUV, flagged so the page draws it without lights.
    bm = bpy.data.materials.new('Baked light')
    bm.use_nodes = True
    nt = bm.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = lm
    nt.links.new(tn.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 1.0
    bsdf.inputs['Metallic'].default_value = 0.0
    bm['upw_baked'] = 1
    for o in targets:
        o.data.materials.clear(); o.data.materials.append(bm)
        for l in [l for l in o.data.uv_layers if l.name != 'BakeUV']: o.data.uv_layers.remove(l)
    for o in [o for o in bpy.data.objects if o.type == 'LIGHT']: bpy.data.objects.remove(o, do_unlink=True)
    BAKED.update(objects=[o.name for o in targets], skipped=skipped, size=S, seconds=round(time.time() - t0, 1), device=dev, exposure=round(ex, 3))
if P.get('bake'):
    bake_lighting()
for o in [o for o in bpy.data.objects if o.type == 'LIGHT']: bpy.data.objects.remove(o, do_unlink=True)
# The parts, as Model Viewer's Parts tab finds them: the top-level objects, skipping a single wrapper (one root
# empty holding everything).
level = [o for o in bpy.data.objects if o.parent is None and o.type != 'CAMERA']
while len(level) == 1 and level[0].children and level[0].type not in GEOM:
    level = list(level[0].children)
parts = [o for o in level if any(x.type in GEOM for x in tree(o))]
# Big pictures cost the visitor far more than geometry: scale every texture down to the longest side asked for.
scaled = []
for img in bpy.data.images:
    # FILE / packed pictures are type IMAGE; a picture made in the script (bpy.data.images.new) is UV_TEST.
    if img.type not in ('IMAGE', 'UV_TEST') or img.source == 'VIEWER': continue
    try:
        w, h = img.size
    except Exception:
        continue
    if max(w, h) > P['max_tex'] > 0:
        k = P['max_tex'] / max(w, h); img.scale(max(1, round(w * k)), max(1, round(h * k))); scaled.append(img.name)
for o in bpy.data.objects: o.select_set(True)
kw = dict(filepath=P['glb'], export_format='GLB', use_selection=False, export_apply=True, export_yup=True,
          export_cameras=P['cameras'], export_lights=False, export_animations=True, export_extras=True,
          export_image_format='WEBP' if P['webp'] else 'AUTO')
if P['draco']:
    kw.update(export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
              export_draco_position_quantization=14, export_draco_normal_quantization=10, export_draco_texcoord_quantization=12)
bpy.ops.export_scene.gltf(**kw)
used = {n.image.name for m in bpy.data.materials if m.use_nodes for n in m.node_tree.nodes if n.bl_idname == 'ShaderNodeTexImage' and n.image}
tex = [{'name': i.name, 'w': i.size[0], 'h': i.size[1]} for i in bpy.data.images if i.name in used and i.size[0]]
DEFAULT = re.compile(r'^(Cube|Cylinder|Sphere|UVSphere|Icosphere|Plane|Cone|Torus|Circle|Grid|Mesh|Object|Suzanne|Text|BezierCurve|BezierCircle|NurbsPath|NurbsCurve|Empty|mesh|node|Node)(\\.\\d{3}|_\\d+)?$')
out_parts = []
for o in parts:
    objs = tree(o)
    out_parts.append({'name': o.name, 'tris': sum(tri_count(x) for x in objs), 'objects': len([x for x in objs if x.type in GEOM]), 'default_name': bool(DEFAULT.match(o.name))})
cams = [o.name for o in bpy.data.objects if o.type == 'CAMERA'] if P['cameras'] else []
print('UPW_GLB ' + json.dumps({'parts': out_parts, 'textures': tex, 'scaled': scaled, 'cameras': cams, 'tris': sum(p['tris'] for p in out_parts),
                               'animations': len(bpy.data.actions), 'baked': BAKED if P.get('bake') else None}))
if P.get('bake'):
    # A baked scene is looked at through its own cameras, lit only by its picture (as the page draws it).
    bm = bpy.data.materials.get('Baked light')
    if bm:
        nt = bm.node_tree; tn = [n for n in nt.nodes if n.bl_idname == 'ShaderNodeTexImage'][0]
        em = nt.nodes.new('ShaderNodeEmission'); nt.links.new(tn.outputs['Color'], em.inputs['Color'])
        nt.links.new(em.outputs[0], nt.nodes['Material Output'].inputs['Surface'])
    web_glass()
    sc.render.engine = EEVEE
    sc.render.resolution_x, sc.render.resolution_y = 800, 450
    sc.render.film_transparent = False
    sc.view_settings.view_transform = 'Standard'
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGB'
    wd = bpy.data.worlds.new('W'); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes['Background'].inputs[1].default_value = 0.25
    shots = [o for o in bpy.data.objects if o.type == 'CAMERA'][:6]
    if not shots:
        meshes = [o for o in bpy.data.objects if o.type in GEOM]; l, h = bounds(meshes)
        c = mathutils.Vector([(l[i] + h[i]) / 2 for i in range(3)]); s = max(h[i] - l[i] for i in range(3)) or 2
        cd = bpy.data.cameras.new('Overview'); cam = bpy.data.objects.new('Overview', cd); bpy.context.collection.objects.link(cam)
        cam.location = c + mathutils.Vector((s * 0.9, -s * 1.1, s * 0.7)); cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler(); shots = [cam]
    for i, cam in enumerate(shots):
        sc.camera = cam
        sc.render.filepath = P['prev'] + '/' + str(i) + '-' + re.sub(r'[^A-Za-z0-9-]+', '-', cam.name) + '.png'
        bpy.ops.render.render(write_still=True)
    print('UPW_DONE')
    sys.stdout.flush(); sys.exit(0)
# Two views to look at: assembled, then each part on its own layer (how the Parts tab takes it apart without rows).
for o in [o for o in bpy.data.objects if o.type == 'CAMERA']: bpy.data.objects.remove(o, do_unlink=True)
web_glass()
meshes = [o for o in bpy.data.objects if o.type in GEOM]
lo, hi = bounds(meshes)
size = max(hi[i] - lo[i] for i in range(3)) or 1
mid = mathutils.Vector([(lo[i] + hi[i]) / 2 for i in range(3)])
root = bpy.data.objects.new('Preview', None); bpy.context.collection.objects.link(root)
for o in level: o.parent = root
root.scale = (2 / size,) * 3; root.location = -mid * (2 / size)
bpy.context.view_layer.update()
add_light_rig(1)
sc.render.engine = EEVEE
sc.render.resolution_x = sc.render.resolution_y = 640
sc.render.film_transparent = True
sc.view_settings.view_transform = 'Standard'
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
wd = bpy.data.worlds.new('W'); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes['Background'].inputs[1].default_value = 0.6
cd = bpy.data.cameras.new('Cam'); cd.lens = 50; cam = bpy.data.objects.new('Cam', cd); bpy.context.collection.objects.link(cam); sc.camera = cam
def shoot(name):
    bpy.context.view_layer.update()
    ms = [o for o in bpy.data.objects if o.type in GEOM]
    l, h = bounds(ms); c = mathutils.Vector([(l[i] + h[i]) / 2 for i in range(3)]); s = max(h[i] - l[i] for i in range(3)) or 2
    a = math.radians(35); e = math.radians(20); r = s * 2.1
    cam.location = c + mathutils.Vector((r * math.sin(a) * math.cos(e), -r * math.cos(a) * math.cos(e), r * math.sin(e)))
    cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = P['prev'] + '/' + name + '.png'
    bpy.ops.render.render(write_still=True)
shoot('a-assembled')
if len(parts) > 1:
    zs = []
    for o in parts:
        l, h = bounds([x for x in tree(o) if x.type in GEOM]); zs.append(((l[2] + h[2]) / 2, o))
    gap = (hi[2] - lo[2] or size) * 0.45
    for i, (_, o) in enumerate(sorted(zs, key=lambda t: t[0])):
        o.location = o.location + mathutils.Vector((0, 0, i * gap))
    shoot('b-apart')
print('UPW_DONE')
`;

/**
 * A web GLB for a Unyson+ page (Model Viewer): the model's objects keep their names and hierarchy, so the Parts tab can
 * take it apart and the glass setting can find its glass; modifiers are applied; geometry is Draco-compressed and
 * textures become WebP no larger than maxTexture. Its real size is kept (AR shows it life-size). Give a bpy script or
 * a file (.blend, .glb, .gltf, .fbx, .obj, .stl, .ply, .usd). objects: only these (with their children). cameras:
 * keep named cameras (for the camera stops of an explorable scene). Returns the parts, sizes, warnings and a preview.
 */
export async function blenderGlb({ script = null, file = null, out, draco = true, webp = true, maxTexture = 2048, cameras = false, objects = null, bake = false, bakeSize = 2048, bakeSamples = 256, bakeExposure = 0, noBake = [], timeout = 600000 }) {
  if (bake) cameras = true;
  if (!script && !file) throw new Error('Give a Blender script (bpy) or a model file.');
  if (file && !existsSync(file)) throw new Error(`No file at ${file}.`);
  const glb = resolve(out || (file ? file.replace(/\.[^.\\/]+$/, '') + '.web.glb' : join(tmpdir(), `blender-web-${Date.now()}.glb`)));
  if (file && resolve(file) === glb) throw new Error('Choose an output name that is not the input file.');
  mkdirSync(join(glb, '..'), { recursive: true });
  const prev = join(tmpdir(), `upw-bl-glb-${Date.now()}`);
  mkdirSync(prev, { recursive: true });
  const blend = file && extname(file).toLowerCase() === '.blend' ? resolve(file) : null;
  const P = { glb: glb.replace(/\\/g, '/'), prev: prev.replace(/\\/g, '/'), draco: draco !== false, webp: webp !== false, max_tex: Math.max(0, Number(maxTexture) || 0), cameras: !!cameras,
    bake: !!bake, bake_size: [512, 1024, 2048, 4096].includes(Number(bakeSize)) ? Number(bakeSize) : 2048, bake_samples: Math.max(16, Math.min(4096, Number(bakeSamples) || 256)),
    bake_exposure: Math.max(0, Number(bakeExposure) || 0), no_bake: (Array.isArray(noBake) ? noBake : String(noBake || '').split(',')).map((x) => String(x).trim()).filter(Boolean) };
  if (bake && P.max_tex && P.max_tex < P.bake_size) P.max_tex = P.bake_size;
  try {
    const log = await runBlender(wrapper({ script: exportSource({ script, file, blend, objects, cameras, lights: !!bake }), after: GLB_AFTER(P), clear: !blend }), bake ? Math.max(timeout, 3600000) : timeout, blend);
    const info = JSON.parse((log.match(/UPW_GLB (.+)/) || [, '{}'])[1]);
    const bytes = statSync(glb).size;
    const views = readdirSync(prev).filter((f) => f.endsWith('.png')).sort().map((f) => join(prev, f));
    const preview = await sheet(views, glb.replace(/\.glb$/i, '') + '.preview.png', bake ? 800 : 640, bake ? 450 : 640);
    const warnings = [];
    const parts = info.parts || [];
    if (bake && !(info.cameras || []).length) warnings.push('The scene has no cameras: add one Blender camera per stop (named for the place: "Overview", "Row F", "Screen") so the Explorable Scene can fly between them.');
    if (bake && info.baked && !info.baked.objects.length) warnings.push('Nothing was baked: every object was skipped (see-through, or named in --no-bake).');
    if (!bake && parts.length < 2) warnings.push(`The model is one part${parts[0] ? ` ("${parts[0].name}")` : ''}: Model Viewer's Parts tab needs separate objects. Keep the pieces as separate objects in Blender (don't join them), each named for what it is.`);
    const unnamed = parts.filter((p) => p.default_name).map((p) => p.name);
    if (unnamed.length) warnings.push(`${unnamed.length} part(s) still have Blender's default names (${unnamed.slice(0, 6).map((n) => `"${n}"`).join(', ')}${unnamed.length > 6 ? ', …' : ''}): rename them for what they are (lid, strap, crystal) so the Parts and glass settings can name them.`);
    if (info.tris > 150000) warnings.push(`${info.tris.toLocaleString()} triangles is heavy for a phone: aim for under 100,000 (a Decimate modifier, or fewer bevel segments).`);
    if (bytes > 5e6) warnings.push(`The file is ${(bytes / 1e6).toFixed(1)} MB: large for a web page. Smaller textures (--max-texture 1024) or fewer triangles help.`);
    const big = (info.textures || []).filter((t) => Math.max(t.w, t.h) > 2048);
    if (big.length) warnings.push(`${big.length} texture(s) are over 2048 px.`);
    return { glb, bytes, draco: P.draco, webp: P.webp, parts, tris: info.tris || 0, textures: info.textures || [], scaled: info.scaled || [], cameras: info.cameras || [], animations: info.animations || 0, baked: info.baked || null, warnings, preview };
  } finally {
    rmSync(prev, { recursive: true, force: true });
  }
}

const LOOP_AFTER = (P) => `
P = json.loads(${JSON.stringify(JSON.stringify(P))})
sc = bpy.context.scene
GEOM = ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT')
objs = [o for o in bpy.data.objects if o.type in GEOM + ('EMPTY', 'ARMATURE')]
meshes = [o for o in objs if o.type in GEOM and not o.hide_render]
if not meshes:
    print('UPW_SCRIPT_ERROR ' + json.dumps('There is no object to render.')); sys.exit(3)
sc.render.engine = EEVEE
sc.render.resolution_x = P['w']; sc.render.resolution_y = P['h']; sc.render.resolution_percentage = 100
sc.render.film_transparent = True
sc.view_settings.view_transform = 'Standard'
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
try:
    sc.eevee.taa_render_samples = 32
except Exception:
    pass
web_glass()
if sc.world is None:
    wd = bpy.data.worlds.new('W'); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes['Background'].inputs[1].default_value = 0.5
bpy.context.view_layer.update()
n = P['frames']
if P['mode'] in ('spin', 'swing'):
    lo, hi = bounds(meshes)
    mid = mathutils.Vector([(lo[i] + hi[i]) / 2 for i in range(3)])
    size = max(hi[i] - lo[i] for i in range(3)) or 1
    root = bpy.data.objects.new('Turntable', None); bpy.context.collection.objects.link(root)
    for o in objs:
        if o.parent is None and o is not root: o.parent = root
    root.scale = (2 / size,) * 3
    base = mathutils.Vector([-c * 2 / size for c in mid])
    root.location = base
    bpy.context.view_layer.update()
    pts = []
    dg = bpy.context.evaluated_depsgraph_get()
    for o in meshes:
        ev = o.evaluated_get(dg)
        pts += [ev.matrix_world @ mathutils.Vector(c) for c in ev.bound_box]
    half = max(abs(p.z) for p in pts)
    # How far the object reaches across (x) and towards the camera (y) at any angle it will turn to: a full turn
    # sweeps its whole radius, a sway only what it shows, so a swaying object can fill more of the picture.
    if P['mode'] == 'spin':
        radx = rady = max(math.hypot(p.x, p.y) for p in pts)
    else:
        radx = rady = 0
        for k in range(13):
            a = math.radians(P['swing']) * (k / 6 - 1)
            ca, sa = math.cos(a), math.sin(a)
            for p in pts:
                radx = max(radx, abs(p.x * ca - p.y * sa)); rady = max(rady, abs(p.x * sa + p.y * ca))
    cd = bpy.data.cameras.new('Cam'); cd.sensor_fit = 'VERTICAL'; cd.angle_y = math.radians(28); cd.clip_start = 0.01
    cam = bpy.data.objects.new('Cam', cd); bpy.context.collection.objects.link(cam); sc.camera = cam
    e = math.radians(P['elevation'])
    tv = math.tan(cd.angle_y / 2); th = tv * P['w'] / P['h']
    # Placed to one side, the object has less of the width to turn in: shift the lens and fit it in what is left.
    # The object's middle moves 20% of the width off centre (to 30% or 70%), leaving 60% of the half-width to turn in.
    # With a vertical sensor fit, Blender measures the shift in picture heights.
    side = {'left': 1, 'right': -1}.get(P['align'], 0)
    room = 1 - 0.4 * abs(side)
    d = max(radx / (th * room), (half * math.cos(e) + rady * abs(math.sin(e))) / tv) * P['margin'] + rady
    cd.shift_x = side * 0.2 * P['w'] / P['h']
    cam.location = (0, -d * math.cos(e), d * math.sin(e))
    cam.rotation_euler = (-cam.location).to_track_quat('-Z', 'Y').to_euler()
    add_light_rig(0.9)
    for i in range(n):
        if P['mode'] == 'spin':
            # A full turn in n steps: frame n would equal frame 1, so the video loops with no jump.
            a = -math.radians(360) * i / n
        else:
            a = math.radians(P['swing']) * math.sin(2 * math.pi * i / n)
        root.rotation_euler = (0, 0, a)
        root.location = mathutils.Matrix.Rotation(a, 3, 'Z') @ base
        sc.render.filepath = P['dir'] + '/f%04d' % (i + 1)
        bpy.ops.render.render(write_still=True)
else:
    if sc.camera is None:
        lo, hi = bounds(meshes); size = max(hi[i] - lo[i] for i in range(3)) or 2
        c = mathutils.Vector([(lo[i] + hi[i]) / 2 for i in range(3)])
        cd = bpy.data.cameras.new('Cam'); cam = bpy.data.objects.new('Cam', cd); bpy.context.collection.objects.link(cam); sc.camera = cam
        cam.location = c + mathutils.Vector((0, -size * 2.2, size * 0.6))
        cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
    add_light_rig(1)
    ends = [k for act in bpy.data.actions for k in act.frame_range]
    if ends and not REPORT.get('keep_frames'): sc.frame_start = int(min(ends)); sc.frame_end = int(max(ends))
    for i in range(n):
        t = sc.frame_start + (sc.frame_end - sc.frame_start) * i / max(1, n - 1)
        sc.frame_set(int(t), subframe=t - int(t))
        sc.render.filepath = P['dir'] + '/f%04d' % (i + 1)
        bpy.ops.render.render(write_still=True)
print('UPW_DONE')
`;

/**
 * A looping hero video for a Unyson+ Section background: the model turning full circle (mode 'spin', which loops with
 * no jump), swaying (mode 'swing', degrees each way), or its own animation (mode 'animation'; crossfade seconds blend
 * its end into its start). Rendered with a transparent film and laid on the background: a colour ('#0d181a') or a
 * picture file (fills the frame), or 'transparent' for a WebM with alpha only. align: 'center', 'left' or 'right'
 * (room for the hero's words on the other side). Writes <out>.mp4 (H.264), <out>.webm (VP9) and <out>-poster.jpg.
 */
export async function blenderLoop({ script = null, file = null, out, mode = 'spin', seconds = 8, fps = 30, width = 1920, height = 1080, swing = 25, elevation = 12, margin = 1.15, align = 'center', background = '#0d181a', crossfade = 0, webm = true, crf = 23, timeout = 3600000 }) {
  if (!script && !file) throw new Error('Give a Blender script (bpy) or a model file.');
  if (file && !existsSync(file)) throw new Error(`No file at ${file}.`);
  if (!['spin', 'swing', 'animation'].includes(mode)) throw new Error('mode is spin, swing or animation.');
  const num = (v, d, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(Number(v)) ? Number(v) : d));
  const even = (v) => Math.round(v / 2) * 2;
  const base = resolve(out || join(tmpdir(), `blender-loop-${Date.now()}.mp4`)).replace(/\.(mp4|webm)$/i, '');
  mkdirSync(join(base, '..'), { recursive: true });
  const transparent = String(background).toLowerCase() === 'transparent';
  const picture = !transparent && !/^#?[0-9a-f]{6}$/i.test(String(background)) ? resolve(String(background)) : null;
  if (picture && !existsSync(picture)) throw new Error(`background is a colour (#0d181a), "transparent" or a picture file; there is no file at ${picture}.`);
  const fpsN = Math.round(num(fps, 30, 12, 60));
  const fade = mode === 'animation' ? num(crossfade, 0, 0, 5) : 0;
  const frames = Math.round(num(seconds, 8, 1, 60) * fpsN + fade * fpsN);
  const dir = join(tmpdir(), `upw-bl-loop-${Date.now()}`);
  mkdirSync(dir, { recursive: true });
  const P = { dir: dir.replace(/\\/g, '/'), frames, w: even(num(width, 1920, 64, 3840)), h: even(num(height, 1080, 64, 3840)), mode, swing: num(swing, 25, 1, 180), elevation: num(elevation, 12, -80, 80), margin: num(margin, 1.15, 1, 4), align: ['left', 'right'].includes(align) ? align : 'center' };
  const blend = file && extname(file).toLowerCase() === '.blend' ? resolve(file) : null;
  const t0 = Date.now();
  try {
    await runBlender(wrapper({ script: file ? importScript(file) : script, after: LOOP_AFTER(P), clear: !blend }), timeout, blend);
    const pngs = readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
    if (pngs.length !== frames) throw new Error(`Blender rendered ${pngs.length} of ${frames} frames.`);
    const W = P.w, H = P.h, L = frames / fpsN;
    // The background under the frames: a colour, or a picture scaled to fill and cropped.
    const inputs = ['-framerate', String(fpsN), '-i', join(dir, 'f%04d.png')];
    let bg = '';
    if (transparent) bg = '[0:v]format=yuva420p[v]';
    else if (picture) { inputs.push('-loop', '1', '-i', picture); bg = `[1:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1[b];[b][0:v]overlay=shortest=1:format=auto,format=yuv420p[v]`; }
    else bg = `color=c=0x${String(background).replace('#', '')}:s=${W}x${H}:r=${fpsN}[b];[b][0:v]overlay=shortest=1:format=auto,format=yuv420p[v]`;
    // An animation that does not end where it starts: blend its last \`fade\` seconds into its first, then drop them.
    if (fade > 0) bg = bg.replace(/\[v\]$/, `[c];[c]split[x][y];[x]trim=start=${fade}:end=${L},setpts=PTS-STARTPTS[m];[y]trim=start=0:end=${fade},setpts=PTS-STARTPTS[h];[m][h]xfade=transition=fade:duration=${fade}:offset=${L - 2 * fade}[v]`);
    const outs = {};
    if (!transparent) {
      outs.mp4 = base + '.mp4';
      const r = await run(FFMPEG(), ['-y', '-v', 'error', ...inputs, '-filter_complex', bg, '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(Math.round(num(crf, 23, 14, 40))), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outs.mp4]);
      if (!existsSync(outs.mp4)) throw new Error(`The MP4 could not be made:\n${r.out.slice(-800)}`);
    }
    if (webm || transparent) {
      outs.webm = base + '.webm';
      const r = await run(FFMPEG(), ['-y', '-v', 'error', ...inputs, '-filter_complex', bg, '-map', '[v]', '-an', '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', String(Math.round(num(crf, 23, 14, 40)) + 10), '-row-mt', '1', ...(transparent ? ['-pix_fmt', 'yuva420p'] : ['-pix_fmt', 'yuv420p']), outs.webm]);
      if (!existsSync(outs.webm)) throw new Error(`The WebM could not be made:\n${r.out.slice(-800)}`);
    }
    // The poster: the video's first picture, shown while it loads and to visitors who turn motion off.
    outs.poster = base + '-poster.jpg';
    await run(FFMPEG(), ['-y', '-v', 'error', '-i', outs.mp4 || outs.webm, '-frames:v', '1', '-q:v', '3', outs.poster]);
    // The preview shows the finished video (background and all) at four moments.
    const picks = [];
    for (let i = 0; i < 4; i++) {
      const f = join(dir, `pv${i}.png`);
      await run(FFMPEG(), ['-y', '-v', 'error', '-ss', String(r2((L - fade) * i / 4)), '-i', outs.mp4 || outs.webm, '-frames:v', '1', f]);
      if (existsSync(f)) picks.push(f);
    }
    const preview = await sheet(picks, base + '.preview.png', W, H);
    const sizes = Object.fromEntries(Object.entries(outs).map(([k, f]) => [k, statSync(f).size]));
    const warnings = [];
    const main = sizes.mp4 || sizes.webm;
    if (main > 8e6) warnings.push(`The video is ${(main / 1e6).toFixed(1)} MB, which every visitor downloads: shorter (--seconds 6), smaller (1280 x 720) or a higher --crf (26) helps.`);
    if (mode === 'animation' && !fade) warnings.push('Its own animation loops cleanly only if its last frame leads into its first: check the join, or add --crossfade 0.5.');
    return { ...outs, sizes, frames: pngs.length, seconds: r2((frames - fade * fpsN) / fpsN), width: W, height: H, fps: fpsN, renderSeconds: Math.round((Date.now() - t0) / 1000), preview, warnings };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
