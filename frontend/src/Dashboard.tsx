import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { 
  FileText, 
  Upload, 
  CheckCircle, 
  AlertCircle, 
  Loader2, 
  Sparkles, 
  LogOut, 
  User as UserIcon,
  Trash2
} from 'lucide-react';
import { POTable } from './components/POTable';
import { POSourceConfig } from './components/POSourceConfig';
import { getInvoices, updateInvoiceData, approveInvoice, deleteInvoicesBulk, deleteInvoicesSelective, getPOs, loadDemoDataset, getMetrics } from './api';
import { useAuth } from './context/AuthContext';
import { InvoiceTable } from './components/InvoiceTable';
import { ReviewPanel } from './components/ReviewPanel';
import { StatCard } from './components/StatCard';
import { FilterBar } from './components/FilterBar';
import { ThemeToggle } from './components/ThemeToggle';
import { FileDropzone } from './components/FileDropzone';
import { OperationalDashboard } from './pages/OperationalDashboard';
import { useTheme } from './hooks/useTheme';

const SystemHealth = () => <div className="p-8 text-text-muted text-xs uppercase tracking-widest font-black">System Health Monitoring Active</div>;

export default function Dashboard() {
  const { user, logout } = useAuth();
  const { isDark } = useTheme();
  
  // Data State
  const [invoices, setInvoices] = useState<any[]>([]);
  const [pos, setPOs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [poLoading, setPOLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  
  // Interaction State
  const [activeView, setActiveView] = useState<'invoices' | 'pos' | 'sources' | 'health'>('invoices');
  const [selectedInvoice, setSelectedInvoice] = useState<any | null>(null);
  const [activeFilter, setActiveFilter] = useState('all');
  const [deleting, setDeleting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [systemMetrics, setSystemMetrics] = useState<any>(null);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const isDev = import.meta.env.DEV;

  const fetchSystemMetrics = useCallback(async () => {
    try {
      const res = await getMetrics();
      if (res.data?.success) {
        setSystemMetrics(res.data.data);
      }
    } catch (err) {
      console.error("Health check failed", err);
    }
  }, []);

  useEffect(() => {
    fetchSystemMetrics();
    const interval = setInterval(fetchSystemMetrics, 10000);
    return () => clearInterval(interval);
  }, [fetchSystemMetrics]);

  const isDegraded = systemMetrics?.system?.queueMode === 'mock';

  // ... (keeping fetch methods as is)

  const fetchInvoices = useCallback(async () => {
    try {
      const res = await getInvoices();
      setInvoices(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchPOs = useCallback(async () => {
    setPOLoading(true);
    try {
      const res = await getPOs();
      setPOs(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      setPOLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeView === 'invoices') {
      fetchInvoices();
    } else {
      fetchPOs();
    }
  }, [activeView, fetchInvoices, fetchPOs]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (activeView === 'invoices' && invoices.some(inv => inv.status === 'PENDING' || inv.status === 'PROCESSING')) {
        fetchInvoices();
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [invoices, fetchInvoices, activeView]);

  const handleToggleSelect = (id: string) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const handleDeleteSelected = async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Are you sure you want to delete ${selectedIds.length} selected invoices?`)) return;
    
    setDeleting(true);
    try {
      await deleteInvoicesSelective(selectedIds);
      setSelectedIds([]);
      fetchInvoices();
      setSelectedInvoice(null);
    } catch (err: any) {
      alert(err.response?.data?.error || "Selective delete failed");
    } finally {
      setDeleting(false);
    }
  };

  const handleLoadDemo = async () => {
    setUploading(true);
    try {
      await loadDemoDataset();
      setTimeout(fetchInvoices, 2000);
    } catch (err: any) {
      alert(err.response?.data?.error || "Load demo failed");
    } finally {
      setUploading(false);
    }
  };
  const handleManualReviewSave = async (id: string, payload: any) => {
    try {
      if (payload.__isApproval) {
        const { __isApproval, ...cleanPayload } = payload;
        await approveInvoice(id, { overrides: cleanPayload });
      } else {
        await updateInvoiceData(id, payload);
      }
      fetchInvoices();
      setSelectedInvoice(null);
    } catch (err) {
      alert("Failed to update invoice.");
    }
  };

  const handleDeleteAll = async () => {
    if (!window.confirm("Are you sure you want to delete ALL invoices? This will remove all files and audit logs. POs will NOT be affected.")) return;
    setDeleting(true);
    try {
      await deleteInvoicesBulk();
      fetchInvoices();
      setSelectedInvoice(null);
    } catch (err: any) {
      const msg = err.response?.data?.error || err.message || "Delete failed";
      alert(msg);
    } finally {
      setDeleting(false);
    }
  };

  // Memoized Statistics
  const stats = useMemo(() => {
    const total = invoices.length;
    
    // Normalize function for robust status matching (matching Badge.tsx logic)
    const isStatus = (i: any, expected: string) => i.status?.toUpperCase() === expected;
    const isReview = (i: any) => isStatus(i, 'REVIEW') || i.needsReview;

    const valid = invoices.filter(i => isStatus(i, 'VALID')).length;
    const review = invoices.filter(i => isReview(i)).length;
    const pending = invoices.filter(i => isStatus(i, 'PENDING') || isStatus(i, 'PROCESSING')).length;
    const errors = invoices.filter(i => isStatus(i, 'ERROR') || isStatus(i, 'DUPLICATE')).length;
    const automationRate = total > 0 ? ((valid / total) * 100).toFixed(1) : '0.0';
    
    const revMismatch = invoices.filter(i => isReview(i) && (i.reason?.includes('MATCH') || i.reason?.includes('mismatch') || i.reason === 'NO_PO_MATCH')).length;
    const revConfidence = invoices.filter(i => isReview(i) && (i.reason === 'LOW_VALIDATION_SCORE' || i.reason?.includes('confidence'))).length;
    const revAmbiguity = invoices.filter(i => isReview(i) && (i.extractionSource === 'HYBRID_DISAGREE' || i.extractionSource === 'OC_ONLY')).length;

    return { all: total, total, valid, review, pending, errors, automationRate, revMismatch, revConfidence, revAmbiguity };
  }, [invoices]);

  // Memoized Filtering
  const displayedInvoices = useMemo(() => {
    const isStatus = (i: any, expected: string) => i.status?.toUpperCase() === expected;
    const isReview = (i: any) => isStatus(i, 'REVIEW') || i.needsReview;

    switch (activeFilter) {
      case 'review': return invoices.filter(i => isReview(i));
      case 'review_mismatch': return invoices.filter(i => isReview(i) && (i.reason?.includes('MATCH') || i.reason?.includes('mismatch') || i.reason === 'NO_PO_MATCH'));
      case 'review_confidence': return invoices.filter(i => isReview(i) && (i.reason === 'LOW_VALIDATION_SCORE' || i.reason?.includes('confidence')));
      case 'review_ambiguity': return invoices.filter(i => isReview(i) && (i.extractionSource === 'HYBRID_DISAGREE' || i.extractionSource === 'OC_ONLY'));
      case 'errors': return invoices.filter(i => isStatus(i, 'ERROR') || isStatus(i, 'DUPLICATE'));
      case 'valid': return invoices.filter(i => isStatus(i, 'VALID'));
      case 'all': return invoices;
      default: return invoices;
    }
  }, [invoices, activeFilter]);

  return (
    <div className="layout-dashboard bg-bg text-text-primary overflow-x-hidden">
      {/* CONTINUITY MODE NOTICE */}
      {isDegraded && (
        <div className="bg-blue/5 border-b border-blue/10 px-3 sm:px-4 lg:px-6 py-2.5 sm:py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between shrink-0 gap-1.5 sm:gap-3">
           <div className="flex items-center gap-2 sm:gap-3 min-w-0">
             <AlertCircle size={14} className="text-blue" />
             <span className="text-label text-blue">
               Degraded Active: Workflow processing preserved via adaptive routing
             </span>
           </div>
           <span className="text-[9px] font-bold text-blue/60 uppercase">
             In-Memory Queue Active Â· All Workflows Operational
           </span>
        </div>
      )}

      {/* GLOBAL HEADER */}
      <header className="layout-header flex items-center justify-between px-3 sm:px-4 lg:px-6 gap-2 sm:gap-4">
        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
             <img 
               src={isDark ? "/malrock_logo_dark.png" : "/malrock_logo_light.png"} 
               className="h-10" 
               alt="Malrock" 
             />
             <div className="hidden sm:block h-4 w-[1px] bg-border-medium mx-1 lg:mx-2" />
             <div className={`hidden md:flex items-center gap-2 px-3 lg:px-4 py-0.5 rounded border ${isDegraded ? 'bg-orange/10 border-orange/20' : 'bg-success/10 border-success/20'}`}>
                <div className={`w-1.5 h-1.5 rounded animate-pulse ${isDegraded ? 'bg-orange' : 'bg-success'}`} />
                <span className={`text-[10px] font-medium uppercase tracking-wide ${isDegraded ? 'text-orange' : 'text-success'}`}>
                  {isDegraded ? 'Degraded' : 'Connected'}
                </span>
             </div>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 lg:gap-4 min-w-0">
          <div className="hidden lg:flex flex-col items-end mr-2">
            <span className="text-label">Validation Queue</span>
            <span className="text-[11px] font-medium text-text-primary uppercase tracking-tight">v2.4</span>
          </div>

          <div className="hidden md:block h-8 w-[1px] bg-border-medium mx-1 lg:mx-2" />

          <div className="hidden sm:flex items-center gap-2 px-2.5 lg:px-3 py-1.5 bg-bg-tertiary rounded border border-border min-w-0">
             <UserIcon size={12} className="text-text-secondary" />
             <span className="text-[11px] font-bold text-text-secondary truncate max-w-[22vw]">{user?.email}</span>
          </div>

          <ThemeToggle />
          
          <button onClick={logout} className="p-2 text-text-muted hover:text-error rounded transition-colors" title="Logout">
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {/* DASHBOARD SHELL */}
      <main className="layout-main flex flex-col overflow-hidden !px-2.5 !py-2.5 sm:!px-3 sm:!py-3 lg:!px-4 lg:!py-4">
        
        {/* TOP SUMMARY BAR */}
        <div className="mb-2">
          <div className="grid grid-cols-2 xl:grid-cols-5 gap-1.5 sm:gap-2">
            <div className="min-w-0">
              <StatCard compact label="Total" value={stats.total} icon={<FileText size={12} className="text-text-secondary" />} />
            </div>
            <div className="min-w-0">
              <StatCard compact label="Valid" value={stats.valid} icon={<CheckCircle size={12} className="text-success" />} />
            </div>
            <div className="min-w-0">
              <StatCard compact label="Needs Review" value={stats.review} icon={<AlertCircle size={12} className="text-warning" />} />
            </div>
            <div className="min-w-0">
              <StatCard compact label="Processing" value={stats.pending} icon={<Loader2 size={12} className={`text-text-secondary ${stats.pending > 0 ? 'animate-spin' : ''}`} />} />
            </div>
            {isDev && (
              <div className="min-w-0 col-span-2 xl:col-span-1">
                <StatCard compact label="Auto Rate" value={`${stats.automationRate}%`} icon={<Sparkles size={12} className="text-warning" />} />
              </div>
            )}
          </div>
        </div>

        {/* INTERACTION LAYER */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface border border-border rounded-lg shadow-sm">
          {activeView === 'invoices' && (
            <FilterBar 
              activeFilter={activeFilter} 
              onFilterChange={setActiveFilter} 
              counts={stats}
            />
          )}
          <div className="px-2 sm:px-3 py-1.5 bg-bg-secondary border-b border-border flex items-center justify-between shrink-0 gap-2 overflow-x-auto">
            <div className="flex items-center gap-1 p-0.5 bg-bg border border-border rounded min-w-max">
               {[
                 { id: 'invoices', label: 'Invoices' },
                 { id: 'pos', label: 'Purchase Orders' },
                 { id: 'sources', label: 'Connectors' },
                 { id: 'health', label: 'Health' }
               ].map((tab) => (
                 <button 
                  key={tab.id}
                  onClick={() => setActiveView(tab.id as any)}
                  className={`px-2.5 sm:px-3 py-1.5 text-label rounded transition-all whitespace-nowrap ${activeView === tab.id ? 'bg-text-primary text-bg shadow-sm' : 'text-text-secondary hover:text-text-primary hover:bg-surface-hover'}`}
                 >
                   {tab.label}
                 </button>
               ))}
            </div>
          </div>

          {activeView === 'invoices' && (
            <div className="px-2 sm:px-3 py-1.5 bg-bg-secondary border-b border-border shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => setUploadModalOpen(true)}
                  className="infra-btn-primary min-h-9 flex items-center gap-2 cursor-pointer shadow-sm text-label"
                >
                  <Upload size={14} />
                  <span>Upload Invoice</span>
                </button>
                <button
                  onClick={handleLoadDemo} 
                  disabled={uploading}
                  className="infra-btn-secondary min-h-9 flex items-center gap-2 cursor-pointer shadow-sm text-label"
                >
                  {uploading ? <Loader2 className="animate-spin" size={14} /> : <FileText size={14} />}
                  <span>Load Demo Data</span>
                </button>
                <button 
                  onClick={handleDeleteAll}
                  disabled={deleting}
                  className="infra-btn-secondary min-h-9 flex items-center gap-2 cursor-pointer shadow-sm text-label text-error/60 hover:text-error hover:bg-error/5"
                  title="Wipe all invoice data"
                >
                  {deleting ? <Loader2 className="animate-spin" size={14} /> : <Trash2 size={14} />}
                  <span>Clear All</span>
                </button>
              </div>
            </div>
          )}

          {/* MAIN GRID + PERSISTENT PANEL */}
          <div className="flex flex-1 min-h-0 overflow-hidden relative">
            {activeView === 'health' && (
              <div className="flex-1 overflow-auto bg-bg">
                <OperationalDashboard />
              </div>
            )}
            {activeView === 'invoices' && selectedIds.length > 0 && (
              <div className="absolute bottom-3 sm:bottom-6 left-2 right-2 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-30 flex flex-wrap sm:flex-nowrap items-center gap-3 px-3 sm:px-6 py-3 bg-surface border border-border-strong shadow-xl rounded animate-in fade-in duration-200">
                 <div className="flex items-center gap-2 pr-0 sm:pr-4 sm:border-r border-border">
                    <div className="w-5 h-5 bg-text-primary text-bg rounded flex items-center justify-center text-[10px] font-bold">
                      {selectedIds.length}
                    </div>
                    <span className="text-xs font-bold text-text-primary">Invoices Selected</span>
                 </div>
                 <button 
                  onClick={handleDeleteSelected}
                  disabled={deleting}
                  className="flex items-center gap-2 text-error hover:bg-error/5 px-3 py-1.5 rounded-md transition-colors text-xs font-bold disabled:opacity-50"
                 >
                   {deleting ? <Loader2 className="animate-spin" size={14} /> : <Trash2 size={14} />}
                   <span>Delete Selected</span>
                 </button>
                 <button 
                  onClick={() => setSelectedIds([])}
                  className="text-text-secondary hover:text-text-primary text-xs font-bold transition-colors"
                 >
                   Cancel
                 </button>
              </div>
            )}

            {activeView === 'invoices' ? (
              <InvoiceTable 
                 invoices={displayedInvoices} 
                 loading={loading} 
                 onSelectInvoice={setSelectedInvoice}
                 selectedInvoiceId={selectedInvoice?.id}
                 selectedIds={selectedIds}
                 onToggleSelect={handleToggleSelect}
              />
            ) : activeView === 'pos' ? (
              <POTable pos={pos} loading={poLoading} />
            ) : activeView === 'sources' ? (
              <div className="flex-1 p-3 sm:p-4 lg:p-8 overflow-auto bg-surface scrollbar-hide">
                <POSourceConfig />
              </div>
            ) : (
              <SystemHealth />
            )}

            {activeView === 'invoices' && selectedInvoice && (
              <ReviewPanel 
                 invoice={selectedInvoice} 
                 onClose={() => setSelectedInvoice(null)} 
                 onSave={handleManualReviewSave}
              />
            )}
          </div>
        </div>
      </main>
      {uploadModalOpen && activeView === 'invoices' && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-end sm:items-center justify-center p-2 sm:p-4">
          <div className="w-full max-w-2xl max-h-[92vh] bg-surface border border-border rounded-xl shadow-2xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-semibold text-text-primary">Upload Invoice</h3>
              <button
                onClick={() => setUploadModalOpen(false)}
                className="text-text-secondary hover:text-text-primary text-xs font-semibold"
              >
                Close
              </button>
            </div>
            <div className="p-3 sm:p-4 bg-bg-secondary overflow-auto">
              <FileDropzone onUploadSuccess={() => { fetchInvoices(); setUploadModalOpen(false); }} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

