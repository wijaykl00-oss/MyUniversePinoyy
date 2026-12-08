import { useEffect, useRef, useState } from 'react';
import { FlowerGardenEngine } from '../three/FlowerGardenEngine';

interface FlowerOpeningProps {
  onStartJourney: () => void;
  onTransitionComplete: () => void;
}

export function FlowerOpening({ onStartJourney, onTransitionComplete }: FlowerOpeningProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<FlowerGardenEngine | null>(null);
  const onCompleteRef = useRef(onTransitionComplete);
  onCompleteRef.current = onTransitionComplete;

  const [opening, setOpening] = useState(false);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new FlowerGardenEngine(el, () => {
      onCompleteRef.current();
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleBegin = () => {
    if (opening) return;
    setOpening(true);
    onStartJourney();
    engineRef.current?.startOpening();
  };

  return (
    <div
      className="fixed inset-0 z-30 overflow-hidden"
      style={{ pointerEvents: opening ? 'none' : 'auto' }}
    >
      {/* Subtle twilight velvet backdrop behind roses that dissolves smoothly as petals part */}
      <div
        className="absolute inset-0 pointer-events-none transition-opacity duration-[1800ms] ease-out"
        style={{
          opacity: opening ? 0 : 1,
          background:
            'radial-gradient(circle at 50% 48%, rgba(56, 20, 48, 0.72) 0%, rgba(18, 8, 28, 0.88) 58%, rgba(5, 3, 12, 0.96) 100%)',
        }}
      />

      {/* Isolated 3D WebGL Rose Garden Canvas (supports 360° all-direction drag & pinch zoom!) */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full touch-none" />

      {/* Gentle edge depth-of-field vignette framing the floral lens */}
      <div
        className="absolute inset-0 pointer-events-none transition-opacity duration-[1600ms]"
        style={{
          opacity: opening ? 0 : 0.85,
          background:
            'radial-gradient(ellipse at 50% 50%, transparent 42%, rgba(16, 5, 22, 0.62) 100%)',
        }}
      />

      {/* Semantic Center Typography & Primary Action (pointer-events-none so dragging anywhere orbits the 3D roses!) */}
      <div
        className="absolute inset-0 z-10 pointer-events-none flex flex-col items-center justify-center px-6 text-center transition-all duration-[1100ms] ease-out"
        style={{
          opacity: opening ? 0 : 1,
          transform: opening ? 'scale(1.08) translateY(-10px)' : 'scale(1) translateY(0)',
        }}
      >
        {/* Measured radial scrim strictly behind typography for crisp WCAG contrast over luminous pink/white blooms */}
        <div
          className="flex flex-col items-center justify-center px-10 py-10 rounded-full"
          style={{
            background:
              'radial-gradient(ellipse at center, rgba(16, 6, 24, 0.76) 0%, rgba(16, 6, 24, 0.45) 54%, rgba(16, 6, 24, 0) 78%)',
          }}
        >
          <p
            className="font-display italic text-[1.45rem] sm:text-[1.95rem] md:text-[2.25rem] font-normal tracking-[0.04em] text-[#fff4f9] max-w-xl"
            style={{
              textWrap: 'balance',
              textShadow: '0 2px 24px rgba(10, 2, 16, 0.9), 0 0 32px rgba(255, 182, 217, 0.35)',
            }}
          >
            A little universe made just for you
          </p>

          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={handleBegin}
            className="pointer-events-auto mt-8 group relative inline-flex items-center justify-center px-8 py-3.5 rounded-full text-[0.94rem] sm:text-[1rem] font-medium tracking-[0.04em] text-[#fff6fb] whitespace-nowrap shrink-0 transition-all duration-300 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f9a8d4] active:scale-[0.98]"
            style={{
              background:
                'linear-gradient(135deg, rgba(214, 92, 146, 0.42) 0%, rgba(124, 72, 178, 0.42) 100%)',
              border: '1px solid rgba(255, 224, 240, 0.52)',
              boxShadow:
                '0 10px 36px rgba(10, 2, 18, 0.65), 0 0 28px rgba(244, 143, 192, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.35)',
            }}
          >
            <span className="relative z-10">Mulai perjalanan kita</span>
          </button>
        </div>
      </div>
    </div>
  );
}
