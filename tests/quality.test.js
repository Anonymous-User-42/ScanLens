import test from 'node:test';
import assert from 'node:assert/strict';
import { reliableItems, frameDifference, stableKey, gpuRuntime } from '../src/quality.js';
const item = { text: 'COMPUTER VISION', score: .91, poly: [[0,0],[10,0],[10,10],[0,10]] };

test('reliable recognition rejects empty, low confidence and invalid geometry', () => {
    assert.deepEqual(reliableItems([item, {...item, score: .2}, {...item, text: ''}, {...item, poly: []}, {...item, score: NaN}]), [item]);
});
test('GPU requires both providers', () => {
    assert.equal(gpuRuntime({detProvider:'webgpu',recProvider:'webgpu'}), true);
    assert.equal(gpuRuntime({detProvider:'webgpu',recProvider:'wasm'}), false);
});
test('scene motion and stable keys', () => {
    assert.equal(frameDifference([0, 255], [0, 255]), 0);
    assert.equal(frameDifference([0, 255], [255, 0]), 255);
    assert.equal(stableKey([item], []), stableKey([{...item, text: 'computer vision'}], []));
    assert.notEqual(stableKey([item], []), stableKey([], []));
});
