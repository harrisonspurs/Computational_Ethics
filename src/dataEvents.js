// data events (kept in memory only)

const events = [];
const listeners = [];

export const measures = {
    shop_seconds: 0,
    store_seconds: 0,
    billboard_seconds: 0,
    cctv_seconds: 0,
    cctv_by_camera: {}
};

export const route = [];  // walking route
export const startTime = performance.now();

export function log(type, data = {}) {
    const event = {
        type,
        t: (performance.now() - startTime) / 1000,
        clock: new Date(),
        ...data
    };
    events.push(event);
    listeners.forEach((fn) => fn(event));
    return event;
}

export const getEvents = () => events;
export const find = (type) => events.find((e) => e.type === type);
export const has = (type) => events.some((e) => e.type === type);
export const onEvent = (fn) => listeners.push(fn);
