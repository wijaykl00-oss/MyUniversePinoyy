import { useEffect, useRef } from 'react';
import { GalaxyExperience, GalaxyStateSnapshot } from '../three/GalaxyExperience';

interface GalaxyCanvasProps {
  getState: () => GalaxyStateSnapshot;
  onBlackHoleClick: () => void;
  onPhotoClick: (photoIndex: number) => void;
  engineRef?: React.MutableRefObject<GalaxyExperience | null>;
}

export function GalaxyCanvas({
  getState,
  onBlackHoleClick,
  onPhotoClick,
  engineRef,
}: GalaxyCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const getStateRef = useRef(getState);
  const onBlackHoleClickRef = useRef(onBlackHoleClick);
  const onPhotoClickRef = useRef(onPhotoClick);

  getStateRef.current = getState;
  onBlackHoleClickRef.current = onBlackHoleClick;
  onPhotoClickRef.current = onPhotoClick;

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const experience = new GalaxyExperience(
      el,
      () => getStateRef.current(),
      () => onBlackHoleClickRef.current(),
      (idx) => onPhotoClickRef.current(idx),
    );
    if (engineRef) {
      engineRef.current = experience;
    }

    return () => {
      experience.dispose();
      if (engineRef) {
        engineRef.current = null;
      }
    };
  }, [engineRef]);

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 z-10 w-full h-full overflow-hidden touch-none"
      aria-label="3D Galaxy Black Hole and Orbiting Couple Memories"
    />
  );
}
