import { ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Animated, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { BlurTargetView, BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/auth-context';
import { Workflow, workflowsApi } from '@/auth/auth-api';
import { BOTTOM_NAV_SPACE, BottomNav } from '@/components/bottom-nav';
import { AiPrompt } from '@/components/explore-screen';
import { Anchor, ContextMenu, MenuItem, WorkflowRow, WorkflowCard } from '@/components/folder-screen';
import { IconifyIcon } from '@/components/iconify-icon';
import { useToast } from '@/components/toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/auth/query-client';
import { Template, TemplateCard } from '@/components/template-card';
import { Fonts } from '@/constants/theme';
import { useUnreadCount } from '@/components/notifications-store';
import { workflowAppIcons, workflowSummary } from '@/auth/workflow-app-icons';

const INK = '#111111';
const SURFACE = '#F5F5F5';
const MUTED = '#8A8A8A';
const NATIVE = Platform.OS !== 'web';

type IconName = `${string}:${string}`;


export const TEMPLATES: Template[] = [
    { id: 'social', title: 'Post a message with a new tweet from a watched Twitter account in Discord', description: 'Share every new post from accounts you follow with your community, formatted and on time.', icons: ['simple-icons:x', 'logos:discord-icon'], tint: '#EEF0FB', used: '1066' },
    { id: 'research', title: 'Find YouTube videos by keywords, summarize with ChatGPT, and email the results', description: 'Discover relevant YouTube videos using keyword search, get concise summaries with ChatGPT, and receive them by email.', icons: ['logos:youtube-icon', 'logos:google-ads', 'logos:google-gmail', 'logos:openai-icon', 'thesvg-color:google-sheets-2026'], tint: '#F8E9EC', used: '5092' },
    { id: 'transcribe', title: 'Transcribe audio files from Google Drive using OpenAI Whisper', description: 'Transcribe audio stored on Google Drive, save it to a Google Doc and instantly share it.', icons: ['thesvg-color:google-drive-2026', 'logos:openai-icon', 'logos:google-gmail'], tint: '#E9EEEA', used: '2117' },
    { id: 'support', title: 'Route support messages with AI to Linear, Notion, or your tracker', description: 'AI sorts every Slack request: urgent ones become Linear issues and alert on-call, ideas go to Notion, the rest is logged.', icons: ['logos:slack-icon', 'logos:openai-icon', 'logos:linear-icon', 'logos:google-gmail', 'logos:notion-icon', 'thesvg-color:google-sheets-2026'], tint: '#F3F0E8', used: '3841' },
];

/** First two distinct apps along the flow, starting from the trigger. */
export function topApps(workflow: Workflow): IconName[] {
    const icons = workflowAppIcons(workflow);
    return icons.length ? icons : ['lucide:workflow'];
}

function TeamsArt({ width }: { width: number }) {
    return (
        <Svg width={width} height={width * 1.11} viewBox="0 0 200 222">
            <Defs>
                <LinearGradient id="teamFront" x1="0%" y1="0%" x2="65%" y2="100%">
                    <Stop offset="0" stopColor="#9DADFA" />
                    <Stop offset="1" stopColor="#6174DE" />
                </LinearGradient>
            </Defs>
            <G transform="rotate(-15 65 106)">
                <Rect x={17} y={46} width={96} height={120} rx={19} fill="#FCDB76" />
                <Circle cx={58} cy={83} r={15} fill="#FFF9E7" />
                <Path d="M30 128C30 97 86 97 86 128Q86 134 80 134H36Q30 134 30 128Z" fill="#FFF9E7" />
            </G>
            <G transform="rotate(15 135 106)">
                <Rect x={87} y={46} width={96} height={120} rx={19} fill="#F6A59F" />
                <Circle cx={142} cy={83} r={15} fill="#FFF3F1" />
                <Path d="M114 128C114 97 170 97 170 128Q170 134 164 134H120Q114 134 114 128Z" fill="#FFF3F1" />
            </G>
            <Rect x={49} y={68} width={102} height={124} rx={21} fill="url(#teamFront)" stroke="#FFFFFF" strokeWidth={5} />
            <Circle cx={100} cy={112} r={18} fill="#FFFFFF" />
            <Path d="M68 162C68 128 132 128 132 162Q132 169 125 169H75Q68 169 68 162Z" fill="#FFFFFF" />
        </Svg>
    );
}

/** Maps saved workflows onto the folder screen's card model. */
function toWorkflowRow(workflow: Workflow): WorkflowRow {
    return { id: workflow.id, name: workflow.name, folderId: workflow.folderId, icons: topApps(workflow), owner: 'You', ...workflowSummary(workflow) };
}


export function Dashboard() {
    const { user } = useAuth();
    const toast = useToast();
    const unread = useUnreadCount();
    const [avatarFailed, setAvatarFailed] = useState(false);
    const insets = useSafeAreaInsets();
    const blurTarget = useRef<ComponentRef<typeof View>>(null);
    const window = useWindowDimensions();
    // Static web rendering has no real window size; use a phone width until hydrated.
    const [hydrated, setHydrated] = useState(false);
    useEffect(() => setHydrated(true), []);
    const width = hydrated ? window.width : 390;
    const cardWidth = width < 680 ? Math.min(width - 54, 330) : 346;
    const topPad = Math.max(insets.top, 16);
    const scrollY = useRef(new Animated.Value(0)).current;
    const onScroll = Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: NATIVE });
    const barFade = scrollY.interpolate({ inputRange: [8, 36], outputRange: [0, 1], extrapolate: 'clamp' });
    const [menu, setMenu] = useState<{ items: MenuItem[]; anchor: Anchor } | null>(null);
    const aiRef = useRef<TextInput>(null);
    const touchInside = useRef(false);
    const initials = user?.name?.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'U';

    const queryClient = useQueryClient();
    const workflowQueryKey = queryKeys.workflows(user?.id);
    const workflowQuery = useQuery({ queryKey: workflowQueryKey, queryFn: () => workflowsApi.list(), enabled: Boolean(user?.id) });
    useEffect(() => { if (workflowQuery.error) toast.error('Could not load workflows'); }, [workflowQuery.error, toast]);
    const workflows = workflowQuery.data ?? [];
    const drafts = workflows.filter((workflow) => workflow.status !== 'active').map(toWorkflowRow);
    const live = workflows.filter((workflow) => workflow.status === 'active').map(toWorkflowRow);
    useFocusEffect(useCallback(() => {
        void queryClient.refetchQueries({ queryKey: workflowQueryKey, stale: true });
    }, [queryClient, workflowQueryKey]));

    const blurInputs = () => {
        if (touchInside.current) { touchInside.current = false; return; }
        if (!aiRef.current?.isFocused()) return;
        aiRef.current.blur(); Keyboard.dismiss();
    };
    const open = (workflow: WorkflowRow) => router.push({ pathname: '/canvas', params: { workflowId: workflow.id } });
    const openMenu = (workflow: WorkflowRow, x: number, y: number, w: number, h: number) => setMenu({
        anchor: y + h + 160 > window.height ? { bottom: window.height - y + 6, right: Math.max(16, width - (x + w)) } : { top: y + h + 6, right: Math.max(16, width - (x + w)) },
        items: [
            { label: 'Open', icon: 'lucide:square-pen', onPress: () => open(workflow) },
            { label: 'View history', icon: 'lucide:history', onPress: () => router.push('/history') },
            { label: 'Delete', icon: 'lucide:trash-2', destructive: true, divider: true, onPress: () => Alert.alert('Delete workflow?', `“${workflow.name}” and its run history will be removed. This can’t be undone.`, [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => {
                    const previous = queryClient.getQueryData<Workflow[]>(workflowQueryKey);
                    queryClient.setQueryData<Workflow[]>(workflowQueryKey, (items) => items?.filter((item) => item.id !== workflow.id));
                    void workflowsApi.remove(workflow.id).then(() => {
                        toast.success('Workflow deleted');
                        if (workflow.folderId) {
                            void queryClient.invalidateQueries({ queryKey: queryKeys.folderWorkflows(user?.id, workflow.folderId) });
                            void queryClient.invalidateQueries({ queryKey: queryKeys.folders(user?.id) });
                        }
                    }).catch(() => { queryClient.setQueryData(workflowQueryKey, previous); toast.error('Could not delete workflow'); }).finally(() => { void queryClient.invalidateQueries({ queryKey: workflowQueryKey }); });
                } },
            ]) },
        ],
    });
    const list = (items: WorkflowRow[], empty: { icon: IconName; title: string; text: string }) => items.length
        ? <View style={styles.list}>{items.slice(0, 4).map((workflow) => <WorkflowCard key={workflow.id} onLongPress={() => undefined}
            onMore={(x, y, w, h) => openMenu(workflow, x, y, w, h)} onPress={() => open(workflow)} selected={false} selecting={false} workflow={workflow} />)}</View>
        : <View style={styles.empty}>
            <View style={styles.emptyIcon}><IconifyIcon color={INK} name={empty.icon} size={20} /></View>
            <View style={{ flex: 1 }}>
                <Text style={styles.emptyTitle}>{empty.title}</Text>
                <Text style={styles.emptyText}>{empty.text}</Text>
            </View>
        </View>;

    return (
        <View onTouchStart={blurInputs} style={styles.screen}>
            <BlurTargetView ref={blurTarget} style={styles.screen}>
                <Animated.ScrollView contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 10) + BOTTOM_NAV_SPACE - 2, paddingTop: topPad + 56 }}
                    keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false}>
                    <View style={styles.content}>
                        <AiPrompt inputRef={aiRef} minHeight={92} onSend={() => toast.show({ message: 'AI workflow builder is on the way', type: 'info' })} onTouchInside={() => { touchInside.current = true; }} />

                        <Pressable accessibilityHint="Opens Teams" accessibilityLabel="Teams" accessibilityRole="button" onPress={() => router.push('/teams')}
                            style={({ pressed }) => [styles.teams, pressed && styles.teamsPressed]}>
                            <TeamsArt width={62} />
                            <View style={{ flex: 1, minWidth: 0 }}>
                                <Text style={styles.teamsTitle}>Teams</Text>
                                <Text numberOfLines={1} style={styles.teamsSub}>Shared folders and workflows</Text>
                            </View>
                            <IconifyIcon color="#A0A0A5" name="lucide:chevron-right" size={18} />
                        </Pressable>
                    </View>

                    <View style={[styles.content, styles.sectionHead]}>
                        <Text style={styles.sectionTitle}>Suggested workflows</Text>
                        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.replace('/explore')} style={styles.sectionAction}>
                            <Text style={styles.sectionActionText}>Browse all</Text>
                            <IconifyIcon color={MUTED} name="lucide:chevron-right" size={15} />
                        </Pressable>
                    </View>
                    <ScrollView contentContainerStyle={[styles.track, { paddingHorizontal: 16 + Math.max(0, (width - 1244) / 2) }]} decelerationRate="fast" horizontal
                        showsHorizontalScrollIndicator={false} snapToInterval={cardWidth + 14}>
                        {TEMPLATES.map((card) => <TemplateCard card={card} dark={card.id === 'research'} key={card.id} width={cardWidth} />)}
                    </ScrollView>

                    <View style={styles.content}>
                        {([
                            { title: 'Drafts', items: drafts, empty: { icon: 'lucide:pencil-line' as IconName, title: 'No drafts yet', text: 'Workflows you save appear here.' } },
                            { title: 'Active workflows', items: live, empty: { icon: 'lucide:radio' as IconName, title: 'Nothing live yet', text: 'Turn on a workflow to run it automatically.' } },
                        ]).map((section) => <View key={section.title}>
                            <View style={styles.sectionHead}>
                                <Text style={styles.sectionTitle}>{section.title}{section.items.length ? <Text style={styles.sectionCount}>  {section.items.length}</Text> : null}</Text>
                                <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.replace('/workflows')} style={styles.sectionAction}>
                                    <Text style={styles.sectionActionText}>View all</Text>
                                    <IconifyIcon color={MUTED} name="lucide:chevron-right" size={15} />
                                </Pressable>
                            </View>
                            {list(section.items, section.empty)}
                        </View>)}
                    </View>
                </Animated.ScrollView>
            </BlurTargetView>

            {/* Pinned header, matching the other tabs: frosted backdrop fades in on scroll. */}
            <View pointerEvents="box-none" style={[styles.topBar, { height: topPad + 54 }]}>
                <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: barFade }]}>
                    <BlurView blurMethod={Platform.OS === 'android' ? 'dimezisBlurView' : undefined} blurTarget={Platform.OS === 'android' ? blurTarget : undefined}
                        intensity={Platform.OS === 'ios' ? 30 : 24} style={StyleSheet.absoluteFill} tint="light" />
                    <Svg height="100%" preserveAspectRatio="none" style={StyleSheet.absoluteFill} viewBox="0 0 1 1" width="100%">
                        <Defs>
                            <LinearGradient id="home-topbar-fade" x1="0" x2="0" y1="0" y2="1">
                                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.94} />
                                <Stop offset="0.75" stopColor="#FFFFFF" stopOpacity={0.8} />
                                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0.35} />
                            </LinearGradient>
                        </Defs>
                        <Rect fill="url(#home-topbar-fade)" height={1} width={1} />
                    </Svg>
                </Animated.View>
                <View pointerEvents="box-none" style={[styles.content, styles.header, { marginTop: topPad }]}>
                    <Image accessibilityLabel="Taskvyn" contentFit="contain" source={require('@/assets/taskvyn.icon/black.svg')} style={styles.logo} />
                    <View style={styles.headerActions}>
                        <Pressable accessibilityLabel={unread ? `Notifications, ${unread} unread` : 'Notifications'} accessibilityRole="button" onPress={() => router.push('/notifications')}
                            style={({ pressed }) => [styles.circle, pressed && styles.pressed]}>
                            <IconifyIcon color={INK} name="lucide:bell" size={17} />
                            {unread ? <View pointerEvents="none" style={styles.bellBadge}><Text style={styles.bellBadgeText}>{unread > 9 ? '9+' : unread}</Text></View> : null}
                        </Pressable>
                        <Pressable accessibilityLabel="Open settings" accessibilityRole="button" onPress={() => router.push('/settings')} style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}>
                            {user?.avatarUrl && !avatarFailed
                                ? <Image contentFit="cover" onError={() => setAvatarFailed(true)} source={{ uri: user.avatarUrl }} style={styles.avatar} transition={200} />
                                : <View style={styles.avatarFallback}><Text style={styles.avatarText}>{initials}</Text></View>}
                        </Pressable>
                    </View>
                </View>
            </View>

            {menu ? <ContextMenu anchor={menu.anchor} items={menu.items} onClose={() => setMenu(null)} /> : null}
            <BottomNav blurTarget={blurTarget} />
        </View>
    );
}

const t = { color: INK, fontFamily: Fonts.sans } as const;
const styles = StyleSheet.create({
    screen: { backgroundColor: '#FFFFFF', flex: 1 },
    content: { alignSelf: 'center', maxWidth: 1244, paddingHorizontal: 16, width: '100%' },
    topBar: { left: 0, position: 'absolute', right: 0, top: 0 },
    header: { alignItems: 'center', flexDirection: 'row', height: 56, justifyContent: 'space-between' },
    logo: { height: 32, width: 32 },
    headerActions: { alignItems: 'center', flexDirection: 'row', gap: 10 },
    bellBadge: { alignItems: 'center', backgroundColor: '#2F6BEA', borderColor: '#FFFFFF', borderRadius: 10, borderWidth: 2, height: 20, justifyContent: 'center', minWidth: 20, paddingHorizontal: 4, position: 'absolute', right: -7, top: -6 },
    bellBadgeText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 10.5, fontVariant: ['tabular-nums'], fontWeight: '700', lineHeight: 13 },
    circle: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', borderRadius: 17, borderWidth: 1, height: 34, justifyContent: 'center', width: 34 },
    avatar: { borderRadius: 17, height: 34, overflow: 'hidden', width: 34 },
    avatarFallback: { alignItems: 'center', backgroundColor: '#1D1D1F', borderRadius: 17, height: 34, justifyContent: 'center', width: 34 },
    avatarText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 12, fontWeight: '700' },
    pressed: { opacity: 0.6 },


    teams: { alignItems: 'center', backgroundColor: '#F5F5F5', borderRadius: 20, flexDirection: 'row', gap: 14, marginTop: 16, paddingLeft: 12, paddingRight: 14, paddingVertical: 10 },
    teamsPressed: { backgroundColor: '#EFEFF1' },
    teamsTitle: { ...t, fontSize: 16, fontWeight: '600', letterSpacing: -0.25 },
    teamsSub: { color: MUTED, fontFamily: Fonts.serif, fontSize: 13, fontStyle: 'italic', letterSpacing: -0.3, marginTop: 3 },

    sectionHead: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14, marginTop: 34 },
    sectionTitle: { ...t, fontSize: 22, letterSpacing: -0.5 },
    sectionCount: { color: MUTED, fontSize: 15, fontWeight: '600' },
    sectionAction: { alignItems: 'center', flexDirection: 'row', gap: 2 },
    sectionActionText: { ...t, color: MUTED, fontSize: 13, fontWeight: '500' },
    track: { gap: 14, paddingBottom: 4 },
    list: { gap: 8 },
    empty: { alignItems: 'center', borderColor: '#EDEDED', borderRadius: 20, borderStyle: 'dashed', borderWidth: 1.5, flexDirection: 'row', gap: 12, minHeight: 72, padding: 14 },
    emptyIcon: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 19, height: 38, justifyContent: 'center', width: 38 },
    emptyTitle: { ...t, fontSize: 14.5, fontWeight: '600', letterSpacing: -0.2 },
    emptyText: { ...t, color: MUTED, fontSize: 12.5, marginTop: 3 },


});
