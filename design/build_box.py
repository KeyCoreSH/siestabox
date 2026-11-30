"""Build the conceptual Siesta Box. Run: blender -b -P design/build_box.py

Blender uses Z-up. The entrance faces -Y and the removable side faces +X.
The exported glTF uses Y-up and the entrance faces +Z.
"""
from collections import defaultdict
from math import radians
from pathlib import Path

import bpy

OUTPUT = Path(__file__).resolve().parents[1] / "frontend/assets/models/siesta-box.glb"
bpy.ops.wm.read_factory_settings(use_empty=True)
groups = defaultdict(list)


def material(name, color, roughness=0.48, metallic=0, glow=0):
    """Accept sRGB hex values so paint and upholstery are easy to adjust."""
    values = [int(color[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    linear = [v / 12.92 if v < 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in values]
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*linear, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = mat.diffuse_color
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    if glow:
        shader.inputs["Emission Color"].default_value = mat.diffuse_color
        shader.inputs["Emission Strength"].default_value = glow
    return mat


ivory = material("Pearl powder coat", "E4DFCF", 0.42, 0.14)
pale = material("Porcelain soffit", "F2EFE4")
alloy = material("Satin aluminium", "B3B9B4", 0.36, 0.6)
anthracite = material("Graphite frame", "2B393B", 0.37, 0.25)
recess = material("Graphite seals", "192527", 0.62)
teal = material("Lagoon enamel", "1A625F", 0.34, 0.16)
mint = material("Sea glass accent", "86D0B9", 0.4)
smoke = material("Privacy glazing", "32585A", 0.17, 0.35)
led = material("Reader indicator", "8BE7C2", 0.38, glow=0.55)
wood = material("Oiled birch", "BB9670", 0.73)
flax = material("Linen upholstery", "C4BCA7", 0.94)
linen = material("Cotton duvet", "EFE9DA", 0.91)
blanket = material("Woven throw", "688E80", 0.95)
warm = material("Warm reading lamp", "FFE5AB", 0.45, glow=0.65)


def finish(obj, group, mat):
    obj.data.materials.append(mat)
    groups[group].append(obj)
    return obj


def block(group, pos, size, mat, radius=0, segments=3):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
    obj = bpy.context.object
    obj.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if radius:
        bevel = obj.modifiers.new("Machined edges", 'BEVEL')
        bevel.width = radius
        bevel.segments = segments
        bevel.harden_normals = True
        bpy.ops.object.modifier_apply(modifier=bevel.name)
        normals = obj.modifiers.new("Face normals", 'WEIGHTED_NORMAL')
        bpy.ops.object.modifier_apply(modifier=normals.name)
    return finish(obj, group, mat)


def lettering(group, content, pos, size, mat, on_side=False):
    # Blender's bundled font keeps the exported labels portable and reproducible.
    bpy.ops.object.text_add(location=pos)
    obj = bpy.context.object
    obj.data.body = content
    obj.data.size = size
    obj.data.space_character = 1.05
    obj.data.resolution_u = 3
    obj.rotation_euler = (radians(90), 0, radians(90) if on_side else 0)
    bpy.ops.object.convert(target='MESH')
    return finish(obj, group, mat)


def build_frame():
    group = "Plinth"
    for x in (-0.86, 0.86):
        for y in (-1.16, 1.16):
            block(group, (x, y, 0.067), (0.31, 0.42, 0.134), recess, 0.028)
    block(group, (0, 0, 0.17), (2.43, 3.18, 0.20), anthracite, 0.075, 5)
    block(group, (0, 0, 0.28), (2.48, 3.24, 0.085), alloy, 0.036)
    block("Interior", (0, 0, 0.324), (2.34, 3.08, 0.05), wood, 0.02)
    for y in (-1.15, -0.78, -0.41, -0.04, 0.33, 0.70, 1.07):
        block("Interior", (0, y, 0.349), (2.30, 0.004, 0.002), flax)
    block("Back", (0, 1.55, 1.32), (2.46, 0.12, 2.08), ivory, 0.042, 4)
    block("Back", (0, 1.48, 1.37), (2.24, 0.035, 1.9), pale, 0.028)
    block("FixedSide", (-1.17, 0, 1.32), (0.13, 3.15, 2.09), ivory, 0.044, 4)
    block("FixedSide", (-1.095, 0, 1.35), (0.036, 2.99, 1.95), pale, 0.02)
    for x in (-1.165, 1.165):
        for y in (-1.51, 1.51):
            # The right-hand front pillar is removed with the side for the cutaway.
            group = "Shell_Side" if x > 0 and y < 0 else "Frame"
            block(group, (x, y, 1.34), (0.135, 0.155, 2.14), alloy, 0.031)
    group = "Shell_Roof"
    block(group, (0, 0, 2.352), (2.48, 3.23, 0.102), recess, 0.047, 5)
    block(group, (0, 0, 2.431), (2.50, 3.28, 0.128), ivory, 0.061, 6)
    block(group, (0, 0.14, 2.501), (1.83, 2.45, 0.033), alloy, 0.016)
    block(group, (0, 0.14, 2.522), (1.74, 2.36, 0.023), pale, 0.011)
    for x in (-0.62, -0.31, 0, 0.31, 0.62):
        block(group, (x, 0.14, 2.541), (0.024, 2.25, 0.025), ivory, 0.011)


def build_front():
    # Offset door with recessed glazing and a vertical pull. The service pier on
    # the right is separate, so the entrance stays visible in the cutaway.
    group = "Entrance"
    x = -0.29
    block(group, (-0.998, -1.546, 1.32), (0.38, 0.125, 2.08), ivory, 0.037)
    block(group, (x, -1.552, 2.20), (1.13, 0.13, 0.28), ivory, 0.033)
    block(group, (x, -1.55, 1.22), (1.06, 0.136, 1.89), anthracite, 0.053, 5)
    block(group, (x, -1.615, 1.224), (0.963, 0.055, 1.785), teal, 0.033, 5)
    block(group, (x, -1.645, 1.636), (0.701, 0.018, 0.68), recess, 0.034)
    block(group, (x, -1.657, 1.636), (0.66, 0.009, 0.64), smoke, 0.031)
    block(group, (x, -1.648, 0.482), (0.84, 0.02, 0.18), alloy, 0.012)
    for z in (0.95, 1.21):
        block(group, (0.077, -1.675, z), (0.035, 0.1, 0.036), anthracite, 0.011)
    block(group, (0.077, -1.72, 1.08), (0.040, 0.048, 0.34), alloy, 0.019, 5)
    for z in (0.49, 1.22, 1.94):
        block(group, (-0.77, -1.644, z), (0.023, 0.029, 0.088), alloy, 0.01)
    # Reed switch: a pair of slim capsules across the door/frame seam.
    for z in (2.102, 2.156):
        block("DoorSensor", (0.012, -1.649, z), (0.14, 0.031, 0.035), pale, 0.012)
    group = "Shell_Facade"
    block(group, (0.71, -1.54, 1.32), (0.937, 0.14, 2.08), ivory, 0.04, 5)
    lettering(group, "SIESTA BOX", (0.371, -1.616, 2.086), 0.098, anthracite)
    block(group, (0.393, -1.614, 1.995), (0.055, 0.008, 0.012), teal)
    lettering(group, "01", (0.36, -1.616, 1.704), 0.285, teal)
    for z in (0.55, 0.584, 0.618, 0.652, 0.686):
        block(group, (0.679, -1.619, z), (0.48, 0.014, 0.015), anthracite, 0.007)
    # Reader sits on the door jamb and remains in both views.
    block("AccessReader", (0.289, -1.615, 1.27), (0.16, 0.096, 0.258), anthracite, 0.028)
    block("AccessReader", (0.289, -1.663, 1.28), (0.113, 0.011, 0.157), recess, 0.013)
    block("AccessReader", (0.289, -1.672, 1.288), (0.072, 0.009, 0.059), smoke, 0.009)
    block("AccessReader", (0.289, -1.672, 1.206), (0.062, 0.008, 0.010), led, 0.004)
    block("Entrance", (0.265, -1.514, 1.32), (0.128, 0.18, 2.08), ivory, 0.02)


def build_side():
    group = "Shell_Side"
    block(group, (1.175, 0, 1.32), (0.115, 3.18, 2.08), ivory, 0.044, 5)
    # Long strip of sight/privacy glazing with two mullions, flush gasket,
    # bottom-channel trim and a separate side service hatch.
    block(group, (1.237, -0.17, 1.62), (0.042, 2.42, 0.714), anthracite, 0.020)
    for middle, length in ((-0.933, 0.787), (-0.134, 0.756), (0.629, 0.720)):
        block(group, (1.261, middle, 1.62), (0.012, length, 0.61), smoke, 0.006)
    block(group, (1.255, -0.170, 1.223), (0.056, 2.53, 0.056), alloy, 0.020)
    # A small service access panel with a ribbed anodised face and captive latches.
    block(group, (1.234, 1.309, 1.32), (0.018, 0.373, 1.84), anthracite, 0.009)
    block(group, (1.244, 1.309, 1.32), (0.020, 0.348, 1.807), teal, 0.008)
    for i in range(24):
        block(group, (1.259, 1.313, 0.62 + i * 0.058), (0.013, 0.270, 0.013), mint, 0.005)
    for z in (0.498, 2.13):
        block(group, (1.263, 1.309, z), (0.018, 0.071, 0.022), alloy, 0.008)
    for i in range(11):
        block(group, (1.235, -1.313 + i * 0.221, 0.763), (0.021, 0.014, 0.69), ivory, 0.006)
    lettering(group, "SIESTA   /   01", (1.237, -1.306, 2.104), 0.112, anthracite, on_side=True)


def build_interior():
    group = "Interior"
    # Single berth along the far wall. Its timber apron is visible through the
    # open side, with separate mattress, duvet, textured throw and pillows.
    block(group, (-0.50, 0.32, 0.477), (1.05, 2.20, 0.27), recess, 0.059)
    block(group, (-0.50, 0.32, 0.650), (1.15, 2.27, 0.26), wood, 0.050, 4)
    block(group, (-0.50, 0.32, 0.832), (1.08, 2.18, 0.20), linen, 0.094, 6)
    block(group, (-0.50, -0.002, 0.922), (1.115, 1.56, 0.109), linen, 0.052, 5)
    block(group, (-0.50, -0.397, 0.977), (1.124, 0.50, 0.064), blanket, 0.031, 4)
    for y in (-0.606, -0.588, -0.219, -0.202):
        block(group, (-0.50, y, 1.009), (1.058, 0.009, 0.003), mint)
    pillow = block(group, (-0.50, 1.026, 0.982), (0.737, 0.433, 0.165), linen, 0.08, 7)
    pillow.rotation_euler = (radians(7), 0, radians(-3))
    block(group, (-0.50, 1.424, 1.10), (1.20, 0.084, 1.26), wood, 0.044, 5)
    for x in (-0.86, -0.50, -0.14):
        block(group, (x, 1.362, 1.229), (0.34, 0.09, 0.666), flax, 0.043, 5)
    # Built-in reading rail, shelf and personal-items cubby on the back wall.
    block(group, (-0.50, 1.347, 1.844), (1.08, 0.107, 0.057), anthracite, 0.018)
    block(group, (-0.50, 1.285, 1.835), (0.955, 0.009, 0.021), warm, 0.004)
    block(group, (0.517, 1.365, 1.05), (0.518, 0.255, 0.064), wood, 0.028)
    block(group, (0.517, 1.434, 1.23), (0.53, 0.043, 0.41), teal, 0.020)
    block(group, (0.52, 1.4, 1.224), (0.172, 0.029, 0.077), alloy, 0.013)
    for x in (0.478, 0.554):
        block(group, (x, 1.381, 1.22), (0.046, 0.011, 0.026), recess, 0.004)
    # Slatted interior wall and reading light recessed into the side.
    for i in range(12):
        block(group, (-1.061, -0.825 + i * 0.164, 1.40), (0.026, 0.024, 1.41), wood, 0.008)
    block(group, (-1.031, 0.20, 1.917), (0.050, 2.23, 0.064), wood, 0.019)
    block(group, (-1.000, 0.20, 1.909), (0.009, 2.08, 0.020), warm, 0.004)
    # Vented ambient-sensor housing mounted away from the reading light.
    block("ClimateSensor", (0.855, 1.430, 1.71), (0.212, 0.065, 0.167), pale, 0.027)
    for x in (0.791, 0.823, 0.855, 0.887, 0.919):
        block("ClimateSensor", (x, 1.394, 1.718), (0.011, 0.009, 0.076), anthracite, 0.003)


def export():
    # Joining per assembly/material keeps the GLB small and lets the viewer
    # toggle the shell with a simple name-prefix check.
    for group, meshes in groups.items():
        bpy.ops.object.select_all(action='DESELECT')
        for obj in meshes:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        if len(meshes) > 1:
            bpy.ops.object.join()
        obj = bpy.context.object
        obj.name = group
        obj.data.name = group
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format='GLB', export_yup=True,
                              export_texcoords=False, export_animations=False)


build_frame()
build_front()
build_side()
build_interior()
export()
