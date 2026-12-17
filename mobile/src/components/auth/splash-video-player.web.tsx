import { Asset } from 'expo-asset';
import { useEffect, useRef } from 'react';
import type { SplashVideoPlayerProps } from './splash-video-player';

export const isSplashVideoAvailable = true;

export function SplashVideoPlayer({ playing, ready, onReady, onError, onPlaybackBlocked }: SplashVideoPlayerProps) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (playing) {
      let active = true;
      void video.play().catch(() => {
        if (active) onPlaybackBlocked();
      });
      return () => { active = false; };
    } else {
      video.pause();
    }
  }, [onPlaybackBlocked, playing]);

  return (
    <video
      aria-hidden="true"
      loop
      muted
      onError={onError}
      onPlaying={onReady}
      playsInline
      ref={ref}
      src={Asset.fromModule(require('@/assets/videos/splash-hero.mp4')).uri}
      style={{ height: '100%', inset: 0, objectFit: 'cover', opacity: ready ? 1 : 0, position: 'absolute', width: '100%' }}
    />
  );
}
