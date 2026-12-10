import { memo, useEffect, useMemo, useRef } from 'react';
import { TIMELINE } from '../data/assets';
import { LYRIC_VISUALIZER_CONFIG, LYRICODE_LINES, LyricLineConfig } from '../data/lyrics';
import { getMobilePerformanceProfile } from '../three/webglUtils';

interface WordSegment {
  text: string;
  start: number;
  end: number;
  isSpace: boolean;
}

interface CompiledLyricLine extends LyricLineConfig {
  segments: WordSegment[];
  len: number;
  el: HTMLDivElement;
  spans: HTMLSpanElement[];
  _typed: number;
  _role: 'hidden' | 'prev' | 'active' | 'next';
  _activeWordIdx: number;
}

export interface LyricodePlaybackState {
  audioTime: number;
  duration: number;
  isPlaying: boolean;
}

interface LyricodeStageProps {
  getPlayback: () => LyricodePlaybackState;
  visible: boolean;
  opacity: number;
}

function clamp(v: number, a = 0, b = 1): number {
  return Math.min(b, Math.max(a, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function splitLyricWords(text: string): WordSegment[] {
  const parts = text.split(/(\s+)/);
  const out: WordSegment[] = [];
  let pos = 0;
  for (const part of parts) {
    if (!part) continue;
    const isSpace = /^\s+$/.test(part);
    out.push({
      text: part,
      start: pos,
      end: pos + part.length,
      isSpace,
    });
    pos += part.length;
  }
  return out;
}

const LIGHT_PARTICLES = [
  { x: '14%', y: '24%', size: 5, color: '#f5c6e8', dur: '7.5s', delay: '0s' },
  { x: '84%', y: '28%', size: 4, color: '#cbb4ff', dur: '8.2s', delay: '1.2s' },
  { x: '22%', y: '68%', size: 6, color: '#ffffff', dur: '9.0s', delay: '0.6s' },
  { x: '76%', y: '64%', size: 5, color: '#e8a4d4', dur: '7.8s', delay: '2.1s' },
  { x: '36%', y: '18%', size: 4, color: '#d8c2ff', dur: '8.6s', delay: '0.9s' },
  { x: '64%', y: '78%', size: 4, color: '#f7d8f0', dur: '9.4s', delay: '1.8s' },
  { x: '10%', y: '50%', size: 3.5, color: '#e2d4ff', dur: '8.0s', delay: '2.6s' },
  { x: '90%', y: '48%', size: 4.5, color: '#f2b8e2', dur: '8.8s', delay: '0.4s' },
  { x: '48%', y: '14%', size: 3.5, color: '#ffffff', dur: '7.2s', delay: '1.5s' },
  { x: '54%', y: '82%', size: 4, color: '#c4adff', dur: '9.2s', delay: '2.9s' },
  { x: '28%', y: '40%', size: 3, color: '#f6d0ec', dur: '8.4s', delay: '3.2s' },
  { x: '70%', y: '38%', size: 3.5, color: '#d4beff', dur: '7.9s', delay: '0.7s' },
];

export const LyricodeStage = memo(function LyricodeStage({
  getPlayback,
  visible,
  opacity,
}: LyricodeStageProps) {
  const cameraRef = useRef<HTMLDivElement | null>(null);
  const stackRef = useRef<HTMLDivElement | null>(null);

  const getPlaybackRef = useRef(getPlayback);
  getPlaybackRef.current = getPlayback;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const kickLoopRef = useRef<(() => void) | null>(null);

  const isMobile = useMemo(() => getMobilePerformanceProfile().isMobile, []);
  const particles = useMemo(
    () => (isMobile ? LIGHT_PARTICLES.slice(0, 6) : LIGHT_PARTICLES),
    [isMobile],
  );

  useEffect(() => {
    if (visible && kickLoopRef.current) {
      kickLoopRef.current();
    }
  }, [visible]);

  useEffect(() => {
    const cameraEl = cameraRef.current;
    const stackEl = stackRef.current;
    if (!cameraEl || !stackEl) return;

    const RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isMobileDevice = getMobilePerformanceProfile().isMobile;

    stackEl.innerHTML = '';

    const lines: CompiledLyricLine[] = [...LYRICODE_LINES]
      .sort((a, b) => a.t - b.t)
      .map((raw) => {
        const segments = splitLyricWords(raw.text);
        const el = document.createElement('div');
        el.className = 'lv-line lv-role-hidden';

        const spans = segments.map((seg) => {
          const s = document.createElement('span');
          s.className = seg.isSpace ? 'lv-space' : 'lv-word';
          if (seg.isSpace) {
            s.textContent = seg.text;
          }
          el.appendChild(s);
          return s;
        });

        stackEl.appendChild(el);
        return {
          ...raw,
          segments,
          len: raw.text.length,
          el,
          spans,
          _typed: -1,
          _role: 'hidden',
          _activeWordIdx: -1,
        };
      });

    let rafId = 0;
    let running = false;
    let lastPerf = performance.now();
    let smoothTiltDir = -1;
    let lastTransform = '';

    const setLineRole = (l: CompiledLyricLine, role: CompiledLyricLine['_role']) => {
      if (l._role === role) return;
      l.el.classList.remove(`lv-role-${l._role}`);
      l.el.classList.add(`lv-role-${role}`);
      l._role = role;
    };

    const setLineTyped = (l: CompiledLyricLine, typed: number) => {
      if (l._typed === typed) return;
      l._typed = typed;
      for (let k = 0; k < l.segments.length; k++) {
        const seg = l.segments[k];
        if (seg.isSpace) continue;
        const visCount = clamp(typed - seg.start, 0, seg.text.length);
        const nextText = seg.text.slice(0, visCount);
        if (l.spans[k].textContent !== nextText) {
          l.spans[k].textContent = nextText;
        }
      }
    };

    const setLineActiveWord = (l: CompiledLyricLine, wordIdx: number) => {
      if (l._activeWordIdx === wordIdx) return;
      if (l._activeWordIdx >= 0 && l.spans[l._activeWordIdx]) {
        l.spans[l._activeWordIdx].classList.remove('lv-word-active');
      }
      if (wordIdx >= 0 && l.spans[wordIdx]) {
        l.spans[wordIdx].classList.add('lv-word-active');
      }
      l._activeWordIdx = wordIdx;
    };

    const renderFrame = (now: number) => {
      rafId = 0;
      if (!visibleRef.current) {
        running = false;
        return;
      }

      if (document.hidden) {
        lastPerf = now;
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      const dt = Math.min(0.05, (now - lastPerf) / 1000);
      lastPerf = now;

      const pb = getPlaybackRef.current();
      const time = pb.audioTime;

      if (time >= TIMELINE.LYRICODE_TRANSITION_START - 0.5 && lines.length > 0) {
        // Find active lyric line strictly from audio currentTime
        let active = -1;
        for (let i = 0; i < lines.length; i++) {
          if (time >= lines[i].t) active = i;
          else break;
        }

        // Update only visible window (prev, active, upcoming next) — zero layout thrashing
        for (let i = 0; i < lines.length; i++) {
          const l = lines[i];

          if (i === active) {
            setLineRole(l, 'active');
            const p = clamp((time - l.t) / Math.max(0.4, l.end - l.t));
            const typed = Math.round(p * l.len);
            setLineTyped(l, typed);

            // Highlight the exact word currently being sung
            let curWord = -1;
            if (time <= l.end + 0.65) {
              for (let k = l.segments.length - 1; k >= 0; k--) {
                const seg = l.segments[k];
                if (!seg.isSpace && typed > seg.start) {
                  curWord = k;
                  break;
                }
              }
            }
            setLineActiveWord(l, curWord);
          } else if (active > 0 && i === active - 1) {
            // Keep previous line softly above center, fading out cleanly if a long instrumental gap occurs
            const gapSincePrev = time - l.end;
            if (gapSincePrev < 8.5) {
              setLineRole(l, 'prev');
              setLineTyped(l, l.len);
              setLineActiveWord(l, -1);
            } else {
              setLineRole(l, 'hidden');
              setLineActiveWord(l, -1);
            }
          } else if (i === active + 1 && l.t - time <= 1.25 && l.t - time > 0) {
            // Soft poetic anticipation right before next line begins
            setLineRole(l, 'next');
            setLineTyped(l, l.len);
            setLineActiveWord(l, -1);
          } else {
            setLineRole(l, 'hidden');
            setLineActiveWord(l, -1);
          }
        }

        // Gentle 3D cinematic camera sway & breathing depth (100% GPU transform)
        const sway = RM ? 0 : isMobileDevice ? 0.5 : 1.0;
        const targetDir = active >= 0 && active % 2 === 1 ? 1 : -1;
        smoothTiltDir = lerp(smoothTiltDir, targetDir, 1 - Math.exp(-dt * 2.2));

        const T = LYRIC_VISUALIZER_CONFIG.tilt;
        const rx = (T.x * Math.sin(time * 0.34 + 0.5)) * sway;
        const ry = (T.y * Math.sin(time * 0.26) + T.y * 0.45 * smoothTiltDir) * sway;
        const rz = (T.z * Math.sin(time * 0.22 + 1.1)) * sway;
        const driftY = Math.sin(time * 0.48) * 5.5 * sway;
        const breathScale = 1 + (RM ? 0 : 0.018 * Math.sin(time * 0.38));

        const nextTransform = `translate3d(0,${driftY.toFixed(1)}px,0) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) rotateZ(${rz.toFixed(2)}deg) scale(${breathScale.toFixed(4)})`;
        if (nextTransform !== lastTransform) {
          lastTransform = nextTransform;
          cameraEl.style.transform = nextTransform;
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    const startLoop = () => {
      if (running) return;
      running = true;
      lastPerf = performance.now();
      rafId = requestAnimationFrame(renderFrame);
    };
    kickLoopRef.current = startLoop;

    if (visibleRef.current) {
      startLoop();
    }

    return () => {
      running = false;
      kickLoopRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      stackEl.innerHTML = '';
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-20 pointer-events-none overflow-hidden transition-opacity duration-500 ease-out"
      style={{
        opacity: visible ? opacity : 0,
        visibility: visible && opacity > 0.005 ? 'visible' : 'hidden',
      }}
      aria-hidden={!visible}
    >
      <div className="lv-stage" aria-label="Romantic 3D Cinematic Lyric Visualizer">
        {/* Soft twilight radial readability halo so lyrics stay crisp over Galaxy & Couple Photos */}
        <div className="lv-scrim" />

        {/* Delicate floating cosmic light particles behind lyrics */}
        <div className="lv-particles" aria-hidden="true">
          {particles.map((p, idx) => (
            <span
              key={idx}
              className="lv-particle"
              style={{
                left: p.x,
                top: p.y,
                width: `${p.size}px`,
                height: `${p.size}px`,
                backgroundColor: p.color,
                boxShadow: `0 0 ${p.size * 2.6}px ${p.color}`,
                animationDuration: p.dur,
                animationDelay: p.delay,
              }}
            />
          ))}
        </div>

        {/* 3D Perspective Camera & Centered Floating Lyric Typography */}
        <div className="lv-viewport">
          <div className="lv-camera" ref={cameraRef}>
            <div className="lv-stack" ref={stackRef} />
          </div>
        </div>
      </div>
    </div>
  );
});
