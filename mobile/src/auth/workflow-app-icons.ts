import type { Workflow, WorkflowListItem } from './auth-api';

export type WorkflowIcon = `${string}:${string}`;
export type WorkflowSummary = { status: 'live' | 'draft' | 'stopped' | 'error'; meta: string; runs?: string };

function editedAgo(iso: string) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'Edited just now';
  if (minutes < 60) return `Edited ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Edited ${hours} hr ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'Edited yesterday' : `Edited ${days} days ago`;
}

export function workflowSummary(workflow: Pick<Workflow, 'status' | 'lastRunAt' | 'pollIntervalSeconds' | 'updatedAt'>): WorkflowSummary {
  if (workflow.status === 'active') return { status: 'live', meta: workflow.lastRunAt ? editedAgo(workflow.lastRunAt).replace('Edited', 'Ran') : 'Waiting for events', runs: `every ${Math.round(workflow.pollIntervalSeconds / 60)} min` };
  if (workflow.status === 'paused') return { status: 'stopped', meta: `Stopped · ${editedAgo(workflow.updatedAt)}` };
  if (workflow.status === 'error') return { status: 'error', meta: 'Turned off · needs attention' };
  return { status: 'draft', meta: editedAgo(workflow.updatedAt) };
}

const APP_ICONS: Record<string, WorkflowIcon> = {
  webhooks: 'logos:webhooks', slack: 'logos:slack-icon', openai: 'logos:openai-icon', google_drive: 'thesvg-color:google-drive-2026',
  discord: 'logos:discord-icon', notion: 'logos:notion-icon', airtable: 'logos:airtable', github: 'logos:github-icon',
  gmail: 'logos:google-gmail', google_sheets: 'thesvg-color:google-sheets-2026', google_forms: 'thesvg-color:google-forms-2026',
  google_calendar: 'logos:google-calendar', teams: 'logos:microsoft-teams', asana: 'logos:asana-icon', trello: 'logos:trello',
  hubspot: 'logos:hubspot', salesforce: 'logos:salesforce', stripe: 'logos:stripe', shopify: 'logos:shopify',
  dropbox: 'logos:dropbox', jira: 'logos:jira', zoom: 'logos:zoom-icon', whatsapp: 'logos:whatsapp-icon', linear: 'logos:linear-icon',
};

/** Matches dashboard icon order: first two distinct apps along the saved flow. */
export function workflowAppIcons(workflow: Pick<Workflow, 'canvas' | 'trigger' | 'steps'> | Pick<WorkflowListItem, 'canvas' | 'trigger' | 'steps'>): WorkflowIcon[] {
  const nodes = (workflow.canvas?.nodes ?? []) as { key?: string; parent?: string | null; icon?: WorkflowIcon }[];
  const ordered: typeof nodes = [];
  const queue = nodes.filter((node) => !node.parent);
  while (queue.length) {
    const node = queue.shift()!;
    ordered.push(node);
    queue.push(...nodes.filter((child) => child.parent === node.key));
  }
  const fromCanvas = [...new Set(ordered.map((node) => node.icon).filter((icon): icon is WorkflowIcon => Boolean(icon)))];
  if (fromCanvas.length) return fromCanvas.slice(0, 2);
  const fromDefinition = [...new Set([...(workflow.trigger ? [APP_ICONS[workflow.trigger.app]] : []), ...workflow.steps.map((step) => APP_ICONS[step.app])].filter((icon): icon is WorkflowIcon => Boolean(icon)))];
  return fromDefinition.slice(0, 2);
}
