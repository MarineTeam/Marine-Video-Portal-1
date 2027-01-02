// The parts of make-media.mjs that only work things out.

// Where each spoken sentence goes, and how much faster it must be said, so that
// the voice keeps up with the picture. `lengths` are what each takes to say.
// A long one is hurried a little, and then allowed to run into the next pause.
export const FASTEST = 1.3;
export function placeParts(parts, lengths) {
  const out = [];
  let free = 0;
  parts.forEach((part, i) => {
    const at = Math.max(part.start, free);
    const next = parts[i + 1]?.start ?? Infinity;
    const room = Math.max(0.5, next - at);
    const speed = Math.min(FASTEST, Math.max(1, lengths[i] / room));
    out.push({ at, speed });
    free = at + lengths[i] / speed + 0.12;
  });
  return out;
}

// The samples of a WAV file, wherever its header ends.
export function samplesOf(wav) {
  let at = 12;
  while (at + 8 <= wav.length) {
    const size = wav.readUInt32LE(at + 4);
    if (wav.toString('latin1', at, at + 4) === 'data') return wav.subarray(at + 8, Math.min(wav.length, at + 8 + size));
    at += 8 + size + (size % 2);
  }
  throw new Error('the voice sent something that is not sound');
}

// A cue as a few short lines one after another, each for its share of the time.
// Scripts written without spaces are cut by length alone.
export function shortLines(cue) {
  const text = cue.text.replace(/\s+/g, ' ').trim();
  const wide = /[\u3000-\u9fff\uac00-\ud7af]/.test(text);
  const most = wide ? 12 : 30;
  const lines = [];
  for (const word of wide && !text.includes(' ') ? [...text] : text.split(' ')) {
    const gap = wide ? '' : ' ';
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + gap.length + word.length <= most) lines[lines.length - 1] = `${last}${gap}${word}`;
    else lines.push(word);
  }
  const letters = lines.reduce((n, l) => n + l.length, 0) || 1;
  let at = cue.start;
  return lines.map((line) => {
    const start = at;
    at += ((cue.end - cue.start) * line.length) / letters;
    return { start, end: at, text: line };
  });
}

const stamp = (s) => {
  const c = Math.max(0, Math.round(s * 100));
  const two = (n) => String(n).padStart(2, '0');
  return `${Math.floor(c / 360000)}:${two(Math.floor(c / 6000) % 60)}:${two(Math.floor(c / 100) % 60)}.${two(c % 100)}`;
};
// A subtitle file for the words on a clip. Braces and backslashes are commands
// in this format, so they are taken out of what was said.
export function captionFile(cues) {
  const lines = cues.flatMap(shortLines).filter((l) => l.end > l.start);
  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Words,Noto Sans,72,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,6,2,2,80,80,420,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${lines.map((l) => `Dialogue: 0,${stamp(l.start)},${stamp(l.end)},Words,,0,0,0,,${l.text.replace(/[{}\\]/g, '')}`).join('\n')}
`;
}

// What ffmpeg does to the picture. `words` is the subtitle file's plain name.
export function pictureFilter(fit, words) {
  const end = `${words ? `,ass=${words}` : ''},format=yuv420p[out]`;
  if (fit === 'whole') {
    return (
      '[0:v]split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,gblur=sigma=40,eq=brightness=-0.15[back];' +
      `[b]scale=1080:1920:force_original_aspect_ratio=decrease[front];[back][front]overlay=(W-w)/2:(H-h)/2,setsar=1${end}`
    );
  }
  const x = { left: '0', right: 'in_w-out_w' }[fit] || '(in_w-out_w)/2';
  return `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920:${x},setsar=1${end}`;
}
