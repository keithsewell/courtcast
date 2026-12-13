/* CourtCast announcer script — every line the announcer can say. Shared by the browser and /api/line.
   Only these lines (plus numeric templates and {name} templates with a validated name) can be voiced. */
(function (root) {
  const L = {
    intro: ['Welcome to CourtCast! Let\'s get some buckets.', 'CourtCast is live. Shooter, you\'re on the clock.', 'Lights on, hoop ready. Let\'s go to work!',
      'Good evening and welcome to the hottest gym in town!', 'Ladies and gentlemen... it is shooting time!'],
    shot: ['Shot\'s up!', 'Lets it fly!', 'Puts it up!', 'Here\'s the shot!', 'Rises up!', 'Lets it go!', 'Fires away!', 'Looking for the bucket!'],
    make: ['Bang!', 'Count it!', 'Nothing but net!', 'Wet!', 'Splash!', 'Money!', 'Cash!', 'Drains it!', 'Buckets!', 'Gets it to go!',
      'Right on the money!', 'Too easy!', 'That\'s good!', 'Bottoms!', 'Cooked it!', 'Yes sir!', 'Smooth!', 'Pure!', 'Butter!', 'Just a little touch!',
      'Is that legal?', 'File that under: unstoppable.', 'Somebody check the rim, I think it\'s scared.', 'Textbook!', 'Mercy!', 'Get the mop, it\'s wet out here!',
      'Like you were born doing it!', 'That one never had a doubt!', 'Strings are still shaking!', 'Silky!'],
    makeFirst: ['First bucket of the night!', 'And we\'re on the board!', 'Gets the first one to fall!'],
    miss: ['No good.', 'Off the mark.', 'Rims out!', 'Just short.', 'Not this time.', 'Back iron.', 'So close!', 'Won\'t go.', 'Off the front.', 'Bricked it!',
      'In and out!', 'Rattles out.', 'Long.', 'Shake it off.', 'Next one.', 'The rim said no thank you.', 'That one had a mind of its own.',
      'Ooh, the rim is playing defense tonight.', 'Hey, even the greats miss.', 'Let\'s pretend we didn\'t see that.', 'Wrong address on that one.',
      'Not your best work.', 'The ball wanted to stay out here with us.', 'Close enough for practice.', 'Swing and a miss.'],
    heat3: ['Three in a row! Heating up!', 'Three straight! Feeling it now!', 'That\'s three in a row!', 'Three straight! The hoop is starting to look like an ocean!'],
    heat5: ['Five straight! The nets are smoking!', 'Somebody call the fire department!', 'Five in a row! Can\'t miss!', 'Five straight! This is getting ridiculous!'],
    heat8: ['Eight straight! This is unreal!', 'Unconscious! Eight in a row!', 'Eight in a row! Put this one in the history books!'],
    heat10: ['Ten straight! Somebody frame this net!', 'Double digits in a row! I\'m running out of words!'],
    cold3: ['Three misses in a row. Reset and find your rhythm.', 'Cold spell right now.', 'Rim is not friendly tonight.', 'Little drought here. It happens to the best.'],
    cold5: ['Five straight misses. Let\'s get one easy shot and build from there.', 'We have officially entered the brick zone.', 'Deep breath. Same shot, smooth release.'],
    breakCold: ['Finally! Ends the drought!', 'There it is! Back in rhythm!', 'Breaks the cold streak!', 'The rim finally said yes!', 'Welcome back!'],
    breakHot: ['And the streak ends. Still a great run!', 'Streak\'s over, but what a heater that was.', 'Finally misses one. We were starting to think the hoop was rigged.'],
    idle: ['The rim is waiting.', 'Take your time... set your feet.', 'Deep breath. Find your spot.', 'Crowd\'s getting restless!', 'Let\'s see another one.',
      'Elbow in, follow through.', 'Ball\'s in your hands. Make something happen.', 'Practice makes buckets.', 'Every rep counts.', 'Lock in.',
      'This is where shooters are made.', 'Quiet in the gym... for now.', 'Legs into it!', 'Ready when you are.', 'Fans are on their feet. Well, some of them.',
      'Is it a timeout? Nobody called a timeout.', 'I could go for a hot dog right now.', 'The scouts are watching. Probably.', 'Hoop\'s not going anywhere.',
      'Any day now!', 'Hydrate! Then shoot.', 'Somewhere, a rim is nervous.'],
    // Player-name templates ({name} is filled in with a validated name)
    nIntro: ['Starting tonight... {name}!', 'Welcome to the {name} show!', 'Now shooting... {name}!'],
    nMake: ['{name} drains it!', '{name}! Count it!', '{name} with the bucket!', 'Money from {name}!', '{name}... nothing but net!', 'That\'s {name}! Splash!', '{name} makes it look easy!', 'Get used to that from {name}!'],
    nMiss: ['{name} can\'t get it to go.', 'Rims out for {name}.', 'Not this time, {name}.', '{name} will want that one back.', 'Shake it off, {name}.'],
    nHeat: ['{name} is heating up!', 'You can\'t stop {name} right now!', '{name} is in the zone!', 'Somebody guard {name}!'],
    nCold: ['Come on {name}, you got this.', '{name} is due for one.', 'Stay with it, {name}.'],
    nIdle: ['{name}, the rim is waiting.', 'All eyes on {name}.', 'Whenever you\'re ready, {name}.'],
  };
  const NAME_RE = /^[A-Za-z][A-Za-z .'-]{0,19}$/;
  const T = {
    stat: (m, a) => `That's ${m} for ${a}.`,
    pct: p => `Shooting ${p} percent.`,
    makes: n => `That's ${n} makes!`,
  };
  const parse = id => { const m = /^([a-zA-Z]+[0-9]*)_(\d+)$/.exec(id); return m && L[m[1]] && L[m[1]][+m[2]] !== undefined ? L[m[1]][+m[2]] : null; };
  function text(id, name) {
    const s = parse(id);
    if (s !== null) {
      if (s.includes('{name}')) { if (!name || !NAME_RE.test(name)) return null; return s.split('{name}').join(name.trim()); }
      return s;
    }
    let m = /^stat_(\d{1,3})_(\d{1,3})$/.exec(id); if (m && +m[1] <= +m[2] && +m[2] <= 200) return T.stat(+m[1], +m[2]);
    m = /^pct_(\d{1,3})$/.exec(id); if (m && +m[1] <= 100) return T.pct(+m[1]);
    m = /^makes_(\d{1,3})$/.exec(id); if (m && +m[1] % 5 === 0 && +m[1] <= 200) return T.makes(+m[1]);
    return null;
  }
  // Delivery style for expressive voices
  const mood = id => /^(make|nMake|heat|nHeat|breakCold|makeFirst|intro|nIntro|makes_)/.test(id) ? 'excited' : /^(miss|nMiss|cold|nCold|breakHot)/.test(id) ? 'miss' : 'calm';
  const api = { lines: L, text, mood, validName: n => !!n && NAME_RE.test(n), hasName: id => String(parse(id) || '').includes('{name}'), ids: cat => (L[cat] || []).map((_, i) => cat + '_' + i) };
  root.CourtCastLines = api; if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
