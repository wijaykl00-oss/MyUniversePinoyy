import {
  ArrowLeft,
  Camera,
  Gamepad2,
  Heart,
  Home,
  RotateCcw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { COUPLE_PHOTOS } from '../data/assets';
import { GameId, gameScoreRepo, GameScoreRecord } from '../utils/storage';

interface MainBarengPageProps {
  onBackHome: () => void;
}

type ActiveGame = null | GameId;

interface QuizQuestion {
  category: string;
  question: string;
  options: string[];
  correctIndex: number;
  note: string;
}

const KENAL_QUESTIONS: QuizQuestion[] = [
  {
    category: 'Tanggal Spesial',
    question: 'Kapan biasanya momen paling bikin hati adem kalau lagi bareng?',
    options: [
      'Ngobrol santai berdua sampai lupa waktu',
      'Diam-diaman di tempat super ramai',
      'Rebutan parkiran di mall',
      'Nunggu antrean panjang tanpa ngobrol',
    ],
    correctIndex: 0,
    note: 'Karena sesederhana ngobrol berdua aja udah terasa seperti pulang ✨',
  },
  {
    category: 'Makanan Favorit',
    question: 'Kalau lagi bingung mau makan apa pas jalan berdua, kalimat paling sering muncul adalah...',
    options: [
      '“Terserah kamu aja, aku ikut~”',
      '“Aku udah bikin spreadsheet restoran!”',
      '“Kita puasa aja hari ini”',
      '“Makan angin malam aja cukup”',
    ],
    correctIndex: 0,
    note: 'Klasik banget tapi selalu ujung-ujungnya ketawa bareng 😂💜',
  },
  {
    category: 'Kebiasaan Manis',
    question: 'Hal kecil apa yang paling cepat bikin mood langsung naik lagi?',
    options: [
      'Dapat PAP kecil & kabar hangat tiba-tiba',
      'Dapat notifikasi update sistem HP',
      'Kena lampu merah 5 kali berturut-turut',
      'Baterai HP tinggal 2% pas lagi di luar',
    ],
    correctIndex: 0,
    note: 'Satu foto kecil darimu selalu cukup buat bikin hari jauh lebih ringan 🌸',
  },
  {
    category: 'Kenangan Kita',
    question: 'Di semesta MyPinoyyy ini, lagu apa yang jadi soundtrack perjalanan galaksi kita?',
    options: [
      'Surat Cinta Untuk Starla',
      'Lagu Alarm Pagi Default',
      'Nada Dering Telepon Rumah',
      'Soundtrack Berita Malam',
    ],
    correctIndex: 0,
    note: 'Telah aku habiskan sisa hidupku, hanya untukmu 💫',
  },
  {
    category: 'Janji Kecil',
    question: 'Kalau suatu hari lagi sama-sama capek, apa yang paling kita butuhin?',
    options: [
      'Pelukan hangat, didengerin, dan tetap saling genggam',
      'Saling ghosting seminggu',
      'Lomba siapa yang paling gengsi',
      'Pura-pura nggak kenal',
    ],
    correctIndex: 0,
    note: 'Capek boleh, tapi pulangnya selalu ke satu sama lain 🤍',
  },
];

interface PilihanItem {
  prompt: string;
  left: { label: string; emoji: string; reply: string };
  right: { label: string; emoji: string; reply: string };
}

const PILIHAN_ITEMS: PilihanItem[] = [
  {
    prompt: 'Langit mana yang pengen kita lihat berdua?',
    left: {
      label: 'Sunset Jingga',
      emoji: '🌅',
      reply: 'Romantis banget! Duduk santai lihat matahari turun sambil tangan saling menggenggam.',
    },
    right: {
      label: 'Sunrise Pagi',
      emoji: '🌄',
      reply: 'Sweet! Rela bangun pagi-pagi cuma buat mulai hari baru bareng kamu.',
    },
  },
  {
    prompt: 'Saat lagi kangen berat, pilih yang mana?',
    left: {
      label: 'Pelukan Lama',
      emoji: '🫂',
      reply: 'Pelukan 10 detik bisa langsung nge-charge seluruh energi yang habis seharian 💜',
    },
    right: {
      label: 'Genggaman Tangan',
      emoji: '🤝',
      reply: 'Simpel, hangat, dan selalu bikin ngerasa “aku aman karena ada kamu di sampingku”.',
    },
  },
  {
    prompt: 'Weekend date impian kita hari ini:',
    left: {
      label: 'Jalan-Jalan Santai',
      emoji: '🌃',
      reply: 'Cari angin malam, jajan random, dan foto-foto kecil buat nambah isi Album Kenangan!',
    },
    right: {
      label: 'Nonton Film Berdua',
      emoji: '🎬',
      reply: 'Selimut hangat, cemilan enak, dan ujung-ujungnya lebih sering ngobrol daripada fokus filmnya 😆',
    },
  },
  {
    prompt: 'Cara paling manis bilang “aku sayang kamu”:',
    left: {
      label: 'Tulis Surat Kecil',
      emoji: '💌',
      reply: 'Jangan lupa tulis satu surat manis di Kotak Surat Kita habis ini ya!',
    },
    right: {
      label: 'Kirim PAP Random',
      emoji: '📸',
      reply: 'PAP candid sehari-hari selalu jadi obat kangen paling ampuh!',
    },
  },
  {
    prompt: 'Kalau lagi malam minggu di bawah bintang:',
    left: {
      label: 'Dengerin Musik Bareng',
      emoji: '🎧',
      reply: 'Satu lagu, dua hati, satu semesta kecil milik kita berdua ✨',
    },
    right: {
      label: 'Deep Talk Tengah Malam',
      emoji: '🌙',
      reply: 'Ngobrolin masa depan, mimpi-mimpi kecil, sampai ketiduran sambil senyum.',
    },
  },
];

/** Cute lightweight CSS 3D Floating Romantic Mascot */
function RomanticMascot3D({ mood }: { mood: 'idle' | 'happy' | 'cheer' }) {
  return (
    <div className="mascot-float relative w-16 h-16 shrink-0 select-none" aria-hidden="true">
      <div
        className="w-full h-full rounded-full flex flex-col items-center justify-center relative"
        style={{
          background:
            mood === 'cheer'
              ? 'radial-gradient(circle at 32% 28%, #ffe4f8 0%, #d878c4 52%, #7c42d8 100%)'
              : 'radial-gradient(circle at 32% 28%, #f5ebff 0%, #a57cff 55%, #5b32b8 100%)',
          boxShadow:
            '0 12px 24px rgba(10, 4, 28, 0.65), 0 0 22px rgba(214, 134, 206, 0.38), inset 0 -6px 12px rgba(40, 14, 88, 0.45)',
          border: '1.5px solid rgba(255, 240, 255, 0.55)',
        }}
      >
        {/* Cute eyes */}
        <div className="flex items-center gap-3 mb-1">
          <span className="w-2 h-2 rounded-full bg-[#1e1038]" />
          <span className="w-2 h-2 rounded-full bg-[#1e1038]" />
        </div>
        {/* Cute smile */}
        <div
          className="w-4 h-2 border-b-2 border-[#1e1038] rounded-b-full"
          style={{ transform: mood === 'idle' ? 'scaleX(0.85)' : 'scaleX(1.1)' }}
        />
        {/* Blush cheeks */}
        <span className="absolute left-2.5 top-8 w-2 h-1 rounded-full bg-[#ff8ec8]/70" />
        <span className="absolute right-2.5 top-8 w-2 h-1 rounded-full bg-[#ff8ec8]/70" />
      </div>
      {/* Little floating star crown */}
      <Sparkles
        className="absolute -top-2 -right-1 w-4 h-4 text-[#ffe3f8]"
        style={{ filter: 'drop-shadow(0 0 6px rgba(242, 149, 214, 0.8))' }}
      />
    </div>
  );
}

/** Lightweight celebration sparkle burst */
function CelebrationSparkles() {
  const dots = [
    { left: '12%', top: '18%', color: '#f5b8e8', delay: '0s' },
    { left: '28%', top: '8%', color: '#c4a8ff', delay: '0.2s' },
    { left: '52%', top: '12%', color: '#ffffff', delay: '0.1s' },
    { left: '74%', top: '16%', color: '#f095cf', delay: '0.3s' },
    { left: '86%', top: '28%', color: '#a88bff', delay: '0.15s' },
    { left: '20%', top: '42%', color: '#ffffff', delay: '0.25s' },
    { left: '80%', top: '45%', color: '#f5b8e8', delay: '0.05s' },
  ];
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {dots.map((d, i) => (
        <span
          key={i}
          className="floating-3d absolute w-2 h-2 rounded-full"
          style={{
            left: d.left,
            top: d.top,
            backgroundColor: d.color,
            animationDelay: d.delay,
            boxShadow: `0 0 10px ${d.color}`,
          }}
        />
      ))}
    </div>
  );
}

export function MainBarengPage({ onBackHome }: MainBarengPageProps) {
  const [activeGame, setActiveGame] = useState<ActiveGame>(null);
  const [scores, setScores] = useState<GameScoreRecord[]>([]);

  // Game 1 state: Seberapa Kenal Kita?
  const [g1Idx, setG1Idx] = useState(0);
  const [g1Selected, setG1Selected] = useState<number | null>(null);
  const [g1Score, setG1Score] = useState(0);
  const [g1Done, setG1Done] = useState(false);

  // Game 2 state: Tebak Foto
  const [g2Round, setG2Round] = useState(0);
  const [g2Selected, setG2Selected] = useState<number | null>(null);
  const [g2Score, setG2Score] = useState(0);
  const [g2Done, setG2Done] = useState(false);
  const [g2Seed, setG2Seed] = useState(1);

  // Game 3 state: Pilihan Cinta
  const [g3Idx, setG3Idx] = useState(0);
  const [g3Pick, setG3Pick] = useState<'left' | 'right' | null>(null);
  const [g3History, setG3History] = useState<string[]>([]);
  const [g3Done, setG3Done] = useState(false);

  const refreshScores = () => setScores(gameScoreRepo.listAll());

  useEffect(() => {
    refreshScores();
  }, []);

  // Deterministic 5-round Tebak Foto deck using real uploaded COUPLE_PHOTOS
  const tebakDeck = useMemo(() => {
    const total = COUPLE_PHOTOS.length;
    const rounds = 5;
    const result: Array<{
      photo: (typeof COUPLE_PHOTOS)[number];
      options: string[];
      correctIndex: number;
    }> = [];

    for (let r = 0; r < rounds; r++) {
      const targetIdx = (r * 3 + g2Seed * 2) % total;
      const target = COUPLE_PHOTOS[targetIdx];
      const distractor1 = COUPLE_PHOTOS[(targetIdx + 5) % total];
      const distractor2 = COUPLE_PHOTOS[(targetIdx + 11) % total];
      const correctPos = (r + g2Seed) % 3;
      const opts = [distractor1.caption, distractor2.caption];
      opts.splice(correctPos, 0, target.caption);
      result.push({ photo: target, options: opts, correctIndex: correctPos });
    }
    return result;
  }, [g2Seed]);

  const startGame1 = () => {
    setG1Idx(0);
    setG1Selected(null);
    setG1Score(0);
    setG1Done(false);
    setActiveGame('kenal');
  };

  const startGame2 = () => {
    setG2Seed((s) => s + 1);
    setG2Round(0);
    setG2Selected(null);
    setG2Score(0);
    setG2Done(false);
    setActiveGame('tebak');
  };

  const startGame3 = () => {
    setG3Idx(0);
    setG3Pick(null);
    setG3History([]);
    setG3Done(false);
    setActiveGame('pilihan');
  };

  const handleG1Answer = (optIdx: number) => {
    if (g1Selected !== null) return;
    setG1Selected(optIdx);
    const isCorrect = optIdx === KENAL_QUESTIONS[g1Idx].correctIndex;
    if (isCorrect) setG1Score((s) => s + 1);
  };

  const handleG1Next = () => {
    if (g1Idx + 1 >= KENAL_QUESTIONS.length) {
      setG1Done(true);
      gameScoreRepo.save({
        gameId: 'kenal',
        score: g1Score,
        maxScore: KENAL_QUESTIONS.length,
        label: 'Seberapa Kenal Kita?',
      });
      refreshScores();
    } else {
      setG1Idx((i) => i + 1);
      setG1Selected(null);
    }
  };

  const handleG2Answer = (optIdx: number) => {
    if (g2Selected !== null) return;
    setG2Selected(optIdx);
    if (optIdx === tebakDeck[g2Round].correctIndex) {
      setG2Score((s) => s + 1);
    }
  };

  const handleG2Next = () => {
    if (g2Round + 1 >= tebakDeck.length) {
      setG2Done(true);
      gameScoreRepo.save({
        gameId: 'tebak',
        score: g2Score,
        maxScore: tebakDeck.length,
        label: 'Tebak Foto',
      });
      refreshScores();
    } else {
      setG2Round((r) => r + 1);
      setG2Selected(null);
    }
  };

  const handleG3Choose = (side: 'left' | 'right') => {
    if (g3Pick !== null) return;
    setG3Pick(side);
    const chosen = side === 'left' ? PILIHAN_ITEMS[g3Idx].left.label : PILIHAN_ITEMS[g3Idx].right.label;
    setG3History((prev) => [...prev, chosen]);
  };

  const handleG3Next = () => {
    if (g3Idx + 1 >= PILIHAN_ITEMS.length) {
      setG3Done(true);
      gameScoreRepo.save({
        gameId: 'pilihan',
        score: PILIHAN_ITEMS.length,
        maxScore: PILIHAN_ITEMS.length,
        label: 'Pilihan Cinta',
      });
      refreshScores();
    } else {
      setG3Idx((i) => i + 1);
      setG3Pick(null);
    }
  };

  const bestKenal = useMemo(() => gameScoreRepo.getBestScore('kenal'), [scores]);
  const bestTebak = useMemo(() => gameScoreRepo.getBestScore('tebak'), [scores]);
  const totalPilihanPlayed = useMemo(
    () => scores.filter((s) => s.gameId === 'pilihan').length,
    [scores],
  );

  return (
    <div className="scene-3d-shell page-enter-3d fixed inset-0 z-30 overflow-y-auto overflow-x-hidden pb-28 sm:pb-14">
      <div className="max-w-4xl mx-auto px-4 pt-5 sm:pt-20">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3.5">
            <RomanticMascot3D
              mood={g1Done || g2Done || g3Done ? 'cheer' : activeGame ? 'happy' : 'idle'}
            />
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] text-[#c8b2ff]/80 mb-0.5">
                <Gamepad2 className="w-3.5 h-3.5 text-[#e698cf]" />
                <span>3D Couple Arcade</span>
              </div>
              <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#fff7ff]">
                Main Bareng
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={activeGame ? () => setActiveGame(null) : onBackHome}
            className="btn-3d inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-[#efe8ff] cursor-pointer"
            style={{
              background: 'linear-gradient(145deg, rgba(48, 34, 96, 0.9), rgba(26, 18, 58, 0.95))',
              border: '1px solid rgba(206, 184, 255, 0.28)',
            }}
          >
            {activeGame ? <ArrowLeft className="w-3.5 h-3.5" /> : <Home className="w-3.5 h-3.5" />}
            <span>{activeGame ? 'Pilih Game' : 'Home'}</span>
          </button>
        </div>

        {/* GAME HUB (3D Arena Cards) */}
        {activeGame === null && (
          <div className="space-y-6">
            <div className="perspective-3d grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
              {/* Game 1 Card */}
              <div className="card-3d glass-3d rounded-3xl p-5 flex flex-col justify-between">
                <div>
                  <div className="w-11 h-11 rounded-2xl bg-[#8d5cf6]/25 border border-[#c7abff]/35 flex items-center justify-center mb-4">
                    <Heart className="w-5 h-5 text-[#f095cf]" />
                  </div>
                  <h2 className="text-lg font-semibold text-white">Seberapa Kenal Kita?</h2>
                  <p className="mt-1.5 text-xs text-[#cbc0f2]/80 leading-relaxed">
                    Kuis manis tentang kebiasaan, makanan favorit, dan kenangan kecil kita berdua.
                  </p>
                </div>
                <div className="mt-5 pt-3 border-t border-white/10 space-y-3">
                  <div className="text-[11px] font-mono-code text-[#c9b4ff]">
                    Skor Terbaik: {bestKenal ? `${bestKenal.score}/${bestKenal.maxScore}` : 'Belum dimainkan'}
                  </div>
                  <button
                    type="button"
                    onClick={startGame1}
                    className="btn-3d btn-3d-rose w-full py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                  >
                    Mulai Kuis
                  </button>
                </div>
              </div>

              {/* Game 2 Card */}
              <div className="card-3d glass-3d rounded-3xl p-5 flex flex-col justify-between">
                <div>
                  <div className="w-11 h-11 rounded-2xl bg-[#6950d8]/25 border border-[#b4a0ff]/35 flex items-center justify-center mb-4">
                    <Camera className="w-5 h-5 text-[#c9b4ff]" />
                  </div>
                  <h2 className="text-lg font-semibold text-white">Tebak Foto</h2>
                  <p className="mt-1.5 text-xs text-[#cbc0f2]/80 leading-relaxed">
                    Tebak cerita di balik foto-foto asli kita yang tersimpan di galaksi kenangan!
                  </p>
                </div>
                <div className="mt-5 pt-3 border-t border-white/10 space-y-3">
                  <div className="text-[11px] font-mono-code text-[#c9b4ff]">
                    Skor Terbaik: {bestTebak ? `${bestTebak.score}/${bestTebak.maxScore}` : 'Belum dimainkan'}
                  </div>
                  <button
                    type="button"
                    onClick={startGame2}
                    className="btn-3d btn-3d-rose w-full py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                  >
                    Tebak Sekarang
                  </button>
                </div>
              </div>

              {/* Game 3 Card */}
              <div className="card-3d glass-3d rounded-3xl p-5 flex flex-col justify-between">
                <div>
                  <div className="w-11 h-11 rounded-2xl bg-[#d86cb0]/25 border border-[#f5b0de]/35 flex items-center justify-center mb-4">
                    <Sparkles className="w-5 h-5 text-[#f7b5e2]" />
                  </div>
                  <h2 className="text-lg font-semibold text-white">Pilihan Cinta</h2>
                  <p className="mt-1.5 text-xs text-[#cbc0f2]/80 leading-relaxed">
                    Sunset atau sunrise? Pelukan atau genggaman? Pilih dan lihat respons manisnya!
                  </p>
                </div>
                <div className="mt-5 pt-3 border-t border-white/10 space-y-3">
                  <div className="text-[11px] font-mono-code text-[#c9b4ff]">
                    Dimainkan: {totalPilihanPlayed}x
                  </div>
                  <button
                    type="button"
                    onClick={startGame3}
                    className="btn-3d btn-3d-rose w-full py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                  >
                    Main Pilihan Cinta
                  </button>
                </div>
              </div>
            </div>

            {/* Recent Local Scoreboard */}
            {scores.length > 0 && (
              <div className="glass-3d rounded-3xl p-4 sm:p-5">
                <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#cbb8ff] flex items-center gap-2 mb-3">
                  <Trophy className="w-4 h-4 text-[#f2a8dc]" />
                  Riwayat Skor Lokal Terakhir
                </h3>
                <div className="space-y-2">
                  {scores.slice(0, 5).map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-white/[0.04] text-xs"
                    >
                      <span className="text-[#f1eaff] font-medium">{s.label}</span>
                      <span className="font-mono-code text-[#e698cf]">
                        {s.score} / {s.maxScore}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ARENA 1: SEBERAPA KENAL KITA? (with 3D Flip Card) */}
        {activeGame === 'kenal' && (
          <div className="relative glass-3d rounded-3xl p-5 sm:p-7 overflow-hidden">
            {g1Done ? (
              <div className="relative text-center py-6 space-y-4">
                <CelebrationSparkles />
                <Trophy className="w-12 h-12 mx-auto text-[#f5b4e2]" />
                <h2 className="font-display text-3xl text-white">
                  Skor Kita: {g1Score} / {KENAL_QUESTIONS.length}
                </h2>
                <p className="text-sm text-[#d9ceff] max-w-md mx-auto">
                  {g1Score >= 4
                    ? 'Luar biasa! Hati kita emang udah satu frekuensi dari awal 💜✨'
                    : 'Seru banget! Makin banyak alasan buat terus mengenal satu sama lain setiap hari 🌸'}
                </p>
                <div className="flex justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={startGame1}
                    className="btn-3d btn-3d-rose inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Main Lagi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveGame(null)}
                    className="px-4 py-2.5 rounded-xl text-xs text-[#dfd5ff] bg-white/10 cursor-pointer"
                  >
                    Kembali
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between text-xs font-mono-code text-[#c9b4ff] mb-4">
                  <span>{KENAL_QUESTIONS[g1Idx].category}</span>
                  <span>
                    Soal {g1Idx + 1} / {KENAL_QUESTIONS.length} · Skor {g1Score}
                  </span>
                </div>

                {/* 3D Flip Question/Reveal Card */}
                <div className="flip-scene-3d mb-5">
                  <div className={`flip-card-3d min-h-[150px] ${g1Selected !== null ? 'is-flipped' : ''}`}>
                    {/* Front: Question */}
                    <div className="flip-face-3d rounded-2xl p-5 bg-[#171135]/90 border border-[#cbb8ff]/25 flex items-center justify-center text-center min-h-[150px]">
                      <p className="font-display text-xl sm:text-2xl text-[#fff6ff] leading-snug">
                        {KENAL_QUESTIONS[g1Idx].question}
                      </p>
                    </div>
                    {/* Back: Sweet Answer Reveal */}
                    <div className="flip-face-3d flip-face-back absolute inset-0 rounded-2xl p-5 bg-gradient-to-br from-[#341c64] to-[#1e1244] border border-[#f295d6]/45 flex flex-col items-center justify-center text-center">
                      <span className="text-xs font-semibold text-[#f5b0e0] mb-1">
                        {g1Selected === KENAL_QUESTIONS[g1Idx].correctIndex
                          ? 'Benar banget! 💜'
                          : 'Hehe, hampir tepat! ✨'}
                      </span>
                      <p className="font-display italic text-lg sm:text-xl text-white">
                        {KENAL_QUESTIONS[g1Idx].note}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {KENAL_QUESTIONS[g1Idx].options.map((opt, idx) => {
                    const isPicked = g1Selected === idx;
                    const isRight = idx === KENAL_QUESTIONS[g1Idx].correctIndex;
                    let cls =
                      'bg-[#1f1644] border-[#cbb8ff]/25 text-[#efe8ff] hover:bg-[#2a1f5c]';
                    if (g1Selected !== null) {
                      if (isRight) cls = 'bg-[#2a4a3e] border-[#6ee7b7]/60 text-white';
                      else if (isPicked) cls = 'bg-[#5c1e3a] border-[#fb7185]/60 text-white';
                      else cls = 'bg-[#140e2d]/60 border-white/10 text-[#9c8fc8]';
                    }
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={g1Selected !== null}
                        onClick={() => handleG1Answer(idx)}
                        className={`btn-3d text-left px-4 py-3.5 rounded-2xl border text-xs sm:text-sm font-medium cursor-pointer ${cls}`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>

                {g1Selected !== null && (
                  <div className="mt-5 flex justify-end">
                    <button
                      type="button"
                      onClick={handleG1Next}
                      className="btn-3d btn-3d-rose px-5 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                    >
                      {g1Idx + 1 >= KENAL_QUESTIONS.length ? 'Lihat Hasil ✨' : 'Pertanyaan Berikutnya →'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ARENA 2: TEBAK FOTO */}
        {activeGame === 'tebak' && (
          <div className="relative glass-3d rounded-3xl p-5 sm:p-7 overflow-hidden">
            {g2Done ? (
              <div className="relative text-center py-6 space-y-4">
                <CelebrationSparkles />
                <Trophy className="w-12 h-12 mx-auto text-[#f5b4e2]" />
                <h2 className="font-display text-3xl text-white">
                  Skor Tebak Foto: {g2Score} / {tebakDeck.length}
                </h2>
                <p className="text-sm text-[#d9ceff] max-w-md mx-auto">
                  Setiap foto menyimpan cerita kecil yang nggak akan pernah lekang oleh waktu 💫
                </p>
                <div className="flex justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={startGame2}
                    className="btn-3d btn-3d-rose inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Main Lagi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveGame(null)}
                    className="px-4 py-2.5 rounded-xl text-xs text-[#dfd5ff] bg-white/10 cursor-pointer"
                  >
                    Kembali
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between text-xs font-mono-code text-[#c9b4ff] mb-4">
                  <span>Tebak Cerita Foto</span>
                  <span>
                    Ronde {g2Round + 1} / {tebakDeck.length} · Skor {g2Score}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-5 items-center mb-5">
                  <div className="polaroid-3d w-48 sm:w-52 shrink-0" style={{ transform: 'rotate(-1.5deg)' }}>
                    <div className="w-full aspect-[4/5] rounded-lg overflow-hidden bg-[#120c24]">
                      <img
                        src={tebakDeck[g2Round].photo.src}
                        alt="Tebak foto kenangan"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <p className="mt-2 text-center font-mono-code text-[10px] text-[#5e4a86]">
                      {g2Selected !== null
                        ? `${tebakDeck[g2Round].photo.label} · ${tebakDeck[g2Round].photo.orbitSector}`
                        : 'Kenangan yang mana ini?'}
                    </p>
                  </div>

                  <div className="flex-1 w-full space-y-2.5">
                    <p className="text-xs text-[#d6c8ff] mb-2">
                      Pilih kalimat kenangan yang paling cocok untuk foto ini:
                    </p>
                    {tebakDeck[g2Round].options.map((opt, idx) => {
                      const isPicked = g2Selected === idx;
                      const isRight = idx === tebakDeck[g2Round].correctIndex;
                      let cls =
                        'bg-[#1f1644] border-[#cbb8ff]/25 text-[#efe8ff] hover:bg-[#2a1f5c]';
                      if (g2Selected !== null) {
                        if (isRight) cls = 'bg-[#2a4a3e] border-[#6ee7b7]/60 text-white';
                        else if (isPicked) cls = 'bg-[#5c1e3a] border-[#fb7185]/60 text-white';
                        else cls = 'bg-[#140e2d]/60 border-white/10 text-[#9c8fc8]';
                      }
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={g2Selected !== null}
                          onClick={() => handleG2Answer(idx)}
                          className={`btn-3d w-full text-left px-4 py-3 rounded-2xl border text-xs sm:text-sm leading-relaxed cursor-pointer ${cls}`}
                        >
                          “{opt}”
                        </button>
                      );
                    })}
                  </div>
                </div>

                {g2Selected !== null && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleG2Next}
                      className="btn-3d btn-3d-rose px-5 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                    >
                      {g2Round + 1 >= tebakDeck.length ? 'Lihat Skor Akhir ✨' : 'Foto Berikutnya →'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ARENA 3: PILIHAN CINTA */}
        {activeGame === 'pilihan' && (
          <div className="relative glass-3d rounded-3xl p-5 sm:p-7 overflow-hidden">
            {g3Done ? (
              <div className="relative text-center py-6 space-y-4">
                <CelebrationSparkles />
                <Heart className="w-12 h-12 mx-auto text-[#f295d6]" />
                <h2 className="font-display text-3xl text-white">Vibe Cinta Kita Hari Ini ✨</h2>
                <div className="flex flex-wrap justify-center gap-2 max-w-lg mx-auto">
                  {g3History.map((item, idx) => (
                    <span
                      key={idx}
                      className="px-3 py-1.5 rounded-full text-xs bg-[#8d5cf6]/25 border border-[#d6b8ff]/35 text-[#f7efff]"
                    >
                      {item}
                    </span>
                  ))}
                </div>
                <p className="text-sm text-[#d9ceff] max-w-md mx-auto">
                  Apa pun pilihannya, yang paling penting tetap dilakukan berdua sama kamu 💜
                </p>
                <div className="flex justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={startGame3}
                    className="btn-3d btn-3d-rose inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Main Lagi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveGame(null)}
                    className="px-4 py-2.5 rounded-xl text-xs text-[#dfd5ff] bg-white/10 cursor-pointer"
                  >
                    Kembali
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between text-xs font-mono-code text-[#c9b4ff] mb-4">
                  <span>Pilihan Cinta</span>
                  <span>
                    {g3Idx + 1} / {PILIHAN_ITEMS.length}
                  </span>
                </div>

                <h2 className="font-display text-2xl sm:text-3xl text-center text-white mb-6">
                  {PILIHAN_ITEMS[g3Idx].prompt}
                </h2>

                <div className="perspective-3d grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {(['left', 'right'] as const).map((side) => {
                    const opt = PILIHAN_ITEMS[g3Idx][side];
                    const selected = g3Pick === side;
                    return (
                      <button
                        key={side}
                        type="button"
                        disabled={g3Pick !== null}
                        onClick={() => handleG3Choose(side)}
                        className={`btn-3d card-3d p-6 rounded-3xl border text-center cursor-pointer transition-all ${
                          selected
                            ? 'bg-gradient-to-br from-[#6b34a8] to-[#3a1d6e] border-[#f295d6]/70'
                            : 'bg-[#1a133c] border-[#cbb8ff]/25 hover:bg-[#251b52]'
                        }`}
                      >
                        <div className="text-3xl mb-2">{opt.emoji}</div>
                        <div className="text-base font-semibold text-white">{opt.label}</div>
                      </button>
                    );
                  })}
                </div>

                {g3Pick !== null && (
                  <div className="mt-5 p-4 rounded-2xl bg-[#25184d]/80 border border-[#e698cf]/35 text-center space-y-3">
                    <p className="font-display italic text-lg text-[#fff2fc]">
                      “{PILIHAN_ITEMS[g3Idx][g3Pick].reply}”
                    </p>
                    <button
                      type="button"
                      onClick={handleG3Next}
                      className="btn-3d btn-3d-rose px-5 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                    >
                      {g3Idx + 1 >= PILIHAN_ITEMS.length ? 'Lihat Ringkasan ✨' : 'Lanjut →'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
