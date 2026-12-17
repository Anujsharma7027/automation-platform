import { Image } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';
import { isSplashVideoAvailable, SplashVideoPlayer } from './splash-video-player';

export function SignInHero() {
  const [enabled, setEnabled] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const markReady = useCallback(() => setReady(true), []);
  const markFailed = useCallback(() => setFailed(true), []);

  useEffect(() => {
    let active = true;
    const update = (reducedMotion: boolean) => {
      if (!active) return;
      if (!reducedMotion) setEnabled(true);
      setPlaying(!reducedMotion);
    };

    if (Platform.OS === 'web' && typeof window.matchMedia === 'function') {
      const query = window.matchMedia('(prefers-reduced-motion: reduce)');
      const onChange = (event: MediaQueryListEvent) => update(event.matches);
      update(query.matches);
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    }

    void AccessibilityInfo.isReduceMotionEnabled().then(update).catch(() => update(false));
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', update);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const useLoop = !isSplashVideoAvailable || failed;
  return (
    <View style={styles.area}>
      <View style={styles.frame}>
        <Image
          accessible={false}
          contentFit="cover"
          source={require('@/assets/images/splash-hero-poster.png')}
          style={StyleSheet.absoluteFill}
        />
        {/* Mount the loop only while playing; its autoplay starts it once the native view exists. */}
        {enabled && useLoop && playing ? (
          <Image
            accessible={false}
            autoplay
            contentFit="cover"
            source={require('@/assets/images/splash-hero-loop.webp')}
            style={StyleSheet.absoluteFill}
          />
        ) : enabled && !useLoop ? (
          <SplashVideoPlayer
            playing={playing}
            ready={ready}
            onReady={markReady}
            onError={markFailed}
            onPlaybackBlocked={markFailed}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  area: { width: '100%', justifyContent: 'center', paddingVertical: 16 },
  frame: { aspectRatio: 1.62, backgroundColor: '#F5F5F5', borderRadius: 24, overflow: 'hidden', width: '100%' },
});
