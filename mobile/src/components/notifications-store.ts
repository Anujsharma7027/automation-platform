import { useSyncExternalStore } from 'react';

import type { Icon } from '@/components/folder-screen';

export type Notice = {
  id: string; title: string; body: string; bold?: string[]; icon: Icon; tone: 'neutral' | 'success' | 'danger' | 'accent';
  group: 'Today' | 'Yesterday' | 'Earlier'; time: string; action?: { label: string; href: '/history' | '/workflows' | '/teams' | '/activity' | '/settings' }; read: boolean;
};

// UI-only sample notifications until the notifications API is available.
let notices: Notice[] = [
  { id: 'n1', title: 'Workflow failed', body: 'Lead follow-up stopped at step 2. Gmail rejected the message.', bold: ['Lead follow-up'], icon: 'lucide:circle-alert', tone: 'danger', group: 'Today', time: '10 mins ago', action: { label: 'Fix now', href: '/history' }, read: false },
  { id: 'n2', title: 'Run completed', body: 'Invoice reminders sent 24 emails and added 24 rows to Finance tracker.', bold: ['Invoice reminders', '24 emails'], icon: 'lucide:circle-check', tone: 'success', group: 'Today', time: '1 hour ago', action: { label: 'View', href: '/history' }, read: false },
  { id: 'n3', title: 'Linked app expired', body: 'Google Sheets access for finance@acme.com expired. 1 workflow is paused.', bold: ['finance@acme.com'], icon: 'lucide:unplug', tone: 'danger', group: 'Today', time: '3 hours ago', action: { label: 'Reconnect', href: '/teams' }, read: false },
  { id: 'n4', title: 'New team member', body: 'Arjun Rao joined Growth team and can now edit shared workflows.', bold: ['Arjun Rao', 'Growth team'], icon: 'lucide:user-plus', tone: 'accent', group: 'Today', time: '5 hours ago', action: { label: 'View', href: '/teams' }, read: false },
  { id: 'n5', title: 'Task limit at 80%', body: 'Your team used 16,000 of 20,000 tasks this month. Resets in 9 days.', bold: ['16,000 of 20,000'], icon: 'lucide:gauge', tone: 'neutral', group: 'Yesterday', time: 'Yesterday, 6:40 PM', action: { label: 'View', href: '/activity' }, read: false },
  { id: 'n6', title: 'Workflow shared with you', body: 'Sarah Kim shared Weekly digest in the Operations folder.', bold: ['Sarah Kim', 'Weekly digest'], icon: 'lucide:folder-open', tone: 'neutral', group: 'Yesterday', time: 'Yesterday, 2:15 PM', action: { label: 'Open', href: '/workflows' }, read: true },
  { id: 'n7', title: 'Workflow turned on', body: 'Standup summary is live and checks Slack every 2 minutes.', bold: ['Standup summary'], icon: 'lucide:zap', tone: 'neutral', group: 'Yesterday', time: 'Yesterday, 9:02 AM', read: true },
  { id: 'n8', title: 'Security check', body: 'A new sign-in from Chrome on macOS. If this wasn’t you, review your sessions.', bold: ['Chrome on macOS'], icon: 'lucide:shield-check', tone: 'neutral', group: 'Earlier', time: '21/5/2026', action: { label: 'Review', href: '/settings' }, read: true },
  { id: 'n9', title: 'Weekly report ready', body: 'Your workflows saved about 14 hours last week across 1,240 runs.', bold: ['14 hours', '1,240 runs'], icon: 'lucide:chart-column', tone: 'neutral', group: 'Earlier', time: '19/5/2026', action: { label: 'View', href: '/activity' }, read: true },
];

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useNotifications() {
  return useSyncExternalStore(subscribe, () => notices, () => notices);
}
export function useUnreadCount() {
  return useNotifications().filter((n) => !n.read).length;
}
export function markRead(id: string) { notices = notices.map((n) => (n.id === id ? { ...n, read: true } : n)); emit(); }
export function markAllRead() { notices = notices.map((n) => ({ ...n, read: true })); emit(); }
export function removeNotice(id: string) { notices = notices.filter((n) => n.id !== id); emit(); }
