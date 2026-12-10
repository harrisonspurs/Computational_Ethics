// the barista, the cashier and the people walking past
// characters and animations are from Adobe Mixamo
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader();
const loadedModels = {};

// load each character file only once
function loadCharacter(name) {
    if (!loadedModels[name]) {
        loadedModels[name] = loader.loadAsync(`models/people/${name}.glb`);
    }
    return loadedModels[name];
}

// one animated character
export class Person {
    constructor(gltf, parent) {
        // skinned meshes need SkeletonUtils to copy properly
        this.root = cloneSkinned(gltf.scene);
        this.root.traverse((child) => {
            if (child.isMesh) {
                child.frustumCulled = false;  // main.js hides whole characters that are off screen instead
                child.castShadow = false;
                child.userData.dynamic = true;  // stops it being merged with the street
            }
        });
        parent.add(this.root);

        this.mixer = new THREE.AnimationMixer(this.root);
        this.actions = {};
        for (const clip of gltf.animations) {
            this.actions[clip.name] = this.mixer.clipAction(clip);
        }
        this.current = null;
        this.after = null;

        // when a one-off clip ends, move on to the next one
        this.mixer.addEventListener('finished', (e) => {
            if (e.action === this.actions[this.current] && this.after) {
                const next = this.after;
                this.after = null;
                this.play(next);
            }
        });
    }

    // play a clip, "then" plays it once and moves on to another clip
    play(name, { then = null, fade = 0.35 } = {}) {
        const next = this.actions[name];
        if (!next) return;
        if (name === this.current && !then) return;  // already playing

        const previous = this.actions[this.current];
        next.reset();
        next.setLoop(then ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
        next.clampWhenFinished = !!then;
        next.play();
        if (previous && previous !== next) {
            previous.crossFadeTo(next, fade, false);
        }
        this.current = name;
        this.after = then;
    }

    update(dt) {
        this.mixer.update(dt);
    }
}

const TURN_TIME = 0.8;  // seconds to turn round

// someone walking up and down the pavement
class Walker {
    constructor(gltf, scene, { lane, z, dir, speed, phase }) {
        this.group = new THREE.Group();
        scene.add(this.group);
        this.person = new Person(gltf, this.group);
        this.person.play('walk');
        this.person.actions.walk.time = phase;  // so they don't all step together

        this.lane = lane;  // x position they normally walk along
        this.x = lane;
        this.z = z;
        this.dir = dir;  // 1 = north, -1 = south
        this.speed = speed;
        this.turning = 0;
        this.group.position.set(this.x, 0.12, this.z);
    }

    update(dt, player, zMin, zMax) {
        // turning round at the end of the street
        if (this.turning > 0) {
            this.turning -= dt;
            const progress = 1 - Math.max(0, this.turning) / TURN_TIME;
            const startAngle = this.dir > 0 ? 0 : Math.PI;
            this.group.rotation.y = startAngle + Math.PI * progress;
            if (this.turning <= 0) {
                this.dir *= -1;
            }
            this.person.update(dt);
            return;
        }

        this.z += this.dir * this.speed * dt;
        const pastEnd = (this.dir < 0 && this.z < zMin) || (this.dir > 0 && this.z > zMax);
        if (pastEnd) {
            this.turning = TURN_TIME;
        }

        // step to the side if the player is in the way
        const dz = player.z - this.z;
        const dx = player.x - this.lane;
        const playerAhead = dz * this.dir > -0.5 && Math.abs(dz) < 2.5 && Math.abs(dx) < 1.0;
        let targetX = this.lane;
        if (playerAhead) {
            targetX = dx > 0 ? this.lane - 1.1 : this.lane + 1.1;
        }
        this.x += (targetX - this.x) * Math.min(1, dt * 2.5);

        this.group.position.set(this.x, 0.12, this.z);
        this.group.rotation.y = this.dir > 0 ? 0 : Math.PI;
        this.person.update(dt);
    }
}

export async function addPeople(scene, world) {
    const names = ['barista', 'cashier', 'walker1', 'walker2', 'walker3'];
    const [barista, cashier, walker1, walker2, walker3] = await Promise.all(names.map(loadCharacter));

    const people = {};
    people.barista = new Person(barista, world.barista);
    people.barista.play('idle');
    people.cashier = new Person(cashier, world.cashier);
    people.cashier.play('phone');

    // six walkers made from three characters
    const walkerModels = [walker1, walker2, walker3];
    const walkerSettings = [
        { model: 0, lane: -3.3, z: 14, dir: -1, speed: 1.30, phase: 0.0 },
        { model: 1, lane: 3.3, z: -6, dir: 1, speed: 1.20, phase: 0.3 },
        { model: 2, lane: -3.0, z: -28, dir: 1, speed: 1.25, phase: 0.5 },
        { model: 0, lane: 3.0, z: 20, dir: -1, speed: 1.35, phase: 0.7 },
        { model: 1, lane: -3.5, z: -40, dir: 1, speed: 1.15, phase: 0.2 },
        { model: 2, lane: 3.5, z: -18, dir: -1, speed: 1.28, phase: 0.9 }
    ];
    people.walkers = [];
    for (const settings of walkerSettings) {
        people.walkers.push(new Walker(walkerModels[settings.model], scene, settings));
    }
    return people;
}
