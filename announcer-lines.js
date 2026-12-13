/* CourtCast announcer script — every line the announcer can say. Shared by the browser and /api/line.
   Only lines listed here (plus the numeric templates) can be voiced, so the voice API can't be abused. */
(function (root) {
  const L = {
    intro: ['Welcome to CourtCast! Let\'s get some buckets.', 'CourtCast is live. Shooter, you\'re on the clock.', 'Lights on, hoop ready. Let\'s go to work!'],
    shot: ['Shot\'s up!', 'Lets it fly!', 'Puts it up!', 'Here\'s the shot!', 'Rises up!', 'Lets it go!'],
    make: ['Bang!', 'Count it!', 'Nothing but net!', 'Wet!', 'Splash!', 'Money!', 'Cash!', 'Drains it!', 'Buckets!', 'Gets it to go!',
      'Right on the money!', 'Too easy!', 'That\'s good!', 'Bottoms!', 'From way out there... got it!', 'Cooked it!', 'Yes sir!', 'Smooth!', 'In and out... no! It stays in!', 'Pure!'],
    miss: ['No good.', 'Off the mark.', 'Rims out!', 'Just short.', 'Not this time.', 'Back iron.', 'So close!', 'Won\'t go.', 'Off the front.', 'Bricked it!',
      'In and out!', 'Rattles out.', 'Long.', 'Shake it off.', 'Next one.'],
    heat3: ['Three in a row! Heating up!', 'Three straight! Feeling it now!', 'That\'s three in a row!'],
    heat5: ['Five straight! On fire!', 'Somebody call the fire department!', 'Five in a row! Can\'t miss!'],
    heat8: ['Eight straight! This is unreal!', 'Unconscious! Eight in a row!'],
    cold3: ['Three misses in a row. Reset and find your rhythm.', 'Cold spell right now.', 'Rim is not friendly tonight.'],
    breakCold: ['Finally! Ends the drought!', 'There it is! Back in rhythm!', 'Breaks the cold streak!'],
    idle: ['The rim is waiting.', 'Take your time... set your feet.', 'Deep breath. Find your spot.', 'Crowd\'s getting restless!', 'Let\'s see another one.',
      'Elbow in, follow through.', 'Ball\'s in your hands. Make something happen.', 'Practice makes buckets.', 'Every rep counts.', 'Lock in.',
      'This is where shooters are made.', 'Quiet in the gym... for now.', 'Legs into it!', 'Somebody\'s getting warmed up.', 'Ready when you are.'],
  };
  // Numeric templates: rendered from validated numbers only
  const T = {
    stat: (m, a) => `That's ${m} for ${a}.`,
    pct: p => `Shooting ${p} percent.`,
    makes: n => `That's ${n} makes!`,
  };
  function text(id) {
    let m = /^([a-zA-Z]+[0-9]?)_(\d+)$/.exec(id);
    if (m && L[m[1]] && L[m[1]][+m[2]] !== undefined) return L[m[1]][+m[2]];
    m = /^stat_(\d{1,3})_(\d{1,3})$/.exec(id); if (m && +m[1] <= +m[2] && +m[2] <= 200) return T.stat(+m[1], +m[2]);
    m = /^pct_(\d{1,3})$/.exec(id); if (m && +m[1] <= 100) return T.pct(+m[1]);
    m = /^makes_(\d{1,3})$/.exec(id); if (m && +m[1] % 5 === 0 && +m[1] <= 200) return T.makes(+m[1]);
    return null;
  }
  const api = { lines: L, text, ids: cat => (L[cat] || []).map((_, i) => cat + '_' + i) };
  root.CourtCastLines = api; if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
