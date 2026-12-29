import { type ReactNode, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { BlurTargetView, BlurView } from 'expo-blur';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useAuth } from '@/auth/auth-context';
import { type Anchor, ConfirmDialog, ContextMenu, type Icon, type MenuItem } from '@/components/folder-screen';
import { EmptyState, historyStyles as hs, Sheet, SheetHeader } from '@/components/history-screen';
import { IconifyIcon } from '@/components/iconify-icon';
import { useToast } from '@/components/toast';
import { PHOTOS, TEAMS } from '@/components/teams-screen';
import { Fonts } from '@/constants/theme';

const INK = '#111111';
const SURFACE = '#F5F5F5';
const MUTED = '#8A8A8A';
const GREEN = '#1F8A5B';
const RED = '#D93D42';
const NATIVE = Platform.OS !== 'web';
const SELECTION = Platform.OS === 'android' ? 'rgba(47,107,234,0.26)' : INK;

type Person = { id: string; name: string; email: string; photo: number; you?: boolean };
type Flow = { name: string; icons: Icon[] };
type LinkedApp = {
  id: string; app: string; icon: Icon; email: string; owner: Person; shared: boolean; members: Person[];
  status: 'Connected' | 'Expired'; workflows: Flow[]; connected: string;
};
type Filter = 'All' | 'Connected' | 'Expired' | 'Private';
type Page = 'main' | 'workflows' | 'members' | 'add';

const person = (id: string, name: string, photo: number): Person => ({ id, name, email: `${id}@acme.com`, photo });
const YOU: Person = { id: 'you', name: 'You', email: 'you@acme.com', photo: 0, you: true };
const SARAH = person('sarah', 'Sarah Kim', 1), DANIEL = person('daniel', 'Daniel Reyes', 2), PRIYA = person('priya', 'Priya Shah', 3);
const KABIR = person('kabir', 'Kabir Sethi', 4), NOOR = person('noor', 'Noor Malhotra', 5), ARJUN = person('arjun', 'Arjun Rao', 6);
const TEAM_PEOPLE = [YOU, SARAH, DANIEL, PRIYA, KABIR, NOOR, ARJUN];
const GMAIL: Icon = 'logos:google-gmail', SLACK: Icon = 'logos:slack-icon', SHEETS: Icon = 'thesvg-color:google-sheets-2026', NOTION: Icon = 'logos:notion-icon';

// UI-only sample data until the linked apps API is available.
const SAMPLE: LinkedApp[] = [
  { id: 'gmail-ops', app: 'Gmail', icon: GMAIL, email: 'ops@acme.com', owner: SARAH, shared: true, members: [YOU, DANIEL, PRIYA, KABIR, NOOR], status: 'Connected', connected: 'Mar 12, 2026',
    workflows: [{ name: 'Lead follow-up', icons: [GMAIL, SHEETS] }, { name: 'Invoice reminders', icons: [SHEETS, GMAIL] }, { name: 'Weekly digest', icons: [GMAIL, SLACK] }] },
  { id: 'slack-acme', app: 'Slack', icon: SLACK, email: 'workspace@acme.com', owner: DANIEL, shared: true, members: [YOU, SARAH, PRIYA], status: 'Connected', connected: 'Feb 28, 2026',
    workflows: [{ name: 'New deal alerts', icons: ['logos:hubspot', SLACK] }, { name: 'Standup summary', icons: [SLACK, NOTION] }] },
  { id: 'sheets-finance', app: 'Google Sheets', icon: SHEETS, email: 'finance@acme.com', owner: PRIYA, shared: true, members: [SARAH, DANIEL], status: 'Expired', connected: 'Jan 04, 2026',
    workflows: [{ name: 'Invoice reminders', icons: [SHEETS, GMAIL] }] },
  { id: 'calendar-you', app: 'Google Calendar', icon: 'logos:google-calendar', email: 'you@acme.com', owner: YOU, shared: false, members: [], status: 'Connected', connected: 'Apr 02, 2026',
    workflows: [{ name: 'Meeting prep notes', icons: ['logos:google-calendar', NOTION] }] },
  { id: 'drive-design', app: 'Google Drive', icon: 'thesvg-color:google-drive-2026', email: 'design@acme.com', owner: KABIR, shared: true, members: [YOU, NOOR], status: 'Connected', connected: 'Mar 30, 2026', workflows: [] },
  { id: 'notion-wiki', app: 'Notion', icon: NOTION, email: 'wiki@acme.com', owner: NOOR, shared: true, members: [YOU, SARAH, KABIR], status: 'Expired', connected: 'Dec 18, 2025',
    workflows: [{ name: 'Support handbook sync', icons: [NOTION, SLACK] }, { name: 'Release notes', icons: ['logos:github-icon', NOTION] }] },
  { id: 'hubspot-sales', app: 'HubSpot', icon: 'logos:hubspot', email: 'sales@acme.com', owner: DANIEL, shared: true, members: [YOU, SARAH, ARJUN, PRIYA], status: 'Connected', connected: 'Apr 08, 2026',
    workflows: [{ name: 'New deal alerts', icons: ['logos:hubspot', SLACK] }, { name: 'Lead scoring', icons: ['logos:hubspot', 'logos:openai-icon'] }, { name: 'Deal won email', icons: ['logos:hubspot', GMAIL] }, { name: 'CRM to Sheets', icons: ['logos:hubspot', SHEETS] }] },
  { id: 'github-eng', app: 'GitHub', icon: 'logos:github-icon', email: 'eng@acme.com', owner: ARJUN, shared: true, members: [YOU, KABIR], status: 'Connected', connected: 'Mar 21, 2026',
    workflows: [{ name: 'Release notes', icons: ['logos:github-icon', NOTION] }, { name: 'PR digest', icons: ['logos:github-icon', SLACK] }] },
  { id: 'stripe-billing', app: 'Stripe', icon: 'logos:stripe', email: 'billing@acme.com', owner: PRIYA, shared: false, members: [], status: 'Connected', connected: 'Feb 11, 2026',
    workflows: [{ name: 'Failed payment alerts', icons: ['logos:stripe', SLACK] }] },
  { id: 'trello-marketing', app: 'Trello', icon: 'logos:trello', email: 'marketing@acme.com', owner: SARAH, shared: true, members: [DANIEL, NOOR, ARJUN], status: 'Expired', connected: 'Nov 29, 2025',
    workflows: [{ name: 'Content calendar', icons: ['logos:trello', 'logos:google-calendar'] }] },
  { id: 'airtable-ops', app: 'Airtable', icon: 'logos:airtable', email: 'ops@acme.com', owner: YOU, shared: true, members: [SARAH, PRIYA, NOOR, KABIR, DANIEL, ARJUN], status: 'Connected', connected: 'Apr 10, 2026',
    workflows: [{ name: 'Vendor tracker', icons: ['logos:airtable', GMAIL] }, { name: 'Hiring pipeline', icons: ['logos:airtable', SLACK] }] },
  { id: 'zoom-cs', app: 'Zoom', icon: 'logos:zoom-icon', email: 'success@acme.com', owner: NOOR, shared: true, members: [YOU], status: 'Connected', connected: 'Mar 03, 2026', workflows: [] },
  { id: 'mailchimp-news', app: 'Mailchimp', icon: 'logos:mailchimp-freddie', email: 'news@acme.com', owner: KABIR, shared: false, members: [], status: 'Expired', connected: 'Oct 14, 2025',
    workflows: [{ name: 'Newsletter signups', icons: ['logos:mailchimp-freddie', SHEETS] }] },
  { id: 'gmail-support', app: 'Gmail', icon: GMAIL, email: 'support@acme.com', owner: NOOR, shared: true, members: [YOU, SARAH, ARJUN], status: 'Connected', connected: 'Apr 01, 2026',
    workflows: [{ name: 'Ticket auto-reply', icons: [GMAIL, NOTION] }, { name: 'Escalation alerts', icons: [GMAIL, SLACK] }] },
];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const FILTERS: Filter[] = ['All', 'Connected', 'Expired', 'Private'];

export function LinkedAppsScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const toast = useToast();
  const { height: winH, width: winW } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const team = useMemo(() => TEAMS.find((t) => t.id === id) ?? TEAMS[0], [id]);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const initials = user?.name?.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase() || 'U';
  const [apps, setApps] = useState(SAMPLE);
  const [search, setSearch] = useState('');
  const [focused, setFocused] = useState(false);
  const [filter, setFilter] = useState<Filter>('All');
  const [open, setOpen] = useState<{ id: string; page: Page } | null>(null);
  const [menu, setMenu] = useState<{ items: MenuItem[]; anchor: Anchor; checked?: string } | null>(null);
  const [disconnecting, setDisconnecting] = useState<LinkedApp | null>(null);
  const searchRef = useRef<TextInput>(null);
  const blurTarget = useRef<View>(null);
  const topPad = Math.max(insets.top, 16);
  const scrollY = useRef(new Animated.Value(0)).current;
  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: NATIVE });
  const bigFade = scrollY.interpolate({ inputRange: [0, 34], outputRange: [1, 0], extrapolate: 'clamp' });
  const barFade = scrollY.interpolate({ inputRange: [22, 52], outputRange: [0, 1], extrapolate: 'clamp' });
  const barTitleY = scrollY.interpolate({ inputRange: [22, 52], outputRange: [6, 0], extrapolate: 'clamp' });

  const q = search.trim().toLowerCase();
  const shown = apps.filter((a) => (!q || `${a.app} ${a.email} ${a.owner.name}`.toLowerCase().includes(q))
    && (filter === 'All' || (filter === 'Private' ? !a.shared : a.status === filter)));
  const sections = [
    { title: 'Needs attention', data: shown.filter((a) => a.status === 'Expired') },
    { title: 'Connected', data: shown.filter((a) => a.status === 'Connected') },
  ].filter((s) => s.data.length);
  const current = open ? apps.find((a) => a.id === open.id) ?? null : null;
  const expiredCount = apps.filter((a) => a.status === 'Expired').length;

  const update = (a: LinkedApp, patch: Partial<LinkedApp>) => setApps((prev) => prev.map((p) => (p.id === a.id ? { ...p, ...patch } : p)));
  const canManage = (a: LinkedApp) => Boolean(a.owner.you) || team.role !== 'Member';
  const anchorAt = (x: number, y: number, w: number, h: number, room = 280): Anchor => {
    const right = Math.max(16, winW - (x + w));
    return y + h + room > winH ? { bottom: winH - y + 6, right } : { top: y + h + 6, right };
  };
  const appActions = (a: LinkedApp): MenuItem[] => [
    { label: 'View details', icon: 'lucide:file-text', onPress: () => setOpen({ id: a.id, page: 'main' }) },
    a.status === 'Expired'
      ? { label: 'Reconnect', icon: 'lucide:refresh-cw', onPress: () => { update(a, { status: 'Connected', connected: 'Today' }); toast.success(`${a.app} reconnected`); } }
      : { label: 'Test connection', icon: 'lucide:activity', onPress: () => toast.success(`${a.app} connection works`) },
    { label: 'Workflows', icon: 'lucide:workflow', onPress: () => setOpen({ id: a.id, page: 'workflows' }) },
    { label: 'Shared with', icon: 'lucide:users', onPress: () => setOpen({ id: a.id, page: 'members' }) },
    ...(canManage(a) ? [
      { label: 'Add member', icon: 'lucide:user-plus' as Icon, onPress: () => setOpen({ id: a.id, page: 'add' }) },
      { label: a.shared ? 'Make private' : 'Share with team', icon: (a.shared ? 'lucide:lock' : 'lucide:lock-open') as Icon, divider: true,
        onPress: () => { update(a, { shared: !a.shared }); toast.success(a.shared ? `${a.app} is now private` : `${a.app} shared with ${team.name}`); } },
      { label: 'Disconnect', icon: 'lucide:unplug' as Icon, destructive: true, divider: true, onPress: () => setDisconnecting(a) },
    ] : []),
  ];

  const header = <View>
    <View style={hs.header}>
      <Animated.Text accessibilityRole="header" numberOfLines={1} style={[hs.title, { opacity: bigFade }]}>Linked apps</Animated.Text>
    </View>
    <Pressable onPress={() => searchRef.current?.focus()} style={[hs.search, focused && hs.searchFocused]}>
      <IconifyIcon color={focused ? INK : '#9A9A9A'} name="lucide:search" size={18} />
      <TextInput accessibilityLabel="Search linked apps" autoCorrect={false} cursorColor={INK} onBlur={() => setFocused(false)} onChangeText={setSearch}
        onFocus={() => setFocused(true)} placeholder="Search apps or accounts" placeholderTextColor="#9A9A9A" ref={searchRef} returnKeyType="search"
        selectionColor={SELECTION} style={hs.searchInput} value={search} />
      {search ? <Pressable accessibilityLabel="Clear search" hitSlop={10} onPress={() => setSearch('')} style={hs.searchClear}>
        <IconifyIcon color="#FFFFFF" name="lucide:x" size={11} />
      </Pressable> : null}
    </Pressable>
  </View>;

  return (
    <View style={hs.screen}>
      <BlurTargetView ref={blurTarget} style={hs.screen}>
        <Animated.ScrollView contentContainerStyle={[hs.content, { paddingBottom: Math.max(insets.bottom, 12) + 8, paddingTop: topPad }]}
          keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false}>
          {header}
          {sections.map((s) => <View key={s.title}>
            <View style={hs.sectionHead}>
              <Text style={hs.sectionTitle}>{s.title}</Text>
              <Text style={hs.sectionCount}>{s.data.length}</Text>
            </View>
            {s.data.map((a) => <AppRow app={a} key={a.id} onMore={(x, y, w, h) => setMenu({ anchor: anchorAt(x, y, w, h, 330), items: appActions(a) })} onPress={() => setOpen({ id: a.id, page: 'main' })} />)}
          </View>)}
          {sections.length ? null : q || filter !== 'All'
            ? <EmptyState action="Clear filters" icon="lucide:search-x" onAction={() => { setSearch(''); setFilter('All'); }} text="No linked apps match. Try another name or filter." title="No matching apps" />
            : <EmptyState icon="lucide:plug-zap" text="Accounts your team links show up here, ready to reuse in workflows." title="No linked apps yet" />}
        </Animated.ScrollView>
      </BlurTargetView>

      <View pointerEvents="box-none" style={[hs.topBar, { height: topPad + 54 }]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: barFade }]}>
          <BlurView blurMethod={Platform.OS === 'android' ? 'dimezisBlurView' : undefined} blurTarget={Platform.OS === 'android' ? blurTarget : undefined}
            intensity={Platform.OS === 'ios' ? 30 : 24} style={StyleSheet.absoluteFill} tint="light" />
          <Svg height="100%" preserveAspectRatio="none" style={StyleSheet.absoluteFill} viewBox="0 0 1 1" width="100%">
            <Defs><LinearGradient id="linked-bar-fade" x1="0" x2="0" y1="0" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.94} /><Stop offset="0.75" stopColor="#FFFFFF" stopOpacity={0.8} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={0.35} />
            </LinearGradient></Defs>
            <Rect fill="url(#linked-bar-fade)" height={1} width={1} />
          </Svg>
        </Animated.View>
        <View pointerEvents="box-none" style={[hs.content, hs.header, { marginTop: topPad }]}>
          <Animated.View pointerEvents="none" style={{ flex: 1, marginRight: 12, opacity: barFade, transform: [{ translateY: barTitleY }] }}>
            <Text numberOfLines={1} style={hs.barTitle}>Linked apps</Text>
            <Text numberOfLines={1} style={hs.barSub}>{plural(apps.length, 'app')}{expiredCount ? ` · ${expiredCount} expired` : ''}</Text>
          </Animated.View>
          <View style={hs.headerActions}>
            <Pressable accessibilityLabel={filter === 'All' ? 'Filter' : `Filter, ${filter}`} accessibilityRole="button"
              onPress={() => setMenu({ anchor: { top: topPad + 50, right: 60 }, checked: filter, items: FILTERS.map((f) => ({ label: f, icon: ({ All: 'lucide:layout-grid', Connected: 'lucide:circle-check', Expired: 'lucide:circle-x', Private: 'lucide:lock' } as Record<Filter, Icon>)[f], onPress: () => setFilter(f) })) })}
              style={({ pressed }) => [hs.circle, filter !== 'All' && hs.circleOn, pressed && hs.pressed]}>
              <IconifyIcon color={INK} name="lucide:list-filter" size={18} />
              {filter !== 'All' ? <View pointerEvents="none" style={hs.filterDot} /> : null}
            </Pressable>
            <Pressable accessibilityLabel="Open settings" accessibilityRole="button" onPress={() => router.push('/settings')} style={({ pressed }) => [hs.avatar, pressed && hs.pressed]}>
              {user?.avatarUrl && !avatarFailed
                ? <Image contentFit="cover" onError={() => setAvatarFailed(true)} source={{ uri: user.avatarUrl }} style={hs.avatar} />
                : <View style={hs.avatarFallback}><Text style={hs.avatarText}>{initials}</Text></View>}
            </Pressable>
          </View>
        </View>
      </View>

      {current && open ? <DetailSheet app={current} initialPage={open.page} key={`${current.id}-${open.page}`} manage={canManage(current)} onClose={() => setOpen(null)}
        onAdd={(p) => { update(current, { members: [...current.members, p], shared: true }); toast.success(`${p.name} can now use ${current.app}`); }}
        onRemove={(p) => { update(current, { members: current.members.filter((m) => m.id !== p.id) }); toast.success(`${p.name} removed from ${current.app}`); }}
        onTransfer={(p) => { update(current, { owner: p, members: [...current.members.filter((m) => m.id !== p.id), current.owner] }); toast.success(`${p.name} now owns ${current.app}`); }} /> : null}
      {menu ? <ContextMenu anchor={menu.anchor} checked={menu.checked} items={menu.items} onClose={() => setMenu(null)} /> : null}
      {disconnecting ? <ConfirmDialog action="Disconnect" onClose={() => setDisconnecting(null)}
        message={disconnecting.workflows.length ? `${plural(disconnecting.workflows.length, 'workflow')} using ${disconnecting.email} will stop running until another account is linked.` : `${disconnecting.email} will be removed from ${team.name}.`}
        onConfirm={() => { setApps((prev) => prev.filter((p) => p.id !== disconnecting.id)); toast.success(`${disconnecting.app} disconnected`); }}
        title={`Disconnect ${disconnecting.app}?`} /> : null}
    </View>
  );
}

/** App logo in the History icon circle, with a status badge tucked into the bottom-right. */
function AppLogo({ icon, status, size = 44 }: { icon: Icon; status: LinkedApp['status']; size?: number }) {
  const ok = status === 'Connected';
  const badge = Math.round(size * 0.4);
  return <View style={{ height: size, width: size }}>
    <View style={[hs.appIcon, { borderRadius: size / 2, height: size, width: size }]}><IconifyIcon name={icon} size={Math.round(size * 0.48)} /></View>
    <View accessibilityLabel={status} style={[styles.badge, { backgroundColor: ok ? GREEN : RED, borderRadius: badge / 2, height: badge, width: badge }]}>
      <IconifyIcon color="#FFFFFF" name={ok ? 'lucide:check' : 'lucide:x'} size={Math.round(badge * 0.62)} />
    </View>
  </View>;
}

function AppRow({ app: a, onPress, onMore }: { app: LinkedApp; onPress: () => void; onMore: (x: number, y: number, w: number, h: number) => void }) {
  const more = useRef<View>(null);
  return <Pressable accessibilityHint="Opens details" accessibilityLabel={`${a.app}, ${a.status}${a.shared ? '' : ', private'}, ${a.email}`} accessibilityRole="button" onPress={onPress}
    style={({ pressed }) => [hs.card, pressed && hs.cardPressed]}>
    <AppLogo icon={a.icon} status={a.status} />
    <View style={hs.cardCopy}>
      <View style={styles.nameRow}>
        <Text numberOfLines={1} style={[hs.cardName, { flexShrink: 1 }]}>{a.app}</Text>
        {a.shared ? null : <IconifyIcon color={MUTED} name="lucide:lock" size={12} />}
      </View>
      <Text numberOfLines={1} style={[hs.cardMeta, styles.rowMeta]}>{a.email} · {a.workflows.length ? plural(a.workflows.length, 'workflow') : 'Not in use'}</Text>
    </View>
    <Pressable accessibilityLabel={`More actions for ${a.app}`} hitSlop={8} onPress={() => more.current?.measureInWindow(onMore)} ref={more}
      style={({ pressed }) => [hs.more, pressed && hs.morePressed]}>
      <IconifyIcon color="#6E6E73" name="lucide:ellipsis-vertical" size={17} />
    </Pressable>
  </Pressable>;
}

function Face({ p, size = 40 }: { p: Person; size?: number }) {
  return <Image contentFit="cover" source={PHOTOS[p.photo % PHOTOS.length]} style={{ backgroundColor: '#EDEDEF', borderRadius: size / 2, height: size, width: size }} />;
}

function InfoRow({ label, children, onPress, first }: { label: string; children: ReactNode; onPress?: () => void; first?: boolean }) {
  const body = <>
    {first ? null : <View style={styles.infoLine} />}
    <Text style={styles.infoLabel}>{label}</Text>
    <View style={styles.infoValue}>{typeof children === 'string' ? <Text numberOfLines={1} style={styles.infoText}>{children}</Text> : children}</View>
    {onPress ? <IconifyIcon color="#B4B4B9" name="lucide:chevron-right" size={17} /> : null}
  </>;
  return onPress
    ? <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.info, pressed && styles.infoPressed]}>{body}</Pressable>
    : <View style={styles.info}>{body}</View>;
}

/** One drawer with sub-pages: details, workflows, members, and add member. */
function DetailSheet({ app: a, initialPage, manage, onClose, onAdd, onRemove, onTransfer }: {
  app: LinkedApp; initialPage: Page; manage: boolean; onClose: () => void; onAdd: (p: Person) => void; onRemove: (p: Person) => void; onTransfer: (p: Person) => void;
}) {
  const { height: winH, width: winW } = useWindowDimensions();
  // History stack, so back returns to wherever the user actually came from.
  const [stack, setStack] = useState<Page[]>(initialPage === 'main' ? ['main'] : ['main', initialPage]);
  const page = stack[stack.length - 1];
  const slide = useRef(new Animated.Value(0)).current;
  // Every page keeps the first page's height so the drawer never jumps.
  const [mainH, setMainH] = useState(0);
  const transition = (dir: 1 | -1, next: Page[]) => {
    slide.setValue(dir);
    setStack(next);
    Animated.timing(slide, { toValue: 0, duration: 300, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE }).start();
  };
  const setPage = (next: Page) => { if (next !== page) transition(1, [...stack, next]); };
  const back = () => { if (stack.length > 1) transition(-1, stack.slice(0, -1)); };
  const pageStyle = { flexShrink: 1, opacity: slide.interpolate({ inputRange: [-1, 0, 1], outputRange: [0, 1, 0] }), transform: [{ translateX: slide.interpolate({ inputRange: [-1, 1], outputRange: [-48, 48] }) }] };
  const [menu, setMenu] = useState<{ items: MenuItem[]; anchor: Anchor } | null>(null);
  const [removing, setRemoving] = useState<Person | null>(null);
  const ok = a.status === 'Connected';
  const candidates = TEAM_PEOPLE.filter((p) => p.id !== a.owner.id && !a.members.some((m) => m.id === p.id));
  const memberMenu = (p: Person, x: number, y: number, w: number, h: number) => {
    const right = Math.max(16, winW - (x + w));
    setMenu({ anchor: y + h + 200 > winH ? { bottom: winH - y + 6, right } : { top: y + h + 6, right }, items: [
      { label: 'Copy email', icon: 'lucide:at-sign', onPress: () => { void Share.share({ message: p.email }).catch(() => undefined); } },
      { label: 'View activity', icon: 'lucide:activity', onPress: () => router.push('/activity') },
      ...(manage ? [{ label: 'Make owner', icon: 'lucide:crown' as Icon, divider: true, onPress: () => onTransfer(p) },
        { label: 'Remove access', icon: 'lucide:user-minus' as Icon, destructive: true, divider: true, onPress: () => setRemoving(p) }] : []),
    ] });
  };

  const mainPage = <>
      <View style={styles.hero}>
        <AppLogo icon={a.icon} size={46} status={a.status} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text accessibilityRole="header" numberOfLines={1} style={styles.heroTitle}>{a.app}</Text>
          <Text numberOfLines={1} style={styles.heroSub}>{a.email}</Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 12 }} showsVerticalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 1 }}>
        {ok ? null : <View style={styles.notice}>
          <IconifyIcon color={RED} name="lucide:circle-alert" size={16} />
          <Text style={styles.noticeText}>Access expired. {a.workflows.length ? `${plural(a.workflows.length, 'workflow')} paused until it’s reconnected.` : 'Reconnect to use it again.'}</Text>
        </View>}
        <Text style={styles.label}>Details</Text>
        <View style={styles.card}>
          <InfoRow first label="Status">
            <View style={[hs.badge, { backgroundColor: ok ? 'rgba(31,138,91,0.1)' : 'rgba(217,61,66,0.1)' }]}>
              <IconifyIcon color={ok ? GREEN : RED} name={ok ? 'lucide:circle-check' : 'lucide:circle-x'} size={12} />
              <Text style={[hs.badgeText, { color: ok ? GREEN : RED }]}>{a.status}</Text>
            </View>
          </InfoRow>
          <InfoRow label="Email">{a.email}</InfoRow>
          <InfoRow label="Owner">
            <Text numberOfLines={1} style={styles.infoText}>{a.owner.name}</Text>
          </InfoRow>
          <InfoRow label="Access">
            <Text style={styles.infoText}>{a.shared ? 'Shared' : 'Private'}</Text>
          </InfoRow>
          <InfoRow label="Last connected">{a.connected}</InfoRow>
        </View>
        <Text style={styles.label}>Usage</Text>
        <View style={styles.card}>
          <InfoRow first label="Workflows using it" onPress={() => setPage('workflows')}>{String(a.workflows.length)}</InfoRow>
          <InfoRow label="Shared with" onPress={() => setPage('members')}>{plural(a.members.length, 'member')}</InfoRow>
        </View>
      </ScrollView>
  </>;
  const footer = (p: Page) => manage && (p === 'main' || p === 'members') ? <View style={hs.detailActions}>
      <Pressable accessibilityRole="button" onPress={() => setPage('add')} style={({ pressed }) => [hs.primaryBtn, pressed && hs.pressed]}>
        <IconifyIcon color="#FFFFFF" name="lucide:user-plus" size={17} />
        <Text style={hs.primaryText}>Add member</Text>
      </Pressable>
    </View> : null;

  return <Sheet onBack={() => { if (page === 'main') return false; back(); return true; }} onClose={onClose}>{(close) => <View onLayout={(e) => { if (!mainH && page === 'main') setMainH(e.nativeEvent.layout.height); }} style={mainH ? { height: mainH } : null}>
    {/* Opened straight onto a sub-page: lay out the first page invisibly to learn its height. */}
    {mainH || page === 'main' ? null : <View onLayout={(e) => setMainH(e.nativeEvent.layout.height)} pointerEvents="none" style={styles.measure}>{mainPage}{footer('main')}</View>}
    <Animated.View style={[pageStyle, mainH ? { flex: 1 } : null]}>
    {page === 'main' ? mainPage : null}
    {page === 'workflows' ? <>
      <SheetHeader onBack={back} title="Workflows" />
      <Text style={styles.pageSub}>{a.workflows.length ? `${plural(a.workflows.length, 'workflow')} run with ${a.email}` : `Nothing uses ${a.email} yet`}</Text>
      <ScrollView showsVerticalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 1 }}>
        {a.workflows.map((w) => <Pressable accessibilityRole="button" key={w.name} onPress={() => { close(); router.push('/workflows'); }} style={({ pressed }) => [hs.card, pressed && hs.cardPressed]}>
          <View style={hs.iconStack}>
            {w.icons.slice(0, 2).map((icon, i) => <View key={icon} style={[hs.appIcon, { borderRadius: 19, height: 38, width: 38 }, i > 0 && { marginLeft: -9 }]}><IconifyIcon name={icon} size={19} /></View>)}
          </View>
          <View style={hs.cardCopy}>
            <Text numberOfLines={1} style={hs.cardName}>{w.name}</Text>
            <View style={hs.cardMetaRow}>
              <View style={[hs.statusDot, { backgroundColor: ok ? GREEN : RED }]} />
              <Text style={[hs.cardStatus, { color: ok ? GREEN : RED }]}>{ok ? 'On' : 'Paused'}</Text>
            </View>
          </View>
          <IconifyIcon color="#B4B4B9" name="lucide:chevron-right" size={17} />
        </Pressable>)}
        {a.workflows.length ? null : <EmptyState icon="lucide:workflow" text="Pick this account in a workflow step and it will show up here." title="No workflows yet" />}
      </ScrollView>
    </> : null}

    {page === 'members' ? <>
      <SheetHeader onBack={back} title="Shared with" />
      <Text style={styles.pageSub}>{a.shared ? 'These members can use this account without its login.' : 'Private. Only the owner can use it.'}</Text>
      <ScrollView showsVerticalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 1 }}>
        <View style={styles.member}>
          <Face p={a.owner} />
          <View style={hs.cardCopy}><Text numberOfLines={1} style={styles.memberName}>{a.owner.name}</Text><Text numberOfLines={1} style={styles.memberSub}>{a.owner.email}</Text></View>
          <View style={styles.ownerTag}><Text style={styles.ownerTagText}>Owner</Text></View>
        </View>
        {a.members.map((p) => <MemberRow key={p.id} onMore={(x, y, w, h) => memberMenu(p, x, y, w, h)} person={p} />)}
      </ScrollView>
    </> : null}

    {page === 'add' ? <>
      <SheetHeader onBack={back} title="Add member" />
      <Text style={styles.pageSub}>They’ll use {a.app} in workflows without seeing its login.</Text>
      <ScrollView showsVerticalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 1 }}>
        {candidates.map((p) => <View key={p.id} style={styles.member}>
          <Face p={p} />
          <View style={hs.cardCopy}><Text numberOfLines={1} style={styles.memberName}>{p.name}</Text><Text numberOfLines={1} style={styles.memberSub}>{p.email}</Text></View>
          <Pressable accessibilityLabel={`Add ${p.name}`} accessibilityRole="button" onPress={() => onAdd(p)} style={({ pressed }) => [styles.addPill, pressed && hs.pressed]}>
            <IconifyIcon color="#FFFFFF" name="lucide:plus" size={14} /><Text style={styles.addPillText}>Add</Text>
          </Pressable>
        </View>)}
        {candidates.length ? null : <EmptyState icon="lucide:users" text="Everyone on the team already has access." title="All members added" />}
      </ScrollView>
    </> : null}
    </Animated.View>

    {footer(page)}

    {menu ? <ContextMenu anchor={menu.anchor} items={menu.items} onClose={() => setMenu(null)} /> : null}
    {removing ? <ConfirmDialog action="Remove" message={`${removing.name} won’t be able to use ${a.app} in new workflow runs.`} onClose={() => setRemoving(null)}
      onConfirm={() => onRemove(removing)} title={`Remove ${removing.name}?`} /> : null}
  </View>}</Sheet>;
}

function MemberRow({ person: p, onMore }: { person: Person; onMore: (x: number, y: number, w: number, h: number) => void }) {
  const more = useRef<View>(null);
  return <View style={styles.member}>
    <Face p={p} />
    <View style={hs.cardCopy}><Text numberOfLines={1} style={styles.memberName}>{p.name}</Text><Text numberOfLines={1} style={styles.memberSub}>{p.email}</Text></View>
    <Pressable accessibilityLabel={`Options for ${p.name}`} hitSlop={8} onPress={() => more.current?.measureInWindow(onMore)} ref={more} style={({ pressed }) => [hs.more, pressed && hs.morePressed]}>
      <IconifyIcon color="#6E6E73" name="lucide:ellipsis-vertical" size={17} />
    </Pressable>
  </View>;
}

const t = { color: INK, fontFamily: Fonts.sans } as const;
const styles = StyleSheet.create({
  measure: { left: 0, opacity: 0, position: 'absolute', right: 0, top: 0 },
  badge: { alignItems: 'center', borderColor: SURFACE, borderWidth: 2, bottom: -2, justifyContent: 'center', position: 'absolute', right: -2 },
  nameRow: { alignItems: 'center', flexDirection: 'row', gap: 5 },
  rowMeta: { marginTop: 4 },
  hero: { alignItems: 'center', flexDirection: 'row', gap: 12, paddingBottom: 10 },
  heroTitle: { ...t, fontSize: 19, fontWeight: '700', letterSpacing: -0.4 },
  heroSub: { ...t, color: MUTED, fontSize: 13.5 },
  notice: { alignItems: 'center', backgroundColor: 'rgba(217,61,66,0.07)', borderRadius: 16, flexDirection: 'row', gap: 10, marginBottom: 4, paddingHorizontal: 14, paddingVertical: 12 },
  noticeText: { ...t, color: '#A8302F', flex: 1, fontSize: 13, lineHeight: 18 },
  label: { ...t, color: '#6E7076', fontSize: 13, fontWeight: '600', marginBottom: 6, marginLeft: 4, marginTop: 12 },
  card: { backgroundColor: SURFACE, borderCurve: 'continuous', borderRadius: 20, overflow: 'hidden' } as object,
  info: { alignItems: 'center', flexDirection: 'row', gap: 10, minHeight: 46, paddingHorizontal: 16, paddingVertical: 10 },
  infoPressed: { backgroundColor: '#EDEDEF' },
  infoLine: { backgroundColor: '#E6E6E9', height: StyleSheet.hairlineWidth, left: 16, position: 'absolute', right: 0, top: 0 },
  infoLabel: { ...t, color: '#6E6E73', fontSize: 14.5 },
  infoValue: { alignItems: 'flex-end', flex: 1, minWidth: 0 },
  infoText: { ...t, flexShrink: 1, fontSize: 14.5, fontWeight: '500', letterSpacing: -0.2, textAlign: 'right' },
  pageSub: { ...t, color: MUTED, fontSize: 13, marginBottom: 14, marginTop: -2 },
  member: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 60, paddingVertical: 8 },
  memberName: { ...t, fontSize: 15, fontWeight: '600', letterSpacing: -0.2 },
  memberSub: { ...t, color: MUTED, fontSize: 12.5, marginTop: 2 },
  ownerTag: { backgroundColor: INK, borderRadius: 8, marginRight: 4, paddingHorizontal: 8, paddingVertical: 3 },
  ownerTagText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 11, fontWeight: '700' },
  addPill: { alignItems: 'center', backgroundColor: '#25262B', borderRadius: 16, flexDirection: 'row', gap: 4, height: 32, paddingHorizontal: 12 },
  addPillText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 13, fontWeight: '600' },
});
