import { ChevronDown, ChevronUp, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { TIMELINE } from '../data/assets';

interface CinemaAudioBarProps {
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  isMuted: boolean;
  collapsed: boolean;
  onTogglePlay: () => void;
  onToggleMute: () => void;
  onSeek: (time: number) => void;
  onRestart: () => void;
  onToggleCollapse: () => void;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function CinemaAudioBar({
  currentTime,
  duration,
  isPlaying,
  isMuted,
  collapsed,
  onTogglePlay,
  onToggleMute,
  onSeek,
  onRestart,
  onToggleCollapse,
}: CinemaAudioBarProps) {
  const safeDuration = duration > 0 && isFinite(duration) ? duration : 273;
  const progressPct = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));
  const lyricodeMarkerPct = Math.min(100, Math.max(0, (TIMELINE.LYRICODE_START / safeDuration) * 100));

  return (
    <div
      className="fixed left-1/2 z-40 -translate-x-1/2 flex flex-col items-center w-[min(640px,94vw)] pointer-events-none"
      style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      {/* Subtle collapse / expand toggle */}
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-label={collapsed ? 'Tampilkan kontrol audio' : 'Sembunyikan kontrol audio'}
        className="pointer-events-auto mb-1.5 inline-flex items-center justify-center w-9 h-7 sm:w-8 sm:h-6 rounded-full text-[#d6d9ff]/75 hover:text-white active:scale-95 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[#25d8ff]"
        style={{
          backgroundColor: 'rgba(10, 8, 24, 0.78)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
        }}
      >
        {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {/* Unified sleek bottom dock (zero backdrop-filter over WebGL for smooth mobile performance) */}
      <div
        className="pointer-events-auto w-full rounded-full px-2.5 sm:px-4 py-1.5 sm:py-2 flex items-center gap-1.5 sm:gap-3.5 transition-all duration-300 ease-out"
        style={{
          backgroundColor: 'rgba(8, 6, 20, 0.86)',
          border: '1px solid rgba(214, 198, 255, 0.18)',
          boxShadow: '0 10px 32px rgba(2, 1, 10, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
          opacity: collapsed ? 0 : 1,
          transform: collapsed ? 'translateY(115%)' : 'translateY(0)',
          pointerEvents: collapsed ? 'none' : 'auto',
        }}
      >
        {/* Play / Pause */}
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Jeda lagu' : 'Putar lagu'}
          className="inline-flex items-center justify-center w-9 h-9 sm:w-8 sm:h-8 rounded-full text-[#f5e9ff] hover:text-white hover:bg-white/10 active:scale-95 transition-all shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#25d8ff]"
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </button>

        {/* Progress Scrubber with subtle 01:48 Lyricode chapter mark */}
        <div className="relative flex-1 flex items-center h-8 sm:h-6 min-w-0">
          {/* Active gradient fill track */}
          <div className="pointer-events-none absolute left-0 right-0 h-[3px] rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full rounded-full"
              style={{
                width: `${progressPct}%`,
                background: 'linear-gradient(90deg, #f472b6 0%, #a855f7 52%, #25d8ff 100%)',
              }}
            />
          </div>
          {/* Quiet milestone tick at 01:48 */}
          <div
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-[2px] h-2.5 rounded-full bg-[#25d8ff]/70"
            style={{ left: `${lyricodeMarkerPct}%` }}
            title="01:48 — Lyricode"
          />
          <input
            type="range"
            min={0}
            max={safeDuration}
            step={0.1}
            value={Math.min(currentTime, safeDuration)}
            onChange={(e) => onSeek(parseFloat(e.target.value))}
            aria-label="Posisi lagu"
            className="cinema-range relative z-10 w-full h-8 sm:h-6"
          />
        </div>

        {/* Tabular time readout */}
        <span className="font-mono-code text-[10.5px] sm:text-[12px] text-[#cfd4f8]/85 whitespace-nowrap shrink-0">
          {formatTime(currentTime)} / {formatTime(safeDuration)}
        </span>

        {/* Mute / Unmute */}
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={isMuted ? 'Nyalakan suara' : 'Bisukan suara'}
          className="inline-flex items-center justify-center w-9 h-9 sm:w-8 sm:h-8 rounded-full text-[#cfd4f8]/85 hover:text-white hover:bg-white/10 active:scale-95 transition-all shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#25d8ff]"
        >
          {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        {/* Return to beginning */}
        <button
          type="button"
          onClick={onRestart}
          aria-label="Ulang dari awal"
          title="Ulang dari awal"
          className="inline-flex items-center justify-center w-9 h-9 sm:w-8 sm:h-8 rounded-full text-[#cfd4f8]/80 hover:text-white hover:bg-white/10 active:scale-95 transition-all shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#25d8ff]"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
