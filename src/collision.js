// collision boxes for walls, counters and props
// every box is flat on the ground (x and z only)

export const colliders = [];

// opaque boxes also block what the cameras can see
export function addCollider(minX, maxX, minZ, maxZ, opaque = true) {
    colliders.push({ minX, maxX, minZ, maxZ, opaque });
}

// true if a player at (x, z) would be inside a box
export function collides(x, z, radius = 0.35) {
    for (const box of colliders) {
        const insideX = x > box.minX - radius && x < box.maxX + radius;
        const insideZ = z > box.minZ - radius && z < box.maxZ + radius;
        if (insideX && insideZ) {
            return true;
        }
    }
    return false;
}

// true if a wall is between point a and point b
// uses the Liang-Barsky line clipping method
export function blocked(ax, az, bx, bz) {
    const dx = bx - ax;
    const dz = bz - az;

    for (const box of colliders) {
        if (!box.opaque) continue;

        let tStart = 0;
        let tEnd = 1;

        // shrinks the part of the line that is inside the box
        // returns false if none of the line is left
        function clip(p, q) {
            if (p === 0) return q >= 0;
            const t = q / p;
            if (p < 0) {
                if (t > tEnd) return false;
                if (t > tStart) tStart = t;
            } else {
                if (t < tStart) return false;
                if (t < tEnd) tEnd = t;
            }
            return true;
        }

        const hitsBox =
            clip(-dx, ax - box.minX) &&
            clip(dx, box.maxX - ax) &&
            clip(-dz, az - box.minZ) &&
            clip(dz, box.maxZ - az);

        if (hitsBox) {
            return true;
        }
    }
    return false;
}
