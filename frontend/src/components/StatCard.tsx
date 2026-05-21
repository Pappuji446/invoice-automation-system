import React from 'react';

interface StatCardProps {
  label: string;
  value: number | string;
  icon?: React.ReactNode;
}

export const StatCard: React.FC<StatCardProps> = ({ label, value, icon }) => {
  return (
    <div className="infra-card flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-label">{label}</span>
        {icon && <div className="text-text-muted opacity-50">{icon}</div>}
      </div>
      <div className="heading-3 text-text-primary">
        {value}
      </div>
    </div>
  );
};

