/* CourtCast announcer: preloads voiced lines, picks fresh variations, adds streak / stat / between-shot talk.
   Result calls play instantly (from memory); follow-up lines queue behind them. */
(function (root) {
  const PRELOAD = ['make', 'miss', 'shot', 'heat3', 'heat5', 'heat8', 'cold3', 'breakCold', 'intro', 'idle'];
  class Announcer {
    constructor(getCtx, status) { this.getCtx = getCtx; this.status = status || (() => { }); this.voice = 'hype'; this.buf = new Map(); this.recent = {}; this.gen = 0; this.src = null; this.lastSpeech = 0; this.nextIdle = 12000; this.loading = null; this.muted = false; this.chatter = true; }
    setVoice(v) { if (v !== this.voice) { this.voice = v; this.buf.clear(); this.loading = null; } }
    url(id) { return '/api/line?id=' + encodeURIComponent(id) + '&v=' + this.voice; }
    async load(id) {
      const k = this.voice + '/' + id; if (this.buf.has(k)) return this.buf.get(k);
      const r = await fetch(this.url(id)); if (!r.ok) { const d = await r.json().catch(() => ({})); throw Error(d.error || 'Voice HTTP ' + r.status); }
      const b = await this.getCtx().decodeAudioData(await r.arrayBuffer());
      const clip = { buffer: b, ...trim(b) }; this.buf.set(k, clip); return clip;
    }
    preload() {
      if (this.loading) return this.loading;
      const ids = PRELOAD.flatMap(c => CourtCastLines.ids(c)); let done = 0, failed = 0, lastErr = '';
      const queue = ids.slice();
      const worker = async () => { while (queue.length) { const id = queue.shift(); try { await this.load(id); done++; } catch (e) { failed++; lastErr = e.message; } this.status(failed && !done ? 'Announcer problem: ' + lastErr : `Announcer ready: ${done}/${ids.length} lines${failed ? ` (${failed} failed)` : ''}`); } };
      this.loading = Promise.all(Array.from({ length: 6 }, worker));
      return this.loading;
    }
    pick(cat) {
      const ids = CourtCastLines.ids(cat).filter(id => this.buf.has(this.voice + '/' + id)); if (!ids.length) return null;
      const rec = this.recent[cat] || (this.recent[cat] = []);
      const fresh = ids.filter(id => !rec.includes(id)), pool = fresh.length ? fresh : ids, id = pool[Math.floor(Math.random() * pool.length)];
      rec.push(id); if (rec.length > Math.min(6, ids.length - 1)) rec.shift(); return id;
    }
    get busy() { return !!this.src; }
    playId(id, interrupt) {
      const ctx = this.getCtx(), clip = id && this.buf.get(this.voice + '/' + id);
      if (!clip || this.muted || !ctx || ctx.state !== 'running') return null;
      if (interrupt && this.src) { try { this.src.onended = null; this.src.stop(); } catch { } this.src = null; }
      if (this.src) return null;
      const n = ctx.createBufferSource(); n.buffer = clip.buffer; n.connect(ctx.destination); n.start(0, clip.offset, clip.duration);
      this.src = n; this.lastSpeech = performance.now(); this.nextIdle = 10000 + Math.random() * 7000;
      return new Promise(res => { n.onended = () => { if (this.src === n) this.src = null; this.lastSpeech = performance.now(); res(); }; });
    }
    // Primary call now, then optional follow-ups (dropped if something newer happens)
    async say(primaryCat, followups = []) {
      const g = ++this.gen; const p = this.playId(this.pick(primaryCat), true);
      if (p) await p;
      for (const f of followups) {
        if (g !== this.gen) return;
        let id = f.cat ? this.pick(f.cat) : f.id; if (!id) continue;
        if (f.id) { try { await Promise.race([this.load(id), new Promise((_, rej) => setTimeout(() => rej(), 2500))]); } catch { continue; } }
        await new Promise(r => setTimeout(r, 250)); if (g !== this.gen) return;
        const q = this.playId(id, false); if (q) await q;
      }
    }
    intro() { this.say('intro'); }
    shot() { this.gen++; this.playId(this.pick('shot'), true); }
    result(type, s) { // s = {makes, attempts, run} run>0 make streak, run<0 miss streak, prevRun before this shot
      const f = [];
      if (type === 'make') {
        if (s.prevRun <= -3) f.push({ cat: 'breakCold' });
        else if (s.run === 8) f.push({ cat: 'heat8' }); else if (s.run === 5) f.push({ cat: 'heat5' }); else if (s.run === 3) f.push({ cat: 'heat3' });
        if (s.makes % 5 === 0) f.push({ id: 'makes_' + s.makes });
      } else if (s.run === -3) f.push({ cat: 'cold3' });
      if (s.attempts % 5 === 0 && !(type === 'make' && s.makes % 5 === 0)) f.push({ id: `stat_${s.makes}_${s.attempts}` });
      this.say(type, f);
    }
    tick(quiet) { // call often; talks between shots when it's been quiet a while
      if (!this.chatter || !quiet || this.src) return;
      if (performance.now() - this.lastSpeech > this.nextIdle) { this.gen++; this.playId(this.pick('idle'), false); }
    }
    stop() { this.gen++; if (this.src) { try { this.src.stop(); } catch { } this.src = null; } }
  }
  function trim(b) {
    let first = b.length, last = 0;
    for (let ch = 0; ch < b.numberOfChannels; ch++) { const a = b.getChannelData(ch); let pk = 0; for (let i = 0; i < a.length; i++) pk = Math.max(pk, Math.abs(a[i])); const g = Math.max(.006, pk * .02); for (let i = 0; i < a.length; i++) if (Math.abs(a[i]) > g) { first = Math.min(first, i); break; } for (let i = a.length - 1; i >= 0; i--) if (Math.abs(a[i]) > g) { last = Math.max(last, i); break; } }
    if (first >= last) return { offset: 0, duration: b.duration };
    const off = Math.max(0, first / b.sampleRate - .02), end = Math.min(b.duration, last / b.sampleRate + .08); return { offset: off, duration: end - off };
  }
  root.CourtCastAnnouncer = Announcer;
})(window);
