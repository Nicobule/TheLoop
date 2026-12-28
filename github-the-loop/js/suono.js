// Suono: l'audio del video passa da filtro e volume (su iPhone video.volume non funziona),
// più ronzio del monitor, battito e fischio nelle orecchie, tutti sintetizzati.
export function creaSuono(video) {
  let ctx, master, volume, filtro, ronzio, fischio, muto = false, livello = 0.8;
  // l'orecchio sente in modo logaritmico: la curva quadratica rende uniforme la corsa della manopola
  const uscita = () => (muto ? 0 : livello * livello);

  function avvia() {
    if (ctx) { ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = uscita(); master.connect(ctx.destination);
    filtro = ctx.createBiquadFilter(); filtro.type = 'lowpass'; filtro.frequency.value = 20000; filtro.Q.value = 0.4;
    volume = ctx.createGain(); volume.gain.value = 0;
    ctx.createMediaElementSource(video).connect(filtro).connect(volume).connect(master);

    ronzio = ctx.createGain(); ronzio.gain.value = 0; ronzio.connect(master);
    for (const [f, g] of [[50, 0.5], [100, 0.35], [150, 0.12]]) {
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.frequency.value = f; og.gain.value = g; o.connect(og).connect(ronzio); o.start();
    }
    fischio = ctx.createGain(); fischio.gain.value = 0; fischio.connect(master);
    for (const f of [4180, 4193]) { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(fischio); o.start(); }
    ctx.resume();
  }

  const verso = (param, v, tau) => param.setTargetAtTime(v, ctx.currentTime, tau);

  return {
    avvia,
    // solo per i test (?prova)
    ascolta() { const a = ctx.createAnalyser(); a.fftSize = 8192; master.connect(a); return { ctx, a, volume, filtro }; },
    // chiamata a ogni fotogramma con i valori correnti della scena
    aggiorna({ video: v, ovatta, ronzio: r, fischio: f }) {
      if (!ctx) return;
      verso(volume.gain, v, 0.06);
      verso(filtro.frequency, 20000 * Math.pow(0.012, ovatta), 0.06);
      verso(ronzio.gain, r * 0.05, 0.15);
      verso(fischio.gain, f * 0.010, 0.2);
    },
    battito(forza = 1) {
      if (!ctx) return;
      for (const [ritardo, g] of [[0, 0.75], [0.19, 0.5]]) {
        const t = ctx.currentTime + ritardo, o = ctx.createOscillator(), a = ctx.createGain();
        o.frequency.setValueAtTime(78, t); o.frequency.exponentialRampToValueAtTime(36, t + 0.13);
        a.gain.setValueAtTime(0.0001, t); a.gain.exponentialRampToValueAtTime(g * forza, t + 0.015);
        a.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
        o.connect(a).connect(master); o.start(t); o.stop(t + 0.3);
      }
    },
    muta(m) { muto = m; if (ctx) verso(master.gain, uscita(), 0.05); },
    livello(v) { livello = v; if (ctx) verso(master.gain, uscita(), 0.03); },
    sospendi() { ctx?.suspend(); },
    riprendi() { ctx?.resume(); },
  };
}
