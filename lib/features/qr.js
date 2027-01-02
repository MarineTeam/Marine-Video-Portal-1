// A QR code for a short address. Pure; safe in the browser.
//
// Bytes only, error level M, versions 1 to 10 (up to 213 characters): all a
// check-in poster needs. Written here because the repo takes no dependency for
// one picture. The layout follows ISO/IEC 18004; the tables are its tables.

// Per version: total data codewords at level M, as [blocks, data per block]...
// and error-correction codewords per block.
const BLOCKS = [
  null,
  [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]],
  [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]],
];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const EXP = new Array(512);
const LOG = new Array(256);
for (let i = 0, x = 1; i < 255; i += 1) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 256) x ^= 0x11d;
}
for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function correction(data, size) {
  let generator = [1];
  for (let i = 0; i < size; i += 1) {
    const next = new Array(generator.length + 1).fill(0);
    generator.forEach((g, j) => {
      next[j] ^= g;
      next[j + 1] ^= mul(g, EXP[i]);
    });
    generator = next;
  }
  const rest = [...data, ...new Array(size).fill(0)];
  for (let i = 0; i < data.length; i += 1) {
    const lead = rest[i];
    if (lead) generator.forEach((g, j) => (rest[i + j] ^= mul(g, lead)));
  }
  return rest.slice(data.length);
}

function codewords(bytes) {
  const capacity = (v) => BLOCKS[v].slice(1).reduce((sum, [n, size]) => sum + n * size, 0);
  const version = BLOCKS.findIndex((b, v) => v && capacity(v) * 8 >= 4 + (v > 9 ? 16 : 8) + bytes.length * 8);
  if (version < 1) return null;
  const bits = [];
  const add = (value, length) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >> i) & 1);
  };
  add(4, 4);
  add(bytes.length, version > 9 ? 16 : 8);
  bytes.forEach((b) => add(b, 8));
  const total = capacity(version);
  add(0, Math.min(4, total * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < total; pad ^= 0xec ^ 0x11) data.push(pad);

  const [ecSize, ...groups] = BLOCKS[version];
  const blocks = [];
  let at = 0;
  for (const [n, size] of groups) {
    for (let i = 0; i < n; i += 1) {
      const part = data.slice(at, at + size);
      at += size;
      blocks.push({ part, ec: correction(part, ecSize) });
    }
  }
  const out = [];
  const longest = Math.max(...blocks.map((b) => b.part.length));
  for (let i = 0; i < longest; i += 1) for (const b of blocks) if (i < b.part.length) out.push(b.part[i]);
  for (let i = 0; i < ecSize; i += 1) for (const b of blocks) out.push(b.ec[i]);
  return { version, out };
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

// How hard the pattern would be to read: the standard's four penalties.
function penalty(grid) {
  const n = grid.length;
  let score = 0;
  let dark = 0;
  const lines = [...grid, ...grid.map((_, c) => grid.map((row) => row[c]))];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= n; i += 1) {
      if (i < n && line[i] === line[i - 1]) run += 1;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    const text = line.map(Number).join('');
    for (const pattern of ['10111010000', '00001011101']) {
      for (let i = text.indexOf(pattern); i >= 0; i = text.indexOf(pattern, i + 1)) score += 40;
    }
  }
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (grid[r][c]) dark += 1;
      if (r && c && grid[r][c] === grid[r - 1][c] && grid[r][c] === grid[r][c - 1] && grid[r][c] === grid[r - 1][c - 1]) score += 3;
    }
  }
  return score + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

const remainder = (value, divisor, bits) => {
  let rest = value << bits;
  for (let i = 31 - bits; i >= 0; i -= 1) if ((rest >> (i + bits)) & 1) rest ^= divisor << i;
  return rest;
};

// -> rows of true (dark) and false, or null when the text is too long.
export function qrGrid(text) {
  const made = codewords([...new TextEncoder().encode(text)]);
  if (!made) return null;
  const { version, out } = made;
  const n = 17 + version * 4;
  const base = Array.from({ length: n }, () => new Array(n).fill(null));
  const set = (r, c, on) => {
    if (r >= 0 && c >= 0 && r < n && c < n) base[r][c] = Boolean(on);
  };
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        set(r0 + r, c0 + c, ring !== 2 && ring !== 4);
      }
    }
  }
  const centres = ALIGN[version];
  for (const r of centres) {
    for (const c of centres) {
      if (base[r][c] !== null) continue; // where a corner square already is
      for (let y = -2; y <= 2; y += 1) for (let x = -2; x <= 2; x += 1) set(r + y, c + x, Math.max(Math.abs(y), Math.abs(x)) !== 1);
    }
  }
  for (let i = 8; i < n - 8; i += 1) {
    if (base[6][i] === null) set(6, i, i % 2 === 0);
    if (base[i][6] === null) set(i, 6, i % 2 === 0);
  }
  set(n - 8, 8, true);

  // Level M is 00; the mask's number follows it, and both are protected.
  const format = (grid, mask) => {
    const value = ((mask << 10) | remainder(mask, 0x537, 10)) ^ 0x5412;
    for (let i = 0; i < 15; i += 1) {
      const on = Boolean((value >> i) & 1);
      const a = i < 6 ? [i, 8] : i < 8 ? [i + 1, 8] : i === 8 ? [8, 7] : [8, 14 - i];
      const b = i < 8 ? [8, n - 1 - i] : [n - 15 + i, 8];
      grid[a[0]][a[1]] = on;
      grid[b[0]][b[1]] = on;
    }
  };
  format(base, 0); // holds the places until the mask is known
  if (version >= 7) {
    const value = (version << 12) | remainder(version, 0x1f25, 12);
    for (let i = 0; i < 18; i += 1) {
      const on = (value >> i) & 1;
      set(Math.floor(i / 3), n - 11 + (i % 3), on);
      set(n - 11 + (i % 3), Math.floor(i / 3), on);
    }
  }

  const free = [];
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right -= 1;
    for (let i = 0; i < n; i += 1) {
      const r = up ? n - 1 - i : i;
      for (const c of [right, right - 1]) if (base[r][c] === null) free.push([r, c]);
    }
  }
  let best = null;
  MASKS.forEach((mask, number) => {
    const grid = base.map((row) => [...row]);
    free.forEach(([r, c], i) => {
      const bit = i < out.length * 8 ? (out[i >> 3] >> (7 - (i & 7))) & 1 : 0;
      grid[r][c] = Boolean(bit) !== mask(r, c);
    });
    format(grid, number);
    const score = penalty(grid);
    if (!best || score < best.score) best = { grid, score };
  });
  return best.grid;
}

// The dark squares as one SVG path, in units of a square.
export const qrPath = (grid) =>
  grid.flatMap((row, r) => row.map((on, c) => (on ? `M${c} ${r}h1v1h-1z` : '')).filter(Boolean)).join('');
