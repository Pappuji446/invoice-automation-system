import React from 'react';
import { InvoiceRow } from './InvoiceRow';
import { Loader2 } from 'lucide-react';

interface InvoiceTableProps {
  invoices: any[];
  loading: boolean;
  onSelectInvoice: (invoice: any) => void;
  selectedInvoiceId?: string;
  selectedIds: string[];
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
}

export const InvoiceTable: React.FC<InvoiceTableProps> = ({ 
  invoices, 
  loading, 
  onSelectInvoice,
  selectedInvoiceId,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll
}) => {
  const isAllSelected = invoices.length > 0 && invoices.every(i => selectedIds.includes(i.id));

  return (
    <div className="flex-1 overflow-auto bg-surface border-r border-border scrollbar-hide">
      <table className="infra-table min-w-[800px]">
        <thead className="sticky top-0 z-20">
          <tr>
            <th className="infra-th w-10">
              <input 
                type="checkbox" 
                checked={isAllSelected}
                onChange={onToggleSelectAll}
                className="w-4 h-4 rounded border-border bg-bg text-brand focus:ring-0 cursor-pointer"
              />
            </th>
            <th className="infra-th">Identifier</th>
            <th className="infra-th">Entity / Vendor</th>
            <th className="infra-th text-right">Value (USD)</th>
            <th className="infra-th">Registry Reference</th>
            <th className="infra-th">Quality Score</th>
            <th className="infra-th">State</th>
            <th className="infra-th">Reasoning</th>
            <th className="infra-th text-right">Ops</th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={9} className="infra-td py-24 text-center">
                <div className="flex flex-col items-center gap-3">
                  <Loader2 className="animate-spin text-text-muted" size={24} />
                  <span className="text-xs font-bold text-text-muted uppercase tracking-widest">Synchronizing Registry...</span>
                </div>
              </td>
            </tr>
          ) : invoices.length === 0 ? (
            <tr>
              <td colSpan={9} className="infra-td py-24 text-center text-xs font-medium text-text-muted italic">
                No telemetry records found for current filters.
              </td>
            </tr>
          ) : (
            invoices.map((invoice) => (
              <InvoiceRow 
                key={invoice.id} 
                invoice={invoice} 
                onSelect={onSelectInvoice}
                isSelected={selectedInvoiceId === invoice.id}
                isSelectedForBulk={selectedIds.includes(invoice.id)}
                onToggleSelect={onToggleSelect}
              />
            ))
          )}
        </tbody>
      </table>
    </div>
  );
};

