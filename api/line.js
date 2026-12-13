// Voices one announcer line from the fixed CourtCast script.
//   GET /api/line?id=make_3&v=hype                 (OpenAI voice)
//   GET /api/line?id=nMake_2&v=el_<voiceId>&name=Sam (ElevenLabs voice from the account, with player name)
// No access code: only whitelisted lines can be voiced, ElevenLabs voices must be in the account, and responses
// are cached by Vercel's CDN so each line is generated roughly once.
const lines = require('../announcer-lines.js');
const { voices } = require('./_eleven.js');
const openaiVoices = {
  hype: { voice: 'ash', instructions: 'Energetic American basketball arena announcer. Big, punchy, confident, natural and intelligible. Real excitement on makes, playful on misses. Speak only the supplied words, no added words.' },
  veteran: { voice: 'onyx', instructions: 'Experienced American TV basketball play-by-play broadcaster. Rich, crisp, conversational, quick cadence, genuinely excited on big plays. Speak only the supplied words.' },
  playmaker: { voice: 'marin', instructions: 'Confident upbeat female American sports broadcaster. Sharp timing, clear diction, warm personality, exciting calls. Speak only the supplied words.' },
};
// Simple per-instance brake on player-name lines (names are free text, so they are the one unbounded input)
let nameWindow = { start: Date.now(), names: new Set(), count: 0 };
function nameAllowed(name) {
  if (Date.now() - nameWindow.start > 3600e3) nameWindow = { start: Date.now(), names: new Set(), count: 0 };
  const n = name.toLowerCase(); if (!nameWindow.names.has(n) && nameWindow.names.size >= 30) return false;
  if (nameWindow.count >= 600) return false; nameWindow.names.add(n); nameWindow.count++; return true;
}
const fail = (res, code, error) => { res.setHeader('Cache-Control', 'no-store'); return res.status(code).json({ error }); };
const tags = { excited: '[excited] ', miss: '[sighs] ', calm: '' };

module.exports = async (req, res) => {
  const id = String(req.query?.id || ''), v = String(req.query?.v || 'hype'), name = req.query?.name ? String(req.query.name).trim() : '';
  const text = lines.text(id, name);
  if (!text) return fail(res, 400, 'Unknown line');
  if (lines.hasName(id) && !nameAllowed(name)) return fail(res, 429, 'Too many player names right now');
  try {
    let audio;
    if (v.startsWith('el_')) {
      const key = process.env.ELEVENLABS_API_KEY; if (!key) return fail(res, 503, 'ElevenLabs is not set up yet (add ELEVENLABS_API_KEY in Vercel).');
      const voiceId = v.slice(3); if (!/^[A-Za-z0-9]{10,40}$/.test(voiceId)) return fail(res, 400, 'Bad voice');
      if (!(await voices(key)).some(x => x.id === voiceId)) return fail(res, 400, 'That voice is not in your ElevenLabs account');
      const tts = (model, body) => fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: body, model_id: model }), signal: AbortSignal.timeout(25000) });
      const model = process.env.ELEVENLABS_MODEL || 'eleven_v3';
      let r = await tts(model, model === 'eleven_v3' ? tags[lines.mood(id)] + text : text);
      if (!r.ok && r.status !== 401 && r.status !== 429 && model === 'eleven_v3') r = await tts('eleven_multilingual_v2', text); // fall back to the stable model
      if (!r.ok) { const d = await r.json().catch(() => ({})); return fail(res, r.status === 429 ? 429 : 502, 'ElevenLabs HTTP ' + r.status + (d.detail?.status ? ' (' + d.detail.status + ')' : '')); }
      audio = Buffer.from(await r.arrayBuffer());
    } else {
      const preset = openaiVoices[v]; if (!preset) return fail(res, 400, 'Unknown voice');
      const key = process.env.OPENAI_API_KEY; if (!key) return fail(res, 503, 'Announcer voice is not set up on this deployment yet.');
      const r = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: preset.voice, input: text, instructions: preset.instructions + ' Live reaction, start immediately, no pauses before or after.', speed: 1.12, response_format: 'mp3' }),
        signal: AbortSignal.timeout(20000)
      });
      if (!r.ok) return fail(res, 502, 'Voice service HTTP ' + r.status);
      audio = Buffer.from(await r.arrayBuffer());
    }
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
    return res.status(200).send(audio);
  } catch (e) { return fail(res, 502, 'Voice generation failed or timed out.'); }
};
