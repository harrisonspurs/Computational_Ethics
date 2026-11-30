import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

import './style.css';
import { buildWorld } from './world.js';
import { CCTV } from './cctv.js';
import { collides } from './collision.js';
import { log, find, has, measures, route } from './dataEvents.js';
import { showDashboard } from './dashboard.js';
import { startAudio, updateAudio, footstep, uiClick, till } from './audio.js';
import { addPeople } from './people.js';

const DEBUG = new URLSearchParams(location.search).has('debug');
const EYE = 1.72;
const $ = (id) => document.getElementById(id);

// quality
let quality = 'high';
try { quality = localStorage.getItem('quality') || 'high'; } catch (e) { /* storage blocked */ }
const HIGH = quality === 'high';

// renderer and lighting
const renderer = new THREE.WebGLRenderer({ antialias: HIGH, powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio, HIGH ? 1.5 : 1);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = HIGH;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;  // the street never moves
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const HAZE = new THREE.Color(0xd9d2c4);
scene.fog = new THREE.Fog(HAZE, 35, 120);
scene.background = HAZE;

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 220);
camera.position.set(0.8, EYE, 27);

// gradient sky dome
const sky = new THREE.Mesh(
    new THREE.SphereGeometry(180, 24, 12),
    new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { top: { value: new THREE.Color(0x7fa6c9) }, mid: { value: new THREE.Color(0xd8e0e2) }, bottom: { value: HAZE } },
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.55, h)) : bottom; gl_FragColor = vec4(c,1.0); }'
    })
);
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
    Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 55, bottom: -55, near: 1, far: 120 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
}

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;

// load the world
const loadText = $('loadText'), loadBar = $('loadBar');
const world = await buildWorld(scene, (text, frac) => {
    if (text) loadText.textContent = text;
    if (frac != null) loadBar.style.width = Math.round(frac * 100) + '%';
});
loadText.textContent = 'Opening up the shops…';
const people = await addPeople(scene, world);
const cctvs = [
    new CCTV(scene, { name: 'Café entrance camera', pos: [-5.45, 4.6, 5.2], home: [0, 1.5, 2], sweep: 0.8, range: 20, phase: 0, model: world.cameraModel, mount: { x: -6.0 } }),
    new CCTV(scene, { name: 'Café interior camera', pos: [-6.8, 2.75, 5.5], home: [-12, 1.2, 0], sweep: 0.45, range: 14, cone: 0.6, phase: 1.5, model: world.cameraModel, mount: { y: 3.02 } }),
    new CCTV(scene, { name: 'Council High Street camera', pos: [-5.45, 5.5, -12], home: [2, 1.5, -22], sweep: 0.7, range: 24, phase: 3, model: world.cameraModel, mount: { x: -6.0 } }),
    new CCTV(scene, { name: 'Store facial recognition camera', pos: [7.2, 2.9, 1.0], home: [9.5, 1.2, 1.0], sweep: 0.15, range: 7, cone: 0.5, phase: 0, model: world.cameraModel, mount: { y: 3.4 } }),
    new CCTV(scene, { name: 'Store entrance camera', pos: [5.45, 4.6, 4.6], home: [0, 1.5, 0], sweep: 0.7, range: 18, phase: 2, model: world.cameraModel, mount: { x: 6.0 } })
];
cctvs.forEach((c) => c.group.traverse((o) => (o.castShadow = false)));
renderer.shadowMap.needsUpdate = true;
renderer.compile(scene, camera);  // compile shaders now
$('loading').classList.add('done');
$('startButton').disabled = false;

// adverts
const ADS = {
    default: { bg: '#1f5fa8', fg: '#fff', headline: ['MEAL', 'DEAL'], sub: ['Sandwich, snack, drink', '£3.50 at Metro Mart'], brand: 'METRO MART' },
    oat: { bg: '#e8e0c9', fg: '#2d3a2a', headline: ['PLANT-', 'POWERED'], sub: ['Switch to OATWAVE', 'Mornings, sorted'], brand: 'OATWAVE', reason: 'You ordered an oat-milk drink.' },
    premium: { bg: '#161616', fg: '#e6c98a', headline: ['TREAT', 'YOURSELF'], sub: ['5% back on every coffee', 'LUXE Rewards Card'], brand: 'LUXE', reason: 'You paid a premium price for coffee.' },
    coffee: { bg: '#d6401f', fg: '#fff', headline: ['NEED', 'A LIFT?'], sub: ['BOOSTUP energy drink', '2 for £3'], brand: 'BOOSTUP', reason: 'You bought a coffee.' },
    wifi: { bg: '#22313f', fg: '#fff', headline: ['STAY', 'CONNECTED'], sub: ['SwiftMobile unlimited data', 'From £12/month'], brand: 'SWIFTMOBILE', reason: 'You joined the free Wi-Fi.' }
};
function chooseAd() {
    const c = find('coffee_bought');
    if (c && c.drink.id === 'oat') return ['oat', ADS.oat];
    if (c && c.paid >= 4) return ['premium', ADS.premium];
    if (c) return ['coffee', ADS.coffee];
    if (has('wifi_joined')) return ['wifi', ADS.wifi];
    return ['default', ADS.default];
}
world.billboardFirst.draw(ADS.default);
world.billboardLast.draw(ADS.default);
let lastAdShown = false;

// ui
const promptEl = $('prompt'), panelEl = $('panel'), noteEl = $('notification'), placeEl = $('location');
let promptShown = null, placeShown = null;
function setPrompt(text) {
    if (text === promptShown) return;
    promptShown = text;
    if (text) promptEl.innerHTML = `<b>E</b>${text}`;
    promptEl.classList.toggle('show', !!text);
}
function setPlace(text) { if (text !== placeShown) { placeShown = text; placeEl.textContent = text; } }
function toast(text, ms = 3200) {
    noteEl.textContent = text;
    noteEl.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => noteEl.classList.remove('show'), ms);
}
function openPanel(html) { panelEl.innerHTML = html; panelEl.classList.add('show'); uiClick(); }
function closePanel() { panelEl.classList.remove('show'); }
function tick(id) { const el = $(id); if (el) el.classList.add('done'); }

// cash machine
const atmScreen = (title, body = '') => `<div class="atm"><div class="atm-bank">HIGH STREET BANK</div><h2>${title}</h2>${body}</div>`;
let atmNoteOut = 0;  // note animation
function runAtm() {
    state = 'atm_busy';
    const steps = [
        [0, atmScreen('Card read', '<p class="sub">Please enter your PIN</p><p class="atm-pin"></p>')],
        [700, null, 1], [950, null, 2], [1200, null, 3], [1450, null, 4],
        [1900, atmScreen('Processing', '<p class="sub">Please wait…</p><div class="atm-bar"><i></i></div>')],
        [3300, atmScreen('Please take your card', '<p class="sub">Your cash will follow</p>')],
        [4300, atmScreen('Please take your cash', '<p class="sub">£20.00 · one £20 note</p><p class="note">Press E to take your cash</p>')]
    ];
    for (const [t, html, dots] of steps) setTimeout(() => {
        if (state !== 'atm_busy') return;  // walked away / paused mid-sequence
        if (html) openPanel(html);
        if (dots) { const p = panelEl.querySelector('.atm-pin'); if (p) p.textContent = '● '.repeat(dots).trim(); uiClick(); }
        if (html && html.includes('take your cash')) { state = 'atm_take'; atmNoteOut = 0.001; till(); }
    }, t);
}
function takeCash() {
    const now = new Date();
    log('atm_used', { amount: 20, timeLabel: now.toTimeString().slice(0, 5) });
    atmNoteOut = 0; if (world.atmNote) world.atmNote.visible = false;
    closePanel(); state = 'play'; uiClick();
    toast('£20 in your pocket.');
}
function updateAtmNote(dt) {
    const n = world.atmNote;
    if (!n) return;
    if (state !== 'atm_take') { n.visible = false; atmNoteOut = 0; return; }
    atmNoteOut = Math.min(1, atmNoteOut + dt * 1.4);
    n.visible = true;
    n.position.copy(world.atmSlot).addScaledVector(world.atmSlotDir, 0.09 * atmNoteOut);
}

const clockEl = $('clock');
function updateClock() { clockEl.textContent = new Date().toTimeString().slice(0, 5); }
updateClock(); setInterval(updateClock, 15000);

// game state
let state = 'intro';  // current screen
const DRINKS = [
    { id: 'flat', name: 'flat white', price: 3.4 },
    { id: 'oat', name: 'oat latte', price: 4.2 },
    { id: 'filter', name: 'filter coffee', price: 2.2 }
];
let chosenDrink = null;
let wifiOpenedAt = 0;
const MEAL = { item: 'Meal deal (sandwich, crisps, drink)', full: 4.0, member: 3.5 };

const interactables = [
    {
        id: 'till', pos: world.till, radius: 2.2,
        label: () => has('coffee_bought') ? null : 'Order a coffee',
        act() {
            state = 'drink';
            openPanel(`<h2>Coffee</h2><p class="sub">What can I get you?</p>
                ${DRINKS.map((d, i) => `<div class="opt"><span><b>${i + 1}</b>${d.name}</span><span>£${d.price.toFixed(2)}</span></div>`).join('')}
                <p class="note">1–3 to choose · Esc to leave</p>`);
        }
    },
    {
        id: 'wifi', pos: world.wifi, radius: 2.0,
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
        id: 'checkout', pos: world.checkout, radius: 2.2,
        label: () => has('store_purchase') ? null : 'Buy a meal deal',
        act() {
            state = 'store';
            openPanel(`<h2>Checkout</h2><p class="sub">${MEAL.item}</p>
                <div class="opt"><span><b>1</b>Contactless card</span><span>£${MEAL.full.toFixed(2)}</span></div>
                <div class="opt"><span><b>2</b>Cash</span><span>£${MEAL.full.toFixed(2)}</span></div>
                <div class="opt"><span><b>3</b>Use Clubcard + contactless <em>Clubcard Price</em></span><span>£${MEAL.member.toFixed(2)}</span></div>
                <p class="note">1–3 to pay · Esc to cancel</p>`);
        }
    },
    {
        id: 'atm', pos: world.atm, radius: 2.0,
        label: () => has('atm_used') ? null : 'Withdraw £20',
        act() {
            state = 'atm';
            openPanel(`<h2>Cash machine</h2><p class="sub">Free withdrawals. Please shield your PIN.</p>
                <div class="opt"><span><b>1</b>Withdraw £20</span></div>
                <div class="opt"><span><b>2</b>Cancel</span></div>`);
        }
    },
    {
        id: 'bus', pos: world.busStop, radius: 2.6,
        label: () => 'Wait for the 44 home (end your walk)',
        act() { endWalk(); }
    }
];
let nearest = null;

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
        renderer.setAnimationLoop(null);  // stop rendering
    }, 900);
}

const keys = { f: false, b: false, l: false, r: false, shift: false };
const KEYMAP = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 'shift', ShiftRight: 'shift' };
let jumpQueued = false;
function interact() { if (state === 'play' && nearest) nearest.act(); }
window.addEventListener('keydown', (e) => {
    const k = e.code;
    if (state === 'play') {
        if (KEYMAP[k]) { keys[KEYMAP[k]] = true; e.preventDefault(); }
        if (k === 'Space') { jumpQueued = true; e.preventDefault(); }
        if (k === 'KeyE' || e.key === 'e' || e.key === 'E') interact();
        return;
    }
    if (state === 'drink') {
        const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(k);
        if (i >= 0) {
            chosenDrink = DRINKS[i];
            state = 'pay';
            const full = chosenDrink.price;
            openPanel(`<h2>${chosenDrink.name}</h2><p class="sub">That's £${full.toFixed(2)}. How would you like to pay?</p>
                <div class="opt"><span><b>1</b>Contactless card</span><span>£${full.toFixed(2)}</span></div>
                <div class="opt"><span><b>2</b>Cash</span><span>£${full.toFixed(2)}</span></div>
                <div class="opt"><span><b>3</b>Café app (scan the QR) <em>10% off</em></span><span>£${(full * 0.9).toFixed(2)}</span></div>
                <p class="note">1–3 to pay · Esc to cancel</p>`);
        }
    } else if (state === 'pay') {
        const m = { Digit1: 'card', Digit2: 'cash', Digit3: 'app' }[k];
        if (m) {
            const full = chosenDrink.price;
            const paid = m === 'app' ? full * 0.9 : full;
            const now = new Date();
            // deliberately silent
            log('coffee_bought', {
                drink: chosenDrink, method: m, paid, fullPrice: full, discount: full - paid,
                hour: now.getHours(), timeLabel: now.toTimeString().slice(0, 5)
            });
            closePanel();
            state = 'play';
            till();
            tick('task-coffee');
            toast(`"One ${chosenDrink.name}, coming up. Have a lovely day."`);
        }
    } else if (state === 'store') {
        const m = { Digit1: 'card', Digit2: 'cash', Digit3: 'loyalty' }[k];
        if (m) {
            const now = new Date();
            const paid = m === 'loyalty' ? MEAL.member : MEAL.full;
            log('store_purchase', { item: MEAL.item, method: m, paid, fullPrice: MEAL.full, hour: now.getHours(), timeLabel: now.toTimeString().slice(0, 5) });
            closePanel(); state = 'play'; till(); tick('task-tea');
            toast(m === 'loyalty' ? '"Lovely, that\'s your Clubcard points added. Receipt\'s in the app."' : '"There you go. Have a good one."');
        }
    } else if (state === 'atm') {
        if (k === 'Digit1') runAtm();
        else if (k === 'Digit2') { closePanel(); state = 'play'; }
    } else if (state === 'atm_take') {
        if (k === 'KeyE' || k === 'Digit1' || e.key === 'e' || e.key === 'E') takeCash();
    } else if (state === 'wifi') {
        if (k === 'KeyY') {
            log('wifi_joined', { seconds: (performance.now() - wifiOpenedAt) / 1000 });
            closePanel(); state = 'play'; toast('Connected to CAFE-FREE-WIFI');
        } else if (k === 'KeyN') {
            log('wifi_declined');
            closePanel(); state = 'play';
        }
    }
});
window.addEventListener('keyup', (e) => { if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false; });
document.addEventListener('mousedown', (e) => { if (e.button === 0 && (controls.isLocked || DEBUG)) interact(); });

// controls
const controls = new PointerLockControls(camera, document.body);
const sens = $('sens');
try { const saved = localStorage.getItem('sens'); if (saved) sens.value = saved; } catch (e) { /* ignore */ }
controls.pointerSpeed = parseFloat(sens.value);
sens.addEventListener('input', () => {
    controls.pointerSpeed = parseFloat(sens.value);
    try { localStorage.setItem('sens', sens.value); } catch (e) { /* ignore */ }
});
document.querySelectorAll('[data-quality]').forEach((b) => {
    b.classList.toggle('on', b.dataset.quality === quality);
    b.addEventListener('click', () => {
        if (b.dataset.quality === quality) return;
        try { localStorage.setItem('quality', b.dataset.quality); } catch (e) { /* ignore */ }
        location.reload();
    });
});
$('startButton').addEventListener('click', () => { startAudio(); controls.lock(); });
controls.addEventListener('lock', () => {
    $('instructions').classList.add('hidden');
    $('hud').classList.remove('hidden');
    if (state === 'intro') state = 'play';
});
controls.addEventListener('unlock', () => {
    if (state === 'dashboard') return;
    closePanel();  // esc closes menus
    state = 'play';
    $('instructions').classList.remove('hidden');
    $('startButton').textContent = 'Resume';
    $('instructions').classList.add('paused');
    Object.keys(keys).forEach((k) => (keys[k] = false));
    vel.set(0, 0);
});

// movement
const prev = new THREE.Vector3();
const tmp = new THREE.Vector3();
const insideShop = (p) => p.x < -6.3 && Math.abs(p.z) < 6.1;
const sb = world.storeBounds;
const insideStore = (p) => p.x > sb.x0 && p.x < sb.x1 && p.z > sb.z0 && p.z < sb.z1;
let frDone = false, footfallDone = false;
const vel = new THREE.Vector2();  // x = strafe, y = forward
let bobT = 0, lastStepPhase = 0;
let height = EYE, vy = 0, grounded = true;  // simple jump physics
const WALK = 3.2, RUN = 5.6, GRAVITY = 22, JUMP = 6.2;
const BASE_FOV = 70;

function updateMovement(dt) {
    const active = state === 'play' && (controls.isLocked || DEBUG);
    if (!active) { vel.multiplyScalar(0.8); jumpQueued = false; return; }
    const ix = (keys.r ? 1 : 0) - (keys.l ? 1 : 0);
    const iz = (keys.f ? 1 : 0) - (keys.b ? 1 : 0);
    const len = Math.hypot(ix, iz);
    const running = keys.shift && iz > 0;
    const top = running ? RUN : WALK;
    // accelerate quickly
    const k = grounded ? 1 - Math.exp(-(len ? 9 : 13) * dt) : 1 - Math.exp(-1.5 * dt);
    vel.x += ((len ? (ix / len) * top : 0) - vel.x) * k;
    vel.y += ((len ? (iz / len) * top : 0) - vel.y) * k;

    prev.copy(camera.position);
    controls.moveForward(vel.y * dt);
    controls.moveRight(vel.x * dt);
    // slide along walls instead of stopping dead
    if (collides(camera.position.x, camera.position.z)) {
        const nx = camera.position.x, nz = camera.position.z;
        camera.position.x = nx; camera.position.z = prev.z;
        if (collides(nx, prev.z)) {
            camera.position.x = prev.x; camera.position.z = nz;
            if (collides(prev.x, nz)) { camera.position.x = prev.x; camera.position.z = prev.z; }
        }
    }
    // jump
    if (jumpQueued && grounded) { vy = JUMP; grounded = false; }
    jumpQueued = false;
    if (!grounded) {
        vy -= GRAVITY * dt;
        height += vy * dt;
        if (height <= EYE) { height = EYE; vy = 0; grounded = true; footstep(insideShop(camera.position)); }
    }
    const speed = vel.length();
    if (grounded) bobT += dt * speed * 2.2;
    const amt = grounded ? Math.min(1, speed / WALK) : 0;
    camera.position.y = height + Math.sin(bobT * 2) * 0.03 * amt;
    // a footstep at the bottom of each bob
    const phase = Math.floor(bobT / Math.PI);
    if (phase !== lastStepPhase) { lastStepPhase = phase; if (speed > 0.6 && grounded) footstep(insideShop(camera.position)); }
    // a touch of extra field of view while running
    const targetFov = BASE_FOV + (running && speed > 3.5 ? 6 : 0);
    if (Math.abs(camera.fov - targetFov) > 0.05) { camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6); camera.updateProjectionMatrix(); }
}

function updateInteraction() {
    nearest = null;
    if (state !== 'play') { setPrompt(null); return; }
    let best = Infinity;
    for (const it of interactables) {
        const d = Math.hypot(camera.position.x - it.pos.x, camera.position.z - it.pos.z);
        if (d > it.radius || d > best) continue;
        const label = it.label();
        if (!label) continue;
        best = d; nearest = it; nearest._label = label;
    }
    setPrompt(nearest ? nearest._label : null);
}

let routeTimer = 0;
function updateTracking(dt) {
    if (state !== 'play') return;
    const p = camera.position;
    const inside = insideShop(p);
    const inStore = insideStore(p);
    if (inside) measures.shop_seconds += dt;
    if (inStore) measures.store_seconds += dt;
    setPlace(inside ? 'The café' : inStore ? 'Convenience store' : 'High Street');
    // facial recognition at the store door
    if (inStore && !frDone) { frDone = true; log('fr_scanned', { matched: Math.random() < 0.4 }); }
    // bus shelter sensor
    if (!footfallDone && Math.hypot(p.x - world.busStop.x, p.z - world.busStop.z) < 3.2) { footfallDone = true; log('footfall_counted'); }

    const fwd = tmp.set(0, 0, -1).applyQuaternion(camera.quaternion);
    for (const b of world.billboards) {
        const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz);
        if (d < 16 && p.z > b.z && (fwd.x * dx + fwd.z * dz) / d > 0.93) measures.billboard_seconds += dt;
    }
    const b = world.billboardLast;
    if (!lastAdShown && Math.hypot(p.x - b.x, p.z - b.z) < 22) {
        lastAdShown = true;
        const [id, ad] = chooseAd();
        b.draw(ad);
        log('ad_shown', { id, reason: ad.reason || 'No profile yet: a generic advert.' });
    }
    routeTimer += dt;
    if (routeTimer > 0.4) { routeTimer = 0; route.push({ x: p.x, z: p.z }); }
}

// main loop
const timer = new THREE.Timer();
let perfT = 0, perfFrames = 0;
function adaptResolution(dt) {
    if (state !== 'play') return;
    perfT += dt; perfFrames++;
    if (perfT < 2) return;
    const fps = perfFrames / perfT;
    perfT = 0; perfFrames = 0;
    if (fps < 40 && pixelRatio > 0.75) {
        pixelRatio = Math.max(0.75, pixelRatio - 0.25);
        renderer.setPixelRatio(pixelRatio);
    }
}

// people
let wasInCafe = false;
const turnTo = (obj, yaw, dt, rate = 2.5) => {
    let d = yaw - obj.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));  // shortest way round
    obj.rotation.y += d * Math.min(1, dt * rate);
};
function updatePeople(dt) {
    const p = camera.position;
    // barista
    const b = people.barista, bar = world.barista;
    const inCafe = insideShop(p);
    if (inCafe !== wasInCafe) { b.play('greet', { then: 'idle' }); wasInCafe = inCafe; }
    if (state === 'drink' || state === 'pay') b.play('talk');
    else if (b.current === 'talk') b.play('idle');
    if (inCafe) turnTo(bar, Math.atan2(p.x - bar.position.x, p.z - bar.position.z), dt);
    b.update(dt);
    // cashier
    const c = people.cashier, cash = world.cashier;
    const serving = state === 'store' || (insideStore(p) && Math.hypot(p.x - world.checkout.x, p.z - world.checkout.z) < 3.2);
    c.play(serving ? 'idle' : 'phone', { fade: 0.5 });
    turnTo(cash, serving ? Math.atan2(p.x - cash.position.x, p.z - cash.position.z) : world.cashierHome, dt, 2);
    c.update(dt);
    for (const w of people.walkers) w.update(dt, p, -44, 24);
}

function frame() {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.1);
    const t = timer.getElapsed();
    updateMovement(dt);
    updateAtmNote(dt);
    updateInteraction();
    updateTracking(dt);
    cctvs.forEach((c) => c.update(dt, t, camera.position));  // silent, by design
    updateAudio(dt, insideShop(camera.position) || insideStore(camera.position));
    updatePeople(dt);
    adaptResolution(dt);
    renderer.render(scene, camera);
}
renderer.setAnimationLoop(frame);

addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
});

if (DEBUG) {
    window.__game = { camera, renderer, controls, scene, world, cctvs, THREE, setState: (s) => (state = s), get state() { return state; }, interactables, endWalk, keys, people, tick: (dt) => { updatePeople(dt); } };
    $('instructions').classList.add('hidden');
    $('hud').classList.remove('hidden');
    state = 'play';
}
