// builds the high street: paving, buildings, the café, the store, the cash machine,
// street furniture, the bus shelter and the advert screens
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addCollider } from './collision.js';

// model folders
const CITY_KIT = 'models/Exports/glTF (Godot)/';  // Quaternius Downtown City MegaKit
const POLY_HAVEN = 'models/ph/';
const FURNITURE_KIT = 'models/Models/GLTF format/';  // Kenney Furniture Kit

// sizes (metres)
const FACADE_X = 6;  // shop fronts are at x = -6 and x = 6
const FLOOR = 0.12;  // paving height
const CEILING = 2.9;  // café ceiling height
const KIT_SCALE = 1.8;  // Kenney models are small, so scale them up
const TURN = Math.PI / 2;  // models face +z, this turns them to face +x

export const STREET = { north: 30.6, south: -52.6 };

// colours for the café furniture, by material name
const CAFE_COLOURS = {
    wood: 0x6e4a2e, woodDark: 0x40291a,
    metal: 0x2b2f30, metalMedium: 0x3a3f40, metalDark: 0x23272a, metalLight: 0xd9d6cf,
    carpetBlue: 0x3f5b52, carpet: 0x8a4a3a, carpetWhite: 0xe8e4dc,
    plant: 0x3f6e3a, _defaultMat: 0xcfcac0
};

// supermarket shelves and fridges, in the model's own coordinates [x0, x1, z0, z1]
const SHELF_BOXES = [
    [3.8, 4, -3.7, -3.5], [3.8, 4, -3.3, 3.1],
    [-2.6, -1.6, -3.1, -2.5], [-1.2, 0, -3.1, -2.5], [0.4, 1.4, -3.1, -2.5], [1.8, 3, -3.1, -2.5],
    [-2.2, -1.8, -2.5, -2.3], [-0.6, -0.2, -2.5, -2.3], [0.8, 1.2, -2.5, -2.3], [2.4, 2.8, -2.5, -2.3],
    [-2.8, -2.4, -1.7, 1.7], [-1, -0.6, -1.7, 1.7], [0.6, 1, -1.7, 1.7], [2.4, 2.8, -1.7, 1.7],
    [-3, -2.8, -1.5, 1.5], [-2.4, -2.2, -1.5, 1.5], [-1.2, -1, -1.5, 1.5], [-0.6, -0.4, -1.5, 1.5],
    [0.4, 0.6, -1.5, 1.5], [1, 1.2, -1.5, 1.5], [2.2, 2.4, -1.5, 1.5], [2.8, 3, -1.5, 1.5]
];

// how wide each building model is along the street
const BUILDING_WIDTHS = {
    Building_Small_1: [-7.23, 5.23],
    Building_Medium_2_001: [-7.53, 7.53],
    Building_Large_2: [-9.32, 11.32]
};

// draw on a canvas and use it as a texture (for signs, menus and posters)
export function canvasTexture(width, height, draw) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    draw(canvas.getContext('2d'), width, height);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return { tex, canvas };
}

// reuse materials with the same settings
const materialCache = {};
export function mat(color, options = {}) {
    const key = color + JSON.stringify(options);
    if (!materialCache[key]) {
        materialCache[key] = new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...options });
    }
    return materialCache[key];
}

export async function buildWorld(scene, onProgress = () => {}) {
    const world = { billboards: [] };
    // everything that never moves goes in here and is merged into a few meshes at the end
    const root = new THREE.Group();
    scene.add(root);

    // ---------- loading ----------

    const manager = new THREE.LoadingManager();
    manager.onProgress = (url, loaded, total) => onProgress(null, loaded / total);
    const loader = new GLTFLoader(manager);
    const textureLoader = new THREE.TextureLoader(manager);
    const modelCache = new Map();

    const interiorPaint = new THREE.MeshStandardMaterial({ color: 0xe4dccb, roughness: 0.95 });
    const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0xdfeef3, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0,
        depthWrite: false, side: THREE.DoubleSide
    });

    // load a model once and fix up its materials
    function loadModel(url) {
        if (!modelCache.has(url)) {
            const promise = new Promise((resolve, reject) => {
                loader.load(encodeURI(url), (gltf) => {
                    gltf.scene.traverse((child) => {
                        if (!child.isMesh) return;
                        child.castShadow = true;
                        child.receiveShadow = true;
                        const materials = Array.isArray(child.material) ? child.material : [child.material];
                        materials.forEach((m, i) => {
                            m.vertexColors = false;
                            // sharper textures when seen at an angle (three.js caps this to what the graphics card allows)
                            for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
                                if (m[key]) m[key].anisotropy = 8;
                            }
                            // leaves are cut out instead of blended, which is faster and gives crisper edges
                            if (m.transparent && m.map && m.name.includes('leaves')) {
                                m.transparent = false;
                                m.alphaTest = 0.5;
                                m.depthWrite = true;
                            }
                            // "transmission" glass makes three.js draw the whole scene twice,
                            // so the bottles and lamp glass use plain see-through glass instead
                            if (m.transmission > 0) {
                                m.transmission = 0;
                                m.transparent = true;
                                m.opacity = 0.45;
                                m.depthWrite = false;
                            }
                            // recolour the Kenney furniture
                            if (url.startsWith(FURNITURE_KIT) && CAFE_COLOURS[m.name] !== undefined) {
                                m.color.setHex(CAFE_COLOURS[m.name]);
                                m.roughness = 0.7;
                            }
                            // swap the kit's glass for our own see-through glass
                            if (m.name === 'MI_Glass') {
                                if (Array.isArray(child.material)) {
                                    child.material[i] = glassMat;
                                } else {
                                    child.material = glassMat;
                                }
                            }
                        });
                    });
                    resolve(gltf.scene);
                }, undefined, reject);
            });
            modelCache.set(url, promise);
        }
        return modelCache.get(url);
    }

    function loadTexture(url, repeatX = 1, repeatY = 1, isColour = true) {
        const tex = textureLoader.load(encodeURI(url));
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        if (isColour) tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        return tex;
    }

    // ---------- placing things ----------

    // place a model with its base on the ground and centred on (x, z)
    async function place(url, { x = 0, y = 0, z = 0, ry = 0, s = KIT_SCALE, parent = root, dynamic = false, anchor = true, palette = null, filter = null } = {}) {
        const model = (await loadModel(url)).clone(true);

        // filter: only keep the parts whose names pass the test
        if (filter) {
            const remove = [];
            model.traverse((child) => {
                if (child.isMesh && !filter(child.name)) remove.push(child);
            });
            remove.forEach((child) => child.removeFromParent());
        }

        // palette: recolour by material name
        if (palette) {
            model.traverse((child) => {
                if (!child.isMesh) return;
                const key = child.material.name + '|store';
                if (!materialCache[key]) {
                    materialCache[key] = child.material.clone();
                    if (palette[child.material.name] !== undefined) {
                        materialCache[key].color.setHex(palette[child.material.name]);
                    }
                }
                child.material = materialCache[key];
            });
        }

        // anchor: move the model so its bottom middle is at the origin
        const bounds = new THREE.Box3().setFromObject(model);
        const centre = bounds.getCenter(new THREE.Vector3());
        if (anchor) {
            model.position.set(-centre.x, -bounds.min.y, -centre.z);
        }

        const holder = new THREE.Group();
        holder.add(model);
        holder.scale.setScalar(s);
        holder.rotation.y = ry;
        holder.position.set(x, y, z);
        // dynamic: don't merge it (for things that move or change)
        if (dynamic) {
            holder.traverse((child) => {
                child.userData.dynamic = true;
            });
        }
        parent.add(holder);
        return holder;
    }

    // Poly Haven models are already the right size
    function polyHaven(name, options = {}) {
        return place(POLY_HAVEN + name + '.glb', { s: 1, ...options });
    }

    // place a city kit piece as it is (no centring)
    async function kitPiece(url, { x = 0, y = 0, z = 0, ry = 0, s = 1, sx = 1, seeThrough = false } = {}) {
        const piece = (await loadModel(url)).clone(true);
        // see-through windows: swap the painted-on interior for glass
        if (seeThrough) {
            piece.traverse((child) => {
                if (!child.isMesh) return;
                if (child.material.name === 'MI_FakeInterior') child.material = glassMat;
                if (child.material.name === 'MI_InteriorWall') child.material = interiorPaint;
            });
        }
        piece.scale.set(s * sx, s, s);
        piece.rotation.y = ry;
        piece.position.set(x, y, z);
        root.add(piece);
        return piece;
    }

    function box(x, y, z, width, height, depth, material, options = {}) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
        mesh.position.set(x, y, z);
        mesh.castShadow = options.cast !== false;
        mesh.receiveShadow = true;
        (options.parent || root).add(mesh);
        if (options.collide) {
            addCollider(x - width / 2, x + width / 2, z - depth / 2, z + depth / 2, options.opaque !== false);
        }
        return mesh;
    }

    function cylinder(x, y, z, radiusTop, radiusBottom, height, material, segments = 12, parent = root) {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments), material);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
    }

    function plane(x, y, z, width, height, material, rotY = 0, parent = root) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
        mesh.position.set(x, y, z);
        mesh.rotation.y = rotY;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
    }

    // material for a sign or poster, glow makes it light up a bit
    function posterMat(tex, glow = 0) {
        return new THREE.MeshStandardMaterial({
            map: tex,
            emissiveMap: glow ? tex : null,
            emissive: glow ? 0xffffff : 0x000000,
            emissiveIntensity: glow,
            roughness: 0.7
        });
    }

    const iron = mat(0x1d2422, { roughness: 0.55, metalness: 0.4 });
    const darkBacking = mat(0x15130f, { roughness: 1 });  // hides gaps behind buildings

    // ---------- ground ----------

    onProgress('Laying the paving…');
    const paving = new THREE.MeshStandardMaterial({
        map: loadTexture(CITY_KIT + 'T_Concrete_BaseColor.png', 4, 30),
        normalMap: loadTexture(CITY_KIT + 'T_Concrete_Normal.png', 4, 30, false),
        color: 0xd9d4ca,
        roughness: 0.92
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(12.6, 90), paving);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, FLOOR, -11);
    ground.receiveShadow = true;
    root.add(ground);

    // drain down the middle and kerb strips along the shop fronts
    box(0, FLOOR + 0.003, -11, 0.45, 0.01, 90, mat(0x6f6b65), { cast: false });
    for (const x of [-FACADE_X + 0.25, FACADE_X - 0.25]) {
        box(x, FLOOR + 0.003, -11, 0.5, 0.01, 90, mat(0x8d877e), { cast: false });
    }

    // a road across each end of the street, with a zebra crossing
    const asphalt = new THREE.MeshStandardMaterial({
        map: loadTexture(CITY_KIT + 'T_Concrete_Asphalt_BaseColor.png', 8, 2),
        color: 0x8a8a8a,
        roughness: 0.95
    });
    for (const z of [-57, 34]) {
        const road = new THREE.Mesh(new THREE.PlaneGeometry(70, 8.4), asphalt);
        road.rotation.x = -Math.PI / 2;
        road.position.set(0, 0.02, z);
        road.receiveShadow = true;
        root.add(road);

        const kerbZ = z > 0 ? z - 4.2 : z + 4.2;
        box(0, 0.07, kerbZ, 70, 0.14, 0.3, mat(0xc7c2b8), { cast: false });
        // zebra stripes
        for (let i = -4; i <= 4; i++) {
            box(i * 1.1, 0.03, z, 0.55, 0.01, 3.2, mat(0xf0efe9), { cast: false });
        }
        // dashed centre line
        for (let x = -30; x < 30; x += 4) {
            box(x, 0.03, z, 2, 0.01, 0.14, mat(0xf0efe9), { cast: false });
        }
    }
    // ground under everything
    box(0, -0.3, -11, 160, 0.4, 160, mat(0x6d6a64), { cast: false });

    // ---------- buildings ----------

    onProgress('Raising the buildings…');

    // a building along one side of the street, stretched to fill zStart to zEnd
    async function sideBuilding(name, side, zStart, zEnd) {
        const [minX, maxX] = BUILDING_WIDTHS[name];
        const building = (await loadModel(CITY_KIT + name + '.gltf')).clone(true);
        const scale = (zStart - zEnd) / (maxX - minX);
        building.scale.setScalar(scale);
        if (side < 0) {
            building.rotation.y = Math.PI / 2;
            building.position.set(-FACADE_X - 0.02, 0, zStart + minX * scale);
        } else {
            building.rotation.y = -Math.PI / 2;
            building.position.set(FACADE_X + 0.02, 0, zEnd - minX * scale);
        }
        // only keep the parts you can see from the street (saves a lot of triangles)
        building.userData.keep = (x, y, z) => Math.abs(x) < FACADE_X + 4 || z < STREET.south + 3 || z > STREET.north - 3;
        root.add(building);

        if (side < 0) {
            addCollider(-FACADE_X - 14, -FACADE_X, zEnd, zStart, true);
        } else {
            addCollider(FACADE_X, FACADE_X + 14, zEnd, zStart, true);
        }
    }

    // a building across the end of the street
    async function endBuilding(name, x, z, facing) {
        const [minX, maxX] = BUILDING_WIDTHS[name];
        const building = (await loadModel(CITY_KIT + name + '.gltf')).clone(true);
        building.rotation.y = facing > 0 ? 0 : Math.PI;
        building.position.set(x - facing * (minX + maxX) / 2, 0, z);
        root.add(building);
    }

    // [model, from z, to z], gaps are left for the café and the store
    const leftSide = [
        ['Building_Large_2', 30, 16], ['Building_Medium_2_001', 16, 6],
        ['Building_Medium_2_001', -6, -17], ['Building_Large_2', -17, -31],
        ['Building_Small_1', -31, -40], ['Building_Large_2', -40, -52.6]
    ];
    const rightSide = [
        ['Building_Small_1', 30, 21], ['Building_Large_2', 21, 7],
        ['Building_Large_2', -3, -18], ['Building_Small_1', -18, -27], ['Building_Large_2', -27, -40],
        ['Building_Medium_2_001', -40, -52.6]
    ];
    const buildingJobs = [];
    for (const [name, from, to] of leftSide) buildingJobs.push(sideBuilding(name, -1, from, to));
    for (const [name, from, to] of rightSide) buildingJobs.push(sideBuilding(name, 1, from, to));
    buildingJobs.push(endBuilding('Building_Large_2', -11, -61.5, 1));
    buildingJobs.push(endBuilding('Building_Medium_2_001', 9, -61.5, 1));
    buildingJobs.push(endBuilding('Building_Medium_2_001', -9, 38.5, -1));
    buildingJobs.push(endBuilding('Building_Large_2', 11, 38.5, -1));
    await Promise.all(buildingJobs);

    // dark walls behind the shop windows so you can't see through
    box(FACADE_X + 2.2, 2.5, -28, 0.2, 5, 50, darkBacking, { cast: false });
    box(FACADE_X + 2.2, 2.5, 19, 0.2, 5, 24, darkBacking, { cast: false });
    box(-FACADE_X - 2.2, 2.5, 18.3, 0.2, 5, 24.6, darkBacking, { cast: false });
    box(-FACADE_X - 2.2, 2.5, -29.5, 0.2, 5, 46.4, darkBacking, { cast: false });
    // invisible walls at each end of the street
    addCollider(-20, 20, STREET.south - 1, STREET.south, true);
    addCollider(-20, 20, STREET.north, STREET.north + 1, true);

    // ---------- café front ----------

    onProgress('Building the café…');
    const cafeX = -FACADE_X;
    const cafeFront = [];
    // columns, windows and the door
    for (const z of [-5.64, 5.64]) {
        cafeFront.push(kitPiece(CITY_KIT + 'Trim_Column_Center.gltf', { x: cafeX, y: FLOOR, z, ry: TURN }));
    }
    for (const z of [-4.28, -2.28, 2.28, 4.28]) {
        cafeFront.push(kitPiece(CITY_KIT + 'Trim_FirstFloor_Window_001.gltf', { x: cafeX, y: FLOOR, z, ry: TURN, seeThrough: true }));
    }
    cafeFront.push(kitPiece(CITY_KIT + 'DoorFrame_Wooden.gltf', { x: cafeX, y: FLOOR, z: 0, ry: TURN, sx: 1.115 }));
    // upper floors
    for (let z = -5; z <= 5; z += 2) {
        cafeFront.push(kitPiece(CITY_KIT + 'Cornice_Trim_Center.gltf', { x: cafeX, y: FLOOR + 3, z, ry: TURN }));
        const wall = Math.abs(z) > 4 ? 'Brick_Plain_3.gltf' : 'Brick_Window_Trim.gltf';
        for (const y of [4, 7]) {
            cafeFront.push(kitPiece(CITY_KIT + wall, { x: cafeX, y: FLOOR + y, z, ry: TURN }));
        }
        cafeFront.push(kitPiece(CITY_KIT + 'Brick_TopTrim.gltf', { x: cafeX, y: FLOOR + 10, z, ry: TURN }));
    }
    await Promise.all(cafeFront);

    // café front wall, with a gap for the door
    addCollider(cafeX - 0.4, cafeX + 0.3, -6.3, -0.55, false);
    addCollider(cafeX - 0.4, cafeX + 0.3, 0.55, 6.3, false);
    // roof
    box(-11.1, FLOOR + 13.1, 0, 10.2, 0.2, 12.6, darkBacking, { cast: false });

    // OPEN sign in the window
    const openTex = canvasTexture(256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#111';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ff5a6e';
        ctx.font = 'bold 72px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('OPEN', w / 2, h / 2);
    }).tex;
    plane(cafeX + 0.06, FLOOR + 2.25, 3.6, 0.6, 0.3, posterMat(openTex, 0.9), TURN);

    // ---------- café inside ----------

    const room = { x0: -15.9, x1: -6.2, z0: -5.9, z1: 5.9 };
    const featureWall = mat(0x2f4a41, { roughness: 0.92 });  // green wall behind the counter

    // wooden floorboards drawn on a canvas
    const floorTex = canvasTexture(512, 512, (ctx, w, h) => {
        ctx.fillStyle = '#9c7a58';
        ctx.fillRect(0, 0, w, h);
        for (let row = 0; row < 8; row++) {
            for (let col = -1; col < 4; col++) {
                const offset = (row % 2) * 85;  // stagger every other row
                const shade = 0.86 + ((col * 37 + row * 53) % 17) / 100;  // slightly different shade per board
                ctx.fillStyle = `rgb(${Math.floor(160 * shade)},${Math.floor(124 * shade)},${Math.floor(88 * shade)})`;
                ctx.fillRect(col * 170 + offset + 1, row * 64 + 1, 168, 62);
            }
        }
    }).tex;
    floorTex.wrapS = THREE.RepeatWrapping;
    floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(2.5, 3);
    const cafeFloor = new THREE.Mesh(new THREE.PlaneGeometry(9.7, 11.8), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.65 }));
    cafeFloor.rotation.x = -Math.PI / 2;
    cafeFloor.position.set(-11.05, FLOOR + 0.004, 0);
    cafeFloor.receiveShadow = true;
    root.add(cafeFloor);

    // walls and ceiling
    plane(room.x0, FLOOR + CEILING / 2, 0, 11.8, CEILING, featureWall, TURN);
    plane(-11.05, FLOOR + CEILING / 2, room.z0, 9.7, CEILING, interiorPaint, 0);
    plane(-11.05, FLOOR + CEILING / 2, room.z1, 9.7, CEILING, interiorPaint, Math.PI);
    const ceilingMesh = new THREE.Mesh(new THREE.PlaneGeometry(9.7, 11.8), mat(0xf1ece3, { roughness: 1 }));
    ceilingMesh.rotation.x = Math.PI / 2;
    ceilingMesh.position.set(-11.05, FLOOR + CEILING, 0);
    root.add(ceilingMesh);
    addCollider(room.x0 - 0.5, room.x0, -7, 7, true);
    addCollider(-17, -6, room.z0 - 0.5, room.z0, true);
    addCollider(-17, -6, room.z1, room.z1 + 0.5, true);

    const cafeProps = [];

    // wood panelling along the side walls
    for (let x = room.x0 + 0.45; x < room.x1 - 0.2; x += 0.9) {
        cafeProps.push(place(FURNITURE_KIT + 'paneling.glb', { x, y: FLOOR, z: room.z0 + 0.03, ry: 0 }));
        cafeProps.push(place(FURNITURE_KIT + 'paneling.glb', { x, y: FLOOR, z: room.z1 - 0.03, ry: Math.PI }));
    }

    // counter made from bar pieces in a row
    const counterX = -12.2;
    const counterLength = 7;
    const barDepth = 0.21 * KIT_SCALE;
    const barWidth = 0.43 * KIT_SCALE;
    const barCount = Math.round(counterLength / barWidth);
    for (let i = 0; i < barCount; i++) {
        const z = -counterLength / 2 + barWidth / 2 + i * barWidth;
        cafeProps.push(place(FURNITURE_KIT + 'kitchenBar.glb', { x: counterX, y: FLOOR, z, ry: TURN }));
    }
    cafeProps.push(place(FURNITURE_KIT + 'kitchenBarEnd.glb', { x: counterX, y: FLOOR, z: -counterLength / 2 - 0.09, ry: TURN }));
    cafeProps.push(place(FURNITURE_KIT + 'kitchenBarEnd.glb', { x: counterX, y: FLOOR, z: counterLength / 2 + 0.09, ry: TURN }));
    const counterTop = FLOOR + 0.42 * KIT_SCALE;
    // worktop
    box(counterX - 0.05, counterTop + 0.015, 0, barDepth + 0.1, 0.03, counterLength + 0.2, mat(0x2a2522, { roughness: 0.35 }));
    addCollider(counterX - 0.5, counterX + 0.35, -counterLength / 2 - 0.2, counterLength / 2 + 0.2, false);

    // till and card machine
    cafeProps.push(polyHaven('CashRegister_01', { x: counterX - 0.04, y: counterTop + 0.03, z: 1.15, ry: -TURN, s: 0.72 }));
    box(counterX + 0.1, counterTop + 0.05, 0.45, 0.08, 0.05, 0.14, mat(0x111214, { roughness: 0.4 }));
    box(counterX + 0.1, counterTop + 0.08, 0.45, 0.06, 0.004, 0.08, mat(0x1b2e38, { emissive: 0x3a7a90, emissiveIntensity: 0.9 }), { cast: false });
    world.till = new THREE.Vector3(counterX + 1.0, 0, 0.8);

    // glass cake case with croissants and cakes
    const caseZ = -1.6;
    box(counterX - 0.02, counterTop + 0.24, caseZ, 0.46, 0.44, 1.6, glassMat, { cast: false });
    box(counterX - 0.02, counterTop + 0.47, caseZ, 0.5, 0.025, 1.64, mat(0x2a2522));
    box(counterX - 0.02, counterTop + 0.24, caseZ, 0.44, 0.012, 1.56, mat(0xf3eee4), { cast: false });
    const food = [
        ['croissant', -2.3, 0.05], ['croissant', -2.05, 0.05], ['carrot_cake', -1.65, 0.05], ['strawberry_chocolate_cake', -1.2, 0.05],
        ['croissant', -2.25, 0.27], ['croissant', -2.0, 0.27], ['croissant', -1.75, 0.27], ['carrot_cake', -1.3, 0.27]
    ];
    food.forEach(([name, z, shelfHeight], i) => {
        cafeProps.push(polyHaven(name, { x: counterX - 0.02, y: counterTop + shelfHeight, z, ry: i * 0.7 }));
    });
    cafeProps.push(place(FURNITURE_KIT + 'kitchenCoffeeMachine.glb', { x: counterX - 0.05, y: counterTop + 0.03, z: 2.1, ry: TURN, s: 1.5 }));

    // cupboards along the back wall
    const backX = room.x0 + 0.45 * KIT_SCALE / 2;
    const cupboards = ['kitchenCabinet', 'kitchenCabinetDrawer', 'kitchenCabinet', 'kitchenSink', 'kitchenCabinet', 'kitchenCabinetDrawer', 'kitchenCabinet', 'kitchenCabinet'];
    cupboards.forEach((name, i) => {
        cafeProps.push(place(FURNITURE_KIT + name + '.glb', { x: backX, y: FLOOR, z: -3.2 + i * 0.774, ry: TURN }));
    });
    cafeProps.push(place(FURNITURE_KIT + 'kitchenFridgeBuiltIn.glb', { x: backX, y: FLOOR, z: -4.3, ry: TURN }));
    for (const z of [-2.8, -2.0, -0.4, 0.4, 1.2]) {
        cafeProps.push(place(FURNITURE_KIT + 'kitchenCabinetUpper.glb', { x: room.x0 + 0.21 * KIT_SCALE / 2, y: FLOOR + 1.45, z, ry: TURN }));
    }
    addCollider(room.x0, room.x0 + 0.9, -6, 6, false);

    // chalkboard menu (the prices match the till)
    const menuTex = canvasTexture(1024, 640, (ctx, w, h) => {
        ctx.fillStyle = '#1f2321';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#7a5a3c';
        ctx.lineWidth = 18;
        ctx.strokeRect(9, 9, w - 18, h - 18);

        ctx.fillStyle = '#efe8d8';
        ctx.textAlign = 'center';
        ctx.font = 'italic 54px Georgia';
        ctx.fillText('coffee', w / 2, 96);
        ctx.strokeStyle = '#efe8d8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(380, 118);
        ctx.lineTo(644, 118);
        ctx.stroke();

        ctx.font = '42px Georgia';
        const items = [['Flat white', '3.40'], ['Oat latte', '4.20'], ['Filter', '2.20'], ['Americano', '2.80'], ['Banana bread', '2.80']];
        items.forEach(([name, price], i) => {
            ctx.textAlign = 'left';
            ctx.fillText(name, 110, 190 + i * 70);
            ctx.textAlign = 'right';
            ctx.fillText('£' + price, w - 110, 190 + i * 70);
        });

        ctx.fillStyle = '#a9d7c3';
        ctx.font = 'italic 32px Georgia';
        ctx.textAlign = 'center';
        ctx.fillText('10% off when you pay with the app', w / 2, h - 50);
    }).tex;
    plane(room.x0 + 0.02, FLOOR + 2.28, 3.4, 1.9, 1.2, posterMat(menuTex, 0.12), TURN);

    // shelf with bottles and plants under the menu
    cafeProps.push(polyHaven('wooden_display_shelves_01', { x: room.x0 + 0.21, y: FLOOR, z: 3.3 }));
    cafeProps.push(polyHaven('wine_bottles_01', { x: room.x0 + 0.21, y: FLOOR + 0.395, z: 3.3, ry: TURN }));
    cafeProps.push(polyHaven('potted_plant_04', { x: room.x0 + 0.21, y: FLOOR + 0.795, z: 3.05 }));
    cafeProps.push(polyHaven('potted_plant_04', { x: room.x0 + 0.21, y: FLOOR + 1.175, z: 3.55, ry: 1 }));

    // QR code for the café app (just a pattern, it doesn't scan)
    const qrTex = canvasTexture(128, 128, (ctx, w, h) => {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#000';
        for (let i = 0; i < 12; i++) {
            for (let j = 0; j < 12; j++) {
                if ((i * 7 + j * 13 + i * j) % 3 === 0) ctx.fillRect(8 + i * 9, 8 + j * 9, 9, 9);
            }
        }
        // the three corner squares
        for (const [x, y] of [[8, 8], [83, 8], [8, 83]]) {
            ctx.fillRect(x, y, 36, 36);
            ctx.fillStyle = '#fff';
            ctx.fillRect(x + 6, y + 6, 24, 24);
            ctx.fillStyle = '#000';
            ctx.fillRect(x + 12, y + 12, 12, 12);
        }
    }).tex;
    const qr = plane(counterX + 0.2, counterTop + 0.16, 0.75, 0.2, 0.2, new THREE.MeshBasicMaterial({ map: qrTex }), TURN);
    qr.rotation.x = -0.5;

    // free Wi-Fi sign
    const wifiTex = canvasTexture(512, 700, (ctx, w, h) => {
        ctx.fillStyle = '#efe8d8';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#1f2321';
        ctx.textAlign = 'center';
        ctx.font = 'bold 110px Georgia';
        ctx.fillText('FREE', w / 2, 150);
        ctx.fillText('WI-FI', w / 2, 270);
        ctx.font = '34px Arial';
        ctx.fillText('Join "CAFE-FREE-WIFI"', w / 2, 380);
        ctx.font = 'italic 28px Arial';
        ctx.fillText('Just accept the terms & enjoy!', w / 2, 440);
        // wifi symbol
        ctx.lineWidth = 14;
        ctx.strokeStyle = '#1f2321';
        for (let r = 1; r <= 3; r++) {
            ctx.beginPath();
            ctx.arc(w / 2, 600, r * 45, Math.PI * 1.2, Math.PI * 1.8);
            ctx.stroke();
        }
    }).tex;
    box(-8.3, FLOOR + 1.75, room.z1 - 0.02, 0.74, 1.02, 0.03, mat(0x2a2522), { cast: false });
    plane(-8.3, FLOOR + 1.75, room.z1 - 0.045, 0.66, 0.92, posterMat(wifiTex), Math.PI);
    world.wifi = new THREE.Vector3(-8.3, 0, 5.2);

    // tables and stools
    function roundTable(x, z, angle = 0) {
        cafeProps.push(polyHaven('round_wooden_table_01', { x, z, y: FLOOR, s: 0.74 }));
        cafeProps.push(polyHaven('metal_stool_02', { x: x + Math.cos(angle) * 0.72, z: z + Math.sin(angle) * 0.72, y: FLOOR, ry: angle }));
        cafeProps.push(polyHaven('metal_stool_02', { x: x - Math.cos(angle) * 0.72, z: z - Math.sin(angle) * 0.72, y: FLOOR, ry: angle + 1 }));
        addCollider(x - 1.0, x + 1.0, z - 1.0, z + 1.0, false);
    }
    roundTable(-9.0, -3.6, 0.3);
    roundTable(-9.2, 3.2, -0.2);

    // sofa corner in the front window
    cafeProps.push(polyHaven('sofa_02', { x: -7.6, z: -5.35, y: FLOOR }));
    cafeProps.push(polyHaven('mid_century_lounge_chair', { x: -7.3, z: -3.0, y: FLOOR, ry: Math.PI + 0.5 }));
    cafeProps.push(polyHaven('potted_plant_01', { x: -6.55, z: -5.4, y: FLOOR }));
    addCollider(-7.9, -6.3, -5.7, -2.1, false);

    // window bar with stools
    box(-6.75, FLOOR + 1.02, 3.3, 0.36, 0.04, 4.8, mat(0x2a2522, { roughness: 0.35 }));
    [1.7, 2.8, 3.9, 5.0].forEach((z, i) => {
        cafeProps.push(polyHaven('metal_stool_02', { x: -7.15, z, y: FLOOR, ry: i, s: 1.55 }));
    });
    addCollider(-7.6, -6.3, 1.0, 5.7, false);

    // more plants
    cafeProps.push(polyHaven('potted_plant_01', { x: -15.3, z: -5.3, y: FLOOR }));
    cafeProps.push(polyHaven('potted_plant_01', { x: -6.9, z: 5.45, y: FLOOR, ry: 2 }));

    // hanging lights over the counter and tables
    const lampSpots = [[-11.8, -2.4], [-11.8, 0], [-11.8, 2.4], [-9.0, -3.6], [-9.2, 3.2]];
    for (const [x, z] of lampSpots) {
        cafeProps.push(polyHaven('hanging_industrial_lamp', { x, z, y: FLOOR + CEILING, s: 0.72, anchor: false }));
    }
    await Promise.all(cafeProps);

    // warm lighting inside
    const warmLight1 = new THREE.PointLight(0xffc88e, 16, 12, 1.6);
    warmLight1.position.set(-9.0, FLOOR + CEILING - 1.0, 0);
    const warmLight2 = new THREE.PointLight(0xffd3a0, 10, 9, 1.6);
    warmLight2.position.set(-13.5, FLOOR + CEILING - 0.9, 0);
    scene.add(warmLight1, warmLight2);

    // where the barista stands (people.js adds the character)
    world.barista = new THREE.Group();
    world.barista.position.set(-13.4, FLOOR, 0.6);
    world.barista.rotation.y = Math.PI / 2;  // face the door
    scene.add(world.barista);

    // ---------- convenience store front ----------

    onProgress('Stocking the shop…');
    const storeX = FACADE_X;
    const storeZ = 2;  // middle of the shop front
    const storeFront = [];
    for (const z of [storeZ + 4.64, storeZ - 4.64]) {
        storeFront.push(kitPiece(CITY_KIT + 'Trim_Column_Center.gltf', { x: storeX, y: FLOOR, z, ry: -TURN }));
    }
    for (const z of [storeZ + 3.28, storeZ + 1.28, storeZ - 3.28]) {
        storeFront.push(kitPiece(CITY_KIT + 'Trim_FirstFloor_Window_001.gltf', { x: storeX, y: FLOOR, z, ry: -TURN, seeThrough: true }));
    }
    storeFront.push(kitPiece(CITY_KIT + 'DoorFrame_Wooden.gltf', { x: storeX, y: FLOOR, z: storeZ - 1, ry: -TURN, sx: 1.115 }));
    for (let z = storeZ - 4; z <= storeZ + 4; z += 2) {
        storeFront.push(kitPiece(CITY_KIT + 'Cornice_Trim_Center.gltf', { x: storeX, y: FLOOR + 3, z, ry: -TURN }));
        const wall = Math.abs(z - storeZ) > 3 ? 'Brick_Plain_3.gltf' : 'Brick_Window_Trim_Single.gltf';
        for (const y of [4, 7]) {
            storeFront.push(kitPiece(CITY_KIT + wall, { x: storeX, y: FLOOR + y, z, ry: -TURN }));
        }
        storeFront.push(kitPiece(CITY_KIT + 'Brick_TopTrim.gltf', { x: storeX, y: FLOOR + 10, z, ry: -TURN }));
    }
    await Promise.all(storeFront);

    const doorZ = storeZ - 1;
    addCollider(storeX - 0.3, storeX + 0.4, storeZ - 5.2, doorZ - 0.55, false);
    addCollider(storeX - 0.3, storeX + 0.4, doorZ + 0.55, storeZ + 5.2, false);
    box(11.1, FLOOR + 13.1, storeZ, 10.2, 0.2, 10.4, darkBacking, { cast: false });

    // the facial recognition warning sign by the door
    const faceSignTex = canvasTexture(420, 594, (ctx, w, h) => {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#1b1a17';
        ctx.textAlign = 'center';
        ctx.font = 'bold 34px Arial';
        ctx.fillText('FACIAL RECOGNITION', w / 2, 90);
        ctx.fillText('IN OPERATION', w / 2, 132);

        ctx.font = '19px Arial';
        ctx.fillStyle = '#333';
        const lines = [
            'This store uses live facial recognition',
            'to identify subjects of interest and',
            'protect our colleagues and customers.',
            '',
            'Images of people who are not on our',
            'watch-list are deleted immediately.',
            '',
            'Lawful basis: legitimate interests.',
            'For our privacy policy, ask in store.'
        ];
        lines.forEach((line, i) => ctx.fillText(line, w / 2, 200 + i * 30));

        // simple face icon
        ctx.strokeStyle = '#1b1a17';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(w / 2, 500, 40, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(w / 2, 490, 14, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(w / 2, 530, 26, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
    }).tex;
    plane(storeX - 0.04, FLOOR + 1.75, doorZ + 1.75, 0.42, 0.594, posterMat(faceSignTex), -TURN);

    // ---------- convenience store inside ----------

    // the supermarket model is turned so its front faces the street
    const market = { scale: 1.1, x: 10.3, z: 2 };
    // convert a point in the model to a point in the world
    function marketToWorld(modelX, modelZ) {
        return [market.x - market.scale * modelZ, market.z + market.scale * modelX];
    }
    const marketModel = await place('models/shop/supermarket.glb', { x: market.x, y: FLOOR, z: market.z, ry: -TURN, s: market.scale, anchor: false });
    marketModel.traverse((child) => {
        if (child.isMesh) {
            child.material.side = THREE.FrontSide;
            child.receiveShadow = true;
        }
    });

    // checked vinyl floor
    const vinylTex = canvasTexture(256, 256, (ctx, w, h) => {
        for (let y = 0; y < 2; y++) {
            for (let x = 0; x < 2; x++) {
                ctx.fillStyle = (x + y) % 2 ? '#d9d5cc' : '#c9c4ba';
                ctx.fillRect(x * 128, y * 128, 128, 128);
            }
        }
        ctx.strokeStyle = 'rgba(0,0,0,0.12)';
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, 126, 126);
        ctx.strokeRect(129, 129, 126, 126);
        ctx.strokeRect(129, 1, 126, 126);
        ctx.strokeRect(1, 129, 126, 126);
    }).tex;
    vinylTex.wrapS = THREE.RepeatWrapping;
    vinylTex.wrapT = THREE.RepeatWrapping;
    vinylTex.repeat.set(8, 8);
    const storeFloor = new THREE.Mesh(new THREE.PlaneGeometry(9.7, 9.8), new THREE.MeshStandardMaterial({ map: vinylTex, roughness: 0.5 }));
    storeFloor.rotation.x = -Math.PI / 2;
    storeFloor.position.set(11.05, FLOOR + 0.004, storeZ);
    storeFloor.receiveShadow = true;
    root.add(storeFloor);

    // store walls and shelves
    const storeBounds = { x0: storeX + 0.2, x1: 13.9, z0: market.z - 4.2, z1: market.z + 4.2 };
    addCollider(storeBounds.x1, storeBounds.x1 + 1, -7, 11, true);
    addCollider(6, 17, storeBounds.z0 - 0.6, storeBounds.z0, true);
    addCollider(6, 17, storeBounds.z1, storeBounds.z1 + 0.6, true);
    for (const [x0, x1, z0, z1] of SHELF_BOXES) {
        const [ax, az] = marketToWorld(x0, z0);
        const [bx, bz] = marketToWorld(x1, z1);
        addCollider(Math.min(ax, bx), Math.max(ax, bx), Math.min(az, bz), Math.max(az, bz), false);
    }
    world.storeBounds = storeBounds;

    // cold shop lighting
    const coolLight1 = new THREE.PointLight(0xeef2ff, 14, 11, 1.6);
    coolLight1.position.set(9.0, FLOOR + 2.9, storeZ);
    const coolLight2 = new THREE.PointLight(0xeef2ff, 12, 10, 1.6);
    coolLight2.position.set(12.6, FLOOR + 2.9, storeZ);
    scene.add(coolLight1, coolLight2);

    // checkout and cashier
    const [checkoutX, checkoutZ] = marketToWorld(-0.2, -1.95);
    world.checkout = new THREE.Vector3(checkoutX, 0, checkoutZ);
    const [cashierX, cashierZ] = marketToWorld(-1.4, -2.8);
    world.cashier = new THREE.Group();
    world.cashier.position.set(cashierX, FLOOR, cashierZ);
    world.cashier.rotation.y = -TURN;
    world.cashierHome = -TURN;  // the way they face when not serving
    scene.add(world.cashier);

    // meal deal poster in the window
    const dealTex = canvasTexture(420, 594, (ctx, w, h) => {
        ctx.fillStyle = '#1f5fa8';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.font = 'bold 64px Arial';
        ctx.fillText('MEAL', w / 2, 150);
        ctx.fillText('DEAL', w / 2, 220);
        ctx.font = 'bold 40px Arial';
        ctx.fillStyle = '#ffd400';
        ctx.fillText('£3.50', w / 2, 330);
        ctx.font = '22px Arial';
        ctx.fillStyle = '#fff';
        ctx.fillText('Member Price', w / 2, 370);
        ctx.fillText('£4.00 without', w / 2, 400);
        ctx.font = '20px Arial';
        ctx.fillText('sandwich · snack · drink', w / 2, 500);
    }).tex;
    plane(storeX + 0.12, FLOOR + 1.6, storeZ + 3.4, 0.6, 0.85, posterMat(dealTex), TURN);
    await polyHaven('WetFloorSign_01', { x: 7.4, z: doorZ - 1.3, y: FLOOR, ry: -0.6 });

    // ---------- cash machine ----------

    const atmX = -FACADE_X + 0.34;
    const atmZ = -21;
    const atmScale = 0.34;
    await place('models/atm/atm.glb', { x: atmX, y: FLOOR, z: atmZ, s: atmScale, anchor: false });
    addCollider(-FACADE_X, atmX + 0.42, atmZ - 0.36, atmZ + 0.36, false);
    world.atm = new THREE.Vector3(atmX + 1.1, 0, atmZ);  // where you stand to use it

    // the £20 note that slides out
    world.atmSlot = new THREE.Vector3(atmX + 0.8 * atmScale - 0.05, FLOOR + 3.22 * atmScale, atmZ);
    world.atmSlotDir = new THREE.Vector3(1, 0, 0);
    world.atmNote = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.004, 0.14), mat(0x8e66b8, { roughness: 0.8 }));
    world.atmNote.visible = false;
    world.atmNote.userData.dynamic = true;
    world.atmNote.position.copy(world.atmSlot);
    scene.add(world.atmNote);

    // ---------- street furniture ----------

    onProgress('Dressing the street…');
    const streetProps = [];

    function lampPost(x, z) {
        streetProps.push(polyHaven('street_lamp_01', { x, z, y: FLOOR, s: 1.15, ry: x < 0 ? TURN : -TURN }));
        addCollider(x - 0.2, x + 0.2, z - 0.2, z + 0.2, false);
    }
    // lamps on alternate sides
    for (let z = 23; z > -50; z -= 13) {
        lampPost(-4.9, z);
        lampPost(4.9, z - 6.5);
    }

    // bench, only keeping the parts of the modular seating model we want
    const benchParts = /^(seat|seat_back|legs_single|legs_double|crossbar|suspended_support_01|back_support_[lr]|arm_rest_0[12])$/;
    function bench(x, z, ry) {
        streetProps.push(polyHaven('modular_street_seating', { x, z, y: FLOOR, ry, filter: (name) => benchParts.test(name) }));
    }

    function bin(x, z) {
        // hide the rusty version of the bin
        streetProps.push(polyHaven('metal_trash_can', { x, z, y: FLOOR, filter: (name) => !name.includes('rust'), ry: Math.random() * 6 }));
        addCollider(x - 0.3, x + 0.3, z - 0.3, z + 0.3, false);
    }

    // planters with trees down the middle, benches on every other one
    const soil = mat(0x3b2d22, { roughness: 1 });
    let planterNumber = 1;
    for (let z = 22; z > -48; z -= 7) {
        streetProps.push(kitPiece(CITY_KIT + 'Sidewalk_Planter.gltf', { x: 0, y: FLOOR, z, ry: TURN }));
        addCollider(-0.95, 0.95, z - 1.05, z + 1.05, false);
        box(0, FLOOR + 0.4, z, 1.6, 0.04, 1.8, soil, { cast: false });

        // vary each tree a little
        const treeSize = 0.9 + (planterNumber % 3) * 0.08;
        streetProps.push(polyHaven('tree_small_02', { x: 0, z, y: FLOOR + 0.41, ry: planterNumber * 1.9, s: treeSize, anchor: false }));

        if (planterNumber % 2) {
            bench(-1.4, z, -TURN);
            bench(1.4, z, TURN);
            addCollider(-1.75, 1.75, z - 1.3, z + 1.3, false);
        }
        planterNumber++;
    }

    for (const [x, z] of [[-0.9, 18.4], [0.9, -2.6], [-0.9, -23.6], [0.9, -44.6]]) {
        bin(x, z);
    }

    // bollards at each end so no cars come down the street
    for (let x = -5; x <= 5; x += 1.6) {
        streetProps.push(kitPiece(CITY_KIT + 'Prop_Bollard.gltf', { x, z: STREET.south + 0.4, y: FLOOR }));
        streetProps.push(kitPiece(CITY_KIT + 'Prop_Bollard.gltf', { x, z: STREET.north - 0.4, y: FLOOR }));
    }

    // plants either side of the café door
    for (const [x, z] of [[-5.2, -2.1], [-5.2, 2.1]]) {
        streetProps.push(polyHaven('potted_plant_01', { x, z, y: FLOOR, ry: z }));
        addCollider(x - 0.55, x + 0.55, z - 0.55, z + 0.55, false);
    }
    await Promise.all(streetProps);

    // ---------- bus shelter ----------

    const shelterX = 4.4;
    const shelterZ = -49.5;
    const shelterMetal = mat(0x2a3a44, { roughness: 0.4, metalness: 0.4 });
    box(shelterX + 0.95, FLOOR + 1.25, shelterZ, 0.05, 2.3, 3.6, glassMat, { cast: false });  // back glass
    box(shelterX, FLOOR + 2.45, shelterZ, 2.1, 0.08, 3.8, shelterMetal);  // roof
    for (const [dx, dz] of [[-0.95, -1.8], [-0.95, 1.8], [0.95, -1.8], [0.95, 1.8]]) {
        box(shelterX + dx, FLOOR + 1.2, shelterZ + dz, 0.07, 2.4, 0.07, shelterMetal);  // posts
    }
    box(shelterX + 0.7, FLOOR + 0.45, shelterZ, 0.35, 0.05, 2.4, mat(0x6d7b82, { metalness: 0.5 }));  // seat
    box(shelterX, FLOOR + 1.25, shelterZ - 1.8, 1.9, 2.3, 0.05, glassMat, { cast: false });  // side glass

    // bus stop sign
    const busTex = canvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#c4161c';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.font = 'bold 150px Arial';
        ctx.fillText('44', w / 2, 150);
        ctx.font = '600 32px Arial';
        ctx.fillText('CITY CENTRE', w / 2, 215);
    }).tex;
    cylinder(shelterX - 1.3, FLOOR + 1.5, shelterZ + 2.2, 0.04, 0.04, 3, iron, 8);
    plane(shelterX - 1.3, FLOOR + 2.85, shelterZ + 2.23, 0.55, 0.55, posterMat(busTex, 0.15), 0);
    addCollider(shelterX - 1.0, shelterX + 1.0, shelterZ - 1.9, shelterZ + 1.9, false);
    world.busStop = new THREE.Vector3(shelterX - 1.2, 0, shelterZ);

    // ---------- digital advert screens ----------

    function billboard(x, z) {
        box(x, FLOOR + 1.3, z, 1.3, 2.6, 0.22, mat(0x1a1c1d, { roughness: 0.35, metalness: 0.6 }), { collide: true, opaque: false });

        // the screen is a canvas so the advert can be changed during the game
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 800;
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 1.75), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
        screen.position.set(x, FLOOR + 1.45, z + 0.115);
        screen.userData.dynamic = true;
        scene.add(screen);

        const board = {
            x: x,
            z: z,
            canvas: canvas,
            tex: tex,
            // draw an advert from main.js onto the screen
            draw(ad) {
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = ad.bg;
                ctx.fillRect(0, 0, 512, 800);
                ctx.fillStyle = ad.fg;
                ctx.textAlign = 'center';
                ctx.font = 'bold 78px Arial';
                ad.headline.forEach((line, i) => ctx.fillText(line, 256, 230 + i * 90));
                ctx.font = '600 38px Arial';
                ad.sub.forEach((line, i) => ctx.fillText(line, 256, 520 + i * 52));
                ctx.font = 'bold 34px Arial';
                ctx.fillText(ad.brand, 256, 740);
                tex.needsUpdate = true;
            }
        };
        world.billboards.push(board);
        return board;
    }
    world.billboardFirst = billboard(4.6, 15);
    world.billboardLast = billboard(4.6, -34);  // this one changes to a targeted advert

    // A-board outside the café
    await polyHaven('standing_chalkboard_01', { x: -4.75, z: 2.7, y: FLOOR, ry: 0.35, s: 0.72 });
    addCollider(-5.2, -4.3, 2.3, 3.1, false);

    // main.js uses this for the CCTV cameras
    world.cameraModel = await loadModel(POLY_HAVEN + 'security_camera_01.glb');

    onProgress('Finishing…');
    mergeStatic(root);
    return world;
}

// copy any kind of attribute into a plain Float32Array so they can all be merged
function toFloat32(attribute) {
    if (!attribute.isInterleavedBufferAttribute && attribute.array instanceof Float32Array && !attribute.normalized) {
        return attribute;
    }
    const values = new Float32Array(attribute.count * attribute.itemSize);
    for (let i = 0; i < attribute.count; i++) {
        for (let k = 0; k < attribute.itemSize; k++) {
            values[i * attribute.itemSize + k] = attribute.getComponent(i, k);
        }
    }
    return new THREE.BufferAttribute(values, attribute.itemSize);
}

// joins every static mesh that shares a material into one big mesh
// this cuts hundreds of draw calls down to a few, which makes a big difference to the frame rate
function mergeStatic(root) {
    root.updateMatrixWorld(true);
    const groups = new Map();  // material -> list of geometries
    const finished = [];

    root.traverse((mesh) => {
        if (!mesh.isMesh || mesh.userData.dynamic) return;
        if (!mesh.visible) {
            finished.push(mesh);
            return;
        }

        // look up the tree for a "keep" function (used to cut hidden parts off buildings)
        let keep = null;
        for (let parent = mesh; parent && !keep; parent = parent.parent) {
            keep = parent.userData.keep;
        }

        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const source = mesh.geometry;
        // a mesh with several materials is split into one part per material
        let parts;
        if (Array.isArray(mesh.material) && source.groups.length) {
            parts = source.groups;
        } else {
            const count = source.index ? source.index.count : source.attributes.position.count;
            parts = [{ start: 0, count: count, materialIndex: 0 }];
        }

        for (const part of parts) {
            const material = materials[part.materialIndex];
            if (!material) continue;

            let geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', toFloat32(source.attributes.position));
            if (source.attributes.normal) {
                geometry.setAttribute('normal', toFloat32(source.attributes.normal));
            }
            // every geometry needs uvs to be merged, even if they're blank
            if (source.attributes.uv) {
                geometry.setAttribute('uv', toFloat32(source.attributes.uv));
            } else {
                geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(source.attributes.position.count * 2), 2));
            }

            let indices;
            if (source.index) {
                indices = Array.from(source.index.array.slice(part.start, part.start + part.count));
            } else {
                indices = Array.from({ length: part.count }, (_, i) => part.start + i);
            }
            geometry.setIndex(indices);
            geometry = geometry.clone();
            geometry.applyMatrix4(mesh.matrixWorld);  // move it to where it is in the world

            // drop triangles that the keep function says can't be seen
            if (keep) {
                const pos = geometry.attributes.position;
                const index = geometry.index.array;
                const kept = [];
                const visible = (i) => keep(pos.getX(i), pos.getY(i), pos.getZ(i));
                for (let t = 0; t < index.length; t += 3) {
                    if (visible(index[t]) || visible(index[t + 1]) || visible(index[t + 2])) {
                        kept.push(index[t], index[t + 1], index[t + 2]);
                    }
                }
                if (!kept.length) continue;
                geometry.setIndex(kept);
            }
            if (!geometry.attributes.normal) geometry.computeVertexNormals();

            // shadow settings have to match too
            const key = material.uuid + (mesh.castShadow ? 'c' : '') + (mesh.receiveShadow ? 'r' : '');
            if (!groups.has(key)) {
                groups.set(key, { material: material, cast: mesh.castShadow, receive: mesh.receiveShadow, geometries: [] });
            }
            groups.get(key).geometries.push(geometry);
        }
        finished.push(mesh);
    });

    // remove the originals and any empty groups left behind
    finished.forEach((mesh) => mesh.removeFromParent());
    const empty = [];
    root.traverse((obj) => {
        if (obj !== root && !obj.isMesh && obj.children.length === 0) empty.push(obj);
    });
    empty.forEach((obj) => obj.removeFromParent());

    // add the merged meshes
    for (const group of groups.values()) {
        const merged = mergeGeometries(group.geometries, false);
        if (!merged) continue;
        const mesh = new THREE.Mesh(merged, group.material);
        mesh.castShadow = group.cast;
        mesh.receiveShadow = group.receive;
        mesh.matrixAutoUpdate = false;
        if (group.material.transparent) mesh.renderOrder = 2;  // draw glass last
        root.add(mesh);
    }
}
