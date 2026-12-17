import { requireOptionalNativeModule } from 'expo';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';

export type SplashVideoPlayerProps = {
  playing: boolean;
  ready: boolean;
  onReady: () => void;
  onError: () => void;
  onPlaybackBlocked: () => void;
};

const source = require('@/assets/videos/splash-hero.mp4');

// expo-video throws as soon as it is imported if the installed native app
// was built without ExpoVideo. Keep auth routes loadable in that app.
type ExpoVideo = typeof import('expo-video');
const expoVideo = requireOptionalNativeModule('ExpoVideo')
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- The native module must be checked before loading the package.
  ? (require('expo-video') as ExpoVideo)
  : null;

export const isSplashVideoAvailable = expoVideo !== null;

export function SplashVideoPlayer(props: SplashVideoPlayerProps) {
  return expoVideo ? <NativeSplashVideoPlayer {...props} video={expoVideo} /> : null;
}

function NativeSplashVideoPlayer({
  playing, ready, onReady, onError, video: { useVideoPlayer, VideoView },
}: SplashVideoPlayerProps & { video: ExpoVideo }) {
  const player = useVideoPlayer(source, (instance) => {
    instance.loop = true;
    instance.muted = true;
  });

  useEffect(() => {
    const subscription = player.addListener('statusChange', ({ status }) => {
      if (status === 'error') onError();
    });
    if (player.status === 'error') onError();
    return () => subscription.remove();
  }, [onError, player]);

  useEffect(() => {
    if (playing) player.play();
    else player.pause();
  }, [player, playing]);

  return (
    <VideoView
      contentFit="cover"
      nativeControls={false}
      onFirstFrameRender={onReady}
      player={player}
      style={[StyleSheet.absoluteFill, !ready && { opacity: 0 }]}
      surfaceType="textureView"
    />
  );
}
