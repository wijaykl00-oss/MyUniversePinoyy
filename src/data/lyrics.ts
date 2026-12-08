export type LyricMark = 'warn' | 'error' | 'info' | 'ok';

export interface LyricBadge {
  text: string;
  kind: LyricMark;
}

export interface LyricLineConfig {
  t: number;
  end: number;
  code: string;
  mark?: LyricMark;
  badge?: LyricBadge;
}

/**
 * Preserved Lyricode engine configuration (based on lyric-code_b0c4eea2.html).
 * duration is null so total duration strictly follows real MP3 metadata.
 */
export const LYRICODE_CONFIG = {
  fontSize: 28,
  outroSeconds: 7,
  wordColors: ['#ff2bd6', '#ff9bea'],
  wordHighlight: 'follow' as const,
  zoom: 0.94,
  typingKick: 0.028,
  tilt: { z: 6.5, y: 13, x: 5.5 },
  perspective: 820,
};

/**
 * Exact verbatim lyrics and exact absolute timestamps (in seconds) from Section H.
 * 01:48 = 108s ... 04:06 = 246s.
 * Every string literal preserves exact spelling without inventing or altering any lyric.
 */
export const LYRICODE_LINES: LyricLineConfig[] = [
  {
    t: 108,
    end: 112.1,
    code: 'const dream: Future = await open({{about:}} "Aku selalu bermimpi tentang");',
    mark: 'info',
    badge: { text: 'dreaming', kind: 'info' },
  },
  {
    t: 113,
    end: 117.1,
    code: 'const promise = "Indah hari tua bersamamu";',
  },
  {
    t: 118,
    end: 121.3,
    code: 'guard({{always:}} "Tetap cantik rambut panjangmu");',
    mark: 'ok',
    badge: { text: 'timeless', kind: 'ok' },
  },
  {
    t: 122,
    end: 125.4,
    code: 'if (years.pass) keep("Meskipun nanti tak hitam lagi");',
  },
  {
    t: 126,
    end: 130.1,
    code: 'while (countdown("Bila habis sudah waktu ini")) {',
    mark: 'warn',
  },
  {
    t: 131,
    end: 135.2,
    code: '  await leave({{from:}} "Tak lagi berpijak pada dunia");',
    mark: 'warn',
    badge: { text: 'eternal', kind: 'warn' },
  },
  {
    t: 136,
    end: 140.2,
    code: '  const life: Soul = spend("Telah aku habiskan sisa hidupku");',
  },
  {
    t: 141,
    end: 144.4,
    code: '  return devote({{to:}} "Hanya untukmu");',
    mark: 'ok',
    badge: { text: 'only you', kind: 'ok' },
  },
  {
    t: 146,
    end: 150.2,
    code: 'const heart: Love = "Dan telah habis sudah cinta ini";',
    mark: 'error',
  },
  {
    t: 151,
    end: 155.2,
    code: 'if (world.asks) throw new Error("Tak lagi tersisa untuk dunia");',
    mark: 'error',
    badge: { text: 'all yours', kind: 'error' },
  },
  {
    t: 156,
    end: 160.3,
    code: 'await seal({{reason:}} "Karena telah ku habiskan sisa cintaku");',
  },
  {
    t: 161,
    end: 164.6,
    code: 'return belong({{to:}} "Hanya untukmu");',
    mark: 'info',
    badge: { text: 'forever', kind: 'info' },
  },
  {
    t: 167,
    end: 171.8,
    code: 'export const vow: Forever = "Untukmu, hidup dan matiku";',
    mark: 'ok',
    badge: { text: 'vow', kind: 'ok' },
  },
  // Long instrumental pause from 167s -> 181s (line 13 stays gleaming cleanly until 03:01)
  {
    t: 181,
    end: 184.8,
    code: 'onSeasonChange("Bila musim berganti");',
    mark: 'info',
  },
  {
    t: 186,
    end: 189.8,
    code: 'await waitUntil("Sampai waktu terhenti");',
    mark: 'warn',
    badge: { text: 'still here', kind: 'warn' },
  },
  {
    t: 191,
    end: 194.8,
    code: 'if (world.turns) ignore("Walau dunia membenci");',
    mark: 'error',
  },
  {
    t: 196,
    end: 199.9,
    code: 'return stay({{here:}} "Ku kan tetap di sini");',
    mark: 'ok',
    badge: { text: 'by your side', kind: 'ok' },
  },
  {
    t: 201,
    end: 205.1,
    code: 'while (countdown("Bila habis sudah waktu ini")) {',
  },
  {
    t: 206,
    end: 210.2,
    code: '  await leave({{from:}} "Tak lagi berpijak pada dunia");',
    mark: 'warn',
  },
  {
    t: 211,
    end: 215.2,
    code: '  const life: Soul = spend("Telah aku habiskan sisa hidupku");',
    mark: 'info',
    badge: { text: 'devoted', kind: 'info' },
  },
  {
    t: 216,
    end: 219.5,
    code: '  return devote({{to:}} "Hanya untukmu");',
    mark: 'ok',
  },
  {
    t: 221,
    end: 225.1,
    code: 'let love: Infinity = "Bila habis sudah cinta ini";',
    mark: 'error',
  },
  {
    t: 226,
    end: 230.2,
    code: 'if (world.asks) reply("Tak lagi tersisa untuk dunia");',
    mark: 'error',
    badge: { text: 'complete', kind: 'error' },
  },
  {
    t: 231,
    end: 235.2,
    code: 'await seal({{reason:}} "Karena telah ku habiskan sisa cintaku");',
  },
  {
    t: 236,
    end: 239.5,
    code: 'return belong({{to:}} "Hanya untukmu");',
    mark: 'info',
  },
  {
    t: 241,
    end: 245.2,
    code: 'await seal({{forever:}} "Karena telah ku habiskan sisa cintaku");',
    mark: 'warn',
    badge: { text: 'infinite', kind: 'warn' },
  },
  {
    t: 246,
    end: 249.6,
    code: 'export default "Hanya untukmu";',
    mark: 'ok',
    badge: { text: 'always', kind: 'ok' },
  },
];
