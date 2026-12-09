#!/usr/bin/env node
/**
 * Stickman 2D-in-3D v2 Headless Three.js Renderer
 *
 * Uses local HTTP server + Puppeteer-core + Headless Google Chrome (WebGL 2.0 via ANGLE SwiftShader)
 * to render deterministic 1080x1920 3D frames, streaming directly into FFmpeg (H.264 yuv420p + AAC audio).
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
};

function parseArgs(argv) {
  const args = {
    mode: 'final',
    fps: 30,
    timing: null,
    audio: null,
    output: null,
    testFrame: null,
    testTime: 9.0,
    frameAwal: null,
    frameTengah: null,
    frameAkhir: null,
    frameGrey: null,
    framesOnly: false,
    chrome: null,
    crf: '18',
    workers: 1,
    glScale: 0.75,
  };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    const next = () => argv[++i];
    if (k === '--mode') args.mode = next();
    else if (k === '--fps') args.fps = Number(next());
    else if (k === '--timing') args.timing = next();
    else if (k === '--audio') args.audio = next();
    else if (k === '--output') args.output = next();
    else if (k === '--test-frame') args.testFrame = next();
    else if (k === '--test-time') args.testTime = Number(next());
    else if (k === '--frame-awal') args.frameAwal = next();
    else if (k === '--frame-tengah') args.frameTengah = next();
    else if (k === '--frame-akhir') args.frameAkhir = next();
    else if (k === '--frame-grey') args.frameGrey = next();
    else if (k === '--frames-only') args.framesOnly = true;
    else if (k === '--chrome') args.chrome = next();
    else if (k === '--crf') args.crf = next();
    else if (k === '--workers') args.workers = Math.max(1, Number(next()));
    else if (k === '--gl-scale') args.glScale = Number(next());
  }
  return args;
}

function findChrome(explicitPath) {
  const candidates = [
    explicitPath,
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Tidak menemukan Chrome/Chromium headless. Set --chrome atau CHROME_PATH.');
}

function startStaticServer(rootDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (urlPath === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      const rel = urlPath === '/' ? 'scene.html' : urlPath.replace(/^\/+/, '');
      const fullPath = path.resolve(rootDir, rel);
      if (!fullPath.startsWith(rootDir) || !fs.existsSync(fullPath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(fullPath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/scene.html` });
    });
  });
}

function defaultTimeline() {
  return {
    title: 'CAHAYA DI LEMBAH',
    subtitle: 'Three.js 3D · 1080×1920',
    badge: 'SEGMENT ZERO · 2D-IN-3D v2',
    fps: 30,
    duration: 18.0,
    intro_end: 2.0,
    landmarks: {
      discovery_start: 2.0,
      discovery_end: 5.5,
      friend_start: 6.0,
      friend_end: 9.4,
      touch_start: 9.8,
      touch_time: 10.2,
      explode_time: 11.3,
      levitate_time: 13.7,
      payoff_end: 17.2,
    },
    captions: [],
  };
}

function ensureDir(filePath) {
  if (!filePath) return;
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
}

async function launchBrowserWorker(chromePath, url, cfg) {
  const browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: true,
    protocolTimeout: 120000,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--enable-unsafe-swiftshader',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--window-size=1080,1920',
    ],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
  page.on('pageerror', (err) => console.error('[PAGE ERROR]', err));
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error('[CONSOLE ERROR]', msg.text());
  });
  await page.goto(url, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => window.__SCENE_READY__ === true, { timeout: 15000 });
  const webglInfo = await page.evaluate((c) => window.initScene(c), cfg);

  async function capture(t, format = 'jpeg', quality = 0.95) {
    const mime = format === 'png' ? 'image/png' : 'image/jpeg';
    const dataUrl = await page.evaluate(
      (timeSec, m, q) => window.captureDataUrl(timeSec, m, q),
      t,
      mime,
      quality
    );
    const comma = dataUrl.indexOf(',');
    return Buffer.from(dataUrl.slice(comma + 1), 'base64');
  }

  return { browser, page, webglInfo, capture };
}

async function main() {
  const args = parseArgs(process.argv);
  const timeline = args.timing
    ? JSON.parse(fs.readFileSync(args.timing, 'utf-8'))
    : defaultTimeline();

  const fps = args.fps || timeline.fps || 30;
  const duration = timeline.duration || 18.0;
  const totalFrames = Math.round(duration * fps);
  const chromePath = findChrome(args.chrome);

  const { server, url } = await startStaticServer(__dirname);
  const workers = [];

  try {
    const cfg = { mode: args.mode, timeline, glScale: args.glScale };
    const w0 = await launchBrowserWorker(chromePath, url, cfg);
    workers.push(w0);
    console.log(`[Three.js Headless] Chrome: ${chromePath}`);
    console.log(`[Three.js Headless] WebGL : ${w0.webglInfo.version} | ${w0.webglInfo.renderer} | Shadows: ${w0.webglInfo.shadowMap} | glScale: ${args.glScale}`);

    // 1. Single Test Frame Proof Mode
    if (args.testFrame) {
      ensureDir(args.testFrame);
      const t0 = performance.now();
      const buf = await w0.capture(args.testTime, 'png');
      const dt = performance.now() - t0;
      fs.writeFileSync(args.testFrame, buf);
      console.log(`[Test Frame] Saved ${args.testFrame} (${(buf.length / 1024).toFixed(1)} KB) at t=${args.testTime}s in ${dt.toFixed(0)} ms`);
      return;
    }

    // Key inspection frame timestamps (synced to active VO caption moments)
    const L = timeline.landmarks;
    const tAwal = 1.0; // Title card over moving 3D valley + Stickman A walking in
    const tTengah = Number((L.friend_end - 0.65).toFixed(2)); // Both stickmen met around glowing crystal + active gold caption + 3D orbit
    const tAkhir = Number((L.levitate_time + 2.55).toFixed(2)); // Levitating crystal + beam + amazed stickmen + payoff caption
    const tGrey = tTengah;

    // 2. Frames-only mode (fast Grey Draft or inspection check)
    if (args.framesOnly) {
      const jobs = [
        [args.frameAwal, tAwal, 'awal'],
        [args.frameTengah, tTengah, 'tengah'],
        [args.frameAkhir, tAkhir, 'akhir'],
        [args.frameGrey, tGrey, 'grey'],
      ].filter(([p]) => Boolean(p));

      for (const [outPath, ts, label] of jobs) {
        ensureDir(outPath);
        const t0 = performance.now();
        const buf = await w0.capture(ts, 'png');
        fs.writeFileSync(outPath, buf);
        console.log(`[Frame ${label}] ${outPath} @ t=${ts}s (${(buf.length / 1024).toFixed(1)} KB, ${(performance.now() - t0).toFixed(0)} ms)`);
      }
      return;
    }

    // 3. Full Video Render piped directly to FFmpeg (+ AAC audio mux!)
    if (!args.output) {
      throw new Error('Harus menyertakan --output <file.mp4>, --test-frame, atau --frames-only');
    }
    ensureDir(args.output);

    for (let k = 1; k < args.workers; k++) {
      workers.push(await launchBrowserWorker(chromePath, url, cfg));
    }

    const fAwalIdx = Math.round(tAwal * fps);
    const fTengahIdx = Math.round(tTengah * fps);
    const fAkhirIdx = Math.round(tAkhir * fps);
    const pngTargets = new Map();
    if (args.frameAwal) pngTargets.set(fAwalIdx, args.frameAwal);
    if (args.frameTengah) pngTargets.set(fTengahIdx, args.frameTengah);
    if (args.frameAkhir) pngTargets.set(fAkhirIdx, args.frameAkhir);

    const ffArgs = [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-framerate', String(fps),
      '-i', 'pipe:0',
    ];
    if (args.audio) {
      ffArgs.push('-i', args.audio);
    }
    ffArgs.push(
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', String(args.crf),
      '-pix_fmt', 'yuv420p',
      '-r', String(fps),
    );
    if (args.audio) {
      ffArgs.push(
        '-c:a', 'aac',
        '-b:a', '192k',
        '-ar', '48000',
        '-ac', '2',
        '-shortest',
      );
    }
    ffArgs.push('-movflags', '+faststart', args.output);

    const ff = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
    let ffErr = '';
    ff.stderr.on('data', (chunk) => { ffErr += chunk.toString(); });
    const ffDone = new Promise((resolve, reject) => {
      ff.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg exited ${code}:\n${ffErr.slice(-1500)}`));
      });
    });

    const tStart = performance.now();
    console.log(`[Render] Starting ${totalFrames} frames (${duration.toFixed(2)}s @ ${fps}fps, mode=${args.mode}, workers=${workers.length})...`);

    const WCount = workers.length;
    for (let base = 0; base < totalFrames; base += WCount) {
      const batchSize = Math.min(WCount, totalFrames - base);
      const batchBufs = await Promise.all(
        Array.from({ length: batchSize }, async (_, wi) => {
          const idx = base + wi;
          const t = idx / fps;
          const jpgBuf = await workers[wi].capture(t, 'jpeg', 0.95);
          if (pngTargets.has(idx)) {
            const p = pngTargets.get(idx);
            ensureDir(p);
            fs.writeFileSync(p, await workers[wi].capture(t, 'png'));
          }
          return jpgBuf;
        })
      );

      for (const jpgBuf of batchBufs) {
        if (!ff.stdin.write(jpgBuf)) {
          await new Promise((r) => ff.stdin.once('drain', r));
        }
      }

      const done = base + batchSize;
      if (done % 90 < WCount || done === totalFrames) {
        const elapsed = (performance.now() - tStart) / 1000;
        const rate = done / elapsed;
        console.log(`  frame ${done}/${totalFrames} (${((done / totalFrames) * 100).toFixed(0)}%) · ${elapsed.toFixed(1)}s elapsed · ${rate.toFixed(1)} fps`);
      }
    }

    ff.stdin.end();
    await ffDone;
    const totalSec = (performance.now() - tStart) / 1000;
    const sz = fs.statSync(args.output).size;
    console.log(`[Done] ${args.output} (${(sz / (1024 * 1024)).toFixed(2)} MB) rendered in ${totalSec.toFixed(1)}s`);
  } finally {
    await Promise.all(workers.map((w) => w.browser.close().catch(() => {})));
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
