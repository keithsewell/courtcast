/* CourtCast announcer + crowd. Preloads voiced lines and crowd sounds, picks fresh variations,
   adds the player's name, streak / stat / between-shot talk, and crowd reactions. */
(function (root) {
  const GENERIC = ['make', 'makeFirst', 'miss', 'shot', 'heat3', 'heat5', 'heat8', 'heat10', 'cold3', 'cold5', 'breakCold', 'breakHot', 'intro', 'idle'];
  const NAMED = ['nIntro', 'nMake', 'nMiss', 'nHeat', 'nCold', 'nIdle'];
  const ORDER = ['make', 'miss', 'nMake', 'nMiss', 'intro', 'nIntro', 'makeFirst', 'heat3', 'nHeat', 'cold3', 'nCold', 'breakCold', 'breakHot', 'heat5', 'cold5', 'heat8', 'heat10', 'shot', 'idle', 'nIdle'];
  const NAME_SHARE = 0.4; // how often to use the player's name when one is set

  // Fetch with retries when the voice service says "too many at once" (ElevenLabs free plan allows ~2 at a time)
  async function getAudio(url) {
    for (let i = 0; ; i++) {
      const r = await fetch(url);
      if (r.status === 429 && i < 5) { await new Promise(res => setTimeout(res, 1200 + Math.random() * 1500 * (i + 1))); continue; }
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw Error(d.error || 'HTTP ' + r.status); }
      return r.arrayBuffer();
    }
  }
  class Announcer {
    constructor(getCtx, status) {
      this.getCtx = getCtx; this.status = status || (() => { }); this.voice = 'hype'; this.name = '';
      this.buf = new Map(); this.recent = {}; this.gen = 0; this.src = null; this.lastSpeech = 0; this.nextIdle = 12000; this.loading = null; this.muted = false; this.chatter = true;
      this.crowd = new Crowd(getCtx);
    }
    setVoice(v) { if (v !== this.voice) { this.voice = v; this.buf.clear(); this.loading = null; } }
    setName(n) { n = (n || '').trim(); n = CourtCastLines.validName(n) ? n : ''; if (n !== this.name) { this.name = n; this.loading = null; } }
    key(id) { return this.voice + '/' + id + (CourtCastLines.hasName(id) ? '/' + this.name : ''); }
    url(id) { return '/api/line?s=2&id=' + encodeURIComponent(id) + '&v=' + encodeURIComponent(this.voice) + (CourtCastLines.hasName(id) ? '&name=' + encodeURIComponent(this.name) : ''); }
    async load(id) {
      const k = this.key(id); if (this.buf.has(k)) return this.buf.get(k);
      const b = await this.getCtx().decodeAudioData(await getAudio(this.url(id)));
      const clip = { buffer: b, ...trim(b) }; this.buf.set(k, clip); return clip;
    }
    preload() {
      if (this.loading) return this.loading;
      const cats = ORDER.filter(c => this.name || !NAMED.includes(c));
      const ids = cats.flatMap(c => CourtCastLines.ids(c)).filter(id => !this.buf.has(this.key(id)));
      let done = 0, failed = 0, lastErr = ''; const total = ids.length, queue = ids.slice();
      const worker = async () => { while (queue.length) { const id = queue.shift(); try { await this.load(id); done++; } catch (e) { failed++; lastErr = e.message; if (this.voice.startsWith('el_') && /quota|payment_required|401|402/.test(e.message) && this.onQuota) { queue.length = 0; const cb = this.onQuota; this.onQuota = null; setTimeout(cb, 0); return; } } this.status(failed && !done ? 'Announcer problem: ' + lastErr : `Announcer: ${done}/${total} lines ready${failed ? ` (${failed} failed: ${lastErr})` : ''}`); } };
      this.loading = Promise.all(Array.from({ length: this.voice.startsWith('el_') ? 2 : 5 }, worker)).then(() => { if (!total) this.status('Announcer ready.'); });
      return this.loading;
    }
    ready(id) { return this.buf.has(this.key(id)); }
    pick(cat) {
      // Mix in the player's name version of the category when available
      const named = { make: 'nMake', miss: 'nMiss', heat3: 'nHeat', heat5: 'nHeat', cold3: 'nCold', idle: 'nIdle', intro: 'nIntro' }[cat];
      if (named && this.name && Math.random() < (cat === 'intro' ? 0.7 : NAME_SHARE)) { const n = this._pick(named); if (n) return n; }
      return this._pick(cat);
    }
    _pick(cat) {
      const ids = CourtCastLines.ids(cat).filter(id => this.ready(id)); if (!ids.length) return null;
      const rec = this.recent[cat] || (this.recent[cat] = []);
      const fresh = ids.filter(id => !rec.includes(id)), pool = fresh.length ? fresh : ids, id = pool[Math.floor(Math.random() * pool.length)];
      rec.push(id); if (rec.length > Math.max(1, Math.min(10, ids.length - 2))) rec.shift(); return id;
    }
    playId(id, interrupt) {
      const ctx = this.getCtx(), clip = id && this.buf.get(this.key(id));
      if (!clip || this.muted || !ctx) return null; if (ctx.state !== 'running') ctx.resume().catch(() => { }); // iOS can pause audio; wake it and play anyway
      if (interrupt && this.src) { try { this.src.onended = null; this.src.stop(); } catch { } this.src = null; }
      if (this.src) return null;
      const n = ctx.createBufferSource(); n.buffer = clip.buffer; n.connect(ctx.__out || ctx.destination); n.start(0, clip.offset, clip.duration);
      this.src = n; this.lastSpeech = performance.now(); this.nextIdle = 10000 + Math.random() * 8000; this.crowd.duck(clip.duration);
      return new Promise(res => { n.onended = () => { if (this.src === n) this.src = null; this.lastSpeech = performance.now(); res(); }; });
    }
    async say(primaryCat, followups = []) {
      const g = ++this.gen; const p = this.playId(this.pick(primaryCat), true);
      if (p) await p;
      for (const f of followups) {
        if (g !== this.gen) return;
        const id = f.cat ? this.pick(f.cat) : f.id; if (!id) continue;
        if (f.id) { try { await Promise.race([this.load(id), new Promise((_, rej) => setTimeout(() => rej(), 2500))]); } catch { continue; } }
        await new Promise(r => setTimeout(r, 200)); if (g !== this.gen) return;
        const q = this.playId(id, false); if (q) await q;
      }
    }
    intro() { this.say('intro'); this.crowd.start(); }
    shot() { this.gen++; this.playId(this.pick('shot'), true); }
    // s = {makes, attempts, run, prevRun}: run > 0 make streak, run < 0 miss streak
    result(type, s) {
      const f = []; let primary = type;
      if (type === 'make') {
        this.crowd.react(s.run >= 3 ? 'roar' : 'cheer');
        if (s.makes === 1 && s.attempts <= 3) f.push({ cat: 'makeFirst' });
        if (s.prevRun <= -3) f.push({ cat: 'breakCold' });
        else if (s.run === 10) f.push({ cat: 'heat10' }); else if (s.run === 8) f.push({ cat: 'heat8' }); else if (s.run === 5) f.push({ cat: 'heat5' }); else if (s.run === 3) f.push({ cat: 'heat3' });
        if (s.makes % 5 === 0) f.push({ id: 'makes_' + s.makes });
      } else {
        this.crowd.react(Math.random() < 0.4 ? 'ooh' : 'groan');
        if (s.prevRun >= 3) f.push({ cat: 'breakHot' });
        else if (s.run === -5) f.push({ cat: 'cold5' }); else if (s.run === -3) f.push({ cat: 'cold3' });
      }
      if (s.attempts % 5 === 0 && !(type === 'make' && s.makes % 5 === 0)) f.push({ id: `stat_${s.makes}_${s.attempts}` });
      this.say(primary, f.slice(0, 2));
    }
    tick(quiet) {
      if (!this.chatter || !quiet || this.src) return;
      if (performance.now() - this.lastSpeech > this.nextIdle) { this.gen++; this.playId(this.pick('idle'), false); }
    }
    stop() { this.gen++; if (this.src) { try { this.src.stop(); } catch { } this.src = null; } this.crowd.stop(); }
  }

  // Crowd: steady murmur loop + reactions. Sounds come from /api/sfx (ElevenLabs, cached).
  class Crowd {
    constructor(getCtx) { this.getCtx = getCtx; this.on = true; this.buf = new Map(); this.loop = null; this.gain = null; this.available = null; this.recent = ''; }
    async load(id) {
      if (this.buf.has(id)) return this.buf.get(id);
      const b = await this.getCtx().decodeAudioData(await getAudio('/api/sfx?id=' + id)); this.buf.set(id, b); return b;
    }
    async preload() {
      if (this.available === false) return;
      const ids = ['cheer_0', 'groan_0', 'murmur_0', 'roar_0', 'ooh_0', 'cheer_1', 'groan_1', 'cheer_2', 'roar_1'];
      try { await this.load(ids[0]); this.available = true; } catch { this.available = false; return; }
      for (const id of ids.slice(1)) { try { await this.load(id); } catch { } }
      if (this.wantLoop) this.start();
    }
    master() { const ctx = this.getCtx(); if (!this.gain) { this.gain = ctx.createGain(); this.gain.gain.value = 1; this.gain.connect(ctx.__out || ctx.destination); } return this.gain; }
    start() {
      this.wantLoop = true; if (!this.on || this.loop || !this.buf.has('murmur_0')) return;
      const ctx = this.getCtx(), n = ctx.createBufferSource(), g = ctx.createGain(); n.buffer = this.buf.get('murmur_0'); n.loop = true; g.gain.value = 0;
      g.gain.linearRampToValueAtTime(0.18, ctx.currentTime + 2); n.connect(g).connect(this.master()); n.start(); this.loop = { n, g };
    }
    duck(sec) { // lower the murmur while the announcer talks
      if (!this.loop) return; const ctx = this.getCtx(), g = this.loop.g.gain, t = ctx.currentTime;
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0.07, t + 0.1); g.linearRampToValueAtTime(0.18, t + sec + 0.6);
    }
    react(kind) {
      if (!this.on || this.available !== true) return;
      const ids = [...this.buf.keys()].filter(k => k.startsWith(kind) && k !== this.recent); if (!ids.length) return;
      const id = ids[Math.floor(Math.random() * ids.length)]; this.recent = id;
      const ctx = this.getCtx(), n = ctx.createBufferSource(), g = ctx.createGain();
      n.buffer = this.buf.get(id); g.gain.value = kind === 'roar' ? 0.55 : 0.45; n.connect(g).connect(this.master()); n.start();
    }
    stop() { this.wantLoop = false; if (this.loop) { try { this.loop.n.stop(); } catch { } this.loop = null; } }
    setOn(on) { this.on = on; if (!on) this.stop(); else if (this.wantLoop) this.start(); }
  }

  function trim(b) {
    let first = b.length, last = 0;
    for (let ch = 0; ch < b.numberOfChannels; ch++) { const a = b.getChannelData(ch); let pk = 0; for (let i = 0; i < a.length; i++) pk = Math.max(pk, Math.abs(a[i])); const g = Math.max(.006, pk * .02); for (let i = 0; i < a.length; i++) if (Math.abs(a[i]) > g) { first = Math.min(first, i); break; } for (let i = a.length - 1; i >= 0; i--) if (Math.abs(a[i]) > g) { last = Math.max(last, i); break; } }
    if (first >= last) return { offset: 0, duration: b.duration };
    const off = Math.max(0, first / b.sampleRate - .02), end = Math.min(b.duration, last / b.sampleRate + .08); return { offset: off, duration: end - off };
  }
  root.CourtCastAnnouncer = Announcer;
})(window);
