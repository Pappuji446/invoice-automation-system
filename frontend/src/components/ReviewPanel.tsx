import React, { useState, useEffect } from 'react'; // v2
import { X, Save, Loader2, Download, AlertCircle, FileText, ExternalLink, Copy, Check } from 'lucide-react';
import { Badge } from './Badge';
import { getInvoiceDetail } from '../api';
import { useAuth } from '../context/AuthContext';

interface ReviewPanelProps {
  invoice: any;
  onClose: () => void;
  onSave: (id: string, payload: any) => void;
}

export const ReviewPanel: React.FC<ReviewPanelProps> = ({ invoice, onClose, onSave }) => {
  const [detailedInvoice, setDetailedInvoice] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [edits, setEdits] = useState({
    invoiceNumber: invoice.invoiceNumber || '',
    vendor: invoice.vendor || '',
    amount: invoice.amount || '',
    poNumber: invoice.poNumber || ''
  });
  const [previewMode, setPreviewMode] = useState<'invoice' | 'po'>('invoice');

  useEffect(() => {
    const fetchDetail = async () => {
      setLoading(true);
      try {
        const res = await getInvoiceDetail(invoice.id);
        setDetailedInvoice(res.data);
        setEdits({
          invoiceNumber: res.data.invoiceNumber || '',
          vendor: res.data.vendor || '',
          amount: res.data.amount || '',
          poNumber: res.data.poNumber || ''
        });
      } catch (err) {
        console.error("Fetch detail failed", err);
      } finally {
        setLoading(false);
      }
    };
    fetchDetail();
  }, [invoice.id]);

  const handleSave = () => {
    onSave(invoice.id, {
      ...edits,
      amount: edits.amount ? parseFloat(edits.amount.toString()) : null
    });
  };

  const getHighlightColor = (invoiceVal: any, poVal: any, type: 'text' | 'amount' | 'date' = 'text') => {
    if (!poVal) return 'text-textPrimary';
    
    const normalize = (s: any) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const invNorm = normalize(invoiceVal);
    const poNorm = normalize(poVal);

    if (invNorm === poNorm) return 'text-green';

    if (type === 'amount') {
      const invAmt = parseFloat(String(invoiceVal).replace(/[^0-9.]/g, '')) || 0;
      const poAmt = parseFloat(String(poVal).replace(/[^0-9.]/g, '')) || 0;
      const diff = Math.abs(invAmt - poAmt);
      const diffPercent = poAmt > 0 ? (diff / poAmt) : 0;
      
      if (diffPercent <= 0.02) return 'text-green';
      if (diffPercent <= 0.10) return 'text-yellow';
      return 'text-red';
    }

    return 'text-red';
  };

  const amountDiff = detailedInvoice?.matchedPO 
    ? (parseFloat(String(detailedInvoice.amount || 0)) - parseFloat(String(detailedInvoice.matchedPO.amount || 0)))
    : 0;
  const amountDiffPercent = detailedInvoice?.matchedPO && detailedInvoice.matchedPO.amount > 0
    ? (Math.abs(amountDiff) / detailedInvoice.matchedPO.amount) * 100
    : 0;

  const [copied, setCopied] = useState(false);

  const copyId = () => {
    navigator.clipboard.writeText(invoice.id);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const { accessToken } = useAuth();

  return (
    <div className="fixed inset-0 lg:relative lg:inset-auto z-40 flex flex-col w-full max-w-full lg:max-w-[800px] h-full bg-surface border-l border-border shadow-2xl lg:shadow-none animate-in slide-in-from-right duration-300">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-bold text-textPrimary uppercase tracking-tight">Invoice Review</h2>
          <div className="flex items-center gap-1 bg-bg px-1.5 py-0.5 rounded border border-border/50">
            <span className="text-[10px] text-textSecondary font-mono">
              {invoice.id.split('-')[0]}
            </span>
            <button 
              onClick={copyId}
              className="p-1 hover:text-textPrimary text-textSecondary transition-colors"
              title="Copy Full ID"
            >
              {copied ? <Check size={10} className="text-green" /> : <Copy size={10} />}
            </button>
          </div>
          {detailedInvoice?.previewUrl && (
             <a 
               href={(() => {
                 const url = detailedInvoice.previewUrl;
                 if (url.startsWith('/api/')) {
                   const separator = url.includes('?') ? '&' : '?';
                    return `${url}${separator}token=${encodeURIComponent(accessToken || '')}`;
                 }
                 return url;
               })()}
               target="_blank" 
               rel="noopener noreferrer"
               className="text-textSecondary hover:text-textPrimary transition-colors"
               title="View Original Document"
             >
               <ExternalLink size={14} />
             </a>
          )}
        </div>
        <button onClick={onClose} className="p-1 hover:bg-bg rounded-md text-textSecondary transition-colors">
          <X size={18} />
        </button>
      </div>

      <div className="flex flex-1 overflow-hidden h-full">
        {/* LEFT: DETAIL VIEW & FORM (40%) */}
        <div className="w-full lg:w-2/5 flex flex-col border-r border-border overflow-y-auto scrollbar-hide">
          <div className="p-4 space-y-4">
            {/* Summary Banner */}
            {detailedInvoice?.matchedPO && (
              <div className={`p-3 rounded-md border flex items-start gap-3 ${detailedInvoice.status === 'VALID' ? 'bg-green/5 border-green/20' : 'bg-red/5 border-red/20'}`}>
                <AlertCircle size={16} className={detailedInvoice.status === 'VALID' ? 'text-green' : 'text-red'} />
                <div className="space-y-1">
                  <p className="text-[11px] font-bold text-textPrimary">
                    PO matched with {(detailedInvoice.confidence * 100).toFixed(0)}% confidence
                  </p>
                  <p className="text-[10px] text-textSecondary">
                    Amount difference: <span className="font-mono font-bold">${amountDiff.toFixed(2)}</span> ({amountDiffPercent.toFixed(1)}%)
                  </p>
                </div>
              </div>
            )}

            {/* COMPARISON VIEW */}
            <div className="bg-bg/50 border border-border rounded-md overflow-hidden shadow-sm">
              <div className="px-3 py-2 bg-bg border-b border-border flex justify-between items-center">
                <h3 className="text-[10px] font-black uppercase text-textSecondary tracking-widest">Comparison</h3>
                <Badge type="status" value={detailedInvoice?.status || invoice.status} />
              </div>
              
              <div className="p-3 space-y-3">
                <div className="grid grid-cols-2 gap-4 border-b border-border/50 pb-3">
                  <div>
                    <label className="text-[8px] font-bold text-textSecondary uppercase block mb-1">Invoice Data</label>
                    <div className="space-y-3">
                       <div>
                         <p className="text-[9px] text-textSecondary uppercase">Vendor</p>
                         <p className={`text-xs font-bold truncate ${getHighlightColor(detailedInvoice?.vendor, detailedInvoice?.matchedPO?.vendor)}`}>
                           {detailedInvoice?.vendor || '---'}
                         </p>
                       </div>
                       <div>
                         <p className="text-[9px] text-textSecondary uppercase">PO Number</p>
                         <p className={`text-xs font-bold ${getHighlightColor(detailedInvoice?.poNumber, detailedInvoice?.matchedPO?.poNumber)}`}>
                           {detailedInvoice?.poNumber || '---'}
                         </p>
                       </div>
                       <div>
                         <p className="text-[9px] text-textSecondary uppercase">Amount</p>
                         <p className={`text-xs font-bold ${getHighlightColor(detailedInvoice?.amount, detailedInvoice?.matchedPO?.amount, 'amount')}`}>
                           ${parseFloat(String(detailedInvoice?.amount || 0)).toFixed(2)}
                         </p>
                       </div>
                       <div>
                         <p className="text-[9px] text-textSecondary uppercase">Date</p>
                         <p className="text-xs font-bold text-textPrimary">
                           {detailedInvoice?.invoiceDate || '---'}
                         </p>
                       </div>
                    </div>
                  </div>

                  <div className="border-l border-border/50 pl-4">
                    <label className="text-[8px] font-bold text-textSecondary uppercase block mb-1">Matched PO</label>
                    <div className="space-y-3 opacity-80">
                       <div>
                         <p className="text-[9px] text-textSecondary uppercase">Vendor</p>
                         <p className="text-xs font-bold text-textPrimary truncate">
                           {detailedInvoice?.matchedPO?.vendor || '---'}
                         </p>
                       </div>
                       <div>
                         <p className="text-[9px] text-textSecondary uppercase">PO Number</p>
                         <p className="text-xs font-bold text-textPrimary">
                           {detailedInvoice?.matchedPO?.poNumber || '---'}
                         </p>
                       </div>
                       <div>
                         <p className="text-[9px] text-textSecondary uppercase">Amount</p>
                         <p className="text-xs font-bold text-textPrimary">
                           ${parseFloat(String(detailedInvoice?.matchedPO?.amount || 0)).toFixed(2)}
                         </p>
                       </div>
                       <div>
                         <p className="text-[9px] text-textSecondary uppercase">Date</p>
                         <p className="text-xs font-bold text-textPrimary">
                           {detailedInvoice?.matchedPO?.date ? new Date(detailedInvoice.matchedPO.date).toISOString().split('T')[0] : '---'}
                         </p>
                       </div>
                    </div>
                  </div>
                </div>

                <div className="pt-1">
                  <p className={`text-[10px] font-medium ${(detailedInvoice?.status || invoice.status) === 'VALID' ? 'text-green' : 'text-red'}`}>
                    {detailedInvoice?.decisionReason || invoice.decisionReason}
                  </p>
                </div>
              </div>
            </div>

            {/* Editable Fields for Correction */}
            <div className="space-y-4 pt-2">
               <h3 className="text-[10px] font-black uppercase text-textSecondary tracking-widest">Manual Correction</h3>
               {['invoiceNumber', 'vendor', 'amount', 'poNumber'].map((field) => (
                 <div key={field} className="space-y-1.5">
                   <label className="text-[10px] font-bold text-textSecondary uppercase italic">
                     {field.replace(/([A-Z])/g, ' $1').trim()}
                   </label>
                   <div className="relative group">
                     <input 
                       value={edits[field as keyof typeof edits]} 
                       onChange={(e) => setEdits({...edits, [field]: e.target.value})}
                       className="w-full bg-bg/50 border border-border rounded px-3 py-2 text-sm text-textPrimary focus:outline-none focus:ring-1 focus:ring-green/50 focus:border-green/50 transition-all font-medium"
                       placeholder={`Enter ${field}...`}
                     />
                   </div>
                 </div>
               ))}
            </div>
          </div>

          {/* Action Footer */}
          <div className="mt-auto p-4 border-t border-border bg-bg/30">
            <button 
              onClick={handleSave}
              className="w-full bg-textPrimary text-surface py-2.5 rounded font-bold text-sm hover:opacity-90 transition-opacity flex items-center justify-center gap-2 group"
            >
              <Save size={16} className="group-hover:scale-110 transition-transform" />
              Save & Revalidate
            </button>
          </div>
        </div>

        {/* RIGHT: PREVIEW (60%) */}
        <div className="hidden lg:flex lg:w-3/5 flex-col bg-bg/10 relative">
          {/* Document Switcher */}
          {detailedInvoice?.poPreviewUrl && (
            <div className="absolute top-4 left-4 z-20 flex bg-surface/80 backdrop-blur-md border border-border rounded-lg p-0.5 shadow-lg">
              <button 
                onClick={() => setPreviewMode('invoice')}
                className={`px-3 py-1.5 text-[10px] font-bold rounded-md transition-all ${previewMode === 'invoice' ? 'bg-textPrimary text-surface shadow-sm' : 'text-textSecondary hover:text-textPrimary'}`}
              >
                INVOICE
              </button>
              <button 
                onClick={() => setPreviewMode('po')}
                className={`px-3 py-1.5 text-[10px] font-bold rounded-md transition-all ${previewMode === 'po' ? 'bg-textPrimary text-surface shadow-sm' : 'text-textSecondary hover:text-textPrimary'}`}
              >
                PURCHASE ORDER
              </button>
            </div>
          )}

          {loading ? (
             <div className="flex-1 flex flex-col items-center justify-center gap-4 text-textSecondary p-10 text-center">
                <Loader2 className="animate-spin" size={32} />
                <p className="text-sm font-medium">Fetching secure document stream...</p>
             </div>
          ) : (previewMode === 'invoice' ? detailedInvoice?.previewUrl : detailedInvoice?.poPreviewUrl) ? (
            <div className="flex-1 flex flex-col relative h-full">
               <div className="absolute top-4 right-4 z-10 flex gap-2">
                  <a 
                    href={previewMode === 'invoice' ? detailedInvoice?.downloadUrl : detailedInvoice?.poDownloadUrl} 
                    download 
                    className="p-2 bg-surface border border-border rounded-md shadow-sm hover:bg-bg transition-colors text-textSecondary"
                    title={previewMode === 'invoice' ? "Download Invoice" : "Download PO"}
                  >
                    <Download size={16} />
                  </a>
               </div>
               {!accessToken ? (
                 <div className="flex-1 flex items-center justify-center text-textSecondary text-xs">
                    Authenticating document stream...
                 </div>
               ) : (
                 <iframe 
                  key={`${previewMode}-${invoice.id}`}
                  src={(() => {
                    let url = previewMode === 'invoice' ? detailedInvoice?.previewUrl || detailedInvoice?.fileUrl : detailedInvoice?.poPreviewUrl || detailedInvoice?.poDownloadUrl;
                    if (!url) return '';
                    
                    // Force backend proxy if a non-API URL is detected
                    if (!url.startsWith('/api/')) {
                      return `/api/invoices/${invoice.id}/render?type=${previewMode === 'invoice' ? 'invoice' : 'po'}${url.includes('token=') ? '' : `&token=${encodeURIComponent(accessToken || '')}`}`;
                    }

                    if (url.startsWith('/api/')) {
                      const separator = url.includes('?') ? '&' : '?';
                      return `${url}${separator}token=${encodeURIComponent(accessToken || '')}`;
                    }
                    return url;
                  })()}
                  className="w-full h-full border-none bg-white"
                  width="100%"
                  height="100%"
                  title={previewMode === 'invoice' ? "Invoice Preview" : "PO Preview"}
                  onLoad={() => {
                    const url = previewMode === 'invoice' ? detailedInvoice?.previewUrl || detailedInvoice?.fileUrl : detailedInvoice?.poPreviewUrl || detailedInvoice?.poDownloadUrl;
                    console.log("FILE URL LOADED:", url);
                  }}
                 />
               )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center gap-6 text-textSecondary p-10 text-center">
              <div className="p-6 bg-surface border border-border border-dashed rounded-full">
                <FileText size={48} className="opacity-20" />
              </div>
              <div className="space-y-2">
                <p className="text-sm font-bold text-textPrimary">Preview Unavailable</p>
                <p className="text-xs leading-relaxed max-w-[200px] mx-auto">This document either failed to process or was manually uploaded without archival tracking.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
