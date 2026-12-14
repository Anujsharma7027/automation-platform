import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { BlurTargetView, BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import Svg, { Circle, ClipPath, Defs, FeGaussianBlur, Filter, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/auth-context';
import { BOTTOM_NAV_SPACE, BottomNav } from '@/components/bottom-nav';
import { IconifyIcon } from '@/components/iconify-icon';
import { Fonts } from '@/constants/theme';

type Icon = `${string}:${string}`;
type Paper = 'white' | 'yellow' | 'red';
type Scope = 'personal' | 'team' | 'shared';
type Folder = { id: string; name: string; count: number; owner: string; ownerColor: string; apps: Icon[]; papers: Paper[]; scope: Scope };

const INK = '#111111';
const SURFACE = '#F5F5F5';
const MUTED = '#8A8A8A';
const NATIVE = Platform.OS !== 'web';
const SCOPES: { key: Scope | 'all'; label: string; hint: string; icon: Icon }[] = [
  { key: 'all', label: 'All folders', hint: 'Everything you can access', icon: 'lucide:layout-grid' },
  { key: 'personal', label: 'Personal', hint: 'Folders you created', icon: 'lucide:user' },
  { key: 'team', label: 'Team', hint: 'Shared across your workspace', icon: 'lucide:users' },
  { key: 'shared', label: 'Shared with me', hint: 'Owned by other people', icon: 'lucide:share-2' },
];

// UI-only sample data until folders are backed by the API.
const FOLDERS: Folder[] = [
  { id: 'marketing', name: 'Marketing', count: 4, scope: 'personal', owner: 'Personal', ownerColor: '#8A8A8A', apps: ['logos:google-gmail', 'logos:slack-icon'], papers: ['white', 'white'] },
  { id: 'social', name: 'Social Media', count: 12, scope: 'team', owner: 'Acme Inc.', ownerColor: '#2F54C8', apps: ['logos:slack-icon', 'logos:discord-icon', 'logos:notion-icon', 'logos:notion-icon'], papers: ['red', 'yellow', 'white'] },
  { id: 'sales', name: 'Sales', count: 5, scope: 'shared', owner: 'Sarah Kim', ownerColor: '#2F54C8', apps: ['logos:airtable', 'logos:google-calendar'], papers: ['yellow'] },
  { id: 'ops', name: 'Operations', count: 2, scope: 'personal', owner: 'Personal', ownerColor: '#8A8A8A', apps: ['logos:google-drive-2020'], papers: ['white'] },
  { id: 'dev', name: 'Engineering', count: 7, scope: 'team', owner: 'Acme Inc.', ownerColor: '#2F54C8', apps: ['logos:github-icon', 'logos:webhooks'], papers: ['white'] },
  { id: 'ai', name: 'AI Content', count: 3, scope: 'shared', owner: 'Daniel R.', ownerColor: '#8A8A8A', apps: ['logos:openai-icon'], papers: ['yellow'] },
];

export function WorkflowsScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { width } = useWindowDimensions();
  const blurTarget = useRef<View>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [focused, setFocused] = useState(false);
  const searchRef = useRef<TextInput>(null);
  const touchInSearch = useRef(false);
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => { searchRef.current?.blur(); setFocused(false); });
    return () => sub.remove();
  }, []);
  const blurSearch = () => {
    if (touchInSearch.current) { touchInSearch.current = false; return; }
    if (!focused && !searchRef.current?.isFocused()) return;
    searchRef.current?.blur(); Keyboard.dismiss(); setFocused(false);
  };

  const [all, setAll] = useState<Folder[]>(FOLDERS);
  const [scope, setScope] = useState<Scope | 'all'>('all');
  const [sheet, setSheet] = useState<'create' | 'filter' | null>(null);
  const initials = user?.name?.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase() || 'U';
  const q = search.trim().toLowerCase();
  const scoped = scope === 'all' ? all : all.filter((f) => f.scope === scope);
  const folders = q ? scoped.filter((f) => f.name.toLowerCase().includes(q) || f.owner.toLowerCase().includes(q)) : scoped;
  const cardW = (Math.min(width, 1244) - 32 - 14) / 2;

  return (
    <View onTouchStart={blurSearch} style={styles.screen}>
      <BlurTargetView ref={blurTarget} style={styles.screen}>
        <ScrollView contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 10) + BOTTOM_NAV_SPACE + 8, paddingTop: Math.max(insets.top, 16) }}
          keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" onScrollBeginDrag={blurSearch} showsVerticalScrollIndicator={false}>
          <View style={styles.content}>
            <View style={styles.header}>
              <Text accessibilityRole="header" style={styles.title}>Workflows</Text>
              <View style={styles.headerActions}>
                <Pressable accessibilityLabel="New folder" accessibilityRole="button" onPress={() => setSheet('create')} style={({ pressed }) => [styles.circle, pressed && styles.pressed]}>
                  <IconifyIcon color={INK} name="lucide:folder-plus" size={17} />
                </Pressable>
                <Pressable accessibilityLabel={scope === 'all' ? 'Filter folders' : 'Filter folders, 1 applied'} accessibilityRole="button" onPress={() => setSheet('filter')}
                  style={({ pressed }) => [styles.circle, scope !== 'all' && styles.circleOn, pressed && styles.pressed]}>
                  <IconifyIcon color={INK} name="lucide:list-filter" size={18} />
                  {scope !== 'all' ? <View pointerEvents="none" style={styles.filterDot} /> : null}
                </Pressable>
                <Pressable accessibilityLabel="Open settings" accessibilityRole="button" onPress={() => router.push('/settings')} style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}>
                  {user?.avatarUrl && !avatarFailed
                    ? <Image contentFit="cover" onError={() => setAvatarFailed(true)} source={{ uri: user.avatarUrl }} style={styles.avatar} />
                    : <View style={styles.avatarFallback}><Text style={styles.avatarText}>{initials}</Text></View>}
                </Pressable>
              </View>
            </View>

            <Pressable onPress={() => searchRef.current?.focus()} onPressIn={() => setFocused(true)}
              onTouchStart={() => { touchInSearch.current = true; setFocused(true); }} style={[styles.search, focused && styles.searchFocused]}>
              <IconifyIcon color={focused ? INK : '#9A9A9A'} name="lucide:search" size={18} />
              <TextInput accessibilityLabel="Search folders" autoCorrect={false} onBlur={() => setFocused(false)} onChangeText={setSearch} onFocus={() => setFocused(true)}
                placeholder="Search folders" placeholderTextColor="#9A9A9A" ref={searchRef} returnKeyType="search" selectionColor={INK} style={styles.searchInput} value={search} />
              {search ? <Pressable accessibilityLabel="Clear search" hitSlop={10} onPress={() => setSearch('')} style={styles.searchClear}>
                <IconifyIcon color="#FFFFFF" name="lucide:x" size={11} />
              </Pressable> : null}
            </Pressable>

            {folders.length ? <View style={styles.grid}>
              {folders.map((f) => <FolderCard folder={f} key={f.id} width={cardW} />)}
            </View> : <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No folders found</Text>
              <Text style={styles.emptyText}>{q ? 'Try another name or owner.' : 'Nothing here yet for this filter.'}</Text>
              {scope !== 'all' ? <Pressable onPress={() => setScope('all')} style={({ pressed }) => [styles.emptyBtn, pressed && styles.pressed]}>
                <Text style={styles.emptyBtnText}>Show all folders</Text>
              </Pressable> : null}
            </View>}
          </View>
        </ScrollView>
      </BlurTargetView>
      <BottomNav blurTarget={blurTarget} initial="workflows" />
      {sheet === 'create' ? <CreateFolderModal existing={all.map((f) => f.name)} onClose={() => setSheet(null)} onCreate={(name) => {
        setAll((prev) => [{ id: `f-${Date.now()}`, name, count: 0, owner: 'Personal', ownerColor: MUTED, apps: [], papers: ['white'], scope: 'personal' }, ...prev]);
        if (scope !== 'all' && scope !== 'personal') setScope('all');
        setSearch('');
      }} /> : null}
      {sheet === 'filter' ? <FilterMenu onClose={() => setSheet(null)} onSelect={setScope} value={scope} /> : null}
    </View>
  );
}

function CreateFolderModal({ existing, onCreate, onClose }: { existing: string[]; onCreate: (name: string) => void; onClose: () => void }) {
  const anim = useRef(new Animated.Value(0)).current;
  // Snapshot names on open so the folder we just created never counts as a duplicate while closing.
  const [names] = useState(() => existing.map((n) => n.toLowerCase()));
  const [name, setName] = useState('');
  const [focused, setFocused] = useState(true);
  const closing = useRef(false);
  useEffect(() => {
    Animated.spring(anim, { toValue: 1, damping: 22, stiffness: 300, mass: 0.8, useNativeDriver: NATIVE }).start();
  }, [anim]);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    Keyboard.dismiss();
    Animated.timing(anim, { toValue: 0, duration: 150, easing: Easing.in(Easing.quad), useNativeDriver: NATIVE }).start(onClose);
  };
  const trimmed = name.trim().replace(/\s+/g, ' ');
  const taken = names.includes(trimmed.toLowerCase());
  const valid = trimmed.length > 0 && !taken;
  const submit = () => { if (!valid || closing.current) return; onCreate(trimmed); close(); };
  return <Modal animationType="none" onRequestClose={close} statusBarTranslucent transparent visible>
    <Animated.View style={[styles.scrim, { opacity: anim.interpolate({ inputRange: [0, 1], outputRange: [0, 0.38] }) }]} />
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalWrap}>
      <Pressable accessibilityLabel="Close" onPress={close} style={StyleSheet.absoluteFill} />
      <Animated.View accessibilityViewIsModal style={[styles.modal, { opacity: anim, transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] }]}>
        <Text accessibilityRole="header" style={styles.modalTitle}>New folder</Text>
        <View style={[styles.nameField, focused && styles.nameFieldOn, taken && styles.nameFieldError]}>
          <IconifyIcon color={focused ? INK : '#9A9A9A'} name="lucide:folder" size={18} />
          <TextInput accessibilityLabel="Folder name" autoFocus maxLength={40} onBlur={() => setFocused(false)} onChangeText={setName} onFocus={() => setFocused(true)}
            onSubmitEditing={submit} placeholder="Folder name" placeholderTextColor="#9A9A9A" returnKeyType="done" selectionColor={INK} style={styles.nameInput} value={name} />
        </View>
        {taken ? <Text style={styles.fieldError}>A folder with this name already exists.</Text> : null}
        <View style={styles.modalActions}>
          <Pressable accessibilityRole="button" onPress={close} style={({ pressed }) => [styles.textBtn, pressed && styles.pressed]}>
            <Text style={styles.textBtnLabel}>Cancel</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: !valid }} disabled={!valid} onPress={submit}
            style={({ pressed }) => [styles.createBtn, !valid && styles.createOff, pressed && styles.pressed]}>
            <Text style={[styles.createLabel, !valid && { color: '#9A9A9F' }]}>Create</Text>
          </Pressable>
        </View>
      </Animated.View>
    </KeyboardAvoidingView>
  </Modal>;
}

/** Frosted dropdown matching the Activity page filter menu; closes on any outside tap. */
function FilterMenu({ value, onSelect, onClose }: { value: Scope | 'all'; onSelect: (s: Scope | 'all') => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(anim, { damping: 20, mass: 0.7, stiffness: 320, toValue: 1, useNativeDriver: NATIVE }).start();
  }, [anim]);
  const close = (then?: () => void) =>
    Animated.timing(anim, { duration: 120, easing: Easing.in(Easing.quad), toValue: 0, useNativeDriver: NATIVE }).start(() => { onClose(); then?.(); });
  return <Modal animationType="none" onRequestClose={() => close()} transparent visible>
    <Pressable accessibilityLabel="Close menu" onPress={() => close()} style={StyleSheet.absoluteFill} />
    <Animated.View style={[styles.menu, { top: Math.max(insets.top, 16) + 52, opacity: anim, transform: [
      { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] }) },
      { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
    ] }]}>
      {Platform.OS === 'ios' ? <BlurView intensity={40} style={StyleSheet.absoluteFill} tint="light" /> : null}
      {SCOPES.map((o) => {
        const active = o.key === value;
        return <Pressable accessibilityRole="menuitem" accessibilityState={{ selected: active }} key={o.key} onPress={() => close(() => onSelect(o.key))}
          style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}>
          <IconifyIcon color="#141518" name={o.icon} size={19} />
          <Text style={styles.menuText}>{o.label}</Text>
          {active ? <IconifyIcon color="#141518" name="lucide:check" size={16} /> : null}
        </Pressable>;
      })}
    </Animated.View>
  </Modal>;
}

// Folder artwork in a 200 x 222 viewBox; the front has a soft raised tab on the left.
const FRONT_PATH = 'M0,70 Q0,50 20,50 L68,50 C82,50 84,70 98,70 L176,70 Q200,70 200,94 L200,194 Q200,222 172,222 L28,222 Q0,222 0,194 Z';
const PAPER_PATH = 'M10,0 L71,0 L97,26 L97,100 Q97,110 87,110 L10,110 Q0,110 0,100 L0,10 Q0,0 10,0 Z';
const FOLD_PATH = 'M71,0 L71,16 Q71,26 81,26 L97,26 Z';
const PAPER_COLORS: Record<Paper, { fill: string; fold: string; line: string; edge: string }> = {
  white: { fill: '#FFFFFF', fold: '#ECECEF', line: '#ECECEF', edge: '#DADADF' },
  yellow: { fill: '#FCDB76', fold: '#F2C043', line: '#E8B62E', edge: '#E3B955' },
  red: { fill: '#F8B6B1', fold: '#F0A39C', line: 'rgba(160,40,30,0.14)', edge: '#EFA49D' },
};
type Placed = { kind: Paper; x: number; y: number; rot: number };
function placements(papers: Paper[]): Placed[] {
  // A small sheet always sits on the left (the one carrying the green check).
  const base: Placed = { kind: 'white', x: 14, y: 26, rot: -4 };
  if (papers.length >= 3) return [{ kind: papers[0], x: 10, y: 28, rot: -8 }, { kind: papers[1], x: 52, y: 4, rot: -2 }, { kind: papers[2], x: 94, y: 22, rot: 9 }];
  if (papers.length === 2) return [{ ...base, kind: papers[0] }, { kind: papers[1], x: 60, y: 8, rot: 8 }];
  return [base, papers[0] === 'yellow' ? { kind: 'yellow', x: 58, y: 6, rot: 0 } : { kind: papers[0], x: 68, y: 12, rot: 6 }];
}

function PaperArt({ p, glyph }: { p: Placed; glyph: boolean }) {
  const c = PAPER_COLORS[p.kind];
  return (
    <G transform={`translate(${p.x} ${p.y}) rotate(${p.rot} 44 52)`}>
      <Path d={PAPER_PATH} fill={c.fill} stroke={c.edge} strokeLinejoin="round" strokeWidth={0.9} />
      <Path d={FOLD_PATH} fill={c.fold} stroke={c.edge} strokeLinejoin="round" strokeWidth={0.9} />
      {glyph && p.kind === 'white' ? <Path d="M21,13 L15,19 L21,25" fill="none" stroke="#9E9EA4" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} /> : null}
      {glyph && p.kind === 'yellow' ? <G>
 <Circle cx={18} cy={17} fill="#C1961F" r={8} />
        <Path d="M14.2,17.2 L17,20 L21.8,14.6" fill="none" stroke="#F6D274" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} />
      </G> : null}
      {glyph && p.kind === 'red' ? <G>
        <Path d="M18,10 L25,23 L11,23 Z" fill="#E5463C" strokeLinejoin="round" />
        <Path d="M18,14.5 L18,18" stroke="#FFFFFF" strokeLinecap="round" strokeWidth={1.6} />
      </G> : null}
      <Path d="M22,49 L77,49 M28,59 L64,59" stroke={c.line} strokeLinecap="round" strokeWidth={4.5} />
    </G>
  );
}

function FolderArt({ id, papers, width }: { id: string; papers: Paper[]; width: number }) {
  const placed = placements(papers);
  const clip = `front-${id}`;
  const blur = `blur-${id}`;
  const glass = `glass-${id}`;
  return (
    <Svg height={width * 1.11} viewBox="0 0 200 222" width={width}>
      <Defs>
        <ClipPath id={clip}><Path d={FRONT_PATH} /></ClipPath>
        <Filter height="160%" id={blur} width="160%" x="-30%" y="-30%"><FeGaussianBlur stdDeviation={9} /></Filter>
        <LinearGradient id={glass} x1="0" x2="0" y1="0" y2="1">
          <Stop offset="0" stopColor="#F6F6F8" stopOpacity={0.78} />
          <Stop offset="1" stopColor="#EFEFF2" stopOpacity={0.96} />
        </LinearGradient>
      </Defs>
      {placed.map((p, i) => <PaperArt glyph={i > 0 || papers.length >= 3} key={i} p={p} />)}
      {papers.length < 3 ? <><Circle cx={31} cy={44} fill="#2DD55B" r={8} />
      <Path d="M27.3,44.2 L30,47 L34.8,41.4" fill="none" stroke="#FFFFFF" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} /></> : null}
      {/* Frosted glass: a blurred copy of the papers, seen through the front. */}
      <G clipPath={`url(#${clip})`}>
        <Rect fill="#F4F4F6" height={222} width={200} />
        <G filter={`url(#${blur})`}>{placed.map((p, i) => <PaperArt glyph={false} key={i} p={p} />)}</G>
      </G>
      <Path d={FRONT_PATH} fill={`url(#${glass})`} />
    </Svg>
  );
}

function FolderCard({ folder, width }: { folder: Folder; width: number }) {
  return (
    <Pressable accessibilityLabel={`${folder.name}, ${folder.count} workflows, owned by ${folder.owner}`} accessibilityRole="button"
      style={({ pressed }) => [{ width }, pressed && { transform: [{ scale: 0.97 }] }]}>
      <View style={{ height: width * 1.11, width }}>
        <FolderArt id={folder.id} papers={folder.papers} width={width} />
        <Text ellipsizeMode="tail" numberOfLines={1}
          style={[styles.owner, { color: folder.ownerColor, maxWidth: width - 14 - 15 - 12 - Math.min(folder.apps.length, 2) * 30 }]}>{folder.owner}</Text>
        <View style={styles.logos}>
          {folder.apps.slice(0, 2).map((icon) => <IconifyIcon key={icon} name={icon} size={22} />)}
        </View>
      </View>
      <View style={styles.label}>
        <Text numberOfLines={1} style={styles.name}>{folder.name}</Text>
        <View style={styles.count}><Text style={styles.countText}>{folder.count}</Text></View>
      </View>
    </Pressable>
  );
}

const t = { color: INK, fontFamily: Fonts.sans } as const;
const styles = StyleSheet.create({
  screen: { backgroundColor: '#FFFFFF', flex: 1 },
  content: { alignSelf: 'center', maxWidth: 1244, paddingHorizontal: 16, width: '100%' },
  header: { alignItems: 'center', flexDirection: 'row', height: 56, justifyContent: 'space-between' },
  title: { ...t, fontSize: 32, fontWeight: '800', letterSpacing: -1.2 },
  headerActions: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  circle: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', borderRadius: 17, borderWidth: 1, height: 34, justifyContent: 'center', width: 34 },
  avatar: { borderRadius: 17, height: 34, overflow: 'hidden', width: 34 },
  avatarFallback: { alignItems: 'center', backgroundColor: '#1D1D1F', borderRadius: 17, height: 34, justifyContent: 'center', width: 34 },
  avatarText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 12, fontWeight: '700' },
  pressed: { opacity: 0.6 },
  circleOn: { backgroundColor: SURFACE, borderColor: SURFACE },
  filterDot: { backgroundColor: '#2F6BEA', borderColor: '#FFFFFF', borderRadius: 5, borderWidth: 2, height: 10, position: 'absolute', right: -1, top: -1, width: 10 },

  scrim: { ...StyleSheet.absoluteFill, backgroundColor: '#0E0F11' } as object,
  modalWrap: { alignItems: 'center', flex: 1, justifyContent: 'center', padding: 20 },
  modal: {
    backgroundColor: '#FFFFFF', borderCurve: 'continuous', borderRadius: 20, maxWidth: 340, padding: 18, paddingTop: 20, width: '100%',
    boxShadow: '0 12px 40px rgba(16,17,20,0.16)',
  } as object,
  modalTitle: { ...t, fontSize: 19, fontWeight: '700', letterSpacing: -0.4, marginBottom: 14, paddingHorizontal: 2 },
  modalActions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  nameField: { alignItems: 'center', backgroundColor: SURFACE, borderColor: 'transparent', borderRadius: 12, borderWidth: 1, flexDirection: 'row', gap: 10, height: 46, paddingHorizontal: 14 },
  nameFieldOn: { backgroundColor: '#FFFFFF', borderColor: '#E2E2E6' },
  nameFieldError: { borderColor: '#F2B8BA' },
  nameInput: { ...t, flex: 1, fontSize: 15.5, height: '100%', letterSpacing: -0.1, outlineStyle: 'none' } as object,
  fieldError: { ...t, color: '#D93D42', fontSize: 12.5, marginTop: 6, paddingHorizontal: 2 },
  textBtn: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 12, flex: 1, height: 44, justifyContent: 'center' },
  textBtnLabel: { ...t, fontSize: 15.5, fontWeight: '600', letterSpacing: -0.2 },
  createBtn: { alignItems: 'center', backgroundColor: '#25262B', borderRadius: 12, flex: 1, height: 44, justifyContent: 'center' },
  createOff: { backgroundColor: '#E4E4E7' },
  createLabel: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 15.5, fontWeight: '600', letterSpacing: -0.2 },
  menu: {
    backgroundColor: 'rgba(255,255,255,0.93)', borderRadius: 16, minWidth: 196, overflow: 'hidden', paddingVertical: 6, position: 'absolute', right: 16,
    boxShadow: '0 4px 18px rgba(20,22,26,0.10), 0 1px 4px rgba(20,22,26,0.05)',
    transformOrigin: 'top right',
    ...Platform.select({ web: { backdropFilter: 'blur(12px)' }, default: {} }),
  } as object,
  menuItem: { alignItems: 'center', borderRadius: 10, flexDirection: 'row', gap: 12, height: 44, marginHorizontal: 6, paddingLeft: 12, paddingRight: 14 },
  menuItemPressed: { backgroundColor: 'rgba(20,21,24,0.04)' },
  menuText: { color: '#141518', flex: 1, fontFamily: Fonts.sans, fontSize: 15, letterSpacing: -0.1 },
  emptyBtn: { backgroundColor: SURFACE, borderRadius: 20, marginTop: 16, paddingHorizontal: 18, paddingVertical: 10 },
  emptyBtnText: { ...t, fontSize: 14, fontWeight: '600' },

  search: { alignItems: 'center', backgroundColor: SURFACE, borderColor: 'transparent', borderRadius: 24, borderWidth: 1.5, flexDirection: 'row', gap: 10, height: 48, marginTop: 12, paddingLeft: 16, paddingRight: 12 },
  searchFocused: { backgroundColor: '#FFFFFF', borderColor: '#E2E2E6' },
  searchInput: { ...t, flex: 1, fontSize: 15.5, height: '100%', letterSpacing: -0.1, outlineStyle: 'none' } as object,
  searchClear: { alignItems: 'center', backgroundColor: '#B8B8B8', borderRadius: 9, height: 18, justifyContent: 'center', width: 18 },

  grid: { columnGap: 14, flexDirection: 'row', flexWrap: 'wrap', marginTop: 22, rowGap: 26 },
  owner: { bottom: 16, fontFamily: Fonts.serif, fontSize: 10.5, fontStyle: 'italic', left: 14, letterSpacing: -0.3, opacity: 0.8, position: 'absolute' },
  logos: { alignItems: 'center', bottom: 15, flexDirection: 'row', gap: 8, position: 'absolute', right: 15 },

  label: { alignItems: 'center', flexDirection: 'row', gap: 6, justifyContent: 'center', marginTop: 10 },
  name: { ...t, flexShrink: 1, fontSize: 14.5, fontWeight: '600', letterSpacing: -0.25 },
  count: { alignItems: 'center', backgroundColor: '#EDEDEF', borderRadius: 6, minWidth: 22, paddingHorizontal: 6, paddingVertical: 2 },
  countText: { ...t, color: '#3A3A3C', fontSize: 11.5, fontWeight: '600' },

  empty: { alignItems: 'center', paddingVertical: 60 },
  emptyTitle: { ...t, fontSize: 17, fontWeight: '600' },
  emptyText: { ...t, color: '#8A8A8A', fontSize: 14, marginTop: 4 },
});
