export const AUDIO_SRC = '/assets/aistudio/Surat_Cinta_Untuk_Starla_556d7b73.mp3';

/**
 * Exact timeline milestones in absolute seconds from the audio track.
 * 00:00 - 01:47  => Scene 2 (Galaxy Black Hole)
 * 01:48 (108s)   => Transition & Scene 3 (Remotion Lyricode + Light Beam Photo Showcase)
 * 04:12 (252.2s) => Finale Phase 1: Lyricode fades out, all 19 photos swirl in a luminous orbit parade
 * 04:18 (258.4s) => Finale Phase 2: All 19 photos gather one-by-one into a complete floating gallery wall
 */
export const TIMELINE = {
  // Scene 2 phased choreography (00:00 -> 01:48)
  PHASE_APPROACH_END: 20.0,
  PHASE_SHOWCASE_START: 20.0,
  PHASE_SHOWCASE_END: 50.0,
  PHASE_METEOR_START: 50.0,
  PHASE_METEOR_END: 75.0,
  PHASE_HEART_START: 75.0,
  PHASE_HEART_END: 103.0,
  PHASE_CLIMAX_START: 103.0,
  // Exact transition & Scene 3 Lyricode milestones (preserved)
  LYRICODE_TRANSITION_START: 106.4,
  LYRICODE_START: 108.0,
  PHOTO_BEAM_CYCLE_SECONDS: 7.5,
  FINALE_START: 252.2,
  FINALE_GATHER_START: 258.4,
} as const;

export interface CouplePhotoAsset {
  id: number;
  src: string;
  label: string;
  caption: string;
  orbitSector: string;
}

/**
 * All 19 unique couple memories provided in /public/assets/aistudio
 * (deduplicated only the exact identical MD5 copy of 86761825).
 * Ordered deterministically so every photo gets a full spotlight turn.
 */
export const COUPLE_PHOTOS: CouplePhotoAsset[] = [
  { id: 1, src: '/assets/aistudio/WhatsApp__d6b99e69.jpeg', label: 'Memory 01', caption: 'Satu titik cahaya kecil tempat semesta kita bermula.', orbitSector: 'Orbit Alpha · 019°' },
  { id: 2, src: '/assets/aistudio/WhatsApp_Image_2026-12-0_14631ddc.jpeg', label: 'Memory 02', caption: 'Senyum sederhana yang selalu berhasil menenangkan seluruh hariku.', orbitSector: 'Orbit Alpha · 038°' },
  { id: 3, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_a9.26.34_82027ca1.jpeg', label: 'Memory 03', caption: 'Di antara jutaan bintang, tatapanmu tetap jadi pusat gravitasi.', orbitSector: 'Orbit Beta · 057°' },
  { id: 4, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_0.33_1b78bb90.jpeg', label: 'Memory 04', caption: 'Waktu boleh terus berjalan, tapi hangat momen ini tetap tinggal.', orbitSector: 'Orbit Beta · 076°' },
  { id: 5, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_00._1a94ed00.jpeg', label: 'Memory 05', caption: 'Setiap detik bersamamu selalu terasa seperti pulang ke rumah.', orbitSector: 'Orbit Gamma · 095°' },
  { id: 6, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_00.0_a5132dc6.jpeg', label: 'Memory 06', caption: 'Tawa yang ingin terus kudengar sampai rambut kita memutih nanti.', orbitSector: 'Orbit Gamma · 114°' },
  { id: 7, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_00.01_3f982489.jpeg', label: 'Memory 07', caption: 'Sebuah kenangan manis yang tersimpan abadi di lingkar galaksi ini.', orbitSector: 'Orbit Delta · 133°' },
  { id: 8, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_00.01.42_adabf715.jpeg', label: 'Memory 08', caption: 'Tidak perlu kata-kata panjang, cukup bersamamu semuanya lengkap.', orbitSector: 'Orbit Delta · 152°' },
  { id: 9, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_00.01.48_b3b21ff2.jpeg', label: 'Memory 09', caption: 'Kamu adalah alasan kenapa hari-hari biasa terasa luar biasa.', orbitSector: 'Orbit Epsilon · 171°' },
  { id: 10, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_00.048_5884f5dd.jpeg', label: 'Memory 10', caption: 'Fragmen cerita kita yang tak akan pernah tergantikan oleh apa pun.', orbitSector: 'Orbit Epsilon · 189°' },
  { id: 11, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_00.08_b1daa6fb.jpeg', label: 'Memory 11', caption: 'Berjalan berdampingan melintasi ruang dan waktu, tetap berdua.', orbitSector: 'Orbit Zeta · 208°' },
  { id: 12, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_06.32_f92a8a3b.jpeg', label: 'Memory 12', caption: 'Cahaya paling lembut di seluruh langit malam adalah hadirmu.', orbitSector: 'Orbit Zeta · 227°' },
  { id: 13, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_09.26._7d22874c.jpeg', label: 'Memory 13', caption: 'Menyimpan setiap ekspresi kecilmu sebagai harta paling berharga.', orbitSector: 'Orbit Eta · 246°' },
  { id: 14, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_09.26_86761825.jpeg', label: 'Memory 14', caption: 'Kalau semesta bisa memilih sekali lagi, aku akan tetap memilihmu.', orbitSector: 'Orbit Eta · 265°' },
  { id: 15, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_09.26.30_cbf34beb.jpeg', label: 'Memory 15', caption: 'Indah yang tidak pernah pudar meski musim terus berganti.', orbitSector: 'Orbit Theta · 284°' },
  { id: 16, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_09.26.31_a4352fac.jpeg', label: 'Memory 16', caption: 'Dua hati yang saling menemukan orbit terbaiknya sendiri.', orbitSector: 'Orbit Theta · 303°' },
  { id: 17, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_09.3_5059f6ac.jpeg', label: 'Memory 17', caption: 'Bersamamu, bahkan keheningan pun terasa penuh musik dan cinta.', orbitSector: 'Orbit Iota · 322°' },
  { id: 18, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_09.32_c3c29931.jpeg', label: 'Memory 18', caption: 'Setiap langkah kecil bersama selalu menjadi kisah favoritku.', orbitSector: 'Orbit Iota · 341°' },
  { id: 19, src: '/assets/aistudio/WhatsApp_Image_2026-12-08_at_0933_8cc20c1a.jpeg', label: 'Memory 19', caption: 'Seluruh sisa waktu dan cintaku, hanya untukmu selamanya.', orbitSector: 'Orbit Omega · 360°' },
];
