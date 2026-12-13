const crypto=require('node:crypto');
const lines={make:'[excited] BANG! What a bucket!',miss:'[quickly] No good!',attempt:'[excited] Lets it fly!'};
module.exports=async(req,res)=>{
if(req.method!=='POST')return res.status(405).json({error:'POST required'});
const pass=process.env.COURTCAST_ACCESS_CODE, key=process.env.ELEVENLABS_API_KEY;
const hash=s=>crypto.createHash('sha256').update(s).digest();
const event=req.body?.event;if(!Object.hasOwn(lines,event))return res.status(400).json({error:'Unknown event'});
// Prerecorded David clips cost nothing to serve, so no access code is needed for them.
const stored=process.env['COURTCAST_DAVID_'+event.toUpperCase()];if(stored){const bytes=Buffer.from(stored,'base64');if(bytes.length>1000){res.setHeader('Content-Type','audio/mpeg');res.setHeader('Cache-Control','public, max-age=86400');return res.send(bytes)}}
// Generating new audio costs money, so that path still requires the access code.
if(!pass||!crypto.timingSafeEqual(hash(String(req.headers['x-courtcast-code']||'')),hash(pass)))return res.status(503).json({error:'Announcer voice is not set up on this deployment yet.'});
if(!key)return res.status(503).json({error:'Stored announcer clip unavailable.'});
const voice=process.env.ELEVENLABS_VOICE_ID||'JBFqnCBsd6RMkjVDRZzb';if(!/^[a-zA-Z0-9_-]+$/.test(voice))return res.status(503).json({error:'Invalid voice ID configuration'});
try{const r=await fetch('https://api.elevenlabs.io/v1/text-to-speech/'+voice+'?output_format=mp3_44100_128',{method:'POST',headers:{'xi-api-key':key,'Content-Type':'application/json'},body:JSON.stringify({text:lines[event],model_id:'eleven_v3'}),signal:AbortSignal.timeout(25000)});if(!r.ok)return res.status(502).json({error:'ElevenLabs returned HTTP '+r.status});res.setHeader('Content-Type','audio/mpeg');return res.send(Buffer.from(await r.arrayBuffer()))}catch{return res.status(502).json({error:'Voice generation could not connect'})}
};