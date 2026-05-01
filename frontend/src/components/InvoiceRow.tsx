import React from 'react';
import { Badge } from './Badge';
import { Eye } from 'lucide-react';
import { formatReason } from '../utils/formatters';

interface InvoiceRowProps {
  invoice: any;
  onSelect: (i: any) => void;
  isSelected?: boolean;
}

export const InvoiceRow = React.memo(({ invoice, onSelect, isSelected }: InvoiceRowProps) => {
  const formattedAmount = invoice.amount 
    ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(invoice.amount)
    : '---';

  return (
    <tr 
      onClick={() => onSelect(invoice)}
      className={`
        group cursor-pointer border-b border-border transition-colors
        ${isSelected ? 'bg-bg' : 'hover:bg-bg/50'}
      `}
    >
      <td className="px-4 py-3 text-sm font-medium text-textPrimary">
        {invoice.invoiceNumber || '---'}
      </td>
      <td className="px-4 py-3 text-sm text-textPrimary">
        {invoice.vendor || '---'}
      </td>
      <td className="px-4 py-3 text-sm font-semibold text-textPrimary text-right font-mono">
        {formattedAmount}
      </td>
      <td className="px-4 py-3 text-sm text-textSecondary">
        {invoice.poNumber || '---'}
      </td>
      <td className="px-4 py-3 text-sm">
        <Badge type="confidence" value={invoice.confidence || 0.5} />
      </td>
      <td className="px-4 py-3 text-sm">
        <Badge type="status" value={invoice.status} />
      </td>
      <td className="px-4 py-3 text-[11px]">
        {invoice.decisionReason && (
          <span 
            className={`font-medium ${invoice.status === 'VALID' ? 'text-green' : 'text-red'} opacity-80 group-hover:opacity-100 transition-opacity`}
          >
            {invoice.decisionReason}
          </span>
        )}
      </td>
      <td className="px-4 py-3 text-right">
        <button className="text-textSecondary hover:text-textPrimary transition-colors p-1 rounded-md hover:bg-surface border border-transparent hover:border-border">
          <Eye size={14} />
        </button>
      </td>
    </tr>
  );
});
