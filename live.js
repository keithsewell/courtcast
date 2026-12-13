/* CourtCast Live Lab 0.8 — on-device ball/hoop detection + shot engine v2 + instant audio. */
(() => {
  const $ = id => document.getElementById(id);
  const v = $('video'), overlay = $('overlay'), og = overlay.getContext('2d');
  const ORT_BASE = window.ORT_BASE || 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
  const MODELS = { full: { url: 'models/ball-hoop-test-640.onnx', size: 640 }, fast: { url: 'models/ball-hoop-test-320.onnx', size: 320 } };
  const sessions = {}; let backend = '', fastLoading = null;
  let stream = null, fileUrl = null, running = false, busy = false, runId = 0;
  let engine = new ShotEngineV2(), lastDets = [], trail = [], history = [];
  let nFrames = 0, infMs = 0, lastPerf = 0, fpsCount = 0, fpsT = 0, fps = 0, hoopFull = null, frameNo = 0;
  // Dark mini-ball tracker: background subtraction around the hoop (the model is only trained on orange balls)
  const dcan = document.createElement('canvas'), dg = dcan.getContext('2d', { willReadFrequently: true });
  const dark = { bg: null, region: null, hx: 0, hy: 0 };
  function darkRegion(h) {
    const W = v.videoWidth, H = v.videoHeight;
    const x0 = Math.max(0, h.x - 4.5 * h.w), y0 = Math.max(0, h.y - 4 * h.h), x1 = Math.min(W, h.x + 4.5 * h.w), y1 = Math.min(H, h.y + 3 * h.h);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function darkDetect(h) {
    // Re-anchor the region (and reset the background) only when the hoop really moves
    if (!dark.region || Math.hypot(h.x - dark.hx, h.y - dark.hy) > 0.5 * h.w) { dark.region = darkRegion(h); dark.hx = h.x; dark.hy = h.y; dark.bg = null; }
    const R = dark.region, sc = Math.min(1, 320 / Math.max(R.w, R.h)), w = Math.max(1, Math.round(R.w * sc)), hh = Math.max(1, Math.round(R.h * sc));
    if (dcan.width !== w || dcan.height !== hh) { dcan.width = w; dcan.height = hh; dark.bg = null; }
    dg.drawImage(v, R.x, R.y, R.w, R.h, 0, 0, w, hh);
    const px = dg.getImageData(0, 0, w, hh).data, n = w * hh, g = new Float32Array(n), mask = new Uint8Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * px[j] + 0.587 * px[j + 1] + 0.114 * px[j + 2];
    if (!dark.bg) { dark.bg = g; return []; }
    const bg = dark.bg;
    for (let i = 0; i < n; i++) { mask[i] = (bg[i] - g[i] > 35 && g[i] < 90) ? 1 : 0; bg[i] += (mask[i] ? 0.015 : 0.05) * (g[i] - bg[i]); } // dark things that stop moving fade into the background
    const minD = 0.15 * h.w * sc, maxD = 0.8 * h.w * sc, q = new Int32Array(n), out = [];
    for (let i = 0; i < n; i++) {
      if (!mask[i]) continue;
      let head = 0, tail = 1, sx = 0, sy = 0, mnx = w, mny = hh, mxx = 0, mxy = 0; q[0] = i; mask[i] = 0;
      while (head < tail) { const k = q[head++], x = k % w, y = (k / w) | 0; sx += x; sy += y; if (x < mnx) mnx = x; if (x > mxx) mxx = x; if (y < mny) mny = y; if (y > mxy) mxy = y;
        if (x > 0 && mask[k - 1]) { mask[k - 1] = 0; q[tail++] = k - 1; } if (x < w - 1 && mask[k + 1]) { mask[k + 1] = 0; q[tail++] = k + 1; }
        if (y > 0 && mask[k - w]) { mask[k - w] = 0; q[tail++] = k - w; } if (y < hh - 1 && mask[k + w]) { mask[k + w] = 0; q[tail++] = k + w; } }
      const bw = mxx - mnx + 1, bh = mxy - mny + 1, d = Math.max(bw, bh);
      if (d < minD || d > maxD || bw / bh < 0.5 || bw / bh > 2 || tail / (bw * bh) < 0.45) continue;
      out.push({ cls: 0, conf: Math.max(0.35, 0.9 - 1.2 * Math.abs(d / sc / h.w - 0.45)), x: R.x + (sx / tail) / sc, y: R.y + (sy / tail) / sc, w: bw / sc, h: bh / sc });
    }
    return out;
  }
  let hoopBusy = false, pendingHoop = null;
  let audioCtx = null, clips = new Map(), muted = false, source = null, run = 0;
  const ann = new CourtCastAnnouncer(() => audioCtx, t => aStatus(t));
  const annOn = () => $('announcer').value !== 'david';
  const state = t => $('state').textContent = t, perf = t => $('perf').textContent = t, aStatus = t => $('audioStatus').textContent = t;

  // ---------- Model ----------
  async function loadModels() {
    ort.env.wasm.wasmPaths = ORT_BASE;
    ort.env.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency || 2);
    const tries = (('gpu' in navigator) && !window.FORCE_WASM) ? [['webgpu'], ['wasm']] : [['wasm']];
    for (const ep of tries) {
      try {
        sessions.full = await ort.InferenceSession.create(MODELS.full.url, { executionProviders: ep, graphOptimizationLevel: 'all' });
        backend = ep[0]; break;
      } catch (e) { console.warn('Backend failed', ep, e); }
    }
    if (!backend) { state('MODEL FAILED'); perf('Could not load the detection model on this browser.'); return; }
    // Warm up so the first real frame isn't slow
    await sessions.full.run({ [sessions.full.inputNames[0]]: new ort.Tensor('float32', new Float32Array(3 * 640 * 640), [1, 3, 640, 640]) });
    state('READY · ' + backend.toUpperCase()); $('start').disabled = false;
  }

  const prep = document.createElement('canvas'), pg = prep.getContext('2d', { willReadFrequently: true });
  // Run the model on a region (sx,sy,sw,sh) of the video. Returns detections in video pixels.
  async function detect(kind, sx, sy, sw, sh) {
    const S = MODELS[kind].size, sess = sessions[kind];
    prep.width = S; prep.height = S;
    const r = S / Math.max(sw, sh), dw = Math.round(sw * r), dh = Math.round(sh * r);
    pg.fillStyle = 'rgb(114,114,114)'; pg.fillRect(0, 0, S, S);
    pg.drawImage(v, sx, sy, sw, sh, 0, 0, dw, dh);
    const px = pg.getImageData(0, 0, S, S).data, n = S * S, f = new Float32Array(3 * n);
    for (let i = 0, j = 0; i < n; i++, j += 4) { f[i] = px[j] / 255; f[i + n] = px[j + 1] / 255; f[i + 2 * n] = px[j + 2] / 255; }
    const t0 = performance.now();
    const out = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', f, [1, 3, S, S]) });
    infMs = infMs * 0.8 + (performance.now() - t0) * 0.2;
    const o = out[sess.outputNames[0]], d = o.data, A = o.dims[2], nc = o.dims[1] - 4;
    const dets = [];
    for (let c = 0; c < nc; c++) {
      const cand = [];
      for (let a = 0; a < A; a++) { const sc = d[(4 + c) * A + a]; if (sc > 0.15) cand.push({ cls: c, conf: sc, x: d[a], y: d[A + a], w: d[2 * A + a], h: d[3 * A + a] }); }
      cand.sort((p, q) => q.conf - p.conf);
      const keep = [];
      for (const b of cand) { if (keep.length >= 3) break; if (keep.every(k => iou(k, b) < 0.5)) keep.push(b); }
      for (const b of keep) dets.push({ cls: c, conf: b.conf, x: sx + b.x / r, y: sy + b.y / r, w: b.w / r, h: b.h / r });
    }
    return dets;
  }
  function iou(a, b) {
    const x1 = Math.max(a.x - a.w / 2, b.x - b.w / 2), y1 = Math.max(a.y - a.h / 2, b.y - b.h / 2), x2 = Math.min(a.x + a.w / 2, b.x + b.w / 2), y2 = Math.min(a.y + a.h / 2, b.y + b.h / 2);
    const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1); return i / (a.w * a.h + b.w * b.h - i + 1e-6);
  }

  // ---------- Frame loop ----------
  async function processFrame(token) {
    if (!running || token !== runId || busy || v.readyState < 2) return;
    busy = true; const tFrame = performance.now();
    try {
      const W = v.videoWidth, H = v.videoHeight;
      let dets;
      if ($('ballMode').value === 'dark') {
        // Model finds the hoop now and then (in the background); motion tracking follows the dark ball every frame.
        if ((!hoopFull || (frameNo % 90 === 0 && engine.phase === 'idle' && engine.balls.length === 0)) && !hoopBusy) { hoopBusy = true; detect('full', 0, 0, W, H).then(md => { const hp = md.filter(d => d.cls === 1 && d.conf > 0.45).sort((a, b) => b.conf - a.conf)[0]; if (hp) { hoopFull = hp; pendingHoop = hp; } }).catch(e => console.warn(e)).finally(() => hoopBusy = false); }
        dets = hoopFull ? darkDetect(hoopFull) : [];
        if (pendingHoop) { dets.push({ ...pendingHoop }); pendingHoop = null; }
      } else {
      if ($('fast').checked && !sessions.fast && !fastLoading) { fastLoading = ort.InferenceSession.create(MODELS.fast.url, { executionProviders: [backend], graphOptimizationLevel: 'all' }).then(x => sessions.fast = x).catch(e => console.warn(e)); }
      const useFast = $('fast').checked && sessions.fast && hoopFull && frameNo % 30 !== 0;
      if (useFast) {
        const side = Math.min(W, H, Math.max(320, Math.round(Math.max(9 * hoopFull.w, 8 * hoopFull.h))));
        const x0 = Math.max(0, Math.min(W - side, hoopFull.x - side / 2)), y0 = Math.max(0, Math.min(H - side, hoopFull.y - 0.6 * side));
        dets = await detect('fast', x0, y0, side, side);
      } else dets = await detect('full', 0, 0, W, H);
      }
      if (token !== runId) return;
      const hoop = dets.filter(d => d.cls === 1 && d.conf > 0.45).sort((a, b) => b.conf - a.conf)[0];
      if (hoop && $('ballMode').value !== 'dark') hoopFull = hoop;
      frameNo++;
      // Use the video's own clock for files so timing stays true even if we skip frames
      const t = stream ? tFrame : v.currentTime * 1000;
      for (const e of engine.update(dets, t)) onEvent(e, tFrame);
      lastDets = dets;
      if (annOn()) ann.tick(engine.phase === 'idle');
      const ball = dets.filter(d => d.cls === 0).sort((a, b) => b.conf - a.conf)[0];
      if (ball && ball.conf > 0.25) { trail.push(ball); if (trail.length > 14) trail.shift(); } else if (frameNo % 3 === 0) trail.shift();
      nFrames++; fpsCount++;
      const now = performance.now();
      if (now - fpsT > 1000) { fps = fpsCount * 1000 / (now - fpsT); fpsCount = 0; fpsT = now; }
      if (now - lastPerf > 250) { draw(); perf(`${backend.toUpperCase()} · ${$('ballMode').value === 'dark' ? 'dark-ball' : $('fast').checked ? 'fast' : 'full'} mode · ${Math.round(infMs)} ms per frame · ${fps.toFixed(0)} frames/sec analyzed · hoop ${engine.hoop ? 'locked' : 'searching…'}`); state(engine.hoop ? 'LIVE · HOOP LOCKED' : 'LIVE · FINDING HOOP'); lastPerf = now; }
      else draw();
    } catch (e) { console.error(e); state('ERROR'); perf(e.message); }
    finally { busy = false; }
  }
  function schedule(token) {
    if (!running || token !== runId) return;
    const next = () => { processFrame(token).then(() => schedule(token)); };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(next); else requestAnimationFrame(next);
  }

  // ---------- Events, scoreboard ----------
  function onEvent(e, tFrame) {
    if (e.type === 'shot') { $('call').textContent = 'Shot goes up…'; if ($('callShots').checked) annOn() ? ann.shot() : play('attempt', tFrame); return; }
    history.push({ type: e.type, src: 'auto', time: new Date().toLocaleTimeString() });
    $('call').textContent = e.type === 'make' ? 'BANG! Count it!' : 'No good!';
    $('call').style.color = e.type === 'make' ? '#c5ff4a' : '#ff8a7a';
    const prevRun = run; run = e.type === 'make' ? (run > 0 ? run + 1 : 1) : (run < 0 ? run - 1 : -1);
    render();
    const makes = history.filter(h => h.type === 'make').length, attempts = history.filter(h => h.type === 'make' || h.type === 'miss').length;
    if (annOn()) ann.result(e.type, { makes, attempts, run, prevRun }); else play(e.type, tFrame);
  }
  function render() {
    const m = history.filter(h => h.type === 'make').length, x = history.filter(h => h.type === 'miss').length;
    $('makes').textContent = m; $('misses').textContent = x; $('pct').textContent = m + x ? Math.round(100 * m / (m + x)) + '%' : '–'; $('pts').textContent = 2 * m;
    $('log').replaceChildren(...history.slice(-15).reverse().map(h => { const d = document.createElement('div'); d.textContent = `${h.time} · ${h.type.toUpperCase()}${h.src === 'fixed' ? ' (corrected)' : ''}`; return d; }));
  }
  const fix = type => { const last = history[history.length - 1]; if (last && last.type !== type) { last.type = type; last.src = 'fixed'; } else history.push({ type, src: 'fixed', time: new Date().toLocaleTimeString() }); render(); };
  $('fixMake').onclick = () => fix('make'); $('fixMiss').onclick = () => fix('miss');
  $('undo').onclick = () => { history.pop(); render(); }; $('reset').onclick = () => { history = []; run = 0; engine.reset(); render(); $('call').textContent = 'Ready.'; $('call').style.color = ''; };

  // ---------- Overlay ----------
  function draw() {
    const r = overlay.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (overlay.width !== W || overlay.height !== H) { overlay.width = W; overlay.height = H; }
    og.setTransform(1, 0, 0, 1, 0, 0); og.clearRect(0, 0, W, H); if (!v.videoWidth) return;
    og.setTransform(dpr, 0, 0, dpr, 0, 0);
    const s = Math.min(r.width / v.videoWidth, r.height / v.videoHeight), ox = (r.width - v.videoWidth * s) / 2, oy = (r.height - v.videoHeight * s) / 2;
    const X = x => ox + x * s, Y = y => oy + y * s;
    const R = engine.rim();
    if (R) { og.strokeStyle = '#c5ff4a'; og.lineWidth = 2; og.strokeRect(X(R.x1), Y(R.top), R.w * s, R.h * s); og.beginPath(); og.moveTo(X(R.x1), Y(R.top)); og.lineTo(X(R.x2), Y(R.top)); og.lineWidth = 3; og.stroke(); }
    og.strokeStyle = 'rgba(255,157,67,.7)'; og.lineWidth = 2; og.beginPath(); trail.forEach((p, i) => i ? og.lineTo(X(p.x), Y(p.y)) : og.moveTo(X(p.x), Y(p.y))); og.stroke();
    const b = trail[trail.length - 1]; if (b) { og.strokeStyle = '#ff9d43'; og.lineWidth = 2.5; og.beginPath(); og.arc(X(b.x), Y(b.y), Math.max(6, b.w * s / 2), 0, 7); og.stroke(); }
  }
  window.addEventListener('resize', draw);

  // ---------- Camera / video ----------
  function stopAll() {
    runId++; running = false; ann.stop(); run = 0; engine.reset(); trail = []; hoopFull = null; frameNo = 0; dark.region = null; dark.bg = null;
    stream?.getTracks().forEach(t => t.stop()); stream = null; v.pause(); v.srcObject = null; v.removeAttribute('src'); v.load();
    if (fileUrl) URL.revokeObjectURL(fileUrl); fileUrl = null; draw(); if (backend) state('READY · ' + backend.toUpperCase());
  }
  $('camera').onclick = async () => {
    stopAll();
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false }); v.srcObject = stream; await v.play(); perf('Camera on. Get the hoop in view, then press Start.'); }
    catch (e) { perf('Camera unavailable: ' + e.message); }
  };
  $('fileButton').onclick = () => $('file').click();
  $('file').onchange = e => { const f = e.target.files[0]; if (!f) return; stopAll(); fileUrl = URL.createObjectURL(f); v.src = fileUrl; v.load(); perf('Video loaded. Press Start.'); };
  v.onloadeddata = draw; v.onended = () => { running = false; state('VIDEO DONE'); };
  $('start').onclick = async () => {
    if (!v.videoWidth) { perf('Turn on the camera or load a video first.'); return; }
    await unlock().catch(() => { }); if (annOn()) { ann.setVoice($('announcer').value); ann.chatter = $('chatter').checked; ann.setName($('playerName').value); ann.lastSpeech = performance.now(); ann.nextIdle = 15000; const iid = ann.name ? 'nIntro_' + Math.floor(Math.random() * 3) : 'intro_' + Math.floor(Math.random() * 5); ann.load(iid).then(() => { if (!history.length && running) ann.playId(iid, false); }).catch(() => { }); ann.preload(); ann.crowd.setOn($('crowdOn').checked); ann.crowd.preload(); ann.crowd.start(); } else if (clips.size === 0) $('loadDavid').click();
    const token = ++runId; running = true; engine.reset(); hoopFull = null; frameNo = 0; dark.region = null; dark.bg = null; fpsT = performance.now();
    const rate = parseFloat(new URLSearchParams(location.search).get('rate')); if (!stream && rate > 0 && rate <= 1) v.playbackRate = rate; // ?rate=0.5 analyzes uploaded video in slow motion on slow devices
    await v.play().catch(() => { }); state('LIVE'); schedule(token);
  };
  $('stop').onclick = () => { stopAll(); perf('Stopped.'); };

  // ---------- Audio (instant local playback of preloaded clips) ----------
  // iPhone audio: 'playback' session = sound plays even with the ring/silent switch on silent (Safari 16.4+).
  // A silent blip inside the tap unlocks the audio engine; if iOS later pauses it, wake it back up.
  async function unlock() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { }
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      // iPhone: send all sound through an <audio> element (media playback ignores the ring/silent switch, Web Audio doesn't)
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (ios && audioCtx.createMediaStreamDestination) {
        try { const dest = audioCtx.createMediaStreamDestination(); const el = document.createElement('audio'); el.setAttribute('playsinline', ''); el.srcObject = dest.stream; el.play().catch(() => { }); audioCtx.__out = dest; audioCtx.__el = el; } catch { }
      }
      audioCtx.onstatechange = () => { showSound(); if (audioCtx.state !== 'running' && audioCtx.state !== 'closed') audioCtx.resume().catch(() => { }); };
    }
    if (audioCtx.__el && audioCtx.__el.paused) audioCtx.__el.play().catch(() => { });
    try { const b = audioCtx.createBuffer(1, 1, 22050), n = audioCtx.createBufferSource(); n.buffer = b; n.connect(audioCtx.__out || audioCtx.destination); n.start(0); } catch { }
    if (audioCtx.state !== 'running') await audioCtx.resume();
    showSound();
  }
  function showSound() { const el = $('soundState'); if (!el) return; const st = audioCtx ? audioCtx.state : 'off'; el.textContent = st === 'running' ? 'SOUND ON' : 'SOUND OFF — TAP TEST VOICE'; el.style.color = st === 'running' ? '#c5ff4a' : '#ff8a7a'; }
  window.__wakeAudio = () => { if (audioCtx && audioCtx.state !== 'running') audioCtx.resume().catch(() => { }); };
  document.addEventListener('touchend', () => { if (audioCtx?.__el?.paused) audioCtx.__el.play().catch(() => { }); window.__wakeAudio(); }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) window.__wakeAudio(); });
  function play(type, tFrame = performance.now()) {
    if (muted || !audioCtx || !clips.has(type)) return; if (audioCtx.state !== 'running') audioCtx.resume().catch(() => { });
    if (source) { try { source.stop(); } catch { } }
    const c = clips.get(type), node = audioCtx.createBufferSource(); node.buffer = c.buffer; node.connect(audioCtx.__out || audioCtx.destination); node.start(0, c.offset, c.duration); source = node;
    aStatus(`Playing ${type} · ${Math.round(performance.now() - tFrame)} ms from camera frame to audio`);
  }
  async function setClip(type, bytes, skipIntro = false) {
    const b = await audioCtx.decodeAudioData(bytes); let first = b.length, last = 0;
    for (let ch = 0; ch < b.numberOfChannels; ch++) { const a = b.getChannelData(ch); let pk = 0; for (let i = 0; i < a.length; i++) pk = Math.max(pk, Math.abs(a[i])); const g = Math.max(.006, pk * .018); for (let i = 0; i < a.length; i++) if (Math.abs(a[i]) > g) { first = Math.min(first, i); break; } for (let i = a.length - 1; i >= 0; i--) if (Math.abs(a[i]) > g) { last = Math.max(last, i); break; } }
    let off = first < last ? Math.max(0, first / b.sampleRate - .025) : 0, end = first < last ? Math.min(b.duration, last / b.sampleRate + .06) : b.duration;
    if (skipIntro && type === 'make' && b.duration > 1.6) off = Math.max(off, 1.06); // matches the old lab's trim of the stored David clip
    if (end - off < .15) { off = 0; end = b.duration; }
    clips.set(type, { buffer: b, offset: off, duration: end - off });
  }
  $('loadDavid').onclick = async () => {
    if (annOn()) { await unlock().catch(() => { }); ann.setVoice($('announcer').value); ann.preload(); return; }
    if ($('loadDavid').disabled) return; $('loadDavid').disabled = true;
    try {
      await unlock();
      for (const type of ['attempt', 'make', 'miss']) {
        let resp, cache; const key = location.origin + '/voice-cache/david-v1/' + type + '.mp3';
        try { cache = await caches.open('courtcast-david-voices-v1'); resp = await cache.match(key); } catch { }
        if (!resp) { aStatus('Loading David · ' + type + '…'); resp = await fetch('/api/practice-voice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: type }) }); if (!resp.ok) { const d = await resp.json().catch(() => ({})); throw Error(d.error || 'Voice HTTP ' + resp.status); } try { await cache?.put(key, resp.clone()); } catch { } }
        await setClip(type, await resp.arrayBuffer(), true);
      }
      aStatus('David is ready · calls play instantly on makes and misses.');
    } catch (e) { aStatus(e.message); } finally { $('loadDavid').disabled = false; }
  };
  for (const type of ['attempt', 'make', 'miss']) $(type + 'File').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { await unlock(); await setClip(type, await f.arrayBuffer()); aStatus(type + ' clip ready.'); } catch (err) { aStatus(err.message); } };
  document.querySelectorAll('[data-preview]').forEach(b => b.onclick = async () => { await unlock(); if (!clips.has(b.dataset.preview)) { aStatus('Load this clip first.'); return; } play(b.dataset.preview); });
  $('mute').onclick = () => { muted = !muted; ann.muted = muted; if (muted) ann.stop(); $('mute').textContent = muted ? 'Unmute' : 'Mute'; if (muted && source) try { source.stop(); } catch { } };

  try { const m = localStorage.getItem('courtcast-ball'); if (m) $('ballMode').value = m; } catch { }
  $('ballMode').onchange = () => { try { localStorage.setItem('courtcast-ball', $('ballMode').value); } catch { } engine.reset(); dark.region = null; dark.bg = null; hoopFull = null; };
  // If ElevenLabs runs out of credits, fall back to the OpenAI hype voice so the session keeps talking
  const armQuota = () => { ann.onQuota = () => { $('announcer').value = 'hype'; ann.setVoice('hype'); try { localStorage.setItem('courtcast-voice', 'hype'); } catch { } aStatus('ElevenLabs credits are used up for this month — switched to the Hype announcer.'); ann.preload(); armQuota(); }; };
  armQuota();
  $('chatter').onchange = () => { ann.chatter = $('chatter').checked; };
  $('crowdOn').onchange = () => { ann.crowd.setOn($('crowdOn').checked); };
  try { $('playerName').value = localStorage.getItem('courtcast-name') || ''; } catch { }
  $('playerName').onchange = () => { const n = $('playerName').value.trim(); if (n && !CourtCastLines.validName(n)) { aStatus('Names can use letters, spaces, apostrophes and dashes (up to 20).'); return; } try { localStorage.setItem('courtcast-name', n); } catch { } ann.setName(n); if (running) ann.preload(); };
  // Add the ElevenLabs voices from your account, if a key is set up on the server
  fetch('/api/eleven-voices').then(r => r.json()).then(d => {
    if (!d.enabled || !d.voices?.length) return;
    const g = document.createElement('optgroup'); g.label = 'ElevenLabs (your account)';
    const paid = vv => vv.category === 'professional'; // library voices need a paid ElevenLabs plan for API use
    for (const vv of [...d.voices].sort((a, b) => paid(a) - paid(b))) { const o = document.createElement('option'); o.value = 'el_' + vv.id; o.textContent = vv.name + (paid(vv) ? ' (needs paid ElevenLabs plan)' : ''); g.append(o); }
    $('announcer').prepend(g);
    let saved = null; try { saved = localStorage.getItem('courtcast-voice'); } catch { }
    const pref = d.voices.find(x => x.category !== 'professional' && /^Charlie/.test(x.name)) || d.voices.find(x => x.category !== 'professional') || d.voices[0];
    $('announcer').value = saved && [...$('announcer').options].some(o => o.value === saved) ? saved : 'el_' + pref.id;
    ann.setVoice($('announcer').value);
  }).catch(() => { });
  const showClips = () => document.querySelectorAll('.audioRow, #ownClips').forEach(e => e.style.display = annOn() ? 'none' : ''); 
  $('announcer').onchange = () => { showClips(); ann.stop(); if (annOn()) { ann.setVoice($('announcer').value); if (running) ann.preload(); } try { localStorage.setItem('courtcast-voice', $('announcer').value); } catch { } };
  try { const vv = localStorage.getItem('courtcast-voice'); if (vv) $('announcer').value = vv; } catch { }
  $('testVoice').onclick = async () => { await unlock().catch(() => { }); if (!annOn()) { play('make'); return; } ann.setVoice($('announcer').value); ann.setName($('playerName').value); aStatus('Loading voice…'); const id = ann.name ? 'nMake_0' : 'make_0'; try { await ann.load(id); await ann.load('heat3_0'); aStatus('Voice ready.'); ann.gen++; const p = ann.playId(id, true); if (p) await p; ann.playId('heat3_0', false); } catch (e) { aStatus(/quota/.test(e.message) ? 'ElevenLabs credits are used up for this month. Pick Charlie (already saved) or the Hype announcer.' : e.message); } };
  showClips(); setTimeout(showClips, 1500);
  // Test hook for automated checks
  window.__courtcast = { ann, get engine() { return engine; }, get history() { return history; }, get backend() { return backend; }, get infMs() { return infMs; }, get fps() { return fps; } };
  loadModels();
})();
