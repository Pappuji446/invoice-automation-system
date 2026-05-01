import React from 'react';

interface FilterBarProps {
  activeFilter: string;
  onFilterChange: (filter: string) => void;
  counts: Record<string, number>;
}

export const FilterBar: React.FC<FilterBarProps> = ({ activeFilter, onFilterChange, counts }) => {
  const filters = [
    { id: 'all', label: 'All' },
    { id: 'review', label: 'Review Required' },
    { id: 'errors', label: 'Errors' },
    { id: 'valid', label: 'Valid' }
  ];

  return (
    <div className="flex items-center gap-1 border-b border-border bg-surface px-4 py-1.5 overflow-x-auto scrollbar-hide">
      {filters.map((f) => (
        <button
          key={f.id}
          onClick={() => onFilterChange(f.id)}
          className={`px-3 py-1 rounded-md text-xs font-medium transition-all whitespace-nowrap ${
            activeFilter === f.id
              ? "bg-bg text-textPrimary shadow-sm ring-1 ring-border"
              : "text-textSecondary hover:text-textPrimary hover:bg-bg/50"
          }`}
        >
          {f.label} 
          <span className={`ml-2 px-1.5 py-0.5 rounded-full text-[10px] ${
            activeFilter === f.id ? "bg-surface" : "bg-bg"
          }`}>
            {counts[f.id] || 0}
          </span>
        </button>
      ))}
    </div>
  );
};
