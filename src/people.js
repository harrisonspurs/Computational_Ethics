// animated people
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader();
const cache = {};
function load(name) {
    if (!cache[name]) cache[name] = loader.loadAsync(`/models/people/${name}.glb`);
    return cache[name];
}

export class Person {
    constructor(gltf, parent) {
        this.root = cloneSkinned(gltf.scene);
        this.root.traverse((o) => {
            if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; o.userData.dynamic = true; }
        });
        parent.add(this.root);
        this.mixer = new THREE.AnimationMixer(this.root);
        this.actions = {};
        for (const clip of gltf.animations) this.actions[clip.name] = this.mixer.clipAction(clip);
        this.current = null;
        this.mixer.addEventListener('finished', (e) => {
            if (e.action === this.actions[this.current] && this.after) { const next = this.after; this.after = null; this.play(next); }
        });
    }
    // play a clip
    play(name, { then = null, fade = 0.35 } = {}) {
        const next = this.actions[name];
        if (!next) return;
        if (name === this.current && !then) return;
        const prev = this.actions[this.current];
        next.reset();
        next.setLoop(then ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
        next.clampWhenFinished = !!then;
        next.play();
        if (prev && prev !== next) prev.crossFadeTo(next, fade, false);
        this.current = name;
        this.after = then;
    }
    update(dt) { this.mixer.update(dt); }
}

// people walking up and down the pavements
class Walker {
    constructor(gltf, scene, { lane, z, dir, speed, phase }) {
        this.group = new THREE.Group();
        scene.add(this.group);
        this.person = new Person(gltf, this.group);
        this.person.play('walk');
        this.person.actions.walk.time = phase;
        this.lane = lane; this.x = lane; this.z = z; this.dir = dir; this.speed = speed;
        this.turning = 0;
        this.group.position.set(this.x, 0.12, this.z);
    }
    update(dt, player, zMin, zMax) {
        // turn round at the ends
        if (this.turning > 0) {
            this.turning -= dt;
            const k = 1 - Math.max(0, this.turning) / 0.8;
            this.group.rotation.y = (this.dir > 0 ? 0 : Math.PI) + Math.PI * k;
            if (this.turning <= 0) this.dir *= -1;
            this.person.update(dt);
            return;
        }
        this.z += this.dir * this.speed * dt;
        if ((this.dir < 0 && this.z < zMin) || (this.dir > 0 && this.z > zMax)) this.turning = 0.8;
        // sidestep the player
        const dz = player.z - this.z, dx = player.x - this.lane;
        const ahead = dz * this.dir > -0.5 && Math.abs(dz) < 2.5 && Math.abs(dx) < 1.0;
        const target = ahead ? this.lane + (dx > 0 ? -1.1 : 1.1) : this.lane;
        this.x += (target - this.x) * Math.min(1, dt * 2.5);
        this.group.position.set(this.x, 0.12, this.z);
        this.group.rotation.y = this.dir > 0 ? 0 : Math.PI;
        this.person.update(dt);
    }
}

export async function addPeople(scene, world) {
    const [barista, cashier, w1, w2, w3] = await Promise.all(['barista', 'cashier', 'walker1', 'walker2', 'walker3'].map(load));
    const people = {};
    people.barista = new Person(barista, world.barista);
    people.barista.play('idle');
    people.cashier = new Person(cashier, world.cashier);
    people.cashier.play('phone');
    const W = [w1, w2, w3];
    // six walkers from three characters
    people.walkers = [
        { g: 0, lane: -3.3, z: 14, dir: -1, speed: 1.30, phase: 0.0 },
        { g: 1, lane: 3.3, z: -6, dir: 1, speed: 1.20, phase: 0.3 },
        { g: 2, lane: -3.0, z: -28, dir: 1, speed: 1.25, phase: 0.5 },
        { g: 0, lane: 3.0, z: 20, dir: -1, speed: 1.35, phase: 0.7 },
        { g: 1, lane: -3.5, z: -40, dir: 1, speed: 1.15, phase: 0.2 },
        { g: 2, lane: 3.5, z: -18, dir: -1, speed: 1.28, phase: 0.9 },
    ].map((o) => new Walker(W[o.g], scene, o));
    return people;
}
