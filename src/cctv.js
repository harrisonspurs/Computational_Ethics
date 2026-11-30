import * as THREE from 'three';
import { blocked } from './collision.js';
import { log, measures } from './dataEvents.js';

const _dummy = new THREE.Object3D();
const _fwd = new THREE.Vector3();
const _toPlayer = new THREE.Vector3();

// a sweeping cctv camera
export class CCTV {
    constructor(scene, { name, pos, home, sweep = 0.5, range = 16, cone = 0.55, phase = 0, pole = false, model = null, mount = null }) {
        this.name = name;
        this.pos = new THREE.Vector3(...pos);
        this.home = new THREE.Vector3(...home);
        this.sweep = sweep;
        this.range = range;
        this.cone = cone;
        this.phase = phase;
        this.tracking = false;
        this.lostFor = 0;
        this.everSeen = false;

        this.group = new THREE.Group();
        scene.add(this.group);

        if (model) {
            // camera body moves, bracket stays on the wall
            const S = 1.6, SPLIT_Y = 0.10;
            const ceiling = mount && mount.y !== undefined;
            const pivot = new THREE.Vector3(0, ceiling ? 0.26 : SPLIT_Y, -0.03);
            const bodyParts = new THREE.Group(), bracketParts = new THREE.Group();
            const m = model.clone(true);
            m.updateMatrixWorld(true);
            m.traverse((o) => {
                if (!o.isMesh) return;
                const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
                const pos = geo.attributes.position;
                const keepBody = [], keepBracket = [];
                for (let t = 0; t < pos.count; t += 3) {
                    const cy = (pos.getY(t) + pos.getY(t + 1) + pos.getY(t + 2)) / 3;
                    (cy >= SPLIT_Y ? keepBody : keepBracket).push(t);
                }
                const pick = (tris) => {
                    const g = new THREE.BufferGeometry();
                    for (const name of Object.keys(geo.attributes)) {
                        const src = geo.attributes[name], n = src.itemSize;
                        const arr = new Float32Array(tris.length * 3 * n);
                        tris.forEach((t, i) => { for (let k = 0; k < 3 * n; k++) arr[i * 3 * n + k] = src.array[t * n + k]; });
                        g.setAttribute(name, new THREE.BufferAttribute(arr, n));
                    }
                    g.translate(-pivot.x, -pivot.y, -pivot.z);
                    return new THREE.Mesh(g, o.material);
                };
                if (keepBody.length) bodyParts.add(pick(keepBody));
                if (keepBracket.length && !ceiling) bracketParts.add(pick(keepBracket));
            });
            bodyParts.scale.setScalar(S);
            this.group.add(bodyParts);

            if (mount && mount.x !== undefined) {
                // line the bracket up with the wall
                const out = Math.sign(this.pos.x - mount.x);
                this.group.position.set(mount.x + out * (0.30 - 0.03 - 0.01) * S, this.pos.y, this.pos.z);
                bracketParts.scale.setScalar(S);
                bracketParts.position.copy(this.group.position);
                bracketParts.rotation.y = out > 0 ? Math.PI / 2 : -Math.PI / 2;  // plate faces the wall
                bracketParts.traverse((o) => { o.userData.dynamic = true; });
                scene.add(bracketParts);
            } else {
                this.group.position.copy(this.pos);
                if (ceiling) this.buildPole(scene, mount.y, this.group.position);
            }
            this.pos.copy(this.group.position);
            this.led = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
            this.led.position.set(0.05 * S, (0.18 - pivot.y) * S, 0.29 * S);
            this.group.add(this.led);
        } else {
            this.group.position.copy(this.pos);
            const body = new THREE.Mesh(
                new THREE.BoxGeometry(0.28, 0.26, 0.7),
                new THREE.MeshStandardMaterial({ color: 0xdfe3e4, roughness: 0.5 })
            );
            body.castShadow = true;
            this.group.add(body);

            const hood = new THREE.Mesh(
                new THREE.BoxGeometry(0.34, 0.05, 0.78),
                new THREE.MeshStandardMaterial({ color: 0x2b2e30 })
            );
            hood.position.y = 0.15;
            this.group.add(hood);

            const lens = new THREE.Mesh(
                new THREE.CylinderGeometry(0.09, 0.11, 0.12, 16),
                new THREE.MeshStandardMaterial({ color: 0x080808, metalness: 0.8, roughness: 0.15 })
            );
            lens.rotation.x = Math.PI / 2;
            lens.position.z = 0.38;  // lens
            this.group.add(lens);
            this.lens = lens;

            this.led = new THREE.Mesh(
                new THREE.SphereGeometry(0.025, 8, 8),
                new THREE.MeshBasicMaterial({ color: 0xff2020 })
            );
            this.led.position.set(0.1, 0.1, 0.38);
            this.group.add(this.led);

            const bracket = new THREE.Mesh(
                new THREE.BoxGeometry(0.1, 0.1, 0.5),
                new THREE.MeshStandardMaterial({ color: 0x555a5c })
            );
            bracket.position.set(0, 0, -0.55);
            this.group.add(bracket);
        }

        this.group.lookAt(this.home);
        this.baseDir = this.home.clone().sub(this.pos).normalize();
    }

    // ceiling cameras
    buildPole(scene, ceilY, joint) {
        const metal = new THREE.MeshStandardMaterial({ color: 0xd8dcdc, roughness: 0.45, metalness: 0.4 });
        const g = new THREE.Group();
        const len = ceilY - joint.y;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, len, 10), metal);
        pole.position.set(joint.x, joint.y + len / 2, joint.z);
        const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.02, 16), metal);
        rose.position.set(joint.x, ceilY - 0.01, joint.z);
        g.add(pole, rose);
        g.traverse((o) => { o.castShadow = false; o.userData.dynamic = true; });
        scene.add(g);
    }

    update(dt, time, player) {
        // desired aim
        let target;
        if (this.tracking) {
            target = new THREE.Vector3(player.x, player.y - 0.4, player.z);
        } else {
            const yaw = Math.sin(time * 0.5 + this.phase) * this.sweep;
            const dir = this.baseDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
            target = this.pos.clone().addScaledVector(dir, 10);
        }
        _dummy.position.copy(this.pos);
        _dummy.lookAt(target);
        this.group.quaternion.slerp(_dummy.quaternion, 1 - Math.exp(-4 * dt));

        // can it see the player?
        _fwd.set(0, 0, 1).applyQuaternion(this.group.quaternion);
        _toPlayer.set(player.x - this.pos.x, player.y - this.pos.y, player.z - this.pos.z);
        const dist = _toPlayer.length();
        _toPlayer.normalize();
        const angle = Math.acos(THREE.MathUtils.clamp(_fwd.dot(_toPlayer), -1, 1));
        const inCone = angle < (this.tracking ? this.cone * 1.5 : this.cone) && dist < this.range;
        const visible = inCone && !blocked(this.pos.x, this.pos.z, player.x, player.z);

        if (visible) {
            this.lostFor = 0;
            if (!this.tracking) {
                this.tracking = true;
                if (!this.everSeen) {
                    this.everSeen = true;
                    log('cctv_first_seen', { camera: this.name });
                }
            }
            measures.cctv_seconds += dt;
            measures.cctv_by_camera[this.name] = (measures.cctv_by_camera[this.name] || 0) + dt;
        } else if (this.tracking) {
            this.lostFor += dt;
            if (this.lostFor > 1.5) this.tracking = false;
        }

        // the camera gives no sign it has seen you
        this.led.visible = Math.floor(time * 1.2) % 2 === 0;
    }
}
