import {
  Box3, CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const openAngle = -Math.PI * 0.235;
const boltTravel = 0.80;

function finish(color, metalness = 0.12, roughness = 0.44) {
  return new MeshStandardMaterial({ color, metalness, roughness });
}

function box(parent, material, x, y, z, width, height, depth, bevel = 0.015) {
  const geometry = new RoundedBoxGeometry(width, height, depth, 2, bevel);
  const piece = new Mesh(geometry, material);
  piece.position.set(x, y, z);
  piece.castShadow = true;
  piece.receiveShadow = true;
  parent.add(piece);
  return piece;
}

function cylinder(parent, material, x, y, z, radius, length, axis) {
  const piece = new Mesh(new CylinderGeometry(radius, radius, length, 24), material);
  piece.position.set(x, y, z);
  if (axis === 'x') piece.rotation.z = Math.PI / 2;
  if (axis === 'z') piece.rotation.x = Math.PI / 2;
  piece.castShadow = true;
  piece.receiveShadow = true;
  parent.add(piece);
  return piece;
}

function marking(parent, text, x, y, z, width, height, color = '#e2f5f1') {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = Math.round(canvas.width * height / width);
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold ' + Math.round(canvas.height * 0.83) + 'px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const ink = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
  const plate = new Mesh(new PlaneGeometry(width, height), ink);
  plate.position.set(x, y, z);
  parent.add(plate);
}

function screw(parent, metal, dark, x, y, z) {
  cylinder(parent, metal, x, y, z, 0.048, 0.019, 'z');
  const slot = box(parent, dark, x, y, z + 0.012, 0.056, 0.012, 0.006, 0.002);
  slot.rotation.z = Math.PI / 5;
}

function unknownMarker(parent, dark, x, y, z) {
  const marker = new Group();
  marker.position.set(x, y, z);
  parent.add(marker);
  cylinder(marker, dark, 0, 0, 0, 0.121, 0.034, 'z');
  marking(marker, '?', 0, 0.002, 0.019, 0.175, 0.203);
  return marker;
}

// Each channel has its own previous sample and clock. Losing one signal hides
// that component immediately while the other can still move independently.
function motion(duration) {
  let value = 0;
  let from = 0;
  let to = 0;
  let known = null;
  let start = 0;
  let moving = false;

  function sample(now) {
    if (moving) {
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      value = from + (to - from) * t * t * (3 - 2 * t);
      moving = t < 1;
    }
    return value;
  }

  return {
    set(next, animate, now) {
      if (next === known && animate) return;
      sample(now);
      from = value;
      to = next === true ? 1 : 0;
      moving = animate && known !== null && next !== null && from !== to;
      known = next;
      start = now;
      if (!moving) value = to;
    },
    sample,
    get moving() { return moving; }
  };
}

export function createLockModel() {
  const model = new Group();
  model.name = 'LockCutaway';
  const metal = finish(0xc4d0d2, 0.72, 0.30);
  const machined = finish(0x86adaf, 0.64, 0.32);
  const dark = finish(0x243638, 0.32);
  const gasket = finish(0x152326, 0.06, 0.65);
  const enamel = finish(0x296664, 0.23);
  const body = finish(0xe1e3d8, 0.20);
  const copper = finish(0xc88c58, 0.62, 0.34);
  const cyan = finish(0x38c8c1, 0.25, 0.35);

  // The moving door's local coordinates match the jamb when it is closed.
  // Its hinge pin is fixed in the frame.
  const hingeX = -1.90;
  const pivot = new Group();
  pivot.position.x = hingeX;
  model.add(pivot);
  const moving = new Group();
  moving.position.x = -hingeX;
  pivot.add(moving);
  const leaf = new Group();
  const actuator = new Group();
  moving.add(leaf, actuator);

  box(model, dark, hingeX - 0.12, 0.94, -0.13, 0.29, 1.72, 0.32, 0.036);
  cylinder(model, machined, hingeX, 0.95, 0.08, 0.089, 1.60, 'y');
  for (const y of [0.32, 1.48]) {
    cylinder(model, metal, hingeX, y, 0.08, 0.116, 0.30, 'y');
  }
  box(leaf, enamel, -0.66, 0.96, 0, 2.47, 1.55, 0.26, 0.060);
  box(leaf, body, -0.64, 0.951, -0.10, 2.50, 1.64, 0.14, 0.045);
  box(leaf, machined, 0.55, 0.97, 0.005, 0.095, 1.61, 0.27, 0.023);
  box(leaf, dark, -1.761, 0.9, 0.131, 0.18, 0.86, 0.07);
  for (const y of [0.58, 1.22]) screw(leaf, metal, gasket, -1.761, y, 0.172);
  marking(leaf, 'ATUADOR', -0.95, 1.509, 0.132, 0.89, 0.14);

  // Cutaway housing and solenoid. The missing front cover exposes a copper
  // winding, guide bush and a sliding deadbolt in the horizontal channel.
  box(actuator, dark, -0.45, 0.98, 0.19, 1.98, 0.75, 0.14, 0.045);
  box(actuator, gasket, -0.42, 0.98, 0.277, 1.75, 0.55, 0.052, 0.021);
  for (const y of [0.643, 1.317]) {
    box(actuator, machined, -0.445, y, 0.355, 1.99, 0.075, 0.32, 0.023);
    for (const x of [-1.347, 0.438]) screw(actuator, metal, gasket, x, y, 0.52);
  }
  box(actuator, machined, -1.394, 0.98, 0.355, 0.093, 0.66, 0.32);
  cylinder(actuator, copper, -0.952, 0.978, 0.414, 0.192, 0.52, 'x');
  for (let i = 0; i < 12; i++) {
    cylinder(actuator, copper, -1.189 + i * 0.043, 0.978, 0.414, 0.209, 0.023, 'x');
  }
  for (const x of [-1.243, -0.655]) {
    cylinder(actuator, dark, x, 0.978, 0.414, 0.236, 0.062, 'x');
  }

  const piston = cylinder(actuator, machined, -0.11, 0.978, 0.414, 0.064, 1.14, 'x');
  const bolt = new Group();
  actuator.add(bolt);
  box(bolt, metal, 0.057, 0.978, 0.414, 1.062, 0.235, 0.212, 0.055);
  box(bolt, cyan, 0.529, 0.978, 0.414, 0.105, 0.249, 0.225, 0.03);
  for (const x of [-0.52, 0.345]) {
    // A cutaway guide with a lower saddle, leaving the top of the shaft visible.
    box(actuator, machined, x, 0.817, 0.414, 0.15, 0.102, 0.37, 0.025);
    box(actuator, metal, x, 0.938, 0.57, 0.15, 0.255, 0.060, 0.024);
  }

  // The strike and reed are fixed to the jamb. The magnet belongs to the leaf.
  box(model, body, 1.45, 0.98, -0.055, 0.79, 1.81, 0.40, 0.042);
  box(model, enamel, 1.45, 0.98, 0.151, 0.75, 1.73, 0.071, 0.03);
  marking(model, 'BATENTE', 1.45, 1.64, 0.19, 0.62, 0.113);
  box(model, dark, 1.39, 0.978, 0.196, 0.69, 0.81, 0.065, 0.025);
  box(model, gasket, 1.427, 0.978, 0.309, 0.53, 0.335, 0.175, 0.018);
  for (const y of [0.740, 1.215]) {
    box(model, metal, 1.33, y, 0.367, 0.622, 0.146, 0.34, 0.028);
    screw(model, machined, gasket, 1.54, y, 0.539);
  }
  box(model, machined, 1.625, 0.978, 0.367, 0.12, 0.47, 0.34, 0.018);

  box(leaf, machined, 0.561, 1.54, 0.124, 0.398, 0.085, 0.135, 0.02);
  box(leaf, dark, 0.687, 1.54, 0.197, 0.309, 0.16, 0.15, 0.037);
  box(leaf, cyan, 0.797, 1.54, 0.275, 0.035, 0.109, 0.014, 0.006);
  box(model, dark, 1.061, 1.54, 0.197, 0.30, 0.157, 0.15, 0.035);
  box(model, cyan, 0.953, 1.54, 0.275, 0.035, 0.109, 0.014, 0.006);

  const missingDoor = unknownMarker(model, dark, -1.68, 1.55, 0.235);
  const missingBolt = unknownMarker(actuator, dark, -0.038, 0.978, 0.57);
  const doorMotion = motion(430);
  const boltMotion = motion(280);

  function update(now) {
    pivot.rotation.y = openAngle * doorMotion.sample(now);
    bolt.position.x = boltTravel * boltMotion.sample(now);
    return doorMotion.moving || boltMotion.moving;
  }

  function setState({ doorOpen = null, locked = null } = {}, animate = false, now = 0) {
    const door = typeof doorOpen === 'boolean' ? doorOpen : null;
    const lock = typeof locked === 'boolean' ? locked : null;
    leaf.visible = door !== null;
    missingDoor.visible = !leaf.visible;
    piston.visible = bolt.visible = lock !== null;
    missingBolt.visible = !bolt.visible;
    // Present a detached mechanism when the door sensor is missing. This keeps
    // a confirmed bolt state visible without suggesting the door is closed.
    actuator.position.z = door === null ? 0.54 : 0;
    doorMotion.set(door, animate, now);
    boltMotion.set(lock, animate, now);
    update(now);
  }

  setState();
  // Keep the view steady across updates, including when a part disappears.
  const bounds = new Box3(new Vector3(-2.17, 0.07, -0.255), new Vector3(1.85, 1.89, 1.52));
  return { model, bounds, update, setState };
}
