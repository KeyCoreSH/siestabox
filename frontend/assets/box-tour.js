const views = {
  exterior: {
    title: 'Acesso à cabine',
    description: 'O leitor recebe o QR Code da reserva. Após a validação, o ESP32 aciona a tranca e o sensor magnético informa se a porta abriu.',
    alt: 'Maquete da cabine de descanso com a porta e o leitor de acesso na fachada.'
  },
  interior: {
    title: 'A cabine em corte',
    description: 'Com a lateral e o teto removidos na maquete, é possível ver o leito, a entrada e a posição do sensor de ambiente na parede.',
    alt: 'Vista em corte da cabine com cama, cabeceira, iluminação e sensor de ambiente na parede.'
  },
  iot: {
    title: 'O que conecta a cabine ao painel',
    description: 'O ESP32 reúne as leituras da porta, do ambiente e da bateria. Ao receber um comando de acesso, aciona a tranca pelo relé.',
    alt: 'Estojo aberto com ESP32 à esquerda, relé e DHT22 ao centro, bateria e contato magnético da porta à direita.'
  }
};

const select = document.querySelector('#box-select');
const poster = document.querySelector('#box-poster');
const mount = document.querySelector('#box-canvas');
const activate = document.querySelector('#box-activate');
const orbit = document.querySelector('#box-orbit');
const feedback = document.querySelector('#box-feedback');
const parts = document.querySelector('#box-parts');
const actions = document.querySelector('#box-actions');
const stamp = document.querySelector('#box-stamp');
const title = document.querySelector('#box-view-title');
const description = document.querySelector('#box-description');
const flow = document.querySelector('#box-flow');
const controls = document.querySelector('#box-flow-controls');
const play = document.querySelector('#box-flow-play');
const route = document.querySelector('#box-flow-route');
const pulse = document.querySelector('#box-flow-pulse');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// These paths follow the illustrated devices in the fixed projection of the Blender renders.
const toController = 'M236 136 H255 Q268 136 274 149 L287 175 Q293 188 310 188 H381 L388 184';
const toPanel = 'L381 188 H310 Q293 188 287 175 L274 149 Q268 136 255 136 H119';
const steps = [
  {
    title: 'Pedido de acesso',
    description: 'O painel solicita a liberação. O backend publica o comando de destravar no broker MQTT.',
    path: 'M119 136 H178'
  },
  {
    title: 'Acionamento da tranca',
    description: 'O broker entrega o comando ao ESP32. O controlador aciona o relé e libera a tranca.',
    path: toController + ' L432 186'
  },
  {
    title: 'Confirmação do comando',
    description: 'O ESP32 envia o ACK pelo MQTT. O painel registra que o firmware executou o comando de destravar.',
    path: 'M388 184 ' + toPanel
  },
  {
    title: 'Abertura da porta',
    description: 'Quando a porta se afasta do batente, o contato magnético muda de estado. O ESP32 publica esse evento e o painel indica porta aberta.',
    path: 'M460 250 L435 251 Q416 250 409 232 L388 184 ' + toPanel
  }
];
const stepButtons = [...controls.querySelectorAll('[data-flow-step]')];
const stepDuration = 4200;
let stepIndex = 0;
let elapsed = 0;
let previousTime = 0;
let animation = 0;
let routeLength = 0;
let tourVisible = true;
let startOnReveal = false;

let current = 'exterior';
let session;
let revision = 0;
let focusAfterLoad = false;

function restorePoster() {
  revision++;
  session?.then(viewer => viewer.dispose(), () => {});
  session = undefined;
  if (current === 'flow') return;
  mount.hidden = true;
  poster.hidden = false;
  orbit.hidden = true;
  activate.hidden = false;
  activate.disabled = false;
  activate.textContent = 'Tentar 3D novamente';
  feedback.textContent = 'O 3D interativo está indisponível. Você pode explorar as três vistas pelas imagens.';
}

async function showInteractive() {
  const ticket = ++revision;
  activate.hidden = false;
  activate.disabled = true;
  activate.textContent = 'Carregando 3D…';
  orbit.hidden = true;
  poster.hidden = false;
  mount.hidden = true;
  feedback.textContent = '';
  try {
    session ??= import('/assets/box-viewer.bundle.js?v=0fd8b0daa8').then(({ createViewer }) => createViewer(mount, restorePoster));
    const viewer = await session;
    if (ticket !== revision) return;
    await viewer.show(current);
    if (ticket !== revision) return;
    mount.hidden = false;
    poster.hidden = true;
    activate.hidden = true;
    orbit.hidden = false;
    if (document.activeElement === document.body && focusAfterLoad) orbit.querySelector('button').focus({ preventScroll: true });
    focusAfterLoad = false;
    feedback.textContent = 'Arraste a maquete para girar ou use os controles de rotação.';
  } catch {
    if (ticket === revision) restorePoster();
  }
}

function drawSignal() {
  const progress = reducedMotion.matches ? 1 : Math.min(elapsed / (stepDuration * .78), 1);
  const point = route.getPointAtLength(progress * routeLength);
  pulse.setAttribute('transform', `translate(${point.x} ${point.y})`);
}

function displayStep(index) {
  stepIndex = index;
  elapsed = 0;
  const step = steps[index];
  flow.dataset.step = index;
  title.textContent = `${index + 1} de ${steps.length} · ${step.title}`;
  description.textContent = step.description;
  stepButtons.forEach((button, number) => {
    if (number === index) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });
  route.setAttribute('d', step.path);
  routeLength = route.getTotalLength();
  drawSignal();
}

function stopFlow() {
  startOnReveal = false;
  cancelAnimationFrame(animation);
  animation = 0;
  previousTime = 0;
  play.textContent = elapsed === stepDuration && stepIndex === steps.length - 1 ? 'Rever fluxo' : 'Reproduzir';
}

function tick(time) {
  if (previousTime) elapsed += time - previousTime;
  previousTime = time;
  if (elapsed >= stepDuration) {
    if (stepIndex === steps.length - 1) {
      elapsed = stepDuration;
      drawSignal();
      stopFlow();
      return;
    }
    displayStep(stepIndex + 1);
  }
  if (!reducedMotion.matches) drawSignal();
  animation = requestAnimationFrame(tick);
}

function startFlow() {
  if (animation || document.hidden || !tourVisible || current !== 'flow') return;
  startOnReveal = false;
  if (stepIndex === steps.length - 1 && elapsed === stepDuration) displayStep(0);
  play.textContent = 'Pausar';
  animation = requestAnimationFrame(tick);
}

function selectView(name) {
  stopFlow();
  current = name;
  const showFlow = name === 'flow';
  flow.hidden = controls.hidden = !showFlow;
  actions.hidden = showFlow;
  stamp.textContent = showFlow ? 'Simulação de acesso' : 'Modelo conceitual';
  parts.hidden = name !== 'iot';
  parts.open = false;
  feedback.textContent = '';
  if (showFlow) {
    revision++;
    focusAfterLoad = false;
    mount.hidden = poster.hidden = true;
    displayStep(0);
    if (!reducedMotion.matches) {
      startOnReveal = true;
      startFlow();
    }
    return;
  }
  poster.hidden = false;
  const view = views[name];
  poster.src = '/assets/models/' + name + '.webp';
  poster.alt = view.alt;
  title.textContent = view.title;
  description.textContent = view.description;
  if (session) showInteractive();
}

select.addEventListener('change', event => selectView(event.target.value));
activate.addEventListener('click', event => {
  focusAfterLoad = event.detail === 0;
  showInteractive();
});
orbit.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || !session) return;
  const viewer = await session;
  if (button.id === 'box-reset') viewer.reset();
  else viewer.rotate(Number(button.dataset.turn) * Math.PI / 8);
});

controls.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button === play) {
    if (animation) stopFlow();
    else startFlow();
  } else {
    stopFlow();
    displayStep(Number(button.dataset.flowStep));
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopFlow();
});
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    tourVisible = entry.isIntersecting;
    if (!tourVisible && animation) stopFlow();
    if (tourVisible && startOnReveal) startFlow();
  }).observe(flow.closest('figure'));
}
reducedMotion.addEventListener('change', () => {
  if (current === 'flow') {
    stopFlow();
    drawSignal();
  }
});

function openFlowLink() {
  if (location.hash !== '#fluxo-de-acesso') return false;
  select.querySelector('[value="flow"]').checked = true;
  selectView('flow');
  document.querySelector('#box-3d').scrollIntoView({ block: 'start' });
  return true;
}

window.addEventListener('hashchange', openFlowLink);
select.hidden = false;
if (!openFlowLink()) selectView(select.querySelector('input:checked').value);
