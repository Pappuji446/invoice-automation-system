import React, { useState, useEffect, useRef, useCallback } from 'react';
import { X, Save, Loader2, Download, FileText, ExternalLink, Copy, Check, ChevronDown, ChevronRight } from 'lucide-react';
import { Badge } from './Badge';
import { getInvoiceDetail } from '../api';
import { useAuth } from '../context/AuthContext';

interface ReviewPanelProps {
  invoice: any;
  onClose: () => void;
  onSave: (id: string, payload: any) => void;
}

const getBaseUrl = (): string => {
  const env = import.meta.env.VITE_API_URL;
  if (env) return env;
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    return 'http://localhost:3001';
  }
  return window.location.origin;
};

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

  const [docBlobUrl, setDocBlobUrl] = useState<string | null>(null);
  const [docType, setDocType] = useState<'pdf' | 'image' | 'html' | 'text' | null>(null);
  const [docHtmlContent, setDocHtmlContent] = useState<string>('');
  const [docTextContent, setDocTextContent] = useState<string>('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const prevBlobRef = useRef<string | null>(null);

  const [showProcessingSteps, setShowProcessingSteps] = useState(false);
  const [showConfidenceScores, setShowConfidenceScores] = useState(false);

  const { accessToken } = useAuth();
  const safeToken = (accessToken && typeof accessToken === 'string' && accessToken.length > 20 && accessToken !== 'undefined' && accessToken !== 'null') ? accessToken : '';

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

  const fetchDocumentBlob = useCallback(async () => {
    let urlPath = previewMode === 'invoice'
      ? detailedInvoice?.previewUrl || detailedInvoice?.fileUrl
      : (detailedInvoice?.poPreviewUrl || (edits.poNumber ? `/api/po/${edits.poNumber}/render` : null));

    if (!urlPath) {
      setDocType(null);
      setDocBlobUrl(null);
      setPreviewError(null);
      return;
    }

    if (prevBlobRef.current) {
      URL.revokeObjectURL(prevBlobRef.current);
      prevBlobRef.current = null;
    }

    setPreviewLoading(true);
    setPreviewError(null);
    setDocBlobUrl(null);
    setDocType(null);
    setDocHtmlContent('');
    setDocTextContent('');

    try {
      let fetchUrl = urlPath;
      if (urlPath.startsWith('/api/')) {
        const base = getBaseUrl();
        const sep = urlPath.includes('?') ? '&' : '?';
        fetchUrl = `${base}${urlPath}${sep}v=${renderKey}`;
      }

      const response = await fetch(fetchUrl, {
        method: 'GET',
        headers: {
          ...(safeToken ? { 'Authorization': `Bearer ${safeToken}` } : {}),
        },
        credentials: 'include',
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new Error('Session expired. Please refresh the page to re-authenticate.');
        }
        throw new Error(`Server returned ${response.status}. The document may be temporarily unavailable.`);
      }

      const contentType = (response.headers.get('Content-Type') || '').toLowerCase();

      if (contentType.includes('application/pdf')) {
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        prevBlobRef.current = url;
        setDocBlobUrl(url);
        setDocType('pdf');
      } else if (contentType.includes('image/')) {
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        prevBlobRef.current = url;
        setDocBlobUrl(url);
        setDocType('image');
      } else if (contentType.includes('text/html')) {
        const text = await response.text();
        if (text.includes('<div id="root">') || text.includes('<title>Malrock</title>') || text.includes('createRoot')) {
          throw new Error('Received application shell instead of document. Backend may be misconfigured.');
        }
        setDocHtmlContent(text);
        setDocType('html');
      } else {
        const text = await response.text();
        setDocTextContent(text);
        setDocType('text');
      }
    } catch (err: any) {
      console.error('Document fetch failed:', err);
      setPreviewError(err.message || 'Failed to load document preview. The server may be starting up.');
    } finally {
      setPreviewLoading(false);
    }
  }, [detailedInvoice, previewMode, edits.poNumber, renderKey, safeToken]);

  useEffect(() => {
    if (!loading && detailedInvoice) {
      fetchDocumentBlob();
    }
    return () => {
      if (prevBlobRef.current) {
        URL.revokeObjectURL(prevBlobRef.current);
        prevBlobRef.current = null;
      }
    };
  }, [loading, detailedInvoice, previewMode, renderKey]);

  const handleSave = () => {
    onSave(invoice.id, { ...edits, amount: edits.amount ? parseFloat(edits.amount.toString()) : null });
  };

  const handleApprove = () => {
    onSave(invoice.id, { ...edits, amount: edits.amount ? parseFloat(edits.amount.toString()) : null, __isApproval: true });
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
    ? (Math.abs(amountDiff) / detailedInvoice.matchedPO.amount) * 100 : 0;

  const [copied, setCopied] = useState(false);
  const copyId = () => {
    navigator.clipboard.writeText(invoice.id);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadUrl = `${getBaseUrl()}/api/invoices/${invoice.id}/download?type=invoice&token=${encodeURIComponent(safeToken)}`;

  return (
    <div className="fixed inset-0 lg:relative lg:inset-auto z-40 flex flex-col w-full max-w-full lg:max-w-[850px] h-full bg-surface border-l border-border animate-in slide-in-from-right duration-200">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-bg/30">
        <div className="flex items-center gap-4">
          <div className="flex flex-col">
            <span className="text-label">Invoice Review</span>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-medium text-text-primary uppercase tracking-tight">Document Verification</h2>
              <div className="px-1.5 py-0.5 bg-bg border border-border rounded text-[9px] font-mono text-text-muted flex items-center gap-1.5">
                {invoice.id.split('-')[0]}
                <button onClick={copyId} className="hover:text-text-primary transition-colors">
                  {copied ? <Check size={10} className="text-success" /> : <Copy size={10} />}
                </button>
              </div>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {detailedInvoice?.previewUrl && (
             <a href={downloadUrl} target="_blank" rel="noopener noreferrer" className="infra-btn-secondary !p-2" title="View Original Document">
               <ExternalLink size={14} />
             </a>
          )}
          <button onClick={onClose} className="p-2 text-text-muted hover:text-text-primary transition-colors">
            <X size={20} />
          </button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden h-full">
        {/* LEFT: DETAIL VIEW & FORM */}
        <div className="w-full lg:w-[380px] flex flex-col border-r border-border overflow-y-auto scrollbar-hide bg-bg/10">
          <div className="p-5 space-y-5">
            <div className="infra-card overflow-hidden">
              <div className="px-4 py-3 border-b border-border bg-bg-secondary flex justify-between items-center">
                <span className="text-label flex items-center gap-2">
                   <Activity size={12} />
                   Invoice vs PO
                </span>
                <Badge type="status" value={detailedInvoice?.status || invoice.status} />
              </div>
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                   <div className="space-y-4">
                      <span className="text-xs text-text-muted">Invoice Data</span>
                      {[
                        { label: 'Vendor', value: detailedInvoice?.vendor, color: getHighlightColor(detailedInvoice?.vendor, detailedInvoice?.poNumber) },
                        { label: 'PO Number', value: detailedInvoice?.poNumber, color: getHighlightColor(detailedInvoice?.poNumber, detailedInvoice?.matchedPO?.poNumber) },
                        { label: 'Amount', value: detailedInvoice?.amount ? `$${parseFloat(String(detailedInvoice.amount)).toFixed(2)}` : '---', color: getHighlightColor(detailedInvoice?.amount, detailedInvoice?.matchedPO?.amount, 'amount') },
                        { label: 'Issue Date', value: detailedInvoice?.invoiceDate }
                      ].map((item, idx) => (
                        <div key={idx}>
                          <p className="text-xs text-text-muted mb-0.5">{item.label}</p>
                          <p className={`text-sm font-medium truncate ${item.color || 'text-text-primary'}`}>{item.value || '---'}</p>
                        </div>
                      ))}
                   </div>
                   <div className="border-l border-border pl-4 space-y-4">
                      <span className="text-xs text-text-muted">Purchase Order</span>
                      {[
                        { label: 'PO Vendor', value: detailedInvoice?.matchedPO?.vendor },
                        { label: 'PO Number', value: detailedInvoice?.matchedPO?.poNumber }
                      ].map((item, idx) => (
                        <div key={idx}>
                          <p className="text-xs text-text-muted mb-0.5">{item.label}</p>
                          <p className={`text-sm font-medium truncate ${item.color || 'text-text-primary'}`}>{item.value || '---'}</p>
                        </div>
                      ))}
                   </div>
                   <div className="border-l border-border pl-4 space-y-4">
                      <span className="text-xs text-text-muted">Purchase Order</span>
                      {[
                        { label: 'PO Vendor', value: detailedInvoice?.matchedPO?.vendor },
                        { label: 'PO Number', value: detailedInvoice?.matchedPO?.poNumber }
                      ].map((item, idx) => (
                        <div key={idx}>
                          <p className="text-xs text-text-muted mb-0.5">{item.label}</p>
                          <p className={`text-sm font-medium truncate ${item.color || 'text-text-primary'}`}>{item.value || '---'}</p>
                        </div>
                      ))}
                   </div>
      setDocType('text');
    }
  } catch (err: any) {
    console.error('Document fetch failed:', err);
    setPreviewError(err.message || 'Failed to load document preview. The server may be starting up.');
  } finally {
    setPreviewLoading(false);
  }
}, [detailedInvoice, previewMode, edits.poNumber, renderKey, safeToken]);

useEffect(() => {
  if (!loading && detailedInvoice) {
    fetchDocumentBlob();
  }
  return () => {
    if (prevBlobRef.current) {
      URL.revokeObjectURL(prevBlobRef.current);
      prevBlobRef.current = null;
    }
  };
}, [loading, detailedInvoice, previewMode, renderKey]);

const handleSave = () => {
  onSave(invoice.id, { ...edits, amount: edits.amount ? parseFloat(edits.amount.toString()) : null });
};

const handleApprove = () => {
  onSave(invoice.id, { ...edits, amount: edits.amount ? parseFloat(edits.amount.toString()) : null, __isApproval: true });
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
  ? (Math.abs(amount) : 0;
  const diffPercent = poAmt > 0 ? (diff / poAmt) : 0;
  if (diffPercent <= 0.02) return 'text-green';
  if (diffPercent <= 0.10) return 'text-yellow';
  return 'text-red';
};

const amountDiff = detailedInvoice?.matchedPO
  ? (parseFloat(String(detailedInvoice.amount || 0)) - parseFloat(String(detailedInvoice.matchedPO.amount || 0)))
  : 0;
const _amountDiffPercent = detailedInvoice?.matchedPO && detailedInvoice.matchedPO.amount > 0
  ? (Math.abs(amountDiff) / detailedInvoice.matchedPO.amount) * 100 : 0;

const [copied, setCopied] = useState(false);
const copyId = () => {
  navigator.clipboard.writeText(invoice.id);
  setCopied(true);
  setTimeout(() => setCopied(false), 2000);
};

const downloadUrl = `${getBaseUrl()}/api/invoices/${invoice.id}/download?type=invoice&token=${encodeURIComponent(safeToken)}`;

return (
  <div className="fixed inset-0 lg:relative lg:inset-auto z-40 flex flex-col w-full max-w-full lg:max-w-[850px] h-full bg-surface border-l border-border animate-in slide-in-from-right duration-200">
    {/* Header */}
    <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-bg/30">
      <div className="flex items-center gap-4">
        <div className="flex flex-col">
          <span className="text-label">Invoice Review</span>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-medium text-text-primary uppercase tracking-tight">Document Verification</h2>
            <div className="px-1.5 py-0.5 bg-bg border border-border rounded text-[9px] font-mono text-text-muted flex items-center gap-1.5">
              {invoice.id.split('-')[0]}
              <button onClick={copyId} className="hover:text-text-primary transition-colors">
                {copied ? <Check size={10} className="text-success" /> : <Copy size={10} />}
              </button>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {detailedInvoice?.previewUrl && (
             <a href={downloadUrl} target="_blank" rel="noopener noreferrer" className="infra-btn-secondary !p-2" title="View Original Document">
               <ExternalLink size={14} />
             </a>
          )}
          <button onClick={onClose} className="p-2 text-text-muted hover:text-text-primary transition-colors">
            <X size={20} />
          </button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden h-full">
        {/* LEFT: DETAIL VIEW & FORM */}
        <div className="w-full lg:w-[380px] flex flex-col border-r border-border overflow-y-auto scrollbar-hide bg-bg/10">
          <div className="p-5 space-y-5">
            <div className="infra-card overflow-hidden">
              <div className="px-4 py-3 border-b border-border bg-bg-secondary flex justify-between items-center">
                <span className="text-label flex items-center gap-2">
                   <Activity size={12} />
                   Invoice vs PO
                </span>
                <Badge type="status" value={detailedInvoice?.status || invoice.status} />
              </div>
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                   <div className="space-y-4">
                      <span className="text-xs text-text-muted">Invoice Data</span>
                      {[
                        { label: 'Vendor', value: detailedInvoice?.vendor, color: getHighlightColor(detailedInvoice?.vendor, detailedInvoice?.poNumber) },
                        { label: 'PO Number', value: detailedInvoice?.poNumber, color: getHighlightColor(detailedInvoice?.poNumber, detailedInvoice?.matchedPO?.poNumber) },
                        { label: 'Amount', value: detailedInvoice?.amount ? `$${parseFloat(String(detailedInvoice.amount)).toFixed(2)}` : '---', color: getHighlightColor(detailedInvoice?.amount, detailedInvoice?.matchedPO?.amount, 'amount') },
                        { label: 'Issue Date', value: detailedInvoice?.invoiceDate }
                      ].map((item, idx) => (
                        <div key={idx}>
                          <p className="text-xs text-text-muted mb-0.5">{item.label}</p>
                          <p className={`text-sm font-medium truncate ${item.color || 'text-text-primary'}`}>{item.value || '---'}</p>
                        </div>
                      ))}
                   </div>
                   <div className="border-l border-border pl-4 space-y-4">
                      <span className="text-xs text-text-muted">Purchase Order</span>
                      {[
                        { label: 'PO Vendor', value: detailedInvoice?.matchedPO?.vendor },
                        { label: 'PO Number', value: detailedInvoice?.matchedPO?.poNumber },
                        { label: 'PO Amount', value: detailedInvoice?.matchedPO?.amount ? `$${parseFloat(String(detailedInvoice.matchedPO.amount)).toFixed(2)}` : '---' },
                        { label: 'PO Date', value: detailedInvoice?.matchedPO?.date ? new Date(detailedInvoice.matchedPO.date).toISOString().split('T')[0] : '---' }
                      ].map((item, idx) => (
                        <div key={idx}>
                          <p className="text-xs text-text-muted mb-0.5">{item.label}</p>
                          <p className="text-sm font-medium text-text-secondary truncate">{item.value || '---'}</p>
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
          </div>
        </div>
      </div>
    </div>
  );
};

export default ReviewPanel;
