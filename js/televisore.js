// Il monitor CRT: scocca, comandi e lo shader del tubo catodico.
import * as THREE from '../vendor/three.min.js';
import { CUBO, comuni } from './ambiente.js';

const N = 128;
export const SCHERMO = { w: 0.468, h: 0.351, y: CUBO.lato + 0.309, z: 0.90 };

// Anello a superellisse: n alto = spigoli vivi, n basso = tubo bombato.
function anello(w, h, n, z, cy = 0) {
  const p = [];
  const pot = (v) => Math.sign(v) * Math.abs(v) ** (2 / n);
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2 + 0.0001;
    p.push([(w / 2) * pot(Math.cos(a)), cy + (h / 2) * pot(Math.sin(a)), z]);
  }
  return p;
}
function raccordo(anelli) {
  const v = [], idx = [];
  for (let k = 0; k < anelli.length - 1; k++) {
    const b = v.length / 3;
    for (let i = 0; i <= N; i++) v.push(...anelli[k][i], ...anelli[k + 1][i]);
    for (let i = 0; i < N; i++) {
      const o = b + i * 2;
      idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function materialeCRT(video, attesa, scritta) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uVideo: { value: video }, uAttesa: { value: attesa },
      uUsaVideo: { value: 0 }, uPower: { value: 1 }, uGhost: { value: 0 }, uDisturbo: { value: 0 },
      uLinee: { value: 200 }, uScritta: { value: scritta }, uOsd: { value: 0 }, uTime: comuni.uTime, uDim: comuni.uDim,
    },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vW; varying vec3 vN;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uVideo, uAttesa, uScritta;
      uniform float uOsd;
      uniform float uUsaVideo, uPower, uGhost, uDisturbo, uLinee, uTime, uDim;
      varying vec2 vUv; varying vec3 vW; varying vec3 vN;
      float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      vec3 prendi(vec2 uv, float lod){
        vec2 s = step(0., uv) * step(uv, vec2(1.));
        vec3 c = uUsaVideo > .5 ? texture2D(uVideo, uv, lod).rgb : texture2D(uAttesa, uv, lod).rgb;
        return c * s.x * s.y;
      }
      void main(){
        vec2 q = vUv * 2. - 1.;
        // bordo del tubo: lati leggermente curvi, angoli tondi
        float e = pow(abs(q.x), 11.) + pow(abs(q.y), 11.);
        float bordo = 1. - smoothstep(.86, .97, e);

        // il quadrato 1:1 riempie il 4:3 come sul monitor in mostra
        vec2 uv = q * (1. + .022 * dot(q, q)) * .965 * .5 + .5;
        float riga = floor(uv.y * uLinee);
        float t = floor(uTime * 24.);
        float banda = smoothstep(.06, 0., abs(fract(uv.y + uTime * .07) - .5) - .01);
        uv.x += (hash(vec2(riga, t)) - .5) * (.0012 + uDisturbo * .05);
        uv.x += sin(uv.y * 9. + uTime * 3.) * (.0004 + uDisturbo * .02 + uGhost * .25);

        // accensione: una riga di luce che si apre
        float apri = smoothstep(.12, .75, uPower);
        float alt = mix(.006, 1.02, apri * apri);
        float finestra = smoothstep(alt + .01, alt - .004, abs(q.y)) * smoothstep(0., .08, uPower)
                       * smoothstep(smoothstep(0., .14, uPower) * 1.1 + .02, smoothstep(0., .14, uPower) * 1.1 - .05, abs(q.x));
        uv.y = (uv.y - .5) / max(alt, .02) + .5;

        vec2 cr = vec2(.0011 + .0012 * abs(q.x), 0.);
        vec3 c = vec3(prendi(uv + cr, 0.).r, prendi(uv, 0.).g, prendi(uv - cr, 0.).b);
        if (uGhost > .001) {
          vec2 g = vec2(uGhost, uGhost * .35);
          c = mix(c, (prendi(uv + g, 1.5) + prendi(uv - g, 1.5)) * .5, clamp(uGhost * 22., 0., .7));
        }
        // volume in sovrimpressione, come sui vecchi televisori
        if (uOsd > .001) {
          vec2 o = (uv - vec2(.09, .075)) / vec2(.82, .115);
          vec2 dentro = step(0., o) * step(o, vec2(1.));
          vec4 s = texture2D(uScritta, o);
          c = mix(c, s.rgb, s.a * uOsd * dentro.x * dentro.y);
        }
        vec3 alone = prendi(uv, 4.) * .6 + prendi(uv, 5.5) * .4;

        // neve analogica
        float neve = hash(vec2(floor(uv.x * uLinee * 1.33), riga) + t * 1.7);
        c = mix(c, vec3(neve), clamp(uDisturbo, 0., 1.) * .75);
        c += (neve - .5) * .045;

        // risposta dei fosfori: freddi e un po' slavati, come nelle foto
        c = pow(max(c, 0.), vec3(.94)) * vec3(.88, .96, 1.07);
        float lum = dot(c, vec3(.3, .59, .11));

        // righe e griglia: spariscono prima di diventare moiré
        float fy = uv.y * uLinee, fx = uv.x * uLinee * 1.34;
        float wy = fwidth(q.y) * .5 * uLinee, wx = fwidth(q.x) * .5 * uLinee * 1.34;
        float k = 1. - smoothstep(.34, .55, wy);
        float scan = .5 + .5 * cos((fract(fy) - .5) * 6.2831);
        c *= mix(1., mix(.52 + .30 * lum, 1.16, scan), k);
        float k2 = 1. - smoothstep(.34, .55, wx);
        float colonna = fract(fx + .5 * mod(riga, 2.));
        vec3 tri = .76 + .42 * vec3(1. - smoothstep(.12, .42, abs(colonna - .17)),
                                    1. - smoothstep(.12, .42, abs(colonna - .5)),
                                    1. - smoothstep(.12, .42, abs(colonna - .83)));
        c *= mix(vec3(1.), tri * 1.05, k2 * .8);

        c += alone * .16;
        c *= 1. + banda * .035;
        c *= .975 + .025 * sin(uTime * 61.) + .012 * sin(uTime * 7.3);
        c *= 1. - .30 * pow(length(q * vec2(.72, .78)), 3.);
        c = c * finestra + vec3(.85, .95, 1.) * finestra * (1. - apri) * 1.1;

        // vetro: nero mai del tutto nero, con un riflesso appena accennato
        vec3 V = normalize(cameraPosition - vW), n = normalize(vN);
        vec3 r = reflect(-V, n);
        float fres = pow(1. - max(dot(V, n), 0.), 3.);
        float stanza = smoothstep(-.35, .9, r.y) * .055 + smoothstep(.30, .36, r.x) * smoothstep(.62, .5, r.x) * smoothstep(-.1, .1, r.y) * .035;
        vec3 vetro = vec3(.016, .019, .020) + stanza * .22 + fres * .06;
        vetro *= mix(1., .55, uDim);
        vec3 fin = vetro + c * (1. - vetro);
        gl_FragColor = vec4(mix(vec3(.012), fin, bordo) * (1. - smoothstep(8., 15.5, distance(cameraPosition, vW))), 1.);
      }`,
  });
}

export function creaTelevisore(scena, videoEl) {
  const tv = new THREE.Group();
  const std = (color, roughness = 0.6, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, side: THREE.DoubleSide, ...extra });
  // Lambert ignora la RectAreaLight, che non fa ombre e filtrerebbe attraverso la scocca
  const opaco = (color) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
  const scocca = std(0x4a433c, 0.62), nero = opaco(0x1b1b1e), argento = opaco(0x8d877e);
  const labbro = std(0x0d0d10, 0.35, { emissive: 0xffffff, emissiveIntensity: 0 });

  const H = 0.539, cy = H / 2, sy = 0.309;
  // corpo rastremato verso il retro
  const corpo = new THREE.Mesh(raccordo([
    anello(0.001, 0.001, 8, -0.47, cy), anello(0.30, 0.28, 8, -0.47, cy), anello(0.36, 0.34, 9, -0.38, cy),
    anello(0.55, 0.49, 14, -0.27, cy), anello(0.60, H, 60, -0.24, cy), anello(0.60, H, 60, -0.002, cy),
    anello(0.594, H - 0.006, 60, 0.002, cy), anello(0.572, 0.426, 70, 0.002, sy),
  ]), scocca);
  tv.add(corpo);
  // filo di controluce sullo spigolo frontale: visibile anche da seduti, quando i fianchi non si vedono
  const filo = std(0x4a433c, 0.5, { emissive: 0xfff4e6, emissiveIntensity: 0.20 });
  tv.add(new THREE.Mesh(raccordo([anello(0.6004, H + 0.0004, 60, -0.004, cy), anello(0.5955, H - 0.0045, 60, 0.0026, cy)]), filo));
  // cornice nera e labbro attorno al vetro
  tv.add(new THREE.Mesh(raccordo([anello(0.572, 0.426, 70, 0.002, sy), anello(0.568, 0.422, 70, -0.003, sy), anello(0.512, 0.392, 18, -0.004, sy)]), nero));
  tv.add(new THREE.Mesh(raccordo([anello(0.512, 0.392, 18, -0.004, sy), anello(0.470, 0.353, 12, -0.026, sy)]), labbro));

  const box = (w, h, d, x, y, z, m) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z); tv.add(b); return b;
  };
  // feritoie sul retro della scocca
  for (let i = 0; i < 9; i++) box(0.30, 0.004, 0.09, 0, H + 0.0003, -0.06 - i * 0.0001, nero).visible = i === 0;
  // fascia dei led e pannello comandi
  box(0.572, 0.024, 0.006, 0, 0.071, 0.002, nero);
  box(0.478, 0.044, 0.004, 0.044, 0.033, 0.001, nero);
  box(0.056, 0.048, 0.008, -0.257, 0.033, 0.002, argento);
  box(0.012, 0.040, 0.010, 0.112, 0.034, 0.004, argento);
  const tasti = new THREE.InstancedMesh(new THREE.BoxGeometry(0.0065, 0.013, 0.005), opaco(0x2b2a2c), 28);
  const M = new THREE.Matrix4();
  for (let i = 0; i < 28; i++) tasti.setMatrixAt(i, M.makeTranslation(-0.180 + (i % 14) * 0.0165, i < 14 ? 0.044 : 0.022, 0.005));
  tv.add(tasti);
  box(0.044, 0.010, 0.004, 0.078, 0.022, 0.003, argento);
  // MANOPOLE: quella grande è il volume, le due piccole la seguono come un ingranaggio
  const manopole = [];
  for (const [x, y, r, s] of [[-0.2475, 0.033, 0.0155, 1], [-0.2745, 0.045, 0.0058, -2], [-0.2745, 0.021, 0.0058, -2]]) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(r * 0.88, r, 0.016, 32).rotateX(Math.PI / 2), nero));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(r * 1.12, r * 1.12, 0.003, 32).rotateX(Math.PI / 2).translate(0, 0, -0.006), opaco(0x3a3a3c)));
    const tacca = new THREE.Mesh(new THREE.BoxGeometry(r * 0.16, r * 0.62, 0.002), new THREE.MeshBasicMaterial({ color: s === 1 ? 0xe9e6e0 : 0x8d8a85 }));
    tacca.position.set(0, r * 0.50, 0.0085);
    g.add(tacca);
    g.position.set(x, y, 0.012);
    g.userData.senso = s;
    tv.add(g); manopole.push(g);
  }
  box(0.046, 0.0045, 0.002, -0.228, 0.511, 0.0, argento);
  // spie: rossa, verde, verde, rossa
  const spie = [[0.008, 0xff2a3c], [0.051, 0x2ee06a], [0.096, 0x2ee06a], [0.154, 0xff2418]].map(([x, col]) => {
    const m = new THREE.MeshBasicMaterial({ color: col });
    box(0.0035, 0.007, 0.002, x, 0.072, 0.006, m); return m;
  });
  for (const x of [-0.24, 0.24]) for (const z of [-0.04, -0.2]) box(0.05, 0.012, 0.04, x, -0.004, z, nero);

  // vetro bombato
  const vetro = new THREE.PlaneGeometry(0.476, 0.359, 48, 36);
  const p = vetro.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / 0.238, v = p.getY(i) / 0.1795;
    p.setZ(i, 0.020 * (1 - (u * u + v * v) / 2));
  }
  vetro.computeVertexNormals();
  const tex = (t) => {
    t.colorSpace = THREE.NoColorSpace;          // lo shader lavora già in spazio schermo
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
    return t;
  };
  const texVideo = tex(new THREE.VideoTexture(videoEl));
  // striscia del volume, ridisegnata solo quando cambia
  const cvo = document.createElement('canvas'); cvo.width = 1024; cvo.height = 108;
  const co = cvo.getContext('2d');
  const texOsd = new THREE.CanvasTexture(cvo); texOsd.colorSpace = THREE.NoColorSpace;
  const crt = materialeCRT(texVideo, tex(new THREE.TextureLoader().load('media/schermo.jpg')), texOsd);
  let osd = 0;
  const schermo = new THREE.Mesh(vetro, crt);
  schermo.position.set(0, sy, -0.028);
  tv.add(schermo);

  // zona di presa attorno alle manopole, larga abbastanza per un dito
  const presaVolume = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.084, 0.03), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  presaVolume.position.set(-0.254, 0.034, 0.02);

  // luce dello schermo sugli oggetti vicini
  const lampada = new THREE.PointLight(0xffffff, 0, 5, 1.8);
  lampada.position.set(0, sy, 0.22);
  tv.add(lampada);

  tv.traverse((o) => { if (o.isMesh && o !== schermo) o.castShadow = o.receiveShadow = true; });
  tv.add(presaVolume);
  tv.position.set(CUBO.x, CUBO.lato + 0.010, SCHERMO.z);
  scena.add(tv);

  // colore medio del fotogramma, campionato poche volte al secondo
  const cv = document.createElement('canvas'); cv.width = cv.height = 4;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const medio = new THREE.Vector3(), scelto = new THREE.Vector3(0.0, 0.05, 0.015);
  let prossimo = 0;
  return {
    crt, schermo, presaVolume, gruppo: tv,
    // v da 0 a 1; mostra = fa comparire l'indicatore sullo schermo
    volume(v, mostra = true) {
      for (const g of manopole) g.rotation.z = g.userData.senso * (0.5 - v) * Math.PI * 1.5;
      if (!mostra) return;
      osd = 2.2;
      co.clearRect(0, 0, 1024, 108);
      co.fillStyle = 'rgba(0,0,0,.62)'; co.fillRect(0, 0, 1024, 108);
      co.fillStyle = '#22e04a'; co.font = '700 58px ui-monospace, Consolas, Menlo, monospace'; co.textBaseline = 'middle';
      co.fillText('VOLUME', 26, 57);
      const n = 20, pieni = Math.round(v * n);
      for (let i = 0; i < n; i++) {
        co.globalAlpha = i < pieni ? 1 : 0.22;
        co.fillRect(286 + i * 35.5, i < pieni ? 24 : 46, 22, i < pieni ? 60 : 16);
      }
      co.globalAlpha = 1;
      texOsd.needsUpdate = true;
    },
    aggiorna(t, dt) {
      osd = Math.max(0, osd - dt);
      crt.uniforms.uOsd.value = Math.min(1, osd * 3);
      const acceso = crt.uniforms.uUsaVideo.value > 0.5;
      if (t > prossimo) {
        prossimo = t + 0.12;
        if (acceso && videoEl.readyState >= 2) {
          cx.drawImage(videoEl, 0, 0, 4, 4);
          const d = cx.getImageData(0, 0, 4, 4).data;
          scelto.set(0, 0, 0);
          for (let i = 0; i < 64; i += 4) { scelto.x += d[i]; scelto.y += d[i + 1]; scelto.z += d[i + 2]; }
          scelto.multiplyScalar(1 / (16 * 255));
        } else scelto.set(0.0, 0.05, 0.015);
      }
      medio.lerp(scelto, 1 - Math.exp(-dt * 14));
      const pw = Math.min(crt.uniforms.uPower.value, 1);
      comuni.uScreen.value.copy(medio).multiplyScalar(pw);
      const m = Math.max(medio.x, medio.y, medio.z, 0.001);
      lampada.color.setRGB(medio.x / m, medio.y / m, medio.z / m);
      lampada.intensity = m * pw * 0.42;
      filo.emissiveIntensity = 0.20 * comuni.uLuce.value;
      labbro.emissive.copy(lampada.color); labbro.emissiveIntensity = m * pw * 0.035;
      spie[3].color.setHex(Math.sin(t * 2.2) > -0.7 ? 0xff2418 : 0x5a0f0a);
    },
  };
}
