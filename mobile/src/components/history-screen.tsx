import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, BackHandler, Easing, Modal, Platform, Pressable, RefreshControl, ScrollView, SectionList, Share,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ApiError, HistoryPage, HistoryQuery, HistoryRun, HistoryStatus, integrationsApi, RunStepRecord, Workflow, WorkflowRun, workflowsApi,
} from '@/auth/auth-api';
import { IconifyIcon } from '@/components/iconify-icon';
import { Fonts } from '@/constants/theme';

type Icon = `${string}:${string}`;
type DateRange = 'day' | 'week' | 'month' | 'all';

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
const RANGES: { key: DateRange; label: string; hours?: number }[] = [
  { key: 'day', label: 'Last 24 hours', hours: 24 },
  { key: 'week', label: 'Last 7 days', hours: 24 * 7 },
  { key: 'month', label: 'Last 30 days', hours: 24 * 30 },
  { key: 'all', label: 'All time' },
];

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

function csvCell(value: string) {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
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
  const apps = useAppCatalog();
  const [status, setStatus] = useState<HistoryStatus | undefined>();
  const [range, setRange] = useState<DateRange>('week');
  const [workflowId, setWorkflowId] = useState<string | undefined>();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState<HistoryPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [sheet, setSheet] = useState<'workflow' | 'range' | null>(null);
  const [openRun, setOpenRun] = useState<HistoryRun | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [replaying, setReplaying] = useState(false);
  const [toast, setToast] = useState('');
  const request = useRef(0);

  const goBack = useCallback(() => (router.canGoBack() ? router.back() : router.replace('/activity')), []);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (selected.size) { setSelected(new Set()); return true; }
      goBack();
      return true;
    });
    return () => sub.remove();
  }, [goBack, selected.size]);

  useEffect(() => { workflowsApi.list().then(setWorkflows).catch(() => undefined); }, []);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const query = useMemo<HistoryQuery>(() => {
    const hours = RANGES.find((r) => r.key === range)?.hours;
    return {
      status, workflowId, search: workflowId ? undefined : debounced || undefined, limit: PAGE_SIZE,
      from: hours ? new Date(Date.now() - hours * 3_600_000).toISOString() : undefined,
    };
  }, [status, workflowId, debounced, range]);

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

  const exportCsv = async () => {
    if (!page?.runs.length) return;
    const header = ['Started', 'Workflow', 'Status', 'Steps', 'Manual', 'Error'];
    const rows = page.runs.map((run) => [
      new Date(run.createdAt).toISOString(), run.workflowName, STATUS[runState(run)].label,
      String(run.steps.length), run.manual ? 'yes' : 'no', run.error ?? '',
    ].map(csvCell).join(','));
    await Share.share({ title: 'Workflow history', message: [header.join(','), ...rows].join('\n') }).catch(() => undefined);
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
  const successRate = counts && counts.succeeded + counts.failed ? Math.round((counts.succeeded / (counts.succeeded + counts.failed)) * 100) : null;
  const selectedRuns = page?.runs.filter((run) => selected.has(run.id)) ?? [];
  const workflowName = workflowId ? workflows.find((w) => w.id === workflowId)?.name ?? 'Workflow' : 'All workflows';
  const rangeLabel = RANGES.find((r) => r.key === range)!.label;
  const toggleSelect = (run: HistoryRun) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(run.id)) next.delete(run.id); else next.add(run.id);
    return next;
  });

  const header = <View>
    <View style={styles.header}>
      <Pressable accessibilityLabel="Back" accessibilityRole="button" hitSlop={6} onPress={goBack} style={({ pressed }) => [styles.circle, pressed && styles.pressed]}>
        <IconifyIcon color={INK} name="lucide:chevron-left" size={20} />
      </Pressable>
      <Pressable accessibilityLabel="Export history" accessibilityRole="button" disabled={!page?.runs.length} hitSlop={6} onPress={() => void exportCsv()}
        style={({ pressed }) => [styles.circle, pressed && styles.pressed, !page?.runs.length && { opacity: 0.4 }]}>
        <IconifyIcon color={INK} name="lucide:share" size={17} />
      </Pressable>
    </View>
    <Text accessibilityRole="header" style={styles.title}>History</Text>
    <Text style={styles.subtitle}>Every run of your workflows. Runs are kept for 30 days.</Text>

    <View style={styles.cards}>
      <Stat label="Runs" value={counts ? counts.total.toLocaleString() : '—'} />
      <Stat label="Success rate" value={successRate === null ? '—' : `${successRate}%`} />
      <Stat label="Tasks used" value={page ? page.tasks.toLocaleString() : '—'} />
    </View>

    <View style={styles.search}>
      <IconifyIcon color={MUTED} name="lucide:search" size={17} />
      <TextInput autoCorrect={false} editable={!workflowId} onChangeText={setSearch} placeholder={workflowId ? workflowName : 'Search workflows'}
        placeholderTextColor="#A0A0A0" returnKeyType="search" style={styles.searchInput} value={workflowId ? '' : search} />
      {search && !workflowId ? <Pressable accessibilityLabel="Clear search" hitSlop={8} onPress={() => setSearch('')}>
        <IconifyIcon color={MUTED} name="lucide:circle-x" size={16} />
      </Pressable> : null}
    </View>

    <ScrollView contentContainerStyle={styles.chips} horizontal showsHorizontalScrollIndicator={false}>
      <Chip active={!status} count={counts?.total} label="All" onPress={() => setStatus(undefined)} />
      <Chip active={status === 'succeeded'} color={STATUS.succeeded.color} count={counts?.succeeded} label="Success" onPress={() => setStatus('succeeded')} />
      <Chip active={status === 'failed'} color={STATUS.failed.color} count={counts?.failed} label="Error" onPress={() => setStatus('failed')} />
      <Chip active={status === 'running'} color={STATUS.running.color} count={counts?.running} label="Running" onPress={() => setStatus('running')} />
    </ScrollView>
    <View style={styles.filterRow}>
      <FilterButton active={!!workflowId} icon="lucide:workflow" label={workflowName} onPress={() => setSheet('workflow')} />
      <FilterButton active={range !== 'week'} icon="lucide:calendar" label={rangeLabel} onPress={() => setSheet('range')} />
    </View>
  </View>;

  return (
    <View style={styles.screen}>
      <SectionList
        ListEmptyComponent={loading ? <View style={styles.state}><ActivityIndicator color={INK} /></View>
          : error ? <EmptyState action="Try again" icon="lucide:cloud-off" onAction={() => void load('initial')} text={error} title="Couldn’t load history" />
          : <EmptyState icon="lucide:history" text={status || workflowId || debounced || range !== 'all' ? 'Try a different filter or time range.' : 'When your workflows run, each run shows up here.'} title="No runs yet" />}
        ListFooterComponent={loadingMore ? <View style={{ paddingVertical: 20 }}><ActivityIndicator color={INK} /></View> : null}
        ListHeaderComponent={header}
        contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top, 16), paddingBottom: Math.max(insets.bottom, 16) + (selected.size ? 96 : 24) }]}
        keyExtractor={(run) => run.id}
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.4}
        refreshControl={<RefreshControl onRefresh={() => void load('refresh')} refreshing={refreshing} tintColor={INK} />}
        renderItem={({ item, index, section }) => <RunRow apps={apps} first={index === 0} last={index === section.data.length - 1} run={item}
          onLongPress={() => toggleSelect(item)} onPress={() => (selected.size ? toggleSelect(item) : setOpenRun(item))}
          selected={selected.has(item.id)} selecting={selected.size > 0} />}
        renderSectionHeader={({ section }) => <Text style={styles.sectionTitle}>{section.title}</Text>}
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

      {sheet === 'workflow' ? <OptionSheet onClose={() => setSheet(null)} title="Workflow" options={[
        { key: '', label: 'All workflows', icon: 'lucide:layers', selected: !workflowId },
        ...workflows.map((w) => ({ key: w.id, label: w.name, icon: 'lucide:workflow' as Icon, hint: w.status === 'active' ? 'On' : w.status === 'paused' ? 'Paused' : w.status === 'error' ? 'Needs attention' : 'Draft', selected: w.id === workflowId })),
      ]} onSelect={(key) => { setWorkflowId(key || undefined); setSearch(''); }} /> : null}
      {sheet === 'range' ? <OptionSheet onClose={() => setSheet(null)} title="Time range"
        options={RANGES.map((r) => ({ key: r.key, label: r.label, icon: 'lucide:calendar' as Icon, selected: r.key === range }))}
        onSelect={(key) => setRange(key as DateRange)} /> : null}
      {openRun ? <RunDetailSheet apps={apps} onClose={() => setOpenRun(null)} onReplay={(run) => { setOpenRun(null); void replay([run]); }} run={openRun} /> : null}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <View style={styles.card}>
    <Text style={styles.cardLabel}>{label}</Text>
    <Text numberOfLines={1} style={styles.cardValue}>{value}</Text>
  </View>;
}

function Chip({ label, count, active, color, onPress }: { label: string; count?: number; active: boolean; color?: string; onPress: () => void }) {
  return <Pressable accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={onPress} style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressed]}>
    {color ? <View style={[styles.chipDot, { backgroundColor: color }]} /> : null}
    <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    {count !== undefined ? <Text style={[styles.chipCount, active && styles.chipCountActive]}>{count.toLocaleString()}</Text> : null}
  </Pressable>;
}

function FilterButton({ icon, label, active, onPress }: { icon: Icon; label: string; active: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.filter, active && styles.filterActive, pressed && styles.pressed]}>
    <IconifyIcon color={INK} name={icon} size={15} />
    <Text numberOfLines={1} style={styles.filterText}>{label}</Text>
    <IconifyIcon color={MUTED} name="lucide:chevron-down" size={15} />
  </Pressable>;
}

function AppStack({ apps, keys }: { apps: Record<string, { icon: Icon }>; keys: string[] }) {
  const unique = [...new Set(keys)].slice(0, 3);
  if (!unique.length) return <View style={styles.appBubble}><IconifyIcon color={MUTED} name="lucide:zap" size={18} /></View>;
  return <View style={[styles.appStack, { width: 40 + (unique.length - 1) * 14 }]}>
    {unique.map((key, i) => <View key={key} style={[styles.appBubble, styles.appBubbleStacked, { left: i * 14, zIndex: 10 - i }]}>
      <IconifyIcon name={apps[key]?.icon ?? 'lucide:box'} size={18} />
    </View>)}
  </View>;
}

function StatusBadge({ run }: { run: WorkflowRun }) {
  const state = STATUS[runState(run)];
  return <View style={[styles.badge, { backgroundColor: state.bg }]}>
    {runState(run) === 'running' ? <ActivityIndicator color={state.color} size={10} /> : <IconifyIcon color={state.color} name={state.icon} size={11} />}
    <Text style={[styles.badgeText, { color: state.color }]}>{state.label}</Text>
  </View>;
}

function RunRow({ run, apps, onPress, onLongPress, selected, selecting, first, last }: {
  run: HistoryRun; apps: Record<string, { icon: Icon }>; onPress: () => void; onLongPress: () => void;
  selected: boolean; selecting: boolean; first: boolean; last: boolean;
}) {
  const done = run.steps.filter((step) => step.status === 'succeeded').length;
  return <Pressable accessibilityHint="Opens run details" accessibilityRole="button" accessibilityState={{ selected }} delayLongPress={300}
    onLongPress={onLongPress} onPress={onPress}
    style={({ pressed }) => [styles.row, first && styles.rowFirst, last && styles.rowLast, selected && styles.rowSelected, pressed && { backgroundColor: '#EFEFEF' }]}>
    {selecting ? <View style={[styles.checkbox, selected && styles.checkboxOn]}>
      {selected ? <IconifyIcon color="#FFFFFF" name="lucide:check" size={13} /> : null}
    </View> : null}
    <AppStack apps={apps} keys={run.steps.map((step) => step.app)} />
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text numberOfLines={1} style={styles.rowTitle}>{run.workflowName}</Text>
      <Text numberOfLines={1} style={styles.rowMeta}>
        {time(run.createdAt)} · {done}/{run.steps.length} {run.steps.length === 1 ? 'step' : 'steps'}{run.manual ? ' · Manual' : ''}
      </Text>
      {run.error ? <Text numberOfLines={1} style={styles.rowError}>{run.error}</Text> : null}
    </View>
    <StatusBadge run={run} />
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
    <Animated.View style={[styles.sheet, tall && styles.sheetTall, { bottom: Math.max(insets.bottom, 8), transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [600, 0] }) }] }]}>
      <View style={styles.grabber} />
      {children(close)}
    </Animated.View>
  </Modal>;
}

function OptionSheet({ title, options, onSelect, onClose }: {
  title: string; options: { key: string; label: string; icon: Icon; hint?: string; selected: boolean }[];
  onSelect: (key: string) => void; onClose: () => void;
}) {
  return <Sheet onClose={onClose}>{(close) => <>
    <Text style={styles.sheetTitle}>{title}</Text>
    <ScrollView contentContainerStyle={{ gap: 6, paddingBottom: 4 }} showsVerticalScrollIndicator={false} style={{ maxHeight: 420 }}>
      {options.map((option) => <Pressable accessibilityRole="menuitem" accessibilityState={{ selected: option.selected }} key={option.key || 'all'}
        onPress={() => { onSelect(option.key); close(); }} style={({ pressed }) => [styles.option, option.selected && styles.optionOn, pressed && styles.pressed]}>
        <View style={styles.optionIcon}><IconifyIcon color={INK} name={option.icon} size={16} /></View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={styles.optionText}>{option.label}</Text>
          {option.hint ? <Text style={styles.optionHint}>{option.hint}</Text> : null}
        </View>
        {option.selected ? <IconifyIcon color={INK} name="lucide:check" size={17} /> : null}
      </Pressable>)}
    </ScrollView>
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
  header: { alignItems: 'center', flexDirection: 'row', height: 56, justifyContent: 'space-between' },
  circle: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', borderRadius: 17, borderWidth: 1, height: 34, justifyContent: 'center', width: 34 },
  pressed: { opacity: 0.6 },
  title: { ...t, fontSize: 32, fontWeight: '800', letterSpacing: -1.2, marginTop: 4 },
  subtitle: { ...t, color: MUTED, fontSize: 13, marginTop: 4 },

  cards: { flexDirection: 'row', gap: 8, marginTop: 20 },
  card: { backgroundColor: SURFACE, borderRadius: 16, flex: 1, gap: 10, paddingHorizontal: 12, paddingVertical: 14 },
  cardLabel: { ...t, color: '#333333', fontSize: 12 },
  cardValue: { ...t, fontSize: 19, letterSpacing: -0.4 },

  search: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 14, flexDirection: 'row', gap: 10, height: 46, marginTop: 16, paddingHorizontal: 14 },
  searchInput: { ...t, flex: 1, fontSize: 15, height: '100%', outlineStyle: 'none' } as object,
  chips: { gap: 8, paddingTop: 12 },
  chip: { alignItems: 'center', borderColor: '#EAEAEA', borderRadius: 999, borderWidth: 1, flexDirection: 'row', gap: 6, height: 36, paddingHorizontal: 14 },
  chipActive: { backgroundColor: INK, borderColor: INK },
  chipDot: { borderRadius: 4, height: 7, width: 7 },
  chipText: { ...t, fontSize: 13, fontWeight: '600' },
  chipTextActive: { color: '#FFFFFF' },
  chipCount: { ...t, color: MUTED, fontSize: 12 },
  chipCountActive: { color: 'rgba(255,255,255,0.7)' },
  filterRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  filter: { alignItems: 'center', backgroundColor: SURFACE, borderColor: 'transparent', borderRadius: 12, borderWidth: 1, flex: 1, flexDirection: 'row', gap: 8, height: 40, paddingHorizontal: 12 },
  filterActive: { backgroundColor: '#FFFFFF', borderColor: INK },
  filterText: { ...t, flex: 1, fontSize: 13, fontWeight: '500' },

  sectionTitle: { ...t, color: MUTED, fontSize: 13, fontWeight: '600', marginBottom: 8, marginTop: 24 },
  row: { alignItems: 'center', backgroundColor: SURFACE, flexDirection: 'row', gap: 12, marginBottom: 2, padding: 12, paddingRight: 14 },
  rowFirst: { borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  rowLast: { borderBottomLeftRadius: 18, borderBottomRightRadius: 18, marginBottom: 0 },
  rowSelected: { backgroundColor: '#ECECEC' },
  rowTitle: { ...t, fontSize: 15, fontWeight: '500' },
  rowMeta: { ...t, color: MUTED, fontSize: 12, marginTop: 2 },
  rowError: { ...t, color: '#D93D42', fontSize: 12, marginTop: 3 },
  checkbox: { alignItems: 'center', borderColor: '#C8C8C8', borderRadius: 11, borderWidth: 1.5, height: 22, justifyContent: 'center', width: 22 },
  checkboxOn: { backgroundColor: INK, borderColor: INK },
  appStack: { height: 40 },
  appBubble: { alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 20, height: 40, justifyContent: 'center', width: 40 },
  appBubbleStacked: { borderColor: SURFACE, borderWidth: 2, position: 'absolute', top: 0 },
  badge: { alignItems: 'center', borderRadius: 999, flexDirection: 'row', gap: 4, height: 24, paddingHorizontal: 9 },
  badgeText: { fontFamily: Fonts.sans, fontSize: 12, fontWeight: '600' },

  state: { alignItems: 'center', paddingHorizontal: 24, paddingVertical: 56 },
  stateIcon: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 26, height: 52, justifyContent: 'center', width: 52 },
  stateTitle: { ...t, fontSize: 17, fontWeight: '700', letterSpacing: -0.3, marginTop: 14 },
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

  scrim: { ...StyleSheet.absoluteFill, backgroundColor: '#0E0F11' } as object,
  sheet: {
    backgroundColor: '#FFFFFF', borderCurve: 'continuous', borderRadius: 40, left: 8, paddingBottom: 18, paddingHorizontal: 20, position: 'absolute', right: 8,
    boxShadow: '0 12px 40px rgba(16,17,20,0.16)',
  } as object,
  sheetTall: { height: '82%' },
  grabber: { alignSelf: 'center', backgroundColor: '#E4E4E4', borderRadius: 3, height: 5, marginBottom: 14, marginTop: 10, width: 38 },
  sheetTitle: { ...t, fontSize: 17, fontWeight: '700', letterSpacing: -0.3, marginBottom: 14, textAlign: 'center' },
  option: { alignItems: 'center', backgroundColor: '#F4F4F6', borderColor: 'transparent', borderRadius: 18, borderWidth: 1.5, flexDirection: 'row', gap: 12, minHeight: 56, paddingHorizontal: 12, paddingVertical: 10 },
  optionOn: { backgroundColor: '#FFFFFF', borderColor: '#25262B' },
  optionIcon: { alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 16, height: 32, justifyContent: 'center', width: 32 },
  optionText: { ...t, fontSize: 15, fontWeight: '600', letterSpacing: -0.2 },
  optionHint: { ...t, color: MUTED, fontSize: 12, marginTop: 1 },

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
