import * as THREE from '../vendor/three.min.js';
import { creaAmbiente, comuni, CUBO, SEDUTA, VUOTO, PASSO } from './ambiente.js';
import { creaTelevisore, SCHERMO } from './televisore.js';
import { creaSuono } from './suono.js';

// ── Regolazioni ────────────────────────────────────────────────
const CONFIG = {
  penombra: 0.30,        // quanto cala la luce da seduti (0 = non cala)
  passo: 1.7,            // m/s
  occhi: 1.62,           // altezza dello sguardo in piedi
  svenimento: 4.8,       // secondi
  nero: 2.2,
  risveglio: 3.6,
};

const $ = (s) => document.querySelector(s);
const ui = {
  corpo: document.body, tela: $('#scena'), entra: $('#entra'), siediti: $('#siediti'), alzati: $('#alzati'),
  audio: $('#audio'), aiuto: $('#aiuto'), aiutoVolume: $('#aiuto-volume'), leva: $('#leva'), pomello: $('#pomello'), tocca: $('#riprendi'),
  su: $('#palpebra-su'), giu: $('#palpebra-giu'), buio: $('#buio'), sguardo: $('#sguardo'),
};
const video = $('#video');
const tocco = matchMedia('(pointer: coarse)').matches;
const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
ui.corpo.classList.toggle('tocco', tocco);

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const liscio = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const tra = (a, b, t) => liscio((t - a) / (b - a));
const mix = (a, b, t) => a + (b - a) * t;

// ── Scena ──────────────────────────────────────────────────────
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: ui.tela, antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  // niente 3D: resta comunque visibile l'opera
  ui.corpo.classList.add('senza3d');
  video.controls = true; video.loop = true;
  throw e;
}
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;   // per le ombre in controluce
let densita = Math.min(devicePixelRatio || 1, tocco ? 1.75 : 2);
const scena = new THREE.Scene();
const nero = new THREE.Color().setRGB(...VUOTO, THREE.SRGBColorSpace);
renderer.setClearColor(nero, 1);
renderer.autoClear = false;          // la scena può essere disegnata due volte nello stesso fotogramma
scena.fog = new THREE.Fog(nero, 8, 15.5);
const copia = new THREE.Box3(), vista = new THREE.Frustum(), proiezione = new THREE.Matrix4();
const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 80);
camera.rotation.order = 'YXZ';

const ambiente = creaAmbiente(scena, tocco);
const { presa, luci, nuvola } = ambiente;
const tv = creaTelevisore(scena, video);
const suono = creaSuono(video);

// ── Stato ──────────────────────────────────────────────────────
// ingresso → cammina → siede → guarda → sviene → nero → risveglio → guarda … → alza → cammina
let stato = 'ingresso', tStato = 0, tempo = 0;
const io = { x: 0.9, z: 6.6, yaw: 0.13, pitch: -0.03, vx: 0, vz: 0, passo: 0 };
const posa = new THREE.Vector3(io.x, CONFIG.occhi, io.z);
let yaw = io.yaw, pitch = io.pitch;
let da = null;                       // posa di partenza delle transizioni
const seduto = { yaw: 0, pitch: 0 }; // piccoli movimenti della testa da seduti
const fx = { palpebre: 0, buio: 0, sfoca: 0, rollio: 0, cala: 0, china: 0, doppio: 0, ovatta: 0, fischio: 0, sviene: 0 };
const zero = { ...fx };
let siedi = 0, volumeVideo = 0, battitoTra = 0, pronto = false, aspettaTocco = false;

function vai(nuovo) {
  stato = nuovo; tStato = 0;
  ui.corpo.dataset.stato = nuovo;
}
const daSeduto = () => ['guarda', 'sviene', 'nero', 'risveglio'].includes(stato);

function suona() {
  const p = video.play();
  if (p) p.catch((e) => {
    if (e.name === 'NotAllowedError') { aspettaTocco = true; ui.tocca.hidden = false; }
  });
}
function riavvolgi() {
  pronto = false;
  const ok = () => { pronto = true; video.removeEventListener('seeked', ok); };
  video.addEventListener('seeked', ok);
  video.currentTime = 0;
}

function siediti() {
  if (stato !== 'cammina') return;
  // play() deve partire dentro il gesto dell'utente (iPhone); il volume è a zero finché non si è seduti
  suono.avvia();
  video.muted = false;
  suona();
  da = { p: posa.clone(), yaw, pitch, fov: camera.fov, durata: clamp(posa.distanceTo(new THREE.Vector3(0, 1.1, SEDUTA.z)) / 1.7, 1.6, 3.6) };
  da.yaw = Math.atan2(Math.sin(da.yaw), Math.cos(da.yaw));
  seduto.yaw = seduto.pitch = 0;
  vai('siede');
}
function alzati() {
  if (!daSeduto() && stato !== 'siede') return;
  video.pause();
  aspettaTocco = false; ui.tocca.hidden = true;
  da = { p: posa.clone(), yaw, pitch, fov: camera.fov, durata: 1.5, fx: { ...fx } };
  tv.crt.uniforms.uUsaVideo.value = 0;
  tv.crt.uniforms.uPower.value = 0.35;
  // ci si ritrova in piedi, di lato alla seduta
  io.x = 0.55; io.z = SEDUTA.z + 0.45; io.yaw = 0.2; io.pitch = -0.12; io.vx = io.vz = 0;
  vai('alza');
}
video.addEventListener('ended', () => { if (stato === 'guarda' || stato === 'risveglio') vai('sviene'); else if (stato === 'siede') { video.currentTime = 0; suona(); } });

// ── Comandi ────────────────────────────────────────────────────
const tasti = new Set();
const leva = { id: null, x: 0, y: 0 };
const dito = { id: null, x: 0, y: 0, mosso: 0, t: 0 };
const raggio = new THREE.Raycaster(), punto = new THREE.Vector2();

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code.startsWith('Arrow') || (e.code === 'Space' && e.target === document.body)) e.preventDefault();
  if (puoVolume() && ['+', '-'].includes(e.key)) { regola(volume + (e.key === '+' ? 0.05 : -0.05)); return; }
  if (e.repeat) return;
  tasti.add(e.code);
  if (e.code === 'KeyE') (stato === 'cammina' ? (vicino() && siediti()) : alzati());
  if (e.code === 'Escape') alzati();
});
addEventListener('keyup', (e) => tasti.delete(e.code));
addEventListener('blur', () => { tasti.clear(); rilasciaLeva(); });

function colpito(e) {
  punto.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  raggio.setFromCamera(punto, camera);
  return raggio.intersectObjects([presa, tv.schermo], false).length > 0;
}
// volume: si trascina sulle manopole del monitor (su o destra alza), rotella, tasti + e -
let volume = 0.8, muto = false;
const puoVolume = () => stato === 'guarda' || stato === 'risveglio' || (stato === 'cammina' && Math.hypot(io.x, io.z - SCHERMO.z) < 2.6 && io.z > SCHERMO.z + 0.15);
function sulleManopole(e) {
  if (!puoVolume()) return false;
  punto.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  raggio.setFromCamera(punto, camera);
  return raggio.intersectObject(tv.presaVolume, false).length > 0;
}
function mostraAudio() {
  const spento = muto || volume === 0;
  ui.audio.setAttribute('aria-pressed', String(!spento));
  ui.audio.textContent = spento ? 'Audio spento' : 'Audio acceso';
}
function regola(v) {
  volume = clamp(v, 0, 1);
  if (muto && volume > 0) { muto = false; suono.muta(false); }   // girare la manopola riaccende l'audio
  suono.avvia(); suono.livello(volume); tv.volume(volume); mostraAudio();
  ui.aiutoVolume.classList.add('via');
}
tv.volume(volume, false);
ui.tela.addEventListener('wheel', (e) => { if (sulleManopole(e)) { e.preventDefault(); regola(volume - Math.sign(e.deltaY) * 0.05); } }, { passive: false });

ui.tela.addEventListener('pointerdown', (e) => {
  if (dito.id !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
  dito.manopola = sulleManopole(e);
  if (dito.manopola) { regola(volume); ui.tela.classList.add('gira'); }
  ui.tela.setPointerCapture(e.pointerId);
  Object.assign(dito, { id: e.pointerId, x: e.clientX, y: e.clientY, mosso: 0, t: performance.now() });
});
ui.tela.addEventListener('pointermove', (e) => {
  if (e.pointerId !== dito.id) {
    if (e.pointerType === 'mouse') {
      const m = sulleManopole(e);
      ui.tela.classList.toggle('manopola', m);
      ui.tela.classList.toggle('cliccabile', !m && stato === 'cammina' && colpito(e));
    }
    return;
  }
  const dx = e.clientX - dito.x, dy = e.clientY - dito.y;
  dito.x = e.clientX; dito.y = e.clientY; dito.mosso += Math.abs(dx) + Math.abs(dy);
  if (dito.manopola) { if (puoVolume()) regola(volume + (dx - dy) / 190); return; }
  const k = e.pointerType === 'mouse' ? 0.0028 : 0.0052;
  if (stato === 'cammina') {
    io.yaw += dx * k; io.pitch = clamp(io.pitch + dy * k, -1.2, 1.2);
  } else if (daSeduto()) {
    seduto.yaw = clamp(seduto.yaw + dx * k * 0.6, -0.55, 0.55);
    seduto.pitch = clamp(seduto.pitch + dy * k * 0.6, -0.4, 0.35);
  }
});
const lasciaDito = (e) => {
  if (e.pointerId !== dito.id) return;
  dito.id = null; ui.tela.classList.remove('gira');
  if (dito.manopola) { dito.manopola = false; return; }
  if (e.type === 'pointerup' && dito.mosso < 9 && performance.now() - dito.t < 400 && stato === 'cammina' && colpito(e)) siediti();
};
ui.tela.addEventListener('pointerup', lasciaDito);
ui.tela.addEventListener('pointercancel', lasciaDito);

function muoviLeva(e) {
  const r = ui.leva.getBoundingClientRect(), R = r.width / 2;
  let x = (e.clientX - r.left - R) / (R * 0.72), y = (e.clientY - r.top - R) / (R * 0.72);
  const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  leva.x = x; leva.y = y;
  ui.pomello.style.transform = `translate(${x * R * 0.6}px, ${y * R * 0.6}px)`;
}
function rilasciaLeva() { leva.id = null; leva.x = leva.y = 0; ui.pomello.style.transform = ''; }
ui.leva.addEventListener('pointerdown', (e) => { leva.id = e.pointerId; ui.leva.setPointerCapture(e.pointerId); muoviLeva(e); });
ui.leva.addEventListener('pointermove', (e) => { if (e.pointerId === leva.id) muoviLeva(e); });
for (const t of ['pointerup', 'pointercancel']) ui.leva.addEventListener(t, (e) => { if (e.pointerId === leva.id) rilasciaLeva(); });

ui.entra.addEventListener('click', () => {
  if (stato !== 'ingresso') return;
  suono.avvia();
  vai('cammina');
  ui.entra.blur();
  setTimeout(() => ui.aiuto.classList.add('via'), 9000);
});
ui.siediti.addEventListener('click', () => { siediti(); ui.siediti.blur(); });
ui.alzati.addEventListener('click', () => { alzati(); ui.alzati.blur(); });
ui.tocca.addEventListener('click', () => { aspettaTocco = false; ui.tocca.hidden = true; suono.riprendi(); suona(); });
ui.audio.addEventListener('click', () => {
  if (volume === 0) regola(0.5);                 // a zero dalla manopola: il pulsante riporta il suono
  else { muto = !muto; suono.muta(muto); tv.volume(muto ? 0 : volume); mostraAudio(); }
  ui.audio.blur();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { video.pause(); suono.sospendi(); tasti.clear(); rilasciaLeva(); }
  else { suono.riprendi(); if (['siede', 'guarda', 'risveglio'].includes(stato) && !video.ended) suona(); }
});

// ── Movimento ──────────────────────────────────────────────────
const vicino = () => Math.hypot(io.x - SEDUTA.x, io.z - SEDUTA.z) < 2.3;

function cammina(dt) {
  const giu = (...c) => c.some((k) => tasti.has(k));
  let avanti = (giu('KeyW', 'ArrowUp') ? 1 : 0) - (giu('KeyS', 'ArrowDown') ? 1 : 0) - leva.y;
  let lato = (giu('KeyD') ? 1 : 0) - (giu('KeyA') ? 1 : 0) + leva.x;
  io.yaw += ((giu('ArrowLeft') ? 1 : 0) - (giu('ArrowRight') ? 1 : 0)) * dt * 1.5;
  const l = Math.hypot(avanti, lato); if (l > 1) { avanti /= l; lato /= l; }
  const v = CONFIG.passo * (giu('ShiftLeft', 'ShiftRight') ? 1.8 : 1);
  const s = Math.sin(io.yaw), c = Math.cos(io.yaw);
  const inerzia = 1 - Math.exp(-dt * 8);
  io.vx += ((-s * avanti + c * lato) * v - io.vx) * inerzia;
  io.vz += ((-c * avanti - s * lato) * v - io.vz) * inerzia;
  let x = io.x + io.vx * dt, z = io.z + io.vz * dt;

  // cubo: si scivola lungo i lati
  const m = CUBO.lato / 2 + 0.28, dx = x - CUBO.x, dz = z - CUBO.z;
  if (Math.abs(dx) < m && Math.abs(dz) < m) {
    if (m - Math.abs(dx) < m - Math.abs(dz)) x = CUBO.x + Math.sign(dx || 1) * m; else z = CUBO.z + Math.sign(dz || 1) * m;
  }
  // seduta: come per il cubo
  const ms = SEDUTA.lato / 2 + 0.24, sx = x - SEDUTA.x, sz = z - SEDUTA.z;
  if (Math.abs(sx) < ms && Math.abs(sz) < ms) {
    if (ms - Math.abs(sx) < ms - Math.abs(sz)) x = SEDUTA.x + Math.sign(sx || 1) * ms; else z = SEDUTA.z + Math.sign(sz || 1) * ms;
  }
  // muro davanti, limite morbido alle spalle
  z = Math.max(z, 0.36);
  if (z > 10.5) z = mix(z, 10.5, 1 - Math.exp(-dt * 6));
  // a destra e a sinistra il mondo si richiude: chi esce da un lato rientra dall'altro
  const giro = x > PASSO / 2 ? -PASSO : x < -PASSO / 2 ? PASSO : 0;
  x += giro; io.x += giro;

  const vel = Math.hypot(x - io.x, z - io.z) / Math.max(dt, 1e-3);
  io.passo += Math.min(vel, 3) * dt * 4.2;
  io.x = x; io.z = z;
  const bob = calmo ? 0 : Math.sin(io.passo) * 0.012 * Math.min(vel / 1.7, 1);
  posa.set(x, CONFIG.occhi + bob, z);
  yaw = io.yaw; pitch = io.pitch;
}

// ── Inquadrature ───────────────────────────────────────────────
const fovPerAltezza = (h, d) => THREE.MathUtils.radToDeg(2 * Math.atan(h / 2 / d));
function fovCammina() {
  // in verticale si allarga, così muro e nicchia restano leggibili
  return camera.aspect >= 1 ? 55 : clamp(fovPerAltezza(0.86 / camera.aspect, 1), 55, 74);
}
const OCCHI_SEDUTO = new THREE.Vector3(0, 1.17, SEDUTA.z - 0.04);
function fovSeduto() {
  const d = OCCHI_SEDUTO.z - SCHERMO.z;
  return fovPerAltezza(Math.max(0.76, 0.655 / camera.aspect), d);
}
const PITCH_SEDUTO = Math.atan2(SCHERMO.y + 0.012 - OCCHI_SEDUTO.y, OCCHI_SEDUTO.z - SCHERMO.z);

function misura() {
  const w = innerWidth, h = innerHeight;
  camera.aspect = w / h;
  renderer.setPixelRatio(densita);
  renderer.setSize(w, h, false);
}
addEventListener('resize', misura);
misura();

// ── Svenimento ─────────────────────────────────────────────────
const impulso = (t, c, l) => Math.exp(-(((t - c) / l) ** 2));

function malore(dt) {
  const k = calmo ? 0.15 : 1;       // chi preferisce meno movimento vede quasi solo il buio
  if (stato === 'guarda') {
    // primi sintomi nell'ultimo secondo e mezzo del video
    const resta = (video.duration || 1e9) - video.currentTime;
    const s = liscio(1 - resta / 1.8);
    fx.rollio = Math.sin(tempo * 1.7) * 0.02 * s * k;
    fx.sfoca = 1.2 * s; fx.doppio = 0.005 * s; fx.ovatta = 0.35 * s;
    fx.palpebre = fx.cala = fx.china = fx.buio = fx.sviene = 0; fx.fischio = 0.3 * s;
  } else if (stato === 'sviene') {
    const t = tStato / CONFIG.svenimento, a = t * t;
    fx.palpebre = clamp(0.50 * impulso(t, 0.17, 0.055) + 0.72 * impulso(t, 0.42, 0.075) + 0.25 * tra(0.2, 0.6, t) + 0.9 * tra(0.62, 0.97, t), 0, 1);
    fx.sfoca = mix(1.2, 11, tra(0, 0.8, t));
    fx.doppio = 0.005 + 0.035 * tra(0, 0.7, t);
    fx.rollio = (Math.sin(tempo * 1.7) * 0.02 * (1 - t) + 0.05 * Math.sin(t * 9) * t + 0.42 * a) * k;
    fx.china = -0.30 * a * k; fx.cala = 0.26 * a * k;
    fx.ovatta = mix(0.35, 1, tra(0, 0.6, t)); fx.fischio = mix(0.3, 1, t);
    fx.sviene = tra(0.15, 0.95, t) * k; fx.buio = tra(0.72, 1, t);
  } else if (stato === 'nero') {
    fx.palpebre = 1; fx.buio = 1; fx.fischio = 1 - 0.7 * tra(0.5, 2, tStato);
  } else if (stato === 'risveglio') {
    const t = tStato / CONFIG.risveglio, c = 1 - tra(0, 1, t);
    fx.buio = 1 - tra(0, 0.25, t);
    fx.palpebre = clamp(1 - 0.55 * tra(0.02, 0.24, t) + 0.35 * impulso(t, 0.36, 0.06) - 0.45 * tra(0.38, 0.72, t), 0, 1);
    fx.sfoca = 9 * c; fx.doppio = 0.022 * c; fx.ovatta = c; fx.fischio = 0.3 * c;
    fx.rollio = -0.10 * c * k; fx.china = -0.10 * c * k; fx.cala = 0.07 * c * k; fx.sviene = 0.25 * c * k;
  } else {
    // in piedi (o rialzandosi): tutto rientra, da qualunque punto si fosse
    const g = Math.exp(-dt * 4.5);
    for (const c in fx) { fx[c] *= g; if (Math.abs(fx[c]) < 1e-4) fx[c] = 0; }
  }
  // il cuore accelera, poi si perde
  if (stato === 'sviene' || (stato === 'nero' && tStato < 0.9) || (stato === 'guarda' && fx.ovatta > 0.15)) {
    battitoTra -= dt;
    if (battitoTra <= 0) { suono.battito(0.5 + fx.ovatta * 0.5); battitoTra = stato === 'nero' ? 1.2 : mix(0.95, 0.7, fx.ovatta); }
  } else battitoTra = 0.1;
}

const ultimi = {};
function stile(el, prop, v) { const k = el.id + prop; if (ultimi[k] !== v) { ultimi[k] = v; el.style[prop] = v; } }

// ── Ciclo ──────────────────────────────────────────────────────
let prima = performance.now(), lenti = 0, contati = 0;
function passo(ora) {
  requestAnimationFrame(passo);
  const reale = (ora - prima) / 1000; prima = ora;
  const dt = clamp(reale, 0, 0.1);
  tempo += dt; tStato += dt;
  const U = tv.crt.uniforms;

  if (stato === 'ingresso') {
    // respiro lento sulla soglia
    posa.set(io.x + Math.sin(tempo * 0.22) * 0.18, CONFIG.occhi, io.z + Math.sin(tempo * 0.15) * 0.12);
    camera.fov = fovCammina();
  } else if (stato === 'cammina') {
    cammina(dt);
    camera.fov = fovCammina();
  } else if (stato === 'siede') {
    const t = tStato / da.durata, a = liscio(t);
    posa.lerpVectors(da.p, OCCHI_SEDUTO, a);
    posa.y = mix(da.p.y, OCCHI_SEDUTO.y, tra(0.55, 1, t));
    yaw = da.yaw * (1 - tra(0, 0.8, t)); pitch = mix(da.pitch, PITCH_SEDUTO, a);
    camera.fov = mix(da.fov, fovSeduto(), a);
    siedi = a;
    U.uDisturbo.value = tra(0.8, 1, t) * 0.8;
    if (t >= 1) {
      riavvolgi();
      if (video.paused && !aspettaTocco) suona();
      U.uPower.value = 0;
      vai('guarda');
      setTimeout(() => ui.aiutoVolume.classList.add('via'), 9000);
    }
  } else if (stato === 'alza') {
    const t = tStato / da.durata, a = liscio(t);
    posa.lerpVectors(da.p, new THREE.Vector3(io.x, CONFIG.occhi, io.z), a);
    yaw = mix(da.yaw, io.yaw, a); pitch = mix(da.pitch, io.pitch, a);
    camera.fov = mix(da.fov, fovCammina(), a);
    siedi = Math.min(siedi, 1 - a);
    if (t >= 1) { siedi = 0; vai('cammina'); }
  } else {
    // seduti
    siedi = 1;
    if (stato === 'sviene' && tStato >= CONFIG.svenimento) { riavvolgi(); vai('nero'); }
    else if (stato === 'nero' && tStato >= CONFIG.nero && (pronto || tStato > 6)) { suona(); vai('risveglio'); }
    else if (stato === 'risveglio' && tStato >= CONFIG.risveglio) vai('guarda');
    if (dito.id === null) { const g = Math.exp(-dt * 1.6); seduto.yaw *= g; seduto.pitch *= g; }
    posa.copy(OCCHI_SEDUTO);
    if (!calmo) posa.y += Math.sin(tempo * 1.25) * 0.0022;
    yaw = seduto.yaw; pitch = PITCH_SEDUTO + seduto.pitch;
    camera.fov = fovSeduto();
  }

  // finche il video non ha un fotogramma resta il titolo fisso
  if (daSeduto() && video.readyState >= 2) U.uUsaVideo.value = 1;
  malore(dt);
  U.uPower.value = Math.min(1, U.uPower.value + dt * 0.9);
  if (stato !== 'siede') U.uDisturbo.value *= Math.exp(-dt * 5);
  U.uGhost.value = fx.doppio;

  camera.position.set(posa.x, posa.y - fx.cala, posa.z);
  camera.rotation.set(pitch + fx.china, yaw, fx.rollio);
  camera.updateProjectionMatrix();

  const dim = siedi * CONFIG.penombra;
  comuni.uTime.value = tempo; comuni.uDim.value = dim; comuni.uSeat.value = siedi; comuni.uFaint.value = fx.sviene;
  comuni.uUser.value.copy(camera.position);
  const pxMetro = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  comuni.uScale.value = pxMetro;
  if (daSeduto() || stato === 'siede') U.uLinee.value = Math.round(clamp((pxMetro * SCHERMO.h) / (OCCHI_SEDUTO.z - SCHERMO.z) / 3.2, 80, 240));
  for (const { l, base } of luci) l.intensity = base * (1 - dim * 0.62);
  ambiente.aggiorna(tempo, calmo);   // lampada della nicchia
  tv.aggiorna(tempo, dt);

  // suono
  const obiettivo = stato === 'guarda' ? 1 - fx.ovatta * 0.2 : stato === 'risveglio' ? tra(0, 0.7, tStato / CONFIG.risveglio) : 0;
  volumeVideo += (obiettivo - volumeVideo) * (1 - Math.exp(-dt * 9));
  const dist = Math.hypot(posa.x, posa.z - SCHERMO.z);
  suono.aggiorna({ video: volumeVideo, ovatta: fx.ovatta, fischio: fx.fischio,
    ronzio: stato === 'ingresso' || stato === 'nero' ? 0 : clamp(1.3 / (dist * dist), 0, 1) * (daSeduto() ? 0.25 : 1) });

  // palpebre, buio, sfocatura
  stile(ui.su, 'transform', `translateY(${((fx.palpebre - 1) * 125).toFixed(2)}%)`);
  stile(ui.giu, 'transform', `translateY(${((1 - fx.palpebre) * 125).toFixed(2)}%)`);
  stile(ui.buio, 'opacity', fx.buio.toFixed(3));
  stile(ui.sguardo, 'opacity', clamp(fx.sfoca / 9, 0, 1).toFixed(3));
  stile(ui.tela, 'filter', fx.sfoca > 0.15 ? `blur(${(fx.sfoca * Math.min(1, innerHeight / 800)).toFixed(1)}px)` : 'none');
  const invito = stato === 'cammina' && vicino();
  if (ui.siediti.hidden === invito) ui.siediti.hidden = !invito;
  const su = daSeduto() || stato === 'siede';
  if (ui.alzati.hidden === su) ui.alzati.hidden = !su;

  renderer.clear();
  renderer.render(scena, camera);
  // Ai due lati lo stesso ambiente ricomincia: si ridisegna spostato di un giro, solo se è
  // abbastanza vicino e nell'inquadratura. Così il passaggio destra-sinistra non ha stacchi.
  for (const lato of [-PASSO, PASSO]) {
    if (Math.abs(posa.x - lato) > 15.5 + 11) continue;
    copia.min.set(lato - 11, -1, -2); copia.max.set(lato + 11, 7, 18);
    if (!vista.setFromProjectionMatrix(proiezione.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)).intersectsBox(copia)) continue;
    camera.position.x -= lato;
    renderer.render(scena, camera);
    camera.position.x += lato;
    camera.updateMatrixWorld();
  }

  // se il dispositivo fatica, si riduce la risoluzione
  if (!document.hidden && reale < 0.25) {
    contati++; if (reale > 0.040) lenti++;
    if (contati >= 90) {
      if (lenti > 50) {
        if (densita > 1.25) { densita -= 0.25; misura(); } else nuvola.alleggerisci();
      }
      contati = lenti = 0;
    }
  }
}
vai('ingresso');
requestAnimationFrame(passo);

// ?prova : accesso allo stato per i test
if (new URLSearchParams(location.search).has('prova')) {
  window.prova = { tv, volume: () => volume, video, suono, io, fx, siediti, alzati, nuvola, lampada: ambiente.lampada, tempo: () => tempo, stato: () => stato, t: () => tStato, densita: () => densita, crt: tv.crt, comuni, renderer };
}
