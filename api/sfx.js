// Crowd / arena sound effects generated once with ElevenLabs and cached by the CDN. GET /api/sfx?id=cheer_0
const SFX = {
  cheer_0: ['Indoor basketball arena crowd erupts in cheering and applause after a made basket, short burst', 3],
  cheer_1: ['Excited crowd cheering and clapping in a gym after a great shot', 3],
  cheer_2: ['Basketball fans yelling yeah and cheering, quick reaction', 2.5],
  roar_0: ['Huge arena crowd roaring wildly, fans going crazy, stomping and cheering', 4],
  roar_1: ['Packed stadium crowd explodes with a massive roar and applause', 4],
  groan_0: ['Basketball arena crowd groans in disappointment, ohhh, after a missed shot', 2],
  groan_1: ['Crowd lets out a disappointed aww in a gym', 2],
  ooh_0: ['Crowd gasps oooh as the basketball rattles on the rim and falls out', 2],
  murmur_0: ['Indoor basketball arena ambience, steady crowd murmur and distant chatter, no music, seamless loop', 12],
};
module.exports = async (req, res) => {
  const id = String(req.query?.id || ''), def = SFX[id];
  const fail = (c, e) => { res.setHeader('Cache-Control', 'no-store'); return res.status(c).json({ error: e }); };
  if (!def) return fail(400, 'Unknown sound');
  const key = process.env.ELEVENLABS_API_KEY; if (!key) return fail(503, 'Crowd sounds need ELEVENLABS_API_KEY in Vercel.');
  try {
    const r = await fetch('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128', { method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: def[0], duration_seconds: def[1], prompt_influence: 0.5 }), signal: AbortSignal.timeout(30000) });
    if (!r.ok) return fail(r.status === 429 ? 429 : 502, 'ElevenLabs sound HTTP ' + r.status);
    res.setHeader('Content-Type', 'audio/mpeg'); res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
    return res.status(200).send(Buffer.from(await r.arrayBuffer()));
  } catch { return fail(502, 'Sound generation failed or timed out.'); }
};
module.exports.SFX_IDS = Object.keys(SFX);
