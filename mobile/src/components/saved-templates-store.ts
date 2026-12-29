import { useSyncExternalStore } from 'react';

import type { Template } from '@/components/template-card';

// UI-only saved list (newest first) until saved templates sync to the account.
let saved: Template[] = [];
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function toggleSaved(card: Template): boolean {
  const on = saved.some((t) => t.id === card.id);
  saved = on ? saved.filter((t) => t.id !== card.id) : [card, ...saved];
  listeners.forEach((l) => l());
  return !on;
}
export function useSavedTemplates() {
  return useSyncExternalStore(subscribe, () => saved, () => saved);
}
export function useIsSaved(id: string) {
  return useSavedTemplates().some((t) => t.id === id);
}
