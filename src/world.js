import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addCollider } from './collision.js';

// builds the street
const Q = 'models/Exports/glTF (Godot)/';
const PH = 'models/ph/';  // poly haven models
const K = 'models/Models/GLTF format/';
const F = 'models/Models/GLB format/';

// layout
const STORE_PALETTE = { wood: 0xe3e0d8, woodDark: 0x9a9fa3, metal: 0x3a3f42, metalMedium: 0x6a7075, metalDark: 0x2a2e31, metalLight: 0xeeeeec };
const FX = 6;
const FLOOR = 0.12;  // paving height
const CEIL = 2.9;  // café ceiling
// supermarket collision areas
const MARKET_GRID = [[3.8,4,-3.7,-3.5],[3.8,4,-3.3,3.1],[-2.6,-1.6,-3.1,-2.5],[-1.2,0,-3.1,-2.5],[0.4,1.4,-3.1,-2.5],[1.8,3,-3.1,-2.5],[-2.2,-1.8,-2.5,-2.3],[-0.6,-0.2,-2.5,-2.3],[0.8,1.2,-2.5,-2.3],[2.4,2.8,-2.5,-2.3],[-2.8,-2.4,-1.7,1.7],[-1,-0.6,-1.7,1.7],[0.6,1,-1.7,1.7],[2.4,2.8,-1.7,1.7],[-3,-2.8,-1.5,1.5],[-2.4,-2.2,-1.5,1.5],[-1.2,-1,-1.5,1.5],[-0.6,-0.4,-1.5,1.5],[0.4,0.6,-1.5,1.5],[1,1.2,-1.5,1.5],[2.2,2.4,-1.5,1.5],[2.8,3,-1.5,1.5]];
const KS = 1.8;  // kit scale
export const STREET = { north: 30.6, south: -52.6 };

// café colours
const PALETTE = {
    wood: 0x6e4a2e, woodDark: 0x40291a, metal: 0x2b2f30, metalMedium: 0x3a3f40, metalDark: 0x23272a,
    metalLight: 0xd9d6cf, carpetBlue: 0x3f5b52, carpet: 0x8a4a3a, carpetWhite: 0xe8e4dc, plant: 0x3f6e3a,
    _defaultMat: 0xcfcac0
};

export function canvasTexture(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return { tex, canvas: c };
}

const matCache = {};
export function mat(color, opts = {}) {
    const key = color + JSON.stringify(opts);
    return matCache[key] || (matCache[key] = new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...opts }));
}

export async function buildWorld(scene, onProgress = () => {}) {
    const world = { billboards: [] };
    const root = new THREE.Group();  // everything static: merged at the end
    scene.add(root);

    // loading helpers
    const manager = new THREE.LoadingManager();
    manager.onProgress = (_u, done, total) => onProgress(null, done / total);
    const loader = new GLTFLoader(manager);
    const texLoader = new THREE.TextureLoader(manager);
    const cache = new Map();
    const interiorPaint = new THREE.MeshStandardMaterial({ color: 0xe4dccb, roughness: 0.95 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xdfeef3, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0, depthWrite: false, side: THREE.DoubleSide });

    function loadModel(url) {
        if (!cache.has(url)) {
            cache.set(url, new Promise((res, rej) => loader.load(encodeURI(url), (g) => {
                g.scene.traverse((o) => {
                    if (!o.isMesh) return;
                    o.castShadow = true; o.receiveShadow = true;
                    const mats = Array.isArray(o.material) ? o.material : [o.material];
                    mats.forEach((m, i) => {
                        m.vertexColors = false;
                        if (url.startsWith(K) && PALETTE[m.name] !== undefined) { m.color.setHex(PALETTE[m.name]); m.roughness = 0.7; }
                        if (m.name === 'MI_Glass') { if (Array.isArray(o.material)) o.material[i] = glassMat; else o.material = glassMat; }
                    });
                });
                res(g.scene);
            }, undefined, rej)));
        }
        return cache.get(url);
    }
    const loadTex = (u, repeatX = 1, repeatY = 1, srgb = true) => {
        const t = texLoader.load(encodeURI(u));
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(repeatX, repeatY);
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        return t;
    };

    // place a model
    async function place(url, { x = 0, y = 0, z = 0, ry = 0, s = KS, parent = root, dynamic = false, anchor = true, palette = null, filter = null } = {}) {
        const src = await loadModel(url);
        const o = src.clone(true);
        if (filter) { const drop = []; o.traverse((m) => { if (m.isMesh && !filter(m.name)) drop.push(m); }); drop.forEach((m) => m.removeFromParent()); }
        if (palette) o.traverse((m) => {
            if (!m.isMesh) return;
            const key = m.material.name + '|store';
            if (!matCache[key]) { matCache[key] = m.material.clone(); if (palette[m.material.name] !== undefined) matCache[key].color.setHex(palette[m.material.name]); }
            m.material = matCache[key];
        });
        const box = new THREE.Box3().setFromObject(o);
        const c = box.getCenter(new THREE.Vector3());
        if (anchor) o.position.set(-c.x, -box.min.y, -c.z);
        const g = new THREE.Group();
        g.add(o);
        g.scale.setScalar(s);
        g.rotation.y = ry;
        g.position.set(x, y, z);
        if (dynamic) g.traverse((m) => { m.userData.dynamic = true; });
        parent.add(g);
        g.userData.size = box.getSize(new THREE.Vector3()).multiplyScalar(s);
        return g;
    }
    const ph = (name, o = {}) => place(PH + name + '.glb', { s: 1, ...o });
    // place a kit piece
    async function kit(url, { x = 0, y = 0, z = 0, ry = 0, s = 1, sx = 1, seeThrough = false } = {}) {
        const o = (await loadModel(url)).clone(true);
        if (seeThrough) {
            o.traverse((m) => {
                if (!m.isMesh) return;
                if (m.material.name === 'MI_FakeInterior') m.material = glassMat;
                if (m.material.name === 'MI_InteriorWall') m.material = interiorPaint;
            });
        }
        o.scale.set(s * sx, s, s);
        o.rotation.y = ry;
        o.position.set(x, y, z);
        root.add(o);
        return o;
    }

    function box(x, y, z, w, h, d, material, o = {}) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        m.position.set(x, y, z);
        m.castShadow = o.cast !== false;
        m.receiveShadow = true;
        (o.parent || root).add(m);
        if (o.collide) addCollider(x - w / 2, x + w / 2, z - d / 2, z + d / 2, o.opaque !== false);
        return m;
    }
    function cyl(x, y, z, rTop, rBot, h, material, seg = 12, parent = root) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), material);
        m.position.set(x, y, z);
        m.castShadow = true; m.receiveShadow = true;
        parent.add(m);
        return m;
    }
    function plane(x, y, z, w, h, material, rotY = 0, parent = root) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
        m.position.set(x, y, z);
        m.rotation.y = rotY;
        m.receiveShadow = true;
        parent.add(m);
        return m;
    }
    const posterMat = (tex, glow = 0) => new THREE.MeshStandardMaterial({ map: tex, emissiveMap: glow ? tex : null, emissive: glow ? 0xffffff : 0x000000, emissiveIntensity: glow, roughness: 0.7 });

    // shared materials
    const iron = mat(0x1d2422, { roughness: 0.55, metalness: 0.4 });
    const ironGreen = mat(0x1f3a30, { roughness: 0.5, metalness: 0.3 });
    const timber = mat(0x7a5a3c, { roughness: 0.8 });
    const stone = mat(0x7f796e, { roughness: 0.95 });

    // ground
    onProgress('Laying the paving…');
    const paving = new THREE.MeshStandardMaterial({
        map: loadTex(Q + 'T_Concrete_BaseColor.png', 4, 30),
        normalMap: loadTex(Q + 'T_Concrete_Normal.png', 4, 30, false),
        color: 0xd9d4ca, roughness: 0.92
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(12.6, 90), paving);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, FLOOR, -11);
    ground.receiveShadow = true;
    root.add(ground);
    box(0, FLOOR + 0.003, -11, 0.45, 0.01, 90, mat(0x6f6b65), { cast: false });  // drainage channel
    [-FX + 0.25, FX - 0.25].forEach((x) => box(x, FLOOR + 0.003, -11, 0.5, 0.01, 90, mat(0x8d877e), { cast: false }));

    const asphalt = new THREE.MeshStandardMaterial({ map: loadTex(Q + 'T_Concrete_Asphalt_BaseColor.png', 8, 2), color: 0x8a8a8a, roughness: 0.95 });
    [-57, 34].forEach((z) => {
        const road = new THREE.Mesh(new THREE.PlaneGeometry(70, 8.4), asphalt);
        road.rotation.x = -Math.PI / 2; road.position.set(0, 0.02, z); road.receiveShadow = true; root.add(road);
        const kerbZ = z > 0 ? z - 4.2 : z + 4.2;
        box(0, 0.07, kerbZ, 70, 0.14, 0.3, mat(0xc7c2b8), { cast: false });
        for (let i = -4; i <= 4; i++) box(i * 1.1, 0.03, z, 0.55, 0.01, 3.2, mat(0xf0efe9), { cast: false });
        for (let x = -30; x < 30; x += 4) box(x, 0.03, z, 2, 0.01, 0.14, mat(0xf0efe9), { cast: false });
    });
    box(0, -0.3, -11, 160, 0.4, 160, mat(0x6d6a64), { cast: false });

    // buildings
    onProgress('Raising the buildings…');
    const bounds = {
        Building_Small_1: [-7.23, 5.23],
        Building_Medium_2_001: [-7.53, 7.53],
        Building_Large_2: [-9.32, 11.32]
    };
    async function building(name, side, zStart, zEnd) {
        const [minx, maxx] = bounds[name];
        const o = (await loadModel(Q + name + '.gltf')).clone(true);
        const s = (zStart - zEnd) / (maxx - minx);
        o.scale.setScalar(s);
        if (side < 0) { o.rotation.y = Math.PI / 2; o.position.set(-FX - 0.02, 0, zStart + minx * s); }
        else { o.rotation.y = -Math.PI / 2; o.position.set(FX + 0.02, 0, zEnd - minx * s); }
        o.userData.keep = (x, y, z) => Math.abs(x) < FX + 4 || z < STREET.south + 3 || z > STREET.north - 3;
        root.add(o);
        addCollider(side < 0 ? -FX - 14 : FX, side < 0 ? -FX : FX + 14, zEnd, zStart, true);
    }
    async function endBuilding(name, x, z, facing) {
        const [minx, maxx] = bounds[name];
        const o = (await loadModel(Q + name + '.gltf')).clone(true);
        o.rotation.y = facing > 0 ? 0 : Math.PI;
        o.position.set(x - facing * (minx + maxx) / 2, 0, z);
        root.add(o);
    }
    const left = [['Building_Large_2', 30, 16], ['Building_Medium_2_001', 16, 6],
        ['Building_Medium_2_001', -6, -17], ['Building_Large_2', -17, -31],
        ['Building_Small_1', -31, -40], ['Building_Large_2', -40, -52.6]];
    const right = [['Building_Small_1', 30, 21], ['Building_Large_2', 21, 7],
        ['Building_Large_2', -3, -18], ['Building_Small_1', -18, -27], ['Building_Large_2', -27, -40],
        ['Building_Medium_2_001', -40, -52.6]];
    await Promise.all([
        ...left.map(([n, a, b]) => building(n, -1, a, b)),
        ...right.map(([n, a, b]) => building(n, 1, a, b)),
        endBuilding('Building_Large_2', -11, -61.5, 1), endBuilding('Building_Medium_2_001', 9, -61.5, 1),
        endBuilding('Building_Medium_2_001', -9, 38.5, -1), endBuilding('Building_Large_2', 11, 38.5, -1)
    ]);
    const backing = mat(0x15130f, { roughness: 1 });
    box(FX + 2.2, 2.5, -28, 0.2, 5, 50, backing, { cast: false });
    box(FX + 2.2, 2.5, 19, 0.2, 5, 24, backing, { cast: false });
    box(-FX - 2.2, 2.5, 18.3, 0.2, 5, 24.6, backing, { cast: false });
    box(-FX - 2.2, 2.5, -29.5, 0.2, 5, 46.4, backing, { cast: false });
    addCollider(-20, 20, STREET.south - 1, STREET.south, true);
    addCollider(-20, 20, STREET.north, STREET.north + 1, true);

    // café
    onProgress('Building the café…');
    const R = Math.PI / 2;  // kit pieces face +z; rotate to face +x
    const fx = -FX;  // wall plane
    const ff = [];
    // ground floor
    [-5.64, 5.64].forEach((z) => ff.push(kit(Q + 'Trim_Column_Center.gltf', { x: fx, y: FLOOR, z, ry: R })));
    [-4.28, -2.28, 2.28, 4.28].forEach((z) => ff.push(kit(Q + 'Trim_FirstFloor_Window_001.gltf', { x: fx, y: FLOOR, z, ry: R, seeThrough: true })));
    ff.push(kit(Q + 'DoorFrame_Wooden.gltf', { x: fx, y: FLOOR, z: 0, ry: R, sx: 1.115 }));
    // cornice band
    for (let z = -5; z <= 5; z += 2) {
        ff.push(kit(Q + 'Cornice_Trim_Center.gltf', { x: fx, y: FLOOR + 3, z, ry: R }));
        for (const y of [4, 7]) ff.push(kit(Q + (Math.abs(z) > 4 ? 'Brick_Plain_3.gltf' : 'Brick_Window_Trim.gltf'), { x: fx, y: FLOOR + y, z, ry: R }));
        ff.push(kit(Q + 'Brick_TopTrim.gltf', { x: fx, y: FLOOR + 10, z, ry: R }));
    }
    await Promise.all(ff);
    // collisions for the façade
    addCollider(fx - 0.4, fx + 0.3, -6.3, -0.55, false);
    addCollider(fx - 0.4, fx + 0.3, 0.55, 6.3, false);
    // roof slab and a dark cap over the room
    box(-11.1, FLOOR + 13.1, 0, 10.2, 0.2, 12.6, backing, { cast: false });
    // open sign hanging in the window
    const openTex = canvasTexture(256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#111'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ff5a6e'; ctx.font = 'bold 72px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('OPEN', w / 2, h / 2);
    }).tex;
    plane(fx + 0.06, FLOOR + 2.25, 3.6, 0.6, 0.3, posterMat(openTex, 0.9), R);

    // café interior
    const inner = { x0: -15.9, x1: -6.2, z0: -5.9, z1: 5.9 };
    const paint = interiorPaint;
    const paintDeep = mat(0x2f4a41, { roughness: 0.92 });  // feature wall behind the counter
    const floorTex = canvasTexture(512, 512, (ctx, w, h) => {
        ctx.fillStyle = '#9c7a58'; ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < 8; y++) for (let x = -1; x < 4; x++) {
            const off = (y % 2) * 85, l = 0.86 + ((x * 37 + y * 53) % 17) / 100;
            ctx.fillStyle = `rgb(${160 * l | 0},${124 * l | 0},${88 * l | 0})`;
            ctx.fillRect(x * 170 + off + 1, y * 64 + 1, 168, 62);
        }
    }).tex;
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(2.5, 3);
    const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(9.7, 11.8), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.65 }));
    floorMesh.rotation.x = -Math.PI / 2; floorMesh.position.set(-11.05, FLOOR + 0.004, 0); floorMesh.receiveShadow = true; root.add(floorMesh);
    plane(inner.x0, FLOOR + CEIL / 2, 0, 11.8, CEIL, paintDeep, R);
    plane(-11.05, FLOOR + CEIL / 2, inner.z0, 9.7, CEIL, paint, 0);
    plane(-11.05, FLOOR + CEIL / 2, inner.z1, 9.7, CEIL, paint, Math.PI);
    // window surround
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(9.7, 11.8), mat(0xf1ece3, { roughness: 1 }));
    ceiling.rotation.x = Math.PI / 2; ceiling.position.set(-11.05, FLOOR + CEIL, 0); root.add(ceiling);
    addCollider(inner.x0 - 0.5, inner.x0, -7, 7, true);
    addCollider(-17, -6, inner.z0 - 0.5, inner.z0, true);
    addCollider(-17, -6, inner.z1, inner.z1 + 0.5, true);
    // dado panelling along the side walls
    const pan = [];
    for (let x = inner.x0 + 0.45; x < inner.x1 - 0.2; x += 0.9) {
        pan.push(place(K + 'paneling.glb', { x, y: FLOOR, z: inner.z0 + 0.03, ry: 0 }));
        pan.push(place(K + 'paneling.glb', { x, y: FLOOR, z: inner.z1 - 0.03, ry: Math.PI }));
    }
    // counter
    const cX = -12.2, cLen = 7;
    const barDepth = 0.21 * KS, barW = 0.43 * KS;
    for (let i = 0; i < Math.round(cLen / barW); i++) pan.push(place(K + 'kitchenBar.glb', { x: cX, y: FLOOR, z: -cLen / 2 + barW / 2 + i * barW, ry: R }));
    pan.push(place(K + 'kitchenBarEnd.glb', { x: cX, y: FLOOR, z: -cLen / 2 - 0.09, ry: R }));
    pan.push(place(K + 'kitchenBarEnd.glb', { x: cX, y: FLOOR, z: cLen / 2 + 0.09, ry: R }));
    const TOP = FLOOR + 0.42 * KS;
    // worktop
    box(cX - 0.05, TOP + 0.015, 0, barDepth + 0.1, 0.03, cLen + 0.2, mat(0x2a2522, { roughness: 0.35 }));
    addCollider(cX - 0.5, cX + 0.35, -cLen / 2 - 0.2, cLen / 2 + 0.2, false);
    // till
    pan.push(ph('CashRegister_01', { x: cX - 0.04, y: TOP + 0.03, z: 1.15, ry: -R, s: 0.72 }));
    box(cX + 0.1, TOP + 0.05, 0.45, 0.08, 0.05, 0.14, mat(0x111214, { roughness: 0.4 }));  // card terminal
    box(cX + 0.1, TOP + 0.08, 0.45, 0.06, 0.004, 0.08, mat(0x1b2e38, { emissive: 0x3a7a90, emissiveIntensity: 0.9 }), { cast: false });
    world.till = new THREE.Vector3(cX + 1.0, 0, 0.8);
    // pastry case + food
    const caseZ = -1.6;
    box(cX - 0.02, TOP + 0.24, caseZ, 0.46, 0.44, 1.6, glassMat, { cast: false });
    box(cX - 0.02, TOP + 0.47, caseZ, 0.5, 0.025, 1.64, mat(0x2a2522));
    box(cX - 0.02, TOP + 0.24, caseZ, 0.44, 0.012, 1.56, mat(0xf3eee4), { cast: false });
    [['croissant', -2.3, 0.05], ['croissant', -2.05, 0.05], ['carrot_cake', -1.65, 0.05], ['strawberry_chocolate_cake', -1.2, 0.05],
        ['croissant', -2.25, 0.27], ['croissant', -2.0, 0.27], ['croissant', -1.75, 0.27], ['carrot_cake', -1.3, 0.27]]
        .forEach(([m, z, dy], k) => pan.push(ph(m, { x: cX - 0.02, y: TOP + dy, z, ry: k * 0.7 })));
    pan.push(place(K + 'kitchenCoffeeMachine.glb', { x: cX - 0.05, y: TOP + 0.03, z: 2.1, ry: R, s: 1.5 }));
    // back bar
    const bx = inner.x0 + 0.45 * KS / 2;
    const cab = ['kitchenCabinet', 'kitchenCabinetDrawer', 'kitchenCabinet', 'kitchenSink', 'kitchenCabinet', 'kitchenCabinetDrawer', 'kitchenCabinet', 'kitchenCabinet'];
    cab.forEach((n, i) => pan.push(place(K + n + '.glb', { x: bx, y: FLOOR, z: -3.2 + i * 0.774, ry: R })));
    pan.push(place(K + 'kitchenFridgeBuiltIn.glb', { x: bx, y: FLOOR, z: -4.3, ry: R }));
    [-2.8, -2.0, -0.4, 0.4, 1.2].forEach((z) => pan.push(place(K + 'kitchenCabinetUpper.glb', { x: inner.x0 + 0.21 * KS / 2, y: FLOOR + 1.45, z, ry: R })));
    const BTOP = FLOOR + 0.45 * KS;
    addCollider(inner.x0, inner.x0 + 0.9, -6, 6, false);
    // menu
    const menuTex = canvasTexture(1024, 640, (ctx, w, h) => {
        ctx.fillStyle = '#1f2321'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#7a5a3c'; ctx.lineWidth = 18; ctx.strokeRect(9, 9, w - 18, h - 18);
        ctx.fillStyle = '#efe8d8'; ctx.textAlign = 'center'; ctx.font = 'italic 54px Georgia'; ctx.fillText('coffee', w / 2, 96);
        ctx.strokeStyle = '#efe8d8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(380, 118); ctx.lineTo(644, 118); ctx.stroke();
        ctx.font = '42px Georgia';
        [['Flat white', '3.40'], ['Oat latte', '4.20'], ['Filter', '2.20'], ['Americano', '2.80'], ['Banana bread', '2.80']].forEach(([n, p], i) => {
            ctx.textAlign = 'left'; ctx.fillText(n, 110, 190 + i * 70);
            ctx.textAlign = 'right'; ctx.fillText('£' + p, w - 110, 190 + i * 70);
        });
        ctx.fillStyle = '#a9d7c3'; ctx.font = 'italic 32px Georgia'; ctx.textAlign = 'center';
        ctx.fillText('10% off when you pay with the app', w / 2, h - 50);
    }).tex;
    plane(inner.x0 + 0.02, FLOOR + 2.28, 3.4, 1.9, 1.2, posterMat(menuTex, 0.12), R);
    // a tall plant and a small shelf under the board
    pan.push(ph('wooden_display_shelves_01', { x: inner.x0 + 0.21, y: FLOOR, z: 3.3 }));
    pan.push(ph('wine_bottles_01', { x: inner.x0 + 0.21, y: FLOOR + 0.395, z: 3.3, ry: R }));
    pan.push(ph('potted_plant_04', { x: inner.x0 + 0.21, y: FLOOR + 0.795, z: 3.05 }));
    pan.push(ph('potted_plant_04', { x: inner.x0 + 0.21, y: FLOOR + 1.175, z: 3.55, ry: 1 }));
    // QR code on the counter + Wi-Fi
    const qrTex = canvasTexture(128, 128, (ctx, w, h) => {
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#000';
        for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) if ((i * 7 + j * 13 + i * j) % 3 === 0) ctx.fillRect(8 + i * 9, 8 + j * 9, 9, 9);
        [[8, 8], [83, 8], [8, 83]].forEach(([x, y]) => { ctx.fillRect(x, y, 36, 36); ctx.fillStyle = '#fff'; ctx.fillRect(x + 6, y + 6, 24, 24); ctx.fillStyle = '#000'; ctx.fillRect(x + 12, y + 12, 12, 12); });
    }).tex;
    const qr = plane(cX + 0.2, TOP + 0.16, 0.75, 0.2, 0.2, new THREE.MeshBasicMaterial({ map: qrTex }), R);
    qr.rotation.x = -0.5;
    const wifiTex = canvasTexture(512, 700, (ctx, w, h) => {
        ctx.fillStyle = '#efe8d8'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#1f2321'; ctx.textAlign = 'center';
        ctx.font = 'bold 110px Georgia'; ctx.fillText('FREE', w / 2, 150); ctx.fillText('WI-FI', w / 2, 270);
        ctx.font = '34px Arial'; ctx.fillText('Join "CAFE-FREE-WIFI"', w / 2, 380);
        ctx.font = 'italic 28px Arial'; ctx.fillText('Just accept the terms & enjoy!', w / 2, 440);
        ctx.lineWidth = 14; ctx.strokeStyle = '#1f2321';
        for (let r = 1; r <= 3; r++) { ctx.beginPath(); ctx.arc(w / 2, 600, r * 45, Math.PI * 1.2, Math.PI * 1.8); ctx.stroke(); }
    }).tex;
    box(-8.3, FLOOR + 1.75, inner.z1 - 0.02, 0.74, 1.02, 0.03, mat(0x2a2522), { cast: false });
    plane(-8.3, FLOOR + 1.75, inner.z1 - 0.045, 0.66, 0.92, posterMat(wifiTex), Math.PI);
    world.wifi = new THREE.Vector3(-8.3, 0, 5.2);

    // seating
    function roundTable(x, z, a = 0) {
        pan.push(ph('round_wooden_table_01', { x, z, y: FLOOR, s: 0.74 }));
        pan.push(ph('metal_stool_02', { x: x + Math.cos(a) * 0.72, z: z + Math.sin(a) * 0.72, y: FLOOR, ry: a }));
        pan.push(ph('metal_stool_02', { x: x - Math.cos(a) * 0.72, z: z - Math.sin(a) * 0.72, y: FLOOR, ry: a + 1 }));
        addCollider(x - 1.0, x + 1.0, z - 1.0, z + 1.0, false);
    }
    roundTable(-9.0, -3.6, 0.3);
    roundTable(-9.2, 3.2, -0.2);
    // lounge corner in the front-left window
    pan.push(ph('sofa_02', { x: -7.6, z: -5.35, y: FLOOR }));
    pan.push(ph('mid_century_lounge_chair', { x: -7.3, z: -3.0, y: FLOOR, ry: Math.PI + 0.5 }));
    pan.push(ph('potted_plant_01', { x: -6.55, z: -5.4, y: FLOOR }));
    addCollider(-7.9, -6.3, -5.7, -2.1, false);
    // window bar
    box(-6.75, FLOOR + 1.02, 3.3, 0.36, 0.04, 4.8, mat(0x2a2522, { roughness: 0.35 }));
    [1.7, 2.8, 3.9, 5.0].forEach((z, k) => pan.push(ph('metal_stool_02', { x: -7.15, z, y: FLOOR, ry: k, s: 1.55 })));
    addCollider(-7.6, -6.3, 1.0, 5.7, false);
    // plants in the back corner and by the door
    pan.push(ph('potted_plant_01', { x: -15.3, z: -5.3, y: FLOOR }));
    pan.push(ph('potted_plant_01', { x: -6.9, z: 5.45, y: FLOOR, ry: 2 }));
    // pendant lights over the counter and tables
    [[-11.8, -2.4], [-11.8, 0], [-11.8, 2.4], [-9.0, -3.6], [-9.2, 3.2]].forEach(([x, z]) =>
        pan.push(ph('hanging_industrial_lamp', { x, z, y: FLOOR + CEIL, s: 0.72, anchor: false })));
    await Promise.all(pan);
    const warm1 = new THREE.PointLight(0xffc88e, 16, 12, 1.6); warm1.position.set(-9.0, FLOOR + CEIL - 1.0, 0);
    const warm2 = new THREE.PointLight(0xffd3a0, 10, 9, 1.6); warm2.position.set(-13.5, FLOOR + CEIL - 0.9, 0);
    scene.add(warm1, warm2);

    // barista
    world.barista = new THREE.Group();
    world.barista.position.set(-13.4, FLOOR, 0.6);
    world.barista.rotation.y = Math.PI / 2;  // face the door
    scene.add(world.barista);

    // convenience store
    onProgress('Stocking the shop…');
    const sx = FX, sc = 2;  // façade plane and plot centre
    const sf2 = [];
    // ground floor
    [sc + 4.64, sc - 4.64].forEach((z) => sf2.push(kit(Q + 'Trim_Column_Center.gltf', { x: sx, y: FLOOR, z, ry: -R })));
    [sc + 3.28, sc + 1.28, sc - 3.28].forEach((z) => sf2.push(kit(Q + 'Trim_FirstFloor_Window_001.gltf', { x: sx, y: FLOOR, z, ry: -R, seeThrough: true })));
    sf2.push(kit(Q + 'DoorFrame_Wooden.gltf', { x: sx, y: FLOOR, z: sc - 1, ry: -R, sx: 1.115 }));
    for (let z = sc - 4; z <= sc + 4; z += 2) {
        sf2.push(kit(Q + 'Cornice_Trim_Center.gltf', { x: sx, y: FLOOR + 3, z, ry: -R }));
        for (const y of [4, 7]) sf2.push(kit(Q + (Math.abs(z - sc) > 3 ? 'Brick_Plain_3.gltf' : 'Brick_Window_Trim_Single.gltf'), { x: sx, y: FLOOR + y, z, ry: -R }));
        sf2.push(kit(Q + 'Brick_TopTrim.gltf', { x: sx, y: FLOOR + 10, z, ry: -R }));
    }
    await Promise.all(sf2);
    const doorZ = sc - 1;
    addCollider(sx - 0.3, sx + 0.4, sc - 5.2, doorZ - 0.55, false);
    addCollider(sx - 0.3, sx + 0.4, doorZ + 0.55, sc + 5.2, false);
    box(11.1, FLOOR + 13.1, sc, 10.2, 0.2, 10.4, backing, { cast: false });
    // the sign the law requires
    const frTex = canvasTexture(420, 594, (ctx, w, h) => {
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#1b1a17'; ctx.textAlign = 'center';
        ctx.font = 'bold 34px Arial'; ctx.fillText('FACIAL RECOGNITION', w / 2, 90); ctx.fillText('IN OPERATION', w / 2, 132);
        ctx.font = '19px Arial'; ctx.fillStyle = '#333';
        ['This store uses live facial recognition', 'to identify subjects of interest and', 'protect our colleagues and customers.', '', 'Images of people who are not on our', 'watch-list are deleted immediately.', '', 'Lawful basis: legitimate interests.', 'For our privacy policy, ask in store.'].forEach((l, i) => ctx.fillText(l, w / 2, 200 + i * 30));
        ctx.strokeStyle = '#1b1a17'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(w / 2, 500, 40, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(w / 2, 490, 14, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(w / 2, 530, 26, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    }).tex;
    plane(sx - 0.04, FLOOR + 1.75, doorZ + 1.75, 0.42, 0.594, posterMat(frTex), -R);
    // supermarket interior
    const SM = { s: 1.1, x: 10.3, z: 2 };  // model rotated so its front faces the street
    const toWorld = (mx, mz) => [SM.x - SM.s * mz, SM.z + SM.s * mx];
    const market = await place('models/shop/supermarket.glb', { x: SM.x, y: FLOOR, z: SM.z, ry: -R, s: SM.s, anchor: false });
    market.traverse((m) => { if (m.isMesh) { m.material.side = THREE.FrontSide; m.receiveShadow = true; } });
    const vinyl = canvasTexture(256, 256, (ctx, w, h) => {
        for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { ctx.fillStyle = (x + y) % 2 ? '#d9d5cc' : '#c9c4ba'; ctx.fillRect(x * 128, y * 128, 128, 128); }
        ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, 126, 126); ctx.strokeRect(129, 129, 126, 126); ctx.strokeRect(129, 1, 126, 126); ctx.strokeRect(1, 129, 126, 126);
    }).tex;
    vinyl.wrapS = vinyl.wrapT = THREE.RepeatWrapping; vinyl.repeat.set(8, 8);
    const stFloor = new THREE.Mesh(new THREE.PlaneGeometry(9.7, 9.8), new THREE.MeshStandardMaterial({ map: vinyl, roughness: 0.5 }));
    stFloor.rotation.x = -Math.PI / 2; stFloor.position.set(11.05, FLOOR + 0.004, sc); stFloor.receiveShadow = true; root.add(stFloor);
    // walls of the model
    const st = { x0: sx + 0.2, x1: 13.9, z0: SM.z - 4.2, z1: SM.z + 4.2 };
    addCollider(st.x1, st.x1 + 1, -7, 11, true);
    addCollider(6, 17, st.z0 - 0.6, st.z0, true);
    addCollider(6, 17, st.z1, st.z1 + 0.6, true);
    for (const [x0, x1, z0, z1] of MARKET_GRID) {
        const [ax, az] = toWorld(x0, z0), [bx, bz] = toWorld(x1, z1);
        addCollider(Math.min(ax, bx), Math.max(ax, bx), Math.min(az, bz), Math.max(az, bz), false);
    }
    const cool1 = new THREE.PointLight(0xeef2ff, 14, 11, 1.6); cool1.position.set(9.0, FLOOR + 2.9, sc);
    const cool2 = new THREE.PointLight(0xeef2ff, 12, 10, 1.6); cool2.position.set(12.6, FLOOR + 2.9, sc);
    scene.add(cool1, cool2);
    // checkout and cashier
    const [chx, chz] = toWorld(-0.2, -1.95);
    world.checkout = new THREE.Vector3(chx, 0, chz);
    const [cax, caz] = toWorld(-1.4, -2.8);
    world.cashier = new THREE.Group(); world.cashier.position.set(cax, FLOOR, caz); world.cashier.rotation.y = -R;
    world.cashierHome = -R;
    scene.add(world.cashier);
    const sj = [];
    world.storeBounds = st;
    // posters
    const dealTex = canvasTexture(420, 594, (ctx, w, h) => {
        ctx.fillStyle = '#1f5fa8'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
        ctx.font = 'bold 64px Arial'; ctx.fillText('MEAL', w / 2, 150); ctx.fillText('DEAL', w / 2, 220);
        ctx.font = 'bold 40px Arial'; ctx.fillStyle = '#ffd400'; ctx.fillText('£3.50', w / 2, 330);
        ctx.font = '22px Arial'; ctx.fillStyle = '#fff'; ctx.fillText('Clubcard Price', w / 2, 370); ctx.fillText('£4.00 without', w / 2, 400);
        ctx.font = '20px Arial'; ctx.fillText('sandwich · snack · drink', w / 2, 500);
    }).tex;
    plane(sx + 0.12, FLOOR + 1.6, sc + 3.4, 0.6, 0.85, posterMat(dealTex), R);
    sj.push(ph('WetFloorSign_01', { x: 7.4, z: doorZ - 1.3, y: FLOOR, ry: -0.6 }));
    await Promise.all(sj);

    // cash machine
    const ax = -FX + 0.34, az = -21, AS = 0.34;
    await place('models/atm/atm.glb', { x: ax, y: FLOOR, z: az, s: AS, anchor: false });
    addCollider(-FX, ax + 0.42, az - 0.36, az + 0.36, false);
    world.atm = new THREE.Vector3(ax + 1.1, 0, az);
    // the £20 note
    world.atmSlot = new THREE.Vector3(ax + 0.8 * AS - 0.05, FLOOR + 3.22 * AS, az);
    world.atmSlotDir = new THREE.Vector3(1, 0, 0);
    world.atmNote = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.004, 0.14), mat(0x8e66b8, { roughness: 0.8 }));
    world.atmNote.visible = false; world.atmNote.userData.dynamic = true; world.atmNote.position.copy(world.atmSlot); scene.add(world.atmNote);

    // street furniture
    onProgress('Dressing the street…');
    const sf = [];
    function lampPost(x, z) {
        sf.push(ph('street_lamp_01', { x, z, y: FLOOR, s: 1.15, ry: x < 0 ? R : -R }));
        addCollider(x - 0.2, x + 0.2, z - 0.2, z + 0.2, false);
    }
    for (let z = 23; z > -50; z -= 13) { lampPost(-4.9, z); lampPost(4.9, z - 6.5); }

    // a modular street seating run
    const bench = (x, z, ry) => sf.push(ph('modular_street_seating', { x, z, y: FLOOR, ry, filter: (n) => /^(seat|seat_back|legs_single|legs_double|crossbar|suspended_support_01|back_support_[lr]|arm_rest_0[12])$/.test(n) }));
    const bin = (x, z) => {
        sf.push(ph('metal_trash_can', { x, z, y: FLOOR, filter: (n) => !n.includes('rust'), ry: Math.random() * 6 }));
        addCollider(x - 0.3, x + 0.3, z - 0.3, z + 0.3, false);
    };
    // kit planters down the middle
    let seed = 1;
    const soilMat = mat(0x3b2d22, { roughness: 1 });
    for (let z = 22; z > -48; z -= 7) {
        sf.push(kit(Q + 'Sidewalk_Planter.gltf', { x: 0, y: FLOOR, z, ry: R }));
        addCollider(-0.95, 0.95, z - 1.05, z + 1.05, false);
        box(0, FLOOR + 0.4, z, 1.6, 0.04, 1.8, soilMat, { cast: false });
        sf.push(ph('tree_small_02', { x: 0, z, y: FLOOR + 0.41, ry: seed * 1.9, s: 0.9 + (seed % 3) * 0.08, anchor: false }));
        if (seed % 2) { bench(-1.4, z, -R); bench(1.4, z, R); addCollider(-1.75, 1.75, z - 1.3, z + 1.3, false); }
        seed++;
    }
    [[-0.9, 18.4], [0.9, -2.6], [-0.9, -23.6], [0.9, -44.6]].forEach(([x, z]) => bin(x, z));
    // bollards close the street to traffic at each end
    for (let x = -5; x <= 5; x += 1.6) {
        sf.push(kit(Q + 'Prop_Bollard.gltf', { x, z: STREET.south + 0.4, y: FLOOR }));
        sf.push(kit(Q + 'Prop_Bollard.gltf', { x, z: STREET.north - 0.4, y: FLOOR }));
    }
    [[-5.2, -2.1], [-5.2, 2.1]].forEach(([x, z]) => {
        sf.push(ph('potted_plant_01', { x, z, y: FLOOR, ry: z }));
        addCollider(x - 0.55, x + 0.55, z - 0.55, z + 0.55, false);
    });
    await Promise.all(sf);

    // bus shelter at the south end
    const bsx = 4.4, bsz = -49.5;
    const shelterMetal = mat(0x2a3a44, { roughness: 0.4, metalness: 0.4 });
    box(bsx + 0.95, FLOOR + 1.25, bsz, 0.05, 2.3, 3.6, glassMat, { cast: false });
    box(bsx, FLOOR + 2.45, bsz, 2.1, 0.08, 3.8, shelterMetal);
    [[-0.95, -1.8], [-0.95, 1.8], [0.95, -1.8], [0.95, 1.8]].forEach(([dx, dz]) => box(bsx + dx, FLOOR + 1.2, bsz + dz, 0.07, 2.4, 0.07, shelterMetal));
    box(bsx + 0.7, FLOOR + 0.45, bsz, 0.35, 0.05, 2.4, mat(0x6d7b82, { metalness: 0.5 }));
    box(bsx, FLOOR + 1.25, bsz - 1.8, 1.9, 2.3, 0.05, glassMat, { cast: false });
    const busTex = canvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#c4161c'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
        ctx.font = 'bold 150px Arial'; ctx.fillText('44', w / 2, 150); ctx.font = '600 32px Arial'; ctx.fillText('CITY CENTRE', w / 2, 215);
    }).tex;
    cyl(bsx - 1.3, FLOOR + 1.5, bsz + 2.2, 0.04, 0.04, 3, iron, 8);
    plane(bsx - 1.3, FLOOR + 2.85, bsz + 2.23, 0.55, 0.55, posterMat(busTex, 0.15), 0);
    addCollider(bsx - 1.0, bsx + 1.0, bsz - 1.9, bsz + 1.9, false);
    world.busStop = new THREE.Vector3(bsx - 1.2, 0, bsz);

    // digital advertising totems
    function billboard(x, z) {
        box(x, FLOOR + 1.3, z, 1.3, 2.6, 0.22, mat(0x1a1c1d, { roughness: 0.35, metalness: 0.6 }), { collide: true, opaque: false });
        const c = document.createElement('canvas'); c.width = 512; c.height = 800;
        const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 1.75), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
        screen.position.set(x, FLOOR + 1.45, z + 0.115); screen.userData.dynamic = true; scene.add(screen);
        const b = { x, z, canvas: c, tex, draw(ad) {
            const ctx = c.getContext('2d');
            ctx.fillStyle = ad.bg; ctx.fillRect(0, 0, 512, 800);
            ctx.fillStyle = ad.fg; ctx.textAlign = 'center'; ctx.font = 'bold 78px Arial';
            ad.headline.forEach((l, i) => ctx.fillText(l, 256, 230 + i * 90));
            ctx.font = '600 38px Arial'; ad.sub.forEach((l, i) => ctx.fillText(l, 256, 520 + i * 52));
            ctx.font = 'bold 34px Arial'; ctx.fillText(ad.brand, 256, 740);
            tex.needsUpdate = true;
        } };
        world.billboards.push(b);
        return b;
    }
    world.billboardFirst = billboard(4.6, 15);
    world.billboardLast = billboard(4.6, -34);

    // A-board outside the café
    sf.push(ph('standing_chalkboard_01', { x: -4.75, z: 2.7, y: FLOOR, ry: 0.35, s: 0.72 }));
    addCollider(-5.2, -4.3, 2.3, 3.1, false);
    await Promise.all(sf);
    world.cameraModel = await loadModel(PH + 'security_camera_01.glb');

    onProgress('Finishing…');
    mergeStatic(root);
    return world;
}

// merge static meshes
function mergeStatic(root) {
    root.updateMatrixWorld(true);
    const buckets = new Map();
    const done = [];
    const toFloat = (a) => {
        if (!a.isInterleavedBufferAttribute && a.array instanceof Float32Array && !a.normalized) return a;
        const out = new Float32Array(a.count * a.itemSize);
        for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
        return new THREE.BufferAttribute(out, a.itemSize);
    };
    root.traverse((o) => {
        if (!o.isMesh || o.userData.dynamic) return;
        if (!o.visible) { done.push(o); return; }
        let keep = null;
        for (let p = o; p && !keep; p = p.parent) keep = p.userData.keep;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        const src = o.geometry;
        const groups = Array.isArray(o.material) && src.groups.length ? src.groups : [{ start: 0, count: src.index ? src.index.count : src.attributes.position.count, materialIndex: 0 }];
        for (const grp of groups) {
            const m = mats[grp.materialIndex];
            if (!m) continue;
            let g = new THREE.BufferGeometry();
            g.setAttribute('position', toFloat(src.attributes.position));
            if (src.attributes.normal) g.setAttribute('normal', toFloat(src.attributes.normal));
            g.setAttribute('uv', src.attributes.uv ? toFloat(src.attributes.uv) : new THREE.BufferAttribute(new Float32Array(src.attributes.position.count * 2), 2));
            const idx = src.index ? Array.from(src.index.array.slice(grp.start, grp.start + grp.count))
                : Array.from({ length: grp.count }, (_, i) => grp.start + i);
            g.setIndex(idx);
            g = g.clone();
            g.applyMatrix4(o.matrixWorld);
            if (keep) {
                const pos = g.attributes.position, ix = g.index.array, kept = [];
                const ok = (i) => keep(pos.getX(i), pos.getY(i), pos.getZ(i));
                for (let t = 0; t < ix.length; t += 3) if (ok(ix[t]) || ok(ix[t + 1]) || ok(ix[t + 2])) kept.push(ix[t], ix[t + 1], ix[t + 2]);
                if (!kept.length) continue;
                g.setIndex(kept);
            }
            if (!g.attributes.normal) g.computeVertexNormals();
            const key = m.uuid + (o.castShadow ? 'c' : '') + (o.receiveShadow ? 'r' : '');
            if (!buckets.has(key)) buckets.set(key, { m, cast: o.castShadow, recv: o.receiveShadow, geos: [] });
            buckets.get(key).geos.push(g);
        }
        done.push(o);
    });
    done.forEach((o) => o.removeFromParent());
    const empties = [];
    root.traverse((o) => { if (o !== root && !o.isMesh && o.children.length === 0) empties.push(o); });
    empties.forEach((o) => o.removeFromParent());
    for (const b of buckets.values()) {
        const geo = mergeGeometries(b.geos, false);
        if (!geo) continue;
        const mesh = new THREE.Mesh(geo, b.m);
        mesh.castShadow = b.cast; mesh.receiveShadow = b.recv;
        mesh.matrixAutoUpdate = false;
        if (b.m.transparent) mesh.renderOrder = 2;
        root.add(mesh);
    }
}
