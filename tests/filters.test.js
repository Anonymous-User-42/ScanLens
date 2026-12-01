import test from 'node:test'; 
import assert from 'node:assert/strict'; 
import { enhance, cropRect, fitSize, cer } from '../src/filters.js';
const data = new Uint8ClampedArray([0, 0, 0, 255, 100, 100, 100, 255, 255, 255, 255, 255]);
for (const mode of ['original', 'gray', 'equalize', 'contrast', 'median', 'sharpen', 'threshold']) 
    test(mode, () => 
{ 
    const out = enhance(data, 3, 1, mode); 
    assert.equal(out.length, data.length); 
    assert.equal(out[3], 255); 
    assert.equal(out[7], 255); 
    assert.equal(out[11], 255); 
    assert.deepEqual([...data], [0, 0, 0, 255, 100, 100, 100, 255, 255, 255, 255, 255]); 
});

test('contrast', () => 
    assert.deepEqual([...enhance(new Uint8ClampedArray([100, 100, 100, 255, 150, 150, 150, 255]), 2, 1, 'contrast')], [0, 0, 0, 255, 255, 255, 255, 255]));

test('fit and ROI', () => 
    {
        assert.deepEqual(fitSize(1920, 1080, 960), [960, 540]); 
        assert.deepEqual(cropRect(100, 100, true), [12, 20, 76, 60]); 
    });
    
test('CER', () => 
    { 
        assert.equal(cer('CPS843', 'CP5843'), 1 / 6); 
        assert.equal(cer('a\nb', 'a b'), 0); 
    });
