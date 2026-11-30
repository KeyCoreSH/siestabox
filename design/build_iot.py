"""Build the illustrative Siesta Box electronics tray with Blender.

Run: blender --background --factory-startup --python design/build_iot.py
The exported model is Y-up, faces +Z, and has its mounting feet on the ground.
"""

from pathlib import Path

import bpy

OUTPUT = Path(__file__).resolve().parents[1] / "frontend/assets/models/siesta-iot.glb"
bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, hex_color, metallic=0.0, roughness=0.45):
    # Principled base colors use scene-linear RGB.
    srgb = [int(hex_color[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    linear = [v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in srgb]
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*linear, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (*linear, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    return mat


ivory = material("Porcelain powder coat", "e3e5db", .14)
floor = material("Anodized backing plate", "afbdb9", .34)
dark = material("Graphite tool polymer", "26363b")
charcoal = material("Black component body", "172328")
steel = material("Brushed aluminium", "c8d2cd", .68, .31)
gold = material("Exposed copper plating", "d5a453", .61)
pcb = material("Controller solder mask", "17595c", .12)
teal = material("Ocean enamel", "107e7b", .16)
relay_blue = material("Relay cap", "286c88")
brass = material("Brass conductor", "bf915c", .47)
orange = material("Vermilion signal insulation", "db704a")
red = material("Positive terminal cover", "bb473c")
cream = material("Silk screen", "fff3d6")
groups = {}
group = "Housing"


def add(obj, name, mat):
    obj.name = name
    obj.data.materials.append(mat)
    groups.setdefault(group, []).append(obj)
    return obj


def block(name, xyz, dims, mat, bevel=.025, segments=2):
    bpy.ops.mesh.primitive_cube_add(size=1, location=xyz)
    obj = bpy.context.object
    obj.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        mod = obj.modifiers.new("Edge radius", "BEVEL")
        mod.width = bevel
        mod.segments = segments
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return add(obj, name, mat)


def disc(name, xyz, radius, depth, mat, vertices=20):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=xyz)
    obj = bpy.context.object
    for face in obj.data.polygons:
        face.use_smooth = len(face.vertices) == 4
    return add(obj, name, mat)


def silk(value, x, y, z, size, mat=cream):
    font = bpy.data.curves.new("Identification", "FONT")
    font.body = value
    font.size = size
    font.align_x = "CENTER"
    font.align_y = "CENTER"
    font.resolution_u = 3
    obj = bpy.data.objects.new(value, font)
    bpy.context.collection.objects.link(obj)
    obj.location = (x, y, z)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    add(obj, value, mat)


def harness(name, points, mat, radius=.022):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 4
    curve.bevel_depth = radius
    curve.bevel_resolution = 2
    spline = curve.splines.new("BEZIER")
    spline.bezier_points.add(len(points) - 1)
    for knot, point in zip(spline.bezier_points, points):
        knot.co = point
        knot.handle_left_type = "AUTO"
        knot.handle_right_type = "AUTO"
    # Keep each bend between the knot heights so long leads cannot dip through the plate.
    handles = [(p.handle_left.copy(), p.handle_right.copy()) for p in spline.bezier_points]
    for i, (knot, (left, right)) in enumerate(zip(spline.bezier_points, handles)):
        knot.handle_left_type = knot.handle_right_type = "FREE"
        for handle, other in [(left, points[max(0, i - 1)]), (right, points[min(len(points) - 1, i + 1)])]:
            low, high = sorted((knot.co.z, other[2]))
            handle.z = min(high, max(low, handle.z))
        knot.handle_left, knot.handle_right = left, right
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    add(obj, name, mat)


def screw(x, y, z, radius=.052):
    disc("Fastener", (x, y, z), radius, .025, steel, 12)
    block("Drive slot", (x, y, z + .013), (radius * 1.18, .015, .004), dark, .002)


def tray_rail(name, cx, cy, width, depth):
    block(name, (cx, cy, .268), (width, depth, .248), ivory, .048, 3)


# The internal plate is visible between components, so the shape reads as an open tray.
block("Bottom shoe", (0, 0, .077), (4.25, 2.58, .154), dark, .075, 4)
block("Casting", (0, 0, .136), (4.30, 2.64, .132), ivory, .065, 4)
block("Backing", (0, 0, .202), (4.05, 2.38, .075), floor, .035)
tray_rail("Rear flange", 0, 1.246, 4.26, .14)
tray_rail("Front flange", 0, -1.246, 4.26, .14)
tray_rail("Left flange", -2.065, 0, .14, 2.42)
tray_rail("Right flange", 2.065, 0, .14, 2.42)
for sx in (-1, 1):
    for sy in (-1, 1):
        x, y = 1.923 * sx, 1.096 * sy
        block("Boss", (x, y, .27), (.244, .214, .116), ivory, .055)
        screw(x, y, .337)
# Frontal product identifier on a recessed strip.
block("Face strip", (0, -1.319, .223), (2.86, .018, .067), teal, .008)
for x in (-1.72, 1.72):
    block("Latch", (x, -1.313, .265), (.23, .047, .156), dark, .019)

group = "Controller_ESP32"
cx, cy = -1.19, .11
for dx in (-.292, .292):
    for dy in (-.56, .56):
        disc("Standoff", (cx + dx, cy + dy, .286), .050, .101, brass, 12)
block("Dev board", (cx, cy, .352), (.74, 1.42, .049), pcb, .023, 3)
# The segmented gold PCB antenna is exposed at the rear of the module.
block("RF substrate", (cx, cy + .31, .397), (.49, .69, .05), pcb, .009)
block("Antenna feed", (cx, cy + .526, .425), (.40, .025, .008), gold, .002)
for offset in (-.18, -.09, 0, .09, .18):
    block("Printed antenna", (cx + offset, cy + .572, .425), (.022, .107, .008), gold, .002)
block("RF shield", (cx, cy + .173, .436), (.475, .52, .105), steel, .027, 3)
silk("ESP32", cx, cy + .163, .490, .111, dark)
for side in (-1, 1):
    block("Header", (cx + side * .296, cy, .410), (.084, 1.11, .077), charcoal, .009)
    for n in range(12):
        y = cy - .469 + n * .085
        block("Header contact", (cx + side * .296, y, .453), (.038, .039, .02), gold, .003)
for dx in (-.18, .18):
    block("Button", (cx + dx, cy - .401, .413), (.11, .125, .077), steel, .011)
    disc("Tactile cap", (cx + dx, cy - .401, .46), .034, .027, dark, 12)
block("UART IC", (cx, cy - .231, .403), (.16, .171, .061), charcoal, .011)
block("USB shell", (cx, cy - .648, .436), (.23, .193, .112), steel, .025)
block("USB port", (cx, cy - .745, .435), (.166, .009, .058), charcoal, .013)
for dx, dy in [(-.103, -.075), (.10, -.11), (.085, -.32)]:
    block("Passives", (cx + dx, cy + dy, .393), (.047, .074, .03), brass, .004)
silk("CONTROLE", cx, -.911, .241, .116, dark)

group = "Lock_relay"
cx, cy = -.185, .48
block("Isolation board", (cx, cy, .309), (.71, .95, .072), pcb, .035)
block("Relay potting", (cx, cy + .129, .461), (.565, .474, .245), relay_blue, .034, 3)
silk("RELÉ", cx, cy + .125, .585, .125)
block("Terminal block", (cx, cy - .252, .420), (.579, .197, .169), teal, .018)
for dx in (-.191, 0, .191):
    screw(cx + dx, cy - .25, .512, .048)
    block("Terminal entry", (cx + dx, cy - .353, .417), (.095, .012, .069), charcoal, .009)
for x in (cx - .286, cx + .286):
    screw(x, cy + .401, .350, .027)

group = "DHT22_optional"
cx, cy = -.113, -.590
block("Sensor carrier", (cx, cy, .289), (.532, .631, .051), pcb, .021)
block("Vented DHT22 casing", (cx, cy + .025, .395), (.438, .461, .177), ivory, .024)
for ix in range(4):
    for iy in range(4):
        block("Air grille", (cx + (ix - 1.5) * .092, cy + .022 + (iy - 1.5) * .089, .484),
              (.060, .051, .007), dark, .007)
for dx in (-.106, -.035, .035, .106):
    block("Lead", (cx + dx, cy - .233, .342), (.023, .106, .024), steel, .003)
silk("DHT22", cx, -.995, .241, .102, dark)

group = "Battery"
cx, cy = 1.078, .559
block("Battery mounting cradle", (cx, cy, .295), (1.430, .861, .122), dark, .053, 3)
block("Battery housing", (cx, cy, .482), (1.318, .787, .366), charcoal, .048, 3)
block("Battery lid", (cx, cy, .660), (1.337, .804, .096), dark, .037)
block("Pack label", (cx, cy + .028, .709), (.716, .419, .01), teal, .015)
silk("BATERIA", cx, cy + .031, .715, .126)
for dx, color in [(-.489, red), (.489, charcoal)]:
    block("Terminal guard", (cx + dx, cy - .268, .72), (.181, .182, .08), color, .023)
    disc("Terminal post", (cx + dx, cy - .253, .77), .046, .045, steel, 12)

group = "Door_reed_switch"
cx, cy = 1.071, -.624
block("Contact display mount", (cx, cy, .28), (1.371, .647, .082), dark, .033, 3)
for dy in (-.130, .147):
    block("Contact enclosure", (cx, cy + dy, .37), (1.093, .186, .144), ivory, .036, 3)
    for dx in (-.452, .452):
        screw(cx + dx, cy + dy, .444, .027)
    block("Alignment mark", (cx, cy + dy, .444), (.044, .115, .007), teal, .004)
silk("CONTATO DA PORTA", cx, -1.026, .241, .102, dark)

# The low looms illustrate grouping only, not an installation wiring diagram.
group = "Cable_looms"
for offset, color in [(-.035, orange), (.035, dark)]:
    harness("Controller loom", [(-.864, .41 + offset, .439), (-.736, .44 + offset, .324),
            (-.630, .83 + offset, .274), (-.489, .86 + offset, .301)], color, .019)
    harness("Sensor loom", [(-.885, -.263 + offset, .429), (-.617, -.263 + offset, .270),
            (-.539, -.416 + offset, .277), (-.377, -.422 + offset, .292)], color, .017)
    harness("Magnetic contact cable", [(.55, -.473 + offset, .375), (.413, -.425 + offset, .311),
            (.325, -.243 + offset, .270), (.18, -.156 + offset, .263),
            (.077, .075 + offset, .330)], color, .016)
for y, color, dx in [(.035, red, -.489), (-.035, charcoal, .489)]:
    x = 1.078 + dx
    harness("Battery lead", [(x, .298, .765), (x + .035, .115, .738),
            (x + .050, .078 + y, .543), (x + .012, .048 + y, .309),
            (.49, -.018 + y, .290), (.106, .16 + y, .389)], color, .023)

# Join by component for a small draw-call budget and stable node names.
for name, objects in groups.items():
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    joined = bpy.context.object
    joined.name = name
    joined.data.name = name
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")

OUTPUT.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format="GLB", export_yup=True,
                          export_texcoords=False, export_tangents=False, export_animations=False,
                          export_extras=False, export_cameras=False, export_lights=False)
