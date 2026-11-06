import * as THREE from 'three';
import { PointerLockControls } from
    'three/addons/controls/PointerLockControls.js';

import './style.css';

// ----------------------------------
// SCENE SETUP
// ----------------------------------

const scene = new THREE.Scene();

scene.background = new THREE.Color(0x9baeb4);
scene.fog = new THREE.Fog(0x9baeb4, 25, 85);

const camera = new THREE.PerspectiveCamera(
    75,
    window.innerWidth / window.innerHeight,
    0.1,
    150
);

camera.position.set(0, 1.7, 12);

const renderer = new THREE.WebGLRenderer({
    antialias: true
});

renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

document.body.appendChild(renderer.domElement);

// ----------------------------------
// LIGHTING
// ----------------------------------

const ambientLight = new THREE.HemisphereLight(
    0xffffff,
    0x777777,
    2
);

scene.add(ambientLight);

const sunlight = new THREE.DirectionalLight(0xffffff, 2);

sunlight.position.set(-10, 20, 10);
sunlight.castShadow = true;

scene.add(sunlight);

// ----------------------------------
// MATERIALS
// ----------------------------------

const roadMaterial = new THREE.MeshStandardMaterial({
    color: 0x45494a
});

const pavementMaterial = new THREE.MeshStandardMaterial({
    color: 0xb4b0a7
});

const buildingMaterials = [
    new THREE.MeshStandardMaterial({ color: 0xb8a99a }),
    new THREE.MeshStandardMaterial({ color: 0x929b9b }),
    new THREE.MeshStandardMaterial({ color: 0xb6b3a7 }),
    new THREE.MeshStandardMaterial({ color: 0x8d8881 })
];

const windowMaterial = new THREE.MeshStandardMaterial({
    color: 0x526b73,
    roughness: 0.3,
    metalness: 0.2
});

// ----------------------------------
// GROUND AND ROAD
// ----------------------------------

function createBox(x, y, z, width, height, depth, material) {

    const geometry = new THREE.BoxGeometry(
        width,
        height,
        depth
    );

    const mesh = new THREE.Mesh(geometry, material);

    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    scene.add(mesh);

    return mesh;
}

createBox(0, -0.15, 0, 80, 0.3, 120, pavementMaterial);
createBox(0, 0.02, 0, 10, 0.15, 120, roadMaterial);

// Pavements
createBox(-7, 0.1, 0, 4, 0.3, 120, pavementMaterial);
createBox(7, 0.1, 0, 4, 0.3, 120, pavementMaterial);

// ----------------------------------
// BUILDINGS
// ----------------------------------

function createBuilding(x, z, width, height, depth, material) {

    createBox(
        x,
        height / 2,
        z,
        width,
        height,
        depth,
        material
    );

    // Simple front windows
    const windowRows = Math.floor(height / 2.5);

    for (let row = 0; row < windowRows; row++) {

        for (let col = 0; col < 2; col++) {

            const windowX = x + (col === 0 ? -width / 4 : width / 4);

            const windowZ = z + (depth / 2) + 0.02;

            const windowY = 1.5 + row * 2.5;

            createBox(
                windowX,
                windowY,
                windowZ,
                width * 0.25,
                1.1,
                0.06,
                windowMaterial
            );
        }
    }
}

// Buildings along the street
for (let i = 0; i < 5; i++) {

    const z = -35 + i * 17;

    const material =
        buildingMaterials[i % buildingMaterials.length];

    createBuilding(-11, z, 8, 10 + (i % 2) * 3, 14, material);

    createBuilding(11, z, 8, 12 + (i % 3), 14,
        buildingMaterials[(i + 1) % buildingMaterials.length]);
}

// ----------------------------------
// CCTV CAMERA
// ----------------------------------

const cctv = new THREE.Group();

cctv.position.set(-7, 3.5, -2);

scene.add(cctv);

// Camera body
const cameraBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 0.35, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x333638 })
);

cameraBody.castShadow = true;
cctv.add(cameraBody);

// Camera lens
const lens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.13, 0.2, 16),
    new THREE.MeshStandardMaterial({
        color: 0x111111,
        metalness: 0.5
    })
);

lens.rotation.x = Math.PI / 2;
lens.position.z = -0.3;

cctv.add(lens);

// Mounting bracket
const bracket = new THREE.Mesh(
    new THREE.BoxGeometry(0.15, 0.15, 0.8),
    new THREE.MeshStandardMaterial({ color: 0x444444 })
);

bracket.position.z = 0.5;
cctv.add(bracket);

// ----------------------------------
// SURVEILLANCE EFFECTS
// ----------------------------------

// Tracking line, initially invisible
const trackingGeometry = new THREE.BufferGeometry();

const trackingMaterial = new THREE.LineBasicMaterial({
    color: 0x37d9ff,
    transparent: true,
    opacity: 0.9
});

const trackingLine = new THREE.Line(
    trackingGeometry,
    trackingMaterial
);

trackingLine.visible = false;
scene.add(trackingLine);

// Detection zone is invisible to the player
const detectionRadius = 8;

// ----------------------------------
// PLAYER CONTROLS
// ----------------------------------

const controls = new PointerLockControls(
    camera,
    document.body
);

const keys = {
    forward: false,
    backward: false,
    left: false,
    right: false
};

document.getElementById('startButton').addEventListener('click', () => {
    controls.lock();
});

controls.addEventListener('lock', () => {
    document.getElementById('instructions').style.display = 'none';
});

controls.addEventListener('unlock', () => {
    document.getElementById('instructions').style.display = 'flex';
});

window.addEventListener('keydown', (event) => {

    switch (event.code) {
        case 'KeyW': keys.forward = true; break;
        case 'KeyS': keys.backward = true; break;
        case 'KeyA': keys.left = true; break;
        case 'KeyD': keys.right = true; break;
    }
});

window.addEventListener('keyup', (event) => {

    switch (event.code) {
        case 'KeyW': keys.forward = false; break;
        case 'KeyS': keys.backward = false; break;
        case 'KeyA': keys.left = false; break;
        case 'KeyD': keys.right = false; break;
    }
});

// ----------------------------------
// SURVEILLANCE DETECTION
// ----------------------------------

let detected = false;

function updateSurveillance() {

    const playerPosition = camera.position;

    const cameraPosition = cctv.position;

    const distance = playerPosition.distanceTo(cameraPosition);

    if (distance < detectionRadius && !detected) {

        detected = true;

        trackingLine.visible = true;

        document.getElementById('status').textContent =
            'CONNECTION DETECTED';

        const notification =
            document.getElementById('notification');

        notification.textContent = 'DATA CONNECTION ESTABLISHED';

        notification.style.opacity = 1;

        setTimeout(() => {
            notification.style.opacity = 0;
        }, 3000);
    }

    // Camera slowly looks towards the player
    if (detected) {

        cctv.lookAt(
            playerPosition.x,
            playerPosition.y,
            playerPosition.z
        );

        // Update tracking line
        const points = [
            cctv.position.clone(),
            playerPosition.clone()
        ];

        trackingGeometry.setFromPoints(points);
    }
}

// ----------------------------------
// MOVEMENT
// ----------------------------------

const clock = new THREE.Clock();

function updateMovement(delta) {

    if (!controls.isLocked) return;

    const speed = 5;

    if (keys.forward) controls.moveForward(speed * delta);
    if (keys.backward) controls.moveForward(-speed * delta);
    if (keys.left) controls.moveRight(-speed * delta);
    if (keys.right) controls.moveRight(speed * delta);

    // Keep player at ground level
    camera.position.y = 1.7;

    // Keep player inside the street area
    camera.position.x = THREE.MathUtils.clamp(
        camera.position.x,
        -9,
        9
    );
}

// ----------------------------------
// ANIMATION LOOP
// ----------------------------------

function animate() {

    requestAnimationFrame(animate);

    const delta = clock.getDelta();

    updateMovement(delta);

    updateSurveillance();

    renderer.render(scene, camera);
}

animate();

// ----------------------------------
// WINDOW RESIZE
// ----------------------------------

window.addEventListener('resize', () => {

    camera.aspect = window.innerWidth / window.innerHeight;

    camera.updateProjectionMatrix();

    renderer.setSize(
        window.innerWidth,
        window.innerHeight
    );
});