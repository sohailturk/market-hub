/**
 * Status badge style map.
 *
 * Always pair colour with text or an icon — never colour alone (AGENTS.md §2.2).
 */
export type StatusVariant =
  | 'PENDING_PAYMENT'
  | 'PENDING'
  | 'PAID'
  | 'SUCCEEDED'
  | 'PAYMENT_FAILED'
  | 'ACCEPTED'
  | 'PACKED'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'COMPLETED'
  | 'APPROVED'
  | 'ACTIVE'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'ARCHIVED'
  | 'DRAFT'
  | 'FAILED'
  | 'REJECTED'
  | 'SUSPENDED'
  | 'REFUND_REQUIRED'
  | string;

export interface StatusStyle {
  label: string;
  bg: string;
  text: string;
  border: string;
  icon: string; // lucide-react icon name
}

export const statusStyles: Record<string, StatusStyle> = {
  PENDING_PAYMENT: {
    label: 'Pending payment',
    bg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-100',
    icon: 'Clock',
  },
  PENDING: {
    label: 'Pending',
    bg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-100',
    icon: 'Clock',
  },
  PAID: {
    label: 'Paid',
    bg: 'bg-sky-50',
    text: 'text-sky-800',
    border: 'border-sky-100',
    icon: 'CreditCard',
  },
  SUCCEEDED: {
    label: 'Succeeded',
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-100',
    icon: 'CheckCircle2',
  },
  PAYMENT_FAILED: {
    label: 'Payment failed',
    bg: 'bg-rose-50',
    text: 'text-rose-700',
    border: 'border-rose-100',
    icon: 'AlertCircle',
  },
  ACCEPTED: {
    label: 'Accepted',
    bg: 'bg-sky-50',
    text: 'text-sky-800',
    border: 'border-sky-100',
    icon: 'CheckCircle2',
  },
  PACKED: {
    label: 'Packed',
    bg: 'bg-sky-50',
    text: 'text-sky-800',
    border: 'border-sky-100',
    icon: 'Package',
  },
  SHIPPED: {
    label: 'Shipped',
    bg: 'bg-violet-50',
    text: 'text-violet-800',
    border: 'border-violet-100',
    icon: 'Truck',
  },
  DELIVERED: {
    label: 'Delivered',
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-100',
    icon: 'CheckCircle2',
  },
  COMPLETED: {
    label: 'Completed',
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-100',
    icon: 'CheckCircle2',
  },
  APPROVED: {
    label: 'Approved',
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-100',
    icon: 'CheckCircle2',
  },
  ACTIVE: {
    label: 'Active',
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-100',
    icon: 'CheckCircle2',
  },
  CANCELLED: {
    label: 'Cancelled',
    bg: 'bg-zinc-100',
    text: 'text-zinc-600',
    border: 'border-zinc-200',
    icon: 'X',
  },
  EXPIRED: {
    label: 'Expired',
    bg: 'bg-zinc-100',
    text: 'text-zinc-600',
    border: 'border-zinc-200',
    icon: 'Clock',
  },
  ARCHIVED: {
    label: 'Archived',
    bg: 'bg-zinc-100',
    text: 'text-zinc-600',
    border: 'border-zinc-200',
    icon: 'Archive',
  },
  DRAFT: {
    label: 'Draft',
    bg: 'bg-zinc-100',
    text: 'text-zinc-600',
    border: 'border-zinc-200',
    icon: 'FileText',
  },
  FAILED: {
    label: 'Failed',
    bg: 'bg-rose-50',
    text: 'text-rose-700',
    border: 'border-rose-100',
    icon: 'AlertCircle',
  },
  REJECTED: {
    label: 'Rejected',
    bg: 'bg-rose-50',
    text: 'text-rose-700',
    border: 'border-rose-100',
    icon: 'X',
  },
  SUSPENDED: {
    label: 'Suspended',
    bg: 'bg-rose-50',
    text: 'text-rose-700',
    border: 'border-rose-100',
    icon: 'Ban',
  },
  REFUND_REQUIRED: {
    label: 'Refund required',
    bg: 'bg-rose-50',
    text: 'text-rose-700',
    border: 'border-rose-100',
    icon: 'AlertCircle',
  },
} as const;

export function getStatusStyle(status: string | null | undefined): StatusStyle {
  return statusStyles[status ?? ''] ?? {
    label: status ?? 'Unknown',
    bg: 'bg-zinc-100',
    text: 'text-zinc-600',
    border: 'border-zinc-200',
    icon: 'HelpCircle',
  };
}
