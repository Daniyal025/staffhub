import { Ban, Check, Clock, X } from 'lucide-react';
import { StatusChip } from '@/components/status-chip';
import type { LeaveStatusValue } from './api';

const STATUSES = {
  pending: { tone: 'info', icon: Clock, label: 'Pending' },
  approved: { tone: 'success', icon: Check, label: 'Approved' },
  rejected: { tone: 'danger', icon: X, label: 'Rejected' },
  cancelled: { tone: 'neutral', icon: Ban, label: 'Cancelled' },
} as const;

export function LeaveStatus({ status }: { status: LeaveStatusValue }) {
  const { tone, icon, label } = STATUSES[status];
  return <StatusChip tone={tone} icon={icon} label={label} />;
}
