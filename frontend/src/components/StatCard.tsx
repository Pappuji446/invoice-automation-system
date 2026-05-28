import React from 'react';

interface StatCardProps {
  label: string;
  value: number | string;
  icon?: React.ReactNode;
  compact?: boolean;
}

export const StatCard: React.FC<StatCardProps> = ({ label, value, icon, compact = false }) => {
  return (
    <div className={`infra-card ${compact ? 'flex items-center justify-between gap-2 py-1.5 px-2 sm:px-2.5 min-h-[48px] rounded-md border-border/70 shadow-none bg-surface/60' : 'flex flex-col gap-3'}`}>
      <div className={`${compact ? 'flex items-center gap-1.5 min-w-0' : 'flex items-center justify-between'}`}>
        {icon && <div className={`${compact ? 'text-text-muted/70 shrink-0' : 'text-text-muted opacity-50'}`}>{icon}</div>}
        <span className={`${compact ? 'text-[10px] font-medium uppercase tracking-[0.06em] text-text-muted truncate' : 'text-label'}`}>{label}</span>
      </div>
      <div className={`${compact ? 'text-sm sm:text-base font-semibold text-text-primary leading-none tabular-nums shrink-0' : 'heading-3 text-text-primary'}`}>
        {value}
      </div>
    </div>
  );
};

