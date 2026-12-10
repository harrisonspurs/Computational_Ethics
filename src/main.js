// You Pay With Your Data
// main file: sets up the 3D scene, the controls, the errands and the game loop
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

import './style.css';
import { buildWorld } from './world.js';
import { CCTV } from './cctv.js';
import { collides, colliders } from './collision.js';
import { log, find, has, measures, route } from './dataEvents.js';
import { showDashboard } from './dashboard.js';
import { startAudio, updateAudio, footstep, uiClick, till } from './audio.js';
import { addPeople } from './people.js';

// add ?debug to the url to skip the start screen and test without mouse lock
const DEBUG = new URLSearchParams(location.search).has('debug');
const EYE_HEIGHT = 1.72;

function $(id) {
    return document.getElementById(id);
}

// ---------- graphics quality ----------

// settings are passed in the page address when it reloads, nothing is stored in the browser
const params = new URLSearchParams(location.search);
const quality = params.get('quality') === 'low' ? 'low' : 'high';
const HIGH = quality === 'high';

// ---------- renderer, scene and lights ----------

const renderer = new THREE.WebGLRenderer({ antialias: HIGH, powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio, HIGH ? 1.5 : 1);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = HIGH;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;  // the street never moves, so shadows are drawn once
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const HAZE = new THREE.Color(0xd9d2c4);
scene.fog = new THREE.Fog(HAZE, 35, 120);
scene.background = HAZE;

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 220);
camera.position.set(0.8, EYE_HEIGHT, 27);

// sky: a big sphere coloured from blue at the top to haze at the horizon
const skyShader = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
        top: { value: new THREE.Color(0x7fa6c9) },
        mid: { value: new THREE.Color(0xd8e0e2) },
        bottom: { value: HAZE }
    },
    vertexShader: `
        varying vec3 vP;
        void main() {
            vP = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
    fragmentShader: `
        uniform vec3 top;
        uniform vec3 mid;
        uniform vec3 bottom;
        varying vec3 vP;
        void main() {
            float h = vP.y;
            vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.55, h)) : bottom;
            gl_FragColor = vec4(c, 1.0);
        }`
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(180, 24, 12), skyShader);
sky.renderOrder = -1;
scene.add(sky);

scene.add(new THREE.HemisphereLight(0xd6e4f0, 0x86796a, 1.25));
const sun = new THREE.DirectionalLight(0xffdcb0, 2.9);
sun.position.set(-26, 30, -6);
sun.target.position.set(0, 0, -12);
scene.add(sun, sun.target);
if (HIGH) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    // shadow area covers the whole street
    sun.shadow.camera.left = -50;
    sun.shadow.camera.right = 50;
    sun.shadow.camera.top = 55;
    sun.shadow.camera.bottom = -55;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 120;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
}

// soft reflections so metal and glass don't look flat
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;

// ---------- load the street ----------

const loadBar = $('loadBar');
const world = await buildWorld(scene, (text, fraction) => {
    if (fraction != null) {
        loadBar.style.width = Math.round(fraction * 100) + '%';
    }
});
const people = await addPeople(scene, world);

// the five cameras, named by who owns them
const cctvs = [
    new CCTV(scene, { name: 'Café entrance camera', pos: [-5.45, 4.6, 5.2], home: [0, 1.5, 2], sweep: 0.8, range: 20, phase: 0, model: world.cameraModel, mount: { x: -6.0 } }),
    new CCTV(scene, { name: 'Café interior camera', pos: [-6.8, 2.75, 5.5], home: [-12, 1.2, 0], sweep: 0.45, range: 14, cone: 0.6, phase: 1.5, model: world.cameraModel, mount: { y: 3.02 } }),
    new CCTV(scene, { name: 'Council High Street camera', pos: [-5.45, 5.5, -12], home: [2, 1.5, -22], sweep: 0.7, range: 24, phase: 3, model: world.cameraModel, mount: { x: -6.0 } }),
    new CCTV(scene, { name: 'Store facial recognition camera', pos: [7.2, 2.9, 1.0], home: [9.5, 1.2, 1.0], sweep: 0.15, range: 7, cone: 0.5, phase: 0, model: world.cameraModel, mount: { y: 3.4 } }),
    new CCTV(scene, { name: 'Store entrance camera', pos: [5.45, 4.6, 4.6], home: [0, 1.5, 0], sweep: 0.7, range: 18, phase: 2, model: world.cameraModel, mount: { x: 6.0 } })
];
for (const cam of cctvs) {
    cam.group.traverse((child) => {
        child.castShadow = false;
    });
}
renderer.shadowMap.needsUpdate = true;
renderer.compile(scene, camera);  // compile shaders now so the game doesn't stutter at the start
$('loading').classList.add('done');
$('startButton').disabled = false;

// ---------- adverts ----------

// "reason" is what the advertiser logs about why you saw it
const ADS = {
    default: { bg: '#1f5fa8', fg: '#fff', headline: ['MEAL', 'DEAL'], sub: ['Sandwich, snack, drink', '£3.50 at Metro Mart'], brand: 'METRO MART' },
    oat: { bg: '#e8e0c9', fg: '#2d3a2a', headline: ['PLANT-', 'POWERED'], sub: ['Switch to OATWAVE', 'Mornings, sorted'], brand: 'OATWAVE', reason: 'You ordered an oat-milk drink.' },
    premium: { bg: '#161616', fg: '#e6c98a', headline: ['TREAT', 'YOURSELF'], sub: ['5% back on every coffee', 'LUXE Rewards Card'], brand: 'LUXE', reason: 'You paid a premium price for coffee.' },
    coffee: { bg: '#d6401f', fg: '#fff', headline: ['NEED', 'A LIFT?'], sub: ['BOOSTUP energy drink', '2 for £3'], brand: 'BOOSTUP', reason: 'You bought a coffee.' },
    wifi: { bg: '#22313f', fg: '#fff', headline: ['STAY', 'CONNECTED'], sub: ['SwiftMobile unlimited data', 'From £12/month'], brand: 'SWIFTMOBILE', reason: 'You joined the free Wi-Fi.' }
};

// pick an advert based on what you have done so far
function chooseAd() {
    // a cash payment isn't linked to you, so the advertiser can't use it
    const bought = find('coffee_bought');
    const coffee = bought && bought.method !== 'cash' ? bought : null;
    // check price first, the oat latte is the only drink over £4
    if (coffee && coffee.paid >= 4) return ['premium', ADS.premium];
    if (coffee && coffee.drink.id === 'oat') return ['oat', ADS.oat];
    if (coffee) return ['coffee', ADS.coffee];
    if (has('wifi_joined')) return ['wifi', ADS.wifi];
    return ['default', ADS.default];
}
world.billboardFirst.draw(ADS.default);
world.billboardLast.draw(ADS.default);
let lastAdShown = false;

// ---------- on-screen messages ----------

const promptEl = $('prompt');
const panelEl = $('panel');
const noteEl = $('notification');
const placeEl = $('location');
let promptShown = null;
let placeShown = null;
let toastTimer = null;

// "E  Order a coffee" at the bottom of the screen
function setPrompt(text) {
    if (text === promptShown) return;  // only touch the page when it changes
    promptShown = text;
    if (text) {
        promptEl.innerHTML = `<b>E</b>${text}`;
    }
    promptEl.classList.toggle('show', !!text);
}

function setPlace(text) {
    if (text !== placeShown) {
        placeShown = text;
        placeEl.textContent = text;
    }
}

// short message that disappears on its own
function toast(text, ms = 3200) {
    noteEl.textContent = text;
    noteEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => noteEl.classList.remove('show'), ms);
}

function openPanel(html) {
    panelEl.innerHTML = html;
    panelEl.classList.add('show');
    uiClick();
}

function closePanel() {
    panelEl.classList.remove('show');
}

// tick off an errand
function tick(id) {
    const el = $(id);
    if (el) el.classList.add('done');
}

// ---------- cash machine ----------

function atmScreen(title, body = '') {
    return `<div class="atm"><div class="atm-bank">HIGH STREET BANK</div><h2>${title}</h2>${body}</div>`;
}

let atmNoteOut = 0;  // how far the £20 note has slid out (0 to 1)

// plays the screens one after another like a real cash machine
function runAtm() {
    state = 'atm_busy';
    // [time in ms, screen to show, number of PIN dots]
    const steps = [
        [0, atmScreen('Card read', '<p class="sub">Please enter your PIN</p><p class="atm-pin"></p>')],
        [700, null, 1],
        [950, null, 2],
        [1200, null, 3],
        [1450, null, 4],
        [1900, atmScreen('Processing', '<p class="sub">Please wait…</p><div class="atm-bar"><i></i></div>')],
        [3300, atmScreen('Please take your card', '<p class="sub">Your cash will follow</p>')],
        [4300, atmScreen('Please take your cash', '<p class="sub">£20.00 · one £20 note</p><p class="note">Press E to take your cash</p>')]
    ];
    for (const [time, html, dots] of steps) {
        setTimeout(() => {
            if (state !== 'atm_busy') return;  // player walked away or paused
            if (html) openPanel(html);
            if (dots) {
                const pin = panelEl.querySelector('.atm-pin');
                if (pin) pin.textContent = '● '.repeat(dots).trim();
                uiClick();
            }
            if (html && html.includes('take your cash')) {
                state = 'atm_take';
                atmNoteOut = 0.001;
                till();
            }
        }, time);
    }
}

function takeCash() {
    const now = new Date();
    log('atm_used', { amount: 20, timeLabel: now.toTimeString().slice(0, 5) });
    atmNoteOut = 0;
    if (world.atmNote) world.atmNote.visible = false;
    closePanel();
    state = 'play';
    uiClick();
    toast('£20 in your pocket.');
}

// slide the note out of the slot
function updateAtmNote(dt) {
    const note = world.atmNote;
    if (!note) return;
    if (state !== 'atm_take') {
        note.visible = false;
        atmNoteOut = 0;
        return;
    }
    atmNoteOut = Math.min(1, atmNoteOut + dt * 1.4);
    note.visible = true;
    note.position.copy(world.atmSlot).addScaledVector(world.atmSlotDir, 0.09 * atmNoteOut);
}

// real time clock in the corner
const clockEl = $('clock');
function updateClock() {
    clockEl.textContent = new Date().toTimeString().slice(0, 5);
}
updateClock();
setInterval(updateClock, 15000);

// ---------- errands ----------

// which screen is showing: intro, play, drink, pay, store, atm, atm_busy, atm_take, wifi or dashboard
let state = 'intro';

const DRINKS = [
    { id: 'flat', name: 'flat white', price: 3.4 },
    { id: 'oat', name: 'oat latte', price: 4.2 },
    { id: 'filter', name: 'filter coffee', price: 2.2 }
];
let chosenDrink = null;
let wifiOpenedAt = 0;  // used to time how long you spend on the terms
const MEAL = { item: 'Meal deal (sandwich, crisps, drink)', full: 4.0, member: 3.5 };

// things you can walk up to and press E on
// label() returns null when there is nothing left to do there
const interactables = [
    {
        id: 'till',
        pos: world.till,
        radius: 2.2,
        label: () => has('coffee_bought') ? null : 'Order a coffee',
        act() {
            state = 'drink';
            const options = DRINKS.map((d, i) => `<div class="opt"><span><b>${i + 1}</b>${d.name}</span><span>£${d.price.toFixed(2)}</span></div>`);
            openPanel(`<h2>Coffee</h2><p class="sub">What can I get you?</p>
                ${options.join('')}
                <p class="note">1–3 to choose · Esc to leave</p>`);
        }
    },
    {
        id: 'wifi',
        pos: world.wifi,
        radius: 2.0,
        label: () => (has('wifi_joined') || has('wifi_declined')) ? null : 'Connect to the free Wi-Fi',
        act() {
            state = 'wifi';
            wifiOpenedAt = performance.now();
            openPanel(`<h2>CAFE-FREE-WIFI</h2><p class="sub">Free, fast Wi-Fi. Just accept and go.</p>
                <div class="terms">By connecting you agree to our Terms of Use, Privacy Policy, Cookie Policy and Acceptable Use Policy, and that we and our partners may collect device identifiers, location and usage data to improve services, personalise marketing and share with affiliates. You further acknowledge that&hellip;</div>
                <p class="note">Terms and conditions: 14,212 words</p>
                <div class="opt"><span><b>Y</b>Accept &amp; connect</span></div>
                <div class="opt"><span><b>N</b>No thanks</span></div>`);
        }
    },
    {
        id: 'checkout',
        pos: world.checkout,
        radius: 2.2,
        label: () => has('store_purchase') ? null : 'Buy a meal deal',
        act() {
            state = 'store';
            openPanel(`<h2>Checkout</h2><p class="sub">${MEAL.item}</p>
                <div class="opt"><span><b>1</b>Contactless card</span><span>£${MEAL.full.toFixed(2)}</span></div>
                <div class="opt"><span><b>2</b>Cash</span><span>£${MEAL.full.toFixed(2)}</span></div>
                <div class="opt"><span><b>3</b>Use Rewards card + contactless <em>Member Price</em></span><span>£${MEAL.member.toFixed(2)}</span></div>
                <p class="note">1–3 to pay · Esc to cancel</p>`);
        }
    },
    {
        id: 'atm',
        pos: world.atm,
        radius: 2.0,
        label: () => has('atm_used') ? null : 'Withdraw £20',
        act() {
            state = 'atm';
            openPanel(`<h2>Cash machine</h2><p class="sub">Free withdrawals. Please shield your PIN.</p>
                <div class="opt"><span><b>1</b>Withdraw £20</span></div>
                <div class="opt"><span><b>2</b>Cancel</span></div>`);
        }
    },
    {
        id: 'bus',
        pos: world.busStop,
        radius: 2.6,
        label: () => 'Wait for the 44 home (end your walk)',
        act() {
            endWalk();
        }
    }
];
let nearest = null;

// fade out and show the results
function endWalk() {
    log('walk_ended');
    state = 'dashboard';
    closePanel();
    setPrompt(null);
    $('hud').classList.add('hidden');
    controls.unlock();
    $('fade').classList.add('show');
    setTimeout(() => {
        showDashboard($('dashboard'), cctvs);
        renderer.setAnimationLoop(null);  // stop drawing the 3D scene
    }, 900);
}

// ---------- keyboard ----------

const keys = { f: false, b: false, l: false, r: false, shift: false };
const KEYMAP = {
    KeyW: 'f', ArrowUp: 'f',
    KeyS: 'b', ArrowDown: 'b',
    KeyA: 'l', ArrowLeft: 'l',
    KeyD: 'r', ArrowRight: 'r',
    ShiftLeft: 'shift', ShiftRight: 'shift'
};
let jumpQueued = false;

function interact() {
    if (state === 'play' && nearest) {
        nearest.act();
    }
}

function isE(e) {
    return e.code === 'KeyE' || e.key === 'e' || e.key === 'E';
}

// choosing and paying for a coffee
function handleDrinkKeys(code) {
    const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(code);
    if (i < 0) return;
    chosenDrink = DRINKS[i];
    state = 'pay';
    const full = chosenDrink.price;
    openPanel(`<h2>${chosenDrink.name}</h2><p class="sub">That's £${full.toFixed(2)}. How would you like to pay?</p>
                <div class="opt"><span><b>1</b>Contactless card</span><span>£${full.toFixed(2)}</span></div>
                <div class="opt"><span><b>2</b>Cash</span><span>£${full.toFixed(2)}</span></div>
                <div class="opt"><span><b>3</b>Café app (scan the QR) <em>10% off</em></span><span>£${(full * 0.9).toFixed(2)}</span></div>
                <p class="note">1–3 to pay · Esc to cancel</p>`);
}

function handlePayKeys(code) {
    const method = { Digit1: 'card', Digit2: 'cash', Digit3: 'app' }[code];
    if (!method) return;
    const full = chosenDrink.price;
    const paid = method === 'app' ? full * 0.9 : full;
    const now = new Date();
    // the game doesn't tell you anything was recorded
    log('coffee_bought', {
        drink: chosenDrink,
        method: method,
        paid: paid,
        fullPrice: full,
        discount: full - paid,
        hour: now.getHours(),
        timeLabel: now.toTimeString().slice(0, 5)
    });
    closePanel();
    state = 'play';
    till();
    tick('task-coffee');
    toast(`"One ${chosenDrink.name}, coming up. Have a lovely day."`);
}

function handleStoreKeys(code) {
    const method = { Digit1: 'card', Digit2: 'cash', Digit3: 'loyalty' }[code];
    if (!method) return;
    const now = new Date();
    const paid = method === 'loyalty' ? MEAL.member : MEAL.full;
    log('store_purchase', {
        item: MEAL.item,
        method: method,
        paid: paid,
        fullPrice: MEAL.full,
        memberPrice: MEAL.member,
        hour: now.getHours(),
        timeLabel: now.toTimeString().slice(0, 5)
    });
    closePanel();
    state = 'play';
    till();
    tick('task-tea');
    if (method === 'loyalty') {
        toast('"Lovely, that\'s your Rewards points added. Receipt\'s in the app."');
    } else {
        toast('"There you go. Have a good one."');
    }
}

function handleWifiKeys(code) {
    if (code === 'KeyY') {
        const seconds = (performance.now() - wifiOpenedAt) / 1000;
        log('wifi_joined', { seconds: seconds });
        closePanel();
        state = 'play';
        toast('Connected to CAFE-FREE-WIFI');
    } else if (code === 'KeyN') {
        log('wifi_declined');
        closePanel();
        state = 'play';
    }
}

window.addEventListener('keydown', (e) => {
    const code = e.code;

    // walking around
    if (state === 'play') {
        if (KEYMAP[code]) {
            keys[KEYMAP[code]] = true;
            e.preventDefault();
        }
        if (code === 'Space') {
            jumpQueued = true;
            e.preventDefault();
        }
        if (isE(e)) interact();
        if (DEBUG && code === 'KeyV') setDevView(!devView);
        return;
    }

    // a menu is open
    if (state === 'drink') {
        handleDrinkKeys(code);
    } else if (state === 'pay') {
        handlePayKeys(code);
    } else if (state === 'store') {
        handleStoreKeys(code);
    } else if (state === 'atm') {
        if (code === 'Digit1') {
            runAtm();
        } else if (code === 'Digit2') {
            closePanel();
            state = 'play';
        }
    } else if (state === 'atm_take') {
        if (isE(e) || code === 'Digit1') takeCash();
    } else if (state === 'wifi') {
        handleWifiKeys(code);
    }
});

window.addEventListener('keyup', (e) => {
    if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false;
});

// left click also interacts
document.addEventListener('mousedown', (e) => {
    // debug mode has no start button, so the first click locks the mouse
    if (DEBUG && !controls.isLocked && state === 'play') {
        startAudio();
        controls.lock();
        return;
    }
    if (e.button === 0 && (controls.isLocked || DEBUG)) interact();
});

// ---------- mouse look and start screen ----------

const controls = new PointerLockControls(camera, document.body);

// mouse sensitivity slider (kept only if the page reloads for the graphics setting)
const sens = $('sens');
if (params.get('sens')) sens.value = params.get('sens');
controls.pointerSpeed = parseFloat(sens.value);
sens.addEventListener('input', () => {
    controls.pointerSpeed = parseFloat(sens.value);
});

// high / low graphics buttons reload the page
document.querySelectorAll('[data-quality]').forEach((button) => {
    button.classList.toggle('on', button.dataset.quality === quality);
    button.addEventListener('click', () => {
        if (button.dataset.quality === quality) return;
        const next = new URLSearchParams({ quality: button.dataset.quality, sens: sens.value });
        location.search = next.toString();
    });
});

$('startButton').addEventListener('click', () => {
    startAudio();
    controls.lock();
});

controls.addEventListener('lock', () => {
    $('instructions').classList.add('hidden');
    $('hud').classList.remove('hidden');
    if (state === 'intro') state = 'play';
});

// pressing Esc unlocks the mouse, which pauses the game
controls.addEventListener('unlock', () => {
    if (state === 'dashboard') return;
    closePanel();  // Esc also closes any menu
    state = 'play';
    $('instructions').classList.remove('hidden');
    $('startButton').textContent = 'Resume';
    for (const key of Object.keys(keys)) {
        keys[key] = false;
    }
    velocity.set(0, 0);
});

// ---------- movement ----------

const WALK_SPEED = 3.2;
const RUN_SPEED = 5.6;
const GRAVITY = 22;
const JUMP_SPEED = 6.2;
const BASE_FOV = 70;

const previous = new THREE.Vector3();
const lookDir = new THREE.Vector3();
const velocity = new THREE.Vector2();  // x = sideways, y = forwards
let bobTime = 0;  // head bob
let lastStep = 0;
let height = EYE_HEIGHT;
let verticalSpeed = 0;
let grounded = true;

// areas of the map
function insideCafe(p) {
    return p.x < -6.3 && Math.abs(p.z) < 6.1;
}
const storeBounds = world.storeBounds;
function insideStore(p) {
    return p.x > storeBounds.x0 && p.x < storeBounds.x1 && p.z > storeBounds.z0 && p.z < storeBounds.z1;
}
let faceScanDone = false;
let footfallDone = false;

function updateMovement(dt) {
    const canMove = state === 'play' && (controls.isLocked || DEBUG);
    if (!canMove) {
        velocity.multiplyScalar(0.8);  // slow to a stop
        jumpQueued = false;
        return;
    }

    // which way the keys are pushing
    const inputX = (keys.r ? 1 : 0) - (keys.l ? 1 : 0);
    const inputZ = (keys.f ? 1 : 0) - (keys.b ? 1 : 0);
    const inputLength = Math.hypot(inputX, inputZ);
    const running = keys.shift && inputZ > 0;  // can only run forwards
    const topSpeed = running ? RUN_SPEED : WALK_SPEED;

    // speed up quickly on the ground, barely steer in the air
    let blend;
    if (grounded) {
        blend = 1 - Math.exp(-(inputLength ? 9 : 13) * dt);
    } else {
        blend = 1 - Math.exp(-1.5 * dt);
    }
    const targetX = inputLength ? (inputX / inputLength) * topSpeed : 0;
    const targetZ = inputLength ? (inputZ / inputLength) * topSpeed : 0;
    velocity.x += (targetX - velocity.x) * blend;
    velocity.y += (targetZ - velocity.y) * blend;

    previous.copy(camera.position);
    controls.moveForward(velocity.y * dt);
    controls.moveRight(velocity.x * dt);

    // if we walked into something, try sliding along it instead of stopping dead
    if (collides(camera.position.x, camera.position.z)) {
        const newX = camera.position.x;
        const newZ = camera.position.z;
        // keep x, undo z
        camera.position.x = newX;
        camera.position.z = previous.z;
        if (collides(newX, previous.z)) {
            // keep z, undo x
            camera.position.x = previous.x;
            camera.position.z = newZ;
            if (collides(previous.x, newZ)) {
                // stuck, undo both
                camera.position.x = previous.x;
                camera.position.z = previous.z;
            }
        }
    }

    // jumping
    if (jumpQueued && grounded) {
        verticalSpeed = JUMP_SPEED;
        grounded = false;
    }
    jumpQueued = false;
    if (!grounded) {
        verticalSpeed -= GRAVITY * dt;
        height += verticalSpeed * dt;
        if (height <= EYE_HEIGHT) {
            // landed
            height = EYE_HEIGHT;
            verticalSpeed = 0;
            grounded = true;
            footstep(insideCafe(camera.position));
        }
    }

    // head bob while walking
    const speed = velocity.length();
    if (grounded) bobTime += dt * speed * 2.2;
    const bobAmount = grounded ? Math.min(1, speed / WALK_SPEED) : 0;
    camera.position.y = height + Math.sin(bobTime * 2) * 0.03 * bobAmount;

    // a footstep sound at the bottom of each bob
    const step = Math.floor(bobTime / Math.PI);
    if (step !== lastStep) {
        lastStep = step;
        if (speed > 0.6 && grounded) footstep(insideCafe(camera.position));
    }

    // widen the view a little when running
    const targetFov = BASE_FOV + (running && speed > 3.5 ? 6 : 0);
    if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
    }
}

// find the closest thing you can use
function updateInteraction() {
    nearest = null;
    if (state !== 'play') {
        setPrompt(null);
        return;
    }
    let bestDistance = Infinity;
    for (const thing of interactables) {
        const distance = Math.hypot(camera.position.x - thing.pos.x, camera.position.z - thing.pos.z);
        if (distance > thing.radius || distance > bestDistance) continue;
        const label = thing.label();
        if (!label) continue;
        bestDistance = distance;
        nearest = thing;
        nearest.currentLabel = label;
    }
    setPrompt(nearest ? nearest.currentLabel : null);
}

// ---------- tracking (the hidden part of the game) ----------

let routeTimer = 0;

function updateTracking(dt) {
    if (state !== 'play') return;
    const p = camera.position;
    const inCafe = insideCafe(p);
    const inStore = insideStore(p);

    // dwell time
    if (inCafe) measures.shop_seconds += dt;
    if (inStore) measures.store_seconds += dt;

    if (inCafe) {
        setPlace('The café');
    } else if (inStore) {
        setPlace('Convenience store');
    } else {
        setPlace('High Street');
    }

    // facial recognition scan at the store door (40% chance of a false match)
    if (inStore && !faceScanDone) {
        faceScanDone = true;
        log('fr_scanned', { matched: Math.random() < 0.4 });
    }

    // footfall sensor in the bus shelter
    const distanceToBusStop = Math.hypot(p.x - world.busStop.x, p.z - world.busStop.z);
    if (!footfallDone && distanceToBusStop < 3.2) {
        footfallDone = true;
        log('footfall_counted');
    }

    // time spent looking at the advert screens
    lookDir.set(0, 0, -1).applyQuaternion(camera.quaternion);
    for (const board of world.billboards) {
        const dx = board.x - p.x;
        const dz = board.z - p.z;
        const distance = Math.hypot(dx, dz);
        const facingIt = (lookDir.x * dx + lookDir.z * dz) / distance > 0.93;
        if (distance < 16 && p.z > board.z && facingIt) {
            measures.billboard_seconds += dt;
        }
    }

    // the screen by the bus stop changes to an advert picked for you
    const lastBoard = world.billboardLast;
    if (!lastAdShown && Math.hypot(p.x - lastBoard.x, p.z - lastBoard.z) < 22) {
        lastAdShown = true;
        const [id, ad] = chooseAd();
        lastBoard.draw(ad);
        log('ad_shown', { id: id, reason: ad.reason || 'No profile yet: a generic advert.' });
    }

    // save your position every 0.4 seconds for the map
    routeTimer += dt;
    if (routeTimer > 0.4) {
        routeTimer = 0;
        route.push({ x: p.x, z: p.z });
    }
}

// ---------- performance ----------

// lower the resolution if the frame rate drops below 40, and raise it again when it recovers
// on High it never goes below full resolution, so a short dip doesn't leave the game blurry
const MIN_RATIO = HIGH ? 1 : 0.75;
const MAX_RATIO = pixelRatio;
let perfTime = 0;
let perfFrames = 0;
function adaptResolution(dt) {
    if (state !== 'play') return;
    perfTime += dt;
    perfFrames++;
    if (perfTime < 2) return;  // check every 2 seconds
    const fps = perfFrames / perfTime;
    perfTime = 0;
    perfFrames = 0;
    if (fps < 40 && pixelRatio > MIN_RATIO) {
        pixelRatio = Math.max(MIN_RATIO, pixelRatio - 0.25);
        renderer.setPixelRatio(pixelRatio);
    } else if (fps > 57 && pixelRatio < MAX_RATIO) {
        pixelRatio = Math.min(MAX_RATIO, pixelRatio + 0.25);
        renderer.setPixelRatio(pixelRatio);
    }
}

// ---------- barista, cashier and walkers ----------

let wasInCafe = false;

// turn smoothly to face an angle
function turnTo(obj, targetAngle, dt, rate = 2.5) {
    let diff = targetAngle - obj.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));  // go the short way round
    obj.rotation.y += diff * Math.min(1, dt * rate);
}

// a character is only drawn if a sphere around them is in the camera's view
const viewFrustum = new THREE.Frustum();
const viewMatrix = new THREE.Matrix4();
const personSphere = new THREE.Sphere(new THREE.Vector3(), 1.4);
function onScreen(group) {
    group.getWorldPosition(personSphere.center);
    personSphere.center.y += 0.9;  // middle of the body
    return viewFrustum.intersectsSphere(personSphere);
}

function updatePeople(dt) {
    const p = camera.position;
    viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    viewFrustum.setFromProjectionMatrix(viewMatrix);

    // barista waves when you come in or leave, talks while you order
    const barista = people.barista;
    const baristaSpot = world.barista;
    const inCafe = insideCafe(p);
    if (inCafe !== wasInCafe) {
        barista.play('greet', { then: 'idle' });
        wasInCafe = inCafe;
    }
    if (state === 'drink' || state === 'pay') {
        barista.play('talk');
    } else if (barista.current === 'talk') {
        barista.play('idle');
    }
    if (inCafe) {
        turnTo(baristaSpot, Math.atan2(p.x - baristaSpot.position.x, p.z - baristaSpot.position.z), dt, 5);
    }
    barista.update(dt);

    // cashier is on their phone until you come to the till
    const cashier = people.cashier;
    const cashierSpot = world.cashier;
    const nearTill = insideStore(p) && Math.hypot(p.x - world.checkout.x, p.z - world.checkout.z) < 3.2;
    const serving = state === 'store' || nearTill;
    cashier.play(serving ? 'idle' : 'phone', { fade: 0.5 });
    if (serving) {
        turnTo(cashierSpot, Math.atan2(p.x - cashierSpot.position.x, p.z - cashierSpot.position.z), dt, 2);
    } else {
        turnTo(cashierSpot, world.cashierHome, dt, 2);
    }
    cashier.update(dt);

    for (const walker of people.walkers) {
        walker.update(dt, p, -44, 24);
        walker.group.visible = onScreen(walker.group);
    }
    barista.root.visible = onScreen(baristaSpot);
    cashier.root.visible = onScreen(cashierSpot);
}

// ---------- developer view (debug mode only) ----------

// press V to see every triangle, the collision boxes and how much is being drawn
let devView = false;
const devBoxes = new THREE.Group();
devBoxes.visible = false;
scene.add(devBoxes);

// red boxes block the cameras' view, yellow ones only stop you walking through
for (const box of colliders) {
    const width = box.maxX - box.minX;
    const depth = box.maxZ - box.minZ;
    const outline = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(width, 2, depth)),
        new THREE.LineBasicMaterial({ color: box.opaque ? 0xff3030 : 0xffc400 })
    );
    outline.position.set(box.minX + width / 2, 1, box.minZ + depth / 2);
    devBoxes.add(outline);
}

const devStats = document.createElement('div');
devStats.id = 'devStats';
document.body.append(devStats);

function setDevView(on) {
    devView = on;
    if (on) sceneTriangles = countTriangles();
    scene.traverse((obj) => {
        if (!obj.isMesh || obj === sky) return;
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of materials) {
            m.wireframe = on;
        }
    });
    devBoxes.visible = on;
    devStats.style.display = on ? 'block' : 'none';
}

// add up the triangles in everything that is drawn
// (the renderer counts lines instead of triangles in wireframe mode)
function countTriangles() {
    let total = 0;
    scene.traverse((obj) => {
        if (!obj.isMesh || !obj.visible) return;
        const geometry = obj.geometry;
        const points = geometry.index ? geometry.index.count : geometry.attributes.position.count;
        total += points / 3;
    });
    return Math.round(total);
}
let sceneTriangles = 0;

// numbers from the last frame the graphics card drew
function updateDevStats() {
    if (!devView) return;
    const calls = renderer.info.render.calls;
    devStats.textContent = `${sceneTriangles.toLocaleString()} triangles in the scene · ${calls} draw calls this frame`;
}

// ---------- game loop ----------

const timer = new THREE.Timer();

function frame() {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.1);  // cap it so a lag spike doesn't teleport you
    const time = timer.getElapsed();
    updateMovement(dt);
    updateAtmNote(dt);
    updateInteraction();
    updateTracking(dt);
    for (const cam of cctvs) {
        cam.update(dt, time, camera.position);  // cameras record silently
    }
    updateAudio(dt, insideCafe(camera.position) || insideStore(camera.position));
    updatePeople(dt);
    adaptResolution(dt);
    renderer.render(scene, camera);
    updateDevStats();
}
renderer.setAnimationLoop(frame);

addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
});

// debug mode: skip the start screen and expose things to the console
if (DEBUG) {
    window.__game = {
        camera, renderer, controls, scene, world, cctvs, THREE, interactables, endWalk, keys, people, setDevView,
        setState: (s) => (state = s),
        get state() {
            return state;
        },
        tick: (dt) => {
            updatePeople(dt);
        }
    };
    $('instructions').classList.add('hidden');
    $('hud').classList.remove('hidden');
    state = 'play';
}
