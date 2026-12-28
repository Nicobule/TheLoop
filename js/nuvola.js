// La point cloud in scena: riceve i punti già calcolati da nuvola-dati.js e li disegna.
import * as THREE from '../vendor/three.min.js';

export function creaNuvola(gruppo, comuni, N, CUBO, SEDUTA, mobile) {
  const nata = { value: 0 }, base = mobile ? 1.45 : 1, grana = { value: base };   // su telefono meno punti, un po' più grandi
  const mat = new THREE.ShaderMaterial({
    // punti opachi con profondità vera: si coprono tra loro come superfici, senza ordinamento
    uniforms: { ...comuni, uNata: nata, uGrana: grana },
    vertexShader: /* glsl */`
      attribute vec4 tinta;
      uniform float uTime, uScale, uFaint, uDim, uNata, uGrana, uLuce; uniform vec3 uScreen;
      varying vec3 vC; varying float vPx;
      void main(){
        vec3 p = position;
        float id = float(gl_VertexID);
        vec3 h = fract(sin(vec3(id * .0131, id * .0277, id * .0419)) * 4375.85);
        // svenimento: la scansione perde coesione
        float forma = 1. - smoothstep(0., 3.2, uTime - uNata - h.y * .8);   // all'arrivo si ricompone
        float s = max(uFaint * uFaint, forma * forma * 1.4);
        p += (h - .5) * vec3(1.3, 1.6, 1.3) * s * h.x + vec3(0., .5 * s * h.y, 0.);
        // MOTO: rotture e bordi del mondo non stanno fermi
        float m = tinta.b, t = uTime, vivo = 1.;
        if (m > .02) {
          bool terra = position.y < .03;
          vec3 onda = vec3(sin(t * (.5 + h.x) + h.y * 6.28), sin(t * (.6 + h.y * .7) + h.z * 6.28), cos(t * (.45 + h.z) + h.x * 6.28));
          p += onda * vec3(1., terra ? .25 : 1., .8) * .035 * m;
          // una parte si stacca, viaggia e ricomincia dal ciglio
          float libero = step(h.z, .42 * m);
          float ciclo = fract(t * (.035 + .055 * h.x) + h.y);
          vec3 via = terra ? vec3(h.x - .5, .85, h.y - .5)
                           : vec3(sign(position.x) * .25 + (h.x - .5) * .7, .20 + (h.y - .5) * .7, .30 + h.x * .7);
          p += libero * via * ciclo * ciclo * (.25 + m * .95);
          vivo = mix(1., smoothstep(1., .5, ciclo) * smoothstep(0., .05, ciclo) * 1.35, libero);
          // il pavimento ai bordi del mondo ondeggia
          if (terra) p.y += smoothstep(6.5, 11., length(position.xz - vec2(0., 2.2))) * .26 * max(sin(p.x * 1.1 + t * .7) * sin(p.z * .9 - t * .5), 0.) * (.4 + h.y);
          if (terra) p.y = max(p.y, -.008); else p.z = max(p.z, position.z < 0. ? -10. : .003);
        }
        vec4 mv = viewMatrix * vec4(p, 1.);
        float d = max(-mv.z, .05);
        gl_Position = projectionMatrix * mv;
        float px = tinta.a * .022 * uGrana * uScale / d;          // dimensione attenuata con la distanza
        float minimo = ${mobile ? '2.1' : '1.35'};
        gl_PointSize = clamp(px, minimo, 9.);
        vPx = gl_PointSize;
        // bianco puro: base sempre visibile (più fioca a lampada spenta) + luce della nicchia
        vec3 c = vec3(tinta.r * mix(.07, 1., uLuce) + tinta.g * uLuce) * vivo * mix(1., .78, uDim);
        // il colore del video tocca terra e cubo davanti allo schermo
        vec3 v = position - vec3(0., 1.11, 1.0); float dd = dot(v, v);
        c += (tinta.r + .15) * uScreen * 2.4 * smoothstep(-.02, .5, v.z) / (1. + dd * 1.6);
        c *= mix(clamp(px / minimo, .35, 1.), 1., .60);  // i punti lontani, più piccoli del pixel, si attenuano
        vC = c * smoothstep(.10, .35, d) * (1. - smoothstep(8., 15.5, length(mv.xyz)));   // oltre 15 m è buio: vedi PASSO in ambiente.js
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vC; varying float vPx;
      void main(){
        if (vPx > 3.) { vec2 q = gl_PointCoord - .5; if (dot(q, q) > .25) discard; }
        gl_FragColor = vec4(vC, 1.);
      }`,
  });
  const punti = new THREE.Points(new THREE.BufferGeometry(), mat);
  punti.frustumCulled = false;
  let quanti = 0, parte = 1;
  const mostra = ({ pos, col }) => {
    quanti = pos.length / 3;
    punti.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    punti.geometry.setAttribute('tinta', new THREE.BufferAttribute(col, 4, true));
    punti.geometry.setDrawRange(0, Math.round(quanti * parte));
    nata.value = comuni.uTime.value;
    gruppo.add(punti);
  };
  const qui = () => import('./nuvola-dati.js').then((m) => mostra(m.generaNuvola(N, CUBO, SEDUTA, mobile)));
  try {
    const w = new Worker(new URL('./nuvola-dati.js', import.meta.url), { type: 'module' });
    w.onmessage = (e) => { mostra(e.data); w.terminate(); };
    w.onerror = () => { w.terminate(); qui(); };
    w.postMessage([N, CUBO, SEDUTA, mobile]);
  } catch { qui(); }

  return {
    // meno punti ma un po' più grandi, per i dispositivi che faticano
    alleggerisci() {
      if (!quanti || parte < 0.3) return;
      parte *= 0.7; grana.value = base / Math.sqrt(parte);
      punti.geometry.setDrawRange(0, Math.round(quanti * parte));
    },
  };
}

// Piano nero sotto i punti: è il fondo delle crepe.
export function creaSuolo(gruppo) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  m.position.y = -0.016;
  gruppo.add(m);
}
