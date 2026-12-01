import test from 'node:test';
import assert from 'node:assert/strict';
import { enhance, previewTransform, quadrilateralMap } from '../src/filters.js';
import { stabilize } from '../src/quality.js';

const item = (text, x, score = .8) => ({ text, score, poly: [[x, 10], [x + 30, 10], [x + 30, 20], [x, 20]] });

test('preview transform preserves aspect ratio and accounts for letterboxing', () =>
{
    const map = previewTransform(300, 600, 600, 300);
    assert.deepEqual(map([0, 0]), [0, 225]);
    assert.deepEqual(map([600, 300]), [300, 375]);
});

test('front camera mirrors x only; label drawing stays unmirrored', () =>
{
    const map = previewTransform(600, 300, 300, 600, true);
    assert.deepEqual(map([0, 0]), [375, 0]);
    assert.deepEqual(map([300, 600]), [225, 300]);
});

test('homography maps all corners and handles affine rectangles', () =>
{
    for (const points of [[[10, 10], [90, 20], [80, 80], [20, 70]], [[0, 0], [100, 0], [100, 50], [0, 50]]])
    {
        const map = quadrilateralMap(points);
        [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) =>
            map(u, v).forEach((x, j) => assert.ok(Math.abs(x - points[i][j]) < 1e-8)));
    }
    assert.deepEqual(quadrilateralMap([[0, 0], [100, 0], [100, 50], [0, 50]])(.5, .5), [50, 25]);
});

test('invalid document points are rejected', () =>
{
    assert.throws(() => quadrilateralMap([[0, 0], [100, 100], [100, 0], [0, 100]]));
    assert.throws(() => quadrilateralMap([[0, 0], [0, 0], [0, 0], [0, 0]]));
});

test('partial OCR changes do not invalidate all stable regions', () =>
{
    let state = stabilize([], [item('Hello', 10), item('World', 100)], []);
    assert.equal(state.filter(p => p.visible).length, 0);
    state = stabilize(state, [item('Hello', 12), item('World', 101)], []);
    assert.equal(state.filter(p => p.visible).length, 2);
    state = stabilize(state, [item('Hello', 13)], []);
    assert.equal(state.filter(p => p.visible).length, 2);
    state = stabilize(state, [item('Hello', 14)], []);
    assert.deepEqual(state.filter(p => p.visible).map(p => p.value.text), ['Hello']);
});

test('high confidence immediate; nearby replacement suppresses old text', () =>
{
    const state = stabilize([], [item('old', 10, .95)], []);
    assert.equal(state[0].visible, true);
    assert.equal(stabilize(state, [item('new', 11, .95)], []).length, 1);
    assert.equal(stabilize(state, [item('new', 11, .95)], [])[0].value.text, 'new');
});

test('enhancement changes real pixel values without mutating input', () =>
{
    const original = new Uint8ClampedArray([20, 30, 50, 255, 70, 90, 110, 255]);
    assert.deepEqual([...enhance(original, 2, 1, 'contrast')], [0, 0, 0, 255, 255, 255, 255, 255]);
    assert.notDeepEqual(enhance(original, 2, 1, 'gray'), original);
    assert.deepEqual([...original], [20, 30, 50, 255, 70, 90, 110, 255]);
});
