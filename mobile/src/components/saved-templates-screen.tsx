import { useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { BlurTargetView, BlurView } from 'expo-blur';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useAuth } from '@/auth/auth-context';
import { ContextMenu, type Icon } from '@/components/folder-screen';
import { EmptyState, historyStyles as hs } from '@/components/history-screen';
import { IconifyIcon } from '@/components/iconify-icon';
import { useSavedTemplates } from '@/components/saved-templates-store';
import { TemplateCard } from '@/components/template-card';

const INK = '#111111';
type SavedView = 'Recently saved' | 'Most used' | 'A to Z' | 'Uses AI' | 'Quick setup';
const VIEWS: [SavedView, Icon][] = [
  ['Recently saved', 'lucide:clock'], ['Most used', 'lucide:trending-up'], ['A to Z', 'lucide:arrow-down-a-z'],
  ['Uses AI', 'lucide:sparkles'], ['Quick setup', 'lucide:timer'],
];
const NATIVE = Platform.OS !== 'web';
const SELECTION = Platform.OS === 'android' ? 'rgba(47,107,234,0.26)' : INK;

export function SavedTemplatesScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { width } = useWindowDimensions();
  const saved = useSavedTemplates();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const initials = user?.name?.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase() || 'U';
  const [search, setSearch] = useState('');
  const [focused, setFocused] = useState(false);
  const [view, setView] = useState<SavedView>('Recently saved');
  const [menu, setMenu] = useState(false);
  const searchRef = useRef<TextInput>(null);
  const blurTarget = useRef<View>(null);
  const topPad = Math.max(insets.top, 16);
  const scrollY = useRef(new Animated.Value(0)).current;
  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: NATIVE });
  const bigFade = scrollY.interpolate({ inputRange: [0, 34], outputRange: [1, 0], extrapolate: 'clamp' });
  const barFade = scrollY.interpolate({ inputRange: [22, 52], outputRange: [0, 1], extrapolate: 'clamp' });
  const barTitleY = scrollY.interpolate({ inputRange: [22, 52], outputRange: [6, 0], extrapolate: 'clamp' });
  const cardWidth = Math.min(width, 1244) - 32;

  const q = search.trim().toLowerCase();
  const matches = saved.filter((t) => !q || `${t.title} ${t.description}`.toLowerCase().includes(q))
    .filter((t) => (view === 'Uses AI' ? t.icons.includes('logos:openai-icon') : view === 'Quick setup' ? new Set(t.icons).size <= 2 : true));
  const shown = view === 'Most used' ? [...matches].sort((a, b) => Number(b.used) - Number(a.used))
    : view === 'A to Z' ? [...matches].sort((a, b) => a.title.localeCompare(b.title)) : matches;
  const count = `${saved.length} ${saved.length === 1 ? 'template' : 'templates'}`;

  return (
    <View style={hs.screen}>
      <BlurTargetView ref={blurTarget} style={hs.screen}>
        <Animated.ScrollView contentContainerStyle={[hs.content, { paddingBottom: Math.max(insets.bottom, 12) + 16, paddingTop: topPad }]}
          keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false}>
          <View style={hs.header}>
            <Animated.Text accessibilityRole="header" numberOfLines={1} style={[hs.title, { opacity: bigFade }]}>Saved</Animated.Text>
          </View>

          <Pressable onPress={() => searchRef.current?.focus()} style={[hs.search, focused && hs.searchFocused]}>
            <IconifyIcon color={focused ? INK : '#9A9A9A'} name="lucide:search" size={18} />
            <TextInput accessibilityLabel="Search saved templates" autoCorrect={false} cursorColor={INK} onBlur={() => setFocused(false)} onChangeText={setSearch}
              onFocus={() => setFocused(true)} placeholder="Search saved templates" placeholderTextColor="#9A9A9A" ref={searchRef} returnKeyType="search"
              selectionColor={SELECTION} style={hs.searchInput} value={search} />
            {search ? <Pressable accessibilityLabel="Clear search" hitSlop={10} onPress={() => setSearch('')} style={hs.searchClear}>
              <IconifyIcon color="#FFFFFF" name="lucide:x" size={11} />
            </Pressable> : null}
          </Pressable>

          {shown.length ? <>
            <View style={hs.sectionHead}>
              <Text style={hs.sectionTitle}>{q ? 'Results' : view === 'Recently saved' ? 'Your templates' : view}</Text>
              <Text style={hs.sectionCount}>{shown.length}</Text>
            </View>
            <View style={styles.list}>
              {shown.map((card) => <TemplateCard card={card} key={card.id} width={cardWidth} />)}
            </View>
          </> : saved.length
            ? <EmptyState action="Clear filters" icon="lucide:search-x" onAction={() => { setSearch(''); setView('Recently saved'); }} text="No saved templates match. Try another word or filter." title="No matches" />
            : <EmptyState action="Browse templates" icon="lucide:bookmark" onAction={() => router.push('/explore')} text="Tap the bookmark on any template to keep it here for later." title="Nothing saved yet" />}
        </Animated.ScrollView>
      </BlurTargetView>

      <View pointerEvents="box-none" style={[hs.topBar, { height: topPad + 54 }]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: barFade }]}>
          <BlurView blurMethod={Platform.OS === 'android' ? 'dimezisBlurView' : undefined} blurTarget={Platform.OS === 'android' ? blurTarget : undefined}
            intensity={Platform.OS === 'ios' ? 30 : 24} style={StyleSheet.absoluteFill} tint="light" />
          <Svg height="100%" preserveAspectRatio="none" style={StyleSheet.absoluteFill} viewBox="0 0 1 1" width="100%">
            <Defs><LinearGradient id="saved-bar-fade" x1="0" x2="0" y1="0" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.94} /><Stop offset="0.75" stopColor="#FFFFFF" stopOpacity={0.8} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={0.35} />
            </LinearGradient></Defs>
            <Rect fill="url(#saved-bar-fade)" height={1} width={1} />
          </Svg>
        </Animated.View>
        <View pointerEvents="box-none" style={[hs.content, hs.header, { marginTop: topPad }]}>
          <Animated.View pointerEvents="none" style={{ flex: 1, marginRight: 12, opacity: barFade, transform: [{ translateY: barTitleY }] }}>
            <Text numberOfLines={1} style={hs.barTitle}>Saved</Text>
            <Text numberOfLines={1} style={hs.barSub}>{count}</Text>
          </Animated.View>
          <View style={hs.headerActions}>
            <Pressable accessibilityLabel={view === 'Recently saved' ? 'Filter' : `Filter, ${view}`} accessibilityRole="button" onPress={() => setMenu(true)}
              style={({ pressed }) => [hs.circle, view !== 'Recently saved' && hs.circleOn, pressed && hs.pressed]}>
              <IconifyIcon color={INK} name="lucide:list-filter" size={18} />
              {view !== 'Recently saved' ? <View pointerEvents="none" style={hs.filterDot} /> : null}
            </Pressable>
            <Pressable accessibilityLabel="Open settings" accessibilityRole="button" onPress={() => router.push('/settings')} style={({ pressed }) => [hs.avatar, pressed && hs.pressed]}>
              {user?.avatarUrl && !avatarFailed
                ? <Image contentFit="cover" onError={() => setAvatarFailed(true)} source={{ uri: user.avatarUrl }} style={hs.avatar} />
                : <View style={hs.avatarFallback}><Text style={hs.avatarText}>{initials}</Text></View>}
            </Pressable>
          </View>
        </View>
      </View>
      {menu ? <ContextMenu anchor={{ right: 60, top: topPad + 50 }} checked={view} items={VIEWS.map(([label, icon], i) => ({ label, icon, divider: i === 3, onPress: () => setView(label) }))}
        onClose={() => setMenu(false)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
});
