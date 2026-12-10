import {
  Heart,
  Home,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { gameScoreRepo, GameScoreRecord } from '../utils/storage';

interface MainBarengPageProps {
  onBackHome: () => void;
}

interface QuizQuestion {
  category: string;
  question: string;
  options: string[];
  correctIndex: number;
  note: string;
}

const QUIZ_QUESTIONS: QuizQuestion[] = [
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
        <div className="flex items-center gap-3 mb-1">
          <span className="w-2 h-2 rounded-full bg-[#1e1038]" />
          <span className="w-2 h-2 rounded-full bg-[#1e1038]" />
        </div>
        <div
          className="w-4 h-2 border-b-2 border-[#1e1038] rounded-b-full"
          style={{ transform: mood === 'idle' ? 'scaleX(0.85)' : 'scaleX(1.1)' }}
        />
        <span className="absolute left-2.5 top-8 w-2 h-1 rounded-full bg-[#ff8ec8]/70" />
        <span className="absolute right-2.5 top-8 w-2 h-1 rounded-full bg-[#ff8ec8]/70" />
      </div>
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
  const [started, setStarted] = useState(false);
  const [qIdx, setQIdx] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(false);
  const [scores, setScores] = useState<GameScoreRecord[]>([]);

  const refreshScores = () =>
    setScores(gameScoreRepo.listAll().filter((s) => s.gameId === 'kenal'));

  useEffect(() => {
    refreshScores();
  }, []);

  const bestScore = useMemo(() => gameScoreRepo.getBestScore('kenal'), [scores]);

  const startQuiz = () => {
    setStarted(true);
    setQIdx(0);
    setSelected(null);
    setScore(0);
    setDone(false);
  };

  const handleAnswer = (optIdx: number) => {
    if (selected !== null) return;
    setSelected(optIdx);
    if (optIdx === QUIZ_QUESTIONS[qIdx].correctIndex) {
      setScore((s) => s + 1);
    }
  };

  const handleNext = () => {
    if (qIdx + 1 >= QUIZ_QUESTIONS.length) {
      setDone(true);
      gameScoreRepo.save({
        gameId: 'kenal',
        score,
        maxScore: QUIZ_QUESTIONS.length,
        label: 'Seberapa Kenal Kita?',
      });
      refreshScores();
    } else {
      setQIdx((i) => i + 1);
      setSelected(null);
    }
  };

  return (
    <div className="scene-3d-shell page-enter-3d fixed inset-0 z-30 overflow-y-auto overflow-x-hidden pb-28 sm:pb-14">
      <div className="max-w-3xl mx-auto px-4 pt-5 sm:pt-20">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3.5">
            <RomanticMascot3D mood={done ? 'cheer' : started ? 'happy' : 'idle'} />
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] text-[#c8b2ff]/80 mb-0.5">
                <Heart className="w-3.5 h-3.5 text-[#e698cf]" />
                <span>3D Couple Quiz</span>
              </div>
              <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#fff7ff]">
                Seberapa Kenal Kita?
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackHome}
            className="btn-3d inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-[#efe8ff] cursor-pointer"
            style={{
              background: 'linear-gradient(145deg, rgba(48, 34, 96, 0.9), rgba(26, 18, 58, 0.95))',
              border: '1px solid rgba(206, 184, 255, 0.28)',
            }}
          >
            <Home className="w-3.5 h-3.5" />
            <span>Home</span>
          </button>
        </div>

        {/* Quiz Welcome Card */}
        {!started ? (
          <div className="space-y-5">
            <div className="glass-3d rounded-3xl p-6 sm:p-8 text-center space-y-5">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#8d5cf6]/25 border border-[#c7abff]/35 flex items-center justify-center">
                <Heart className="w-7 h-7 text-[#f095cf]" />
              </div>
              <div className="space-y-2">
                <h2 className="font-display text-2xl sm:text-3xl text-white">
                  Kuis Kecil Tentang Kita Berdua
                </h2>
                <p className="text-xs sm:text-sm text-[#cbc0f2]/85 max-w-md mx-auto leading-relaxed">
                  Kuis manis tentang kebiasaan, makanan favorit, dan kenangan kecil kita berdua.
                </p>
              </div>

              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-mono-code bg-white/[0.06] border border-[#cbb8ff]/20 text-[#d8c8ff]">
                <Trophy className="w-3.5 h-3.5 text-[#f2a8dc]" />
                <span>
                  Skor Terbaik:{' '}
                  {bestScore ? `${bestScore.score} / ${bestScore.maxScore}` : 'Belum dimainkan'}
                </span>
              </div>

              <div>
                <button
                  type="button"
                  onClick={startQuiz}
                  className="btn-3d btn-3d-rose inline-flex items-center gap-2 px-7 py-3 rounded-2xl text-sm font-semibold text-white cursor-pointer"
                >
                  <Play className="w-4 h-4" />
                  <span>Mulai Kuis</span>
                </button>
              </div>
            </div>

            {scores.length > 0 && (
              <div className="glass-3d rounded-3xl p-4 sm:p-5">
                <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#cbb8ff] flex items-center gap-2 mb-3">
                  <Trophy className="w-4 h-4 text-[#f2a8dc]" />
                  Riwayat Skor Kuis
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
        ) : (
          /* 3D Quiz Arena */
          <div className="relative glass-3d rounded-3xl p-5 sm:p-7 overflow-hidden">
            {done ? (
              <div className="relative text-center py-6 space-y-4">
                <CelebrationSparkles />
                <Trophy className="w-12 h-12 mx-auto text-[#f5b4e2]" />
                <h2 className="font-display text-3xl text-white">
                  Skor Kita: {score} / {QUIZ_QUESTIONS.length}
                </h2>
                <p className="text-sm text-[#d9ceff] max-w-md mx-auto">
                  {score >= 4
                    ? 'Luar biasa! Hati kita emang udah satu frekuensi dari awal 💜✨'
                    : 'Seru banget! Makin banyak alasan buat terus mengenal satu sama lain setiap hari 🌸'}
                </p>
                <div className="flex justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={startQuiz}
                    className="btn-3d btn-3d-rose inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Main Lagi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStarted(false)}
                    className="px-4 py-2.5 rounded-xl text-xs text-[#dfd5ff] bg-white/10 cursor-pointer"
                  >
                    Selesai
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between text-xs font-mono-code text-[#c9b4ff] mb-4">
                  <span>{QUIZ_QUESTIONS[qIdx].category}</span>
                  <span>
                    Soal {qIdx + 1} / {QUIZ_QUESTIONS.length} · Skor {score}
                  </span>
                </div>

                {/* 3D Flip Question/Reveal Card */}
                <div className="flip-scene-3d mb-5">
                  <div className={`flip-card-3d min-h-[150px] ${selected !== null ? 'is-flipped' : ''}`}>
                    <div className="flip-face-3d rounded-2xl p-5 bg-[#171135]/90 border border-[#cbb8ff]/25 flex items-center justify-center text-center min-h-[150px]">
                      <p className="font-display text-xl sm:text-2xl text-[#fff6ff] leading-snug">
                        {QUIZ_QUESTIONS[qIdx].question}
                      </p>
                    </div>
                    <div className="flip-face-3d flip-face-back absolute inset-0 rounded-2xl p-5 bg-gradient-to-br from-[#341c64] to-[#1e1244] border border-[#f295d6]/45 flex flex-col items-center justify-center text-center">
                      <span className="text-xs font-semibold text-[#f5b0e0] mb-1">
                        {selected === QUIZ_QUESTIONS[qIdx].correctIndex
                          ? 'Benar banget! 💜'
                          : 'Hehe, hampir tepat! ✨'}
                      </span>
                      <p className="font-display italic text-lg sm:text-xl text-white">
                        {QUIZ_QUESTIONS[qIdx].note}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {QUIZ_QUESTIONS[qIdx].options.map((opt, idx) => {
                    const isPicked = selected === idx;
                    const isRight = idx === QUIZ_QUESTIONS[qIdx].correctIndex;
                    let cls =
                      'bg-[#1f1644] border-[#cbb8ff]/25 text-[#efe8ff] hover:bg-[#2a1f5c]';
                    if (selected !== null) {
                      if (isRight) cls = 'bg-[#2a4a3e] border-[#6ee7b7]/60 text-white';
                      else if (isPicked) cls = 'bg-[#5c1e3a] border-[#fb7185]/60 text-white';
                      else cls = 'bg-[#140e2d]/60 border-white/10 text-[#9c8fc8]';
                    }
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={selected !== null}
                        onClick={() => handleAnswer(idx)}
                        className={`btn-3d text-left px-4 py-3.5 rounded-2xl border text-xs sm:text-sm font-medium cursor-pointer ${cls}`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>

                {selected !== null && (
                  <div className="mt-5 flex justify-end">
                    <button
                      type="button"
                      onClick={handleNext}
                      className="btn-3d btn-3d-rose px-5 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                    >
                      {qIdx + 1 >= QUIZ_QUESTIONS.length ? 'Lihat Hasil ✨' : 'Pertanyaan Berikutnya →'}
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
