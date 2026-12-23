// Builds the promo video with the explainer-video engine.
//   node video/build.mjs voice    record the voiceover lines, write timeline.js and the captions
//   node video/build.mjs check    run the engine's readcheck
//   node video/build.mjs render   mix the audio and render out/pagelift-promo-16x9.mp4, then copy it to docs/assets
//   node video/build.mjs          all three
// Needs: the engine at ~/.cache/doorlessai/explainer-video, ffmpeg, and video/.venv with edge-tts numpy scipy pillow.
// Only the text in narration.json is sent to the text-to-speech service.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { soundEvents } from './events.js';

const here = dirname(fileURLToPath(import.meta.url));
const engine = process.env.EXPLAINER_ROOT || join(homedir(), '.cache/doorlessai/explainer-video');
const out = join(here, 'out');
const vo = join(out, 'vo');
const docs = join(here, '..', 'docs', 'assets');
mkdirSync(vo, { recursive: true });
const env = { ...process.env, PATH: join(here, '.venv', 'bin') + ':' + process.env.PATH };
const run = (cmd, args) => execFileSync(cmd, args, { env, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 1 << 26 });

const LEAD = 0.45; // silence before the first word of the film
const GAP = 0.55; // silence between lines
const TAIL = 1.6; // hold on the last frame

function voice() {
  const { voice, rate, lines } = JSON.parse(readFileSync(join(here, 'narration.json'), 'utf8'));
  const starts = [];
  const cues = [];
  let t = LEAD;
  lines.forEach((text, i) => {
    const wav = join(vo, 'line' + i + '.wav');
    const json = join(vo, 'line' + i + '.json');
    run('python', [join(engine, 'core/audio/tts_align.py'), '--text', text, '--voice', voice, '--rate', rate, '--out-wav', wav, '--out-json', json]);
    const data = JSON.parse(readFileSync(json, 'utf8'));
    if (data.engine !== 'edge-tts') throw new Error('line ' + i + ' fell back to ' + data.engine);
    const words = data.cues.flatMap((c) => c.words);
    const first = words[0].start;
    const last = words.at(-1).end;
    starts.push(Number((t - 0.35).toFixed(3)));
    // captions: split the line at sentence ends and commas, keeping the spoken timing
    const parts = text.match(/[^.?!,:]+[.?!,:]*/g).map((p) => p.trim()).filter(Boolean);
    let w = 0;
    const lineCues = [];
    for (const part of parts) {
      const count = part.split(/\s+/).length;
      const slice = words.slice(w, w + count);
      w += count;
      if (!slice.length) continue;
      lineCues.push({ start: t + slice[0].start - first, end: t + slice.at(-1).end - first, text: part });
    }
    // join very short pieces to their neighbour
    for (const cue of lineCues) {
      const prev = cues.at(-1);
      if (prev && prev.line === i && (cue.text.split(' ').length < 3 || prev.text.split(' ').length < 3) && (prev.text + ' ' + cue.text).length <= 60) {
        prev.text += ' ' + cue.text;
        prev.end = cue.end;
      } else cues.push({ ...cue, line: i });
    }
    data.offset = t - first;
    writeFileSync(json, JSON.stringify(data));
    t += last - first + GAP;
  });
  const duration = Number((t - GAP + TAIL).toFixed(2));
  cues.forEach((c, i) => {
    c.start = Number(Math.max(0, c.start - 0.08).toFixed(3));
    const next = cues[i + 1];
    c.end = Number(Math.min(c.end + 0.35, next ? next.start - 0.1 : duration - 0.2).toFixed(3));
  });
  const timeline = { duration, starts: [...starts.map((s, i) => (i === 0 ? 0 : s)), duration], cues: cues.map(({ start, end, text }) => ({ start, end, text })) };
  writeFileSync(join(here, 'timeline.js'), '// Written by build.mjs from the recorded voiceover. Do not edit by hand.\nexport const TL = ' + JSON.stringify(timeline, null, 2) + ';\n');

  // one voice track with every line at its place
  run('python', ['-c', `
import json, sys, numpy as np
from scipy.io import wavfile
vo, n, dur = sys.argv[1], int(sys.argv[2]), float(sys.argv[3])
sr = 48000
mix = np.zeros((int(dur * sr), 2), dtype=np.float32)
for i in range(n):
    rate, a = wavfile.read(f"{vo}/line{i}.wav")
    assert rate == sr, rate
    a = a.astype(np.float32) / (32768.0 if a.dtype == np.int16 else 1.0)
    if a.ndim == 1: a = np.stack([a, a], axis=1)
    off = int(json.load(open(f"{vo}/line{i}.json"))["offset"] * sr)
    src0 = max(0, -off); off = max(0, off)
    seg = a[src0:src0 + len(mix) - off]
    mix[off:off + len(seg)] += seg
wavfile.write(f"{vo}/voice.wav", sr, (np.clip(mix, -1, 1) * 32767).astype(np.int16))
`, vo, String(lines.length), String(duration)]);

  const stamp = (s, sep) => {
    const ms = Math.round(s * 1000);
    const p = (n, l = 2) => String(n).padStart(l, '0');
    return p(Math.floor(ms / 3600000)) + ':' + p(Math.floor(ms / 60000) % 60) + ':' + p(Math.floor(ms / 1000) % 60) + sep + p(ms % 1000, 3);
  };
  writeFileSync(join(out, 'pagelift-promo-16x9.srt'), timeline.cues.map((c, i) => i + 1 + '\n' + stamp(c.start, ',') + ' --> ' + stamp(c.end, ',') + '\n' + c.text + '\n').join('\n'));
  writeFileSync(join(out, 'pagelift-promo-16x9.vtt'), 'WEBVTT\n\n' + timeline.cues.map((c) => stamp(c.start, '.') + ' --> ' + stamp(c.end, '.') + '\n' + c.text + '\n').join('\n'));
  console.log('duration', duration, 'starts', timeline.starts.join(' '));
}

async function timeline() {
  return (await import(join(here, 'timeline.js') + '?t=' + Date.now())).TL;
}

function check() {
  const report = run('node', [join(engine, 'core/render/readcheck.mjs'), join(here, 'index.html'), '--aspect', '16:9']);
  console.log(report.slice(-1500));
  if (!/"passed":\s*true/.test(report)) throw new Error('readcheck failed');
}

async function render() {
  const TL = await timeline();
  const events = join(vo, 'events.json');
  writeFileSync(events, JSON.stringify(soundEvents(TL.starts)));
  run('python', [join(engine, 'core/audio/mix_master.py'), '--duration', String(TL.duration), '--bgm', 'bento_warm', '--events-json', events, '--voice', join(vo, 'voice.wav'), '--out', join(vo, 'mix.wav')]);
  const mp4 = join(out, 'pagelift-promo-16x9.mp4');
  run('node', [join(engine, 'core/render/render-video.mjs'), join(here, 'index.html'), '--aspect', '16:9', '--fps', '30', '--duration', String(TL.duration), '--audio', join(vo, 'mix.wav'), '--out', mp4]);
  const poster = join(out, 'poster.jpg');
  run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(TL.starts[1] + 4.2), '-i', mp4, '-frames:v', '1', '-q:v', '3', poster]);
  mkdirSync(docs, { recursive: true });
  copyFileSync(mp4, join(docs, 'pagelift-promo.mp4'));
  copyFileSync(poster, join(docs, 'poster.jpg'));
  copyFileSync(join(out, 'pagelift-promo-16x9.srt'), join(docs, 'pagelift-promo.srt'));
  copyFileSync(join(out, 'pagelift-promo-16x9.vtt'), join(docs, 'pagelift-promo.vtt'));
  console.log('rendered', mp4);
}

const steps = process.argv.slice(2);
if (!steps.length || steps.includes('voice')) voice();
if (!steps.length || steps.includes('check')) check();
if (!steps.length || steps.includes('render')) await render();
