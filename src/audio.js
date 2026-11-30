// ambient sound

let ctx = null, master, streetGain, streetFilter, cafeGain, noiseBuf;
let inside = false, nextBird = 3, nextClink = 2;

function makeNoise(c, seconds = 4) {
    const buf = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {  // brown-ish noise
        const w = Math.random() * 2 - 1;
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
    }
    return buf;
}
function loop(c, buf) {
    const s = c.createBufferSource();
    s.buffer = buf; s.loop = true; s.start();
    return s;
}

export function startAudio() {
    if (ctx) { ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
    noiseBuf = makeNoise(ctx);

    // street bed
    streetFilter = ctx.createBiquadFilter(); streetFilter.type = 'lowpass'; streetFilter.frequency.value = 700;
    streetGain = ctx.createGain(); streetGain.gain.value = 0.22;
    loop(ctx, noiseBuf).connect(streetFilter).connect(streetGain).connect(master);
    // slow swell
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 0.08;
    lfo.connect(lfoAmt).connect(streetGain.gain); lfo.start();

    // café murmur
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 450; bp.Q.value = 1.2;
    cafeGain = ctx.createGain(); cafeGain.gain.value = 0;
    const talk = ctx.createGain(); talk.gain.value = 0.5;
    const tl = ctx.createOscillator(); tl.frequency.value = 3.3;
    const tla = ctx.createGain(); tla.gain.value = 0.3;
    tl.connect(tla).connect(talk.gain); tl.start();
    loop(ctx, noiseBuf).connect(bp).connect(talk).connect(cafeGain).connect(master);
}

function blip(freq, dur, vol, type = 'sine', slideTo) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
}

export function footstep(onWood) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass';
    f.frequency.value = onWood ? 380 : 1100 + Math.random() * 300; f.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(onWood ? 0.9 : 0.55, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (onWood ? 0.12 : 0.08));
    s.connect(f).connect(g).connect(master);
    s.start(t, Math.random() * 3); s.stop(t + 0.15);
}

export function uiClick() { blip(880, 0.08, 0.05, 'triangle'); }
export function till() { blip(1320, 0.12, 0.05); setTimeout(() => blip(1760, 0.18, 0.04), 110); }

export function updateAudio(dt, isInside) {
    if (!ctx) return;
    const t = ctx.currentTime;
    if (isInside !== inside) {
        inside = isInside;
        streetFilter.frequency.setTargetAtTime(inside ? 260 : 700, t, 0.4);
        streetGain.gain.setTargetAtTime(inside ? 0.12 : 0.22, t, 0.4);
        cafeGain.gain.setTargetAtTime(inside ? 0.16 : 0, t, 0.5);
    }
    if (!inside) {
        nextBird -= dt;
        if (nextBird < 0) {
            nextBird = 4 + Math.random() * 7;
            const base = 2400 + Math.random() * 1400;
            for (let i = 0; i < 2 + (Math.random() * 3 | 0); i++) setTimeout(() => blip(base, 0.09, 0.012, 'sine', base * 1.35), i * 130);
        }
    } else {
        nextClink -= dt;
        if (nextClink < 0) { nextClink = 2 + Math.random() * 5; blip(2600 + Math.random() * 900, 0.25, 0.012); }
    }
}

export function setMuted(m) { if (master) master.gain.value = m ? 0 : 0.9; }
