import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { analyzeGrayPixels } from '../../src/utils/imageQuality.ts';
import { enhanceRgbaPixels } from '../../src/utils/imageEnhance.ts';

const wasmPath = process.env.WFM_WASM || new URL('./target/wasm32-unknown-unknown/release/wfm_image_quality_wasm_poc.wasm', import.meta.url);
const wasmBytes = await readFile(wasmPath);
const { instance } = await WebAssembly.instantiate(wasmBytes, {});
const { memory, wfm_analyze_gray_pixels: analyzeWasm } = instance.exports;
if (!(memory instanceof WebAssembly.Memory) || typeof analyzeWasm !== 'function') {
  throw new Error('WASM exports must include memory and wfm_analyze_gray_pixels');
}
const HEAP_BASE = Math.ceil((memory.buffer.byteLength + 65536) / 65536) * 65536;

function reserve(length) {
  const inputBytes = length * Float32Array.BYTES_PER_ELEMENT;
  const outPtr = Math.ceil((HEAP_BASE + inputBytes) / 8) * 8;
  const needed = outPtr + 3 * Float64Array.BYTES_PER_ELEMENT;
  const missing = needed - memory.buffer.byteLength;
  if (missing > 0) memory.grow(Math.ceil(missing / 65536));
  return { inputPtr: HEAP_BASE, outPtr, inputBytes };
}
function wasmCopyAndAnalyze(gray, width, height) {
  const { inputPtr, outPtr, inputBytes } = reserve(gray.length);
  new Uint8Array(memory.buffer, inputPtr, inputBytes).set(
    new Uint8Array(gray.buffer, gray.byteOffset, gray.byteLength),
  );
  analyzeWasm(inputPtr, gray.length, width, height, outPtr);
  return Array.from(new Float64Array(memory.buffer, outPtr, 3));
}
function wasmAnalyzeResident(inputPtr, outPtr, length, width, height) {
  analyzeWasm(inputPtr, length, width, height, outPtr);
  return Array.from(new Float64Array(memory.buffer, outPtr, 3));
}

// Exact allocating reference matching the production implementation before
// the TypeScript optimization; retained only for repeatable before/after runs.
function analyzeGrayPixelsAllocatingReference(gray, width, height) {
  const n = Math.min(gray.length, width * height);
  if (n === 0 || width < 3 || height < 3) return { brightness: 0, contrast: 0, sharpness: 0 };
  let sum = 0;
  for (let i = 0; i < n; i++) sum += gray[i];
  const mean = sum / n;
  let varSum = 0;
  for (let i = 0; i < n; i++) varSum += (gray[i] - mean) ** 2;
  const contrast = Math.sqrt(varSum / n);
  let lapSum = 0;
  let lapCount = 0;
  const laps = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width];
      laps.push(lap);
      lapSum += lap;
      lapCount++;
    }
  }
  const lapMean = lapCount ? lapSum / lapCount : 0;
  let lapVar = 0;
  for (const lap of laps) lapVar += (lap - lapMean) ** 2;
  return { brightness: mean, contrast, sharpness: lapCount ? lapVar / lapCount : 0 };
}

function makeGray(width, height) {
  const data = new Float32Array(width * height);
  let state = 0x4b1d2a39;
  for (let i = 0; i < data.length; i++) {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    const noise = (state >>> 0) & 255;
    const x = i % width;
    const y = Math.floor(i / width);
    data[i] = Math.fround((noise * 0.55 + ((x * 7 + y * 3) % 256) * 0.45));
  }
  return data;
}
function makeRgba(width, height) {
  const data = new Uint8ClampedArray(width * height * 4);
  let state = 0x2f6e2b1;
  for (let p = 0; p < width * height; p++) {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    const base = (state >>> 0) & 255;
    const i = p * 4;
    data[i] = base;
    data[i + 1] = (base + 29) & 255;
    data[i + 2] = (base + 61) & 255;
    data[i + 3] = 255;
  }
  return data;
}
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
let blackhole = 0;
function consume(result) {
  if (Array.isArray(result)) blackhole += result[0] || 0;
  else if (result && typeof result === 'object') blackhole += result.sharpness || 0;
  else if (typeof result === 'number') blackhole += result;
}
function timeMs(fn, runs) {
  for (let i = 0; i < 3; i++) consume(fn());
  const times = [];
  for (let i = 0; i < runs; i++) {
    globalThis.gc?.();
    const start = performance.now();
    consume(fn());
    times.push(performance.now() - start);
  }
  return { medianMs: median(times), samplesMs: times.map((x) => Number(x.toFixed(3))) };
}
function timeGroup(operations, runs) {
  for (const op of operations) for (let i = 0; i < 3; i++) consume(op.run());
  const samples = Object.fromEntries(operations.map((op) => [op.name, []]));
  for (let round = 0; round < runs; round++) {
    const order = [...operations];
    const shift = round % order.length;
    order.push(...order.splice(0, shift));
    for (const op of order) {
      globalThis.gc?.();
      const start = performance.now();
      consume(op.run());
      samples[op.name].push(performance.now() - start);
    }
  }
  return Object.fromEntries(operations.map((op) => [op.name, {
    medianMs: median(samples[op.name]),
    samplesMs: samples[op.name].map((x) => Number(x.toFixed(3))),
  }]));
}
function verify(ts, candidate, tolerance = 1e-7) {
  const names = ['brightness', 'contrast', 'sharpness'];
  const values = Array.isArray(candidate) ? candidate : names.map((name) => candidate[name]);
  const diffs = names.map((name, i) => Math.abs(ts[name] - values[i]));
  const ok = diffs.every((d, i) => d <= tolerance * Math.max(1, Math.abs(ts[names[i]])));
  if (!ok) throw new Error(`parity mismatch: ts=${JSON.stringify(ts)} candidate=${JSON.stringify(values)} diffs=${diffs}`);
  return { ok, maxAbsDifference: Math.max(...diffs) };
}

const sizes = [
  { label: 'VGA-like', width: 640, height: 480 },
  { label: 'HD', width: 1280, height: 720 },
  { label: 'enhanceImageFile cap', width: 2000, height: 2000 },
];
const results = [];
for (const size of sizes) {
  const { width, height, label } = size;
  const pixels = width * height;
  const gray = makeGray(width, height);
  const resident = reserve(gray.length);
  new Uint8Array(memory.buffer, resident.inputPtr, resident.inputBytes).set(
    new Uint8Array(gray.buffer, gray.byteOffset, gray.byteLength),
  );
  const originalOutput = analyzeGrayPixelsAllocatingReference(gray, width, height);
  const productionOutput = analyzeGrayPixels(gray, width, height);
  const wasmOutput = wasmCopyAndAnalyze(gray, width, height);
  const parity = {
    productionAgainstOriginalAlgorithm: verify(originalOutput, productionOutput, 0),
    wasmAgainstProduction: verify(productionOutput, wasmOutput),
  };
  const runs = pixels >= 4_000_000 ? 5 : 9;
  const timings = timeGroup([
    { name: 'originalAllocatingTypeScriptReference', run: () => analyzeGrayPixelsAllocatingReference(gray, width, height) },
    { name: 'optimizedProductionTypeScriptAnalysis', run: () => analyzeGrayPixels(gray, width, height) },
    { name: 'wasmCopyCallRead', run: () => wasmCopyAndAnalyze(gray, width, height) },
    { name: 'wasmKernelOnlyResidentInput', run: () => wasmAnalyzeResident(resident.inputPtr, resident.outPtr, gray.length, width, height) },
  ], runs);

  const rgba = makeRgba(width, height);
  const work = new Uint8ClampedArray(rgba.length);
  const enhanceRuns = pixels >= 4_000_000 ? 3 : pixels >= 900_000 ? 5 : 7;
  const fullEnhance = timeMs(() => {
    work.set(rgba);
    enhanceRgbaPixels(work, width, height);
  }, enhanceRuns);

  results.push({
    label, width, height, pixels, inputBytes: gray.byteLength,
    parity, ...timings,
    fullExistingTypeScriptImageEnhancement: fullEnhance,
    currentTwoAnalysesAsFractionOfEnhancementApprox: Number(((2 * timings.optimizedProductionTypeScriptAnalysis.medianMs / fullEnhance.medianMs) * 100).toFixed(1)),
    estimatedAnalysisSpeedupPctFromRemovingLaplacianAllocation: Number((Math.max(0, (1 - timings.optimizedProductionTypeScriptAnalysis.medianMs / timings.originalAllocatingTypeScriptReference.medianMs) * 100)).toFixed(1)),
    estimatedEndToEndSavingsPctFromRemovingLaplacianAllocation: Number((Math.max(0, 2 * (timings.originalAllocatingTypeScriptReference.medianMs - timings.optimizedProductionTypeScriptAnalysis.medianMs) / fullEnhance.medianMs * 100)).toFixed(1)),
    estimatedEndToEndSavingsPctIfBothAnalysesUseWasmInsteadOfOptimizedTypeScript: Number((Math.max(0, 2 * (timings.optimizedProductionTypeScriptAnalysis.medianMs - timings.wasmCopyCallRead.medianMs) / fullEnhance.medianMs * 100)).toFixed(1)),
  });
  console.log(JSON.stringify(results.at(-1)));
}

const report = {
  generatedAt: new Date().toISOString(),
  runtime: { node: process.version, v8: process.versions.v8, platform: process.platform, arch: process.arch },
  wasmBytes: wasmBytes.byteLength,
  methodology: 'Median of repeated calls after 3 warmups. The original allocating TypeScript reference and optimized production TypeScript function are measured in the same rotating-order run; production parity against the reference is exact. WASM end-to-end includes copying Float32 pixels into linear memory, ABI call, and reading results; resident-kernel timing excludes transfer. Timer excludes forced GC, which runs between samples when enabled. Full image enhancement times the current TypeScript pipeline (imageEnhance.ts), not a Rust replacement. Inputs are deterministic synthetic Float32/RGBA images at sizes up to the 2000 px cap in enhanceImageFile; no user photos or records were read.',
  results,
};
await writeFile(new URL('./results.json', import.meta.url), `${JSON.stringify(report, null, 2)}\n`);
console.log(`Saved ${new URL('./results.json', import.meta.url).pathname}`);
