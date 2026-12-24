"""Blender 4.5 LTS. Export the bundled Little Sun scene without add-ons or external textures."""

import base64
from collections import defaultdict
from functools import lru_cache
import json
import math
from pathlib import Path
import zlib

import bpy
import bmesh
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.wm.open_mainfile(
    filepath=str(ROOT / "docs/assets/little-sun.blend"), load_ui=False, use_scripts=False
)
scene = bpy.context.scene
models = []
groups = defaultdict(list)
# Match each piece by its authored parent instead of relying on global object order.
actors = ["Barista", "Presenter", "Editor", "Reporter", "Illustrator", "Copy editor"]
roots = [bpy.data.objects[f"{i + 1:02} • {s}"] for i, s in enumerate(actors)]
identity = Matrix.Identity(4)
axis = Matrix.Rotation(-math.pi / 2, 4, "X")
converted = {}


def classify(ob):
    chain = [ob]
    while chain[-1].parent:
        chain.append(chain[-1].parent)
    top = chain[-1]
    area = ob.users_collection[0].name[:2]
    if top in roots:
        i = roots.index(top)
        if any(node.name.startswith("Head") for node in chain):
            return f"head{i}", next(node for node in chain if node.name.startswith("Head"))
        if any(node.name.startswith("Pose") for node in chain):
            # Cuffs and arms are replaced with articulated limbs in Three.js.
            if (
                ob.parent.name.startswith("Pose")
                and ob.location.y > -0.39
                and abs(ob.location.x) < 0.19
                and not ob.name.startswith("Sweater sleeve")
            ):
                if ob.type == "CURVE" and ob.data.bevel_depth > 0.09:
                    return None, None
                return f"body{i}", chain[-2]
        elif i and ob.parent == top:
            # Keep the swivel chair but remove the posed legs.
            p = ob.location
            if abs(p.x) < 0.214 and p.y < -0.18 and p.z > 0.221 or p.y < -0.43:
                return None, None
            return f"chair{i}", top
        return None, None
    # Only the architectural shell retains room coordinates. Detachable
    # components are exported in their own pivot frame, usually the Empty
    # authored in Blender. Bare primitives are selected by their design datum.
    name = top.name.split(".")[0]
    x, y, z = top.location
    # Standalone rings have their pivot at the scene origin. Identify them
    # by their control points so lamp trims never get baked into a carpet.
    if top == ob and ob.type == "CURVE" and area in {"06", "07", "08"}:
        points = ob.data.splines[0].bezier_points
        x, y, z = sum((p.co for p in points), Vector()) / len(points)
    if area == "01":
        if ob.name.startswith("Oak board"):
            return "floor", None
        if z < 0:
            return "base", None
        return ("windows" if x < 0.1 else "wall"), None
    if area == "02":
        if ob.name.startswith("Form") and ob.scale.x < 0.1 and round(ob.location.x * 100) % 4:
            return None, None
        return "sky", None
    if area == "03":
        return {"Pantry": "pantry", "Icebox": "fridge", "Greenery": "fern"}[name], top
    if area == "04":
        if name == "Team table":
            return "conference", top
        if name == "Idea board":
            return "board", top
        if name == "Greenery":
            return None, None
        if ob.active_material.name in ["Glazing", "Glint"]:
            return "glass", None
        return "meeting", None
    if area == "05":
        if name == "Studio monitor" and x < 5:
            return "display", top
        if name == "Filing storage" and x < 5:
            return "drawer", top
        if name == "Reading light":
            return "reading", top
        if name == "Cappuccino":
            return ("mug" if x < 5 else "clayCup"), top
        if name == "Greenery" and x < 5:
            return "succulent", top
        if name == "Proof":
            return "paper", top
        if top == ob and z < 0.97:
            return "worktop", (5.775, 3.487, 0)
        if top == ob and 6.28 < x < 7.18 and y > 3.75:
            return "keyboard", (6.741, 4, 0.974)
    if area == "06":
        if name == "Window desk":
            if (
                ob.parent == top
                and ob.location.y > -0.395
                and (ob.location.z < 0.8 or abs(ob.location.x) < 0.5)
            ):
                return "chair0", top
            return "executive", top
        if name == "Tangerine sofa":
            return "sofa", top
        if name == "Mountain print":
            return "print", top
        if name == "Walnut library" or (name == "Greenery" and z > 3):
            return ("library", (6.965, 10.595, 0)) if x < 8 else ("books", (10.291, 10.572, 0))
        if name == "Greenery" and x > 10:
            return "plant", top
        if top == ob and abs(x - 7.354) < 0.005 and abs(y - 6.856) < 0.005:
            return "lamp", (7.354, 6.856, 0)
        if 3.6 < y < 5.7 and x > 9.5 and z > 0.07:
            return "teaTable", (10.321, 4.687, 0.047)
        if top == ob and y < 6 and z < 0.07:
            return "rug", (9.178, 4.224, 0)
    if area == "07":
        if name == "Catalogues":
            return "shelf", top
        if name == "Greenery" and 1.8 < x < 2:
            return "palm", top
    if area == "08":
        if "Corgi" in name or "Cat" in name:
            return ("dog" if "Corgi" in name else "cat"), top
        if top == ob and z < 0.29:
            return "ball", (9.342, 3.347, 0.208)
    return None, None


# Preserve the custom normals on wide bevels. Tiny objects use smaller, shared
# silhouettes; every instance still uses the original local-to-world transform.
def simplify(ob, detail):
    me = ob.data
    if ob.type == "CURVE":
        me.bevel_resolution = 0 if detail < 2 else 1
        me.resolution_u = 2 if detail == 0 else 3
        for spline in me.splines:
            spline.resolution_u = me.resolution_u
    elif me.name.startswith("Ellipsoid"):
        key = ("sphere", detail)
        if key not in converted:
            n = [8, 12, 18, 26][detail]
            bm = bmesh.new()
            bmesh.ops.create_uvsphere(bm, u_segments=n, v_segments=n // 2, radius=1)
            for f in bm.faces:
                f.smooth = True
            new = bpy.data.meshes.new("Runtime sphere")
            bm.to_mesh(new)
            bm.free()
            converted[key] = new
        ob.data = converted[key]
    elif me.name.startswith("Rounded joinery") and detail == 0:
        dims = tuple(round(t, 5) for t in ob.dimensions)
        if dims not in converted:
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1)
            bmesh.ops.scale(bm, vec=dims, verts=bm.verts[:])
            new = bpy.data.meshes.new("Small fittings")
            bm.to_mesh(new)
            bm.free()
            converted[dims] = new
        ob.data = converted[dims]
    elif me.name.startswith("Lathe") and detail < 2:
        rt = max(math.hypot(v.co.x, v.co.y) for v in me.vertices if v.co.z > 0)
        key = ("lathe", round(rt, 4), detail)
        if key not in converted:
            bm = bmesh.new()
            bmesh.ops.create_cone(
                bm,
                cap_ends=True,
                cap_tris=False,
                segments=8 if detail == 0 else 12,
                radius1=1,
                radius2=rt,
                depth=1,
            )
            for f in bm.faces:
                f.smooth = len(f.verts) <= 4
            new = bpy.data.meshes.new("Runtime cylinder")
            bm.to_mesh(new)
            bm.free()
            converted[key] = new
        ob.data = converted[key]


objects = []
for ob in sorted(scene.objects, key=lambda o: o.name):
    if ob.type not in {"MESH", "CURVE"}:
        continue
    group, relative = classify(ob)
    if not group:
        continue
    base = ob.active_material.diffuse_color
    color = [
        round(255 * (12.92 * c if c < 0.0031308 else 1.055 * pow(c, 1 / 2.4) - 0.055))
        for c in base[:3]
    ]
    dim = max(ob.dimensions)
    detail = 0 if dim < 0.28 or min(ob.dimensions) < 0.026 else 1 if dim < 0.85 else 2
    if group.startswith("head"):
        detail = 3 if dim > 0.61 else 2 if dim > 0.16 else 1
    if group == "sky":
        detail = 0
    objects.append((ob, group, relative, color))
    simplify(ob, detail)
dg = bpy.context.evaluated_depsgraph_get()
bpy.context.view_layer.update()


@lru_cache(None)
def prototype(data):
    positions, indices, lookup = [], [], {}
    for tri in data.loop_triangles:
        for i in tri.loops:
            p = data.vertices[data.loops[i].vertex_index].co
            n = data.corner_normals[i].vector
            key = tuple(round(v * 4096) for v in p) + tuple(round(v * 127) for v in n)
            if key not in lookup:
                lookup[key] = len(lookup)
                positions.extend(key)
            indices.append(lookup[key])
    # BMesh generates sphere faces in an allocator-dependent order. Keep
    # winding, but serialize each triangle starting from its smallest vertex.
    if data.name.startswith("Runtime sphere"):
        vertices = sorted(lookup)
        remap = {lookup[vertex]: i for i, vertex in enumerate(vertices)}
        faces = []
        for i in range(0, len(indices), 3):
            face = tuple(remap[k] for k in indices[i : i + 3])
            faces.append(min(face, face[1:] + face[:1], face[2:] + face[:2]))
        positions = [v for vertex in vertices for v in vertex]
        indices = [i for face in sorted(faces) for i in face]
    k = len(models)
    models.append([positions, indices])
    return k


for ob, group, relative, color in objects:
    ev = ob.evaluated_get(dg)
    me = ev.to_mesh(preserve_all_data_layers=False, depsgraph=dg) if ob.type == "CURVE" else ev.data
    if not me.loop_triangles:
        continue
    model = prototype(me)
    if isinstance(relative, tuple):
        pivot = Matrix.Translation(relative)
    else:
        pivot = relative.matrix_world if relative else identity
    source = pivot.inverted() @ ob.matrix_world
    mat = axis @ source
    batch = [model, color, [round(n * 100000) for row in list(mat)[:3] for n in row]]
    groups[group].append(batch)

print("Geometry", len(models), {key: len(value) for key, value in groups.items()}, flush=True)
# Short-range vertex occlusion. Rays never see people or other moving parts.
directions = []
for i in range(18):
    z = (i + 0.5) / 9 - 1
    directions.append(
        Vector(
            (math.sqrt(1 - z * z) * math.cos(i * 2.4), z, math.sqrt(1 - z * z) * math.sin(i * 2.4))
        )
    )


def transform(m):
    return Matrix([[q / 100000 for q in m[i : i + 4]] for i in [0, 4, 8]] + [[0, 0, 0, 1]])


def bake(tree, item):
    k, _, m = item
    mat = transform(m)
    normal = mat.to_3x3().inverted_safe().transposed()
    values = []
    data = models[k][0]
    for j in range(0, len(data), 6):
        n = (normal @ Vector(data[j + 3 : j + 6])).normalized()
        p = mat @ Vector([v / 4096 for v in data[j : j + 3]]) + n * 0.009
        ao = 0
        for direction in directions:
            factor = n.dot(direction)
            if factor < 0.08:
                continue
            dist = tree.ray_cast(p, direction, 0.56)[3]
            if dist is not None:
                ao += factor * (1 - dist / 0.56)
        values.append(round(15 - min(9, ao * 1.76)))
    item.append("".join("0123456789abcdef"[q] for q in values))


# Bake shadows within each rigid assembly, never onto the editable floor.
for name, batch in groups.items():
    if name in {"floor", "base", "glass", "sky", "windows", "wall"} or name.startswith(
        ("head", "body", "chair")
    ):
        continue
    world_points, triangles = [], []
    for model, _, m in batch:
        mat = transform(m)
        data, idx = models[model]
        offset = len(world_points)
        world_points.extend(
            mat @ Vector([q / 4096 for q in data[i : i + 3]]) for i in range(0, len(data), 6)
        )
        triangles.extend(tuple(q + offset for q in idx[i : i + 3]) for i in range(0, len(idx), 3))
    tree = BVHTree.FromPolygons(world_points, triangles, all_triangles=True)
    for item in batch:
        bake(tree, item)

# Compact repeating geometry regardless of material name.
unique = {}
for batch in groups.values():
    for instance in batch:
        model = models[instance[0]]
        key = (tuple(model[0]), tuple(model[1]))
        instance[0] = unique.setdefault(key, len(unique))
raw = json.dumps([list(unique), groups], separators=(",", ":")).encode("ascii")
payload = base64.b64encode(zlib.compress(raw, 9)).decode("ascii")
print(len(unique), "unique meshes;", len(raw), "uncompressed;", len(payload), "encoded")
dest = ROOT / "frontend/modules/office/application/showroom/asset.ts"
dest.write_text(
    '// Generated by scripts/export-showroom.py from the original Little Sun diorama.\nexport const asset = "'
    + payload
    + '"\n'
)
