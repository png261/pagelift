// Sound cues, relative to the scene starts in timeline.js. Used by the page and by build.mjs.
export function soundEvents(S) {
  const ev = (t, sfx, gain = 0.45, pan = 0) => ({ t: Number(t.toFixed(2)), sfx, gain, pan });
  return [
    ev(S[0] + 0.9, 'keystroke', 0.35), ev(S[0] + 1.2, 'keystroke', 0.35), ev(S[0] + 1.5, 'keystroke', 0.35), ev(S[0] + 1.8, 'keystroke', 0.35),
    ev(S[0] + 2.95, 'pop', 0.4, 0.3), ev(S[0] + 3.95, 'pop', 0.4, 0.3), ev(S[0] + 4.6, 'pop', 0.4, 0.3),
    ev(S[1] - 0.05, 'whoosh', 0.35), ev(S[1] + 1.55, 'click', 0.6, 0.3), ev(S[1] + 1.65, 'pop', 0.45, 0.3), ev(S[1] + 3.4, 'chime', 0.4),
    ev(S[2] - 0.05, 'whoosh', 0.35), ev(S[2] + 0.9, 'data_tick', 0.45, 0.3), ev(S[2] + 1.5, 'data_tick', 0.45, 0.3), ev(S[2] + 2.1, 'data_tick', 0.45, 0.3), ev(S[2] + 4.3, 'marker', 0.4),
    ev(S[3] - 0.05, 'whoosh', 0.35), ev(S[3] + 0.7, 'click', 0.5), ev(S[3] + 1.5, 'click', 0.5), ev(S[3] + 2.4, 'click', 0.5), ev(S[3] + 4.0, 'pop', 0.45, 0.3),
    ev(S[4] - 0.05, 'whoosh', 0.3), ev(S[4] + 1.0, 'pop', 0.4, -0.3), ev(S[4] + 2.6, 'pop', 0.4, -0.3),
    ev(S[5] - 0.05, 'whoosh', 0.35), ev(S[5] + 0.5, 'pop', 0.4, -0.3), ev(S[5] + 1.9, 'pop', 0.45, 0.3), ev(S[5] + 6.2, 'chime', 0.4),
    ev(S[6] - 0.05, 'whoosh', 0.35), ev(S[6] + 0.4, 'pop', 0.45), ev(S[6] + 1.6, 'chime', 0.45),
  ];
}
