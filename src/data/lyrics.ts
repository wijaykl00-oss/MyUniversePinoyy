export interface LyricLineConfig {
  t: number;
  end: number;
  text: string;
}

/**
 * Original Lyricode engine camera, zoom, tilt & pink word-highlight configuration.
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
 * Pure verbatim Indonesian lyrics with exact absolute timestamps (01:48 = 108s -> 04:06 = 246s).
 * Zero programming syntax or code symbols — strictly song lyrics only.
 */
export const LYRICODE_LINES: LyricLineConfig[] = [
  { t: 108, end: 112.1, text: 'Aku selalu bermimpi tentang' },
  { t: 113, end: 117.1, text: 'Indah hari tua bersamamu' },
  { t: 118, end: 121.3, text: 'Tetap cantik rambut panjangmu' },
  { t: 122, end: 125.4, text: 'Meskipun nanti tak hitam lagi' },
  { t: 126, end: 130.1, text: 'Bila habis sudah waktu ini' },
  { t: 131, end: 135.2, text: 'Tak lagi berpijak pada dunia' },
  { t: 136, end: 140.2, text: 'Telah aku habiskan sisa hidupku' },
  { t: 141, end: 144.4, text: 'Hanya untukmu' },
  { t: 146, end: 150.2, text: 'Dan telah habis sudah cinta ini' },
  { t: 151, end: 155.2, text: 'Tak lagi tersisa untuk dunia' },
  { t: 156, end: 160.3, text: 'Karena telah ku habiskan sisa cintaku' },
  { t: 161, end: 164.6, text: 'Hanya untukmu' },
  { t: 167, end: 171.8, text: 'Untukmu, hidup dan matiku' },
  // Instrumental pause 167s -> 181s (line 13 stays gleaming cleanly until 03:01)
  { t: 181, end: 184.8, text: 'Bila musim berganti' },
  { t: 186, end: 189.8, text: 'Sampai waktu terhenti' },
  { t: 191, end: 194.8, text: 'Walau dunia membenci' },
  { t: 196, end: 199.9, text: 'Ku kan tetap di sini' },
  { t: 201, end: 205.1, text: 'Bila habis sudah waktu ini' },
  { t: 206, end: 210.2, text: 'Tak lagi berpijak pada dunia' },
  { t: 211, end: 215.2, text: 'Telah aku habiskan sisa hidupku' },
  { t: 216, end: 219.5, text: 'Hanya untukmu' },
  { t: 221, end: 225.1, text: 'Bila habis sudah cinta ini' },
  { t: 226, end: 230.2, text: 'Tak lagi tersisa untuk dunia' },
  { t: 231, end: 235.2, text: 'Karena telah ku habiskan sisa cintaku' },
  { t: 236, end: 239.5, text: 'Hanya untukmu' },
  { t: 241, end: 245.2, text: 'Karena telah ku habiskan sisa cintaku' },
  { t: 246, end: 249.6, text: 'Hanya untukmu' },
];
