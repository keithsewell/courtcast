// Lists the voices in the ElevenLabs account (names and ids only), so the app can offer them.
const { voices } = require('./_eleven.js');
module.exports = async (req, res) => {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) { res.setHeader('Cache-Control', 'no-store'); return res.status(200).json({ enabled: false, voices: [] }); }
  try {
    const list = await voices(key);
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300');
    return res.status(200).json({ enabled: true, voices: list });
  } catch (e) { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ enabled: true, voices: [], error: e.message }); }
};
