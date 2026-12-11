import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import readline from 'readline';
import { fileURLToPath } from 'url';
import { createCanvas, loadImage } from 'canvas';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ML_DIR = path.resolve(__dirname, '..', '..', 'ml');
const ARTIFACTS_DIR = path.join(ML_DIR, 'artifacts');
const DEFAULT_MODEL_PATH = path.join(ARTIFACTS_DIR, 'brahmi_classifier.onnx');
const DEFAULT_LABELS_PATH = path.join(ARTIFACTS_DIR, 'labels.json');
const DEFAULT_METRICS_PATH = path.join(ARTIFACTS_DIR, 'metrics_summary.json');
const PYTHON_BRIDGE_PATH = path.join(ML_DIR, 'onnx_bridge.py');

const IMG_SIZE = 64;
const MARGIN_RATIO = 0.15;

let cachedOrt = null;
let cachedRuntimeKind = null; // 'node' | 'web' | 'python-bridge'
let cachedSession = null;
let cachedBridge = null;
let cachedLabels = null;
let cachedModelMtime = 0;

function resolvePythonExecutable() {
  const candidates = [
    path.join(ML_DIR, '.venv', 'Scripts', 'python.exe'),
    path.join(ML_DIR, '.venv', 'bin', 'python'),
    process.env.BRAHMI_PYTHON_BIN || '',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

function createPythonOnnxBridge(modelPath) {
  const pythonBin = resolvePythonExecutable();
  const child = spawn(pythonBin, [PYTHON_BRIDGE_PATH, modelPath], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let nextId = 1;
  const pending = new Map();
  let stderrBuf = '';
  let closed = false;

  const rejectAll = (err) => {
    closed = true;
    for (const { reject } of pending.values()) reject(err);
    pending.clear();
  };

  let resolveReady;
  let rejectReady;
  const readyPromise = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });

  const rl = readline.createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.ready) {
      resolveReady();
      return;
    }
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    if (msg.error) {
      entry.reject(new Error(msg.error));
    } else {
      const buf = Buffer.from(msg.logitsB64, 'base64');
      const floats = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
      entry.resolve(floats);
    }
  });

  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString();
    if (stderrBuf.length > 2000) stderrBuf = stderrBuf.slice(-2000);
  });

  child.on('error', (err) => {
    rejectReady(err);
    rejectAll(err);
    if (cachedBridge?.child === child) cachedBridge = null;
  });

  child.on('exit', (code) => {
    const err = new Error(`Brahmi ONNX bridge exited (code ${code}): ${stderrBuf.trim()}`);
    rejectReady(err);
    rejectAll(err);
    if (cachedBridge?.child === child) cachedBridge = null;
  });

  return {
    child,
    isClosed: () => closed,
    async run(float32Data, shape) {
      await readyPromise;
      if (closed) throw new Error('Brahmi ONNX bridge is closed.');
      const id = nextId++;
      const dataB64 = Buffer.from(
        float32Data.buffer,
        float32Data.byteOffset,
        float32Data.byteLength
      ).toString('base64');
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        child.stdin.write(`${JSON.stringify({ id, shape, dataB64 })}\n`);
      });
    },
    close() {
      if (!closed) {
        closed = true;
        child.kill();
      }
    },
  };
}

export function closeBrahmiRuntime() {
  if (cachedBridge) {
    cachedBridge.close();
    cachedBridge = null;
  }
}

process.once('exit', closeBrahmiRuntime);

export function isBrahmiModelAvailable(
  modelPath = DEFAULT_MODEL_PATH,
  labelsPath = DEFAULT_LABELS_PATH
) {
  return fs.existsSync(modelPath) && fs.existsSync(labelsPath);
}

export function getBrahmiModelInfo() {
  const available = isBrahmiModelAvailable();
  if (!available) {
    return { available: false, classes: 0, modelName: null, labels: [] };
  }
  const labels = JSON.parse(fs.readFileSync(DEFAULT_LABELS_PATH, 'utf-8'));
  let metrics = null;
  if (fs.existsSync(DEFAULT_METRICS_PATH)) {
    try {
      metrics = JSON.parse(fs.readFileSync(DEFAULT_METRICS_PATH, 'utf-8'));
    } catch {
      metrics = null;
    }
  }
  return {
    available: true,
    modelName: metrics?.best_model || 'MobileNetV3',
    classes: labels.length,
    imgSize: metrics?.img_size || IMG_SIZE,
    testAccuracy: metrics?.models?.[metrics?.best_model]?.test?.accuracy ?? null,
    labels: labels.map((l) => ({
      index: l.index,
      phonetic: l.phonetic,
      sinhala: l.sinhala,
      folder: l.folder,
    })),
  };
}

async function getRuntimeAndLabels(
  modelPath = DEFAULT_MODEL_PATH,
  labelsPath = DEFAULT_LABELS_PATH
) {
  if (!isBrahmiModelAvailable(modelPath, labelsPath)) {
    throw new Error('Brahmi ONNX model artifacts not found in ml/artifacts/.');
  }

  const stat = fs.statSync(modelPath);
  if (!cachedRuntimeKind) {
    try {
      cachedOrt = await import('onnxruntime-node');
      cachedRuntimeKind = 'node';
    } catch {
      try {
        const webMod = await import('onnxruntime-web');
        cachedOrt = webMod.default || webMod;
        if (cachedOrt.env?.wasm) {
          cachedOrt.env.wasm.numThreads = 1;
        }
        cachedRuntimeKind = 'web';
      } catch {
        if (!fs.existsSync(PYTHON_BRIDGE_PATH)) {
          throw new Error(
            'No ONNX runtime available. Install onnxruntime-node/onnxruntime-web or set up ml/.venv.'
          );
        }
        cachedRuntimeKind = 'python-bridge';
      }
    }
  }

  const needsReload = cachedModelMtime !== stat.mtimeMs;
  if (needsReload || !cachedLabels) {
    cachedLabels = JSON.parse(fs.readFileSync(labelsPath, 'utf-8'));
    cachedModelMtime = stat.mtimeMs;
  }

  if (cachedRuntimeKind === 'node') {
    if (!cachedSession || needsReload) {
      cachedSession = await cachedOrt.InferenceSession.create(modelPath, {
        executionProviders: ['cpu'],
      });
    }
    return {
      labels: cachedLabels,
      async runBatch(batchData, shape) {
        const inputTensor = new cachedOrt.Tensor('float32', batchData, shape);
        const outputs = await cachedSession.run({ input: inputTensor });
        return outputs.logits.data;
      },
    };
  }

  if (cachedRuntimeKind === 'web') {
    if (!cachedSession || needsReload) {
      const modelBytes = new Uint8Array(fs.readFileSync(modelPath));
      cachedSession = await cachedOrt.InferenceSession.create(modelBytes, {
        executionProviders: ['wasm'],
      });
    }
    return {
      labels: cachedLabels,
      async runBatch(batchData, shape) {
        const inputTensor = new cachedOrt.Tensor('float32', batchData, shape);
        const outputs = await cachedSession.run({ input: inputTensor });
        return outputs.logits.data;
      },
    };
  }

  // Tier 3: Persistent local Python onnxruntime worker (ml/.venv)
  if (!cachedBridge || cachedBridge.isClosed() || needsReload) {
    if (cachedBridge) cachedBridge.close();
    cachedBridge = createPythonOnnxBridge(modelPath);
  }
  return {
    labels: cachedLabels,
    runBatch: (batchData, shape) => cachedBridge.run(batchData, shape),
  };
}

function otsuThresholdGray(gray) {
  const hist = new Int32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;

  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let maxBetween = 0;
  let threshold = 180;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxBetween) {
      maxBetween = between;
      threshold = t;
    }
  }
  return threshold;
}

function loadGrayscaleOnWhite(img) {
  // Downscale very large images to <=1024px so connected-component segmentation stays <30ms
  const MAX_DIM = 1024;
  const scale = Math.min(1, MAX_DIM / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  const rgba = ctx.getImageData(0, 0, width, height).data;
  const gray = new Uint8Array(width * height);
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
    gray[p] = Math.round(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
  }

  // Auto-invert only if image clearly has a dark background with bright carved strokes
  let borderDark = 0;
  let borderTotal = 0;
  for (let x = 0; x < width; x++) {
    if (gray[x] < 90) borderDark++;
    if (gray[(height - 1) * width + x] < 90) borderDark++;
    borderTotal += 2;
  }
  for (let y = 1; y < height - 1; y++) {
    if (gray[y * width] < 90) borderDark++;
    if (gray[y * width + (width - 1)] < 90) borderDark++;
    borderTotal += 2;
  }

  if (borderTotal > 0 && borderDark / borderTotal > 0.7) {
    for (let i = 0; i < gray.length; i++) gray[i] = 255 - gray[i];
  }

  return { gray, width, height };
}

function computeFullInkBbox(gray, width, height, threshold = 235) {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (gray[row + x] < threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < x0 || y1 < y0) {
    return null;
  }
  return { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

function findConnectedComponents(gray, width, height, threshold) {
  const visited = new Uint8Array(width * height);
  const components = [];
  const queue = new Int32Array(width * height);

  const minArea = Math.max(10, Math.floor(width * height * 0.0002));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const startIdx = y * width + x;
      if (visited[startIdx] || gray[startIdx] >= threshold) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;

      let x0 = x;
      let x1 = x;
      let y0 = y;
      let y1 = y;
      let area = 0;

      while (head < tail) {
        const cur = queue[head++];
        const cy = Math.floor(cur / width);
        const cx = cur - cy * width;
        area++;
        if (cx < x0) x0 = cx;
        if (cx > x1) x1 = cx;
        if (cy < y0) y0 = cy;
        if (cy > y1) y1 = cy;

        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= height) continue;
          const nRow = ny * width;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = nRow + nx;
            if (!visited[nIdx] && gray[nIdx] < threshold) {
              visited[nIdx] = 1;
              queue[tail++] = nIdx;
            }
          }
        }
      }

      const bw = x1 - x0 + 1;
      const bh = y1 - y0 + 1;
      if (area >= minArea && (bw >= 3 || bh >= 3)) {
        components.push({ x0, y0, x1: x1 + 1, y1: y1 + 1, area });
      }
    }
  }

  return components;
}

function mergeFragmentBoxes(boxes) {
  if (boxes.length <= 1) return boxes;
  const merged = boxes.map((b) => ({ ...b }));
  let changed = true;

  while (changed) {
    changed = false;
    for (let i = 0; i < merged.length; i++) {
      for (let j = i + 1; j < merged.length; j++) {
        const a = merged[i];
        const b = merged[j];
        const aw = a.x1 - a.x0;
        const ah = a.y1 - a.y0;
        const bw = b.x1 - b.x0;
        const bh = b.y1 - b.y0;

        const overlapX = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
        const overlapY = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
        const minW = Math.max(1, Math.min(aw, bw));
        const maxH = Math.max(ah, bh);

        const gapX = Math.max(0, Math.max(a.x0 - b.x1, b.x0 - a.x1));
        const gapY = Math.max(0, Math.max(a.y0 - b.y1, b.y0 - a.y1));

        // Merge stacked strokes / diacritics (significant X overlap + small Y gap)
        const stackedFragment = overlapX >= minW * 0.25 && gapY <= maxH * 0.45;
        // Merge tiny overlapping or near-touching fragments
        const touchingFragment =
          overlapY > 0 && gapX <= Math.max(2, Math.min(aw, bw) * 0.12);

        if (stackedFragment || touchingFragment) {
          a.x0 = Math.min(a.x0, b.x0);
          a.y0 = Math.min(a.y0, b.y0);
          a.x1 = Math.max(a.x1, b.x1);
          a.y1 = Math.max(a.y1, b.y1);
          a.area += b.area;
          merged.splice(j, 1);
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
  }
  return merged;
}

function detectEstampageBand(gray, width, height, rawComponents) {
  // Detect a classic epigraphy ink-rubbing (estampage): a wide solid dark strip on a white page
  // containing white carved Brahmi letters inside it (e.g. Inscriptions of Ceylon plates like 869.jpg).
  let bestBand = null;
  for (const c of rawComponents) {
    const bw = c.x1 - c.x0;
    const bh = c.y1 - c.y0;
    const fillRatio = c.area / Math.max(1, bw * bh);
    if (bw >= width * 0.35 && bh >= 24 && bw / bh >= 1.8 && fillRatio >= 0.4) {
      if (!bestBand || c.area > bestBand.area) {
        bestBand = c;
      }
    }
  }
  if (!bestBand) return null;

  const bx0 = bestBand.x0;
  const by0 = bestBand.y0;
  const bw = bestBand.x1 - bestBand.x0;
  const bh = bestBand.y1 - bestBand.y0;

  // Build an inverted grayscale buffer for the band interior (white carved strokes -> black ink)
  const bandGray = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    const srcRow = (by0 + y) * width + bx0;
    const dstRow = y * bw;
    for (let x = 0; x < bw; x++) {
      bandGray[dstRow + x] = 255 - gray[srcRow + x];
    }
  }

  const bandOtsu = otsuThresholdGray(bandGray);
  const bandThresh = Math.min(200, Math.max(90, bandOtsu));
  const innerRaw = findConnectedComponents(bandGray, bw, bh, bandThresh);

  // Filter out jagged white notches touching the outer perimeter of the black rubbing strip
  // and tiny rock-grain pinholes.
  const minGlyphH = Math.max(8, Math.round(bh * 0.18));
  const innerGlyphs = innerRaw.filter((g) => {
    const gw = g.x1 - g.x0;
    const gh = g.y1 - g.y0;
    const touchesPerimeter = g.x0 <= 1 || g.y0 <= 1 || g.x1 >= bw - 1 || g.y1 >= bh - 1;
    if (touchesPerimeter) return false;
    return gh >= minGlyphH && gw >= 3 && gw <= bh * 2.2;
  });

  if (innerGlyphs.length < 2) return null;

  // Prepare an inverted full-size grayscale buffer for clean black-on-white glyph cropping
  const invertedFull = new Uint8Array(width * height).fill(255);
  for (let y = 0; y < bh; y++) {
    const dstRow = (by0 + y) * width + bx0;
    const srcRow = y * bw;
    for (let x = 0; x < bw; x++) {
      invertedFull[dstRow + x] = bandGray[srcRow + x];
    }
  }

  const shifted = innerGlyphs.map((g) => ({
    x0: bx0 + g.x0,
    y0: by0 + g.y0,
    x1: bx0 + g.x1,
    y1: by0 + g.y1,
    area: g.area,
  }));

  return { activeGray: invertedFull, components: shifted };
}

function segmentGlyphBoxes(gray, width, height, mode = 'auto') {
  const fullBox = computeFullInkBbox(gray, width, height, 235);
  if (!fullBox) {
    return { mode: 'single', lines: [], activeGray: gray };
  }

  if (mode === 'single') {
    return { mode: 'single', lines: [[fullBox]], activeGray: gray };
  }

  const otsu = otsuThresholdGray(gray);
  const segThreshold = Math.min(235, Math.max(110, otsu));
  const rawComponents = findConnectedComponents(gray, width, height, segThreshold);

  // Check for white-on-black ink rubbing (estampage) inside a white page
  const estampage = detectEstampageBand(gray, width, height, rawComponents);
  const activeGray = estampage ? estampage.activeGray : gray;
  const workingComponents = estampage ? estampage.components : rawComponents;

  if (workingComponents.length <= 1) {
    return { mode: 'single', lines: [[fullBox]], activeGray };
  }

  const merged = mergeFragmentBoxes(workingComponents);
  if (merged.length <= 1) {
    return { mode: 'single', lines: [[fullBox]], activeGray };
  }

  // Protect single cropped glyphs with detached strokes (e.g., Early Brahmi 'I - ඉ' 3 dots)
  const fullW = fullBox.x1 - fullBox.x0;
  const fullH = fullBox.y1 - fullBox.y0;
  const aspectRatio = fullW / Math.max(1, fullH);
  if (!estampage && mode === 'auto' && merged.length <= 4 && aspectRatio <= 1.45) {
    return { mode: 'single', lines: [[fullBox]], activeGray };
  }

  // Group boxes into horizontal reading lines
  const sortedByY = [...merged].sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
  const lines = [];
  for (const box of sortedByY) {
    const cy = (box.y0 + box.y1) / 2;
    const bh = box.y1 - box.y0;
    let placed = false;

    for (const line of lines) {
      const lineCy =
        line.reduce((acc, item) => acc + (item.y0 + item.y1) / 2, 0) / line.length;
      const lineH = Math.max(...line.map((item) => item.y1 - item.y0));
      if (Math.abs(cy - lineCy) <= Math.max(bh, lineH) * 0.6) {
        line.push(box);
        placed = true;
        break;
      }
    }
    if (!placed) lines.push([box]);
  }

  for (const line of lines) {
    line.sort((a, b) => a.x0 - b.x0);
  }

  // Cap extreme noisy photos to top 80 largest components to avoid runaway latency
  const totalCount = lines.reduce((sum, l) => sum + l.length, 0);
  if (totalCount > 80) {
    return { mode: 'single', lines: [[fullBox]], activeGray };
  }

  return { mode: 'multi', lines, activeGray };
}

function cropBoxToTensorSlice(gray, imgW, box, imgSize = IMG_SIZE, marginRatio = MARGIN_RATIO) {
  const bw = Math.max(1, box.x1 - box.x0);
  const bh = Math.max(1, box.y1 - box.y0);

  // Build exact grayscale crop canvas
  const cropCanvas = createCanvas(bw, bh);
  const cropCtx = cropCanvas.getContext('2d');
  const cropImgData = cropCtx.createImageData(bw, bh);
  const dst = cropImgData.data;

  for (let y = 0; y < bh; y++) {
    const srcRow = (box.y0 + y) * imgW + box.x0;
    const dstRow = y * bw * 4;
    for (let x = 0; x < bw; x++) {
      const g = gray[srcRow + x];
      const di = dstRow + x * 4;
      dst[di] = g;
      dst[di + 1] = g;
      dst[di + 2] = g;
      dst[di + 3] = 255;
    }
  }
  cropCtx.putImageData(cropImgData, 0, 0);

  // Aspect-preserving square pad with 15% white margin (matches ml/preprocessing.py)
  const side = Math.max(bw, bh);
  const pad = Math.max(2, Math.round(side * marginRatio));
  const squareSize = side + 2 * pad;

  const squareCanvas = createCanvas(squareSize, squareSize);
  const squareCtx = squareCanvas.getContext('2d');
  squareCtx.fillStyle = '#ffffff';
  squareCtx.fillRect(0, 0, squareSize, squareSize);
  const offsetX = Math.floor((squareSize - bw) / 2);
  const offsetY = Math.floor((squareSize - bh) / 2);
  squareCtx.drawImage(cropCanvas, offsetX, offsetY);

  // Resize to 64x64 with high-quality resampling
  const outCanvas = createCanvas(imgSize, imgSize);
  const outCtx = outCanvas.getContext('2d');
  outCtx.fillStyle = '#ffffff';
  outCtx.fillRect(0, 0, imgSize, imgSize);
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(squareCanvas, 0, 0, squareSize, squareSize, 0, 0, imgSize, imgSize);

  const outRgba = outCtx.getImageData(0, 0, imgSize, imgSize).data;
  const tensorSlice = new Float32Array(imgSize * imgSize);
  for (let p = 0, i = 0; p < tensorSlice.length; p++, i += 4) {
    const g = 0.299 * outRgba[i] + 0.587 * outRgba[i + 1] + 0.114 * outRgba[i + 2];
    tensorSlice[p] = 1.0 - g / 255.0; // Invert: ink=1.0, white bg=0.0
  }
  return tensorSlice;
}

function softmax(logits, offset, length) {
  let maxVal = -Infinity;
  for (let i = 0; i < length; i++) {
    const v = logits[offset + i];
    if (v > maxVal) maxVal = v;
  }
  const exps = new Float32Array(length);
  let sum = 0;
  for (let i = 0; i < length; i++) {
    const e = Math.exp(logits[offset + i] - maxVal);
    exps[i] = e;
    sum += e;
  }
  for (let i = 0; i < length; i++) {
    exps[i] /= sum || 1;
  }
  return exps;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Run Brahmi ONNX recognition on a single glyph or multi-character inscription image.
 *
 * @param {string} imagePath - Path to image file (PNG/JPG/BMP/etc.)
 * @param {{ mode?: 'auto' | 'single' | 'multi' }} [options]
 */
export async function classifyBrahmiImage(imagePath, options = {}) {
  const { runBatch, labels } = await getRuntimeAndLabels();
  const img = await loadImage(fs.readFileSync(imagePath));
  const { gray, width, height } = loadGrayscaleOnWhite(img);

  const { mode, lines, activeGray } = segmentGlyphBoxes(gray, width, height, options.mode || 'auto');
  const flatBoxes = [];
  const lineRanges = [];

  for (const line of lines) {
    const start = flatBoxes.length;
    for (const box of line) flatBoxes.push(box);
    lineRanges.push({ start, count: line.length });
  }

  if (flatBoxes.length === 0) {
    return {
      text: '',
      phoneticText: '',
      confidence: 0,
      engine: 'brahmi-onnx',
      mode,
      glyphs: [],
    };
  }

  const batchSize = flatBoxes.length;
  const planeSize = IMG_SIZE * IMG_SIZE;
  const batchData = new Float32Array(batchSize * planeSize);
  for (let i = 0; i < batchSize; i++) {
    const slice = cropBoxToTensorSlice(activeGray, width, flatBoxes[i], IMG_SIZE, MARGIN_RATIO);
    batchData.set(slice, i * planeSize);
  }

  const logits = await runBatch(batchData, [batchSize, 1, IMG_SIZE, IMG_SIZE]);
  const numClasses = labels.length;

  const glyphs = [];
  for (let i = 0; i < batchSize; i++) {
    const probs = softmax(logits, i * numClasses, numClasses);
    const ranked = [];
    for (let c = 0; c < numClasses; c++) {
      ranked.push({ index: c, prob: probs[c] });
    }
    ranked.sort((a, b) => b.prob - a.prob);
    const top3 = ranked.slice(0, 3).map(({ index, prob }) => ({
      index,
      sinhala: labels[index].sinhala,
      phonetic: labels[index].phonetic,
      folder: labels[index].folder,
      confidence: Math.round(prob * 1000) / 10,
    }));

    const best = top3[0];
    const box = flatBoxes[i];
    glyphs.push({
      sinhala: best.sinhala,
      phonetic: best.phonetic,
      folder: best.folder,
      confidence: best.confidence,
      top3,
      bbox: { x: box.x0, y: box.y0, width: box.x1 - box.x0, height: box.y1 - box.y0 },
    });
  }

  // Assemble Sinhala text & phonetic text preserving lines and word gaps
  const sinhalaLines = [];
  const phoneticLines = [];

  for (const { start, count } of lineRanges) {
    const lineGlyphs = glyphs.slice(start, start + count);
    const widths = lineGlyphs.map((g) => g.bbox.width);
    const gaps = [];
    for (let i = 1; i < lineGlyphs.length; i++) {
      const prev = lineGlyphs[i - 1].bbox;
      const cur = lineGlyphs[i].bbox;
      gaps.push(Math.max(0, cur.x - (prev.x + prev.width)));
    }
    const medWidth = median(widths);
    const medGap = median(gaps);
    const spaceThreshold =
      gaps.length >= 2 ? Math.max(medWidth * 0.65, medGap * 1.8) : medWidth * 0.9;

    let sLine = '';
    let pLine = '';
    for (let i = 0; i < lineGlyphs.length; i++) {
      if (i > 0) {
        const gap = gaps[i - 1];
        if (gap > spaceThreshold) {
          sLine += ' ';
          pLine += '   ';
        } else {
          pLine += ' ';
        }
      }
      sLine += lineGlyphs[i].sinhala;
      pLine += lineGlyphs[i].phonetic;
    }
    sinhalaLines.push(sLine);
    phoneticLines.push(pLine);
  }

  const avgConfidence = Math.round(
    glyphs.reduce((sum, g) => sum + g.confidence, 0) / glyphs.length
  );

  return {
    text: sinhalaLines.join('\n'),
    phoneticText: phoneticLines.join('\n'),
    confidence: avgConfidence,
    engine: 'brahmi-onnx',
    mode,
    glyphs,
  };
}
