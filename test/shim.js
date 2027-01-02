const g = { addColorStop() {} };
const ctx2d = new Proxy({}, { get: () => () => g });
globalThis.document = { createElement: () => ({ width: 2, height: 2, getContext: () => ctx2d }) };
globalThis.window = globalThis;
export {};
