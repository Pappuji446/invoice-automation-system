import React, { useState, useEffect } from 'react';
import { X, Save, Loader2, Download, FileText, ExternalLink, Copy, Check, Cpu, Activity, RotateCw } from 'lucide-react';
import { Badge } from './Badge';
import { getInvoiceDetail, deletePurchaseOrder, buildApiUrl } from '../api';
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
  const [renderKey, setRenderKey] = useState(0);
  const [iframeLoading, setIframeLoading] = useState(true);

  useEffect(() => {
    setIframeLoading(true);
  }, [previewMode, invoice.id, renderKey]);

  // previewSrc state + fetch effect moved below after safeToken declaration to avoid TDZ

  const retryPreview = () => setRenderKey(prev => prev + 1);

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

  useEffect(() => {
    fetchDetail();
  }, [invoice.id]);

  const _handleDeletePO = async () => {
    if (!detailedInvoice?.matchedPO) return;
    const poNum = detailedInvoice.matchedPO.poNumber;
    
    if (!window.confirm(`Delete Purchase Order ${poNum}? This will remove the PO record and its document. This cannot be undone.`)) {
      return;
    }

    try {
      await deletePurchaseOrder(poNum);
      fetchDetail();
    } catch (err: any) {
      const msg = err.response?.data?.message || err.response?.data?.error || "Failed to delete PO";
      alert(msg);
    }
  };

  // Keyboard Shortcuts for Flow-State Review
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'a') {
        e.preventDefault();
        handleApprove();
      } else if (e.altKey && e.key === 's') {
        e.preventDefault();
        handleSave();
      } else if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [edits, detailedInvoice]);

  const handleSave = () => {
    onSave(invoice.id, {
      ...edits,
      amount: edits.amount ? parseFloat(edits.amount.toString()) : null
    });
  };

  const handleApprove = () => {
    onSave(invoice.id, {
      ...edits,
      amount: edits.amount ? parseFloat(edits.amount.toString()) : null,
      __isApproval: true 
    });
  };

  const getHighlightColor = (invoiceVal: any, poVal: any, type: 'text' | 'amount' | 'date' = 'text') => {
    if (!poVal) return 'text-text-primary';
    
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
  const _amountDiffPercent = detailedInvoice?.matchedPO && detailedInvoice.matchedPO.amount > 0
    ? (Math.abs(amountDiff) / detailedInvoice.matchedPO.amount) * 100
    : 0;

  const [copied, setCopied] = useState(false);

  const copyId = () => {
    navigator.clipboard.writeText(invoice.id);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const { accessToken } = useAuth();
  const safeToken = (accessToken && typeof accessToken === 'string' && accessToken.length > 20 && accessToken !== 'undefined' && accessToken !== 'null') ? accessToken : '';

  const [previewSrc, setPreviewSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let prevBlob: string | null = null;
    let prevIsObjectUrl = false;

    const blobToDataUrl = (b: Blob) => new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read blob'));
      reader.onloadend = () => resolve(reader.result as string);
      reader.readAsDataURL(b);
    });

    const buildOriginalUrl = () => {
      let url = previewMode === 'invoice'
        ? detailedInvoice?.previewUrl || detailedInvoice?.fileUrl
        : (detailedInvoice?.poPreviewUrl || (edits.poNumber ? `/api/po/${edits.poNumber}/render` : null));
      if (!url) return null;
      if (url.startsWith('/api/')) {
        const separator = url.includes('?') ? '&' : '?';
        const absoluteUrl = buildApiUrl(url);
        return `${absoluteUrl}${separator}token=${encodeURIComponent(safeToken)}&v=${renderKey}`;
      }
      return url;
    };

    const original = buildOriginalUrl();
    if (!original) {
      setPreviewSrc(null);
      return;
    }

    const doFetch = async () => {
      try {
        if (safeToken) {
          const res = await fetch(original, { headers: { Authorization: `Bearer ${safeToken}` } });
          if (!active) return;
          if (!res.ok) throw new Error(`Preview fetch failed: ${res.status}`);
          const blob = await res.blob();
          if (!active) return;

          // Prefer data URLs for PDFs to avoid browser forcing downloads for some responses.
          // Use object URLs for images to avoid large memory usage from base64.
          const mime = blob.type || '';
          if (mime === 'application/pdf') {
            const dataUrl = await blobToDataUrl(blob);
            if (prevBlob && prevIsObjectUrl) URL.revokeObjectURL(prevBlob);
            prevBlob = dataUrl;
            prevIsObjectUrl = false;
            setPreviewSrc(dataUrl);
          } else if (mime.startsWith('image/')) {
            const blobUrl = URL.createObjectURL(blob);
            if (prevBlob && prevIsObjectUrl) URL.revokeObjectURL(prevBlob);
            prevBlob = blobUrl;
            prevIsObjectUrl = true;
            setPreviewSrc(blobUrl);
          } else {
            // Fallback to object URL for other types
            const blobUrl = URL.createObjectURL(blob);
            if (prevBlob && prevIsObjectUrl) URL.revokeObjectURL(prevBlob);
            prevBlob = blobUrl;
            prevIsObjectUrl = true;
            setPreviewSrc(blobUrl);
          }
        } else {
          console.warn('No auth token available for preview; skipping inline render');
          setPreviewSrc(null);
        }
      } catch (err) {
        console.error('Preview fetch failed', err);
        setPreviewSrc(null);
      }
    };

    doFetch();

    return () => {
      active = false;
      if (prevBlob && prevIsObjectUrl) {
        URL.revokeObjectURL(prevBlob);
        prevBlob = null;
      }
    };
  }, [previewMode, invoice.id, renderKey, detailedInvoice?.previewUrl, detailedInvoice?.poPreviewUrl, edits.poNumber, safeToken]);

  return (
    <div className="fixed inset-0 lg:relative lg:inset-auto z-40 flex flex-col w-full max-w-full lg:max-w-[850px] h-full bg-surface lg:border-l border-border animate-in slide-in-from-right duration-200">
      {/* Header */}
      <div className="flex items-center justify-between px-3 sm:px-5 py-3 sm:py-4 border-b border-border bg-bg/30 gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex flex-col">
            <span className="text-label">Invoice Review</span>
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-xs sm:text-sm font-medium text-text-primary uppercase tracking-tight truncate">Invoice Verification</h2>
              <div className="hidden sm:flex px-1.5 py-0.5 bg-bg border border-border rounded text-[9px] font-mono text-text-muted items-center gap-1.5">
                {invoice.id.split('-')[0]}
                <button onClick={copyId} className="hover:text-text-primary transition-colors">
                  {copied ? <Check size={10} className="text-success" /> : <Copy size={10} />}
                </button>
              </div>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          { detailedInvoice?.previewUrl && (
                       <a 
                         href={detailedInvoice.previewUrl.startsWith('/api/') ? buildApiUrl(detailedInvoice.previewUrl) : detailedInvoice.previewUrl}
               target="_blank" 
               rel="noopener noreferrer"
               className="infra-btn-secondary !p-2"
               title="View Original Document"
             >
               <ExternalLink size={14} />
             </a>
          )}
          <button onClick={onClose} className="p-2 text-text-muted hover:text-text-primary transition-colors">
            <X size={20} />
          </button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden h-full">
        {/* LEFT: DETAIL VIEW & FORM (45%) */}
        <div className="w-full lg:w-[400px] xl:w-[440px] flex flex-col lg:border-r border-border overflow-y-auto scrollbar-hide bg-bg/10">
          <div className="p-3 sm:p-5 space-y-5 sm:space-y-6">
            
            {/* COMPARISON ENGINE */}
            <div className="infra-card overflow-hidden">
              <div className="px-4 py-3 border-b border-border bg-bg-secondary flex justify-between items-center">
                <span className="text-label flex items-center gap-2">
                   <Activity size={12} />
                   Invoice vs PO Comparison
                </span>
                <Badge type="status" value={detailedInvoice?.status || invoice.status} />
              </div>
              
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                   <div className="space-y-4">
                      <span className="text-xs text-text-muted">Invoice Data</span>
                      {[
                        { label: 'Vendor', value: detailedInvoice?.vendor, color: getHighlightColor(detailedInvoice?.vendor, detailedInvoice?.matchedPO?.vendor) },
                        { label: 'PO Number', value: detailedInvoice?.poNumber, color: getHighlightColor(detailedInvoice?.poNumber, detailedInvoice?.matchedPO?.poNumber) },
                        { label: 'Amount', value: detailedInvoice?.amount ? `$${parseFloat(String(detailedInvoice.amount)).toFixed(2)}` : '---', color: getHighlightColor(detailedInvoice?.amount, detailedInvoice?.matchedPO?.amount, 'amount') },
                        { label: 'Issue Date', value: detailedInvoice?.invoiceDate }
                      ].map((item, idx) => (
                        <div key={idx}>
                          <p className="text-xs text-text-muted mb-0.5">{item.label}</p>
                          <p className={`text-sm font-medium truncate ${item.color || 'text-text-primary'}`}>
                            {item.value || '---'}
                          </p>
                        </div>
                      ))}
                   </div>

                   <div className="sm:border-l border-border sm:pl-4 space-y-4">
                      <span className="text-xs text-text-muted">Purchase Order</span>
                      {[
                        { label: 'PO Vendor', value: detailedInvoice?.matchedPO?.vendor },
                        { label: 'PO Number', value: detailedInvoice?.matchedPO?.poNumber },
                        { label: 'PO Amount', value: detailedInvoice?.matchedPO?.amount ? `$${parseFloat(String(detailedInvoice.matchedPO.amount)).toFixed(2)}` : '---' },
                        { label: 'PO Date', value: detailedInvoice?.matchedPO?.date ? new Date(detailedInvoice.matchedPO.date).toISOString().split('T')[0] : '---' }
                      ].map((item, idx) => (
                        <div key={idx}>
                          <p className="text-xs text-text-muted mb-0.5">{item.label}</p>
                          <p className="text-sm font-medium text-text-secondary truncate">
                            {item.value || '---'}
                          </p>
                        </div>
                      ))}
                   </div>
                </div>

                <div className="pt-3 border-t border-border">
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-text-muted">Validation Result</span>
                    <p className={`text-sm font-medium leading-relaxed ${(detailedInvoice?.status || invoice.status) === 'VALID' ? 'text-green' : 'text-yellow'}`}>
                      {detailedInvoice?.decisionReason || invoice.decisionReason || 'Awaiting review.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* TRUST LAYER: CONSENSUS TRACE */}
            {detailedInvoice?.debugTrace && Array.isArray(detailedInvoice.debugTrace) && (
              <div className="infra-card p-4 space-y-4 bg-bg/30 border-border">
                <div className="flex items-center justify-between">
                   <h3 className="text-label flex items-center gap-2">
                     <Cpu size={12} className="text-purple" />
                     Processing Steps
                   </h3>
                   <span className="px-2 py-0.5 bg-surface-secondary border border-border rounded text-xs font-mono text-text-muted">
                     TRACE
                   </span>
                </div>
                <div className="space-y-3">
                  {detailedInvoice.debugTrace.map((entry: any, i: number) => (
                    <div key={i} className="flex flex-col gap-1 border-l-2 border-border-medium pl-3 py-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-purple">{entry.stage || 'STAGE'}</span>
                        {entry.latencyMs && <span className="text-xs font-mono text-text-muted">{entry.latencyMs}ms</span>}
                      </div>
                      <p className="text-sm text-text-primary leading-snug">
                        {entry.explanation || entry.reason || entry.error || 'Stage executed successfully'}
                      </p>
                      {entry.source && <span className="text-xs text-text-muted">Source: {entry.source}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* VALIDATION TRACE */}
            {detailedInvoice?.confidenceScores && (
              <div className="infra-card p-4 space-y-4 bg-bg/30 ">
                {(() => {
                  const safeConf = (v: any) => { const n = typeof v === 'number' && Number.isFinite(v) ? v : 0; return Math.max(0, Math.min(1, n)); };
                  const scores = detailedInvoice.confidenceScores as any;
                  const state = scores?.state || 'VALID';
                  const globalScore = safeConf(detailedInvoice.extractionScore);
                  
                  return (
                    <>
                      <div className="flex items-center justify-between">
                         <h3 className="text-label flex items-center gap-2">
                           <Activity size={12} className={state === 'VALID' ? 'text-success' : 'text-warning'} />
                           Field Integrity
                         </h3>
                         <div className="text-[10px] font-medium text-text-muted uppercase flex items-center gap-3">
                            <span>
                              Global Status: <span className={state === 'VALID' ? (globalScore >= 0.85 ? 'text-green' : 'text-red') : 'text-yellow'}>
                                {state === 'VALID' ? `${(globalScore * 100).toFixed(0)}%` : state}
                              </span>
                            </span>
                         </div>
                      </div>
                      
                      <div className="grid grid-cols-1 gap-3">
                        {Object.entries(scores.fields || {})
                          .map(([field, rawScore]) => {
                            const score = safeConf(rawScore);
                            const isDegraded = state !== 'VALID';
                            return (
                              <div key={field} className="space-y-1">
                                <div className="flex justify-between items-center text-xs font-medium">
                                  <span className="text-text-muted">{field.replace(/([A-Z])/g, ' $1')}</span>
                                  <span className={isDegraded ? 'text-yellow' : (score >= 0.85 ? 'text-green' : score >= 0.7 ? 'text-yellow' : 'text-red')}>
                                    {isDegraded ? state : `${(score * 100).toFixed(0)}%`}
                                  </span>
                                </div>
                                <div className="h-1 bg-border rounded-full overflow-hidden">
                                  <div 
                                    className={`h-full ${isDegraded ? 'bg-yellow' : (score >= 0.85 ? 'bg-green' : score >= 0.7 ? 'bg-yellow' : 'bg-red')}`}
                                    style={{ width: `${isDegraded ? 100 : score * 100}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    </>
                  );
                })()}
              </div>
            )}

            {/* MANUAL ADJUSTMENT */}
            <div className="space-y-4 pt-2">
               <h3 className="text-xs text-text-muted">Edit Fields</h3>
               <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                 {['invoiceNumber', 'vendor', 'amount', 'poNumber'].map((field) => (
                   <div key={field} className="space-y-1.5">
                     <label className="text-xs text-text-muted">
                       {field.replace(/([A-Z])/g, ' $1').trim()}
                     </label>
                     <input 
                       value={edits[field as keyof typeof edits]} 
                       onChange={(e) => setEdits({...edits, [field]: e.target.value})}
                       className="w-full bg-surface border border-border rounded px-3 py-1.5 text-xs text-text-primary focus:outline-none focus:border-text-primary transition-all font-bold"
                       placeholder="..."
                     />
                   </div>
                 ))}
               </div>
            </div>
          </div>

          {/* Action Footer */}
          <div className="mt-auto p-3 sm:p-5 border-t border-border bg-bg/50 space-y-3 sticky bottom-0">
            <div className="flex flex-col sm:flex-row gap-2 sm:gap-3">
              <button 
                onClick={handleSave}
                className="infra-btn-secondary flex-1 flex items-center justify-center gap-2 h-11 text-sm font-medium"
                title="Save changes without final approval (Alt+S)"
              >
                <Save size={14} />
                Save (Alt+S)
              </button>
              <button 
                onClick={handleApprove}
                className="infra-btn-primary flex-[1.5] flex items-center justify-center gap-2 h-11 text-sm font-medium"
                title="Finalize and move to ERP (Alt+A)"
              >
                <Check size={14} />
                Approve (Alt+A)
              </button>
            </div>
            <p className="text-xs text-text-muted text-center">
              Press <span className="text-text-secondary">ESC</span> to cancel • <span className="text-text-secondary">ALT+A</span> to finalize
            </p>
          </div>
        </div>

        {/* RIGHT: PREVIEW (60%) */}
        <div className="hidden lg:flex lg:flex-1 flex-col bg-bg relative min-w-0">
          {/* Document Switcher */}
          {(detailedInvoice?.poPreviewUrl || edits.poNumber) && (
            <div className="absolute top-4 left-4 z-20 flex bg-surface border border-border rounded p-0.5 shadow-sm">
              <button 
                onClick={() => setPreviewMode('invoice')}
                className={`px-3 py-1 text-xs font-medium rounded transition-all ${previewMode === 'invoice' ? 'bg-text-primary text-bg' : 'text-text-muted hover:text-text-primary'}`}
              >
                Invoice
              </button>
              <button 
                onClick={() => setPreviewMode('po')}
                className={`px-3 py-1 text-xs font-medium rounded transition-all ${previewMode === 'po' ? 'bg-text-primary text-bg' : 'text-text-muted hover:text-text-primary'}`}
              >
                PO Number
              </button>
            </div>
          )}

          {loading ? (
             <div className="flex-1 flex flex-col items-center justify-center gap-4 text-text-muted p-10 text-center">
                <Loader2 className="animate-spin" size={32} />
                <p className="text-sm text-text-secondary">Loading document...</p>
             </div>
          ) : (previewMode === 'invoice' ? detailedInvoice?.previewUrl : detailedInvoice?.poPreviewUrl) ? (
            <div className="flex-1 flex flex-col relative h-full">
               <div className="absolute top-4 right-4 z-10 flex gap-2">
                  <button 
                    onClick={retryPreview}
                    className="infra-btn-secondary !p-2"
                    title="Reload preview"
                  >
                    <RotateCw size={14} />
                  </button>
                  <a 
                    href={buildApiUrl(`/api/invoices/${invoice.id}/download?token=${encodeURIComponent(safeToken)}`)} 
                    download 
                    className="infra-btn-secondary !p-2"
                  >
                    <Download size={14} />
                  </a>
               </div>


               {!accessToken ? (
                 <div className="flex-1 flex items-center justify-center text-text-muted text-xs font-medium text-text-secondary">
                    Authenticating...
                 </div>
               ) : (
                 <div className="flex-1 w-full h-full relative bg-surface">
                   {iframeLoading && (
                     <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-bg gap-4 text-text-secondary">
                       <Loader2 className="animate-spin text-text-secondary" size={32} />
                       <p className="text-sm text-text-secondary font-medium">Rendering document...</p>
                     </div>
                   )}
                   {previewSrc ? (
                     <iframe
                       key={`${previewMode}-${invoice.id}-${renderKey}`}
                       src={previewSrc}
                       onLoad={() => setIframeLoading(false)}
                       className="w-full h-full border-none bg-white"
                       width="100%"
                       height="100%"
                       title="Document Preview"
                     />
                   ) : (
                     <div className="flex-1 flex items-center justify-center gap-4 text-text-muted p-10 text-center">
                       <FileText size={48} className="opacity-10" />
                       <p className="text-xs font-medium text-text-secondary">No preview available</p>
                     </div>
                   )}
                 </div>
               )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center gap-4 text-text-muted p-10 text-center">
              <FileText size={48} className="opacity-10" />
              <p className="text-xs font-medium text-text-secondary">No preview available</p>
              <button 
                onClick={retryPreview}
                className="infra-btn-secondary mt-4 flex items-center gap-2 text-[10px] font-medium uppercase"
              >
                <RotateCw size={12} />
                <span>Retry</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};


