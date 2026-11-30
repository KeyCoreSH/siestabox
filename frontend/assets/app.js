/* ==========================================================================
   Siesta Box Platform — frontend
   Comunicação em tempo real via WebSocket + cópia de firmware.
   ========================================================================== */

const API = window.SIESTA_API_BASE || '';
const WS_URL = (() => {
  if (API) return API.replace(/^http/, 'ws') + '/ws';
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/ws`;
})();

let units = new Map();
let selected = null;
let ws = null;
let reconnectTimer = null;
let streamReady = false;
let changesDuringLoad;
const acknowledgements = new Map();

const $ = (id) => document.getElementById(id);

/* ── Navegação por abas ───────────────────────────────────────────────── */
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
    btn.classList.add('active');
    const target = $(`tab-${btn.dataset.tab}`);
    if (target) target.classList.add('active');
  });
});

/* ── Saúde da API ─────────────────────────────────────────────────────── */
async function checkHealth() {
  const dot = $('apiDot');
  const label = $('apiStatus');
  try {
    const res = await fetch(`${API}/api/health`, { cache: 'no-store' });
    const data = await res.json();
    dot.className = 'dot live';
    label.textContent = `API ok · ${data.dependencias.mqtt ? 'MQTT on' : 'MQTT off'}`;
    $('kpiOnline').textContent = data.unidades_online ?? '—';
  } catch {
    dot.className = 'dot down';
    label.textContent = 'API indisponível';
  }
}

/* ── KPIs ─────────────────────────────────────────────────────────────── */
async function loadDashboard() {
  try {
    const res = await fetch(`${API}/api/dashboard`, { cache: 'no-store' });
    const d = await res.json();
    $('kpiUnits').textContent = d.resumo?.unidades_total ?? '—';
    $('kpiOnline').textContent = d.resumo?.online ?? '—';
    $('kpiLatency').textContent =
      d.latencia_comandos?.media !== null && d.latencia_comandos?.media !== undefined
        ? `${d.latencia_comandos.media} ms`
        : '—';
    $('kpiRevenue').textContent = `R$ ${((d.receita?.centavos ?? 0) / 100).toFixed(2).replace('.', ',')}`;

    const body = $('eventsBody');
    if (selected === null && Array.isArray(d.eventos_recentes) && d.eventos_recentes.length > 0) {
      body.innerHTML = d.eventos_recentes
        .map(
          (e) => `<tr>
            <td class="num">${new Date(e.criado_em).toLocaleTimeString('pt-BR')}</td>
            <td><code>${e.unit_codigo}</code></td>
            <td>${badgeForEvent(e.evento)}</td>
            <td>${e.origem}</td>
          </tr>`,
        )
        .join('');
    }
  } catch {
    /* dashboard é opcional para o painel funcionar */
  }
}

function badgeForEvent(evento) {
  const cls =
    evento === 'aberta' ? 'warn' : evento === 'fechada' ? 'ok' : evento === 'destravada' ? 'ok' : 'neutral';
  return `<span class="badge ${cls}">${evento}</span>`;
}

/* ── Unidades ─────────────────────────────────────────────────────────── */
// Keep events received while a REST snapshot is in flight.
function updateUnit(code, patch) {
  const unit = { ...units.get(code), ...patch, codigo: code };
  units.set(code, unit);
  if (changesDuringLoad) {
    changesDuringLoad.set(code, { ...changesDuringLoad.get(code), ...patch });
  }
  return unit;
}

function refreshSelection() {
  if (selected !== null && units.has(selected)) selectUnitQuiet(selected);
  else if (units.size) selectUnit(units.keys().next().value);
  else {
    selected = null;
    $('selCode').textContent = '';
    $('selLoc').textContent = 'Selecione um módulo acima.';
    updateDoorPanel({});
  }
}

async function loadUnits() {
  const changes = new Map();
  changesDuringLoad = changes;
  try {
    const res = await fetch(`${API}/api/units`, { cache: 'no-store' });
    if (!res.ok) throw new Error();
    const list = await res.json();
    if (changesDuringLoad !== changes) return;
    const snapshot = new Map(list.map(u => [u.codigo, u]));
    for (const [code, patch] of changes) {
      snapshot.set(code, { ...snapshot.get(code), ...patch, codigo: code });
    }
    units = snapshot;
    refreshSelection();
    renderUnits();
    fillBookingUnits([...units.values()]);
  } catch {
    if (changesDuringLoad === changes && !units.size) {
      $('unitsGrid').innerHTML = '<p class="sub">Não foi possível carregar as unidades.</p>';
    }
  } finally {
    if (changesDuringLoad === changes) changesDuringLoad = undefined;
  }
}

function readingOf(unit, field) {
  if (unit.online !== true && unit.ultimo_heartbeat === null) return null;
  return typeof unit[field] === 'boolean' ? unit[field] : null;
}

function renderUnits() {
  const grid = $('unitsGrid');
  if (units.size === 0) {
    grid.innerHTML = '<p class="sub">Nenhuma unidade cadastrada.</p>';
    return;
  }
  const focusedCode = grid.contains(document.activeElement) ? document.activeElement.dataset.code : null;
  grid.innerHTML = [...units.values()]
    .map((u) => {
      const doorOpen = readingOf(u, 'porta_aberta');
      const statusClass =
        u.status === 'disponivel' ? 'ok' : u.status === 'ocupada' ? 'warn' : u.status === 'offline' ? 'err' : 'neutral';
      return `<button type="button" class="unit-card ${selected === u.codigo ? 'selected' : ''}" data-code="${u.codigo}" aria-pressed="${selected === u.codigo}">
        <span class="code">${u.codigo} ${u.online ? '<span class="badge ok">online</span>' : '<span class="badge err">offline</span>'}</span>
        <span class="loc">${u.local_nome ?? 'sem local'}</span>
        <span class="badge ${statusClass}">${u.status}</span>
        <span class="metrics">
          <span>🔋 <b>${u.bateria ?? '—'}%</b></span>
          <span>🌡 <b>${u.temperatura ?? '—'}°C</b></span>
          <span>🚪<b>${doorOpen === null ? 'sem leitura' : doorOpen ? 'aberta' : 'fechada'}</b></span>
        </span>
      </button>`;
    })
    .join('');

  grid.querySelectorAll('.unit-card').forEach((card) => {
    card.addEventListener('click', () => selectUnit(card.dataset.code));
    if (card.dataset.code === focusedCode) card.focus({ preventScroll: true });
  });
}

function selectUnit(codigo) {
  if (selected !== codigo) $('cmdFeedback').textContent = '';
  selected = codigo;
  const u = units.get(codigo);
  renderUnits();
  if (u === undefined) return;

  $('selCode').textContent = codigo;
  $('selLoc').textContent = `${u.local_nome ?? 'sem local'} · ${u.codigo}`;
  updateDoorPanel(u);
  loadEvents(codigo);
}

function updateDoorPanel(u) {
  const stage = $('lock-stage');
  const doorOpen = readingOf(u, 'porta_aberta');
  const locked = readingOf(u, 'trancada');
  const door = doorOpen === null ? 'unknown' : doorOpen ? 'open' : 'closed';
  const bolt = locked === null ? 'unknown' : locked ? 'locked' : 'unlocked';
  const code = u.codigo ?? '';
  const hasState = door !== 'unknown' || bolt !== 'unknown';
  const expired = Date.now() - Date.parse(u.ultimo_heartbeat) > 60000;
  const live = hasState && u.online === true && streamReady && !expired;
  const source = $('lock-source');
  source.dataset.live = String(live);
  source.textContent = !hasState ? 'Aguardando leitura'
    : live ? 'Atualização ao vivo'
    : u.online === false ? 'Unidade offline · última leitura'
    : streamReady && expired ? 'Telemetria em atraso · última leitura'
    : 'Última leitura recebida';
  $('doorVal').textContent = { open: 'Aberta', closed: 'Fechada', unknown: 'Aguardando' }[door];
  $('lockVal').textContent = { locked: 'Travada', unlocked: 'Destravada', unknown: 'Aguardando' }[bolt];
  $('ackVal').textContent = acknowledgements.get(code) ?? '—';
  if (stage.dataset.unit === code && stage.dataset.door === door && stage.dataset.bolt === bolt) return;
  stage.dataset.unit = code;
  stage.dataset.door = door;
  stage.dataset.bolt = bolt;
  stage.dispatchEvent(new Event('lockstatechange'));
}

async function loadEvents(codigo) {
  try {
    const res = await fetch(`${API}/api/units/${codigo}/events`, { cache: 'no-store' });
    const events = await res.json();
    if (selected !== codigo) return;
    const body = $('eventsBody');
    if (Array.isArray(events) && events.length > 0) {
      body.innerHTML = events
        .map(
          (e) => `<tr>
            <td class="num">${new Date(e.criado_em).toLocaleTimeString('pt-BR')}</td>
            <td><code>${codigo}</code></td>
            <td>${badgeForEvent(e.evento)}</td>
            <td>${e.origem}</td>
          </tr>`,
        )
        .join('');
    } else {
      body.innerHTML = '<tr><td colspan="4" class="sub">sem eventos ainda</td></tr>';
    }
  } catch {
    /* silencioso: o histórico é complementar */
  }
}

function fillBookingUnits(list) {
  const select = $('bkUnit');
  const disponiveis = list.filter((u) => u.status === 'disponivel');
  select.innerHTML = (disponiveis.length > 0 ? disponiveis : list)
    .map((u) => `<option value="${u.codigo}">${u.codigo} — ${u.local_nome ?? ''}</option>`)
    .join('');
}

/* ── Log de eventos ao vivo ───────────────────────────────────────────── */
function logLine(text, cls = '') {
  const log = $('eventLog');
  const time = new Date().toLocaleTimeString('pt-BR');
  const line = document.createElement('div');
  line.innerHTML = `<span class="t">${time}</span> <span class="${cls}">${text}</span>`;
  log.appendChild(line);
  log.scrollTop = log.scrollHeight;
  while (log.childElementCount > 120) log.removeChild(log.firstChild);
}

/* ── WebSocket em tempo real ──────────────────────────────────────────── */
function connectWs() {
  const dot = $('wsDot');
  const label = $('wsStatus');

  try {
    ws = new WebSocket(WS_URL);
  } catch {
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    dot.className = 'dot live';
    label.textContent = 'Tempo real ativo';
    logLine('WebSocket conectado — aguardando eventos do broker', 'ev-ack');
  };

  ws.onclose = () => {
    streamReady = false;
    if (selected !== null) updateDoorPanel(units.get(selected) ?? {});
    dot.className = 'dot down';
    label.textContent = 'Tempo real caiu';
    logLine('WebSocket desconectado — reconectando', 'ev-err');
    scheduleReconnect();
  };

  ws.onerror = () => {
    dot.className = 'dot down';
  };

  ws.onmessage = (event) => {
    let msg = null;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    handleRealtime(msg);
  };
}

function scheduleReconnect() {
  if (reconnectTimer !== null) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectWs();
  }, 3000);
}

function handleRealtime(msg) {
  const { type, unit, payload } = msg;

  if (type === 'snapshot') {
    const list = payload.units ?? [];
    streamReady = true;
    list.forEach(u => updateUnit(u.codigo, u));
    refreshSelection();
    renderUnits();
    logLine(`Snapshot recebido: ${list.length} unidade(s)`, 'ev-tele');
    return;
  }

  if (type === 'telemetry') {
    const patch = { online: true, ultimo_heartbeat: msg.ts ?? new Date().toISOString() };
    if (payload.temperature != null) patch.temperatura = payload.temperature;
    if (payload.battery != null) patch.bateria = payload.battery;
    if (typeof payload.door_open === 'boolean') patch.porta_aberta = payload.door_open;
    if (typeof payload.locked === 'boolean') patch.trancada = payload.locked;
    const u = updateUnit(unit, patch);
    renderUnits();
    if (unit === selected) updateDoorPanel(u);
    logLine(
      `${unit} telemetria · ${payload.temperature ?? '—'}°C · bateria ${payload.battery ?? '—'}% · RSSI ${payload.rssi ?? '—'}`,
      'ev-tele',
    );
    return;
  }

  if (type === 'door') {
    const ev = payload.event ?? payload.evento;
    const patch = { online: true, ultimo_heartbeat: msg.ts ?? new Date().toISOString() };
    if (ev === 'aberta' || ev === 'fechada') patch.porta_aberta = ev === 'aberta';
    if (ev === 'travada' || ev === 'destravada') patch.trancada = ev === 'travada';
    const u = updateUnit(unit, patch);
    renderUnits();
    if (unit === selected) updateDoorPanel(u);
    logLine(`${unit} PORTA → ${(payload.event ?? payload.evento).toUpperCase()} (${payload.origin ?? 'firmware'})`, 'ev-door');
    if (selected === unit) loadEvents(unit);
    loadDashboard();
    return;
  }

  if (type === 'ack') {
    const lat = payload.latency_ms;
    const result = payload.ok === false ? 'Falha' : lat != null ? `${lat} ms` : 'Confirmado';
    acknowledgements.set(unit, result);
    if (unit === selected) $('ackVal').textContent = result;
    logLine(
      `${unit} ACK de ${payload.action ?? 'comando'} · ${payload.ok === false ? 'FALHA' : 'ok'}${lat !== null && lat !== undefined ? ` · ${lat} ms` : ''}`,
      'ev-ack',
    );
    return;
  }

  if (type === 'command') {
    logLine(`${unit} comando enviado → ${payload.action}`, 'ev-cmd');
    return;
  }

  if (type === 'status') {
    const patch = {};
    if (payload.status) patch.status = payload.status;
    if (typeof payload.online === 'boolean') {
      patch.online = payload.online;
      patch.ultimo_heartbeat = msg.ts ?? new Date().toISOString();
    }
    const u = updateUnit(unit, patch);
    renderUnits();
    if (unit === selected) updateDoorPanel(u);
    const status = payload.status ?? (u.online ? 'online' : 'offline');
    logLine(`${unit} status: ${status}`, u.online ? 'ev-ack' : 'ev-err');
  }
}

function selectUnitQuiet(codigo) {
  const u = units.get(codigo);
  if (u === undefined) return;
  $('selCode').textContent = codigo;
  $('selLoc').textContent = `${u.local_nome ?? 'sem local'} · ${u.codigo}`;
  updateDoorPanel(u);
}

/* ── Comandos de tranca ───────────────────────────────────────────────── */
async function sendDoorCommand(action) {
  if (selected === null) {
    $('cmdFeedback').textContent = 'Selecione uma unidade primeiro.';
    return;
  }
  const commandUnit = selected;
  const buttons = [$('btnUnlock'), $('btnLock'), $('btnPing')];
  buttons.forEach((b) => (b.disabled = true));
  $('cmdFeedback').textContent = `Enviando "${action}" e aguardando confirmação do firmware…`;

  const started = performance.now();
  try {
    const res = await fetch(`${API}/api/units/${commandUnit}/door/${action}`, { method: 'POST' });
    const data = await res.json();
    const elapsed = Math.round(performance.now() - started);

    if (selected !== commandUnit) return;
    if (data.confirmed === true) {
      $('cmdFeedback').innerHTML = `<span class="badge ok">confirmado</span> ${selected} · ${action} · ACK em ${data.latency_ms ?? elapsed} ms (ida e volta ${elapsed} ms)`;
    } else {
      $('cmdFeedback').innerHTML = `<span class="badge err">sem confirmação</span> ${data.mensagem ?? 'firmware não respondeu no timeout'}`;
    }
  } catch (error) {
    if (selected === commandUnit) $('cmdFeedback').textContent = `Falha no comando: ${error.message}`;
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

/* ── Reserva e acesso ─────────────────────────────────────────────────── */
async function createBooking() {
  const payload = {
    unit_codigo: $('bkUnit').value,
    horas: Number($('bkHours').value),
    cliente_nome: $('bkName').value || null,
    metodo_pagto: 'pix',
  };
  $('bkResult').innerHTML = '<p class="sub">Gerando cobrança…</p>';
  try {
    const res = await fetch(`${API}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();

    if (!res.ok) {
      $('bkResult').innerHTML = `<div class="note">Falha: ${data.erro ?? res.status}</div>`;
      return;
    }

    $('acPin').value = data.acesso.pin;
    $('bkResult').innerHTML = `
      <div class="note" style="background:var(--ok-bg);border-color:var(--ok-border);color:var(--ok-text)">
        Reserva confirmada · ${data.valor_formatado} · Pix ${data.pix.status} (simulado)
      </div>
      <div class="table-wrap" style="margin-top:.75rem">
        <table><tbody>
          <tr><td><strong>Unidade</strong></td><td><code>${data.unit_codigo}</code></td></tr>
          <tr><td><strong>Reserva</strong></td><td><code>${data.booking_id.slice(0, 8)}…</code></td></tr>
          <tr><td><strong>TXID Pix</strong></td><td><code>${data.pix.txid}</code></td></tr>
          <tr><td><strong>PIN de acesso</strong></td><td><code style="font-size:1.05rem;letter-spacing:3px">${data.acesso.pin}</code></td></tr>
          <tr><td><strong>QR payload</strong></td><td><code style="font-size:.72rem">${data.acesso.qr_payload}</code></td></tr>
        </tbody></table>
      </div>`;
    loadUnits();
    loadDashboard();
  } catch (error) {
    $('bkResult').innerHTML = `<div class="note">Erro: ${error.message}</div>`;
  }
}

async function validateAccess() {
  const pin = $('acPin').value.trim();
  if (pin.length !== 6) {
    $('acResult').innerHTML = '<div class="note">Informe o PIN de 6 dígitos gerado na reserva.</div>';
    return;
  }
  $('acResult').innerHTML = '<p class="sub">Validando e enviando comando de destrave…</p>';
  try {
    const res = await fetch(`${API}/api/access/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    const data = await res.json();

    if (!res.ok) {
      $('acResult').innerHTML = `<div class="note">${data.erro}</div>`;
      return;
    }

    const confirmed = data.tranca?.confirmed === true;
    $('acResult').innerHTML = `
      <div class="note" style="background:${confirmed ? 'var(--ok-bg)' : 'var(--warn-bg)'};border-color:${confirmed ? 'var(--ok-border)' : 'var(--warn-border)'};color:${confirmed ? 'var(--ok-text)' : 'var(--warn-text)'}">
        ${confirmed ? 'Acesso autorizado — tranca destravada e confirmada pelo firmware' : 'Acesso autorizado, mas o firmware não confirmou no timeout'}
      </div>
      <div class="table-wrap" style="margin-top:.75rem">
        <table><tbody>
          <tr><td><strong>Unidade</strong></td><td><code>${data.unit_codigo}</code></td></tr>
          <tr><td><strong>Latência do ACK</strong></td><td>${data.tranca?.latency_ms ?? '—'} ms</td></tr>
          <tr><td><strong>Comando</strong></td><td><code>${data.tranca?.command_id?.slice(0, 8) ?? '—'}…</code></td></tr>
        </tbody></table>
      </div>`;
    loadUnits();
  } catch (error) {
    $('acResult').innerHTML = `<div class="note">Erro: ${error.message}</div>`;
  }
}

/* ── Firmware: carregar, copiar e baixar ──────────────────────────────── */
async function loadFirmware() {
  const files = [
    { id: 'fwMain', path: '/firmware/main.py' },
    { id: 'fwBoot', path: '/firmware/boot.py' },
    { id: 'fwCfg', path: '/firmware/config.example.json' },
  ];
  for (const file of files) {
    const el = $(file.id);
    if (el === null) continue;
    try {
      const res = await fetch(file.path, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      el.textContent = await res.text();
    } catch {
      el.textContent = `Não foi possível carregar ${file.path}. O arquivo existe no repositório (pasta firmware/).`;
    }
  }
}

function copyText(text, button) {
  const done = () => {
    const original = button.textContent;
    button.textContent = 'Copiado!';
    button.classList.add('done');
    setTimeout(() => {
      button.textContent = original;
      button.classList.remove('done');
    }, 1800);
  };
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else {
    fallbackCopy(text, done);
  }
}

function fallbackCopy(text, done) {
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    document.execCommand('copy');
    done();
  } catch {
    /* clipboard bloqueado pelo navegador */
  }
  document.body.removeChild(area);
}

document.querySelectorAll('.copy-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const source = $(btn.dataset.copy);
    if (source === null) return;
    copyText(source.textContent, btn);
  });
});

document.querySelectorAll('.dl-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const link = document.createElement('a');
    link.href = btn.dataset.dl;
    link.download = btn.dataset.name ?? 'arquivo.txt';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  });
});

/* ── Boot ─────────────────────────────────────────────────────────────── */
$('btnUnlock').addEventListener('click', () => sendDoorCommand('unlock'));
$('btnLock').addEventListener('click', () => sendDoorCommand('lock'));
$('btnPing').addEventListener('click', () => sendDoorCommand('ping'));
$('btnBook').addEventListener('click', createBooking);
$('btnValidate').addEventListener('click', validateAccess);

connectWs();
loadUnits();
loadDashboard();
checkHealth();
loadFirmware();
setInterval(() => {
  loadDashboard();
  checkHealth();
  if (selected !== null) updateDoorPanel(units.get(selected) ?? {});
}, 15000);
