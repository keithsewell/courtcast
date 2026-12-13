/* CourtCast shot engine v2 — works on model detections (ball + hoop boxes).
   Feed it one frame at a time: update(dets, tMs) where dets = [{cls:0|1, conf, x, y, w, h}] in pixels (x,y = center).
   Returns an array of events: {type:'shot'|'make'|'miss', t, ...}. */
(function (root) {
  class ShotEngineV2 {
    constructor(opts = {}) {
      this.o = Object.assign({ ballConf: 0.3, ballNearHoopConf: 0.15, hoopConf: 0.45, upMargin: 0.1, netDepth: 0.55, shotTimeoutMs: 2200, cooldownMs: 700 }, opts);
      this.reset();
    }
    reset() { this.jumpRejects = 0; this.hoop = null; this.balls = []; this.phase = 'idle'; this.upT = 0; this.cool = -1e9; this.lastAbove = null; }

    // Smoothed hoop: median-ish exponential filter that ignores jumps
    _updHoop(h) {
      if (!h) return;
      if (!this.hoop) { this.hoop = { ...h }; return; }
      const H = this.hoop, jump = Math.hypot(h.x - H.x, h.y - H.y) > 0.8 * Math.hypot(H.w, H.h);
      if (jump) { this.hoopJump = (this.hoopJump || 0) + 1; if (this.hoopJump < 8) return; this.hoop = { ...h }; this.hoopJump = 0; return; }
      this.hoopJump = 0; const a = 0.25;
      for (const k of ['x', 'y', 'w', 'h']) H[k] += a * (h[k] - H[k]);
    }
    // Rim geometry: the rim's front line is near the top of the hoop box (box includes net)
    rim() { const H = this.hoop; return H && { top: H.y - 0.5 * H.h, bot: H.y + 0.5 * H.h, x1: H.x - 0.5 * H.w, x2: H.x + 0.5 * H.w, cx: H.x, w: H.w, h: H.h }; }

    _pickBall(cands, t) {
      const R = this.rim(); if (!cands.length) return null;
      const last = this.balls[this.balls.length - 1];
      let best = null, bestS = -1e9, rejected = false;
      for (const b of cands) {
        const near = R && Math.abs(b.x - R.cx) < 1.2 * R.w && b.y > R.top - 1.2 * R.h && b.y < R.bot + 0.3 * R.h;
        if (b.conf < (near ? this.o.ballNearHoopConf : this.o.ballConf)) continue;
        if (b.w > 1.4 * b.h || b.h > 1.4 * b.w) continue;
        let s = b.conf;
        if (last && t - last.t < 300 && this.jumpRejects < 2) { const d = Math.hypot(b.x - last.x, b.y - last.y) / Math.max(8, last.w); if (d > 6) { rejected = true; continue; } s -= d * 0.03; }
        if (s > bestS) { bestS = s; best = b; }
      }
      // If the only candidates keep "jumping" away from the last one, the last lock was probably wrong: let go.
      this.jumpRejects = best ? 0 : rejected ? (this.jumpRejects || 0) + 1 : 0;
      return best;
    }

    update(dets, t) {
      const ev = [];
      const hoops = dets.filter(d => d.cls === 1 && d.conf >= this.o.hoopConf).sort((a, b) => b.conf - a.conf);
      this._updHoop(hoops[0]);
      const R = this.rim(); if (!R) return ev;
      const b = this._pickBall(dets.filter(d => d.cls === 0), t);
      if (b) { this.balls.push({ x: b.x, y: b.y, w: b.w, t }); if (this.balls.length > 40) this.balls.shift(); }
      while (this.balls.length && t - this.balls[0].t > 1500) this.balls.shift();
      if (t < this.cool) return ev;

      // "Up zone": ball clearly above the rim and within a few hoop-widths sideways
      const inUp = p => p.y < R.top - this.o.upMargin * R.h && Math.abs(p.x - R.cx) < 4 * R.w && p.y > R.top - 6 * R.h;
      const finish = (type, extra = {}) => { ev.push({ type, t, ...extra }); this.phase = 'idle'; this.cool = t + this.o.cooldownMs; this.lastAbove = null; };

      if (this.phase === 'idle') {
        if (b && inUp(b)) { this.phase = 'up'; this.upT = t; this.lastAbove = { ...b, t }; ev.push({ type: 'shot', t }); }
        return ev;
      }
      if (this.phase === 'in') {
        if (!b) { if (t - this.inT > 700) finish('make', { why: 'hidden-in-net', xc: this.inXc }); return ev; }
        return this._checkIn(b, t, R, ev, finish);
      }
      // phase 'up'
      if (t - this.upT > this.o.shotTimeoutMs) { finish('miss', { why: 'timeout' }); return ev; }
      if (!b) return ev;
      if (b.y < R.top) { this.lastAbove = { ...b, t }; return ev; }
      // Ball has come down past the rim line. Where did it cross?
      const A = this.lastAbove; if (!A || t - A.t > 900) { if (b.y > R.bot) finish('miss', { why: 'lost' }); return ev; }
      // Ball last seen sitting right on top of the rim, next seen under the net near the hoop: it went through
      // (the ball is often invisible inside the net).
      const aOnRim = A.x > R.x1 && A.x < R.x2 && A.y > R.top - 0.9 * R.h;
      const f = (R.top - A.y) / Math.max(1e-6, b.y - A.y), xc = A.x + f * (b.x - A.x);
      const inside = xc > R.x1 + 0.05 * R.w && xc < R.x2 - 0.05 * R.w;
      // Ball reached rim level. If it crossed inside the rim or is still over the rim, decide by where it goes next:
      // straight down into the net = make, kicked away sideways = miss.
      const overRim = b.x > R.x1 - 0.1 * R.w && b.x < R.x2 + 0.1 * R.w;
      if ((inside || aOnRim || overRim) && b.y < R.bot + 1.5 * R.h) { this.phase = 'in'; this.inT = t; this.inXc = xc; return this._checkIn(b, t, R, ev, finish); }
      if (b.y > R.top + 0.25 * R.h) finish('miss', { why: 'crossed-outside', xc });
      return ev;
    }
  }
  // Ball has entered the rim from above. Only call it once the ball is down in the net;
  // if it pops back up or rolls out sideways at rim level, it is not a make (yet).
  ShotEngineV2.prototype._checkIn = function (b, t, R, ev, finish) {
    const dx = Math.abs(b.x - R.cx);
    if (b.y > R.top + this.o.netDepth * R.h) { finish(dx < 0.8 * R.w ? 'make' : 'miss', { why: dx < 0.8 * R.w ? 'in-net' : 'fell-outside', xc: this.inXc }); return ev; }
    if (b.y < R.top - 0.2 * R.h) { this.phase = 'up'; this.lastAbove = { ...b, t }; return ev; } // bounced back up off the rim
    if (dx > 1.0 * R.w) { finish('miss', { why: 'kicked-out' }); return ev; }
    if (t - this.inT > 1200) finish('miss', { why: 'stuck' });
    return ev;
  };
  root.ShotEngineV2 = ShotEngineV2; if (typeof module !== 'undefined') module.exports = ShotEngineV2;
})(typeof window !== 'undefined' ? window : globalThis);
