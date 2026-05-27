import React, { useEffect, useMemo, useState } from 'react';
import { InvoiceRow } from './InvoiceRow';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';

interface InvoiceTableProps {
  invoices: any[];
  loading: boolean;
  onSelectInvoice: (invoice: any) => void;
  selectedInvoiceId?: string;
  selectedIds: string[];
  onToggleSelect: (id: string) => void;
}

export const InvoiceTable: React.FC<InvoiceTableProps> = ({ 
  invoices, 
  loading, 
  onSelectInvoice,
  selectedInvoiceId,
  selectedIds,
  onToggleSelect
}) => {
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [invoices.length]);

  const totalItems = invoices.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / rowsPerPage));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * rowsPerPage;
  const endIndex = Math.min(startIndex + rowsPerPage, totalItems);

  const pagedInvoices = useMemo(
    () => invoices.slice(startIndex, endIndex),
    [invoices, startIndex, endIndex]
  );

  const isAllSelected = pagedInvoices.length > 0 && pagedInvoices.every(i => selectedIds.includes(i.id));

  const toggleSelectPage = () => {
    if (isAllSelected) {
      pagedInvoices.forEach(i => {
        if (selectedIds.includes(i.id)) onToggleSelect(i.id);
      });
    } else {
      pagedInvoices.forEach(i => {
        if (!selectedIds.includes(i.id)) onToggleSelect(i.id);
      });
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-surface border-r border-border">
      <div className="flex-1 overflow-auto scrollbar-hide">
        <table className="infra-table min-w-[800px]">
          <thead className="sticky top-0 z-20">
            <tr>
              <th className="infra-th w-10">
                <input 
                  type="checkbox" 
                  checked={isAllSelected}
                  onChange={toggleSelectPage}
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
                <td colSpan={9} className="infra-td py-20 text-center">
                  <div className="flex flex-col items-center gap-3">
                    <Loader2 className="animate-spin text-text-muted" size={24} />
                    <span className="text-xs font-bold text-text-muted uppercase tracking-widest">Synchronizing Registry...</span>
                  </div>
                </td>
              </tr>
            ) : totalItems === 0 ? (
              <tr>
                <td colSpan={9} className="infra-td py-20 text-center text-xs font-medium text-text-muted italic">
                  No telemetry records found for current filters.
                </td>
              </tr>
            ) : (
              pagedInvoices.map((invoice) => (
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

      {!loading && totalItems > 0 && (
        <div className="shrink-0 border-t border-border bg-bg-secondary/70 px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-secondary">
            <div className="flex items-center gap-2">
              <span className="uppercase tracking-wide text-[10px]">Rows per page</span>
              <select
                value={rowsPerPage}
                onChange={(e) => { setRowsPerPage(Number(e.target.value)); setPage(1); }}
                className="bg-bg border border-border rounded px-2 py-1 text-[11px] text-text-primary focus:outline-none"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-text-muted">
                {startIndex + 1}-{endIndex} of {totalItems}
              </span>
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={safePage === 1}
                className="p-1 rounded border border-border hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed"
                aria-label="Previous page"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={safePage === totalPages}
                className="p-1 rounded border border-border hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed"
                aria-label="Next page"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

