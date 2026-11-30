// simple collision helpers

export const colliders = [];

export function addCollider(minX, maxX, minZ, maxZ, opaque = true) {
    colliders.push({ minX, maxX, minZ, maxZ, opaque });
}

export function collides(x, z, r = 0.35) {
    for (const c of colliders) {
        if (x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r) return true;
    }
    return false;
}

// line of sight check
export function blocked(ax, az, bx, bz) {
    for (const c of colliders) {
        if (!c.opaque) continue;
        let t0 = 0, t1 = 1;
        const dx = bx - ax, dz = bz - az;
        const check = (p, q) => {
            if (p === 0) return q >= 0;
            const t = q / p;
            if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
            else { if (t < t0) return false; if (t < t1) t1 = t; }
            return true;
        };
        if (
            check(-dx, ax - c.minX) && check(dx, c.maxX - ax) &&
            check(-dz, az - c.minZ) && check(dz, c.maxZ - az)
        ) {
            return true;
        }
    }
    return false;
}
