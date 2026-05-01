import React from 'react';

interface StatCardProps {
  label: string;
  value: number | string;
  icon?: React.ReactNode;
}

export const StatCard: React.FC<StatCardProps> = ({ label, value, icon }) => {
  return (
    <div className="bg-surface border border-border p-3 rounded-md flex items-center gap-3 transition-colors">
      {icon && <div className="p-2 bg-bg rounded">{icon}</div>}
      <div>
        <div className="text-[10px] uppercase font-bold tracking-wider text-textSecondary uppercase">
          {label}
        </div>
        <div className="text-lg font-bold text-textPrimary leading-none mt-0.5">
          {value}
        </div>
      </div>
    </div>
  );
};
