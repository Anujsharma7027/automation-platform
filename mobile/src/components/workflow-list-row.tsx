import { useRef, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Workflow, WorkflowListItem } from '@/auth/auth-api';
import { workflowAppIcons, workflowSummary } from '@/auth/workflow-app-icons';
import { IconifyIcon } from '@/components/iconify-icon';
import { Fonts } from '@/constants/theme';

export type WorkflowRowData = {
  id: string;
  name: string;
  folderId: string | null;
  icons: `${string}:${string}`[];
  status: 'live' | 'draft' | 'stopped' | 'error';
  meta: string;
  runs?: string;
  owner: string;
};

export function workflowListItem(workflow: Workflow | WorkflowListItem, owner = 'You'): WorkflowRowData {
  const icons = workflowAppIcons(workflow);
  return {
    id: workflow.id,
    name: workflow.name,
    folderId: workflow.folderId,
    icons: icons.length ? icons : ['lucide:workflow'],
    owner,
    ...workflowSummary(workflow),
  };
}

const INK = '#111111';
const SURFACE = '#F5F5F5';
const MUTED = '#8A8A8A';
const ACCENT = '#2F6BEA';

function IconStack({ icons, size = 38 }: { icons: WorkflowRowData['icons']; size?: number }) {
  return <View style={styles.iconStack}>
    {icons.slice(0, 2).map((icon, i) => <View key={`${icon}-${i}`} style={[styles.appIcon, { borderRadius: size / 2, height: size, width: size }, i > 0 && { marginLeft: -9 }]}>
      <IconifyIcon name={icon} size={Math.round(size * 0.5)} />
    </View>)}
  </View>;
}

export function WorkflowListRow({ workflow, selecting, selected, onPress, onLongPress, onMore }: {
  workflow: WorkflowRowData;
  selecting: boolean;
  selected: boolean;
  onPress: () => void;
  onLongPress: () => void;
  onMore: (x: number, y: number, w: number, h: number) => void;
}) {
  const live = workflow.status === 'live';
  const more = useRef<ComponentRef<typeof View>>(null);
  return <Pressable accessibilityHint={selecting ? undefined : 'Opens the workflow editor. Long press to select.'}
    accessibilityLabel={`${workflow.name}, ${live ? 'live' : workflow.status}`}
    accessibilityRole={selecting ? 'checkbox' : 'button'} accessibilityState={selecting ? { checked: selected } : undefined}
    delayLongPress={320} onLongPress={onLongPress} onPress={onPress}
    style={({ pressed }) => [styles.card, selected && styles.cardOn, pressed && !selected && styles.cardPressed]}>
    <IconStack icons={workflow.icons} />
    <View style={styles.cardCopy}>
      <Text numberOfLines={1} style={styles.cardName}>{workflow.name}</Text>
      <View style={styles.cardMetaRow}>
        {live ? <>
          <View style={styles.liveDot} />
          <Text style={styles.cardLive}>Live</Text>
          <Text numberOfLines={1} style={styles.cardMeta}> · {workflow.meta}{workflow.runs ? ` · ${workflow.runs}` : ''}</Text>
        </> : <>
          {workflow.status === 'error' ? <View style={[styles.statusDot, { backgroundColor: '#D93D42' }]} /> : null}
          <Text numberOfLines={1} style={[styles.cardMeta, workflow.status === 'error' && { color: '#D93D42' }]}>{workflow.meta}</Text>
        </>}
      </View>
    </View>
    {selecting
      ? <View style={[styles.check, selected && styles.checkOn]}>{selected ? <IconifyIcon color="#FFFFFF" name="lucide:check" size={14} /> : null}</View>
      : <Pressable accessibilityLabel={`More actions for ${workflow.name}`} hitSlop={8} onPress={() => more.current?.measureInWindow((x, y, w, h) => onMore(x, y, w, h))}
        ref={more} style={({ pressed }) => [styles.more, pressed && styles.morePressed]}>
        <IconifyIcon color="#6E6E73" name="lucide:ellipsis-vertical" size={17} />
      </Pressable>}
  </Pressable>;
}

const t = { color: INK, fontFamily: Fonts.sans } as const;
const styles = StyleSheet.create({
  card: { alignItems: 'center', backgroundColor: SURFACE, borderColor: 'transparent', borderRadius: 20, borderWidth: 1.5, flexDirection: 'row', gap: 12, minHeight: 72, paddingLeft: 12, paddingRight: 8, paddingVertical: 12 },
  cardPressed: { backgroundColor: '#EFEFF1' },
  cardOn: { backgroundColor: '#EEF3FE', borderColor: '#CBDBFB' },
  iconStack: { alignItems: 'center', flexDirection: 'row', flexShrink: 0, width: 67 },
  appIcon: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: SURFACE, borderWidth: 2, justifyContent: 'center' },
  cardCopy: { flex: 1, minWidth: 0 },
  cardName: { ...t, fontSize: 15, fontWeight: '600', letterSpacing: -0.2 },
  cardMetaRow: { alignItems: 'center', flexDirection: 'row', marginTop: 5 },
  cardMeta: { ...t, color: MUTED, flexShrink: 1, fontSize: 12 },
  cardLive: { color: '#2F8F57', fontFamily: Fonts.sans, fontSize: 12, fontWeight: '600' },
  liveDot: { backgroundColor: '#38A867', borderColor: '#DDF3E5', borderRadius: 5, borderWidth: 2, height: 10, marginRight: 5, width: 10 },
  statusDot: { borderRadius: 3, height: 6, marginRight: 6, width: 6 },
  more: { alignItems: 'center', borderRadius: 16, height: 32, justifyContent: 'center', width: 32 },
  morePressed: { backgroundColor: 'rgba(17,17,17,0.06)' },
  check: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#C9C9CF', borderRadius: 12, borderWidth: 1.5, height: 24, justifyContent: 'center', marginRight: 6, width: 24 },
  checkOn: { backgroundColor: ACCENT, borderColor: ACCENT },
});
