import React from 'react';
import { ExternalLink, Eye } from 'lucide-react';

interface POTableProps {
  pos: any[];
  loading: boolean;
}

export const POTable: React.FC<POTableProps> = ({ pos, loading }) => {
  return (
    <div className="flex-1 overflow-auto bg-surface scrollbar-hide">
      <table className="w-full text-left border-collapse min-w-[600px]">
        <thead className="sticky top-0 z-20 bg-surface">
          <tr>
            <th className="px-4 py-3 border-b border-border text-xs font-medium uppercase tracking-wide text-textSecondary">PO Number</th>
            <th className="px-4 py-3 border-b border-border text-xs font-medium uppercase tracking-wide text-textSecondary">Vendor</th>
            <th className="px-4 py-3 border-b border-border text-xs font-medium uppercase tracking-wide text-textSecondary text-right">Amount</th>
            <th className="px-4 py-3 border-b border-border text-xs font-medium uppercase tracking-wide text-textSecondary">Date Added</th>
            <th className="px-4 py-3 border-b border-border text-xs font-medium uppercase tracking-wide text-textSecondary text-right">Documents</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {loading ? (
             <tr><td colSpan={5} className="p-10 text-center text-sm text-textSecondary">Loading POs...</td></tr>
          ) : pos.length === 0 ? (
             <tr><td colSpan={5} className="p-10 text-center text-sm text-textSecondary italic">No Purchase Orders found. Ingest one to start matching.</td></tr>
          ) : (
            pos.map((po) => (
              <tr key={po.id} className="hover:bg-bg/50 transition-colors">
                <td className="px-4 py-3 text-sm font-bold text-textPrimary">{po.poNumber}</td>
                <td className="px-4 py-3 text-sm text-textPrimary">{po.vendor}</td>
                <td className="px-4 py-3 text-sm font-bold text-textPrimary text-right font-mono">
                  ${parseFloat(String(po.amount)).toFixed(2)}
                </td>
                <td className="px-4 py-3 text-xs text-textSecondary">
                  {new Date(po.createdAt).toLocaleDateString()}
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end gap-4">
                    {po.fileUrl && (
                      <a 
                        href={`${import.meta.env.VITE_API_URL || (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' ? 'http://localhost:3001' : '')}/api/po/${po.poNumber}/render`} 
                        target="_blank" 
                        rel="noreferrer"
                        className="flex items-center gap-1.5 text-xs font-medium text-text-secondary text-textSecondary hover:text-textPrimary transition-colors"
                      >
                        <Eye size={10} />
                        Internal
                      </a>
                    )}
                    {po.documentUrl && (
                      <a 
                        href={po.documentUrl} 
                        target="_blank" 
                        rel="noreferrer"
                        className="flex items-center gap-1.5 text-xs font-medium text-text-secondary text-textSecondary hover:text-textPrimary transition-colors"
                      >
                        <ExternalLink size={10} />
                        Original
                      </a>
                    )}
                    {!po.fileUrl && !po.documentUrl && (
                      <span className="text-xs text-text-muted text-textSecondary/20 italic">No Doc</span>
                    )}
                  </div>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
};

