import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Keyboard, Platform, Pressable, ScrollView, SectionList, Share, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { BlurTargetView, BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/auth-context';
import { type Anchor, ContextMenu, type Icon, type MenuItem } from '@/components/folder-screen';
import {
  CalendarRange, type DateFilter, dateBounds, dateLabel, dayLabel, EmptyState, FilterSection, historyStyles as hs, ListRow, Sheet, SheetFooter, SheetHeader, time,
} from '@/components/history-screen';
import { IconifyIcon } from '@/components/iconify-icon';
import { PHOTOS, TEAMS } from '@/components/teams-screen';
import { useToast } from '@/components/toast';
import { Fonts } from '@/constants/theme';

const INK = '#111111';
const MUTED = '#8A8A8A';
const NATIVE = Platform.OS !== 'web';
const SELECTION = Platform.OS === 'android' ? 'rgba(47,107,234,0.26)' : INK;
const AnimatedSectionList = Animated.createAnimatedComponent(SectionList<Event>);

type Kind = 'workflow' | 'member' | 'folder' | 'app' | 'move';
const KINDS: Record<Kind, { label: string; icon: Icon; color: string }> = {
  workflow: { label: 'Workflows', icon: 'lucide:workflow', color: '#2F6BEA' },
  member: { label: 'Members', icon: 'lucide:user-round', color: '#7E57C2' },
  folder: { label: 'Shared folders', icon: 'lucide:folder', color: '#D99A00' },
  app: { label: 'App connections', icon: 'lucide:plug', color: '#1F8A5B' },
  move: { label: 'Workflow moves', icon: 'lucide:folder-input', color: '#FF5A1F' },
};

type Event = {
  id: string; kind: Kind; actor: string; photo: number; verb: string; target: string; at: string;
  change?: { label: string; from: string; to: string }; restorable?: boolean; app?: Icon;
};

const ACTORS = [{ name: 'Sarah Kim', photo: 0 }, { name: 'Daniel Reyes', photo: 5 }, { name: 'Priya Shah', photo: 9 }, { name: 'Kabir Sethi', photo: 6 }, { name: 'Noor Malhotra', photo: 1 }];

// UI-only team audit log until the Teams API is available.
function mockEvents(): Event[] {
  const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  const a = (i: number) => ACTORS[i % ACTORS.length];
  const rows: (Omit<Event, 'id' | 'actor' | 'photo'> & { by: number })[] = [
    { by: 0, kind: 'workflow', verb: 'created a workflow', target: 'Send new leads to Slack', at: ago(0.4) },
    { by: 1, kind: 'move', verb: 'moved a workflow', target: 'Daily digest to channel', at: ago(1.2), change: { label: 'Folder', from: 'Marketing', to: 'Social Media' } },
    { by: 2, kind: 'member', verb: 'changed a role', target: 'Arjun Rao', at: ago(2.5), change: { label: 'Role', from: 'Member', to: 'Admin' } },
    { by: 3, kind: 'app', verb: 'connected an app', target: 'Notion · team@acme.com', at: ago(3.1), app: 'logos:notion-icon' },
    { by: 0, kind: 'workflow', verb: 'turned off a workflow', target: 'Archive invoices', at: ago(5), change: { label: 'Status', from: 'On', to: 'Off' } },
    { by: 4, kind: 'folder', verb: 'created a shared folder', target: 'Customer success', at: ago(26) },
    { by: 1, kind: 'workflow', verb: 'edited a workflow', target: 'Summarize emails with AI', at: ago(28) },
    { by: 2, kind: 'member', verb: 'invited a member', target: 'alex@acme.com', at: ago(30), change: { label: 'Role', from: '—', to: 'Member' } },
    { by: 3, kind: 'app', verb: 'shared an app connection', target: 'Gmail · ops@acme.com', at: ago(31), app: 'logos:google-gmail' },
    { by: 0, kind: 'workflow', verb: 'deleted a workflow', target: 'Welcome new subscribers', at: ago(52), restorable: true },
    { by: 4, kind: 'folder', verb: 'renamed a shared folder', target: 'Sales pipeline', at: ago(54), change: { label: 'Name', from: 'Sales', to: 'Sales pipeline' } },
    { by: 1, kind: 'workflow', verb: 'turned on a workflow', target: 'Sync meetings to Notion', at: ago(75), change: { label: 'Status', from: 'Off', to: 'On' } },
    { by: 2, kind: 'member', verb: 'removed a member', target: 'James Lee', at: ago(98) },
    { by: 3, kind: 'app', verb: 'removed an app connection', target: 'Slack · #alerts', at: ago(120), app: 'logos:slack-icon' },
    { by: 4, kind: 'folder', verb: 'deleted a shared folder', target: 'Old campaigns', at: ago(170), restorable: true },
    { by: 0, kind: 'move', verb: 'moved a workflow', target: 'Post release notes', at: ago(200), change: { label: 'Folder', from: 'Engineering', to: 'Operations' } },
  ];
  return rows.map(({ by, ...r }, i) => ({ ...r, id: `e${i}`, actor: a(by).name, photo: a(by).photo }));
}

type Filters = { kinds: Kind[]; people: string[]; date: DateFilter };
const NO_FILTERS: Filters = { kinds: [], people: [], date: { key: 'any' } };
const filterCount = (f: Filters) => (f.kinds.length ? 1 : 0) + (f.people.length ? 1 : 0) + (f.date.key !== 'any' ? 1 : 0);

export function TeamActivityScreen() {
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const team = TEAMS.find((t) => t.id === id) ?? TEAMS[0];
  const { user } = useAuth();
  const toast = useToast();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [events, setEvents] = useState(mockEvents);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [openEvent, setOpenEvent] = useState<Event | null>(null);
  const [menu, setMenu] = useState<{ items: MenuItem[]; anchor: Anchor } | null>(null);
  const [search, setSearch] = useState('');
  const [focused, setFocused] = useState(false);
  const searchRef = useRef<TextInput>(null);
  const blurTarget = useRef<View>(null);
  const topPad = Math.max(insets.top, 16);
  const scrollY = useRef(new Animated.Value(0)).current;
  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: NATIVE });
  const bigFade = scrollY.interpolate({ inputRange: [0, 34], outputRange: [1, 0], extrapolate: 'clamp' });
  const barFade = scrollY.interpolate({ inputRange: [22, 52], outputRange: [0, 1], extrapolate: 'clamp' });
  const barTitleY = scrollY.interpolate({ inputRange: [22, 52], outputRange: [6, 0], extrapolate: 'clamp' });
  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/team/[id]', params: { id: team.id } }));
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => { searchRef.current?.blur(); setFocused(false); });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  });

  const initials = user?.name?.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase() || 'U';
  const active = filterCount(filters);
  const q = search.trim().toLowerCase();
  const shown = useMemo(() => {
    const { from, to } = dateBounds(filters.date);
    return events.filter((e) => (!filters.kinds.length || filters.kinds.includes(e.kind))
      && (!filters.people.length || filters.people.includes(e.actor))
      && (!from || new Date(e.at) >= from) && (!to || new Date(e.at) <= to)
      && (!q || `${e.actor} ${e.verb} ${e.target}`.toLowerCase().includes(q)));
  }, [events, filters, q]);
  const sections = useMemo(() => {
    const groups: { title: string; data: Event[] }[] = [];
    for (const e of shown) {
      const title = dayLabel(e.at);
      const last = groups[groups.length - 1];
      if (last?.title === title) last.data.push(e); else groups.push({ title, data: [e] });
    }
    return groups;
  }, [shown]);

  const restore = (e: Event) => { setEvents((prev) => prev.map((x) => (x.id === e.id ? { ...x, restorable: false } : x))); toast.success(`Restored “${e.target}”`); };
  const share = (e: Event) => { void Share.share({ message: `${e.actor} ${e.verb}: ${e.target} (${new Date(e.at).toLocaleString()})` }).catch(() => undefined); };
  const eventMenu = (e: Event, x: number, y: number, w: number, h: number) => {
    const items: MenuItem[] = [{ label: 'View details', icon: 'lucide:file-text', onPress: () => setOpenEvent(e) }];
    if ((e.kind === 'workflow' || e.kind === 'move') && !e.verb.startsWith('deleted')) items.push({ label: 'Open workflow', icon: 'lucide:square-pen', onPress: () => router.push('/canvas') });
    if (e.kind === 'folder' && !e.verb.startsWith('deleted')) items.push({ label: 'Open folder', icon: 'lucide:folder-open', onPress: () => router.push('/workflows') });
    if (e.restorable && team.role !== 'Member') items.push({ label: 'Restore', icon: 'lucide:rotate-ccw', onPress: () => restore(e) });
    items.push(
      { label: `Only ${e.actor.split(' ')[0]}’s activity`, icon: 'lucide:user-round-search', divider: true, onPress: () => setFilters((f) => ({ ...f, people: [e.actor] })) },
      { label: `Only ${KINDS[e.kind].label.toLowerCase()}`, icon: 'lucide:list-filter', onPress: () => setFilters((f) => ({ ...f, kinds: [e.kind] })) },
      { label: 'Share', icon: 'lucide:share', divider: true, onPress: () => share(e) },
    );
    const right = Math.max(16, winW - (x + w));
    setMenu({ items, anchor: y + h + 300 > winH ? { bottom: winH - y + 6, right } : { top: y + h + 6, right } });
  };

  const header = <View>
    <View style={hs.header}>
      <Animated.View style={[styles.titleRow, { opacity: bigFade }]}>
        <Pressable accessibilityLabel="Back" accessibilityRole="button" hitSlop={10} onPress={back} style={({ pressed }) => [styles.back, pressed && styles.backPressed]}>
          <IconifyIcon color={INK} name="lucide:arrow-left" size={18} />
        </Pressable>
        <Text accessibilityRole="header" numberOfLines={1} style={[hs.title, { flexShrink: 1 }]}>Team activity</Text>
      </Animated.View>
    </View>
    <Pressable onPress={() => searchRef.current?.focus()} style={[hs.search, focused && hs.searchFocused]}>
      <IconifyIcon color={focused ? INK : '#9A9A9A'} name="lucide:search" size={18} />
      <TextInput accessibilityLabel="Search activity" autoCorrect={false} cursorColor={INK} onBlur={() => setFocused(false)} onChangeText={setSearch} onFocus={() => setFocused(true)}
        placeholder="Search activity" placeholderTextColor="#9A9A9A" ref={searchRef} returnKeyType="search" selectionColor={SELECTION} style={hs.searchInput} value={search} />
      {search ? <Pressable accessibilityLabel="Clear search" hitSlop={10} onPress={() => setSearch('')} style={hs.searchClear}><IconifyIcon color="#FFFFFF" name="lucide:x" size={11} /></Pressable> : null}
    </Pressable>
  </View>;

  return (
    <View style={hs.screen}>
      <BlurTargetView ref={blurTarget} style={hs.screen}>
        <AnimatedSectionList
          ListEmptyComponent={active || q
            ? <EmptyState action="Clear filters" icon="lucide:search-x" onAction={() => { setFilters(NO_FILTERS); setSearch(''); }} text="Try another member, activity type or date range." title="No matching activity" />
            : <EmptyState icon="lucide:activity" text="Changes your team makes to workflows, folders, members and apps show up here." title="No activity yet" />}
          ListHeaderComponent={header}
          contentContainerStyle={[hs.content, { paddingBottom: Math.max(insets.bottom, 16) + 32, paddingTop: topPad }]}
          keyExtractor={(e) => e.id}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          onScroll={onScroll}
          renderItem={({ item }) => <EventRow event={item} onMore={(x, y, w, h) => eventMenu(item, x, y, w, h)} onPress={() => setOpenEvent(item)} />}
          renderSectionHeader={({ section }) => <View style={hs.sectionHead}>
            <Text style={hs.sectionTitle}>{section.title}</Text>
            <Text style={hs.sectionCount}>{section.data.length}</Text>
          </View>}
          scrollEventThrottle={16}
          sections={sections}
          showsVerticalScrollIndicator={false}
          stickySectionHeadersEnabled={false}
        />
      </BlurTargetView>

      <View pointerEvents="box-none" style={[hs.topBar, { height: topPad + 54 }]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: barFade }]}>
          <BlurView blurMethod={Platform.OS === 'android' ? 'dimezisBlurView' : undefined} blurTarget={Platform.OS === 'android' ? blurTarget : undefined}
            intensity={Platform.OS === 'ios' ? 30 : 24} style={StyleSheet.absoluteFill} tint="light" />
          <Svg height="100%" preserveAspectRatio="none" style={StyleSheet.absoluteFill} viewBox="0 0 1 1" width="100%">
            <Defs><LinearGradient id="team-activity-fade" x1="0" x2="0" y1="0" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.94} /><Stop offset="0.75" stopColor="#FFFFFF" stopOpacity={0.8} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={0.35} />
            </LinearGradient></Defs>
            <Rect fill="url(#team-activity-fade)" height={1} width={1} />
          </Svg>
        </Animated.View>
        <View pointerEvents="box-none" style={[hs.content, hs.header, { marginTop: topPad }]}>
          <Animated.View pointerEvents="box-none" style={[styles.barTitleWrap, { opacity: barFade, transform: [{ translateY: barTitleY }] }]}>
            <Pressable accessibilityLabel="Back" hitSlop={8} onPress={back} style={({ pressed }) => [styles.barBack, pressed && styles.backPressed]}>
              <IconifyIcon color={INK} name="lucide:arrow-left" size={17} />
            </Pressable>
            <View pointerEvents="none" style={{ flex: 1 }}>
              <Text numberOfLines={1} style={hs.barTitle}>Team activity</Text>
              <Text numberOfLines={1} style={hs.barSub}>{team.name}</Text>
            </View>
          </Animated.View>
          <View style={hs.headerActions}>
            <Pressable accessibilityLabel={active ? `Filters, ${active} applied` : 'Filters'} accessibilityRole="button" onPress={() => setFilterOpen(true)}
              style={({ pressed }) => [hs.circle, active > 0 && hs.circleOn, pressed && hs.pressed]}>
              <IconifyIcon color={INK} name="lucide:list-filter" size={18} />
              {active ? <View pointerEvents="none" style={hs.filterDot} /> : null}
            </Pressable>
            <Pressable accessibilityLabel="Open settings" accessibilityRole="button" onPress={() => router.push('/settings')} style={({ pressed }) => [hs.avatar, pressed && hs.pressed]}>
              {user?.avatarUrl && !avatarFailed
                ? <Image contentFit="cover" onError={() => setAvatarFailed(true)} source={{ uri: user.avatarUrl }} style={hs.avatar} />
                : <View style={hs.avatarFallback}><Text style={hs.avatarText}>{initials}</Text></View>}
            </Pressable>
          </View>
        </View>
      </View>

      {filterOpen ? <ActivityFilterSheet onApply={setFilters} onClose={() => setFilterOpen(false)} value={filters} /> : null}
      {menu ? <ContextMenu anchor={menu.anchor} items={menu.items} onClose={() => setMenu(null)} /> : null}
      {openEvent ? <EventSheet canRestore={team.role !== 'Member'} event={events.find((e) => e.id === openEvent.id) ?? openEvent} onClose={() => setOpenEvent(null)} onRestore={restore} onShare={share} /> : null}
    </View>
  );
}

/** Actor photo with a small coloured badge for the kind of change. */
function Actor({ event: e, size = 44 }: { event: Event; size?: number }) {
  const kind = KINDS[e.kind];
  return <View style={{ height: size, width: size }}>
    <Image contentFit="cover" source={PHOTOS[e.photo]} style={{ borderRadius: size / 2, height: size, width: size }} />
    <View style={[styles.kindBadge, { backgroundColor: kind.color }]}><IconifyIcon color="#FFFFFF" name={kind.icon} size={10} /></View>
  </View>;
}

function EventRow({ event: e, onPress, onMore }: { event: Event; onPress: () => void; onMore: (x: number, y: number, w: number, h: number) => void }) {
  const more = useRef<View>(null);
  return <Pressable accessibilityHint="Opens details" accessibilityLabel={`${e.actor} ${e.verb}, ${e.target}`} accessibilityRole="button" onPress={onPress}
    style={({ pressed }) => [hs.card, pressed && hs.cardPressed]}>
    <Actor event={e} />
    <View style={hs.cardCopy}>
      <Text numberOfLines={1} style={hs.cardName}>{e.actor} <Text style={styles.verb}>{e.verb}</Text></Text>
      <View style={hs.cardMetaRow}>
        {e.app ? <IconifyIcon name={e.app} size={12} /> : null}
        <Text numberOfLines={1} style={[styles.target, e.app && { marginLeft: 5 }]}>{e.change && e.kind === 'move' ? `${e.target} → ${e.change.to}` : e.target}</Text>
        <Text style={hs.cardMeta}> · {time(e.at)}</Text>
      </View>
    </View>
    <Pressable accessibilityLabel="More actions" hitSlop={8} onPress={() => more.current?.measureInWindow(onMore)} ref={more} style={({ pressed }) => [hs.more, pressed && hs.morePressed]}>
      <IconifyIcon color="#6E6E73" name="lucide:ellipsis-vertical" size={17} />
    </Pressable>
  </Pressable>;
}

function EventSheet({ event: e, canRestore, onClose, onRestore, onShare }: { event: Event; canRestore: boolean; onClose: () => void; onRestore: (e: Event) => void; onShare: (e: Event) => void }) {
  const kind = KINDS[e.kind];
  const rows: [string, string][] = [['Type', kind.label], ['By', e.actor], ['When', new Date(e.at).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })]];
  return <Sheet onClose={onClose}>{(close) => <>
    <SheetHeader title="Activity details" />
    <View style={styles.detailHead}>
      <Actor event={e} size={52} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={2} style={styles.detailTitle}>{e.actor} <Text style={styles.verb}>{e.verb}</Text></Text>
        <Text numberOfLines={1} style={styles.detailTarget}>{e.target}</Text>
      </View>
    </View>
    {e.change ? <View style={styles.change}>
      <Text style={styles.changeLabel}>{e.change.label}</Text>
      <View style={styles.changeRow}>
        <Text numberOfLines={1} style={styles.changeFrom}>{e.change.from}</Text>
        <IconifyIcon color={MUTED} name="lucide:arrow-right" size={15} />
        <Text numberOfLines={1} style={styles.changeTo}>{e.change.to}</Text>
      </View>
    </View> : null}
    <View style={styles.facts}>
      {rows.map(([k, v], i) => <View key={k} style={[styles.fact, i > 0 && styles.factLine]}>
        <Text style={styles.factKey}>{k}</Text><Text numberOfLines={1} style={styles.factValue}>{v}</Text>
      </View>)}
    </View>
    <View style={styles.sheetActions}>
      <Pressable accessibilityRole="button" onPress={() => onShare(e)} style={({ pressed }) => [styles.secondaryBtn, pressed && hs.pressed]}><Text style={styles.secondaryText}>Share</Text></Pressable>
      {e.restorable && canRestore
        ? <Pressable accessibilityRole="button" onPress={() => { onRestore(e); close(); }} style={({ pressed }) => [styles.primaryBtn, pressed && hs.pressed]}><Text style={styles.primaryText}>Restore</Text></Pressable>
        : <Pressable accessibilityRole="button" onPress={close} style={({ pressed }) => [styles.primaryBtn, pressed && hs.pressed]}><Text style={styles.primaryText}>Done</Text></Pressable>}
    </View>
  </>}</Sheet>;
}

/** History-style filter drawer: activity type, team member and date range. */
function ActivityFilterSheet({ value, onApply, onClose }: { value: Filters; onApply: (f: Filters) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(value);
  const [calendar, setCalendar] = useState(false);
  const { height: screenH } = useWindowDimensions();
  const count = filterCount(draft);
  const hasDate = draft.date.key !== 'any';
  const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  const kinds = Object.keys(KINDS) as Kind[];
  return <Sheet height={Math.min(640, Math.round(screenH * 0.82))} onBack={() => { if (!calendar) return false; setCalendar(false); return true; }} onClose={onClose}>{(close) => calendar
    ? <CalendarRange onBack={() => setCalendar(false)} onDone={(date) => { setDraft({ ...draft, date }); setCalendar(false); }} value={draft.date} />
    : <>
      <SheetHeader action={count ? 'Reset' : undefined} onAction={() => setDraft(NO_FILTERS)} title="Filters" />
      <ScrollView contentContainerStyle={{ paddingBottom: 8 }} showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
        <FilterSection title="Date range">
          <Pressable accessibilityRole="button" onPress={() => setCalendar(true)} style={({ pressed }) => [hs.dateField, hasDate && hs.dateFieldOn, pressed && hs.pressed]}>
            <Text numberOfLines={1} style={[hs.dateFieldText, !hasDate && { color: '#9A9A9A' }]}>{hasDate ? dateLabel(draft.date) : 'Any time'}</Text>
            {hasDate ? <Pressable accessibilityLabel="Clear date" hitSlop={10} onPress={() => setDraft({ ...draft, date: { key: 'any' } })} style={hs.searchClear}>
              <IconifyIcon color="#FFFFFF" name="lucide:x" size={11} />
            </Pressable> : null}
            <IconifyIcon color={hasDate ? '#2F6BEA' : '#7A7A7A'} name="lucide:calendar" size={18} />
          </Pressable>
        </FilterSection>
        <FilterSection title="Activity type">
          {kinds.map((k, i) => <ListRow dot={KINDS[k].color} key={k} label={KINDS[k].label} last={i === kinds.length - 1}
            onPress={() => setDraft({ ...draft, kinds: toggle(draft.kinds, k) })} selected={draft.kinds.includes(k)} />)}
        </FilterSection>
        <FilterSection last title="Team member">
          {ACTORS.map((p, i) => <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: draft.people.includes(p.name) }} key={p.name}
            onPress={() => setDraft({ ...draft, people: toggle(draft.people, p.name) })} style={({ pressed }) => [styles.personRow, i < ACTORS.length - 1 && styles.personLine, pressed && { opacity: 0.55 }]}>
            <Image contentFit="cover" source={PHOTOS[p.photo]} style={styles.personPhoto} />
            <Text numberOfLines={1} style={[styles.personName, draft.people.includes(p.name) && { fontWeight: '600' }]}>{p.name}</Text>
            <View style={[hs.checkbox, draft.people.includes(p.name) && hs.checkboxOn]}>{draft.people.includes(p.name) ? <IconifyIcon color="#FFFFFF" name="lucide:check" size={13} /> : null}</View>
          </Pressable>)}
        </FilterSection>
      </ScrollView>
      <SheetFooter onPrimary={() => { onApply(draft); close(); }} primary={count ? `Show results · ${count} ${count === 1 ? 'filter' : 'filters'}` : 'Show results'} />
    </>}</Sheet>;
}

const t = { color: INK, fontFamily: Fonts.sans } as const;
const styles = StyleSheet.create({
  titleRow: { alignItems: 'center', flex: 1, flexDirection: 'row', marginRight: 90 },
  back: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', borderRadius: 17, borderWidth: 1, height: 34, justifyContent: 'center', marginRight: 10, paddingRight: 1, width: 34 },
  barBack: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', borderRadius: 17, borderWidth: 1, height: 34, justifyContent: 'center', marginRight: 6, paddingRight: 1, width: 34 },
  backPressed: { backgroundColor: '#F5F5F5' },
  barTitleWrap: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: 4, marginRight: 12 },
  kindBadge: { alignItems: 'center', borderColor: '#F5F5F5', borderRadius: 10, borderWidth: 2, bottom: -2, height: 20, justifyContent: 'center', position: 'absolute', right: -3, width: 20 },
  verb: { color: '#5E5E63', fontWeight: '400' },
  target: { ...t, color: '#3A3A3C', flexShrink: 1, fontSize: 12.5, fontWeight: '500' },
  detailHead: { alignItems: 'center', flexDirection: 'row', gap: 14, marginTop: 4 },
  detailTitle: { ...t, fontSize: 16, fontWeight: '600', letterSpacing: -0.3 },
  detailTarget: { ...t, color: MUTED, fontSize: 14, marginTop: 3 },
  change: { backgroundColor: '#F5F5F5', borderRadius: 18, marginTop: 18, paddingHorizontal: 16, paddingVertical: 14 },
  changeLabel: { ...t, color: MUTED, fontSize: 12.5 },
  changeRow: { alignItems: 'center', flexDirection: 'row', gap: 10, marginTop: 6 },
  changeFrom: { ...t, color: '#8A8A8F', flexShrink: 1, fontSize: 15.5, textDecorationLine: 'line-through' },
  changeTo: { ...t, flexShrink: 1, fontSize: 15.5, fontWeight: '600' },
  facts: { marginTop: 12 },
  fact: { alignItems: 'center', flexDirection: 'row', height: 46, justifyContent: 'space-between', paddingHorizontal: 2 },
  factLine: { borderTopColor: '#EEEEEE', borderTopWidth: StyleSheet.hairlineWidth },
  factKey: { ...t, color: MUTED, fontSize: 14 },
  factValue: { ...t, flexShrink: 1, fontSize: 14, fontWeight: '500', marginLeft: 16 },
  sheetActions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  secondaryBtn: { alignItems: 'center', backgroundColor: '#F5F5F5', borderRadius: 26, flex: 1, height: 52, justifyContent: 'center' },
  secondaryText: { ...t, fontSize: 15.5, fontWeight: '600' },
  primaryBtn: { alignItems: 'center', backgroundColor: '#25262B', borderRadius: 26, flex: 1, height: 52, justifyContent: 'center' },
  primaryText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 15.5, fontWeight: '600' },
  personRow: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 52, paddingVertical: 8 },
  personLine: { borderBottomColor: '#F0F0F0', borderBottomWidth: StyleSheet.hairlineWidth },
  personPhoto: { borderRadius: 16, height: 32, width: 32 },
  personName: { ...t, flex: 1, fontSize: 15, letterSpacing: -0.1 },
});
