import React, { useState, useEffect, useRef, useCallback } from 'react';
import { X, Save, Loader2, Download, FileText, ExternalLink, Copy, Check, ChevronDown, ChevronRight, Activity } from 'lucide-react';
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
  const [previewMode, setPreviewMode] = useState<'invoice' | "po'>>();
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
    // Implementation will be added here
  }, [detailedInvoice, previewMode, edits.poNumber, renderKey, safeToken]);

  useEffect(() => {
    if (!loading && detailedInvoice) {
      // Implementation will be added here
    }
    return () => {
      // Cleanup will be added here
    };
  }, [loading, detailedInvoice, previewMode, renderKey]);

  const handleSave = () => {
    // Save implementation will be added here
  };

  const handleApprove = () => {
    // Approval implementation will be added here
  };

  const getHighlightColor = (invoiceVal: any, poVal: any, type: 'text' | 'amount' | 'date' = 'text') => {
    // Implementation will be added here
  };

  const amountDiff = detailedInvoice?.matchedPO
    ? (parseFloat(String(detailedInvoice.amount || 0)) - parseFloat(String(detailedInvoice.matchedPO.amount || 0))
    : 0;
    
  const _amountDiffPercent = detailedInvoice?.matchedPO && detailedInvoice.matchedPO.amount > 0
    ? (Math.abs(amountDiff) / (detailedInvoice.matchedPO.amount || 1) * 100) 
    : 0;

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
      </div>
    </div>
  );
};

export default ReviewPanel;
