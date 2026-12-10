import { Lock, Sparkles } from 'lucide-react';
import { useState } from 'react';

interface EntryPasswordGateProps {
  onUnlock: () => void;
}

const ENTRY_PASSCODE = '050804';

const GATE_STARS = [
  { left: '12%', top: '18%', size: 3, delay: '0s' },
  { left: '26%', top: '76%', size: 2.5, delay: '0.8s' },
  { left: '42%', top: '14%', size: 2, delay: '1.4s' },
  { left: '68%', top: '22%', size: 3, delay: '0.4s' },
  { left: '84%', top: '68%', size: 2.5, delay: '1.1s' },
  { left: '78%', top: '15%', size: 2, delay: '1.8s' },
  { left: '16%', top: '52%', size: 2.5, delay: '2.2s' },
  { left: '58%', top: '84%', size: 3, delay: '0.6s' },
];

export function EntryPasswordGate({ onUnlock }: EntryPasswordGateProps) {
  const [code, setCode] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (opening) return;

    if (code.trim() === ENTRY_PASSCODE) {
      setErrorMsg(null);
      setOpening(true);
      window.setTimeout(() => {
        onUnlock();
      }, 680);
    } else {
      setErrorMsg('Kode belum tepat sayang… coba ingat lagi kode spesial kita berdua ya ✨');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-5 overflow-hidden select-none transition-all duration-700 ease-out"
      style={{
        background:
          'radial-gradient(65% 48% at 22% 18%, rgba(128, 72, 232, 0.34), transparent 64%), radial-gradient(60% 45% at 80% 82%, rgba(224, 114, 188, 0.24), transparent 64%), radial-gradient(90% 80% at 50% 50%, #140b2e 0%, #060314 100%)',
        opacity: opening ? 0 : 1,
        transform: opening ? 'scale(1.16)' : 'scale(1)',
        pointerEvents: opening ? 'none' : 'auto',
      }}
    >
      {/* Subtle floating cosmic stars */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {GATE_STARS.map((s, idx) => (
          <span
            key={idx}
            className="floating-3d absolute rounded-full bg-white/80"
            style={{
              left: s.left,
              top: s.top,
              width: `${s.size}px`,
              height: `${s.size}px`,
              animationDelay: s.delay,
              boxShadow: '0 0 10px rgba(214, 184, 255, 0.85)',
            }}
          />
        ))}
      </div>

      {/* 3D Romantic Password Portal Card */}
      <div className="perspective-3d relative z-10 w-full max-w-sm">
        <div
          className="glass-3d page-enter-3d rounded-3xl p-6 sm:p-8 text-center transition-transform duration-700 ease-out"
          style={{
            transform: opening
              ? 'rotateX(12deg) translateZ(90px) scale(1.12)'
              : 'rotateX(2deg) translateZ(0)',
            boxShadow:
              '0 24px 60px rgba(3, 1, 16, 0.78), 0 0 40px rgba(168, 122, 255, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.16)',
          }}
        >
          {/* Floating 3D Lock Emblem */}
          <div
            className="floating-3d mx-auto mb-4 w-14 h-14 rounded-2xl flex items-center justify-center"
            style={{
              background: 'linear-gradient(145deg, rgba(168, 118, 255, 0.35), rgba(226, 122, 192, 0.28))',
              border: '1px solid rgba(240, 222, 255, 0.45)',
              boxShadow: '0 10px 24px rgba(8, 3, 28, 0.6), 0 0 20px rgba(214, 134, 206, 0.32)',
            }}
          >
            {opening ? (
              <Sparkles className="w-6 h-6 text-[#ffe6f8]" />
            ) : (
              <Lock className="w-6 h-6 text-[#f2e8ff]" />
            )}
          </div>

          <h1
            className="font-display italic text-3xl sm:text-4xl font-semibold text-white tracking-wide"
            style={{
              textShadow:
                '0 0 18px rgba(214, 168, 255, 0.65), 0 0 32px rgba(240, 148, 210, 0.4)',
            }}
          >
            MyPinoyyy
          </h1>

          <p className="mt-2 text-xs text-[#d6c9f6]/85 leading-relaxed">
            Masukkan kode kecil kita untuk membuka semesta ini.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-3.5">
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="••••••"
              aria-label="Password masuk MyPinoyyy"
              className="w-full text-center tracking-[0.38em] rounded-2xl px-4 py-3.5 text-base text-white placeholder-[#a596d4]/55 bg-[#0c0720]/90 border border-[#cbb8ff]/35 focus:outline-none focus:border-[#f295d6]/80 transition-colors"
            />

            {errorMsg && (
              <p className="text-xs text-[#ffc0da] leading-relaxed px-1">{errorMsg}</p>
            )}

            <button
              type="submit"
              disabled={opening}
              className="btn-3d btn-3d-rose w-full py-3 rounded-2xl text-sm font-semibold text-white cursor-pointer disabled:opacity-70"
            >
              {opening ? 'Membuka semesta kita...' : 'Masuk'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
