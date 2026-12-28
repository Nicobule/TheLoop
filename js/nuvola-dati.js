// L'ambiente come point cloud, sul modello delle scansioni laser / fotogrammetriche:
// superfici fatte solo di punti piccoli, opachi e colorati, con vuoti neri dove "manca il dato".
// Tutto (forma, colore, luce della nicchia, ombre) si calcola una volta al caricamento.
// Questo file è solo calcolo (niente three.js): gira in un worker, così la pagina non si blocca.

// ── Rumore deterministico: il paesaggio è lo stesso a ogni visita ──
let seme = 20261228;
const caso = () => { seme = (seme + 0x6d2b79f5) | 0; let t = Math.imul(seme ^ (seme >>> 15), 1 | seme); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const TAB = new Float32Array(65536);
for (let i = 0; i < 65536; i++) TAB[i] = caso();
function rumore(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = (xi & 255) | ((yi & 255) << 8), b = ((xi + 1) & 255) | ((yi & 255) << 8);
  const c = (xi & 255) | (((yi + 1) & 255) << 8), d = ((xi + 1) & 255) | (((yi + 1) & 255) << 8);
  const s = TAB[a] + (TAB[b] - TAB[a]) * fx;
  return s + (TAB[c] + (TAB[d] - TAB[c]) * fx - s) * fy;
}
const fbm = (x, y) => rumore(x, y) * 0.52 + rumore(x * 2.03 + 17, y * 2.03 + 5) * 0.27 + rumore(x * 4.1 + 3, y * 4.1 + 41) * 0.14 + rumore(x * 8.3 + 9, y * 8.3) * 0.07;
const cresta = (x, y) => { const n = 1 - Math.abs(2 * rumore(x, y) - 1); return n * n; };
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const liscio = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// ── Luce della nicchia: visibilità con sorgente estesa, così la penombra si forma da sola nei punti ──
const inArco = (N, x, y) => {
  if (Math.abs(x) > N.wF || y < 0) return false;
  const f = N.aF - N.hF, R = (N.wF * N.wF + f * f) / (2 * f);
  return y < N.aF - R + Math.sqrt(R * R - x * x);
};
function tagliaBox(ox, oy, oz, dx, dy, dz, b) {
  let a = 0, c = 0.995;
  for (const [o, d, m, M] of [[ox, dx, b[0], b[1]], [oy, dy, b[2], b[3]], [oz, dz, b[4], b[5]]]) {
    if (Math.abs(d) < 1e-6) { if (o < m || o > M) return false; continue; }
    let t0 = (m - o) / d, t1 = (M - o) / d; if (t0 > t1) [t0, t1] = [t1, t0];
    a = Math.max(a, t0); c = Math.min(c, t1); if (a > c) return false;
  }
  return true;
}
const BOX_CUBO = [-0.4, 0.4, 0, 0.8, 0.22, 1.02], BOX_TV = [-0.3, 0.3, 0.8, 1.35, 0.45, 0.9], BOX_SEDUTA = [-0.22, 0.22, 0, 0.44, 2.18, 2.62];
const ASSE = (() => { const v = [0, -2.32, 2.9], l = Math.hypot(...v); return v.map((a) => a / l); })();
function faro(N, x, y, z, nx, ny, nz, suSeduta = false) {
  if (z < 0.02) return 0;
  const a = caso() * 6.283, r = Math.sqrt(caso()) * 0.16;
  const ox = Math.cos(a) * r, oy = 2.32 + Math.sin(a) * r * 0.6, oz = -0.4;
  const dx = x - ox, dy = y - oy, dz = z - oz, d = Math.hypot(dx, dy, dz);
  const cono = liscio(0.62, 1, (dx * ASSE[0] + dy * ASSE[1] + dz * ASSE[2]) / d);
  if (cono <= 0) return 0;
  const inc = -(dx * nx + dy * ny + dz * nz) / d;
  if (inc <= 0) return 0;
  const t = -oz / dz;
  if (!inArco(N, ox + dx * t, oy + dy * t)) return 0;
  if (tagliaBox(ox, oy, oz, dx, dy, dz, BOX_CUBO) || tagliaBox(ox, oy, oz, dx, dy, dz, BOX_TV)) return 0;
  if (!suSeduta && tagliaBox(ox, oy, oz, dx, dy, dz, BOX_SEDUTA)) return 0;
  return cono * inc / Math.pow(d / 2.6, 1.7);
}

export function generaNuvola(N, CUBO, SEDUTA, mobile) {
  const q = mobile ? 0.36 : 1;
  const MAX = Math.round(2400000 * q);
  const pos = new Float32Array(MAX * 3), col = new Uint8Array(MAX * 4);
  let k = 0;
  // Bianco su nero. Ogni punto ha due luminosità separate: "amb" c'è sempre,
  // "luce" è quella della nicchia e segue la lampada che si accende e si spegne.
  // "moto": quanto il punto è libero di muoversi (1 = sul ciglio di una rottura o al bordo del mondo).
  const metti = (x, y, z, amb, luce, dim = 0.25, moto = 0) => {
    if (k >= MAX) return;
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
    const v = 0.80 + caso() * 0.40;                  // rumore di lettura
    col[k * 4] = clamp(amb * v) * 255; col[k * 4 + 1] = clamp(luce * v) * 255; col[k * 4 + 2] = clamp(moto) * 255; col[k * 4 + 3] = dim * 255;
    k++;
  };

  // 1. PAVIMENTO: piano, consumato, con crepe e zone mancanti; si perde nel nero
  const nT = Math.round(1350000 * q);
  for (let i = 0; i < nT; i++) {
    const u = caso(), a = caso() * Math.PI * 2;
    const r = u < 0.52 ? 5 * Math.pow(caso(), 0.56) : 5 + 10 * Math.pow(caso(), 1.25);
    const x = Math.cos(a) * r, z = 2.2 + Math.sin(a) * r;
    if (Math.abs(x) < 0.4 && z > 0.22 && z < 1.02) continue;
    if (Math.abs(x) < 0.22 && Math.abs(z - SEDUTA.z) < 0.22) continue;
    if (z < 0 && (z < -N.fondo || Math.abs(x) > mix(N.wF, N.wB, clamp(-z / N.fondo)))) continue;
    if (caso() < liscio(7, 15, r) * 1.05) continue;
    const mac = fbm(x * 0.7 + 9, z * 0.7 + 77), fine = rumore(x * 27, z * 27);
    const wx = x + rumore(x * 1.1, z * 1.1) * 1.4, wz = z + rumore(x * 1.1 + 40, z * 1.1) * 1.4;
    const crepa = cresta(wx * 0.75 + 5, wz * 0.75), ragnatela = cresta(wx * 2.6 + 31, wz * 2.6);
    const lontano = liscio(0.9, 2.6, Math.min(Math.hypot(x, z - 0.6), Math.hypot(x, z - 2.4) + 0.5));
    // lastre saltate, bordi netti
    const manca = fbm(x * 0.95 + 60, z * 0.95 + 20);
    if (manca > mix(0.80, 0.615, lontano)) continue;
    if (crepa > 0.9975 - 0.012 * liscio(0.45, 0.65, mac) || (ragnatela > 0.988 && mac > 0.52)) continue;
    const orlo = liscio(0.10, 0.0, mix(0.80, 0.615, lontano) - manca);   // il ciglio della rottura prende luce
    const amb = (0.13 + 0.34 * mac + 0.20 * (fine - 0.5) + 0.30 * orlo) * mix(1, 0.6, liscio(6, 14, r));
    const w = z < 0.02 ? 0.95 : faro(N, x, 0, z, 0, 1, 0) * 1.05 + 0.5 * Math.exp(-z * 4) * liscio(1.0, 0.5, Math.abs(x));
    const moto = Math.max(liscio(0.075, 0, mix(0.80, 0.615, lontano) - manca), liscio(6, 10.5, r), 0.35 * liscio(0.955, 0.985, crepa) * lontano);
    metti(x, (fine - 0.5) * 0.006 - (crepa > 0.98 ? 0.008 : 0), z, amb, w * (0.72 + 0.4 * fine), r > 7 ? 0.32 : 0.21 + caso() * 0.14, moto);
  }

  // 2. MURO: intonaco rovinato, sempre più lacunoso allontanandosi dalla nicchia
  const nM = Math.round(620000 * q);
  for (let i = 0; i < nM; i++) {
    const x = (caso() < 0.5 ? -1 : 1) * 8.5 * (Math.exp(2.3 * caso()) - 1) / (Math.exp(2.3) - 1), y = 5.6 * Math.pow(caso(), 1.05);
    if (inArco(N, x, y)) continue;
    const mac = fbm(x * 0.9 + 12, y * 0.9 + 4), cre = cresta(x * 1.4 + 5, y * 0.8 + mac * 2);
    let fuga = Math.max(liscio(1.6, 7.5, Math.abs(x)), liscio(2.7, 5.4, y));
    fuga += (fbm(x * 0.8 + 50, y * 0.8) - 0.47) * 1.5 * liscio(0, 0.3, fuga);
    if (caso() < fuga * 1.12) continue;
    const crollo = fbm(x * 1.7 + 80, y * 1.7);
    if (crollo > 0.67 && Math.abs(x) > 0.95) continue;
    if (cre > 0.968) continue;                        // crepe: nero pieno
    const dd = Math.hypot(Math.max(Math.abs(x) - N.wF, 0), Math.max(y - N.aF, 0));
    const umido = liscio(0.46, 0.68, mac), g = rumore(x * 24, y * 24), orlo = Math.abs(x) > 0.95 ? liscio(0.05, 0, 0.67 - crollo) : 0;
    const amb = (0.30 + 0.30 * rumore(x * 3, y * 3) + 0.26 * (g - 0.5) + 0.35 * orlo) * mix(1, 0.42, umido);
    const luce = (0.85 * Math.exp(-dd * 6) + 0.34 * Math.exp(-dd * 1.3)) * (0.75 + 0.4 * g) * mix(1, 0.65, umido);
    const moto = Math.max(Math.abs(x) > 0.95 ? liscio(0.07, 0, 0.67 - crollo) : 0, liscio(0.30, 0.95, fuga), 0.35 * liscio(0.92, 0.968, cre));
    metti(x, y, 0.004 + (mac + g * 0.35) * 0.022, amb, luce, 0.21 + caso() * 0.16, moto);
  }

  // 3. NICCHIA: fitta, è la sorgente
  const nN = Math.round(190000 * q);
  for (let i = 0; i < nN; i++) {
    let x, y, z, lato = 0;
    if (caso() < 0.52) {
      x = (caso() * 2 - 1) * N.wB; y = caso() * N.aB; z = -N.fondo + 0.004;
      const f = N.aB - N.hB, R = (N.wB * N.wB + f * f) / (2 * f);
      if (y > N.aB - R + Math.sqrt(R * R - x * x)) continue;
    } else {
      const s = caso(); z = -s * N.fondo; lato = 1;
      const w = mix(N.wF, N.wB, s), h = mix(N.hF, N.hB, s), ap = mix(N.aF, N.aB, s);
      if (caso() < 0.76) { x = (caso() < 0.5 ? -1 : 1) * (w - 0.004); y = caso() * h; }
      else { x = (caso() * 2 - 1) * w; const f = ap - h, R = (w * w + f * f) / (2 * f); y = ap - R + Math.sqrt(R * R - x * x) - 0.004; }
    }
    const g = Math.exp(-Math.pow(Math.max(y - 1, 0) / 0.95, 1.5));
    const mac = fbm(x * 3 + z * 4 + 20, y * 3), fine = rumore((x + z) * 40, y * 40);
    const crepa = cresta((x + z) * 1.9 + 14, y * 1.1 + mac * 1.5);
    if (crepa > 0.978 || (mac > 0.70 && y > 1.4)) continue;
    metti(x, y, z, (0.10 + 0.16 * mac + 0.06 * fine) * (lato ? 1.25 : 0.9), (mix(0.34, 0.92, g) + lato * 0.08) * (0.80 + 0.2 * fine + 0.25 * (mac - 0.5)), 0.14 + caso() * 0.11, y > 1.4 ? 0.5 * liscio(0.06, 0, 0.70 - mac) : 0);
  }

  // 4. CUBO: bianco, scheggiato, in controluce
  const nC = Math.round(150000 * q), h = CUBO.lato / 2;
  for (let i = 0; i < nC; i++) {
    const a = caso() * 2 - 1, b = caso() * 2 - 1, s = caso();
    let x, y, z, l, luce = 0;
    if (s < 0.40) {            // fronte
      x = a * h; y = h + b * h; z = CUBO.z + h + 0.002; l = 0.36 - 0.12 * Math.exp(-y * 5);
    } else if (s < 0.82) {     // fianchi
      x = (s < 0.61 ? -1 : 1) * (h + 0.002); y = h + b * h; z = CUBO.z + a * h;
      l = 0.27; luce = 0.85 * Math.pow(liscio(0.85, 0.20, z), 1.4);
    } else {                   // piano
      x = a * h; z = CUBO.z + b * h; y = CUBO.lato + 0.002;
      if (Math.abs(x) < 0.29 && z > 0.46 && z < 0.89) continue;
      l = 0.30; luce = 0.75 * liscio(0.75, 0.2, z) + 0.25 * liscio(0.30, 0.4, Math.abs(x)) * liscio(1.02, 0.5, z);
    }
    const p = x + z * 1.3, fine = rumore(p * 34, y * 34 + z * 9), mac = fbm(p * 3 + 3, y * 3 + z);
    const spigolo = Math.min(h - Math.abs(x), Math.abs(CUBO.lato - y));
    if (cresta(p * 1.6 + 2, y * 1.2 + mac) > 0.988) continue;
    if (mac + liscio(0.07, 0, spigolo) * 0.13 > 0.76) continue;
    metti(x, y, z, l * (0.72 + 0.35 * fine + 0.5 * (mac - 0.5)), luce * (0.85 + 0.2 * fine), 0.15 + caso() * 0.10, y < 0.6 ? 0.35 * liscio(0.06, 0, 0.76 - mac - liscio(0.07, 0, spigolo) * 0.13) : 0);
  }

  // 4b. SEDUTA: un cubo più piccolo della stessa materia, colpito in alto e dietro dal controluce
  const nU = Math.round(62000 * q), hs = SEDUTA.lato / 2;
  for (let i = 0; i < nU; i++) {
    const a = (caso() * 2 - 1) * hs, b = (caso() * 2 - 1) * hs, f = Math.floor(caso() * 5), e = hs + 0.002;
    let x = SEDUTA.x, y = hs, z = SEDUTA.z, nx = 0, ny = 0, nz = 0, l = 0.30;
    if (f === 0) { x += a; z += b; y = SEDUTA.lato + 0.002; ny = 1; l = 0.32; }
    else if (f === 1) { x += a; y += b; z += e; nz = 1; l = 0.36; }
    else if (f === 2) { x += a; y += b; z -= e; nz = -1; l = 0.22; }
    else { nx = f === 3 ? -1 : 1; x += nx * e; y += b; z += a; l = 0.28; }
    if (y < 0) continue;
    const p = x * 1.0 + z * 1.3, fine = rumore(p * 40, y * 40 + z * 11), mac = fbm(p * 4.2 + 71, y * 4.2 + z);
    const spigolo = Math.min(hs - Math.abs(a), f === 0 ? hs - Math.abs(b) : SEDUTA.lato - y);
    if (cresta(p * 2.3 + 6, y * 1.8 + mac) > 0.990) continue;
    const manca = 0.75 - mac - liscio(0.05, 0, spigolo) * 0.14;
    if (manca < 0) continue;
    const luce = faro(N, x, y, z, nx, ny, nz, true) * 1.15 + (nx ? 0.16 * liscio(2.62, 2.18, z) : 0);
    metti(x, y, z, l * (0.72 + 0.35 * fine + 0.5 * (mac - 0.5)) * (0.75 + 0.25 * liscio(0, 0.2, y)), luce * (0.85 + 0.2 * fine), 0.14 + caso() * 0.10, 0.45 * liscio(0.06, 0, manca));
  }

  // 5. LETTURE SPURIE: pochi punti staccati dal muro
  const nS = Math.round(5000 * q);
  for (let i = 0; i < nS; i++) {
    const x = (caso() * 2 - 1) * 7, y = caso() * 5.4;
    if (Math.abs(x) < 1.3 && y < 3) continue;
    metti(x, y, 0.02 + Math.pow(caso(), 3) * 0.7, 0.5, 0, 0.32, 1);
  }

  // ordine casuale: disegnandone solo una parte la nuvola si dirada in modo uniforme
  for (let i = k - 1; i > 0; i--) {
    const j = Math.floor(caso() * (i + 1));
    for (let c = 0; c < 3; c++) { const s = pos[i * 3 + c]; pos[i * 3 + c] = pos[j * 3 + c]; pos[j * 3 + c] = s; }
    for (let c = 0; c < 4; c++) { const s = col[i * 4 + c]; col[i * 4 + c] = col[j * 4 + c]; col[j * 4 + c] = s; }
  }
  return { pos: pos.slice(0, k * 3), col: col.slice(0, k * 4) };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data: [N, CUBO, SEDUTA, mobile] }) => {
    const r = generaNuvola(N, CUBO, SEDUTA, mobile);
    self.postMessage(r, [r.pos.buffer, r.col.buffer]);
  };
}
