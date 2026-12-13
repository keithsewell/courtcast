const crypto=require('node:crypto');
const voices={
veteran:{voice:'onyx',instructions:'An experienced American basketball play-by-play broadcaster. Rich, confident, crisp, conversational. Quick athletic cadence. Sound genuinely excited on big plays, never robotic or theatrical. Speak only the supplied words.'},
hype:{voice:'ash',instructions:'Energetic basketball arena and pickup game announcer. Explosive but intelligible, punchy, confident, natural. Quick reactions, strong emphasis, no added words.'},
street:{voice:'verse',instructions:'Charismatic relaxed American pickup basketball commentator. Cool and rhythmic, playful energy, conversational and authentic, never forced slang. Short quick calls, no added words.'},
playmaker:{voice:'marin',instructions:'Confident upbeat female American sports broadcaster. Sharp timing, clear diction, warm personality and exciting calls. Short punchy reactions, no added words.'}
};
const clips={intro:'CourtCast is on air. Let the game begin!',shot1:"Lets it fly!",shot2:'Shot goes up!',shot3:'Puts it up!',rim1:'Off the iron!',rim2:'Hits the rim!',rebound1:'Grabs the rebound!',rebound2:'Gets the rebound!',score:'Count it!',winner:'That is the game!'};
module.exports=async(req,res)=>{
res.setHeader('Cache-Control','no-store');
if(req.method!=='POST')return res.status(405).json({error:'POST required'});
const key=process.env.OPENAI_API_KEY,pass=process.env.COURTCAST_ACCESS_CODE;
if(!key||!pass)return res.status(503).json({error:'Voice server is not configured.'});
const hash=s=>crypto.createHash('sha256').update(s).digest();
if(!crypto.timingSafeEqual(hash(String(req.headers['x-courtcast-code']||'')),hash(pass)))return res.status(401).json({error:'Invalid beta access code'});
const {voice,clip}=req.body||{};
if(!Object.hasOwn(voices,voice)||!Object.hasOwn(clips,clip))return res.status(400).json({error:'Unknown announcer or clip'});
const preset=voices[voice];
try{
const upstream=await fetch('https://api.openai.com/v1/audio/speech',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({model:'gpt-4o-mini-tts',voice:preset.voice,input:clips[clip],instructions:preset.instructions+' Deliver like an urgent live reaction, not narration. Start immediately, no pauses between words, finish sharply. Aim for under one second for short calls.',speed:1.28,response_format:'mp3'}),signal:AbortSignal.timeout(24000)});
if(!upstream.ok){const detail=await upstream.json().catch(()=>({}));const safe=x=>typeof x==='string'&&/^[a-zA-Z0-9_.:-]{1,100}$/.test(x)?x:'unknown';console.warn('Voice provider HTTP '+upstream.status+' preset='+voice+' clip='+clip+' type='+safe(detail.error?.type)+' code='+safe(detail.error?.code));return res.status(502).json({error:'Voice service HTTP '+upstream.status+(upstream.status===403?' — enable Audio speech write permission on your OpenAI API key.':'. Check API permissions and billing.')});}
const bytes=Buffer.from(await upstream.arrayBuffer());res.setHeader('Content-Type','audio/mpeg');return res.status(200).send(bytes);
}catch(e){return res.status(502).json({error:'Voice generation timed out or could not connect.'});}
};