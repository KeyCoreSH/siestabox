const panel = document.querySelector('#tab-live');
const stage = document.querySelector('#lock-stage');
const mount = document.querySelector('#lock-canvas');
const orbit = document.querySelector('#lock-orbit');
const retry = document.querySelector('#lock-retry');
const label = document.querySelector('#lock-view-label');
let viewer;
let loading = false;
let lastUnit;

function applyReading(transition) {
  if (!viewer || !panel.classList.contains('active')) return;
  const { unit, door, bolt } = stage.dataset;
  viewer.setLockState({
    doorOpen: door === 'unknown' ? null : door === 'open',
    locked: bolt === 'unknown' ? null : bolt === 'locked'
  }, { animate: transition && unit === lastUnit && !document.hidden });
  lastUnit = unit;
}

function fallback() {
  viewer?.dispose();
  viewer = undefined;
  lastUnit = undefined;
  stage.dataset.renderer = '2d';
  label.textContent = 'Esquema em 2D';
  orbit.hidden = true;
  retry.hidden = false;
}

async function loadViewer() {
  if (!panel.classList.contains('active') || loading) return;
  if (viewer) {
    applyReading(false);
    return;
  }
  loading = true;
  retry.hidden = true;
  try {
    const { createViewer } = await import('/assets/box-viewer.bundle.js?v=0fd8b0daa8');
    viewer = await createViewer(mount, fallback);
    await viewer.show('lock');
    if (!viewer) return;
    applyReading(false);
    stage.dataset.renderer = '3d';
    label.textContent = 'Tranca em corte · 3D';
    orbit.hidden = false;
  } catch {
    fallback();
  } finally {
    loading = false;
  }
}

function syncTab() {
  if (!retry.hidden) return;
  loadViewer();
}

stage.addEventListener('lockstatechange', () => applyReading(true));
new MutationObserver(syncTab).observe(panel, { attributes: true, attributeFilter: ['class'] });
orbit.addEventListener('click', event => {
  const button = event.target.closest('[data-angle]');
  if (!button || !viewer) return;
  const turn = Number(button.dataset.angle);
  if (turn) viewer.rotate(turn * Math.PI / 8);
  else viewer.reset();
});
retry.addEventListener('click', loadViewer);

// A direct link to the mechanism must also activate its operational tab.
function openLockLink() {
  if (location.hash !== '#tranca-da-unidade') return;
  document.querySelector('[data-tab="live"]').click();
  document.querySelector('#tranca-da-unidade').scrollIntoView({ block: 'start' });
}
window.addEventListener('hashchange', openLockLink);
openLockLink();
syncTab();
