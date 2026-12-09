// stores everything the high street "records" about the player
// this only lives in memory, nothing is saved or sent anywhere

const events = [];

// running totals, updated every frame
export const measures = {
    shop_seconds: 0,
    store_seconds: 0,
    billboard_seconds: 0,
    cctv_seconds: 0,
    cctv_by_camera: {}
};

// points along the player's walk, used for the map at the end
export const route = [];
export const startTime = performance.now();

// record that something happened
export function log(type, data = {}) {
    const event = {
        type: type,
        t: (performance.now() - startTime) / 1000,
        clock: new Date(),
        ...data
    };
    events.push(event);
    return event;
}

export function getEvents() {
    return events;
}

// first event of a type, or undefined
export function find(type) {
    return events.find((event) => event.type === type);
}

export function has(type) {
    return events.some((event) => event.type === type);
}
