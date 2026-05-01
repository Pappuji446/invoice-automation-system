import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { 
  FileText, 
  Upload, 
  CheckCircle, 
  AlertCircle, 
  Loader2, 
  Sparkles, 
  LogOut, 
  User as UserIcon 
} from 'lucide-react';
import { getInvoices, uploadInvoice, updateInvoiceData, loadDemoDataset } from './api';
import { useAuth } from './context/AuthContext';
import { InvoiceTable } from './components/InvoiceTable';
import { ReviewPanel } from './components/ReviewPanel';
import { StatCard } from './components/StatCard';
import { FilterBar } from './components/FilterBar';
import { ThemeToggle } from './components/ThemeToggle';

export default function Dashboard() {
  const { user, logout } = useAuth();
  
  // Data State
  const [invoices, setInvoices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  
  // Interaction State
  const [selectedInvoice, setSelectedInvoice] = useState<any | null>(null);
  const [activeFilter, setActiveFilter] = useState('all');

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

  useEffect(() => {
    fetchInvoices();
    const interval = setInterval(() => {
      if (invoices.some(inv => inv.status === 'PENDING' || inv.status === 'PROCESSING')) {
        fetchInvoices();
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [invoices, fetchInvoices]);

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
    setDemoLoading(true);
    try {
      await loadDemoDataset();
      fetchInvoices();
    } catch (err: any) {
      alert(err.response?.data?.error || "Failed to load demo dataset");
    } finally {
      setDemoLoading(false);
    }
  };

  const handleManualReviewSave = async (id: string, payload: any) => {
    try {
      await updateInvoiceData(id, payload);
      fetchInvoices();
      setSelectedInvoice(null);
    } catch (err) {
      alert("Failed to update invoice.");
    }
  };

  // Memoized Statistics
  const stats = useMemo(() => {
    const total = invoices.length;
    const valid = invoices.filter(i => i.status === 'VALID').length;
    const review = invoices.filter(i => i.needsReview).length;
    const pending = invoices.filter(i => i.status === 'PENDING' || i.status === 'PROCESSING').length;
    const errors = invoices.filter(i => i.status === 'ERROR' || i.status === 'DUPLICATE').length;
    const automationRate = total > 0 ? ((valid / total) * 100).toFixed(1) : '0.0';

    return { total, valid, review, pending, errors, automationRate };
  }, [invoices]);

  // Memoized Filtering
  const displayedInvoices = useMemo(() => {
    switch (activeFilter) {
      case 'review': return invoices.filter(i => i.needsReview);
      case 'errors': return invoices.filter(i => i.status === 'ERROR' || i.status === 'DUPLICATE');
      case 'valid': return invoices.filter(i => i.status === 'VALID');
      default: return invoices;
    }
  }, [invoices, activeFilter]);

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-bg">
      {/* GLOBAL HEADER */}
      <header className="flex items-center justify-between px-6 py-4 border-b border-border bg-surface shrink-0">
        <div className="flex items-center gap-8">
          <div>
            <h1 className="text-sm font-black uppercase tracking-tighter text-textPrimary flex items-center gap-2">
              <div className="bg-textPrimary text-surface p-1 rounded">INV</div>
              Automate SaaS
            </h1>
          </div>
          
          <div className="flex items-center gap-2 px-3 py-1.5 bg-bg/50 rounded-full border border-border">
             <UserIcon size={14} className="text-textSecondary" />
             <span className="text-xs font-bold text-textSecondary">{user?.email}</span>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <ThemeToggle />
          
          <button 
            onClick={handleLoadDemo}
            disabled={demoLoading}
            className="flex items-center gap-2 px-4 py-2 bg-bg border border-border text-textPrimary rounded-md hover:bg-surface transition-colors text-xs font-bold disabled:opacity-50"
          >
            {demoLoading ? <Loader2 className="animate-spin text-yellow" size={14} /> : <Sparkles size={14} className="text-yellow" />}
            <span>Load Demo Dataset</span>
          </button>

          <label className="flex items-center gap-2 px-4 py-2 bg-textPrimary text-surface rounded-md cursor-pointer hover:opacity-90 transition-opacity text-xs font-bold shadow-sm">
            {uploading ? <Loader2 className="animate-spin" size={14} /> : <Upload size={14} />}
            <span>Upload Invoice</span>
            <input type="file" onChange={handleFileUpload} accept=".pdf,.jpeg,.png,.docx" disabled={uploading} hidden />
          </label>

          <button onClick={logout} className="p-2 text-red hover:bg-red/5 rounded-md transition-colors" title="Logout">
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {/* DASHBOARD SHELL */}
      <div className="flex flex-1 flex-col overflow-hidden">
        
        {/* TOP SUMMARY BAR */}
        <div className="p-4 grid grid-cols-2 md:grid-cols-5 gap-4 bg-bg/50 border-b border-border shrink-0">
          <StatCard label="Total Accounted" value={stats.total} icon={<FileText size={16} className="text-textSecondary" />} />
          <StatCard label="Valid & Ready" value={stats.valid} icon={<CheckCircle size={16} className="text-green" />} />
          <StatCard label="Review Required" value={stats.review} icon={<AlertCircle size={16} className="text-yellow" />} />
          <StatCard label="Automation Rate" value={`${stats.automationRate}%`} icon={<Sparkles size={16} className="text-yellow" />} />
          <StatCard label="In Queue" value={stats.pending} icon={<Loader2 size={16} className={`text-textSecondary ${stats.pending > 0 ? 'animate-spin' : ''}`} />} />
        </div>

        {/* INTERACTION LAYER */}
        <FilterBar 
          activeFilter={activeFilter} 
          onFilterChange={setActiveFilter} 
          counts={{
            all: stats.total,
            review: stats.review,
            errors: stats.errors,
            valid: stats.valid
          }}
        />

        {/* MAIN GRID + PERSISTENT PANEL */}
        <div className="flex flex-1 overflow-hidden relative">
          <InvoiceTable 
             invoices={displayedInvoices} 
             loading={loading} 
             onSelectInvoice={setSelectedInvoice}
             selectedInvoiceId={selectedInvoice?.id}
          />

          {selectedInvoice && (
            <ReviewPanel 
               invoice={selectedInvoice} 
               onClose={() => setSelectedInvoice(null)} 
               onSave={handleManualReviewSave}
            />
          )}
        </div>
      </div>
    </div>
  );
}
