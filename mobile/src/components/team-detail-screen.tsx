import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, Keyboard, Modal, PanResponder, Platform, Pressable, Share, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { BlurTargetView, BlurView } from 'expo-blur';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useAuth } from '@/auth/auth-context';
import { type Anchor, ConfirmDialog, ContextMenu, type Icon, type MenuItem } from '@/components/folder-screen';
import { IconifyIcon } from '@/components/iconify-icon';
import { useToast } from '@/components/toast';
import { PHOTOS, type Role, TEAMS } from '@/components/teams-screen';
import { Fonts } from '@/constants/theme';

const INK = '#111111';
const SURFACE = '#F5F5F5';
const MUTED = '#8A8A8A';
const ORANGE = '#FF5A1F';
const NATIVE = Platform.OS !== 'web';
const SELECTION = Platform.OS === 'android' ? 'rgba(47,107,234,0.26)' : INK;

type InviteRole = 'Admin' | 'Member' | 'Viewer';
type Member = { id: string; name: string; handle: string; title: string; role: Role | 'Viewer'; photo: number; you?: boolean; pending?: boolean };

const PEOPLE: Omit<Member, 'id' | 'role' | 'photo'>[] = [
  { name: 'Sarah Kim', handle: 'sarah', title: 'Operations lead' }, { name: 'Daniel Reyes', handle: 'daniel', title: 'Growth marketer' },
  { name: 'Priya Shah', handle: 'priya', title: 'Data analyst' }, { name: 'Kabir Sethi', handle: 'kabir', title: 'Product designer' },
  { name: 'Noor Malhotra', handle: 'noor', title: 'Support manager' }, { name: 'Arjun Rao', handle: 'arjun', title: 'Frontend engineer' },
  { name: 'Maya Alvarez', handle: 'maya', title: 'Sales ops' }, { name: 'James Lee', handle: 'james', title: 'Backend engineer' },
  { name: 'Elena Volkova', handle: 'elena', title: 'Content lead' },
];

// UI-only team insights until the Teams API is available.
function teamData(id: string) {
  const team = TEAMS.find((t) => t.id === id) ?? TEAMS[0];
  const size = Math.min(team.memberCount, PEOPLE.length + 1);
  const members: Member[] = [
    { id: 'you', name: 'You', handle: 'you', title: 'Workspace member', role: team.role, photo: team.photo, you: true },
    ...PEOPLE.slice(0, size - 2).map((p, i) => ({ ...p, id: p.handle, photo: (team.photo + i + 1) % PHOTOS.length, role: (i === 0 && team.role !== 'Owner' ? 'Owner' : i < 2 ? 'Admin' : 'Member') as Role })),
    { id: 'invite', name: 'alex@acme.com', handle: 'alex', title: 'Invite sent 2 days ago', role: 'Member', photo: -1, pending: true },
  ];
  const limit = 20000;
  const used = Math.round(limit * (0.38 + (team.workflows % 5) * 0.11));
  return { team, members, limit, used, resetsIn: 9, success: 98.6 - (team.workflows % 3) * 0.7, errors: team.workflows - team.live > 2 ? 3 : 0, saved: Math.round(used * 0.012) };
}

export function TeamDetailScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const initials = user?.name?.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase() || 'U';
  const { height: screenH, width: screenW } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useMemo(() => teamData(id ?? ''), [id]);
  const { team } = data;
  const manager = team.role !== 'Member';
  const [members, setMembers] = useState(data.members);
  const [search, setSearch] = useState('');
  const [focused, setFocused] = useState(false);
  const [menu, setMenu] = useState<{ items: MenuItem[]; anchor: Anchor } | null>(null);
  const [removing, setRemoving] = useState<Member[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const selecting = selected.size > 0;
  useEffect(() => {
    if (!selecting) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setSelected(new Set()); return true; });
    return () => sub.remove();
  }, [selecting]);
  const toast = useToast();
  const [inviting, setInviting] = useState(false);
  const searchRef = useRef<TextInput>(null);
  const blurTarget = useRef<View>(null);
  const topPad = Math.max(insets.top, 16);
  const scrollY = useRef(new Animated.Value(0)).current;
  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: NATIVE });
  const bigFade = scrollY.interpolate({ inputRange: [0, 34], outputRange: [1, 0], extrapolate: 'clamp' });
  const barFade = scrollY.interpolate({ inputRange: [22, 52], outputRange: [0, 1], extrapolate: 'clamp' });
  const barTitleY = scrollY.interpolate({ inputRange: [22, 52], outputRange: [6, 0], extrapolate: 'clamp' });
  const back = () => (router.canGoBack() ? router.back() : router.replace('/teams'));
  const notify = (message: string) => toast.success(message);
  const inform = (message: string) => toast.show(message);
  const q = search.trim().toLowerCase();
  const shown = members.filter((m) => !q || `${m.name} ${m.handle} ${m.title} ${m.role}`.toLowerCase().includes(q));
  const active = members.filter((m) => !m.pending).length;
  const shownMembers = shown.filter((m) => !m.pending);
  const shownInvites = shown.filter((m) => m.pending);
  const selectable = shownMembers.filter((m) => !m.you && m.role !== 'Owner');
  const allSelected = selectable.length > 0 && selectable.every((m) => selected.has(m.id));
  const picked = members.filter((m) => selected.has(m.id));
  const toggle = (m: Member) => {
    if (m.you || m.role === 'Owner') { inform(m.you ? 'You can’t select yourself' : 'Owners can’t be changed in bulk'); return; }
    setSelected((prev) => { const n = new Set(prev); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n; });
  };
  const people = (n: number) => `${n} ${n === 1 ? 'member' : 'members'}`;
  const bulkRole = (role: Role) => {
    setMembers((prev) => prev.map((p) => (selected.has(p.id) ? { ...p, role } : p)));
    notify(`${people(selected.size)} set to ${role.toLowerCase()}`); setSelected(new Set());
  };
  const bulkMenu = () => setMenu({ anchor: { top: topPad + 52, right: 16 }, items: [
    ...(manager ? [{ label: 'Make admin', icon: 'lucide:shield-check' as Icon, onPress: () => bulkRole('Admin') },
      { label: 'Change to member', icon: 'lucide:user-round' as Icon, onPress: () => bulkRole('Member') }] : []),
    { label: 'Copy emails', icon: 'lucide:at-sign', onPress: () => { void Share.share({ message: picked.map((m) => `${m.handle}@acme.com`).join(', ') }).catch(() => undefined); } },
    { label: 'View activity', icon: 'lucide:activity', onPress: () => router.push('/activity') },
    ...(manager ? [{ label: `Remove ${people(selected.size)}`, icon: 'lucide:user-minus' as Icon, destructive: true, divider: true, onPress: () => setRemoving(picked) }] : []),
  ] });
  const title = selecting ? `${selected.size} selected` : team.name;
  const pct = Math.round((data.used / data.limit) * 100);

  const anchorFor = (x: number, y: number, w: number, h: number): Anchor => {
    const right = Math.max(16, screenW - (x + w));
    return y + h + 300 > screenH ? { bottom: screenH - y + 6, right } : { top: y + h + 6, right };
  };
  const setRole = (m: Member, role: Role) => { setMembers((prev) => prev.map((p) => (p.id === m.id ? { ...p, role } : p))); notify(`${m.name} is now ${role === 'Admin' ? 'an admin' : 'a member'}`); };
  const memberMenu = (m: Member, anchor: Anchor) => {
    const items: MenuItem[] = m.pending ? [
      { label: 'Resend invite', icon: 'lucide:send', onPress: () => notify(`Invite resent to ${m.name}`) },
      { label: 'Copy invite link', icon: 'lucide:link', onPress: () => { void Share.share({ message: `Join ${team.name} on Taskvyn` }).catch(() => undefined); } },
      ...(manager ? [{ label: 'Cancel invite', icon: 'lucide:circle-x' as Icon, destructive: true, divider: true, onPress: () => setRemoving([m]) }] : []),
    ] : m.you ? [
      { label: 'View my activity', icon: 'lucide:activity', onPress: () => router.push('/activity') },
      { label: 'Notification settings', icon: 'lucide:bell', onPress: () => router.push('/settings') },
    ] : [
      { label: 'View activity', icon: 'lucide:activity', onPress: () => router.push('/activity') },
      { label: 'Owned workflows', icon: 'lucide:workflow', onPress: () => router.push('/workflows') },
      { label: 'Copy email', icon: 'lucide:at-sign', onPress: () => { void Share.share({ message: `${m.handle}@acme.com` }).catch(() => undefined); } },
      ...(manager && m.role !== 'Owner' ? [m.role === 'Admin'
        ? { label: 'Change to member', icon: 'lucide:user-round' as Icon, divider: true, onPress: () => setRole(m, 'Member') }
        : { label: 'Make admin', icon: 'lucide:shield-check' as Icon, divider: true, onPress: () => setRole(m, 'Admin') }] : []),
      ...(team.role === 'Owner' && m.role !== 'Owner' ? [{ label: 'Transfer ownership', icon: 'lucide:crown' as Icon, onPress: () => inform('Ownership transfer is on the way') }] : []),
      ...(manager && m.role !== 'Owner' ? [{ label: 'Remove from team', icon: 'lucide:user-minus' as Icon, destructive: true, divider: true, onPress: () => setRemoving([m]) }] : []),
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
              <Animated.View style={[styles.titleRow, selecting && { marginRight: 180 }, { opacity: bigFade }]}>
                {selecting ? null : <Pressable accessibilityLabel="Back to teams" accessibilityRole="button" hitSlop={10} onPress={back} style={({ pressed }) => [styles.back, pressed && styles.backPressed]}>
                  <IconifyIcon color={INK} name="lucide:arrow-left" size={18} />
                </Pressable>}
                <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{title}</Text>
              </Animated.View>
            </View>

            <Pressable onPress={() => searchRef.current?.focus()} style={[styles.search, focused && styles.searchFocused]}>
              <IconifyIcon color={focused ? INK : '#9A9A9A'} name="lucide:search" size={18} />
              <TextInput accessibilityLabel="Search members" autoCorrect={false} cursorColor={INK} onBlur={() => setFocused(false)} onChangeText={setSearch}
                onFocus={() => setFocused(true)} placeholder="Search members" placeholderTextColor="#9A9A9A" ref={searchRef} returnKeyType="search"
                selectionColor={SELECTION} style={styles.searchInput} value={search} />
              {search ? <Pressable accessibilityLabel="Clear search" hitSlop={10} onPress={() => setSearch('')} style={styles.searchClear}>
                <IconifyIcon color="#FFFFFF" name="lucide:x" size={11} />
              </Pressable> : null}
            </Pressable>

            {q ? null : <>
              <View style={styles.usage}>
                <Text style={styles.usageTitle}>Tasks this month</Text>
                <View style={styles.usageRow}>
                  <Text style={styles.usageValue}>{pct}%</Text>
                  <Text style={styles.usageMeta}>Resets in: <Text style={styles.usageMetaStrong}>{data.resetsIn} Days</Text></Text>
                </View>
                <Meter pct={pct} />
                <Text style={styles.usageLimit}><Text style={styles.usageLimitStrong}>{data.used.toLocaleString('en-US')}</Text> of {data.limit.toLocaleString('en-US')} tasks used</Text>
              </View>

              <View style={styles.actions}>
                <Action icon="lucide:folder-open" label="Shared folders" onPress={() => router.push('/workflows')} />
                <Action icon="lucide:activity" label="Team activity" onPress={() => router.push({ pathname: '/team-activity', params: { id: team.id } })} />
                <Action icon="lucide:plug-zap" label="App connections" onPress={() => router.push('/history')} />
              </View>
            </>}

            <View style={[styles.list, !q && styles.listSpaced]}>
              <View style={styles.listHead}>
                <Text style={styles.listTitle}>Members</Text>
                <Text style={styles.listMeta}>{q ? `${shown.length} found` : `${active} people`}</Text>
              </View>
              {shownMembers.map((m, i) => <MemberRow first={i === 0} key={m.id} member={m} onLongPress={() => toggle(m)} onMore={(x, y, w, h) => memberMenu(m, anchorFor(x, y, w, h))}
                onPress={() => (selecting ? toggle(m) : undefined)} selected={selected.has(m.id)} selecting={selecting} />)}
              {shown.length ? null : <Text style={styles.noMatch}>No members match “{search.trim()}”.</Text>}
            </View>

            {shownInvites.length && !selecting ? <View style={styles.list}>
              <View style={styles.listHead}>
                <Text style={styles.listTitle}>Pending invites</Text>
                <Text style={styles.listMeta}>{shownInvites.length} waiting</Text>
              </View>
              {shownInvites.map((m, i) => <InviteRow first={i === 0} key={m.id} member={m} onMore={(x, y, w, h) => memberMenu(m, anchorFor(x, y, w, h))} />)}
            </View> : null}
          </View>
        </Animated.ScrollView>
      </BlurTargetView>

      <View pointerEvents="box-none" style={[styles.topBar, { height: topPad + 54 }]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: barFade }]}>
          <BlurView blurMethod={Platform.OS === 'android' ? 'dimezisBlurView' : undefined} blurTarget={Platform.OS === 'android' ? blurTarget : undefined}
            intensity={Platform.OS === 'ios' ? 30 : 24} style={StyleSheet.absoluteFill} tint="light" />
          <Svg height="100%" preserveAspectRatio="none" style={StyleSheet.absoluteFill} viewBox="0 0 1 1" width="100%">
            <Defs><LinearGradient id="team-bar-fade" x1="0" x2="0" y1="0" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.94} /><Stop offset="0.75" stopColor="#FFFFFF" stopOpacity={0.8} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={0.35} />
            </LinearGradient></Defs>
            <Rect fill="url(#team-bar-fade)" height={1} width={1} />
          </Svg>
        </Animated.View>
        <View pointerEvents="box-none" style={[styles.content, styles.header, { marginTop: topPad }]}>
          <Animated.View pointerEvents="box-none" style={[styles.barTitleWrap, { opacity: barFade, transform: [{ translateY: barTitleY }] }]}>
            {selecting ? null : <Pressable accessibilityLabel="Back to teams" hitSlop={8} onPress={back} style={({ pressed }) => [styles.barBack, pressed && styles.backPressed]}><IconifyIcon color={INK} name="lucide:arrow-left" size={17} /></Pressable>}
            <Text numberOfLines={1} pointerEvents="none" style={[styles.barTitle, { flex: 1 }]}>{title}</Text>
          </Animated.View>
          {selecting ? <View style={styles.headerActions}>
            {manager ? <Pressable accessibilityLabel={`Remove ${selected.size} selected`} accessibilityRole="button" onPress={() => setRemoving(picked)} style={({ pressed }) => [styles.circle, pressed && styles.pressed]}>
              <IconifyIcon color="#D93D42" name="lucide:user-minus" size={17} />
            </Pressable> : null}
            <Pressable accessibilityLabel={allSelected ? 'Deselect all' : 'Select all'} accessibilityRole="button" onPress={() => setSelected(allSelected ? new Set() : new Set(selectable.map((m) => m.id)))}
              style={({ pressed }) => [styles.circle, allSelected && styles.circleOn, pressed && styles.pressed]}>
              <IconifyIcon color={INK} name="lucide:check-check" size={18} />
            </Pressable>
            <Pressable accessibilityLabel="More actions" accessibilityRole="button" onPress={bulkMenu} style={({ pressed }) => [styles.circle, pressed && styles.pressed]}>
              <IconifyIcon color={INK} name="lucide:ellipsis" size={18} />
            </Pressable>
            <Pressable accessibilityLabel="Cancel selection" accessibilityRole="button" onPress={() => setSelected(new Set())} style={({ pressed }) => [styles.circle, styles.circleDark, pressed && styles.pressed]}>
              <IconifyIcon color="#FFFFFF" name="lucide:x" size={17} />
            </Pressable>
          </View> : <View style={styles.headerActions}>
            {manager ? <Pressable accessibilityLabel="Invite members" accessibilityRole="button" onPress={() => setInviting(true)} style={({ pressed }) => [styles.circle, pressed && styles.pressed]}>
              <IconifyIcon color={INK} name="lucide:user-plus" size={17} />
            </Pressable> : null}
            <Pressable accessibilityLabel="Open settings" accessibilityRole="button" onPress={() => router.push('/settings')} style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}>
              {user?.avatarUrl && !avatarFailed
                ? <Image contentFit="cover" onError={() => setAvatarFailed(true)} source={{ uri: user.avatarUrl }} style={styles.avatar} />
                : <View style={styles.avatarFallback}><Text style={styles.avatarText}>{initials}</Text></View>}
            </Pressable>
          </View>}
        </View>
      </View>

      {inviting ? <InviteDrawer onClose={() => setInviting(false)} onSend={(email, role) => {
        setMembers((prev) => [...prev, { id: `invite-${Date.now()}`, name: email, handle: email.split('@')[0], title: 'Invite sent just now', role, photo: -1, pending: true }]);
        notify(`Invite sent to ${email}`);
      }} /> : null}
      {menu ? <ContextMenu anchor={menu.anchor} items={menu.items} onClose={() => setMenu(null)} /> : null}
      {removing ? <ConfirmDialog action={removing[0]?.pending ? 'Cancel invite' : 'Remove'} onClose={() => setRemoving(null)}
        message={removing[0]?.pending ? `${removing[0].name} won’t be able to join with this invite.` : `${removing.length === 1 ? removing[0].name : people(removing.length)} will lose access to ${team.name}’s shared folders. Their workflows stay with the team.`}
        onConfirm={() => { const ids = new Set(removing.map((m) => m.id)); setMembers((prev) => prev.filter((p) => !ids.has(p.id))); setSelected(new Set()); notify(removing[0]?.pending ? 'Invite cancelled' : `${removing.length === 1 ? removing[0].name : people(removing.length)} removed`); }}
        title={removing[0]?.pending ? 'Cancel invite?' : `Remove ${removing.length === 1 ? removing[0].name : people(removing.length)}?`} /> : null}
    </View>
  );
}

/** Segmented meter like the reference: many slim rounded bars, filled up to the usage. */
function Meter({ pct }: { pct: number }) {
  const bars = 46;
  const filled = Math.round((pct / 100) * bars);
  return <View accessibilityLabel={`${pct}% used`} style={styles.meter}>
    {Array.from({ length: bars }, (_, i) => <View key={i} style={[styles.bar, i < filled ? styles.barOn : null]} />)}
  </View>;
}


function Action({ icon, label, onPress }: { icon: Icon; label: string; onPress: () => void }) {
  return <Pressable accessibilityLabel={label} accessibilityRole="button" onPress={onPress} style={styles.actionWrap}>
    {({ pressed }) => <>
      <View style={[styles.action, pressed && styles.actionPressed]}><IconifyIcon color="#6B6D73" name={icon} size={21} /></View>
      <Text numberOfLines={1} style={styles.actionText}>{label}</Text>
    </>}
  </Pressable>;
}

function MemberRow({ member: m, first, selecting, selected, onPress, onLongPress, onMore }: {
  member: Member; first: boolean; selecting: boolean; selected: boolean; onPress: () => void; onLongPress: () => void; onMore: (x: number, y: number, w: number, h: number) => void;
}) {
  const more = useRef<View>(null);
  const locked = m.you || m.role === 'Owner';
  return <Pressable accessibilityHint={selecting ? undefined : 'Long press to select'} accessibilityLabel={`${m.name}, ${m.role}`}
    accessibilityRole={selecting ? 'checkbox' : 'button'} accessibilityState={selecting ? { checked: selected, disabled: locked } : undefined}
    delayLongPress={320} onLongPress={onLongPress} onPress={onPress} style={({ pressed }) => [styles.row, selected && styles.rowOn, pressed && !selected && styles.rowPressed]}>
    {!first && !selected ? <View style={styles.rowLine} /> : null}
    <Image contentFit="cover" source={PHOTOS[m.photo]} style={[styles.photo, selecting && locked && styles.dim]} />
    <View style={[styles.rowCopy, selecting && locked && styles.dim]}>
      <View style={styles.nameRow}>
        <Text numberOfLines={1} style={styles.rowName}>{m.name}</Text>
      </View>
      <Text numberOfLines={1} style={styles.rowSub}>@{m.handle} · {m.role}</Text>
    </View>
    {selecting
      ? <View style={[styles.check, selected && styles.checkOn, locked && styles.checkLocked]}>{selected ? <IconifyIcon color="#FFFFFF" name="lucide:check" size={14} /> : null}</View>
      : <Pressable accessibilityLabel={`Options for ${m.name}`} hitSlop={8} onPress={() => more.current?.measureInWindow((x, y, w, h) => onMore(x, y, w, h))}
        ref={more} style={({ pressed }) => [styles.more, pressed && styles.morePressed]}>
        <IconifyIcon color="#5E5E63" name="lucide:ellipsis" size={18} />
      </Pressable>}
  </Pressable>;
}

/** Invite awaiting acceptance, laid out exactly like a member row. */
function InviteRow({ member: m, first, onMore }: { member: Member; first: boolean; onMore: (x: number, y: number, w: number, h: number) => void }) {
  const more = useRef<View>(null);
  return <View style={styles.row}>
    {!first ? <View style={styles.rowLine} /> : null}
    <View style={styles.inviteAvatar}><IconifyIcon color="#7A7A80" name="lucide:mail" size={20} /></View>
    <View style={styles.rowCopy}>
      <View style={styles.nameRow}>
        <Text numberOfLines={1} style={styles.rowName}>{m.name}</Text>
      </View>
      <Text numberOfLines={1} style={styles.rowSub}>{m.role} · Invited {m.title.replace('Invite sent ', '')}</Text>
    </View>
    <Pressable accessibilityLabel={`Options for invite to ${m.name}`} hitSlop={8} onPress={() => more.current?.measureInWindow((x, y, w, h) => onMore(x, y, w, h))}
      ref={more} style={({ pressed }) => [styles.more, pressed && styles.morePressed]}>
      <IconifyIcon color="#5E5E63" name="lucide:ellipsis" size={18} />
    </Pressable>
  </View>;
}

const ROLES: { key: InviteRole; icon: Icon; hint: string }[] = [
  { key: 'Admin', icon: 'lucide:shield-check', hint: 'Manage members and workflows' },
  { key: 'Member', icon: 'lucide:user-round', hint: 'Build and edit workflows' },
  { key: 'Viewer', icon: 'lucide:eye', hint: 'View only' },
];

/** Bottom drawer matching the app's picker drawers: email field, role segment and one action. */
function InviteDrawer({ onSend, onClose }: { onSend: (email: string, role: InviteRole) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const anim = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('Member');
  const [focused, setFocused] = useState(false);
  const { height: screenH } = useWindowDimensions();
  useEffect(() => {
    Animated.spring(anim, { toValue: 1, damping: 22, stiffness: 220, mass: 0.9, useNativeDriver: NATIVE }).start();
  }, [anim]);
  const close = (then?: () => void) => {
    Keyboard.dismiss();
    Animated.timing(anim, { toValue: 0, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: NATIVE }).start(() => { onClose(); then?.(); });
  };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, g) => g.dy > 4,
    onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (g.dy > 110 || g.vy > 0.8) { Keyboard.dismiss(); Animated.timing(drag, { toValue: 900, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE }).start(onClose); }
      else Animated.spring(drag, { toValue: 0, damping: 20, stiffness: 300, useNativeDriver: NATIVE }).start();
    },
  })).current;
  const value = email.trim().toLowerCase();
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
  const submit = () => { if (valid) close(() => onSend(value, role)); };
  return <Modal animationType="none" onRequestClose={() => close()} statusBarTranslucent transparent visible>
    <Animated.View style={[styles.scrim, { opacity: anim.interpolate({ inputRange: [0, 1], outputRange: [0, 0.42] }) }]}>
      <Pressable accessibilityLabel="Close" onPress={() => close()} style={{ flex: 1 }} />
    </Animated.View>
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end' }]}>
      <View pointerEvents="box-none">
        <Animated.View style={[styles.drawer, { height: Math.min(screenH * 0.64, 540), marginBottom: Math.max(insets.bottom, 8), transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [700, 0] }) }, { translateY: drag }] }]}>
          <View {...pan.panHandlers} accessibilityHint="Drag down to close" style={styles.grabberZone}><View style={styles.grabber} /></View>
          <View style={styles.drawerHead}>
            <Text accessibilityRole="header" style={styles.drawerTitle}>Invite member</Text>
            <Pressable accessibilityLabel="Close" hitSlop={8} onPress={() => close()} style={({ pressed }) => [styles.drawerClose, pressed && styles.pressed]}>
              <IconifyIcon color={INK} name="lucide:x" size={18} />
            </Pressable>
          </View>

          <Text style={styles.label}>Email address</Text>
          <View style={[styles.field, focused && styles.fieldOn]}>
            <TextInput accessibilityLabel="Email address" autoCapitalize="none" autoComplete="email" autoCorrect={false} cursorColor={INK} inputMode="email"
              keyboardType="email-address" onBlur={() => setFocused(false)} onChangeText={setEmail} onFocus={() => setFocused(true)} onSubmitEditing={() => Keyboard.dismiss()}
              placeholder="name@company.com" placeholderTextColor="#9A9A9A" returnKeyType="done" selectionColor={SELECTION} style={styles.fieldInput} value={email} />
            {email ? <Pressable accessibilityLabel="Clear email" hitSlop={10} onPress={() => setEmail('')} style={styles.searchClear}>
              <IconifyIcon color="#FFFFFF" name="lucide:x" size={11} />
            </Pressable> : null}
          </View>

          <Text style={styles.label}>Role</Text>
          <View accessibilityRole="radiogroup" style={styles.roles}>
            {ROLES.map((r, i) => {
              const on = role === r.key;
              return <Pressable accessibilityRole="radio" accessibilityState={{ checked: on }} key={r.key} onPress={() => { Keyboard.dismiss(); setRole(r.key); }}
                style={({ pressed }) => [styles.roleOption, pressed && styles.rolePressed]}>
                {i > 0 ? <View style={styles.roleLine} /> : null}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.roleTitle, !on && { fontWeight: '500' }]}>{r.key}</Text>
                  <Text numberOfLines={1} style={styles.roleHint}>{r.hint}</Text>
                </View>
                <View style={[styles.roleCheck, on && styles.roleCheckOn]}>{on ? <IconifyIcon color="#FFFFFF" name="lucide:check" size={13} /> : null}</View>
              </Pressable>;
            })}
          </View>

          <Pressable accessibilityRole="button" accessibilityState={{ disabled: !valid }} disabled={!valid} onPress={submit}
            style={({ pressed }) => [styles.sendBtn, !valid && styles.sendOff, pressed && styles.pressed]}>
            <Text style={[styles.sendText, !valid && { color: '#9A9A9F' }]}>Send invite</Text>
          </Pressable>
        </Animated.View>
      </View>
    </View>
  </Modal>;
}

const t = { color: INK, fontFamily: Fonts.sans } as const;
const styles = StyleSheet.create({
  screen: { backgroundColor: '#FFFFFF', flex: 1 },
  content: { alignSelf: 'center', maxWidth: 1244, paddingHorizontal: 16, width: '100%' },
  header: { alignItems: 'center', flexDirection: 'row', height: 56, justifyContent: 'space-between' },
  titleRow: { alignItems: 'center', flex: 1, flexDirection: 'row', marginRight: 100 },
  back: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', borderRadius: 17, borderWidth: 1, height: 34, justifyContent: 'center', marginRight: 10, paddingRight: 1, width: 34 },
  backPressed: { backgroundColor: SURFACE },
  title: { ...t, flexShrink: 1, fontSize: 32, fontWeight: '800', letterSpacing: -1.2 },
  topBar: { left: 0, position: 'absolute', right: 0, top: 0 },
  barTitleWrap: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: 4, marginRight: 12 },
  barBack: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', borderWidth: 1, borderRadius: 17, height: 34, justifyContent: 'center', marginRight: 6, paddingRight: 1, width: 34 },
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

  usage: { backgroundColor: SURFACE, borderCurve: 'continuous', borderRadius: 28, marginTop: 16, paddingBottom: 18, paddingHorizontal: 18, paddingTop: 16 } as object,
  usageTitle: { ...t, fontSize: 15, fontWeight: '600', letterSpacing: -0.2 },
  usageRow: { alignItems: 'flex-end', flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  usageValue: { ...t, fontSize: 34, fontWeight: '500', letterSpacing: -1, lineHeight: 40 },
  usageMeta: { ...t, color: '#5E5E63', fontSize: 13, marginBottom: 6 },
  usageMetaStrong: { color: INK, fontWeight: '700' },
  meter: { flexDirection: 'row', gap: 2.5, height: 12, marginTop: 8 },
  bar: { backgroundColor: '#E2E3E8', borderRadius: 2, flex: 1 },
  barOn: { backgroundColor: ORANGE },
  usageLimit: { ...t, color: MUTED, fontSize: 12.5, marginTop: 12 },
  usageLimitStrong: { color: INK, fontWeight: '600' },

  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  actionWrap: { alignItems: 'center', flex: 1, gap: 8 },
  action: { alignItems: 'center', alignSelf: 'stretch', backgroundColor: SURFACE, borderCurve: 'continuous', borderRadius: 32, height: 64, justifyContent: 'center' } as object,
  actionPressed: { backgroundColor: '#ECECEE', transform: [{ scale: 0.97 }] },
  actionText: { ...t, fontSize: 13.5, fontWeight: '600', letterSpacing: -0.2 },

  list: { marginTop: 22, paddingHorizontal: 2 },
  listHead: { alignItems: 'baseline', flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 4, paddingTop: 16 },
  listTitle: { ...t, fontSize: 17, fontWeight: '600', letterSpacing: -0.3 },
  listMeta: { ...t, color: MUTED, fontSize: 13.5 },
  row: { alignItems: 'center', flexDirection: 'row', gap: 14, marginHorizontal: -16, paddingHorizontal: 16, paddingVertical: 13 } as object,
  rowOn: { backgroundColor: '#EEF3FE' },
  rowPressed: { backgroundColor: '#FAFAFA' },
  dim: { opacity: 0.4 },
  check: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#C9C9CF', borderRadius: 12, borderWidth: 1.5, height: 24, justifyContent: 'center', marginRight: 7, width: 24 },
  checkOn: { backgroundColor: '#2F6BEA', borderColor: '#2F6BEA' },
  checkLocked: { opacity: 0.35 },
  circleOn: { backgroundColor: SURFACE, borderColor: SURFACE },
  circleDark: { backgroundColor: INK, borderColor: INK },
  listSpaced: { marginTop: 30 },
  rowLine: { backgroundColor: '#EDEDEF', height: StyleSheet.hairlineWidth, left: 78, position: 'absolute', right: 16, top: 0 },
  photo: { backgroundColor: '#EDEDEF', borderRadius: 24, height: 48, width: 48 },
  inviteAvatar: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 24, height: 48, justifyContent: 'center', width: 48 },
  rowCopy: { flex: 1, minWidth: 0 },
  nameRow: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  rowName: { ...t, flexShrink: 1, fontSize: 16, fontWeight: '500', letterSpacing: -0.3 },
  rowSub: { ...t, color: MUTED, fontSize: 13, marginTop: 3 },
  badge: { backgroundColor: '#EEF2FE', borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  badgeOwner: { backgroundColor: INK },
  badgeText: { color: '#2F54C8', fontFamily: Fonts.sans, fontSize: 10.5, fontWeight: '700' },
  badgePending: { backgroundColor: '#FFF1EB', borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  badgePendingText: { color: '#E0501B', fontFamily: Fonts.sans, fontSize: 10.5, fontWeight: '700' },
  more: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 19, height: 38, justifyContent: 'center', width: 38 },
  morePressed: { backgroundColor: '#E4E4E7' },
  noMatch: { ...t, color: MUTED, fontSize: 14, paddingBottom: 18, paddingTop: 8 },

  scrim: { ...StyleSheet.absoluteFill, backgroundColor: '#0E0F11' } as object,
  drawer: { backgroundColor: '#FFFFFF', borderCurve: 'continuous', borderRadius: 40, marginHorizontal: 8, paddingBottom: 18, paddingHorizontal: 20, boxShadow: '0 12px 40px rgba(16,17,20,0.16)' } as object,
  grabberZone: { alignItems: 'center', height: 26, justifyContent: 'center', marginBottom: 2, marginHorizontal: -20 },
  grabber: { backgroundColor: '#E4E4E4', borderRadius: 3, height: 5, width: 38 },
  drawerHead: { alignItems: 'center', flexDirection: 'row', gap: 8, height: 40, marginBottom: 14 },
  drawerTitle: { ...t, flex: 1, fontSize: 22, fontWeight: '700', letterSpacing: -0.6 },
  drawerClose: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 17, height: 34, justifyContent: 'center', width: 34 },
  field: { alignItems: 'center', backgroundColor: SURFACE, marginBottom: 18, borderColor: 'transparent', borderRadius: 26, borderWidth: 1.5, flexDirection: 'row', gap: 10, height: 52, paddingLeft: 18, paddingRight: 14 },
  fieldOn: { backgroundColor: '#FFFFFF', borderColor: '#E2E2E6' },
  fieldInput: { ...t, flex: 1, fontSize: 15.5, height: '100%', letterSpacing: -0.1, outlineStyle: 'none' } as object,
  label: { ...t, color: '#6E6E73', fontSize: 13, fontWeight: '500', marginBottom: 8, marginLeft: 6, marginTop: 6 },
  roles: { backgroundColor: SURFACE, borderCurve: 'continuous', borderRadius: 22, overflow: 'hidden' } as object,
  roleOption: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 64, paddingHorizontal: 16, paddingVertical: 12 },
  rolePressed: { backgroundColor: '#EDEDEF' },
  roleLine: { backgroundColor: '#E6E6E9', height: StyleSheet.hairlineWidth, left: 16, position: 'absolute', right: 0, top: 0 },
  roleTitle: { ...t, fontSize: 15.5, fontWeight: '600', letterSpacing: -0.2 },
  roleHint: { ...t, color: MUTED, fontSize: 13, marginTop: 2 },
  roleCheck: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#C9C9CF', borderRadius: 11, borderWidth: 1.5, height: 22, justifyContent: 'center', width: 22 },
  roleCheckOn: { backgroundColor: '#2F6BEA', borderColor: '#2F6BEA' },
  sendBtn: { alignItems: 'center', backgroundColor: '#25262B', borderRadius: 28, flexDirection: 'row', height: 54, justifyContent: 'center', marginTop: 'auto' },
  sendOff: { backgroundColor: '#E4E4E7' },
  sendText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 15.5, fontWeight: '600', letterSpacing: -0.2 },
});
