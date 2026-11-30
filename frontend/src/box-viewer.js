import {
  ACESFilmicToneMapping, Box3, DirectionalLight, HemisphereLight, Mesh,
  OrthographicCamera, PCFShadowMap, PlaneGeometry, PMREMGenerator,
  Scene, ShadowMaterial, Vector3, WebGLRenderer
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createLockModel } from './lock-model.js';

const radians = degrees => degrees * Math.PI / 180;
const cabinUrl = '/assets/models/siesta-box.glb';
const views = {
  exterior: { url: cabinUrl, yaw: radians(35), pitch: radians(21) },
  interior: { url: cabinUrl, yaw: radians(59), pitch: radians(27) },
  iot: { url: '/assets/models/siesta-iot.glb', yaw: radians(19), pitch: radians(52) },
  lock: { yaw: radians(15), pitch: radians(19) }
};

function visibleBounds(model) {
  model.updateMatrixWorld(true);
  const bounds = new Box3();
  const part = new Box3();
  model.traverseVisible(node => {
    if (!node.isMesh) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    part.copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld);
    bounds.union(part);
  });
  return bounds;
}

function releaseModel(model) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  model.traverse(node => {
    if (!node.isMesh) return;
    geometries.add(node.geometry);
    for (const material of [].concat(node.material)) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value?.isTexture) textures.add(value);
      }
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  for (const texture of textures) {
    texture.dispose();
    texture.source.data?.close?.();
  }
}

// Fit the projected bounding box to both dimensions of an orthographic viewport.
function frameHeight(size, yaw, pitch, aspect) {
  const sin = Math.abs(Math.sin(yaw));
  const cos = Math.abs(Math.cos(yaw));
  const width = size.x * cos + size.z * sin;
  const depth = size.x * sin + size.z * cos;
  const height = size.y * Math.cos(pitch) + depth * Math.sin(pitch);
  return Math.max(height, width / aspect) * 1.13;
}

export async function createViewer(mount, onError) {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y pinch-zoom;cursor:grab;';
  canvas.setAttribute('aria-hidden', 'true');
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  const camera = new OrthographicCamera();
  const studio = new RoomEnvironment();
  const generator = new PMREMGenerator(renderer);
  let reflection;
  try {
    reflection = generator.fromScene(studio, 0.04, 0.1, 100, { size: 64 });
  } catch (error) {
    renderer.dispose();
    renderer.forceContextLoss();
    throw error;
  } finally {
    studio.dispose();
    generator.dispose();
  }
  scene.environment = reflection.texture;
  scene.environmentIntensity = 0.8;

  const key = new DirectionalLight(0xfff6e9, 2.0);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0003;
  key.shadow.normalBias = 0.005;
  key.shadow.radius = 9;
  const fill = new HemisphereLight(0xf3f5ff, 0xc6b8ae, 0.8);
  const floor = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ color: 0x30283d, opacity: 0.14 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(key, key.target, fill, floor);

  const loader = new GLTFLoader();
  const models = new Map();
  const center = new Vector3();
  const size = new Vector3();
  let lockModel;
  let currentModel;
  let currentView = views.exterior;
  let yaw = currentView.yaw;
  let pitch = currentView.pitch;
  let request = 0;
  let frame = 0;
  let viewportWidth = 0;
  let viewportHeight = 0;
  let disposed = false;
  let pointer;

  function draw(now) {
    frame = 0;
    const width = mount.clientWidth;
    const height = mount.clientHeight;
    if (!width || !height || !currentModel || disposed) return;
    if (viewportWidth !== width || viewportHeight !== height) {
      viewportWidth = width;
      viewportHeight = height;
      renderer.setSize(width, height, false);
    }
    const aspect = width / height;
    const span = Math.max(
      frameHeight(size, currentView.yaw, currentView.pitch, aspect),
      frameHeight(size, yaw, pitch, aspect)
    );
    camera.top = span / 2;
    camera.bottom = -camera.top;
    camera.right = camera.top * aspect;
    camera.left = -camera.right;
    const distance = size.length() * 2;
    camera.near = distance / 100;
    camera.far = distance * 3;
    camera.position.set(
      Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)
    ).multiplyScalar(distance).add(center);
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    const isLock = currentView === views.lock;
    const animating = isLock && lockModel.update(now);
    if (isLock) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    if (animating) invalidate();
  }

  function invalidate() {
    if (!disposed && !frame) frame = requestAnimationFrame(draw);
  }

  function reset() {
    yaw = currentView.yaw;
    pitch = currentView.pitch;
    invalidate();
  }

  function rotate(step) {
    yaw += step;
    invalidate();
  }

  function loadModel(url) {
    if (!models.has(url)) {
      const loading = loader.loadAsync(url).then(({ scene: model }) => {
        model.traverse(node => {
          if (node.isMesh) {
            node.castShadow = true;
            node.receiveShadow = true;
          }
        });
        return model;
      }).catch(error => {
        models.delete(url);
        throw error;
      });
      models.set(url, loading);
    }
    return models.get(url);
  }

  function lock() {
    if (!lockModel) lockModel = createLockModel();
    return lockModel;
  }

  function setLockState(state, { animate = false } = {}) {
    if (disposed) return;
    const inView = currentView === views.lock;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    lock().setState(state, animate && inView && !reduceMotion, performance.now());
    if (inView) invalidate();
  }

  async function show(name) {
    const view = views[name];
    if (!view) throw new Error('Vista desconhecida.');
    if (disposed) return;
    const ticket = ++request;
    let model;
    try {
      model = name === 'lock' ? lock().model : await loadModel(view.url);
    } catch (error) {
      if (disposed || ticket !== request) return;
      throw error;
    }
    if (disposed || ticket !== request) return;
    model.traverse(node => {
      if (node.name.startsWith('Shell_')) node.visible = name !== 'interior';
    });
    if (currentModel) scene.remove(currentModel);
    currentModel = model;
    currentView = view;
    scene.add(model);
    const bounds = name === 'lock' ? lockModel.bounds : visibleBounds(model);
    bounds.getCenter(center);
    bounds.getSize(size);

    const reach = size.length();
    floor.scale.setScalar(reach * 5);
    floor.position.set(center.x, bounds.min.y - reach * 0.001, center.z);
    key.position.copy(center).addScaledVector(new Vector3(-0.25, 2.1, 0.35), reach);
    key.target.position.copy(center);
    Object.assign(key.shadow.camera, {
      left: -reach, right: reach, bottom: -reach, top: reach, near: reach / 10, far: reach * 4
    });
    key.shadow.camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true;
    reset();
  }

  function startDrag(event) {
    if (!event.isPrimary || event.button !== 0) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = 'grabbing';
  }

  function drag(event) {
    if (pointer?.id !== event.pointerId) return;
    yaw -= (event.clientX - pointer.x) * 0.008;
    if (event.pointerType !== 'touch') {
      pitch = Math.max(radians(6), Math.min(radians(78), pitch + (event.clientY - pointer.y) * 0.006));
    }
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    invalidate();
  }

  function endDrag(event) {
    if (pointer?.id !== event.pointerId) return;
    pointer = undefined;
    canvas.style.cursor = 'grab';
  }

  const events = new AbortController();
  const listener = { signal: events.signal };
  canvas.addEventListener('pointerdown', startDrag, listener);
  canvas.addEventListener('pointermove', drag, listener);
  canvas.addEventListener('lostpointercapture', endDrag, listener);
  const observer = new ResizeObserver(invalidate);
  observer.observe(mount);
  mount.append(canvas);

  function dispose() {
    if (disposed) return;
    disposed = true;
    events.abort();
    observer.disconnect();
    cancelAnimationFrame(frame);
    for (const loading of models.values()) loading.then(releaseModel, () => {});
    models.clear();
    if (lockModel) releaseModel(lockModel.model);
    key.shadow.dispose();
    floor.geometry.dispose();
    floor.material.dispose();
    reflection.dispose();
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    canvas.remove();
  }

  canvas.addEventListener('webglcontextlost', () => {
    dispose();
    onError?.(new Error('A visualização 3D perdeu o contexto gráfico.'));
  }, listener);

  return { show, rotate, reset, setLockState, dispose };
}
