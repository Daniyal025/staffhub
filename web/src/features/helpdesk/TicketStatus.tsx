import { Archive, Check, CircleDot, LoaderCircle, TriangleAlert } from 'lucide-react';
import { StatusChip } from '@/components/status-chip';
import type { TicketPriority, TicketStatusValue } from './api';

const STATUSES = {
  open: { tone: 'info', icon: CircleDot, label: 'Open' },
  in_progress: { tone: 'warning', icon: LoaderCircle, label: 'In progress' },
  resolved: { tone: 'success', icon: Check, label: 'Resolved' },
  closed: { tone: 'neutral', icon: Archive, label: 'Closed' },
} as const;

export function TicketStatus({ status }: { status: TicketStatusValue }) {
  const { tone, icon, label } = STATUSES[status];
  return <StatusChip tone={tone} icon={icon} label={label} />;
}

export function OverdueChip() {
  return <StatusChip tone="danger" icon={TriangleAlert} label="Overdue" />;
}

export const PRIORITY_LABELS: Record<TicketPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};
