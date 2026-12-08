import { memo, useEffect, useRef } from 'react';
import { TIMELINE } from '../data/assets';
import { LYRICODE_CONFIG, LYRICODE_LINES, LyricLineConfig } from '../data/lyrics';
import { getMobilePerformanceProfile } from '../three/webglUtils';

interface TokenItem {
  type: string;
  text: string;
  start: number;
  hint?: boolean;
  word?: boolean;
  wi?: number;
}

interface CompiledLine extends LyricLineConfig {
  tokens: TokenItem[];
  len: number;
  el: HTMLDivElement;
  codeEl: HTMLSpanElement;
  gut: HTMLSpanElement;
  toks: HTMLSpanElement[];
  badgeEl?: HTMLSpanElement;
  _typed?: number;
  _st?: boolean;
  _hlKey?: string;
  _active?: boolean;
  _badgeOn?: boolean;
  _inWindow?: boolean;
  _centerY?: number;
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

const KW = new Set([
  'const', 'let', 'var', 'function', 'new', 'class', 'true', 'false', 'null',
  'undefined', 'this', 'of', 'in', 'type', 'interface', 'async', 'finally', 'default',
]);
const CTRL = new Set([
  'if', 'else', 'while', 'for', 'return', 'throw', 'try', 'catch', 'await',
  'import', 'from', 'export', 'break', 'continue', 'yield',
]);

function clamp(v: number, a = 0, b = 1): number {
  return Math.min(b, Math.max(a, v));
}

function smooth(x: number): number {
  const c = clamp(x);
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Exact syntax tokenizer from Claude's Lyricode engine (lyric-code_b0c4eea2.html),
 * enhanced to split words inside quoted strings as well so each Indonesian lyric word
 * gets the iconic neon pink word-by-word highlight as it is typed.
 */
function tokenize(src: string): { tokens: TokenItem[]; len: number } {
  const re =
    /\{\{(.*?)\}\}|\/\/.*$|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\d+(?:\.\d+)?|[A-Za-z_$][\w$]*|\s+|[\s\S]/g;
  const tokens: TokenItem[] = [];
  let pos = 0;
  let m: RegExpExecArray | null;

  while ((m = re.exec(src))) {
    const s = m[0];
    if (m[1] !== undefined) {
      tokens.push({ type: 'hint', text: m[1], start: pos, hint: true });
      continue;
    }
    let type = 'p';
    if (s.startsWith('//')) type = 'cmt';
    else if (/^["'`]/.test(s)) type = 'str';
    else if (/^\d/.test(s)) type = 'num';
    else if (/^[A-Za-z_$]/.test(s)) {
      if (CTRL.has(s)) type = 'kc';
      else if (KW.has(s)) type = 'kw';
      else if (/^[A-Z]/.test(s)) type = 'ty';
      else if (/^\s*\(/.test(src.slice(re.lastIndex))) type = 'fn';
      else type = 'var';
    } else if (/^\s+$/.test(s)) type = 'ws';

    tokens.push({ type, text: s, start: pos });
    pos += s.length;
  }

  const out: TokenItem[] = [];
  let wi = 0;
  for (const t of tokens) {
    if (t.hint) {
      out.push(t);
      continue;
    }
    if (t.type === 'cmt' || t.type === 'str') {
      let off = t.start;
      for (const seg of t.text.split(/(\s+)/)) {
        if (!seg) continue;
        const isW = !/^\s+$/.test(seg);
        out.push({
          type: t.type,
          text: seg,
          start: off,
          word: isW,
          wi: isW ? wi++ : -1,
        });
        off += seg.length;
      }
    } else {
      const isW = ['kw', 'kc', 'str', 'fn', 'ty', 'num', 'var'].includes(t.type);
      out.push({ ...t, word: isW, wi: isW ? wi++ : -1 });
    }
  }
  return { tokens: out, len: pos };
}

export const LyricodeStage = memo(function LyricodeStage({ getPlayback, visible, opacity }: LyricodeStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);

  const getPlaybackRef = useRef(getPlayback);
  getPlaybackRef.current = getPlayback;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const kickLoopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (visible && kickLoopRef.current) {
      kickLoopRef.current();
    }
  }, [visible]);

  useEffect(() => {
    const stage = stageRef.current;
    const viewport = viewportRef.current;
    const world = worldRef.current;
    if (!stage || !viewport || !world) return;

    const RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mobileProfile = getMobilePerformanceProfile();
    const isMobileDevice = mobileProfile.isMobile;
    const CONFIG = LYRICODE_CONFIG;
    const gridEl = gridRef.current;

    // Set word highlight pink palette CSS variables
    CONFIG.wordColors.forEach((c, i) => stage.style.setProperty(`--wc${i}`, c));

    // Clear any existing nodes & build the exact Lyricode DOM lines
    world.innerHTML = '';
    const caret = document.createElement('span');
    caret.className = 'caret';

    const lines: CompiledLine[] = [...LYRICODE_LINES]
      .sort((a, b) => a.t - b.t)
      .map((raw, i) => {
        const tk = tokenize(raw.code || '');
        const end =
          raw.end != null && raw.end > raw.t
            ? raw.end
            : raw.t + Math.max(0.6, tk.len / 15);

        const el = document.createElement('div');
        el.className = 'line';
        const gut = document.createElement('span');
        gut.className = 'gutter';
        gut.textContent = String(i + 1);
        const codeEl = document.createElement('span');
        codeEl.className = 'code';

        const toks = tk.tokens.map((t) => {
          const s = document.createElement('span');
          const wordCls = t.word ? ` word w${(t.wi ?? 0) % CONFIG.wordColors.length}` : '';
          const markCls = t.type === 'str' && raw.mark ? ` mk-${raw.mark}` : '';
          s.className = `t ${t.type}${markCls}${wordCls}`;
          if (t.hint) {
            s.textContent = t.text;
            s.style.display = 'none';
          }
          codeEl.appendChild(s);
          return s;
        });

        let badgeEl: HTMLSpanElement | undefined;
        if (raw.badge) {
          const b = document.createElement('span');
          b.className = `badge k-${raw.badge.kind || 'warn'}`;
          b.textContent = raw.badge.text;
          codeEl.appendChild(b);
          badgeEl = b;
        }

        el.append(gut, codeEl);
        world.appendChild(el);

        return {
          ...raw,
          end,
          tokens: tk.tokens,
          len: tk.len,
          el,
          codeEl,
          gut,
          toks,
          badgeEl,
        };
      });

    const lastEnd = lines.length ? Math.max(...lines.map((l) => l.end)) : 250;

    // Cached viewport & line geometry so renderFrame never triggers forced synchronous layout every frame
    let cachedVw = viewport.clientWidth || window.innerWidth;
    let cachedVh = viewport.clientHeight || window.innerHeight;
    let cachedCaretX = 0;
    let needsCaretMeasure = true;

    const measureLineGeometry = () => {
      cachedVw = viewport.clientWidth || window.innerWidth;
      cachedVh = viewport.clientHeight || window.innerHeight;
      for (let i = 0; i < lines.length; i++) {
        const el = lines[i].el;
        lines[i]._centerY = el.offsetTop + el.offsetHeight / 2;
      }
      needsCaretMeasure = true;
    };

    // Responsive cinematic sizing (fills desktop & portrait mobile cleanly without clipping or scrollbars)
    const resize = () => {
      const sw = stage.clientWidth || window.innerWidth;
      const sh = stage.clientHeight || window.innerHeight;
      const refWidth = sw < sh ? sw * 1.06 : Math.min(sw * 0.72, sh * 1.15);
      const u = clamp(refWidth / 720, 0.52, 1.25);
      stage.style.fontSize = `${CONFIG.fontSize * u}px`;
      viewport.style.perspective = `${CONFIG.perspective * u}px`;
      measureLineGeometry();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(stage);
    resize();

    let unmounted = false;
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!unmounted) measureLineGeometry();
      });
    }

    const cam = { cx: 0, cy: 0, fx: 0, fy: 0, dir: -1, init: false };
    let lastHit = -1;
    let lastActiveIdx = -1;
    let lastCaretVisible: boolean | null = null;
    let lastCaretTyping: boolean | null = null;
    let lastTransform = '';
    let rafId = 0;
    let running = false;
    let lastPerf = performance.now();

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
      const playing = pb.isPlaying;

      // Only animate DOM actively when in or approaching Scene 3
      if (time >= TIMELINE.LYRICODE_TRANSITION_START - 0.5 && lines.length > 0) {
        let active = 0;
        let domTextChanged = false;

        for (let i = 0; i < lines.length; i++) {
          const l = lines[i];
          const started = time >= l.t;
          if (started) active = i;
          const p = started ? clamp((time - l.t) / (l.end - l.t)) : 0;
          const typed = started ? Math.round(p * l.len) : 0;
          if (l._typed !== typed || l._st !== started) {
            l._typed = typed;
            l._st = started;
            domTextChanged = true;
            for (let k = 0; k < l.toks.length; k++) {
              const s = l.toks[k];
              const t = l.tokens[k];
              if (t.hint) {
                s.style.display = started && typed >= t.start ? '' : 'none';
              } else {
                const nextText = t.text.slice(0, clamp(typed - t.start, 0, t.text.length));
                if (s.textContent !== nextText) {
                  s.textContent = nextText;
                }
              }
            }
            l.gut.style.opacity = started ? '1' : '0';
            l.el.classList.toggle('started', started);
          }
          if (l.badgeEl) {
            const badgeOn = started && time >= l.end + 0.12;
            if (l._badgeOn !== badgeOn) {
              l._badgeOn = badgeOn;
              l.badgeEl.classList.toggle('on', badgeOn);
            }
          }
        }

        const L = lines[active];

        // Pink word highlight per token + offscreen visibility culling on mobile
        const stay = (CONFIG.wordHighlight as string) === 'stay';
        const cullRadius = isMobileDevice ? 6 : 12;
        for (let i = 0; i < lines.length; i++) {
          const l = lines[i];

          // Cull far offscreen lines from GPU rasterization while preserving exact layout box
          const inWindow = Math.abs(i - active) <= cullRadius;
          if (l._inWindow !== inWindow) {
            l._inWindow = inWindow;
            l.el.style.visibility = inWindow ? 'visible' : 'hidden';
          }

          let idx = -1;
          for (let k = l.tokens.length - 1; k >= 0; k--) {
            const t = l.tokens[k];
            if (t.word && (l._typed || 0) > t.start) {
              idx = k;
              break;
            }
          }
          if (!stay && (i !== active || time > l.end + 0.55)) idx = -1;
          const key = (stay ? 'a' : 's') + idx;
          if (l._hlKey !== key) {
            l._hlKey = key;
            for (let k = 0; k < l.toks.length; k++) {
              if (l.tokens[k].word) {
                l.toks[k].classList.toggle('word-on', stay ? idx >= 0 && k <= idx : k === idx);
              }
            }
          }
          const isActiveLine = i === active && time >= l.t;
          if (l._active !== isActiveLine) {
            l._active = isActiveLine;
            l.el.classList.toggle('active', isActiveLine);
          }
        }

        if (caret.parentNode !== L.codeEl) {
          L.codeEl.insertBefore(caret, L.badgeEl || null);
          needsCaretMeasure = true;
        }
        const caretVisible = time >= lines[0].t;
        if (lastCaretVisible !== caretVisible) {
          lastCaretVisible = caretVisible;
          caret.style.visibility = caretVisible ? 'visible' : 'hidden';
        }
        const caretTyping = playing && time >= L.t && time < L.end;
        if (lastCaretTyping !== caretTyping) {
          lastCaretTyping = caretTyping;
          caret.classList.toggle('typing', caretTyping);
        }

        // Only measure caret.offsetLeft when text or active line actually changed (eliminates 60fps forced reflow!)
        if (domTextChanged || active !== lastActiveIdx || needsCaretMeasure) {
          cachedCaretX = caret.offsetLeft;
          lastActiveIdx = active;
          needsCaretMeasure = false;
        }

        const vw = cachedVw;
        const vh = cachedVh;
        const cx = cachedCaretX;
        const cy = L._centerY ?? (L.el.offsetTop + L.el.offsetHeight / 2);

        let punch = 0;
        let kick = 0;
        if (!RM && time >= L.t) {
          punch = 0.14 * Math.exp(-(time - L.t) * 4);
          if (time < L.end) {
            const x = ((time - L.t) / (L.end - L.t)) * L.len;
            kick = CONFIG.typingKick * Math.pow(1 - (x - Math.floor(x)), 2);
          }
        }

        // Update grid opacity directly (GPU-composited) instead of mutating CSS var --hit on the entire 500-span subtree!
        const hit = clamp(punch * 7 + kick * 12, 0, 1);
        if (Math.abs(hit - lastHit) > 0.03) {
          lastHit = hit;
          if (gridEl) {
            gridEl.style.opacity = (0.18 + hit * 0.28).toFixed(2);
          }
          if (!isMobileDevice) {
            L.el.style.setProperty('--hit', hit.toFixed(2));
          }
        }

        const s0 = (RM ? CONFIG.zoom : CONFIG.zoom + 0.04 * Math.sin(time * 0.2)) + punch + kick;
        const isDesktop = vw >= 900;
        const isCompactMobile = vw < 520;
        // On desktop, frame active typing code slightly left so the glowing zoomed photo shines alongside it;
        // on narrow mobile, keep caret smoothly inside the comfortable upper-center safe reading zone.
        const maxFx = isDesktop ? 0.44 * vw : isCompactMobile ? 0.72 * vw : 0.62 * vw;
        const baseFx = isDesktop ? 0.07 * vw : 0.05 * vw;
        const tfx = Math.min(maxFx, baseFx + cx * s0);
        const tfy = Math.min(isCompactMobile ? 0.36 * vh : 0.42 * vh, (isCompactMobile ? 0.22 : 0.28) * vh + cy * s0);

        if (!cam.init) {
          cam.cx = cx;
          cam.cy = cy;
          cam.fx = tfx;
          cam.fy = tfy;
          cam.init = true;
        }

        const k = 1 - Math.exp(-dt * 5);
        cam.cx = lerp(cam.cx, cx, k);
        cam.cy = lerp(cam.cy, cy, k);
        cam.fx = lerp(cam.fx, tfx, k);
        cam.fy = lerp(cam.fy, tfy, k);

        const sc = s0;
        const px = cam.cx;
        const py = cam.cy;
        const fx = cam.fx;
        const fy = cam.fy;
        const sway = RM ? 0 : isMobileDevice ? 0.55 : 1;

        cam.dir = lerp(cam.dir, active % 2 ? 1 : -1, 1 - Math.exp(-dt * 3));
        const T = CONFIG.tilt;
        const rz = (T.z * Math.sin(time * 0.4 + 0.6) + T.z * 0.9 * cam.dir) * sway;
        const ry = (-T.y * Math.sin(time * 0.3) - T.y * 0.9 * cam.dir) * sway;
        const rx = (T.x * Math.sin(time * 0.37 + 1) + (30 * punch * T.x) / 6) * sway;

        const nextTransform =
          `translate3d(${fx.toFixed(1)}px,${fy.toFixed(1)}px,0) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) rotateZ(${rz.toFixed(2)}deg) scale(${sc.toFixed(4)}) translate3d(${(-px).toFixed(1)}px,${(-py).toFixed(1)}px,0)`;
        if (nextTransform !== lastTransform) {
          lastTransform = nextTransform;
          world.style.transform = nextTransform;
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
      unmounted = true;
      running = false;
      kickLoopRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
      world.innerHTML = '';
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-20 pointer-events-none overflow-hidden transition-opacity duration-300 ease-out"
      style={{
        opacity: visible ? opacity : 0,
        visibility: visible && opacity > 0.005 ? 'visible' : 'hidden',
        transform: visible && opacity < 0.995 ? `scale(${(1 + (1 - opacity) * 0.045).toFixed(4)})` : 'none',
      }}
      aria-hidden={!visible}
    >
      <div className="lyricode-stage" ref={stageRef} aria-label="Video lirik gaya editor kode">
        <div className="main">
          <div className="grid" ref={gridRef} />
          <div className="viewport" ref={viewportRef}>
            <div className="world" ref={worldRef} />
          </div>
          <div className="vignette" />
          <div className="scan" />
        </div>
      </div>
    </div>
  );
});
