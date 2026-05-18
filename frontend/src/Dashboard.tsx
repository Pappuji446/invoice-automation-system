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
import { getInvoices, uploadInvoice, updateInvoiceData, approveInvoice, deleteInvoicesBulk, deleteInvoicesSelective, getPOs, loadDemoDataset, getMetrics } from './api';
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

  const handleToggleSelectAll = () => {
    if (selectedIds.length === displayedInvoices.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(displayedInvoices.map(i => i.id));
    }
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

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    setUploading(true);
    const formData = new FormData();
    formData.append('file', e.target.files[0]);
    try {
      await uploadInvoice(formData);
      fetchInvoices();
    } catch (err: any) {
      alert(err.response?.data?.error || "Upload failed");
    } finally {
      setUploading(false);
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
    <div className="layout-dashboard bg-bg text-text-primary">
      {/* CONTINUITY MODE NOTICE */}
      {isDegraded && (
        <div className="bg-blue/5 border-b border-blue/10 px-6 py-2 flex items-center justify-between shrink-0">
           <div className="flex items-center gap-3">
             <AlertCircle size={14} className="text-blue" />
             <span className="text-label text-blue">
               Continuity Mode Active: Workflow processing preserved via adaptive routing
             </span>
           </div>
           <span className="text-[9px] font-bold text-blue/60 uppercase">
             In-Memory Queue Active · All Workflows Operational
           </span>
        </div>
      )}

      {/* GLOBAL HEADER */}
      <header className="layout-header flex items-center justify-between px-6">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-3">
             <img 
               src={isDark ? "/valeron_logo_dark.png" : "/valeron_logo_light.png"} 
               className="h-6" 
               alt="Valeron Logo" 
             />
             <div className="h-4 w-[1px] bg-border-medium mx-2" />
             <div className={`flex items-center gap-2 px-2 py-0.5 rounded-full border ${isDegraded ? 'bg-orange/10 border-orange/20' : 'bg-success/10 border-success/20'}`}>
                <div className={`w-1.5 h-1.5 rounded-full animate-pulse ${isDegraded ? 'bg-orange' : 'bg-success'}`} />
                <span className={`text-[10px] font-black uppercase tracking-tighter ${isDegraded ? 'text-orange' : 'text-success'}`}>
                  {isDegraded ? 'Continuity Mode' : 'All Systems Operational'}
                </span>
             </div>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex flex-col items-end mr-4">
            <span className="text-label">Global Registry</span>
            <span className="text-[11px] font-black text-text-primary uppercase tracking-tight">Standard Instance v2.4</span>
          </div>

          <div className="h-8 w-[1px] bg-border-medium mx-2" />

          <div className="flex items-center gap-3 px-3 py-1.5 bg-bg-tertiary rounded border border-border">
             <UserIcon size={12} className="text-text-secondary" />
             <span className="text-[11px] font-bold text-text-secondary">{user?.email}</span>
          </div>

          <ThemeToggle />
          
          <button onClick={logout} className="p-2 text-text-muted hover:text-error rounded transition-colors" title="Logout">
            <LogOut size={16} />
          </button>
        </div>
      </header>

      <div className="px-6 py-3 bg-bg-secondary border-b border-border flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1 p-0.5 bg-bg border border-border rounded">
           {[
             { id: 'invoices', label: 'Invoices' },
             { id: 'pos', label: 'Purchase Orders' },
             { id: 'sources', label: 'Connectors' },
             { id: 'health', label: 'Health' }
           ].map((tab) => (
             <button 
              key={tab.id}
              onClick={() => setActiveView(tab.id as any)}
              className={`px-4 py-1.5 text-label rounded transition-all ${activeView === tab.id ? 'bg-text-primary text-bg shadow-sm' : 'text-text-secondary hover:text-text-primary hover:bg-surface-hover'}`}
             >
               {tab.label}
             </button>
           ))}
        </div>

        <div className="flex items-center gap-4">
          {activeView === 'invoices' && (
            <div className="flex items-center gap-2">
              <button 
                onClick={handleDeleteAll}
                disabled={deleting}
                className="infra-btn-secondary flex items-center gap-2 cursor-pointer shadow-sm text-label text-error/60 hover:text-error hover:bg-error/5"
                title="Wipe all invoice data"
              >
                {deleting ? <Loader2 className="animate-spin" size={14} /> : <Trash2 size={14} />}
                <span>Purge System</span>
              </button>
              <button 
                onClick={handleLoadDemo} 
                disabled={uploading}
                className="infra-btn-secondary flex items-center gap-2 cursor-pointer shadow-sm text-label"
              >
                {uploading ? <Loader2 className="animate-spin" size={14} /> : <FileText size={14} />}
                <span>Load Demo Data</span>
              </button>
              <label className="infra-btn-primary flex items-center gap-2 cursor-pointer shadow-sm text-label">
                {uploading ? <Loader2 className="animate-spin" size={14} /> : <Upload size={14} />}
                <span>Deploy Invoice</span>
                <input type="file" onChange={handleFileUpload} accept=".pdf,.jpeg,.png,.docx" disabled={uploading} hidden />
              </label>
            </div>
          )}
        </div>
      </div>

      {activeView === 'invoices' && (
        <div className="px-6 pt-4 bg-bg-secondary border-b border-border">
           <FileDropzone onUploadSuccess={fetchInvoices} />
        </div>
      )}

      {/* DASHBOARD SHELL */}
      <main className="layout-main flex flex-col overflow-hidden">
        
        {/* TOP SUMMARY BAR */}
        <div className="grid-stack grid-2 lg:grid-5 mb-6">
          <StatCard label="Total Accounted" value={stats.total} icon={<FileText size={16} className="text-text-secondary" />} />
          <StatCard label="Valid & Ready" value={stats.valid} icon={<CheckCircle size={16} className="text-success" />} />
          <StatCard label="Review Required" value={stats.review} icon={<AlertCircle size={16} className="text-warning" />} />
          <StatCard label="Automation Rate" value={`${stats.automationRate}%`} icon={<Sparkles size={16} className="text-warning" />} />
          <StatCard label="In Queue" value={stats.pending} icon={<Loader2 size={16} className={`text-text-secondary ${stats.pending > 0 ? 'animate-spin' : ''}`} />} />
        </div>

        {/* INTERACTION LAYER */}
        <div className="flex-1 flex flex-col overflow-hidden bg-surface border border-border rounded-lg shadow-sm">
          {activeView === 'health' && (
            <div className="flex-1 overflow-auto bg-bg">
              <OperationalDashboard />
            </div>
          )}
          {activeView === 'invoices' && (
            <FilterBar 
              activeFilter={activeFilter} 
              onFilterChange={setActiveFilter} 
              counts={stats}
            />
          )}

          {/* MAIN GRID + PERSISTENT PANEL */}
          <div className="flex flex-1 overflow-hidden relative">
            {activeView === 'invoices' && selectedIds.length > 0 && (
              <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-4 px-6 py-3 bg-surface border border-border-strong shadow-xl rounded-full animate-in fade-in slide-in-from-bottom-4 duration-300">
                 <div className="flex items-center gap-2 pr-4 border-r border-border">
                    <div className="w-5 h-5 bg-text-primary text-bg rounded-full flex items-center justify-center text-[10px] font-bold">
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
                 onToggleSelectAll={handleToggleSelectAll}
              />
            ) : activeView === 'pos' ? (
              <POTable pos={pos} loading={poLoading} />
            ) : activeView === 'sources' ? (
              <div className="flex-1 p-8 overflow-auto bg-surface scrollbar-hide">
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
    </div>
  );
}
