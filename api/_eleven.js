// Shared ElevenLabs helpers (files starting with _ are not exposed as routes by Vercel).
let voiceCache = { at: 0, list: null };
async function voices(key) {
  if (voiceCache.list && Date.now() - voiceCache.at < 10 * 60 * 1000) return voiceCache.list;
  const r = await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': key }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw Error('ElevenLabs voices HTTP ' + r.status);
  const d = await r.json();
  voiceCache = { at: Date.now(), list: (d.voices || []).map(v => ({ id: v.voice_id, name: v.name, category: v.category, desc: [v.labels?.accent, v.labels?.gender, v.labels?.description || v.labels?.descriptive, v.labels?.use_case || v.labels?.use_cases].filter(Boolean).join(', ') })) };
  return voiceCache.list;
}
module.exports = { voices };
