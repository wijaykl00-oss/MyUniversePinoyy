import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { CinemaAudioBar } from './components/CinemaAudioBar';
import { EntryPasswordGate } from './components/EntryPasswordGate';
import { FlowerOpening } from './components/FlowerOpening';
import { GalaxyCanvas } from './components/GalaxyCanvas';
import { LyricodeStage } from './components/LyricodeStage';
import { AppPage, NavBar3D } from './components/NavBar3D';
import { PhotoHoloModal } from './components/PhotoHoloModal';
import { AUDIO_SRC, TIMELINE } from './data/assets';
import { CosmicZone, GalaxyExperience } from './three/GalaxyExperience';

// Lazy-load secondary 3D rooms so Home (Flowers + Galaxy + Lyricode) loads ultra-fast on mobile
const PapDailyPage = lazy(() =>
  import('./components/PapDailyPage').then((m) => ({ default: m.PapDailyPage })),
);
const MainBarengPage = lazy(() =>
  import('./components/MainBarengPage').then((m) => ({ default: m.MainBarengPage })),
);
const KotakSuratPage = lazy(() =>
  import('./components/KotakSuratPage').then((m) => ({ default: m.KotakSuratPage })),
);
const AlbumKenanganPage = lazy(() =>
  import('./components/AlbumKenanganPage').then((m) => ({ default: m.AlbumKenanganPage })),
);

export default function App() {
  // Single global audio source & timeline
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const galaxyEngineRef = useRef<GalaxyExperience | null>(null);

  // Live mutable timeline ref read at 60fps by Three.js & Lyricode without React re-render overhead
  const liveTimeRef = useRef(0);
  const liveDurationRef = useRef(0);
  const livePlayingRef = useRef(false);
  const usingFallbackClockRef = useRef(false);
  const portalRequestedRef = useRef(false);
  const enteredRef = useRef(false);
  const transitionPulseFiredRef = useRef(false);
  const modalOpenRef = useRef(false);
  const isHomeActiveRef = useRef(true);
  const siteUnlockedRef = useRef(false);

  // Session-based entry password gate (required at start of every new browser session)
  const [siteUnlocked, setSiteUnlocked] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('mypinoyyy_session_unlocked') === '1';
    } catch {
      return false;
    }
  });

  // Minimal React UI state for scene visibility, navigation, photo modal & audio dock
  const [activePage, setActivePage] = useState<AppPage>('home');
  const [hasEntered, setHasEntered] = useState(false);
  const [showFlowers, setShowFlowers] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [uiTime, setUiTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [selectedPhotoIndex, setSelectedPhotoIndex] = useState<number | null>(null);
  const [neonPulseBoost, setNeonPulseBoost] = useState(false);

  modalOpenRef.current = selectedPhotoIndex !== null;
  isHomeActiveRef.current = activePage === 'home';
  siteUnlockedRef.current = siteUnlocked;

  const handleSiteUnlock = useCallback(() => {
    try {
      sessionStorage.setItem('mypinoyyy_session_unlocked', '1');
    } catch {
      // ignore storage restrictions
    }
    setSiteUnlocked(true);
  }, []);

  // Sync single master timeline from audio.currentTime (fallback clock ONLY if browser blocks or audio errors)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const handleLoadedMetadata = () => {
      if (isFinite(audio.duration) && audio.duration > 0) {
        liveDurationRef.current = audio.duration;
        setDuration(audio.duration);
      }
    };

    const handleEnded = () => {
      livePlayingRef.current = false;
      setIsPlaying(false);
    };

    const handleError = () => {
      usingFallbackClockRef.current = true;
    };

    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);

    if (audio.readyState >= 1 && isFinite(audio.duration) && audio.duration > 0) {
      handleLoadedMetadata();
    }

    let rafId = 0;
    let lastPerf = performance.now();
    let lastUiSync = 0;

    const syncLoop = (now: number) => {
      const dt = Math.min(0.05, (now - lastPerf) / 1000);
      lastPerf = now;

      if (livePlayingRef.current) {
        if (!usingFallbackClockRef.current && audio && !audio.paused) {
          liveTimeRef.current = audio.currentTime;
        } else if (usingFallbackClockRef.current) {
          const maxDur = liveDurationRef.current > 0 ? liveDurationRef.current : 273.37;
          liveTimeRef.current = Math.min(maxDur, liveTimeRef.current + dt);
          if (liveTimeRef.current >= maxDur) {
            livePlayingRef.current = false;
            setIsPlaying(false);
          }
        }
      }

      // Fire a luminous gravitational flare right as 01:48 transition arrives
      if (
        liveTimeRef.current >= TIMELINE.LYRICODE_START &&
        liveTimeRef.current < TIMELINE.LYRICODE_START + 0.6 &&
        !transitionPulseFiredRef.current
      ) {
        transitionPulseFiredRef.current = true;
        galaxyEngineRef.current?.triggerGravitationalPulse();
      } else if (liveTimeRef.current < TIMELINE.LYRICODE_TRANSITION_START - 2) {
        transitionPulseFiredRef.current = false;
      }

      if (now - lastUiSync > 150) {
        lastUiSync = now;
        setUiTime(liveTimeRef.current);
      }

      rafId = requestAnimationFrame(syncLoop);
    };

    rafId = requestAnimationFrame(syncLoop);

    return () => {
      cancelAnimationFrame(rafId);
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
    };
  }, []);

  const startPlayback = useCallback(async () => {
    const audio = audioRef.current;
    livePlayingRef.current = true;
    setIsPlaying(true);

    if (audio) {
      try {
        usingFallbackClockRef.current = false;
        audio.currentTime = liveTimeRef.current;
        await audio.play();
      } catch {
        usingFallbackClockRef.current = true;
      }
    }
  }, []);

  const pausePlayback = useCallback(() => {
    const audio = audioRef.current;
    livePlayingRef.current = false;
    setIsPlaying(false);
    if (audio && !audio.paused) {
      audio.pause();
    }
  }, []);

  const togglePlay = useCallback(() => {
    if (!enteredRef.current) return;
    if (livePlayingRef.current) {
      pausePlayback();
    } else {
      const maxDur = liveDurationRef.current > 0 ? liveDurationRef.current : 273.37;
      if (liveTimeRef.current >= maxDur - 0.15) {
        liveTimeRef.current = 0;
        setUiTime(0);
      }
      void startPlayback();
    }
  }, [pausePlayback, startPlayback]);

  const toggleMute = useCallback(() => {
    const audio = audioRef.current;
    setIsMuted((prev) => {
      const next = !prev;
      if (audio) audio.muted = next;
      return next;
    });
  }, []);

  const handleSeek = useCallback((nextTime: number) => {
    const maxDur = liveDurationRef.current > 0 ? liveDurationRef.current : 273.37;
    const clamped = Math.max(0, Math.min(maxDur, nextTime));
    liveTimeRef.current = clamped;
    setUiTime(clamped);
    const audio = audioRef.current;
    if (audio && audio.readyState >= 1) {
      try {
        audio.currentTime = clamped;
      } catch {
        // ignore seek before ready
      }
    }
  }, []);

  const handleStartJourney = useCallback(() => {
    enteredRef.current = true;
    setHasEntered(true);
    liveTimeRef.current = 0;
    setUiTime(0);
    void startPlayback();
  }, [startPlayback]);

  const handleFlowerTransitionComplete = useCallback(() => {
    setShowFlowers(false);
  }, []);

  const handleRestartToFlowers = useCallback(() => {
    pausePlayback();
    liveTimeRef.current = 0;
    setUiTime(0);
    portalRequestedRef.current = false;
    transitionPulseFiredRef.current = false;
    setSelectedPhotoIndex(null);
    setNeonPulseBoost(false);
    enteredRef.current = false;
    setHasEntered(false);
    setShowFlowers(true);
    const audio = audioRef.current;
    if (audio && audio.readyState >= 1) {
      try {
        audio.currentTime = 0;
      } catch {
        // ignore
      }
    }
  }, [pausePlayback]);

  const boostTimerRef = useRef<number | null>(null);
  const handleBlackHoleClick = useCallback(() => {
    if (liveTimeRef.current < TIMELINE.LYRICODE_START) {
      portalRequestedRef.current = true;
    }
    setNeonPulseBoost(true);
    if (boostTimerRef.current) window.clearTimeout(boostTimerRef.current);
    boostTimerRef.current = window.setTimeout(() => {
      setNeonPulseBoost(false);
    }, 950);
  }, []);

  const handlePhotoClick = useCallback((photoIndex: number) => {
    setSelectedPhotoIndex(photoIndex);
  }, []);

  useEffect(() => {
    return () => {
      if (boostTimerRef.current) window.clearTimeout(boostTimerRef.current);
    };
  }, []);

  // Keyboard shortcuts (Space = play/pause, Arrows = +/-2s, M = mute, H = hide/show controls)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!enteredRef.current || modalOpenRef.current || !isHomeActiveRef.current) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLButtonElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight') {
        handleSeek(liveTimeRef.current + 2);
      } else if (e.code === 'ArrowLeft') {
        handleSeek(liveTimeRef.current - 2);
      } else if (e.key === 'm' || e.key === 'M') {
        toggleMute();
      } else if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSeek, toggleMute, togglePlay]);

  const getGalaxyState = useCallback(
    () => ({
      audioTime: liveTimeRef.current,
      isPlaying: livePlayingRef.current,
      isEntered: enteredRef.current,
      portalRequested: portalRequestedRef.current,
      isModalOpen: modalOpenRef.current,
      isPageActive: siteUnlockedRef.current && isHomeActiveRef.current,
    }),
    [],
  );

  const getLyricodePlayback = useCallback(
    () => ({
      audioTime: liveTimeRef.current,
      duration: liveDurationRef.current,
      isPlaying: livePlayingRef.current,
    }),
    [],
  );

  // Smooth cinematic fade-in at 01:48 (108s) and fade-out at FINALE_START (252.2s) for the photo gathering finale
  const lyricodeFadeIn = Math.max(
    0,
    Math.min(1, (uiTime - TIMELINE.LYRICODE_TRANSITION_START) / 1.8),
  );
  const lyricodeFadeOut =
    uiTime >= TIMELINE.FINALE_START
      ? Math.max(0, 1 - (uiTime - TIMELINE.FINALE_START) / 1.8)
      : 1;
  const lyricodeOpacity = lyricodeFadeIn * lyricodeFadeOut;
  const isHome = activePage === 'home';
  const lyricodeVisible =
    isHome &&
    hasEntered &&
    uiTime >= TIMELINE.LYRICODE_TRANSITION_START &&
    uiTime < TIMELINE.FINALE_START + 2.1;

  // Show aesthetic glowing "MyPinoyyy" mark during Galaxy Scene 2 & Finale (hidden cleanly during Lyricode or sub-pages)
  const showMyPinoyyy =
    isHome &&
    siteUnlocked &&
    hasEntered &&
    !showFlowers &&
    (uiTime < TIMELINE.LYRICODE_TRANSITION_START || uiTime >= TIMELINE.FINALE_START);

  return (
    <main className="relative w-screen h-[100dvh] overflow-hidden bg-[#020108] select-none">
      {/* Single Master Audio Source for All Scenes & Rooms (never restarts or duplicates) */}
      <audio ref={audioRef} src={AUDIO_SRC} preload="auto" playsInline />

      {/* SCENE 2, SCENE 3 & FINALE: 3D Galaxy Black Hole + 3-Layer Elliptical Orbit Photos + Light Beam (pauses automatically when off Home!) */}
      <GalaxyCanvas
        getState={getGalaxyState}
        onBlackHoleClick={handleBlackHoleClick}
        onPhotoClick={handlePhotoClick}
        engineRef={galaxyEngineRef}
      />

      {/* SCENE 3: Preserved Remotion Lyricode Engine (appears seamlessly at 01:48, fades out cleanly at 04:12) */}
      <LyricodeStage
        getPlayback={getLyricodePlayback}
        visible={lyricodeVisible}
        opacity={lyricodeOpacity}
      />

      {/* 3D ROMANTIC ENTRY PASSWORD GATE (050804) — appears before Flower Opening on every new session */}
      {!siteUnlocked && <EntryPasswordGate onUnlock={handleSiteUnlock} />}

      {/* SCENE 1: Realistic 3D Blooming Rose Canopy Opening (starts right after password gate unlocks) */}
      {siteUnlocked && isHome && showFlowers && (
        <FlowerOpening
          onStartJourney={handleStartJourney}
          onTransitionComplete={handleFlowerTransitionComplete}
        />
      )}

      {/* PRIVATE ROMANTIC 3D ROOMS (PAP Hari Ini, Main Bareng, Kotak Surat, Album Kenangan) */}
      {siteUnlocked && !isHome && (
        <Suspense
          fallback={
            <div className="scene-3d-shell fixed inset-0 z-30 flex items-center justify-center text-sm text-[#d8ccff]">
              Membuka ruang 3D...
            </div>
          }
        >
          {activePage === 'pap' && <PapDailyPage onBackHome={() => setActivePage('home')} />}
          {activePage === 'games' && <MainBarengPage onBackHome={() => setActivePage('home')} />}
          {activePage === 'letters' && <KotakSuratPage onBackHome={() => setActivePage('home')} />}
          {activePage === 'album' && <AlbumKenanganPage onBackHome={() => setActivePage('home')} />}
        </Suspense>
      )}

      {/* Elegant Responsive 3D Navigation (shown once unlocked) */}
      {siteUnlocked && (
        <NavBar3D
          activePage={activePage}
          onSelectPage={(page) => setActivePage(page)}
          isCinemaMode={isHome}
        />
      )}

      {/* Bright, Elegant Luminous Frosted-Glass "MyPinoyyy" Signature */}
      {showMyPinoyyy && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-30 pointer-events-none"
          style={{ top: 'max(0.95rem, env(safe-area-inset-top))' }}
        >
          <div
            className="px-6 py-2 sm:px-9 sm:py-2.5 rounded-full backdrop-blur-md transition-transform duration-300 ease-out"
            style={{
              background:
                'linear-gradient(135deg, rgba(255, 255, 255, 0.22) 0%, rgba(206, 174, 255, 0.26) 52%, rgba(246, 174, 224, 0.24) 100%)',
              border: '1.5px solid rgba(255, 242, 255, 0.58)',
              boxShadow: neonPulseBoost
                ? '0 10px 30px rgba(154, 108, 255, 0.45), 0 0 28px rgba(246, 174, 224, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.5)'
                : '0 8px 24px rgba(24, 12, 58, 0.42), 0 0 22px rgba(206, 174, 255, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.45)',
              transform: neonPulseBoost ? 'scale(1.06)' : 'scale(1)',
            }}
          >
            <span
              className="block font-display italic font-semibold text-[1.45rem] sm:text-[1.95rem] tracking-[0.06em] text-white whitespace-nowrap leading-none"
              style={{
                textShadow:
                  '0 1px 10px rgba(255, 255, 255, 0.55), 0 0 20px rgba(244, 168, 222, 0.65), 0 2px 12px rgba(48, 20, 96, 0.55)',
              }}
            >
              MyPinoyyy
            </span>
          </div>
          <div className="mt-1.5 flex justify-center">
            <span
              className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[10px] sm:text-[11px] tracking-[0.08em] text-[#f5e9ff]/90"
              style={{
                backgroundColor: 'rgba(18, 10, 42, 0.58)',
                border: '1px solid rgba(236, 198, 255, 0.28)',
              }}
            >
              <span>Ruang Zodiak: Leo</span>
              <span className="text-[#ff82cc]">♥</span>
              <span>Pisces</span>
            </span>
          </div>

          {/* Sleek Quick-Teleport Cosmic Exploration Pills */}
          <div className="mt-2.5 pointer-events-auto flex items-center justify-center gap-1.5 flex-wrap">
            {(
              [
                { id: 'blackhole', label: 'Black Hole' },
                { id: 'zodiac', label: 'Ruang Zodiak' },
                { id: 'planets', label: 'Planet' },
                { id: 'pegasus', label: 'Pegasus' },
              ] as Array<{ id: CosmicZone; label: string }>
            ).map((z) => (
              <button
                key={z.id}
                type="button"
                onClick={() => galaxyEngineRef.current?.flyToZone(z.id)}
                className="px-3 py-1 rounded-full text-[10.5px] sm:text-[11.5px] font-medium text-[#f4ebff] hover:text-white active:scale-95 transition-all cursor-pointer backdrop-blur-xs"
                style={{
                  backgroundColor: 'rgba(26, 14, 58, 0.62)',
                  border: '1px solid rgba(236, 198, 255, 0.32)',
                  boxShadow: '0 4px 12px rgba(4, 2, 16, 0.45)',
                }}
              >
                {z.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Futuristic Holographic Memory Viewer Modal (opens on clicking any of the 703 photos!) */}
      <PhotoHoloModal
        photoIndex={selectedPhotoIndex}
        onClose={() => setSelectedPhotoIndex(null)}
        onSelectIndex={(idx) => setSelectedPhotoIndex(idx)}
      />

      {/* Minimal Collapsible Cinema Audio Controls (only shown on Home after entering journey so it never collides with mobile bottom nav) */}
      {isHome && hasEntered && (
        <CinemaAudioBar
          currentTime={uiTime}
          duration={duration}
          isPlaying={isPlaying}
          isMuted={isMuted}
          collapsed={dockCollapsed}
          onTogglePlay={togglePlay}
          onToggleMute={toggleMute}
          onSeek={handleSeek}
          onRestart={handleRestartToFlowers}
          onToggleCollapse={() => setDockCollapsed((c) => !c)}
        />
      )}
    </main>
  );
}
