import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, BackHandler, Easing, Modal, Platform, Pressable, RefreshControl, ScrollView, SectionList,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ApiError, HistoryPage, HistoryQuery, HistoryRun, HistoryStatus, integrationsApi, RunStepRecord, Workflow, WorkflowRun, workflowsApi,
} from '@/auth/auth-api';
import { useAuth } from '@/auth/auth-context';
import { IconifyIcon } from '@/components/iconify-icon';
import { Fonts } from '@/constants/theme';

type Icon = `${string}:${string}`;
type DatePreset = 'any' | 'today' | 'yesterday' | '7d' | '30d' | 'custom';
type DateFilter = { key: DatePreset; from?: string; to?: string };

const INK = '#111111';
const SURFACE = '#F5F5F5';
const MUTED = '#8A8A8A';
const NATIVE = Platform.OS !== 'web';
const PAGE_SIZE = 25;
const POLL_MS = 5000;

const STATUS: Record<'succeeded' | 'failed' | 'running', { label: string; color: string; bg: string; icon: Icon }> = {
  succeeded: { label: 'Success', color: '#1F8A5B', bg: '#E8F5EE', icon: 'lucide:check' },
  failed: { label: 'Error', color: '#D93D42', bg: '#FDECEC', icon: 'lucide:x' },
  running: { label: 'Running', color: '#B87700', bg: '#FFF4DE', icon: 'lucide:loader' },
};
const STEP_STATUS: Record<RunStepRecord['status'], { label: string; color: string; icon: Icon }> = {
  succeeded: { label: 'Success', color: '#1F8A5B', icon: 'lucide:circle-check' },
  failed: { label: 'Error', color: '#D93D42', icon: 'lucide:circle-x' },
  running: { label: 'Running', color: '#B87700', icon: 'lucide:loader' },
  pending: { label: 'Waiting', color: '#A0A0A0', icon: 'lucide:circle-dashed' },
  skipped: { label: 'Skipped', color: '#A0A0A0', icon: 'lucide:circle-slash' },
};
// Runs are kept for 30 days, so presets stop there (like Zapier's history ranges).
const DATE_PRESETS: { key: Exclude<DatePreset, 'custom'>; label: string }[] = [
  { key: 'any', label: 'Any time' },
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
];
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
const shortDate = (d: Date) => d.toLocaleDateString([], { month: 'short', day: 'numeric' });

function dateBounds(filter: DateFilter): { from?: Date; to?: Date } {
  const now = new Date();
  const days = (n: number) => new Date(startOfDay(now).getTime() - n * 86_400_000);
  switch (filter.key) {
    case 'today': return { from: startOfDay(now) };
    case 'yesterday': return { from: days(1), to: new Date(startOfDay(now).getTime() - 1) };
    case '7d': return { from: days(6) };
    case '30d': return { from: days(29) };
    case 'custom': return { from: filter.from ? startOfDay(new Date(filter.from)) : undefined, to: filter.to ? endOfDay(new Date(filter.to)) : undefined };
    default: return {};
  }
}

function dateLabel(filter: DateFilter) {
  if (filter.key === 'custom' && filter.from) {
    const from = new Date(filter.from);
    const to = filter.to ? new Date(filter.to) : from;
    return from.toDateString() === to.toDateString() ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)}`;
  }
  return filter.key === 'any' ? 'Date' : DATE_PRESETS.find((p) => p.key === filter.key)!.label;
}

const runState = (run: WorkflowRun): 'succeeded' | 'failed' | 'running' => (run.status === 'queued' || run.status === 'running' ? 'running' : run.status);
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const fullDate = (iso: string) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

function dayLabel(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((start(today) - start(date)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return date.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
}

function duration(run: WorkflowRun) {
  if (!run.startedAt || !run.finishedAt) return null;
  const ms = new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime();
  if (ms < 1000) return `${Math.max(ms, 1)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.round(ms / 60_000)} min`;
}

function prettyOperation(operation: string) {
  return operation.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

/** App key -> icon/name from the integrations catalog (loaded once, cached by the API layer). */
function useAppCatalog() {
  const [apps, setApps] = useState<Record<string, { name: string; icon: Icon }>>({});
  useEffect(() => {
    let alive = true;
    integrationsApi.catalog().then((list) => {
      if (alive) setApps(Object.fromEntries(list.map((app) => [app.key, { name: app.name, icon: app.icon as Icon }])));
    }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  return apps;
}

export function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const apps = useAppCatalog();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [status, setStatus] = useState<HistoryStatus | undefined>();
  const [date, setDate] = useState<DateFilter>({ key: 'any' });
  const [workflowIds, setWorkflowIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState<HistoryPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [sheet, setSheet] = useState<'status' | 'date' | 'workflows' | 'folders' | null>(null);
  const [openRun, setOpenRun] = useState<HistoryRun | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [replaying, setReplaying] = useState(false);
  const [toast, setToast] = useState('');
  const request = useRef(0);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (selected.size) { setSelected(new Set()); return true; }
      if (router.canGoBack()) router.back(); else router.replace('/activity');
      return true;
    });
    return () => sub.remove();
  }, [selected.size]);

  useEffect(() => { workflowsApi.list().then(setWorkflows).catch(() => undefined); }, []);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const query = useMemo<HistoryQuery>(() => {
    const { from, to } = dateBounds(date);
    return {
      status, search: debounced || undefined, limit: PAGE_SIZE,
      workflowIds: workflowIds.length ? workflowIds.join(',') : undefined,
      from: from?.toISOString(), to: to?.toISOString(),
    };
  }, [status, debounced, date, workflowIds]);

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'silent' = 'initial') => {
    const mine = ++request.current;
    if (mode === 'initial') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    try {
      const next = await workflowsApi.history(query);
      if (mine !== request.current) return;
      setPage(next);
      setError('');
    } catch (caught) {
      if (mine === request.current && mode !== 'silent') setError(caught instanceof Error ? caught.message : 'History could not be loaded.');
    } finally {
      if (mine === request.current) { setLoading(false); setRefreshing(false); }
    }
  }, [query]);

  useEffect(() => { void load('initial'); }, [load]);

  // Keep in-progress runs live, like Zapier's auto-updating history.
  const hasRunning = page?.runs.some((run) => runState(run) === 'running') ?? false;
  useEffect(() => {
    if (!hasRunning) return;
    const timer = setInterval(() => void load('silent'), POLL_MS);
    return () => clearInterval(timer);
  }, [hasRunning, load]);

  const loadMore = async () => {
    if (!page?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    const mine = request.current;
    try {
      const next = await workflowsApi.history({ ...query, before: page.nextCursor });
      if (mine !== request.current) return;
      setPage((prev) => (prev ? { ...next, runs: [...prev.runs, ...next.runs.filter((run) => !prev.runs.some((p) => p.id === run.id))] } : next));
    } catch { /* keep what is shown; the user can scroll again */ } finally {
      setLoadingMore(false);
    }
  };

  const showToast = (message: string) => {
    setToast(message);
    setTimeout(() => setToast(''), 2600);
  };

  const replay = async (runs: HistoryRun[]) => {
    setReplaying(true);
    const results = await Promise.allSettled(runs.map((run) => workflowsApi.replay(run.workflowId, run.id)));
    setReplaying(false);
    setSelected(new Set());
    const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    if (failed.length === runs.length) {
      const reason = failed[0]?.reason;
      showToast(reason instanceof ApiError || reason instanceof Error ? reason.message : 'Replay failed.');
    } else {
      showToast(failed.length ? `Replaying ${runs.length - failed.length} of ${runs.length} runs` : runs.length === 1 ? 'Replay started' : `Replaying ${runs.length} runs`);
    }
    void load('silent');
  };

  const sections = useMemo(() => {
    const groups: { title: string; data: HistoryRun[] }[] = [];
    for (const run of page?.runs ?? []) {
      const title = dayLabel(run.createdAt);
      const last = groups[groups.length - 1];
      if (last?.title === title) last.data.push(run); else groups.push({ title, data: [run] });
    }
    return groups;
  }, [page]);

  const counts = page?.counts;
  const finished = counts ? counts.succeeded + counts.failed : 0;
  const successRate = finished ? Math.round((counts!.succeeded / finished) * 100) : null;
  const selectedRuns = page?.runs.filter((run) => selected.has(run.id)) ?? [];
  const initials = user?.name?.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase() || 'U';
  const anyFilter = !!status || date.key !== 'any' || workflowIds.length > 0;
  const workflowLabel = workflowIds.length === 1 ? workflows.find((w) => w.id === workflowIds[0])?.name ?? '1 workflow' : `${workflowIds.length} workflows`;
  const clearFilters = () => { setStatus(undefined); setDate({ key: 'any' }); setWorkflowIds([]); };
  const toggleSelect = (run: HistoryRun) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(run.id)) next.delete(run.id); else next.add(run.id);
    return next;
  });

  const header = <View>
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>History</Text>
      <Pressable accessibilityLabel="Open settings" accessibilityRole="button" onPress={() => router.push('/settings')}
        style={({ pressed }) => [styles.avatarButton, pressed && styles.pressed]}>
        {user?.avatarUrl && !avatarFailed
          ? <Image contentFit="cover" onError={() => setAvatarFailed(true)} source={{ uri: user.avatarUrl }} style={styles.avatarImage} />
          : <View style={styles.avatarFallback}><Text style={styles.avatarText}>{initials}</Text></View>}
      </Pressable>
    </View>

    <View style={styles.search}>
      <IconifyIcon color={MUTED} name="lucide:search" size={17} />
      <TextInput accessibilityLabel="Search runs by workflow" autoCorrect={false} onChangeText={setSearch} placeholder="Search by workflow name"
        placeholderTextColor="#A3A3A3" returnKeyType="search" style={styles.searchInput} value={search} />
      {search ? <Pressable accessibilityLabel="Clear search" hitSlop={8} onPress={() => setSearch('')}>
        <IconifyIcon color={MUTED} name="lucide:circle-x" size={16} />
      </Pressable> : null}
    </View>

    <ScrollView contentContainerStyle={styles.filterBar} horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
      <FilterChip active={!!status} icon="lucide:circle-check" label={status ? STATUS[status].label : 'Status'} onPress={() => setSheet('status')} />
      <FilterChip active={date.key !== 'any'} icon="lucide:calendar" label={dateLabel(date)} onPress={() => setSheet('date')} />
      <FilterChip active={workflowIds.length > 0} icon="lucide:workflow" label={workflowIds.length ? workflowLabel : 'Workflows'} onPress={() => setSheet('workflows')} />
      <FilterChip active={false} icon="lucide:folder" label="Folders" onPress={() => setSheet('folders')} />
      {anyFilter ? <Pressable accessibilityRole="button" hitSlop={6} onPress={clearFilters} style={({ pressed }) => [styles.clearChip, pressed && styles.pressed]}>
        <Text style={styles.clearChipText}>Clear all</Text>
      </Pressable> : null}
    </ScrollView>

    <View style={styles.stats}>
      <StatCell label="Runs" value={counts ? counts.total.toLocaleString() : '–'} />
      <View style={styles.statsDivider} />
      <StatCell label="Successful" tone={STATUS.succeeded.color} value={counts ? counts.succeeded.toLocaleString() : '–'} />
      <View style={styles.statsDivider} />
      <StatCell label="Failed" tone={STATUS.failed.color} value={counts ? counts.failed.toLocaleString() : '–'} />
      <View style={styles.statsDivider} />
      <StatCell label="Success rate" value={successRate === null ? '–' : `${successRate}%`} />
    </View>
  </View>;

  return (
    <View style={styles.screen}>
      <SectionList
        ListEmptyComponent={loading ? <View style={styles.state}><ActivityIndicator color={INK} /></View>
          : error ? <EmptyState action="Try again" icon="lucide:cloud-off" onAction={() => void load('initial')} text={error} title="Couldn’t load history" />
          : anyFilter || debounced ? <EmptyState action="Clear filters" icon="lucide:search-x" onAction={() => { clearFilters(); setSearch(''); }} text="No runs match these filters. Try a wider time range or another workflow." title="No matching runs" />
          : <EmptyState icon="lucide:history" text="Each time one of your workflows runs, it shows up here with its data and result." title="No runs yet" />}
        ListFooterComponent={loadingMore ? <View style={{ paddingVertical: 20 }}><ActivityIndicator color={INK} /></View> : null}
        ListHeaderComponent={header}
        contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top, 16), paddingBottom: Math.max(insets.bottom, 16) + (selected.size ? 96 : 24) }]}
        keyExtractor={(run) => run.id}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.4}
        refreshControl={<RefreshControl onRefresh={() => void load('refresh')} refreshing={refreshing} tintColor={INK} />}
        renderItem={({ item, index, section }) => <RunRow apps={apps} first={index === 0} last={index === section.data.length - 1} run={item}
          onLongPress={() => toggleSelect(item)} onPress={() => (selected.size ? toggleSelect(item) : setOpenRun(item))}
          selected={selected.has(item.id)} selecting={selected.size > 0} />}
        renderSectionHeader={({ section }) => <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle}>{section.title}</Text>
          <Text style={styles.sectionCount}>{section.data.length}</Text>
        </View>}
        sections={sections}
        showsVerticalScrollIndicator={false}
        stickySectionHeadersEnabled={false}
      />

      {selected.size ? <View style={[styles.selectBar, { bottom: Math.max(insets.bottom, 12) }]}>
        <Pressable accessibilityLabel="Cancel selection" hitSlop={8} onPress={() => setSelected(new Set())} style={styles.selectCancel}>
          <IconifyIcon color="#FFFFFF" name="lucide:x" size={18} />
        </Pressable>
        <Text style={styles.selectText}>{selected.size} selected</Text>
        <Pressable accessibilityRole="button" disabled={replaying} onPress={() => void replay(selectedRuns)} style={({ pressed }) => [styles.selectAction, pressed && styles.pressed]}>
          {replaying ? <ActivityIndicator color={INK} size="small" /> : <IconifyIcon color={INK} name="lucide:rotate-ccw" size={15} />}
          <Text style={styles.selectActionText}>Replay</Text>
        </Pressable>
      </View> : null}

      {toast ? <View pointerEvents="none" style={[styles.toast, { bottom: Math.max(insets.bottom, 12) + (selected.size ? 76 : 8) }]}>
        <Text style={styles.toastText}>{toast}</Text>
      </View> : null}

      {sheet === 'status' ? <OptionSheet onClose={() => setSheet(null)} title="Status" options={[
        { key: '', label: 'All runs', icon: 'lucide:layers', hint: counts ? `${counts.total.toLocaleString()} runs` : undefined, selected: !status },
        { key: 'succeeded', label: 'Successful', icon: 'lucide:circle-check', tone: STATUS.succeeded.color, hint: counts ? `${counts.succeeded.toLocaleString()} runs` : undefined, selected: status === 'succeeded' },
        { key: 'failed', label: 'Failed', icon: 'lucide:circle-x', tone: STATUS.failed.color, hint: counts ? `${counts.failed.toLocaleString()} runs` : undefined, selected: status === 'failed' },
        { key: 'running', label: 'In progress', icon: 'lucide:loader', tone: STATUS.running.color, hint: counts ? `${counts.running.toLocaleString()} runs` : undefined, selected: status === 'running' },
      ]} onSelect={(key) => setStatus((key || undefined) as HistoryStatus | undefined)} /> : null}
      {sheet === 'date' ? <DateSheet onApply={setDate} onClose={() => setSheet(null)} value={date} /> : null}
      {sheet === 'workflows' ? <WorkflowsSheet onApply={setWorkflowIds} onClose={() => setSheet(null)} value={workflowIds} workflows={workflows} /> : null}
      {sheet === 'folders' ? <FoldersSheet onClose={() => setSheet(null)} /> : null}
      {openRun ? <RunDetailSheet apps={apps} onClose={() => setOpenRun(null)} onReplay={(run) => { setOpenRun(null); void replay([run]); }} run={openRun} /> : null}
    </View>
  );
}

function StatCell({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return <View style={styles.statCell}>
    <Text numberOfLines={1} style={styles.statValue}>{value}</Text>
    <View style={styles.statLabelRow}>
      {tone ? <View style={[styles.statDot, { backgroundColor: tone }]} /> : null}
      <Text numberOfLines={1} style={styles.statLabel}>{label}</Text>
    </View>
  </View>;
}

function FilterChip({ icon, label, active, onPress }: { icon: Icon; label: string; active: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress}
    style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressed]}>
    <IconifyIcon color={active ? '#FFFFFF' : INK} name={icon} size={14} />
    <Text numberOfLines={1} style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    <IconifyIcon color={active ? 'rgba(255,255,255,0.7)' : MUTED} name="lucide:chevron-down" size={14} />
  </Pressable>;
}

function StatusBadge({ run }: { run: WorkflowRun }) {
  const state = STATUS[runState(run)];
  return <View style={[styles.badge, { backgroundColor: state.bg }]}>
    {runState(run) === 'running' ? <ActivityIndicator color={state.color} size={10} /> : <IconifyIcon color={state.color} name={state.icon} size={11} />}
    <Text style={[styles.badgeText, { color: state.color }]}>{state.label}</Text>
  </View>;
}

function RunRow({ run, apps, onPress, onLongPress, selected, selecting }: {
  run: HistoryRun; apps: Record<string, { icon: Icon }>; onPress: () => void; onLongPress: () => void;
  selected: boolean; selecting: boolean; first?: boolean; last?: boolean;
}) {
  const state = runState(run);
  const tone = STATUS[state];
  const firstApp = run.steps[0]?.app;
  const done = run.steps.filter((step) => step.status === 'succeeded').length;
  return <Pressable accessibilityHint="Opens run details" accessibilityLabel={`${run.workflowName}, ${tone.label}`} accessibilityRole="button"
    accessibilityState={{ selected }} delayLongPress={300} onLongPress={onLongPress} onPress={onPress}
    style={({ pressed }) => [styles.row, selected && styles.rowSelected, pressed && !selected && styles.rowPressed]}>
    {selecting ? <View style={[styles.checkbox, selected && styles.checkboxOn]}>
      {selected ? <IconifyIcon color="#FFFFFF" name="lucide:check" size={13} /> : null}
    </View> : null}
    <View style={styles.rowIcon}>
      <IconifyIcon color={firstApp && apps[firstApp] ? undefined : MUTED} name={(firstApp && apps[firstApp]?.icon) || 'lucide:zap'} size={20} />
      <View style={[styles.rowStatus, { backgroundColor: tone.color }]}>
        {state === 'running' ? <View style={styles.rowStatusPulse} /> : <IconifyIcon color="#FFFFFF" name={tone.icon} size={9} />}
      </View>
    </View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text numberOfLines={1} style={styles.rowTitle}>{run.workflowName}</Text>
      {run.error
        ? <Text numberOfLines={1} style={styles.rowError}>{run.error}</Text>
        : <Text numberOfLines={1} style={styles.rowMeta}>{state === 'running' ? 'Running…' : `${done} of ${run.steps.length} ${run.steps.length === 1 ? 'step' : 'steps'}`}{run.manual ? ' · Manual' : ''}</Text>}
    </View>
    <Text style={styles.rowTime}>{time(run.createdAt)}</Text>
  </Pressable>;
}

function EmptyState({ icon, title, text, action, onAction }: { icon: Icon; title: string; text: string; action?: string; onAction?: () => void }) {
  return <View style={styles.state}>
    <View style={styles.stateIcon}><IconifyIcon color={INK} name={icon} size={22} /></View>
    <Text style={styles.stateTitle}>{title}</Text>
    <Text style={styles.stateText}>{text}</Text>
    {action ? <Pressable accessibilityRole="button" onPress={onAction} style={({ pressed }) => [styles.stateBtn, pressed && styles.pressed]}>
      <Text style={styles.stateBtnText}>{action}</Text>
    </Pressable> : null}
  </View>;
}

/** Floating card sheet, same shape as the canvas drawers. */
function Sheet({ onClose, children, tall = false }: { onClose: () => void; children: (close: () => void) => React.ReactNode; tall?: boolean }) {
  const insets = useSafeAreaInsets();
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(anim, { toValue: 1, damping: 22, stiffness: 220, mass: 0.9, useNativeDriver: NATIVE }).start();
  }, [anim]);
  const close = useCallback(() => {
    Animated.timing(anim, { toValue: 0, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: NATIVE }).start(onClose);
  }, [anim, onClose]);
  return <Modal animationType="none" onRequestClose={close} statusBarTranslucent transparent visible>
    <Animated.View style={[styles.scrim, { opacity: anim.interpolate({ inputRange: [0, 1], outputRange: [0, 0.42] }) }]}>
      <Pressable accessibilityLabel="Close" onPress={close} style={{ flex: 1 }} />
    </Animated.View>
    <Animated.View style={[styles.sheet, tall && styles.sheetTall, { bottom: Math.max(insets.bottom, 8), transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [700, 0] }) }] }]}>
      <View style={styles.grabber} />
      {children(close)}
    </Animated.View>
  </Modal>;
}

function SheetHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return <View style={styles.sheetHead}>
    <View style={styles.sheetHeadSide} />
    <Text style={styles.sheetTitle}>{title}</Text>
    <View style={[styles.sheetHeadSide, { alignItems: 'flex-end' }]}>
      {action ? <Pressable accessibilityRole="button" hitSlop={8} onPress={onAction}><Text style={styles.sheetAction}>{action}</Text></Pressable> : null}
    </View>
  </View>;
}

function OptionSheet({ title, options, onSelect, onClose }: {
  title: string; options: { key: string; label: string; icon: Icon; hint?: string; tone?: string; selected: boolean }[];
  onSelect: (key: string) => void; onClose: () => void;
}) {
  return <Sheet onClose={onClose}>{(close) => <>
    <SheetHeader title={title} />
    <View style={{ gap: 6 }}>
      {options.map((option) => <OptionRow hint={option.hint} icon={option.icon} key={option.key || 'all'} label={option.label}
        onPress={() => { onSelect(option.key); close(); }} selected={option.selected} tone={option.tone} />)}
    </View>
  </>}</Sheet>;
}

function OptionRow({ label, hint, icon, tone, selected, onPress, multi = false }: {
  label: string; hint?: string; icon?: Icon; tone?: string; selected: boolean; onPress: () => void; multi?: boolean;
}) {
  return <Pressable accessibilityRole={multi ? 'checkbox' : 'radio'} accessibilityState={multi ? { checked: selected } : { selected }} onPress={onPress}
    style={({ pressed }) => [styles.option, selected && styles.optionOn, pressed && styles.pressed]}>
    {icon ? <View style={styles.optionIcon}><IconifyIcon color={tone ?? INK} name={icon} size={16} /></View> : null}
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text numberOfLines={1} style={styles.optionText}>{label}</Text>
      {hint ? <Text numberOfLines={1} style={styles.optionHint}>{hint}</Text> : null}
    </View>
    {multi
      ? <View style={[styles.checkbox, selected && styles.checkboxOn]}>{selected ? <IconifyIcon color="#FFFFFF" name="lucide:check" size={13} /> : null}</View>
      : <View style={[styles.radio, selected && styles.radioOn]}>{selected ? <View style={styles.radioDot} /> : null}</View>}
  </Pressable>;
}

function SheetFooter({ primary, onPrimary, secondary, onSecondary, disabled }: {
  primary: string; onPrimary: () => void; secondary?: string; onSecondary?: () => void; disabled?: boolean;
}) {
  return <View style={styles.sheetFooter}>
    {secondary ? <Pressable accessibilityRole="button" onPress={onSecondary} style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}>
      <Text style={styles.secondaryText}>{secondary}</Text>
    </Pressable> : null}
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPrimary} style={({ pressed }) => [styles.primaryBtn, disabled && { opacity: 0.4 }, pressed && styles.pressed]}>
      <Text style={styles.primaryText}>{primary}</Text>
    </Pressable>
  </View>;
}

const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** Presets plus a custom range picked on a month calendar. */
function DateSheet({ value, onApply, onClose }: { value: DateFilter; onApply: (value: DateFilter) => void; onClose: () => void }) {
  const [custom, setCustom] = useState(value.key === 'custom');
  const [from, setFrom] = useState<Date | null>(value.from ? new Date(value.from) : null);
  const [to, setTo] = useState<Date | null>(value.to ? new Date(value.to) : null);
  const today = startOfDay(new Date());
  const [month, setMonth] = useState(() => { const d = from ?? today; return new Date(d.getFullYear(), d.getMonth(), 1); });

  const pick = (day: Date) => {
    if (!from || to) { setFrom(day); setTo(null); return; }
    if (day < from) { setTo(from); setFrom(day); } else setTo(day);
  };
  const cells = useMemo(() => {
    const lead = (month.getDay() + 6) % 7;
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    return [...Array.from({ length: lead }, () => null), ...Array.from({ length: days }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))];
  }, [month]);
  const atCurrentMonth = month.getFullYear() === today.getFullYear() && month.getMonth() === today.getMonth();

  return <Sheet onClose={onClose}>{(close) => <>
    <SheetHeader action={custom ? 'Presets' : undefined} onAction={() => setCustom(false)} title={custom ? 'Custom range' : 'Date'} />
    {!custom ? <View style={{ gap: 6 }}>
      {DATE_PRESETS.map((preset) => <OptionRow key={preset.key} label={preset.label} onPress={() => { onApply({ key: preset.key }); close(); }} selected={value.key === preset.key} />)}
      <OptionRow hint={value.key === 'custom' ? dateLabel(value) : 'Pick start and end dates'} label="Custom range" onPress={() => setCustom(true)} selected={value.key === 'custom'} />
    </View> : <>
      <View style={styles.rangeSummary}>
        <View style={[styles.rangeBox, !from && styles.rangeBoxActive]}>
          <Text style={styles.rangeLabel}>From</Text>
          <Text style={styles.rangeValue}>{from ? shortDate(from) : 'Select'}</Text>
        </View>
        <IconifyIcon color={MUTED} name="lucide:arrow-right" size={16} />
        <View style={[styles.rangeBox, !!from && !to && styles.rangeBoxActive]}>
          <Text style={styles.rangeLabel}>To</Text>
          <Text style={styles.rangeValue}>{to ? shortDate(to) : from ? 'Select' : '—'}</Text>
        </View>
      </View>
      <View style={styles.calHead}>
        <Pressable accessibilityLabel="Previous month" hitSlop={8} onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} style={styles.calNav}>
          <IconifyIcon color={INK} name="lucide:chevron-left" size={18} />
        </Pressable>
        <Text style={styles.calMonth}>{month.toLocaleDateString([], { month: 'long', year: 'numeric' })}</Text>
        <Pressable accessibilityLabel="Next month" disabled={atCurrentMonth} hitSlop={8} onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
          style={[styles.calNav, atCurrentMonth && { opacity: 0.3 }]}>
          <IconifyIcon color={INK} name="lucide:chevron-right" size={18} />
        </Pressable>
      </View>
      <View style={styles.calGrid}>
        {WEEK.map((d, i) => <Text key={`${d}${i}`} style={styles.calWeekday}>{d}</Text>)}
        {cells.map((day, i) => {
          if (!day) return <View key={`e${i}`} style={styles.calCell} />;
          const future = day > today;
          const isFrom = !!from && day.getTime() === from.getTime();
          const isTo = !!to && day.getTime() === to.getTime();
          const inRange = !!from && !!to && day > from && day < to;
          const isToday = day.getTime() === today.getTime();
          return <View key={day.toISOString()} style={[styles.calCell, inRange && styles.calInRange, isFrom && to && styles.calRangeStart, isTo && styles.calRangeEnd]}>
            <Pressable accessibilityLabel={day.toDateString()} accessibilityState={{ selected: isFrom || isTo, disabled: future }} disabled={future} onPress={() => pick(day)}
              style={[styles.calDay, (isFrom || isTo) && styles.calDayOn]}>
              <Text style={[styles.calDayText, future && { color: '#CFCFCF' }, (isFrom || isTo) && { color: '#FFFFFF', fontWeight: '600' }]}>{day.getDate()}</Text>
              {isToday && !(isFrom || isTo) ? <View style={styles.calToday} /> : null}
            </Pressable>
          </View>;
        })}
      </View>
      <Text style={styles.calNote}>Run history is kept for 30 days.</Text>
      <SheetFooter disabled={!from} onPrimary={() => { if (from) { onApply({ key: 'custom', from: from.toISOString(), to: (to ?? from).toISOString() }); close(); } }}
        onSecondary={() => { setFrom(null); setTo(null); }} primary="Apply" secondary="Reset" />
    </>}
  </>}</Sheet>;
}

const WORKFLOW_STATE: Record<Workflow['status'], { label: string; color: string }> = {
  active: { label: 'On', color: '#1F8A5B' },
  paused: { label: 'Paused', color: '#A0A0A0' },
  error: { label: 'Needs attention', color: '#D93D42' },
  draft: { label: 'Draft', color: '#A0A0A0' },
};

function WorkflowsSheet({ workflows, value, onApply, onClose }: { workflows: Workflow[]; value: string[]; onApply: (ids: string[]) => void; onClose: () => void }) {
  const [picked, setPicked] = useState<Set<string>>(new Set(value));
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const shown = needle ? workflows.filter((w) => w.name.toLowerCase().includes(needle)) : workflows;
  const toggle = (id: string) => setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  return <Sheet onClose={onClose} tall>{(close) => <>
    <SheetHeader action={picked.size ? 'Clear' : undefined} onAction={() => setPicked(new Set())} title="Workflows" />
    <View style={[styles.search, { marginTop: 0, marginBottom: 10 }]}>
      <IconifyIcon color={MUTED} name="lucide:search" size={16} />
      <TextInput autoCorrect={false} onChangeText={setQuery} placeholder="Search workflows" placeholderTextColor="#A3A3A3" style={styles.searchInput} value={query} />
    </View>
    <ScrollView contentContainerStyle={{ gap: 6, paddingBottom: 4 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
      {shown.map((w) => {
        const state = WORKFLOW_STATE[w.status];
        return <OptionRow hint={state.label} icon="lucide:workflow" key={w.id} label={w.name} multi onPress={() => toggle(w.id)} selected={picked.has(w.id)} tone={state.color} />;
      })}
      {!shown.length ? <Text style={[styles.stateText, { marginTop: 24 }]}>{workflows.length ? `No workflows match “${query.trim()}”.` : 'You have no workflows yet.'}</Text> : null}
    </ScrollView>
    <SheetFooter onPrimary={() => { onApply([...picked]); close(); }} primary={picked.size ? `Show ${picked.size} ${picked.size === 1 ? 'workflow' : 'workflows'}` : 'Show all workflows'} />
  </>}</Sheet>;
}

/** Folder filter UI; folders are not stored yet, so this explains the feature and stays inert. */
function FoldersSheet({ onClose }: { onClose: () => void }) {
  return <Sheet onClose={onClose}>{(close) => <>
    <SheetHeader title="Folders" />
    <View style={styles.folderEmpty}>
      <View style={styles.folderArt}>
        <View style={[styles.folderTile, { transform: [{ rotate: '-8deg' }, { translateX: -14 }] }]}><IconifyIcon color="#B5B5B5" name="lucide:folder" size={22} /></View>
        <View style={[styles.folderTile, styles.folderTileFront]}><IconifyIcon color={INK} name="lucide:folder-open" size={24} /></View>
        <View style={[styles.folderTile, { transform: [{ rotate: '8deg' }, { translateX: 14 }] }]}><IconifyIcon color="#B5B5B5" name="lucide:folder" size={22} /></View>
      </View>
      <View style={styles.soonPill}><Text style={styles.soonText}>Coming soon</Text></View>
      <Text style={styles.stateTitle}>Organise workflows into folders</Text>
      <Text style={styles.stateText}>Group related workflows, then filter history by folder to see every run for a project or team at once.</Text>
    </View>
    <View style={{ gap: 6, opacity: 0.45 }} pointerEvents="none">
      <OptionRow icon="lucide:folder" label="Marketing" hint="0 workflows" multi onPress={() => undefined} selected={false} />
      <OptionRow icon="lucide:folder" label="Sales" hint="0 workflows" multi onPress={() => undefined} selected={false} />
    </View>
    <SheetFooter onPrimary={close} primary="Got it" />
  </>}</Sheet>;
}

function RunDetailSheet({ run: summary, apps, onClose, onReplay }: {
  run: HistoryRun; apps: Record<string, { name: string; icon: Icon }>; onClose: () => void; onReplay: (run: HistoryRun) => void;
}) {
  const [run, setRun] = useState<WorkflowRun | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const fetchRun = () => workflowsApi.run(summary.workflowId, summary.id).then((full) => { if (alive) setRun(full); })
      .catch((caught) => { if (alive) setError(caught instanceof Error ? caught.message : 'Run details could not be loaded.'); });
    void fetchRun();
    const timer = runState(summary) === 'running' ? setInterval(fetchRun, POLL_MS) : null;
    return () => { alive = false; if (timer) clearInterval(timer); };
  }, [summary]);

  const shown = run ?? summary;
  const state = runState(shown);
  const took = duration(shown);
  const deleted = summary.workflowName === 'Deleted workflow';

  return <Sheet onClose={onClose} tall>{(close) => <>
    <View style={styles.detailHead}>
      <StatusBadge run={shown} />
      <Text numberOfLines={2} style={styles.detailTitle}>{summary.workflowName}</Text>
      <Text style={styles.detailMeta}>{fullDate(shown.createdAt)}{took ? ` · ${took}` : ''}{shown.manual ? ' · Manual run' : ''}</Text>
    </View>

    <ScrollView contentContainerStyle={{ paddingBottom: 12 }} showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
      {shown.error ? <View style={styles.errorCard}>
        <IconifyIcon color={STATUS.failed.color} name="lucide:circle-alert" size={16} />
        <Text style={styles.errorText}>{shown.error}</Text>
      </View> : null}

      <Text style={styles.detailLabel}>Steps</Text>
      <View style={styles.timeline}>
        <StepCard data={run?.triggerData} dataLabel="Data out" expanded={open === 'trigger'} icon="lucide:zap" loading={!run && !error}
          onToggle={() => setOpen(open === 'trigger' ? null : 'trigger')} status="succeeded" subtitle="Trigger" title="Trigger event" />
        {shown.steps.map((step, index) => {
          const app = apps[step.app];
          return <StepCard appIcon={app?.icon} attempts={step.attempts} data={step.output} dataLabel="Data out" error={step.error} expanded={open === step.stepId}
            input={step.input} key={step.stepId} loading={!run && !error} onToggle={() => setOpen(open === step.stepId ? null : step.stepId)}
            status={step.status} subtitle={`Step ${index + 1} · ${app?.name ?? prettyOperation(step.app)}`} title={prettyOperation(step.operation)} />;
        })}
      </View>
      {error ? <Text style={[styles.stateText, { marginTop: 12 }]}>{error}</Text> : null}
    </ScrollView>

    <View style={styles.detailActions}>
      {!deleted ? <Pressable accessibilityRole="button" onPress={() => { close(); router.push({ pathname: '/canvas', params: { workflowId: summary.workflowId } }); }}
        style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}>
        <Text style={styles.secondaryText}>Open workflow</Text>
      </Pressable> : null}
      {!deleted && state !== 'running' ? <Pressable accessibilityRole="button" onPress={() => onReplay(summary)} style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
        <IconifyIcon color="#FFFFFF" name="lucide:rotate-ccw" size={16} />
        <Text style={styles.primaryText}>Replay</Text>
      </Pressable> : null}
    </View>
  </>}</Sheet>;
}

function StepCard({ title, subtitle, status, icon, appIcon, data, input, dataLabel, error, attempts, expanded, onToggle, loading }: {
  title: string; subtitle: string; status: RunStepRecord['status']; icon?: Icon; appIcon?: Icon; data?: Record<string, unknown>;
  input?: Record<string, unknown>; dataLabel: string; error?: string; attempts?: number; expanded: boolean; onToggle: () => void; loading: boolean;
}) {
  const s = STEP_STATUS[status];
  return <View style={styles.step}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={onToggle} style={styles.stepHead}>
      <View style={styles.stepIcon}><IconifyIcon color={appIcon ? undefined : INK} name={appIcon ?? icon ?? 'lucide:box'} size={18} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={styles.stepTitle}>{title}</Text>
        <Text numberOfLines={1} style={styles.stepSub}>{subtitle}{attempts && attempts > 1 ? ` · ${attempts} attempts` : ''}</Text>
      </View>
      <IconifyIcon color={s.color} name={s.icon} size={18} />
      <IconifyIcon color={MUTED} name={expanded ? 'lucide:chevron-up' : 'lucide:chevron-down'} size={16} />
    </Pressable>
    {expanded ? <View style={styles.stepBody}>
      {error ? <Text style={styles.stepError}>{error}</Text> : null}
      {loading ? <ActivityIndicator color={INK} style={{ marginVertical: 10 }} /> : <>
        {input ? <DataTable data={input} label="Data in" /> : null}
        <DataTable data={data} label={dataLabel} />
      </>}
    </View> : null}
  </View>;
}

function DataTable({ label, data }: { label: string; data?: Record<string, unknown> }) {
  const entries = Object.entries(data ?? {});
  return <View style={{ marginTop: 10 }}>
    <Text style={styles.dataLabel}>{label}</Text>
    {entries.length ? <View style={styles.dataTable}>
      {entries.slice(0, 40).map(([key, value], i) => <View key={key} style={[styles.dataRow, i > 0 && styles.dataRowBorder]}>
        <Text style={styles.dataKey}>{key}</Text>
        <Text numberOfLines={6} selectable style={styles.dataValue}>{displayValue(value)}</Text>
      </View>)}
    </View> : <Text style={styles.dataEmpty}>No data</Text>}
  </View>;
}

const t = { color: INK, fontFamily: Fonts.sans } as const;
const styles = StyleSheet.create({
  screen: { backgroundColor: '#FFFFFF', flex: 1 },
  content: { alignSelf: 'center', maxWidth: 1244, paddingHorizontal: 16, width: '100%' },
  pressed: { opacity: 0.6 },

  // Header mirrors the Activity page: large title left, profile right.
  header: { alignItems: 'center', flexDirection: 'row', height: 56, justifyContent: 'space-between' },
  title: { ...t, fontSize: 32, fontWeight: '800', letterSpacing: -1.2 },
  avatarButton: { borderRadius: 17, height: 34, overflow: 'hidden', width: 34 },
  avatarImage: { borderRadius: 17, height: 34, width: 34 },
  avatarFallback: { alignItems: 'center', backgroundColor: '#1D1D1F', borderRadius: 17, height: 34, justifyContent: 'center', width: 34 },
  avatarText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 12, fontWeight: '700' },

  search: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 14, flexDirection: 'row', gap: 10, height: 46, marginTop: 8, paddingHorizontal: 14 },
  searchInput: { ...t, flex: 1, fontSize: 15, height: '100%', outlineStyle: 'none' } as object,

  filterScroll: { marginHorizontal: -16, marginTop: 12 },
  filterBar: { alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  chip: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#E6E6E6', borderRadius: 999, borderWidth: 1, flexDirection: 'row', gap: 6, height: 36, maxWidth: 220, paddingLeft: 12, paddingRight: 10 },
  chipActive: { backgroundColor: INK, borderColor: INK },
  chipText: { ...t, flexShrink: 1, fontSize: 13, fontWeight: '500' },
  chipTextActive: { color: '#FFFFFF' },
  clearChip: { height: 36, justifyContent: 'center', paddingHorizontal: 6 },
  clearChipText: { ...t, fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },

  stats: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 18, flexDirection: 'row', marginTop: 16, paddingVertical: 14 },
  statCell: { alignItems: 'center', flex: 1, paddingHorizontal: 4 },
  statValue: { ...t, fontSize: 18, fontWeight: '600', letterSpacing: -0.5 },
  statLabelRow: { alignItems: 'center', flexDirection: 'row', gap: 5, marginTop: 3 },
  statDot: { borderRadius: 3, height: 6, width: 6 },
  statLabel: { ...t, color: MUTED, fontSize: 11.5 },
  statsDivider: { backgroundColor: '#E4E4E4', height: 28, width: StyleSheet.hairlineWidth },

  sectionHead: { alignItems: 'baseline', flexDirection: 'row', gap: 8, marginBottom: 10, marginTop: 26, paddingHorizontal: 2 },
  sectionTitle: { ...t, fontSize: 15, fontWeight: '600', letterSpacing: -0.2 },
  sectionCount: { ...t, color: '#A0A0A0', fontSize: 13 },
  row: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#EFEFEF', borderRadius: 20, borderWidth: 1, flexDirection: 'row', gap: 12, marginBottom: 8, padding: 12, paddingRight: 16 },
  rowPressed: { backgroundColor: '#FAFAFA' },
  rowSelected: { backgroundColor: SURFACE, borderColor: INK },
  rowIcon: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 22, height: 44, justifyContent: 'center', width: 44 },
  rowStatus: { alignItems: 'center', borderColor: '#FFFFFF', borderRadius: 9, borderWidth: 2, bottom: -2, height: 18, justifyContent: 'center', position: 'absolute', right: -2, width: 18 },
  rowStatusPulse: { backgroundColor: '#FFFFFF', borderRadius: 2, height: 4, width: 4 },
  rowTitle: { ...t, fontSize: 15, fontWeight: '600', letterSpacing: -0.2 },
  rowMeta: { ...t, color: MUTED, fontSize: 12.5, marginTop: 3 },
  rowError: { ...t, color: '#D93D42', fontSize: 12.5, marginTop: 3 },
  rowTime: { ...t, color: MUTED, fontSize: 12.5 },
  checkbox: { alignItems: 'center', borderColor: '#C8C8C8', borderRadius: 7, borderWidth: 1.5, height: 22, justifyContent: 'center', width: 22 },
  checkboxOn: { backgroundColor: INK, borderColor: INK },
  radio: { alignItems: 'center', borderColor: '#C8C8C8', borderRadius: 11, borderWidth: 1.5, height: 22, justifyContent: 'center', width: 22 },
  radioOn: { borderColor: INK, borderWidth: 6 },
  radioDot: { backgroundColor: '#FFFFFF', borderRadius: 3, height: 6, width: 6 },
  badge: { alignItems: 'center', borderRadius: 999, flexDirection: 'row', gap: 4, height: 24, paddingHorizontal: 9 },
  badgeText: { fontFamily: Fonts.sans, fontSize: 12, fontWeight: '600' },

  state: { alignItems: 'center', paddingHorizontal: 24, paddingVertical: 56 },
  stateIcon: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 26, height: 52, justifyContent: 'center', width: 52 },
  stateTitle: { ...t, fontSize: 17, fontWeight: '700', letterSpacing: -0.3, marginTop: 14, textAlign: 'center' },
  stateText: { ...t, color: MUTED, fontSize: 13, lineHeight: 19, marginTop: 6, textAlign: 'center' },
  stateBtn: { backgroundColor: INK, borderRadius: 22, height: 44, justifyContent: 'center', marginTop: 16, paddingHorizontal: 22 },
  stateBtnText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 14, fontWeight: '600' },

  selectBar: {
    alignItems: 'center', backgroundColor: INK, borderRadius: 30, flexDirection: 'row', gap: 10, height: 60, left: 16, paddingLeft: 10, paddingRight: 8, position: 'absolute', right: 16,
    boxShadow: '0 10px 30px rgba(0,0,0,0.22)',
  } as object,
  selectCancel: { alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 20, height: 40, justifyContent: 'center', width: 40 },
  selectText: { color: '#FFFFFF', flex: 1, fontFamily: Fonts.sans, fontSize: 15, fontWeight: '600' },
  selectAction: { alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 22, flexDirection: 'row', gap: 6, height: 44, paddingHorizontal: 18 },
  selectActionText: { ...t, fontSize: 14, fontWeight: '600' },
  toast: { alignSelf: 'center', backgroundColor: '#2A2B2F', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, position: 'absolute' },
  toastText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 13, fontWeight: '500' },

  // Sheets share the canvas drawer card: inset, 40px corners, soft shadow.
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: '#0E0F11' } as object,
  sheet: {
    backgroundColor: '#FFFFFF', borderCurve: 'continuous', borderRadius: 40, left: 8, maxHeight: '88%', paddingBottom: 18, paddingHorizontal: 20, position: 'absolute', right: 8,
    boxShadow: '0 12px 40px rgba(16,17,20,0.16)',
  } as object,
  sheetTall: { height: '82%' },
  grabber: { alignSelf: 'center', backgroundColor: '#E4E4E4', borderRadius: 3, height: 5, marginBottom: 10, marginTop: 10, width: 38 },
  sheetHead: { alignItems: 'center', flexDirection: 'row', height: 40, marginBottom: 10 },
  sheetHeadSide: { flex: 1 },
  sheetTitle: { ...t, fontSize: 17, fontWeight: '700', letterSpacing: -0.3, textAlign: 'center' },
  sheetAction: { ...t, fontSize: 14, fontWeight: '600' },
  sheetFooter: { flexDirection: 'row', gap: 8, paddingTop: 14 },
  option: { alignItems: 'center', backgroundColor: '#F4F4F6', borderColor: 'transparent', borderRadius: 18, borderWidth: 1.5, flexDirection: 'row', gap: 12, minHeight: 56, paddingHorizontal: 14, paddingVertical: 10 },
  optionOn: { backgroundColor: '#FFFFFF', borderColor: '#25262B' },
  optionIcon: { alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 16, height: 32, justifyContent: 'center', width: 32 },
  optionText: { ...t, fontSize: 15, fontWeight: '600', letterSpacing: -0.2 },
  optionHint: { ...t, color: MUTED, fontSize: 12, marginTop: 1 },

  rangeSummary: { alignItems: 'center', flexDirection: 'row', gap: 10, marginBottom: 14 },
  rangeBox: { backgroundColor: '#F4F4F6', borderColor: 'transparent', borderRadius: 16, borderWidth: 1.5, flex: 1, paddingHorizontal: 14, paddingVertical: 10 },
  rangeBoxActive: { backgroundColor: '#FFFFFF', borderColor: '#25262B' },
  rangeLabel: { ...t, color: MUTED, fontSize: 11.5, fontWeight: '600' },
  rangeValue: { ...t, fontSize: 15, fontWeight: '600', marginTop: 2 },
  calHead: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  calNav: { alignItems: 'center', backgroundColor: '#F5F5F3', borderRadius: 17, height: 34, justifyContent: 'center', width: 34 },
  calMonth: { ...t, fontSize: 15, fontWeight: '600' },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calWeekday: { ...t, color: '#A0A0A0', fontSize: 12, fontWeight: '600', paddingVertical: 8, textAlign: 'center', width: `${100 / 7}%` } as object,
  calCell: { alignItems: 'center', height: 42, justifyContent: 'center', width: `${100 / 7}%` } as object,
  calInRange: { backgroundColor: '#F1F1F3' },
  calRangeStart: { backgroundColor: '#F1F1F3', borderBottomLeftRadius: 21, borderTopLeftRadius: 21 },
  calRangeEnd: { backgroundColor: '#F1F1F3', borderBottomRightRadius: 21, borderTopRightRadius: 21 },
  calDay: { alignItems: 'center', borderRadius: 19, height: 38, justifyContent: 'center', width: 38 },
  calDayOn: { backgroundColor: INK },
  calDayText: { ...t, fontSize: 14 },
  calToday: { backgroundColor: INK, borderRadius: 2, bottom: 5, height: 4, position: 'absolute', width: 4 },
  calNote: { ...t, color: MUTED, fontSize: 12, marginTop: 8, textAlign: 'center' },

  folderEmpty: { alignItems: 'center', paddingBottom: 18, paddingHorizontal: 8 },
  folderArt: { alignItems: 'center', flexDirection: 'row', height: 70, justifyContent: 'center', marginBottom: 6 },
  folderTile: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 16, height: 52, justifyContent: 'center', marginHorizontal: -10, width: 52 },
  folderTileFront: { backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', borderWidth: 1, height: 60, width: 60, zIndex: 2 },
  soonPill: { backgroundColor: '#FFF1EA', borderRadius: 999, marginTop: 8, paddingHorizontal: 10, paddingVertical: 4 },
  soonText: { color: '#E0531B', fontFamily: Fonts.sans, fontSize: 11.5, fontWeight: '700', letterSpacing: 0.2 },

  detailHead: { alignItems: 'center', gap: 8, paddingBottom: 14 },
  detailTitle: { ...t, fontSize: 20, fontWeight: '700', letterSpacing: -0.4, textAlign: 'center' },
  detailMeta: { ...t, color: MUTED, fontSize: 13, textAlign: 'center' },
  detailLabel: { ...t, color: '#6E7076', fontSize: 13, fontWeight: '600', marginBottom: 8, marginLeft: 4, marginTop: 6 },
  errorCard: { alignItems: 'flex-start', backgroundColor: '#FDECEC', borderRadius: 16, flexDirection: 'row', gap: 10, marginBottom: 8, padding: 14 },
  errorText: { color: '#B42318', flex: 1, fontFamily: Fonts.sans, fontSize: 13, lineHeight: 18 },
  timeline: { gap: 8 },
  step: { backgroundColor: '#F4F4F6', borderRadius: 18, overflow: 'hidden' },
  stepHead: { alignItems: 'center', flexDirection: 'row', gap: 10, padding: 12 },
  stepIcon: { alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 18, height: 36, justifyContent: 'center', width: 36 },
  stepTitle: { ...t, fontSize: 14.5, fontWeight: '600', letterSpacing: -0.2 },
  stepSub: { ...t, color: MUTED, fontSize: 12, marginTop: 1 },
  stepBody: { paddingBottom: 12, paddingHorizontal: 12 },
  stepError: { backgroundColor: '#FDECEC', borderRadius: 12, color: '#B42318', fontFamily: Fonts.sans, fontSize: 12.5, lineHeight: 18, padding: 10 },
  dataLabel: { ...t, color: '#6E7076', fontSize: 12, fontWeight: '600', marginBottom: 6, marginLeft: 2 },
  dataTable: { backgroundColor: '#FFFFFF', borderRadius: 14, paddingHorizontal: 12 },
  dataRow: { paddingVertical: 9 },
  dataRowBorder: { borderTopColor: '#EEEEF0', borderTopWidth: StyleSheet.hairlineWidth },
  dataKey: { ...t, color: MUTED, fontSize: 11.5, fontWeight: '600' },
  dataValue: { ...t, fontSize: 13, marginTop: 2 },
  dataEmpty: { ...t, color: MUTED, fontSize: 12.5, marginLeft: 2 },
  detailActions: { flexDirection: 'row', gap: 8, paddingTop: 12 },
  primaryBtn: { alignItems: 'center', backgroundColor: '#25262B', borderRadius: 28, flex: 1, flexDirection: 'row', gap: 8, height: 56, justifyContent: 'center' },
  primaryText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  secondaryBtn: { alignItems: 'center', backgroundColor: '#F1F1F3', borderRadius: 28, flex: 1, height: 56, justifyContent: 'center' },
  secondaryText: { ...t, fontSize: 15, fontWeight: '600' },
});
