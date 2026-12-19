import { IconifyIcon } from '@/components/iconify-icon';
import { Fonts } from '@/constants/theme';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export type ToastType = 'success' | 'error' | 'info';
export type ToastOptions = {
  message: string;
  type?: ToastType;
  /** Optional full-width action shown under the message. */
  action?: { label: string; onPress: () => void };
  /** Time on screen in ms (default 3500, errors 4500). */
  duration?: number;
};
type ToastItem = ToastOptions & { id: number };
type ToastApi = {
  show: (options: ToastOptions | string) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  hide: () => void;
};

const ToastContext = createContext<ToastApi | null>(null);

/** Show floating toasts from anywhere under <ToastProvider>. */
export function useToast() {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside <ToastProvider>.');
  return api;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<ToastItem | null>(null);
  const [leaving, setLeaving] = useState(false);
  const pending = useRef<ToastItem | null>(null);
  const nextId = useRef(1);

  const show = useCallback((input: ToastOptions | string) => {
    const item: ToastItem = { ...(typeof input === 'string' ? { message: input } : input), id: nextId.current++ };
    setCurrent((cur) => {
      // One toast at a time: the visible one slides away, then the new one drops in.
      if (cur) { pending.current = item; setLeaving(true); return cur; }
      return item;
    });
  }, []);

  const onHidden = useCallback(() => {
    setLeaving(false);
    setCurrent(pending.current);
    pending.current = null;
  }, []);

  const api = useMemo<ToastApi>(() => ({
    show,
    success: (message) => show({ message, type: 'success' }),
    error: (message) => show({ message, type: 'error' }),
    hide: () => setLeaving(true),
  }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <View pointerEvents="box-none" style={styles.layer}>
        {current ? <Toast key={current.id} item={current} leaving={leaving} onHidden={onHidden} /> : null}
      </View>
    </ToastContext.Provider>
  );
}

const ICONS: Record<ToastType, { name: `${string}:${string}`; bg: string; fg: string }> = {
  success: { name: 'lucide:circle-check', bg: 'transparent', fg: '#4ADE80' },
  error: { name: 'lucide:circle-x', bg: 'transparent', fg: '#FF7A7A' },
  info: { name: 'lucide:info', bg: 'transparent', fg: '#FFFFFF' },
};

function Toast({ item, leaving, onHidden }: { item: ToastItem; leaving: boolean; onHidden: () => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const type = item.type ?? 'info';
  const duration = item.duration ?? (type === 'error' ? 4500 : 3500);

  const enter = useRef(new Animated.Value(0)).current; // 0 hidden above, 1 shown
  const dragX = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remaining = useRef(duration);
  const startedAt = useRef(0);
  const done = useRef(false);

  const finish = useCallback(() => {
    if (done.current) return;
    done.current = true;
    onHidden();
  }, [onHidden]);

  const exitUp = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    Animated.timing(enter, { duration: 280, easing: Easing.in(Easing.cubic), toValue: 0, useNativeDriver: true }).start(finish);
  }, [enter, finish]);

  const pause = useCallback(() => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    timer.current = null;
    remaining.current = Math.max(800, remaining.current - (Date.now() - startedAt.current));
  }, []);

  const resume = useCallback(() => {
    if (timer.current || done.current) return;
    startedAt.current = Date.now();
    timer.current = setTimeout(exitUp, remaining.current);
  }, [exitUp]);

  useEffect(() => {
    Animated.spring(enter, { damping: 18, mass: 0.8, stiffness: 220, toValue: 1, useNativeDriver: true }).start();
    resume();
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [enter, resume]);

  useEffect(() => { if (leaving) exitUp(); }, [exitUp, leaving]);

  // Horizontal swipe throws it sideways; an upward push sends it back up.
  const axis = useRef<'x' | 'y' | null>(null);
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 6 || g.dy < -6,
    onPanResponderGrant: () => { axis.current = null; pause(); },
    onPanResponderMove: (_, g) => {
      if (!axis.current) axis.current = Math.abs(g.dx) > Math.abs(g.dy) ? 'x' : 'y';
      if (axis.current === 'x') dragX.setValue(g.dx);
      else dragY.setValue(g.dy < 0 ? g.dy : g.dy * 0.2); // resist pulling down
    },
    onPanResponderRelease: (_, g) => {
      if (axis.current === 'x' && (Math.abs(g.dx) > 90 || Math.abs(g.vx) > 0.6)) {
        const dir = (g.dx || g.vx) > 0 ? 1 : -1;
        if (timer.current) clearTimeout(timer.current);
        Animated.timing(dragX, { duration: 200, easing: Easing.out(Easing.quad), toValue: dir * width, useNativeDriver: true }).start(finish);
      } else if (axis.current === 'y' && (g.dy < -24 || g.vy < -0.35)) {
        exitUp();
      } else {
        Animated.spring(dragX, { damping: 16, stiffness: 240, toValue: 0, useNativeDriver: true }).start();
        Animated.spring(dragY, { damping: 16, stiffness: 240, toValue: 0, useNativeDriver: true }).start();
        resume();
      }
    },
    onPanResponderTerminate: () => {
      Animated.spring(dragX, { toValue: 0, useNativeDriver: true }).start();
      Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
      resume();
    },
  }), [dragX, dragY, exitUp, finish, pause, resume, width]);

  const icon = ICONS[type];
  const swipeFade = dragX.interpolate({ inputRange: [-width * 0.6, 0, width * 0.6], outputRange: [0, 1, 0], extrapolate: 'clamp' });

  return (
    <Animated.View
      {...pan.panHandlers}
      style={[styles.wrap, { top: insets.top + 8 }, {
        opacity: Animated.multiply(Animated.multiply(enter, swipeFade), dragY.interpolate({ inputRange: [-120, 0], outputRange: [0.3, 1], extrapolate: 'clamp' })),
        transform: [
          // Leaving: drifts up, shrinks and fades; entering is the reverse.
          { translateY: Animated.add(enter.interpolate({ inputRange: [0, 1], outputRange: [-44, 0] }), dragY) },
          { translateX: dragX },
          { scale: Animated.add(enter.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] }), press.interpolate({ inputRange: [0, 1], outputRange: [0, -0.02] })) },
        ],
      }]}>
      <Pressable
        accessibilityLiveRegion="polite"
        accessibilityRole="alert"
        onPressIn={() => { pause(); Animated.timing(press, { duration: 120, toValue: 1, useNativeDriver: true }).start(); }}
        onPressOut={() => { resume(); Animated.timing(press, { duration: 160, toValue: 0, useNativeDriver: true }).start(); }}
        style={styles.card}>
        <View style={[styles.row, item.action && styles.rowFull]}>
          <View style={[styles.icon, { backgroundColor: icon.bg }]}>
            <IconifyIcon color={icon.fg} name={icon.name} size={18} />
          </View>
          <Text numberOfLines={3} style={styles.message}>{item.message}</Text>
        </View>
        {item.action ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => { item.action?.onPress(); exitUp(); }}
            style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}>
            <Text style={styles.actionText}>{item.action.label}</Text>
          </Pressable>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, zIndex: 9999, elevation: 9999 } as object,
  wrap: { alignItems: 'center', left: 0, paddingHorizontal: 16, position: 'absolute', right: 0 },
  card: {
    backgroundColor: 'rgba(23,24,28,0.92)', borderCurve: 'continuous', borderRadius: 14,
    gap: 10, maxWidth: 340, minWidth: 200, paddingHorizontal: 14, paddingVertical: 11,
    ...Platform.select({ web: { backdropFilter: 'blur(16px)', cursor: 'grab' }, default: {} }),
  } as object,
  row: { alignItems: 'center', flexDirection: 'row', gap: 10, minHeight: 22 },
  rowFull: { alignSelf: 'stretch' },
  icon: { alignItems: 'center', height: 22, justifyContent: 'center', width: 22 },
  message: { color: '#FFFFFF', flexShrink: 1, fontFamily: Fonts.sans, fontSize: 14.5, fontWeight: '500', letterSpacing: -0.15, lineHeight: 20 },
  action: { alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.1)', borderCurve: 'continuous', borderRadius: 10, height: 36, justifyContent: 'center' } as object,
  actionPressed: { backgroundColor: 'rgba(255,255,255,0.18)' },
  actionText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 14, fontWeight: '600', letterSpacing: -0.2 },
});
