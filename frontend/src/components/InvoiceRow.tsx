import { memo } from 'react';
import { Badge } from './Badge';
import { Eye, CheckCheck, AlertCircle, Bot, Code } from 'lucide-react';

interface InvoiceRowProps {
  invoice: any;
  onSelect: (i: any) => void;
  isSelected?: boolean;
  isSelectedForBulk?: boolean;
  onToggleSelect?: (id: string) => void;
}

export const InvoiceRow = memo(({ invoice, onSelect, isSelected, isSelectedForBulk, onToggleSelect }: InvoiceRowProps) => {
  const safeConf = (v: any) => { const n = typeof v === 'number' && Number.isFinite(v) ? v : 0; return Math.max(0, Math.min(1, n)); };
  const conf = safeConf(invoice.extractionScore ?? invoice.confidence);
  const formattedAmount = invoice.amount 
    ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(invoice.amount)
    : '---';

  return (
    <tr 
      onClick={() => onSelect(invoice)}
      className={`
        infra-row group cursor-pointer transition-colors
        ${isSelected ? 'bg-surface-hover' : ''}
      `}
    >
      <td className="infra-td" onClick={(e) => e.stopPropagation()}>
        <input 
          type="checkbox" 
          checked={isSelectedForBulk} 
          onChange={() => onToggleSelect?.(invoice.id)}
          className="w-4 h-4 rounded border-border bg-bg text-brand focus:ring-0 cursor-pointer"
        />
      </td>
      <td className="infra-td font-mono text-[11px] font-bold tracking-tighter">
        {invoice.invoiceNumber || '---'}
      </td>
      <td className="infra-td font-medium">
        {invoice.vendor || '---'}
      </td>
      <td className="infra-td text-right font-mono font-bold text-text-primary">
        {formattedAmount}
      </td>
      <td className="infra-td font-mono text-[11px] text-text-secondary">
        {invoice.poNumber || '---'}
      </td>
      <td className="infra-td">
        <div className="flex flex-col gap-1 w-16">
          <div className="flex justify-between text-[9px] font-medium text-text-muted uppercase">
            <span>QA</span>
            {invoice.confidenceScores?.state && invoice.confidenceScores.state !== 'VALID' ? (
              <span className={invoice.confidenceScores.state === 'SKIPPED' ? 'text-red' : 'text-yellow'}>
                {invoice.confidenceScores.state}
              </span>
            ) : (
              <span>{(conf * 100).toFixed(0)}%</span>
            )}
          </div>
          <div className="h-1 bg-border rounded-full overflow-hidden">
             <div 
               className={`h-full ${
                 invoice.confidenceScores?.state && invoice.confidenceScores.state !== 'VALID' 
                   ? (invoice.confidenceScores.state === 'SKIPPED' ? 'bg-red' : 'bg-yellow') 
                   : (conf >= 0.85 ? 'bg-green' : conf >= 0.7 ? 'bg-yellow' : 'bg-red')
               }`} 
               style={{ width: `${invoice.confidenceScores?.state && invoice.confidenceScores.state !== 'VALID' ? 100 : conf * 100}%` }} 
             />
          </div>
        </div>
      </td>
      <td className="infra-td">
        <div className="flex items-center gap-2">
          <Badge type="status" value={invoice.status} />
          {invoice.extractionSource && (
            <div className="group relative">
                              {invoice.extractionSource === 'HYBRID_CONSENSUS' && <CheckCheck size={14} className="text-yellow-500" title="Full AI/Regex Consensus" />}
               {invoice.extractionSource === 'HYBRID_DISAGREE' && <AlertCircle size={14} className="text-blue-500" title="Resolved Disagreement" />}
               {invoice.extractionSource === 'GEMINI_ONLY' && <Bot size={14} className="text-purple-500" title="AI Semantic Extraction" />}
               {invoice.extractionSource === 'REGEX' && <Code size={14} className="text-text-muted" title="Deterministic Regex" />}
            </div>
          )}
        </div>
      </td>
      <td className="infra-td">
        <span className="text-[10px] font-medium text-text-secondary line-clamp-1 max-w-[200px]">
          {invoice.decisionReason || '---'}
        </span>
      </td>
      <td className="infra-td text-right">
        <button className="text-text-muted hover:text-text-primary transition-colors p-1.5 rounded hover:bg-bg border border-transparent hover:border-border">
          <Eye size={12} />
        </button>
      </td>
    </tr>
  );
});


