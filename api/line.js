// Voices one announcer line from the fixed CourtCast script. GET /api/line?id=make_3&v=hype
// No access code: only whitelisted lines can be voiced, and responses are cached by Vercel's CDN,
// so each line is generated roughly once.
const lines = require('../announcer-lines.js');
const voices = {
  hype: { voice: 'ash', instructions: 'Energetic American basketball arena announcer. Big, punchy, confident, natural and intelligible. Real excitement on makes, playful on misses. Speak only the supplied words, no added words.' },
  veteran: { voice: 'onyx', instructions: 'Experienced American TV basketball play-by-play broadcaster. Rich, crisp, conversational, quick cadence, genuinely excited on big plays. Speak only the supplied words.' },
  playmaker: { voice: 'marin', instructions: 'Confident upbeat female American sports broadcaster. Sharp timing, clear diction, warm personality, exciting calls. Speak only the supplied words.' },
};
module.exports = async (req, res) => {
  const id = String(req.query?.id || ''), v = String(req.query?.v || 'hype');
  const text = lines.text(id), preset = voices[v];
  if (!text || !preset) { res.setHeader('Cache-Control', 'no-store'); return res.status(400).json({ error: 'Unknown line or voice' }); }
  const key = process.env.OPENAI_API_KEY;
  if (!key) { res.setHeader('Cache-Control', 'no-store'); return res.status(503).json({ error: 'Announcer voice is not set up on this deployment yet.' }); }
  try {
    const r = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: preset.voice, input: text, instructions: preset.instructions + ' Live reaction, start immediately, no pauses before or after.', speed: 1.12, response_format: 'mp3' }),
      signal: AbortSignal.timeout(20000)
    });
    if (!r.ok) { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ error: 'Voice service HTTP ' + r.status }); }
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
    return res.status(200).send(Buffer.from(await r.arrayBuffer()));
  } catch { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ error: 'Voice generation timed out.' }); }
};
