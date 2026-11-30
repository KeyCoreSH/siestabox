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

let current = 'exterior';
let session;
let revision = 0;
let focusAfterLoad = false;

function restorePoster() {
  revision++;
  session?.then(viewer => viewer.dispose(), () => {});
  session = undefined;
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
    session ??= import('/assets/box-viewer.bundle.js').then(({ createViewer }) => createViewer(mount, restorePoster));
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

function selectView(name) {
  current = name;
  const view = views[name];
  poster.src = '/assets/models/' + name + '.webp';
  poster.alt = view.alt;
  document.querySelector('#box-view-title').textContent = view.title;
  document.querySelector('#box-description').textContent = view.description;
  parts.hidden = name !== 'iot';
  parts.open = false;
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

select.hidden = false;
document.querySelector('#box-actions').hidden = false;
selectView(select.querySelector('input:checked').value);
