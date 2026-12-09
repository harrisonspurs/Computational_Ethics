// a CCTV camera that sweeps side to side and follows the player once it sees them
// it never shows that it has seen you, which is the point
import * as THREE from 'three';
import { blocked } from './collision.js';
import { log, measures } from './dataEvents.js';

const MODEL_SCALE = 1.6;
const SPLIT_HEIGHT = 0.10;  // triangles above this are the camera body, below is the bracket
const FORGET_TIME = 1.5;  // seconds out of view before it stops following you

// reused every frame so we don't make new objects 60 times a second
const aimHelper = new THREE.Object3D();
const forward = new THREE.Vector3();
const toPlayer = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

// copy only some triangles of a geometry into a new mesh
function meshFromTriangles(geometry, triangles, material, pivot) {
    const result = new THREE.BufferGeometry();
    for (const name of Object.keys(geometry.attributes)) {
        const source = geometry.attributes[name];
        const size = source.itemSize;
        const values = new Float32Array(triangles.length * 3 * size);
        triangles.forEach((start, i) => {
            for (let k = 0; k < 3 * size; k++) {
                values[i * 3 * size + k] = source.array[start * size + k];
            }
        });
        result.setAttribute(name, new THREE.BufferAttribute(values, size));
    }
    // move it so it rotates around the joint
    result.translate(-pivot.x, -pivot.y, -pivot.z);
    return new THREE.Mesh(result, material);
}

export class CCTV {
    constructor(scene, { name, pos, home, sweep = 0.5, range = 16, cone = 0.55, phase = 0, model, mount = {} }) {
        this.name = name;
        this.pos = new THREE.Vector3(...pos);
        this.home = new THREE.Vector3(...home);  // where it points when idle
        this.sweep = sweep;  // how far it turns each way (radians)
        this.range = range;
        this.cone = cone;  // half the angle it can see
        this.phase = phase;  // so the cameras don't all move together
        this.tracking = false;
        this.lostFor = 0;
        this.everSeen = false;

        this.group = new THREE.Group();
        scene.add(this.group);

        // split the model so the body can turn while the bracket stays still
        const onCeiling = mount.y !== undefined;
        const pivot = new THREE.Vector3(0, onCeiling ? 0.26 : SPLIT_HEIGHT, -0.03);
        const bodyParts = new THREE.Group();
        const bracketParts = new THREE.Group();

        const copy = model.clone(true);
        copy.updateMatrixWorld(true);
        copy.traverse((child) => {
            if (!child.isMesh) return;
            let geometry = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
            geometry = geometry.applyMatrix4(child.matrixWorld);

            const positions = geometry.attributes.position;
            const bodyTriangles = [];
            const bracketTriangles = [];
            for (let t = 0; t < positions.count; t += 3) {
                const middleY = (positions.getY(t) + positions.getY(t + 1) + positions.getY(t + 2)) / 3;
                if (middleY >= SPLIT_HEIGHT) {
                    bodyTriangles.push(t);
                } else {
                    bracketTriangles.push(t);
                }
            }
            if (bodyTriangles.length) {
                bodyParts.add(meshFromTriangles(geometry, bodyTriangles, child.material, pivot));
            }
            // ceiling cameras get a pole instead of the bracket
            if (bracketTriangles.length && !onCeiling) {
                bracketParts.add(meshFromTriangles(geometry, bracketTriangles, child.material, pivot));
            }
        });
        bodyParts.scale.setScalar(MODEL_SCALE);
        this.group.add(bodyParts);

        if (mount.x !== undefined) {
            // wall camera: line the bracket up with the wall
            const side = Math.sign(this.pos.x - mount.x);
            const offset = (0.30 - 0.03 - 0.01) * MODEL_SCALE;
            this.group.position.set(mount.x + side * offset, this.pos.y, this.pos.z);
            bracketParts.scale.setScalar(MODEL_SCALE);
            bracketParts.position.copy(this.group.position);
            bracketParts.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;  // plate faces the wall
            bracketParts.traverse((child) => {
                child.userData.dynamic = true;
            });
            scene.add(bracketParts);
        } else {
            this.group.position.copy(this.pos);
            if (onCeiling) {
                this.buildPole(scene, mount.y, this.group.position);
            }
        }
        this.pos.copy(this.group.position);

        // little red recording light
        this.led = new THREE.Mesh(
            new THREE.SphereGeometry(0.018, 8, 8),
            new THREE.MeshBasicMaterial({ color: 0xff2020 })
        );
        this.led.position.set(0.05 * MODEL_SCALE, (0.18 - pivot.y) * MODEL_SCALE, 0.29 * MODEL_SCALE);
        this.group.add(this.led);

        this.group.lookAt(this.home);
        this.baseDir = this.home.clone().sub(this.pos).normalize();
    }

    // pole from the ceiling down to the camera
    buildPole(scene, ceilingY, joint) {
        const metal = new THREE.MeshStandardMaterial({ color: 0xd8dcdc, roughness: 0.45, metalness: 0.4 });
        const poleGroup = new THREE.Group();
        const length = ceilingY - joint.y;

        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, length, 10), metal);
        pole.position.set(joint.x, joint.y + length / 2, joint.z);
        const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.02, 16), metal);
        plate.position.set(joint.x, ceilingY - 0.01, joint.z);

        poleGroup.add(pole, plate);
        poleGroup.traverse((child) => {
            child.castShadow = false;
            child.userData.dynamic = true;
        });
        scene.add(poleGroup);
    }

    update(dt, time, player) {
        // work out where to point
        let target;
        if (this.tracking) {
            target = new THREE.Vector3(player.x, player.y - 0.4, player.z);
        } else {
            const turn = Math.sin(time * 0.5 + this.phase) * this.sweep;
            const direction = this.baseDir.clone().applyAxisAngle(UP, turn);
            target = this.pos.clone().addScaledVector(direction, 10);
        }
        // turn smoothly towards the target
        aimHelper.position.copy(this.pos);
        aimHelper.lookAt(target);
        this.group.quaternion.slerp(aimHelper.quaternion, 1 - Math.exp(-4 * dt));

        // can it see the player?
        forward.set(0, 0, 1).applyQuaternion(this.group.quaternion);
        toPlayer.set(player.x - this.pos.x, player.y - this.pos.y, player.z - this.pos.z);
        const distance = toPlayer.length();
        toPlayer.normalize();
        const angle = Math.acos(THREE.MathUtils.clamp(forward.dot(toPlayer), -1, 1));

        // a slightly wider view once it is already following you
        const viewAngle = this.tracking ? this.cone * 1.5 : this.cone;
        const inView = angle < viewAngle && distance < this.range;
        const canSee = inView && !blocked(this.pos.x, this.pos.z, player.x, player.z);

        if (canSee) {
            this.lostFor = 0;
            if (!this.tracking) {
                this.tracking = true;
                if (!this.everSeen) {
                    this.everSeen = true;
                    log('cctv_first_seen', { camera: this.name });
                }
            }
            // add to the time this camera has filmed you
            measures.cctv_seconds += dt;
            measures.cctv_by_camera[this.name] = (measures.cctv_by_camera[this.name] || 0) + dt;
        } else if (this.tracking) {
            this.lostFor += dt;
            if (this.lostFor > FORGET_TIME) {
                this.tracking = false;
            }
        }

        // the light just blinks, it gives no sign it has seen you
        this.led.visible = Math.floor(time * 1.2) % 2 === 0;
    }
}
