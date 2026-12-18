import { optimize } from "../src/optimize.js";

self.onmessage = ({ data: { keys, m, options } }) => {
    try {
        self.postMessage({ result: optimize(keys, m, options) });
    } catch (error) {
        self.postMessage({ error: error.message });
    }
};
