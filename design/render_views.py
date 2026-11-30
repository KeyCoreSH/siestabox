"""Render the three static tour views with blender -b -P design/render_views.py."""
from math import cos, radians, sin
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector


ASSETS = Path(__file__).resolve().parents[1] / "frontend" / "assets" / "models"


def area_light(location, power, size, color, target):
    bpy.ops.object.light_add(type="AREA", location=location)
    light = bpy.context.object
    light.data.energy = power
    light.data.shape = "DISK"
    light.data.size = size
    light.data.color = color
    light.rotation_euler = (target - light.location).to_track_quat("-Z", "Y").to_euler()


def save_poster(scene, name):
    # Feather the translucent studio shadow into the page, even on a dotted background.
    from tempfile import TemporaryDirectory

    with TemporaryDirectory() as tmp:
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = "RGBA"
        scene.render.filepath = str(Path(tmp) / "render.png")
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(scene.render.filepath)
        width, height = img.size
        pixels = np.empty(width * height * 4, dtype=np.float32)
        img.pixels.foreach_get(pixels)
        rgba = pixels.reshape(height, width, 4)
        x = np.linspace(-1, 1, width)
        y = np.linspace(-1, 1, height)
        edge = np.minimum((1 - np.abs(x)) / .23, (1 - np.abs(y[:, None])) / .23)
        fade = np.clip(edge, 0, 1)
        # Keep opaque product geometry intact to the edge of the frame.
        rgba[:, :, 3] *= np.where(rgba[:, :, 3] < .94, fade * fade * (3 - 2 * fade), 1)
        img.pixels.foreach_set(pixels)
        # The PNG already contains Blender's view transform.
        scene.view_settings.view_transform = "Standard"
        scene.render.image_settings.file_format = "WEBP"
        scene.render.image_settings.quality = 89
        img.save_render(str(ASSETS / (name + ".webp")), scene=scene)


def render(name, model, azimuth, elevation):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=str(ASSETS / model))
    for obj in scene.objects:
        if name == "interior" and obj.name.startswith("Shell_"):
            obj.hide_render = True

    points = [obj.matrix_world @ Vector(corner)
              for obj in scene.objects if obj.type == "MESH" and not obj.hide_render
              for corner in obj.bound_box]
    azimuth, elevation = radians(azimuth), radians(elevation)
    direction = Vector((sin(azimuth)*cos(elevation), -cos(azimuth)*cos(elevation), sin(elevation)))
    bpy.ops.object.camera_add(location=direction * 12)
    camera = bpy.context.object
    camera.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
    axes = camera.rotation_euler.to_matrix()
    right, up = axes.col[0], axes.col[1]
    x = [point.dot(right) for point in points]
    y = [point.dot(up) for point in points]
    target = right * ((max(x) + min(x))/2) + up * ((max(y) + min(y))/2)
    camera.location = target + direction * 12
    camera.data.type = "ORTHO"
    aspect = 4/3
    camera.data.ortho_scale = max(max(x) - min(x), (max(y) - min(y))*aspect) * 1.12
    scene.camera = camera

    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, min(p.z for p in points)-0.004))
    bpy.context.object.is_shadow_catcher = True
    scene.world = bpy.data.worlds.new("Studio")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.8, 0.87, 1.0, 1)
    scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0.45
    area_light((-3.5, -4.5, 7), 750, 5, (1, 0.94, 0.83), target)
    area_light((5, 1, 5.5), 550, 4, (0.81, 0.9, 1), target)
    area_light((-2, 5, 4), 400, 3, (1, 0.96, 0.9), target)

    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = 960, 720
    scene.render.resolution_percentage = 100
    save_poster(scene, name)


render("exterior", "siesta-box.glb", 35, 20)
render("interior", "siesta-box.glb", 56, 31)
render("iot", "siesta-iot.glb", 18, 50)
