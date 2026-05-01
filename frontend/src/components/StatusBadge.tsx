import { CheckCircle, XCircle, Loader2 } from 'lucide-react';

export const StatusBadge = ({ status, reason }: { status: string, reason?: string | null }) => {
  const config = {
    PENDING: { icon: <Loader2 size={12} className="animate-spin" />, className: 'status-pending' },
    VALID: { icon: <CheckCircle size={12} />, className: 'status-valid' },
    ERROR: { icon: <XCircle size={12} />, className: 'status-error' },
    DUPLICATE: { icon: <XCircle size={12} />, className: 'status-error' },
  };
  const current = config[status as keyof typeof config] || config.PENDING;
  
  return (
    <div className={`status-badge ${current.className}`} title={reason || undefined}>
      {current.icon}
      <span>{status}</span>
    </div>
  );
};
