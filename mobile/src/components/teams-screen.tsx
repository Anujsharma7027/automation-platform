import { useMemo, useRef, useState } from 'react';
import { Animated, Platform, Pressable, Share, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { BlurTargetView, BlurView } from 'expo-blur';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useAuth } from '@/auth/auth-context';
import { type Anchor, ConfirmDialog, ContextMenu, type MenuItem } from '@/components/folder-screen';
import { IconifyIcon } from '@/components/iconify-icon';
import { Fonts } from '@/constants/theme';

const INK = '#111111';
const SURFACE = '#F5F5F5';
const MUTED = '#8A8A8A';
const NATIVE = Platform.OS !== 'web';
const SELECTION = Platform.OS === 'android' ? 'rgba(47,107,234,0.26)' : INK;

export type Role = 'Owner' | 'Admin' | 'Member';
export type Team = {
  id: string; name: string; purpose: string; role: Role; color: string;
  photo: number; members: { initials: string; color: string; photo: number }[]; memberCount: number; workflows: number; live: number; folders: number; activity: string;
};

// Bundled sample headshots for the UI-only teams below.
export const PHOTOS = [
  require('@/assets/images/people/p00.jpg'), require('@/assets/images/people/p01.jpg'), require('@/assets/images/people/p02.jpg'), require('@/assets/images/people/p03.jpg'),
  require('@/assets/images/people/p04.jpg'), require('@/assets/images/people/p05.jpg'), require('@/assets/images/people/p06.jpg'), require('@/assets/images/people/p07.jpg'),
  require('@/assets/images/people/p08.jpg'), require('@/assets/images/people/p09.jpg'), require('@/assets/images/people/p10.jpg'), require('@/assets/images/people/p11.jpg'),
  require('@/assets/images/people/p12.jpg'), require('@/assets/images/people/p13.jpg'), require('@/assets/images/people/p14.jpg'), require('@/assets/images/people/p15.jpg'),
];

// UI-only sample teams until the Teams API is available.
export const TEAMS: Team[] = [
  { id: 'acme', photo: 3, name: 'Acme Inc.', purpose: 'Company workspace', role: 'Owner', color: '#1D1D1F', memberCount: 12, workflows: 24, live: 18, folders: 6, activity: 'Active 4 min ago',
    members: [{ initials: 'SK', color: '#2F54C8', photo: 0 }, { initials: 'DR', color: '#B8642A', photo: 5 }, { initials: 'PS', color: '#1F8A5B', photo: 9 }] },
  { id: 'growth', photo: 2, name: 'Growth', purpose: 'Marketing and lifecycle', role: 'Admin', color: '#2F54C8', memberCount: 5, workflows: 11, live: 8, folders: 3, activity: 'Active 1 hr ago',
    members: [{ initials: 'MA', color: '#7E57C2', photo: 6 }, { initials: 'JL', color: '#D16A5F', photo: 1 }, { initials: 'TK', color: '#2D8B8B', photo: 13 }] },
  { id: 'eng', photo: 10, name: 'Engineering', purpose: 'Deploys and alerts', role: 'Member', color: '#1F8A5B', memberCount: 8, workflows: 9, live: 9, folders: 2, activity: 'Active yesterday',
    members: [{ initials: 'AN', color: '#4E5BA6', photo: 7 }, { initials: 'RB', color: '#C17B2F', photo: 4 }, { initials: 'EV', color: '#5F6B73', photo: 11 }] },
  { id: 'side', photo: 12, name: 'Side Projects', purpose: 'Personal experiments', role: 'Owner', color: '#B8642A', memberCount: 3, workflows: 4, live: 1, folders: 1, activity: 'Active 5 days ago',
    members: [{ initials: 'LH', color: '#8E5BA8', photo: 8 }, { initials: 'OC', color: '#1F8A5B', photo: 14 }] },
];

export function TeamsScreen() {
  const insets = useSafeAreaInsets();
  const { height: screenH, width: screenW } = useWindowDimensions();
  const { user } = useAuth();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [teams, setTeams] = useState(TEAMS);
  const [search, setSearch] = useState('');
  const [focused, setFocused] = useState(false);
  const [menu, setMenu] = useState<{ items: MenuItem[]; anchor: Anchor } | null>(null);
  const [leaving, setLeaving] = useState<Team | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const searchRef = useRef<TextInput>(null);
  const blurTarget = useRef<View>(null);
  const topPad = Math.max(insets.top, 16);
  const scrollY = useRef(new Animated.Value(0)).current;
  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: NATIVE });
  const bigFade = scrollY.interpolate({ inputRange: [0, 34], outputRange: [1, 0], extrapolate: 'clamp' });
  const barFade = scrollY.interpolate({ inputRange: [22, 52], outputRange: [0, 1], extrapolate: 'clamp' });
  const barTitleY = scrollY.interpolate({ inputRange: [22, 52], outputRange: [6, 0], extrapolate: 'clamp' });
  const initials = user?.name?.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase() || 'U';
  const q = search.trim().toLowerCase();
  const shown = useMemo(() => teams.filter((t) => !q || `${t.name} ${t.purpose} ${t.role}`.toLowerCase().includes(q)), [teams, q]);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/dashboard'));
  const notify = (message: string) => { setToast(message); setTimeout(() => setToast(null), 2200); };
  const anchorFor = (x: number, y: number, w: number, h: number): Anchor => {
    const right = Math.max(16, screenW - (x + w));
    return y + h + 300 > screenH ? { bottom: screenH - y + 6, right } : { top: y + h + 6, right };
  };
  const openMenu = (team: Team, anchor: Anchor) => {
    const manager = team.role !== 'Member';
    const items: MenuItem[] = [
      { label: 'Open shared workflows', icon: 'lucide:workflow', onPress: () => router.push('/workflows') },
      ...(manager ? [{ label: 'Invite members', icon: 'lucide:user-plus' as const, onPress: () => notify('Invites are on the way') }] : []),
      { label: 'Copy invite link', icon: 'lucide:link', onPress: () => { void Share.share({ message: `Join ${team.name} on Taskvyn` }).catch(() => undefined); } },
      ...(manager ? [{ label: 'Manage members', icon: 'lucide:users-round' as const, onPress: () => notify('Member management is on the way') }] : []),
      { label: team.role === 'Owner' ? 'Team settings' : 'Notification settings', icon: 'lucide:settings-2', onPress: () => router.push('/settings') },
      ...(team.role !== 'Owner' ? [{ label: 'Leave team', icon: 'lucide:log-out' as const, destructive: true, divider: true, onPress: () => setLeaving(team) }] : []),
    ];
    setMenu({ anchor, items });
  };

  return (
    <View style={styles.screen}>
      <BlurTargetView ref={blurTarget} style={styles.screen}>
        <Animated.ScrollView contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 24, paddingTop: topPad }}
          keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false}>
          <View style={styles.content}>
            <View style={styles.header}>
              <Animated.View style={[styles.titleRow, { opacity: bigFade }]}>
                <Pressable accessibilityLabel="Back" accessibilityRole="button" hitSlop={10} onPress={back} style={({ pressed }) => [styles.back, pressed && styles.backPressed]}>
                  <IconifyIcon color={INK} name="lucide:arrow-left" size={18} />
                </Pressable>
                <Text accessibilityRole="header" style={styles.title}>Teams</Text>
              </Animated.View>
            </View>

            <Pressable onPress={() => searchRef.current?.focus()} style={[styles.search, focused && styles.searchFocused]}>
              <IconifyIcon color={focused ? INK : '#9A9A9A'} name="lucide:search" size={18} />
              <TextInput accessibilityLabel="Search teams" autoCorrect={false} cursorColor={INK} onBlur={() => setFocused(false)} onChangeText={setSearch}
                onFocus={() => setFocused(true)} placeholder="Search teams" placeholderTextColor="#9A9A9A" ref={searchRef} returnKeyType="search"
                selectionColor={SELECTION} style={styles.searchInput} value={search} />
              {search ? <Pressable accessibilityLabel="Clear search" hitSlop={10} onPress={() => setSearch('')} style={styles.searchClear}>
                <IconifyIcon color="#FFFFFF" name="lucide:x" size={11} />
              </Pressable> : null}
            </Pressable>

            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>Your teams</Text>
            </View>

            {shown.length ? <View style={styles.list}>
              {shown.map((team) => <TeamCard key={team.id} onMore={(x, y, w, h) => openMenu(team, anchorFor(x, y, w, h))} team={team} />)}
            </View> : <View style={styles.empty}>
              <View style={styles.emptyIcon}><IconifyIcon color={INK} name="lucide:search-x" size={22} /></View>
              <Text style={styles.emptyTitle}>No teams match</Text>
              <Text style={styles.emptyText}>Try a team name, purpose or role.</Text>
            </View>}
          </View>
        </Animated.ScrollView>
      </BlurTargetView>

      <View pointerEvents="box-none" style={[styles.topBar, { height: topPad + 54 }]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: barFade }]}>
          <BlurView blurMethod={Platform.OS === 'android' ? 'dimezisBlurView' : undefined} blurTarget={Platform.OS === 'android' ? blurTarget : undefined}
            intensity={Platform.OS === 'ios' ? 30 : 24} style={StyleSheet.absoluteFill} tint="light" />
          <Svg height="100%" preserveAspectRatio="none" style={StyleSheet.absoluteFill} viewBox="0 0 1 1" width="100%">
            <Defs><LinearGradient id="teams-bar-fade" x1="0" x2="0" y1="0" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.94} /><Stop offset="0.75" stopColor="#FFFFFF" stopOpacity={0.8} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={0.35} />
            </LinearGradient></Defs>
            <Rect fill="url(#teams-bar-fade)" height={1} width={1} />
          </Svg>
        </Animated.View>
        <View pointerEvents="box-none" style={[styles.content, styles.header, { marginTop: topPad }]}>
          <Animated.View pointerEvents="box-none" style={[styles.barTitleWrap, { opacity: barFade, transform: [{ translateY: barTitleY }] }]}>
            <Pressable accessibilityLabel="Back" hitSlop={8} onPress={back} style={({ pressed }) => [styles.barBack, pressed && styles.backPressed]}><IconifyIcon color={INK} name="lucide:arrow-left" size={17} /></Pressable>
            <Text pointerEvents="none" style={[styles.barTitle, { flex: 1 }]}>Teams</Text>
          </Animated.View>
          <View style={styles.headerActions}>
            <Pressable accessibilityLabel="Create team" accessibilityRole="button" onPress={() => notify('Team creation is on the way')} style={({ pressed }) => [styles.circle, pressed && styles.pressed]}>
              <IconifyIcon color={INK} name="lucide:plus" size={18} />
            </Pressable>
            <Pressable accessibilityLabel="Open settings" accessibilityRole="button" onPress={() => router.push('/settings')} style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}>
              {user?.avatarUrl && !avatarFailed
                ? <Image contentFit="cover" onError={() => setAvatarFailed(true)} source={{ uri: user.avatarUrl }} style={styles.avatar} />
                : <View style={styles.avatarFallback}><Text style={styles.avatarText}>{initials}</Text></View>}
            </Pressable>
          </View>
        </View>
      </View>

      {toast ? <View pointerEvents="none" style={[styles.toast, { bottom: Math.max(insets.bottom, 16) + 12 }]}>
        <IconifyIcon color="#FFFFFF" name="lucide:circle-check" size={16} /><Text style={styles.toastText}>{toast}</Text>
      </View> : null}
      {menu ? <ContextMenu anchor={menu.anchor} items={menu.items} onClose={() => setMenu(null)} /> : null}
      {leaving ? <ConfirmDialog action="Leave" message={`You’ll lose access to ${leaving.name}’s shared folders and workflows.`} onClose={() => setLeaving(null)}
        onConfirm={() => { setTeams((prev) => prev.filter((t) => t.id !== leaving.id)); notify(`Left ${leaving.name}`); }} title={`Leave ${leaving.name}?`} /> : null}
    </View>
  );
}

function TeamCard({ team, onMore }: { team: Team; onMore: (x: number, y: number, w: number, h: number) => void }) {
  const more = useRef<View>(null);
  const extra = team.memberCount - team.members.length;
  return (
    <Pressable accessibilityHint="Opens team" accessibilityLabel={`${team.name}, ${team.memberCount} members, ${team.role}`} accessibilityRole="button"
      onPress={() => router.push({ pathname: '/team/[id]', params: { id: team.id } })} style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
      <CardGlass id={team.id} />
      <View style={styles.cardTop}>
        <Image accessibilityLabel={`${team.name} photo`} contentFit="cover" source={PHOTOS[team.photo]} style={styles.teamMark} transition={150} />
        <View style={styles.cardCopy}>
          <Text numberOfLines={1} style={styles.cardName}>{team.name}</Text>
          <Text numberOfLines={1} style={styles.cardSub}>{team.purpose}</Text>
        </View>
        <Pressable accessibilityLabel={`More actions for ${team.name}`} hitSlop={8} onPress={() => more.current?.measureInWindow((x, y, w, h) => onMore(x, y, w, h))}
          ref={more} style={({ pressed }) => [styles.more, pressed && styles.morePressed]}>
          <IconifyIcon color="#6E6E73" name="lucide:ellipsis" size={18} />
        </Pressable>
      </View>

      <View style={styles.stats}>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>Members</Text>
          <View style={styles.people}>
            {team.members.map((m, i) => <Image contentFit="cover" key={m.initials} source={PHOTOS[m.photo]} style={[styles.person, { backgroundColor: m.color }, i > 0 && { marginLeft: -7 }]} />)}
            {extra > 0 ? <View style={[styles.person, styles.personMore]}><Text style={styles.personMoreText}>+{extra}</Text></View> : null}
          </View>
        </View>
        <View style={styles.stat}><Text style={styles.statLabel}>Workflows</Text><View style={styles.valueRow}><Text style={styles.statValue}>{team.workflows}</Text><View style={styles.livePill}><View style={styles.liveDot} /><Text style={styles.liveText}>{team.live} live</Text></View></View></View>
        <View style={styles.statSmall}><Text style={styles.statLabel}>Folders</Text><Text style={styles.statValue}>{team.folders}</Text></View>
      </View>

      <View style={styles.cardFoot}>
        <View style={styles.footLeft}><IconifyIcon color={MUTED} name="lucide:clock-3" size={13} /><Text style={styles.footText}>{team.activity}</Text></View>
        <View style={[styles.role, team.role === 'Owner' && styles.roleOwner]}><Text style={[styles.roleText, team.role === 'Owner' && { color: '#FFFFFF' }]}>{team.role}</Text></View>
      </View>
    </Pressable>
  );
}

/** Frosted grey glass, matching the Workflows folder fronts, with a soft top-left sheen. */
function CardGlass({ id }: { id: string }) {
  return <Svg pointerEvents="none" preserveAspectRatio="none" style={StyleSheet.absoluteFill} viewBox="0 0 1 1">
    <Defs>
      <LinearGradient id={`team-glass-${id}`} x1="0" x2="0" y1="0" y2="1">
        <Stop offset="0" stopColor="#F7F7F9" stopOpacity={0.85} />
        <Stop offset="1" stopColor="#EFEFF2" stopOpacity={0.96} />
      </LinearGradient>
      <LinearGradient id={`team-sheen-${id}`} x1="0" x2="1" y1="0" y2="1">
        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.8} />
        <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0} />
      </LinearGradient>
    </Defs>
    <Rect fill={`url(#team-glass-${id})`} height={1} width={1} />
    <Rect fill={`url(#team-sheen-${id})`} height={1} width={1} />
  </Svg>;
}

const t = { color: INK, fontFamily: Fonts.sans } as const;
const styles = StyleSheet.create({
  screen: { backgroundColor: '#FFFFFF', flex: 1 },
  content: { alignSelf: 'center', maxWidth: 1244, paddingHorizontal: 16, width: '100%' },
  header: { alignItems: 'center', flexDirection: 'row', height: 56, justifyContent: 'space-between' },
  titleRow: { alignItems: 'center', flex: 1, flexDirection: 'row', marginRight: 100 },
  back: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', borderRadius: 17, borderWidth: 1, height: 34, justifyContent: 'center', marginRight: 10, paddingRight: 1, width: 34 },
  backPressed: { backgroundColor: SURFACE },
  title: { ...t, fontSize: 32, fontWeight: '800', letterSpacing: -1.2 },
  topBar: { left: 0, position: 'absolute', right: 0, top: 0 },
  barTitleWrap: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: 4, marginRight: 12 },
  barBack: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', borderRadius: 17, borderWidth: 1, height: 34, justifyContent: 'center', marginRight: 6, paddingRight: 1, width: 34 },
  barTitle: { ...t, fontSize: 16, fontWeight: '700', letterSpacing: -0.3 },
  headerActions: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  circle: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', borderRadius: 17, borderWidth: 1, height: 34, justifyContent: 'center', width: 34 },
  avatar: { borderRadius: 17, height: 34, overflow: 'hidden', width: 34 },
  avatarFallback: { alignItems: 'center', backgroundColor: '#1D1D1F', borderRadius: 17, height: 34, justifyContent: 'center', width: 34 },
  avatarText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 12, fontWeight: '700' },
  pressed: { opacity: 0.6 },
  search: { alignItems: 'center', backgroundColor: SURFACE, borderColor: 'transparent', borderRadius: 24, borderWidth: 1.5, flexDirection: 'row', gap: 10, height: 48, marginTop: 12, paddingLeft: 16, paddingRight: 12 },
  searchFocused: { backgroundColor: '#FFFFFF', borderColor: '#E2E2E6' },
  searchInput: { ...t, flex: 1, fontSize: 15.5, height: '100%', letterSpacing: -0.1, outlineStyle: 'none' } as object,
  searchClear: { alignItems: 'center', backgroundColor: '#B8B8B8', borderRadius: 9, height: 18, justifyContent: 'center', width: 18 },
  sectionHead: { alignItems: 'baseline', flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10, marginTop: 22, paddingHorizontal: 2 },
  sectionTitle: { ...t, fontSize: 17, fontWeight: '600', letterSpacing: -0.3 },
  list: { gap: 12 },
  card: { backgroundColor: '#F3F3F6', borderCurve: 'continuous', borderRadius: 26, overflow: 'hidden', paddingBottom: 13, paddingHorizontal: 16, paddingTop: 16 } as object,
  cardPressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  cardTop: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  teamMark: { alignItems: 'center', borderCurve: 'continuous', borderRadius: 23, height: 46, justifyContent: 'center', overflow: 'hidden', width: 46 } as object,
  teamMarkText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 14, fontWeight: '700', letterSpacing: -0.2 },
  cardCopy: { flex: 1, minWidth: 0 },
  cardName: { ...t, fontSize: 16, fontWeight: '650' as '600', letterSpacing: -0.3 },
  cardSub: { ...t, color: MUTED, fontSize: 13, marginTop: 3 },
  more: { alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.9)', borderRadius: 16, height: 32, justifyContent: 'center', width: 32 },
  morePressed: { backgroundColor: '#E9E9EC' },
  stats: { flexDirection: 'row', gap: 12, marginTop: 18 },
  stat: { flex: 1.15 },
  statSmall: { flex: 0.7 },
  statLabel: { ...t, color: MUTED, fontSize: 12, marginBottom: 7 },
  statValue: { ...t, fontSize: 16, fontWeight: '650' as '600', letterSpacing: -0.3, lineHeight: 26 },
  valueRow: { alignItems: 'center', flexDirection: 'row', gap: 7 },
  livePill: { alignItems: 'center', backgroundColor: 'rgba(56,168,103,0.12)', borderRadius: 10, flexDirection: 'row', gap: 4, paddingHorizontal: 7, paddingVertical: 3 },
  liveDot: { backgroundColor: '#38A867', borderRadius: 3, height: 6, width: 6 },
  liveText: { color: '#2F8F57', fontFamily: Fonts.sans, fontSize: 11, fontWeight: '600' },
  people: { alignItems: 'center', flexDirection: 'row' },
  person: { alignItems: 'center', borderColor: '#F2F2F5', borderRadius: 13, borderWidth: 2, height: 26, justifyContent: 'center', overflow: 'hidden', width: 26 },
  personText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 8, fontWeight: '700' },
  personMore: { backgroundColor: 'rgba(255,255,255,0.9)', marginLeft: -7, width: 32 },
  personMoreText: { ...t, fontSize: 9.5, fontWeight: '700' },
  cardFoot: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 },
  footLeft: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  footText: { ...t, color: MUTED, fontSize: 12.5 },
  role: { backgroundColor: 'rgba(255,255,255,0.9)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  roleOwner: { backgroundColor: INK },
  roleText: { ...t, fontSize: 11.5, fontWeight: '600' },
  toast: { alignItems: 'center', alignSelf: 'center', backgroundColor: '#1D1D1F', borderRadius: 20, boxShadow: '0 8px 24px rgba(16,17,20,0.18)', flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 11, position: 'absolute' } as object,
  toastText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 13.5, fontWeight: '500' },
  empty: { alignItems: 'center', paddingHorizontal: 24, paddingVertical: 56 },
  emptyIcon: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 28, height: 56, justifyContent: 'center', marginBottom: 14, width: 56 },
  emptyTitle: { ...t, fontSize: 17, fontWeight: '600' },
  emptyText: { ...t, color: MUTED, fontSize: 14, lineHeight: 20, marginTop: 4, textAlign: 'center' },
});
