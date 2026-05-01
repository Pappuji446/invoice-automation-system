import React from 'react';
import { InvoiceRow } from './InvoiceRow';
import { Loader2 } from 'lucide-react';

interface InvoiceTableProps {
  invoices: any[];
  loading: boolean;
  onSelectInvoice: (invoice: any) => void;
  selectedInvoiceId?: string;
}

export const InvoiceTable: React.FC<InvoiceTableProps> = ({ 
  invoices, 
  loading, 
  onSelectInvoice,
  selectedInvoiceId 
}) => {
  return (
    <div className="flex-1 overflow-auto bg-surface border-r border-border scrollbar-hide">
      <table className="w-full text-left border-collapse min-w-[800px]">
        <thead className="sticky top-0 z-20 bg-surface">
          <tr>
            <th className="px-4 py-2 border-b border-border text-[10px] font-bold uppercase tracking-wider text-textSecondary">Invoice #</th>
            <th className="px-4 py-2 border-b border-border text-[10px] font-bold uppercase tracking-wider text-textSecondary">Vendor</th>
            <th className="px-4 py-2 border-b border-border text-[10px] font-bold uppercase tracking-wider text-textSecondary text-right">Amount</th>
            <th className="px-4 py-2 border-b border-border text-[10px] font-bold uppercase tracking-wider text-textSecondary">PO #</th>
            <th className="px-4 py-2 border-b border-border text-[10px] font-bold uppercase tracking-wider text-textSecondary">Conf</th>
            <th className="px-4 py-2 border-b border-border text-[10px] font-bold uppercase tracking-wider text-textSecondary">Status</th>
            <th className="px-4 py-2 border-b border-border text-[10px] font-bold uppercase tracking-wider text-textSecondary">Reason</th>
            <th className="px-4 py-2 border-b border-border text-[10px] font-bold uppercase tracking-wider text-textSecondary text-right">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {loading ? (
            <tr>
              <td colSpan={8} className="py-20 text-center">
                <div className="flex flex-col items-center gap-3">
                  <Loader2 className="animate-spin text-textSecondary" size={32} />
                  <span className="text-sm text-textSecondary">Loading account data...</span>
                </div>
              </td>
            </tr>
          ) : invoices.length === 0 ? (
            <tr>
              <td colSpan={8} className="py-20 text-center text-sm text-textSecondary italic">
                No invoices found matching current filters.
              </td>
            </tr>
          ) : (
            invoices.map((invoice) => (
              <InvoiceRow 
                key={invoice.id} 
                invoice={invoice} 
                onSelect={onSelectInvoice}
                isSelected={selectedInvoiceId === invoice.id}
              />
            ))
          )}
        </tbody>
      </table>
    </div>
  );
};
