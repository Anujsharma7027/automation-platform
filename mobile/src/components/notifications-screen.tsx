import { useRef } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurTargetView, BlurView } from 'expo-blur';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { EmptyState, historyStyles as hs } from '@/components/history-screen';
import { IconifyIcon } from '@/components/iconify-icon';
import { markAllRead, markRead, type Notice, useNotifications } from '@/components/notifications-store';
import { Fonts } from '@/constants/theme';

const INK = '#111111';
const SURFACE = '#F5F5F5';
const MUTED = '#8A8A8A';
const ACCENT = '#2F6BEA';
const NATIVE = Platform.OS !== 'web';
const TONES: Record<Notice['tone'], { bg: string; fg: string }> = {
  neutral: { bg: SURFACE, fg: '#3A3A3F' },
  success: { bg: 'rgba(31,138,91,0.1)', fg: '#1F8A5B' },
  danger: { bg: 'rgba(217,61,66,0.09)', fg: '#D93D42' },
  accent: { bg: '#EEF3FE', fg: ACCENT },
};
const GROUPS: Notice['group'][] = ['Today', 'Yesterday', 'Earlier'];

export function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const notices = useNotifications();
  const unread = notices.filter((n) => !n.read).length;
  const blurTarget = useRef<View>(null);
  const topPad = Math.max(insets.top, 16);
  const scrollY = useRef(new Animated.Value(0)).current;
  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: NATIVE });
  const barFade = scrollY.interpolate({ inputRange: [0, 24], outputRange: [0, 1], extrapolate: 'clamp' });
  const back = () => (router.canGoBack() ? router.back() : router.replace('/dashboard'));
  const open = (n: Notice) => { markRead(n.id); if (n.action) router.push(n.action.href); };

  return (
    <View style={hs.screen}>
      <BlurTargetView ref={blurTarget} style={hs.screen}>
        <Animated.ScrollView contentContainerStyle={[hs.content, { paddingBottom: Math.max(insets.bottom, 12) + 12, paddingTop: topPad + 56 }]}
          onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false}>
          {GROUPS.map((g) => {
            const list = notices.filter((n) => n.group === g);
            return list.length ? <View key={g}>
              <Text accessibilityRole="header" style={styles.group}>{g}</Text>
              {list.map((n) => <Row key={n.id} notice={n} onAction={() => open(n)} onPress={() => markRead(n.id)} />)}
            </View> : null;
          })}
          {notices.length ? null : <EmptyState icon="lucide:bell" text="Workflow results, team updates and alerts will show up here." title="You’re all caught up" />}
        </Animated.ScrollView>
      </BlurTargetView>

      <View pointerEvents="box-none" style={[hs.topBar, { height: topPad + 56 }]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: barFade }]}>
          <BlurView blurMethod={Platform.OS === 'android' ? 'dimezisBlurView' : undefined} blurTarget={Platform.OS === 'android' ? blurTarget : undefined}
            intensity={Platform.OS === 'ios' ? 30 : 24} style={StyleSheet.absoluteFill} tint="light" />
          <Svg height="100%" preserveAspectRatio="none" style={StyleSheet.absoluteFill} viewBox="0 0 1 1" width="100%">
            <Defs><LinearGradient id="notices-bar-fade" x1="0" x2="0" y1="0" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.94} /><Stop offset="0.75" stopColor="#FFFFFF" stopOpacity={0.8} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={0.35} />
            </LinearGradient></Defs>
            <Rect fill="url(#notices-bar-fade)" height={1} width={1} />
          </Svg>
        </Animated.View>
        <View pointerEvents="box-none" style={[hs.content, hs.header, { marginTop: topPad }]}>
          <Pressable accessibilityLabel="Back" accessibilityRole="button" hitSlop={8} onPress={back} style={({ pressed }) => [hs.circle, pressed && hs.pressed]}>
            <IconifyIcon color={INK} name="lucide:arrow-left" size={18} />
          </Pressable>
          <View pointerEvents="none" style={styles.center}>
            <Text accessibilityRole="header" style={styles.title}>Notifications</Text>
            <Text style={styles.sub}>{unread ? `${unread} unread` : 'All caught up'}</Text>
          </View>
          <Pressable accessibilityLabel="Mark all as read" accessibilityRole="button" accessibilityState={{ disabled: !unread }} disabled={!unread} hitSlop={8} onPress={markAllRead}
            style={({ pressed }) => [hs.circle, !unread && styles.off, pressed && hs.pressed]}>
            <IconifyIcon color={INK} name="lucide:check-check" size={18} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** Body text with key phrases set in semibold, like the reference. */
function Rich({ text, bold = [] }: { text: string; bold?: string[] }) {
  if (!bold.length) return <>{text}</>;
  const re = new RegExp(`(${bold.map((b) => b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  return <>{text.split(re).map((part, i) => (bold.includes(part) ? <Text key={i} style={styles.strong}>{part}</Text> : part))}</>;
}

function Row({ notice: n, onPress, onAction }: { notice: Notice; onPress: () => void; onAction: () => void }) {
  const tone = TONES[n.tone];
  return <Pressable accessibilityLabel={`${n.read ? '' : 'Unread, '}${n.title}. ${n.body}`} accessibilityRole="button" onPress={onPress}
    style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
    <View style={[styles.icon, { backgroundColor: tone.bg }]}>
      <IconifyIcon color={tone.fg} name={n.icon} size={19} />
      {n.read ? null : <View style={styles.dot} />}
    </View>
    <View style={styles.copy}>
      <View style={styles.titleRow}>
        <Text numberOfLines={1} style={[styles.rowTitle, n.read && styles.rowTitleRead]}>{n.title}</Text>
        {n.action ? <Pressable accessibilityRole="link" hitSlop={10} onPress={onAction} style={({ pressed }) => pressed && hs.pressed}>
          <Text style={styles.action}>{n.action.label}</Text>
        </Pressable> : null}
      </View>
      <Text style={styles.body}><Rich bold={n.bold} text={n.body} /></Text>
      <Text style={styles.time}>{n.time}</Text>
    </View>
  </Pressable>;
}

const t = { color: INK, fontFamily: Fonts.sans } as const;
const styles = StyleSheet.create({
  center: { alignItems: 'center', left: 60, position: 'absolute', right: 60 },
  title: { ...t, fontSize: 17, fontWeight: '700', letterSpacing: -0.4 },
  sub: { ...t, color: MUTED, fontSize: 11.5, fontWeight: '500', marginTop: 1 },
  off: { opacity: 0.35 },
  group: { ...t, fontSize: 15, fontWeight: '600', letterSpacing: -0.25, marginBottom: 4, marginTop: 18, paddingHorizontal: 2 },
  row: { borderRadius: 0, flexDirection: 'row', gap: 14, marginHorizontal: -10, paddingHorizontal: 10, paddingVertical: 12 },
  rowPressed: { backgroundColor: '#FAFAFA' },
  icon: { alignItems: 'center', borderRadius: 21, height: 42, justifyContent: 'center', width: 42 },
  dot: { backgroundColor: ACCENT, borderColor: '#FFFFFF', borderRadius: 6, borderWidth: 2, height: 12, position: 'absolute', right: -1, top: -1, width: 12 },
  copy: { flex: 1, minWidth: 0 },
  titleRow: { alignItems: 'center', flexDirection: 'row', gap: 12, justifyContent: 'space-between' },
  rowTitle: { ...t, flexShrink: 1, fontSize: 15.5, fontWeight: '600', letterSpacing: -0.25, lineHeight: 20 },
  rowTitleRead: { color: '#3A3A3F', fontWeight: '500' },
  action: { ...t, fontSize: 13.5, fontWeight: '700', letterSpacing: -0.2 },
  body: { ...t, color: '#7A7A80', fontSize: 13.5, lineHeight: 19.5, marginTop: 3 },
  strong: { color: '#3A3A3F', fontWeight: '600' },
  time: { ...t, color: '#A0A0A5', fontSize: 12, marginTop: 6 },
});
