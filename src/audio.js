// background sounds made with the Web Audio API (no sound files needed)

let audio = null;
let masterGain;
let streetGain;
let streetFilter;
let cafeGain;
let noiseBuffer;

let isIndoors = false;
let timeToNextBird = 3;
let timeToNextClink = 2;

// a few seconds of soft rumbling noise
function makeNoise(context, seconds = 4) {
    const buffer = context.createBuffer(1, context.sampleRate * seconds, context.sampleRate);
    const samples = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < samples.length; i++) {
        // brown noise: each sample drifts a little from the last one
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        samples[i] = last * 3.5;
    }
    return buffer;
}

// play a buffer on repeat
function playLoop(context, buffer) {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.start();
    return source;
}

// browsers only allow sound after a click, so this runs on the start button
export function startAudio() {
    if (audio) {
        audio.resume();
        return;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;

    audio = new AudioContextClass();
    masterGain = audio.createGain();
    masterGain.gain.value = 0.9;
    masterGain.connect(audio.destination);
    noiseBuffer = makeNoise(audio);

    // street traffic: muffled noise
    streetFilter = audio.createBiquadFilter();
    streetFilter.type = 'lowpass';
    streetFilter.frequency.value = 700;
    streetGain = audio.createGain();
    streetGain.gain.value = 0.22;
    playLoop(audio, noiseBuffer).connect(streetFilter).connect(streetGain).connect(masterGain);

    // make the traffic slowly get louder and quieter
    const swell = audio.createOscillator();
    swell.frequency.value = 0.07;
    const swellAmount = audio.createGain();
    swellAmount.gain.value = 0.08;
    swell.connect(swellAmount).connect(streetGain.gain);
    swell.start();

    // people chatting in the café
    const voiceFilter = audio.createBiquadFilter();
    voiceFilter.type = 'bandpass';
    voiceFilter.frequency.value = 450;
    voiceFilter.Q.value = 1.2;
    cafeGain = audio.createGain();
    cafeGain.gain.value = 0;  // silent until you go inside
    const chatter = audio.createGain();
    chatter.gain.value = 0.5;

    // wobble the volume so it sounds like speech
    const chatterWobble = audio.createOscillator();
    chatterWobble.frequency.value = 3.3;
    const wobbleAmount = audio.createGain();
    wobbleAmount.gain.value = 0.3;
    chatterWobble.connect(wobbleAmount).connect(chatter.gain);
    chatterWobble.start();

    playLoop(audio, noiseBuffer).connect(voiceFilter).connect(chatter).connect(cafeGain).connect(masterGain);
}

// a short beep, used for birds, clicks and the till
function beep(frequency, duration, volume, type = 'sine', slideTo) {
    if (!audio) return;
    const now = audio.currentTime;

    const osc = audio.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, now);
    if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }

    // quick fade in and out so it doesn't click
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain).connect(masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.05);
}

// a footstep is a short burst of filtered noise
export function footstep(onWood) {
    if (!audio) return;
    const now = audio.currentTime;

    const source = audio.createBufferSource();
    source.buffer = noiseBuffer;

    const filter = audio.createBiquadFilter();
    filter.type = 'bandpass';
    if (onWood) {
        filter.frequency.value = 380;
    } else {
        filter.frequency.value = 1100 + Math.random() * 300;
    }
    filter.Q.value = 1.4;

    const gain = audio.createGain();
    gain.gain.setValueAtTime(onWood ? 0.9 : 0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (onWood ? 0.12 : 0.08));

    source.connect(filter).connect(gain).connect(masterGain);
    source.start(now, Math.random() * 3);
    source.stop(now + 0.15);
}

export function uiClick() {
    beep(880, 0.08, 0.05, 'triangle');
}

// two rising beeps like a card reader
export function till() {
    beep(1320, 0.12, 0.05);
    setTimeout(() => beep(1760, 0.18, 0.04), 110);
}

// called every frame
export function updateAudio(dt, playerIsInside) {
    if (!audio) return;
    const now = audio.currentTime;

    // fade between street and café sounds
    if (playerIsInside !== isIndoors) {
        isIndoors = playerIsInside;
        streetFilter.frequency.setTargetAtTime(isIndoors ? 260 : 700, now, 0.4);
        streetGain.gain.setTargetAtTime(isIndoors ? 0.12 : 0.22, now, 0.4);
        cafeGain.gain.setTargetAtTime(isIndoors ? 0.16 : 0, now, 0.5);
    }

    if (!isIndoors) {
        // birds outside every few seconds
        timeToNextBird -= dt;
        if (timeToNextBird < 0) {
            timeToNextBird = 4 + Math.random() * 7;
            const pitch = 2400 + Math.random() * 1400;
            const chirps = 2 + Math.floor(Math.random() * 3);
            for (let i = 0; i < chirps; i++) {
                setTimeout(() => beep(pitch, 0.09, 0.012, 'sine', pitch * 1.35), i * 130);
            }
        }
    } else {
        // cups clinking inside
        timeToNextClink -= dt;
        if (timeToNextClink < 0) {
            timeToNextClink = 2 + Math.random() * 5;
            beep(2600 + Math.random() * 900, 0.25, 0.012);
        }
    }
}
