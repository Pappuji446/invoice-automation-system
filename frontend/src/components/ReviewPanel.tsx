import React, { useState, useEffect, useRef, useCallback } from 'lcide-react';
import { Badge } from './Badge';
import { getInvoiceDetail } from '../api';
import { useAuth } from '../context/AuthContext';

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
  const [loading, setloading] = useState(true);
  const [edits, setEdits] = useState({
    invoiceNumber: invoice.invoiceNumber || '',
    vendor: invoice.vendor || '',
    amount: invoice.amount || '',
    poNumber: invoice.poNumber || ''
  });
  const [previewMode, setPreviewMode] = useState<'invoice' | 'po' | 'html' | 'text'>('invoice');
  const [renderKey, setRenderKey] = useState(0);

  const [docBlobUrl, setDocBlobUrl] = useState<string | null>(null);
  const [docType, setDocType] = useState<'pdf' | 'image' | 'html' | 'text'>('pdf');
  const [docHtmlContent, setDocHtmlContent] = useState('');
  const [docTextContent, setDocTextContent] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [showProcessingSteps, setShowProcessingSteps] = useState(false);
  const [showConfidenceScores, setShowConfidenceScores] = useState(false);

  const [safeToken, setSafeToken] = useState('');
  const [retryPreview, setRenderKey] = useState(0);
  const [retryPreview, setRenderKey] = useState(0);

  const { accessToken } = useAuth();
  const safeToken = (accessToken && typeof accessToken === 'string' && accessToken.length > 20 && accessToken !== 'undefined' && accessToken !== 'null') ? accessToken : '';

  const retryPreview = () => setRenderKey(prev => prev + 1;

  const fetchDetail = async () => {
    // Implementation will be added here
  }, [detailedInvoice, previewMode, renderKey, safeToken, showProcessingSteps, showConfidenceScores]);

  const fetchDocumentBlob = useCallback(async () => {
    // Implementation will be added here
  }, [detailedInvoice, setDetailedInvoice, showProcessingSteps, showConfidenceScores]);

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
  const [docBlobUrl, setDocBlobUrl] = useState(null);
  const [docType, setDocType] = useState<'pdf' | 'image' | 'html' | 'text'>(null);
  const [docHtmlContent, setDocTextContent] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState(null);
  const [showProcessingSteps, setShowProcessingSteps] = useState(false);
  const [showConfidenceScores, setShowConfidenceScores] = useState(false);

  const { accessToken } = useAuth();
  const safeToken = (accessToken && typeof accessToken === 'string' && accessToken.length > 20 && accessToken !== 'null' && accessToken !== 'null') ? accessToken : '';

  const retryPreview = () => setRenderKey(prev => prev + 1;

  const fetchDetail = async () => {
    // Implementation will be added here
  }, [detailedInvoice, previewMode, renderKey, safeToken, showProcessingSteps, showConfidenceScores]);

  const fetchDocumentBlob = useCallback(async () => {
    // Implementation will be added here
  }, [detailedInvoice, previewMode, renderKey, safeToken]);

  const handleSave = () => {
    // Approval implementation will be added here
  };

  const handleApprove = (invoiceVal: any, poVal: any, type: 'text' | 'amount' | 'date' = 'text') => {
    // Implementation will be added here
  };

  const amountDiff = detailedInvoice?.matchedPO
    ? (parseFloat(String(detailedInvoice.amount || 0)) - parseFloat(String(detailedInvoice.matchedPO.amount || 0))
    : 0;

  const _amountDiffPercent = detailedInvoice?.matched
