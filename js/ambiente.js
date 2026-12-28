// Lo spazio nero: muro con nicchia ad arco, cubo, pavimento, seduta, particelle.
// Nicchia, muro e cubo hanno la luce dipinta negli shader; pavimento, seduta e
// televisore ricevono luci e ombre vere (controluce dentro la nicchia, schermo).
import * as THREE from '../vendor/three.min.js';
import { creaNuvola, creaSuolo } from './nuvola.js';

// Misure in metri. Il muro sta su z = 0, il visitatore si muove in z > 0.
export const CUBO = { x: 0, z: 0.62, lato: 0.8 };
export const SEDUTA = { x: 0, z: 2.4, lato: 0.44 };   // stesso ingombro e altezza dello sgabello che sostituisce
const NICCHIA = { wF: 0.68, hF: 2.56, aF: 2.70, wB: 0.54, hB: 2.28, aB: 2.39, fondo: 0.5 };

// Il mondo è un anello: ogni PASSO metri in orizzontale si ripete identico.
// Deve restare maggiore della distanza a cui tutto è già buio (15,5 m).
export const PASSO = 20;

export const comuni = {
  uTime: { value: 0 },
  uDim: { value: 0 },                               // 0 = in piedi, 1 = penombra da seduti
  uScreen: { value: new THREE.Vector3(0, 0, 0) },   // colore medio dello schermo
  uUser: { value: new THREE.Vector3() },
  uScale: { value: 800 },                           // px per metro a distanza 1
  uFaint: { value: 0 },
  uSeat: { value: 0 },
  uLuce: { value: 1 },                              // lampada della nicchia: 0 spenta, 1 accesa
};

// Colore del vuoto, condiviso da shader e sfondo.
export const VUOTO = [0, 0, 0];

const GLSL = /* glsl */`
  uniform float uTime, uDim, uLuce;
  uniform vec3 uScreen;
  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  float fbm(vec2 p){ return noise(p)*.5 + noise(p*2.1+7.)*.25 + noise(p*4.3+3.)*.125 + noise(p*8.7)*.0625; }
  float boxDist(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
  vec3 vuoto(){ return vec3(${VUOTO.map((v) => v.toFixed(3)).join(',')}); }
  // Luce ambiente: appena percettibile, cala ancora da seduti. La luce della nicchia no.
  vec3 ambiente(vec3 c){ return c * vec3(.115, .110, .108) * mix(1., .55, uDim); }
  vec3 nebbia(vec3 c, float d){ float f = smoothstep(8., 15.5, d); return mix(c, vuoto(), f); }
  vec3 grana(vec3 c){ return c + (hash(gl_FragCoord.xy + fract(uTime)) - .5) / 150.; }
`;

function materiale(corpo) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: comuni.uTime, uDim: comuni.uDim, uScreen: comuni.uScreen, uLuce: comuni.uLuce },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      varying vec3 vP; varying vec3 vN;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      varying vec3 vP; varying vec3 vN;
      ${GLSL}
      void main(){
        float d = distance(vP, cameraPosition);
        ${corpo}
        gl_FragColor = vec4(grana(nebbia(c, d)), 1.);
      }`,
  });
}

// Contorno dell'arco ribassato, da terra a terra.
function arco(w, spalla, apice, passi = 48) {
  const f = apice - spalla;
  const R = (w * w + f * f) / (2 * f);
  const a = Math.asin(w / R);
  const punti = [new THREE.Vector2(-w, 0)];
  for (let i = 0; i <= passi; i++) {
    const t = -a + (2 * a * i) / passi;
    punti.push(new THREE.Vector2(Math.sin(t) * R, apice - R + Math.cos(t) * R));
  }
  punti.push(new THREE.Vector2(w, 0));
  return punti;
}

function creaNicchia(gruppo) {
  const { wF, hF, aF, wB, hB, aB, fondo } = NICCHIA;
  const davanti = arco(wF, hF, aF), dietro = arco(wB, hB, aB);

  // Muro: si sgretola in scaglie man mano che ci si allontana dalla nicchia.
  const L = 9, H = 6.5;
  const sagoma = new THREE.Shape([
    new THREE.Vector2(-L, 0), ...davanti,
    new THREE.Vector2(L, 0), new THREE.Vector2(L, H), new THREE.Vector2(-L, H),
  ]);
  gruppo.add(new THREE.Mesh(new THREE.ShapeGeometry(sagoma), materiale(/* glsl */`
    float fuga = max(smoothstep(1.7, 5.6, abs(vP.x)), smoothstep(2.9, 5.2, vP.y));
    fuga += (fbm(vP.xy * 1.3) - .47) * .5 * smoothstep(0., .25, fuga);
    vec2 cella = floor(vP.xy / .014);
    float respiro = sin(uTime * .35 + hash(cella + 9.) * 6.28) * .03;
    if (hash(cella) < fuga * 1.15 - .12 + respiro) discard;
    float grana1 = fbm(vP.xy * 3.) - .47, grana2 = noise(vP.xy * 60.) - .5;
    vec3 c = vec3(.855, .85, .84) + grana1 * .035 + grana2 * .012;
    c -= .10 * exp(-vP.y * 5.) + .05 * exp(-vP.y * 1.2);
    // spigolo della nicchia
    float bordo = abs(abs(vP.x) - ${wF.toFixed(2)});
    c -= .03 * exp(-bordo * 14.) * smoothstep(${hF.toFixed(2)}, ${(hF - 0.5).toFixed(2)}, vP.y);
    // alone tenue della nicchia sullo spigolo, il resto si perde nel nero
    float lontano = length(vec2(max(abs(vP.x) - ${wF.toFixed(2)}, 0.), max(vP.y - ${aF.toFixed(2)}, 0.)));
    vec3 alone = vec3(uLuce) * (.085 * exp(-lontano * 9.) + .035 * exp(-lontano * 2.2));
    c = mix(alone * c * .35, vuoto(), clamp(fuga, 0., 1.) * .75);
  `)));

  // Interno: chiarissimo in basso, dietro al cubo, sfuma verso il grigio caldo in alto.
  const luce = /* glsl */`
    float su = max(vP.y - 1.0, 0.);
    float g = exp(-pow(su / .82, 1.5));
    vec3 ombra = vec3(.10);
    float macchie = fbm(vP.xy * 2.6 + vP.z * 3.) - .47;
    vec3 tinta = vec3(.50);
  `;
  const spalle = [], idx = [];
  davanti.forEach((p, i) => {
    const q = dietro[i];
    spalle.push(p.x, p.y, 0, q.x, q.y, -fondo);
    if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k, k - 1, k + 1); }
  });
  const gs = new THREE.BufferGeometry();
  gs.setAttribute('position', new THREE.Float32BufferAttribute(spalle, 3));
  gs.setIndex(idx); gs.computeVertexNormals();
  gruppo.add(new THREE.Mesh(gs, materiale(/* glsl */`
    ${luce}
    float soffitto = abs(normalize(vN).y);
    g = mix(g, max(g, .42), soffitto * .8);
    vec3 c = mix(ombra + .07, tinta, clamp(g * 1.08, 0., 1.)) + macchie * .03 * (1. - g);
    c -= .05 * smoothstep(-.36, -.5, vP.z) * (1. - g * .8);
    c = max(c, 0.) * uLuce;
  `)));
  const gb = new THREE.ShapeGeometry(new THREE.Shape(dietro));
  const fondoMesh = new THREE.Mesh(gb, materiale(/* glsl */`
    ${luce}
    vec3 c = mix(ombra, tinta, g) + macchie * .05 * (1. - g);
    c -= .045 * smoothstep(${(wB - 0.16).toFixed(2)}, ${wB.toFixed(2)}, abs(vP.x)) * (1. - g);
    // piccoli fori e scrostature dell'intonaco
    vec2 cel = floor(vP.xy * 5.), fr = fract(vP.xy * 5.) - .5;
    vec2 off = vec2(hash(cel), hash(cel + 3.)) * .7 - .35;
    float foro = smoothstep(.028, .014, length((fr - off) * vec2(1., .8 + hash(cel + 5.))));
    c = mix(c, vec3(.16, .14, .12), foro * step(.62, hash(cel + 11.)) * step(1.35, vP.y) * .8);
    c = max(c, 0.) * uLuce;
  `));
  fondoMesh.position.z = -fondo;
  gruppo.add(fondoMesh);
}

function creaPavimento(gruppo) {
  creaSuolo(gruppo);


}

function creaCubo(gruppo) {
  const l = CUBO.lato;
  const m = new THREE.Mesh(new THREE.BoxGeometry(l, l, l), materiale(/* glsl */`
    vec3 n = normalize(vN);
    vec3 base = vec3(.90, .895, .885);
    vec3 calda = vec3(.45 * uLuce);
    float intonaco = 1. + (fbm(vP.xy * 5. + vP.z * 7.) - .47) * .22;
    vec3 c = ambiente(base) * .35;
    if (n.y > .5) {
      float dt = max(boxDist(vP.xz - vec2(0., .77), vec2(.27, .10)), 0.);
      // controluce sul piano: dietro e ai lati del monitor, che fa ombra davanti a sé
      c += calda * (.78 * smoothstep(.62, .20, vP.z) + .20 * smoothstep(.27, .40, abs(vP.x)) * smoothstep(1.05, .5, vP.z));
      c *= 1. - .55 * exp(-dt * 26.) - .20 * exp(-dt * 7.);
      c += uScreen * .42 * smoothstep(.87, .95, vP.z) * exp(-abs(vP.x) * 2.);
    } else if (n.z > .5) {
      // faccia verso il visitatore: in ombra, sfiorata dallo schermo
      c *= 1.05 - .35 * exp(-vP.y * 4.);
      c += uScreen * .085 * exp(-(.8 - vP.y) * 3.2) * exp(-abs(vP.x) * 1.2);
      float s = smoothstep(.62, .80, fbm(vec2(vP.x * 38., vP.y * 150.)) + .22 - (.8 - vP.y) * 26.) * smoothstep(.45, .7, noise(vec2(vP.x * 7., 4.)));
      c *= 1. - .35 * s;
    } else {
      // fianchi: luce radente dalla nicchia
      c += calda * .72 * pow(smoothstep(.78, .20, vP.z), 1.6) * (1. - .25 * exp(-vP.y * 5.));
    }
    c *= intonaco * .62;
  `));
  m.position.set(CUBO.x, l / 2, CUBO.z);
  m.castShadow = true;
  gruppo.add(m);
  return m;
}

function creaSeduta(gruppo) {
  // corpo nero: la superficie visibile sono i punti (nuvola-dati.js), come per il cubo del monitor
  const l = SEDUTA.lato;
  const m = new THREE.Mesh(new THREE.BoxGeometry(l, l, l), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  m.position.set(SEDUTA.x, l / 2, SEDUTA.z);
  m.castShadow = true;
  gruppo.add(m);
  // volume invisibile, più comodo da toccare
  const presa = new THREE.Mesh(new THREE.BoxGeometry(l + 0.14, l + 0.14, l + 0.14), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  presa.position.copy(m.position);
  gruppo.add(presa);
  return presa;
}

export function creaAmbiente(scena, mobile) {
  const g = new THREE.Group();
  creaNicchia(g);
  creaPavimento(g);
  creaCubo(g);
  const presa = creaSeduta(g);
  const nuvola = creaNuvola(g, comuni, NICCHIA, CUBO, SEDUTA, mobile);
  scena.add(g);
  // Ambiente quasi spento: basta a leggere la scocca, non rischiara il nero.
  const cielo = new THREE.HemisphereLight(0xe2e2e2, 0x262626, 0.30);
  const taglio = new THREE.DirectionalLight(0xdfe6f2, 0.10);
  taglio.position.set(1.5, 4, 3);
  scena.add(cielo, taglio);

  // CONTROLUCE, tutto dentro la nicchia.
  // 1. Pannello morbido grande quanto il fondo: disegna il filo di luce attorno alla scocca.
  THREE.RectAreaLightUniformsLib.init();
  const pannello = new THREE.RectAreaLight(0xfff8f0, 3.2, 1.05, 1.7);
  pannello.position.set(0, 1.25, -0.44);
  pannello.lookAt(0, 1.25, 3);
  scena.add(pannello);
  // 2. Faretto diffuso dall'alto dell'arco: passa sopra il monitor, tocca la seduta e ne getta l'ombra in avanti.
  const faro = new THREE.SpotLight(0xfff6ec, 30, 8, 0.80, 1, 1.7);
  faro.position.set(0, 2.32, -0.40);
  faro.target.position.set(0, 0, 2.5);
  faro.castShadow = true;
  faro.shadow.mapSize.set(2048, 2048);
  faro.shadow.camera.near = 0.2; faro.shadow.camera.far = 8;
  faro.shadow.radius = 9;
  faro.shadow.bias = -0.0006; faro.shadow.normalBias = 0.012;
  // la scena è ferma: la mappa si calcola una volta sola
  faro.shadow.autoUpdate = false; faro.shadow.needsUpdate = true;
  scena.add(faro, faro.target);

  // LAMPADA: sempre accesa, ma ogni 13-17 secondi il contatto salta: una raffica di 2-4 scatti di nero.
  const uLuce = comuni.uLuce, attesa = () => 13 + Math.random() * 4;
  const lampada = { scatti: [], prossimo: attesa() };
  function raffica(t) {
    const s = [], n = 2 + Math.floor(Math.random() * 3);
    let a = t;
    for (let i = 0; i < n; i++) {
      const buio = i === n - 1 ? 0.18 + Math.random() * 0.30 : 0.06 + Math.random() * 0.12;
      s.push([a, a + buio]);
      a += Math.max(0.36, buio + 0.12) + Math.random() * 0.22;   // mai più di tre scatti al secondo
    }
    return s;
  }
  function aggiorna(t, calmo) {
    if (t >= lampada.prossimo) { lampada.scatti = calmo ? [[t + 0.8, t + 1]] : raffica(t); lampada.prossimo = t + attesa(); }
    let v = calmo ? 1 : 0.985 + 0.015 * Math.sin(t * 9.1) * Math.sin(t * 2.3);
    const bordo = calmo ? 0.8 : 0.018;               // attacco e stacco netti
    for (const [a, b] of lampada.scatti) {
      if (t > a - bordo && t < b + bordo) v *= t < a ? (a - t) / bordo : t > b ? (t - b) / bordo : 0;
    }
    uLuce.value = v;
    pannello.intensity = 3.2 * v; faro.intensity = 30 * v;
  }

  return { presa, nuvola, lampada, aggiorna, luci: [cielo, taglio].map((l) => ({ l, base: l.intensity })) };
}
