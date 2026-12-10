import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { COUPLE_PHOTOS } from '../data/assets';
import { downloadPhotoAsset } from '../utils/download';

interface PhotoHoloModalProps {
  photoIndex: number | null;
  onClose: () => void;
  onSelectIndex: (index: number) => void;
}

export function PhotoHoloModal({ photoIndex, onClose, onSelectIndex }: PhotoHoloModalProps) {
  const isOpen = photoIndex !== null && photoIndex >= 0 && photoIndex < COUPLE_PHOTOS.length;
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const [downloadNote, setDownloadNote] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || photoIndex === null) return;
    const total = COUPLE_PHOTOS.length;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        onSelectIndex((photoIndex + 1) % total);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        onSelectIndex((photoIndex - 1 + total) % total);
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [isOpen, photoIndex, onClose, onSelectIndex]);

  if (!isOpen || photoIndex === null) return null;

  const photo = COUPLE_PHOTOS[photoIndex];
  const total = COUPLE_PHOTOS.length;
  const paddedIdx = String(photoIndex + 1).padStart(2, '0');
  const paddedTotal = String(total).padStart(2, '0');

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!swipeStartRef.current || e.changedTouches.length === 0) return;
    const dx = e.changedTouches[0].clientX - swipeStartRef.current.x;
    const dy = e.changedTouches[0].clientY - swipeStartRef.current.y;
    swipeStartRef.current = null;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) onSelectIndex((photoIndex + 1) % total);
      else onSelectIndex((photoIndex - 1 + total) % total);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-8"
      style={{ backgroundColor: 'rgba(3, 2, 12, 0.8)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Memory ${paddedIdx}`}
    >
      {/* Futuristic Holographic Memory Projection Frame */}
      <div
        className="relative w-full max-w-[820px] max-h-[88dvh] flex flex-col md:flex-row overflow-hidden rounded-2xl transition-transform duration-300 ease-out"
        style={{
          background:
            'linear-gradient(145deg, rgba(13, 10, 34, 0.96) 0%, rgba(7, 5, 20, 0.98) 60%, rgba(18, 9, 36, 0.96) 100%)',
          border: '1px solid rgba(37, 216, 255, 0.34)',
          boxShadow:
            '0 0 0 1px rgba(255, 43, 214, 0.14), 0 24px 80px rgba(2, 1, 10, 0.92), 0 0 38px rgba(37, 216, 255, 0.2)',
        }}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Holographic Corner Targeting Brackets */}
        <span className="pointer-events-none absolute top-2.5 left-2.5 w-4 h-4 border-t-2 border-l-2 border-[#25d8ff]" />
        <span className="pointer-events-none absolute top-2.5 right-2.5 w-4 h-4 border-t-2 border-r-2 border-[#ff4fd8]" />
        <span className="pointer-events-none absolute bottom-2.5 left-2.5 w-4 h-4 border-b-2 border-l-2 border-[#ff4fd8]" />
        <span className="pointer-events-none absolute bottom-2.5 right-2.5 w-4 h-4 border-b-2 border-r-2 border-[#25d8ff]" />

        {/* Subtle Top Luminous Accent Line */}
        <div
          className="pointer-events-none absolute top-0 left-8 right-8 h-[1px]"
          style={{
            background: 'linear-gradient(90deg, transparent, rgba(37, 216, 255, 0.85), rgba(255, 79, 216, 0.85), transparent)',
          }}
        />

        {/* Close Button (44px touch-friendly target) */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup foto"
          className="absolute top-3 right-3 z-20 inline-flex items-center justify-center w-10 h-10 sm:w-9 sm:h-9 rounded-full text-[#d6d9ff] hover:text-white active:scale-95 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[#25d8ff]"
          style={{
            backgroundColor: 'rgba(12, 9, 30, 0.9)',
            border: '1px solid rgba(37, 216, 255, 0.35)',
          }}
        >
          <X className="w-4 h-4" />
        </button>

        {/* Left / Top: Illuminated Holographic Photo Viewport (Full Uncropped Photo) */}
        <div className="relative flex-1 min-h-[210px] sm:min-h-[320px] md:min-h-[440px] flex items-center justify-center p-4 sm:p-7 overflow-hidden">
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 50% 50%, rgba(37, 216, 255, 0.16) 0%, rgba(138, 92, 255, 0.1) 42%, transparent 74%)',
            }}
          />
          <div
            className="pointer-events-none absolute inset-0 opacity-20"
            style={{
              backgroundImage:
                'linear-gradient(rgba(37, 216, 255, 0.25) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 43, 214, 0.2) 1px, transparent 1px)',
              backgroundSize: '28px 28px',
            }}
          />

          <div
            className="relative z-10 max-h-[46dvh] sm:max-h-[52dvh] md:max-h-[68dvh] max-w-full rounded-xl overflow-hidden flex items-center justify-center"
            style={{
              border: '1px solid rgba(255, 226, 248, 0.34)',
              boxShadow: '0 0 24px rgba(37, 216, 255, 0.22), 0 10px 30px rgba(0, 0, 0, 0.7)',
            }}
          >
            <img
              src={photo.src}
              alt={photo.label}
              referrerPolicy="no-referrer"
              className="block max-h-[46dvh] sm:max-h-[52dvh] md:max-h-[68dvh] max-w-full w-auto h-auto object-contain"
            />
          </div>
        </div>

        {/* Right / Bottom: Futuristic Minimalist Details & Navigation */}
        <div
          className="w-full md:w-[270px] shrink-0 flex flex-col justify-between p-4 sm:p-6 md:py-8 md:pr-7 md:pl-5 border-t md:border-t-0 md:border-l"
          style={{ borderColor: 'rgba(37, 216, 255, 0.16)' }}
        >
          <div className="space-y-2.5 sm:space-y-4">
            <div className="flex items-center gap-2 font-mono-code text-[11px] sm:text-[12px] tracking-[0.06em] text-[#7ae9ff]">
              <span>Memory {paddedIdx} / {paddedTotal}</span>
            </div>

            <div className="h-[1px] w-full bg-gradient-to-r from-[#25d8ff]/50 via-[#ff4fd8]/40 to-transparent" />

            <p
              className="font-display italic text-[1.25rem] sm:text-[1.55rem] leading-[1.32] text-[#fff4fb]"
              style={{ textWrap: 'balance', textShadow: '0 0 18px rgba(255, 160, 224, 0.25)' }}
            >
              “{photo.caption}”
            </p>

            <p className="font-mono-code text-[11px] text-[#a5a8db]/75">
              {photo.orbitSector}
            </p>
          </div>

          {/* Download + Prev / Next Navigation Controls (touch-friendly 44px height on mobile) */}
          <div className="mt-4 sm:mt-6 pt-3 sm:pt-4 border-t border-white/10 space-y-2.5">
            <button
              type="button"
              onClick={async () => {
                const res = await downloadPhotoAsset({
                  src: photo.src,
                  filename: `MyUniverse_Memory_${paddedIdx}.jpg`,
                });
                const msg = res.message || (res.ok ? `Mengunduh Memory_${paddedIdx}.jpg` : 'Gagal mengunduh');
                setDownloadNote(msg);
                window.setTimeout(() => setDownloadNote(null), 2600);
              }}
              className="btn-3d btn-3d-rose w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-[12px] font-semibold text-white cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Foto Asli</span>
            </button>

            {downloadNote && (
              <p className="text-center text-[11px] text-[#e8d4ff]">{downloadNote}</p>
            )}

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onSelectIndex((photoIndex - 1 + total) % total)}
                aria-label="Foto sebelumnya"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 rounded-lg text-[12px] font-medium text-[#d6d9ff] hover:text-white active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#25d8ff]"
                style={{
                  backgroundColor: 'rgba(138, 92, 255, 0.14)',
                  border: '1px solid rgba(206, 184, 255, 0.3)',
                }}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Sebelumnya</span>
              </button>

              <button
                type="button"
                onClick={() => onSelectIndex((photoIndex + 1) % total)}
                aria-label="Foto berikutnya"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 rounded-lg text-[12px] font-medium text-[#fff0fb] hover:text-white active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#ff4fd8]"
                style={{
                  backgroundColor: 'rgba(216, 108, 176, 0.18)',
                  border: '1px solid rgba(242, 149, 214, 0.36)',
                }}
              >
                <span>Berikutnya</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
