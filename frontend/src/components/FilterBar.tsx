import React from 'react';
import { ChevronRight, AlertCircle, ShieldCheck, HelpCircle } from 'lucide-react';

interface FilterBarProps {
  activeFilter: string;
  onFilterChange: (filter: string) => void;
  counts: any;
}

export const FilterBar: React.FC<FilterBarProps> = ({ activeFilter, onFilterChange, counts }) => {
  const mainFilters = [
    { id: 'all', label: 'All' },
    { id: 'review', label: 'Review Required' },
    { id: 'errors', label: 'Errors' },
    { id: 'valid', label: 'Valid' }
  ];

  const isReviewActive = activeFilter === 'review' || activeFilter.startsWith('review_');

  const subFilters = [
    { id: 'review_mismatch', label: 'PO Mismatch', icon: AlertCircle, count: counts.revMismatch },
    { id: 'review_confidence', label: 'Confidence Check', icon: ShieldCheck, count: counts.revConfidence },
    { id: 'review_ambiguity', label: 'Ambiguity', icon: HelpCircle, count: counts.revAmbiguity },
  ];

  return (
    <div className="flex flex-col border-b border-border bg-surface shrink-0">
      {/* Main Category Row */}
      <div className="flex items-center gap-1 px-2 sm:px-4 py-2 overflow-x-auto scrollbar-hide">
        {mainFilters.map((f) => (
          <button
            key={f.id}
            onClick={() => onFilterChange(f.id)}
            className={`px-3 sm:px-4 py-1.5 rounded-full text-[10px] font-medium uppercase tracking-wide transition-all whitespace-nowrap flex items-center gap-2 ${
              activeFilter === f.id || (f.id === 'review' && isReviewActive)
                ? "bg-text-primary text-bg shadow-sm"
                : "text-text-secondary hover:text-text-primary hover:bg-bg/50"
            }`}
          >
            {f.label} 
            <span className={`px-1.5 py-0.5 rounded-full text-[9px] ${
              activeFilter === f.id || (f.id === 'review' && isReviewActive) ? "bg-bg/20" : "bg-bg"
            }`}>
              {counts[f.id] || 0}
            </span>
          </button>
        ))}
      </div>

      {/* Contextual Sub-Triage Row */}
      {isReviewActive && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 px-3 sm:px-6 py-2 bg-bg/30 border-t border-border/50 animate-in slide-in-from-top-1 duration-200">
          <div className="flex items-center gap-2 text-[10px] font-medium text-text-muted uppercase tracking-widest shrink-0">
            <ChevronRight size={12} />
            Triage by
          </div>
          <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide">
            {subFilters.map((f) => (
              <button
                key={f.id}
                onClick={() => onFilterChange(f.id)}
                className={`px-3 py-1 rounded border transition-all flex items-center gap-2 ${
                  activeFilter === f.id
                    ? "bg-surface border-text-primary text-text-primary shadow-sm"
                    : "bg-transparent border-transparent text-text-muted hover:text-text-secondary hover:bg-bg/50"
                }`}
              >
                <f.icon size={10} />
                <span className="text-[10px] font-bold">{f.label}</span>
                <span className="text-[9px] opacity-60 font-mono">({f.count})</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

