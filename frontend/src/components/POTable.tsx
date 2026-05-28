import React from 'react';
import { ExternalLink, Eye } from 'lucide-react';
import { buildApiUrl } from '../api';

interface POTableProps {
  pos: any[];
  loading: boolean;
}

export const POTable: React.FC<POTableProps> = ({ pos, loading }) => {
  return (
    <div className="flex-1 min-h-0 overflow-auto bg-surface scrollbar-hide">
      <table className="w-full text-left border-collapse min-w-[640px] lg:min-w-[760px]">
        <thead className="sticky top-0 z-20 bg-surface">
          <tr>
            <th className="px-3 md:px-4 py-3 border-b border-border text-xs font-medium uppercase tracking-wide text-text-secondary">PO Number</th>
            <th className="px-3 md:px-4 py-3 border-b border-border text-xs font-medium uppercase tracking-wide text-text-secondary">Vendor</th>
            <th className="px-3 md:px-4 py-3 border-b border-border text-xs font-medium uppercase tracking-wide text-text-secondary text-right">Amount</th>
            <th className="px-3 md:px-4 py-3 border-b border-border text-xs font-medium uppercase tracking-wide text-text-secondary">Date Added</th>
            <th className="px-3 md:px-4 py-3 border-b border-border text-xs font-medium uppercase tracking-wide text-text-secondary text-right">Documents</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {loading ? (
             <tr><td colSpan={5} className="p-10 text-center text-sm text-text-secondary">Loading POs...</td></tr>
          ) : pos.length === 0 ? (
             <tr><td colSpan={5} className="p-10 text-center text-sm text-text-secondary italic">No Purchase Orders found. Ingest one to start matching.</td></tr>
          ) : (
            pos.map((po) => (
              <tr key={po.id} className="hover:bg-bg/50 transition-colors">
                <td className="px-3 md:px-4 py-3 text-sm font-bold text-text-primary">{po.poNumber}</td>
                <td className="px-3 md:px-4 py-3 text-sm text-text-primary">{po.vendor}</td>
                <td className="px-3 md:px-4 py-3 text-sm font-bold text-text-primary text-right font-mono">
                  ${parseFloat(String(po.amount)).toFixed(2)}
                </td>
                <td className="px-3 md:px-4 py-3 text-xs text-text-secondary">
                  {new Date(po.createdAt).toLocaleDateString()}
                </td>
                <td className="px-3 md:px-4 py-3">
                  <div className="flex items-center justify-end gap-4">
                    {po.fileUrl && (
                      <a 
                        href={buildApiUrl(`/api/po/${po.poNumber}/render`)} 
                        target="_blank" 
                        rel="noreferrer"
                        className="flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary transition-colors whitespace-nowrap"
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
                        className="flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary transition-colors whitespace-nowrap"
                      >
                        <ExternalLink size={10} />
                        Original
                      </a>
                    )}
                    {!po.fileUrl && !po.documentUrl && (
                      <span className="text-xs text-text-muted/60 italic">No Doc</span>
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

