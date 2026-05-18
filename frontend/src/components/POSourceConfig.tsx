import React, { useState, useEffect } from 'react';
import { Settings, Plus, Trash2, RefreshCw, Database, CheckCircle, Loader2, AlertCircle } from 'lucide-react';
import { getPOSources, createPOSource, deletePOSource, syncPOs } from '../api';

export const POSourceConfig: React.FC = () => {
  const [sources, setSources] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [newSource, setNewSource] = useState({ sourceType: 'csv', sourceUrl: '' });

  const fetchSources = async () => {
    setLoading(true);
    try {
      const res = await getPOSources();
      setSources(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSources();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createPOSource(newSource);
      setNewSource({ sourceType: 'csv', sourceUrl: '' });
      setShowAdd(false);
      fetchSources();
    } catch (err) {
      alert("Failed to add source");
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Delete this PO source?")) return;
    try {
      await deletePOSource(id);
      fetchSources();
    } catch (err) {
      alert("Failed to delete source");
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await syncPOs();
      alert(`Sync complete! ${res.data.syncedCount} POs processed.`);
      fetchSources();
    } catch (err) {
      alert("Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-top-4 duration-500">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-black uppercase tracking-tighter text-textPrimary flex items-center gap-2">
            <Settings size={14} />
            PO Connectors
          </h2>
          <p className="text-[10px] text-textSecondary uppercase tracking-widest mt-1">Configure automated ingestion from external systems</p>
        </div>
        <div className="flex items-center gap-2">
          <button 
            onClick={handleSync}
            disabled={syncing || sources.length === 0}
            className="flex items-center gap-2 px-3 py-1.5 bg-bg border border-border text-textPrimary rounded-md hover:bg-surface transition-colors text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
          >
            {syncing ? <Loader2 className="animate-spin" size={12} /> : <RefreshCw size={12} />}
            Sync Now
          </button>
          <button 
            onClick={() => setShowAdd(!showAdd)}
            className="flex items-center gap-2 px-3 py-1.5 bg-textPrimary text-surface rounded-md hover:opacity-90 transition-opacity text-[10px] font-black uppercase tracking-widest"
          >
            <Plus size={12} />
            Add Source
          </button>
        </div>
      </div>

      {showAdd && (
        <form onSubmit={handleAdd} className="p-4 bg-surface border border-border rounded-xl space-y-4 animate-in zoom-in-95 duration-200">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-textSecondary uppercase">Source Type</label>
              <select 
                value={newSource.sourceType}
                onChange={e => setNewSource({...newSource, sourceType: e.target.value})}
                className="w-full bg-bg border border-border rounded-md px-3 py-2 text-xs text-textPrimary outline-none focus:border-textSecondary"
              >
                <option value="csv">CSV (URL)</option>
                <option value="api">JSON API (URL)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-textSecondary uppercase">Source URL</label>
              <input 
                type="url"
                required
                placeholder="https://example.com/pos.csv"
                value={newSource.sourceUrl}
                onChange={e => setNewSource({...newSource, sourceUrl: e.target.value})}
                className="w-full bg-bg border border-border rounded-md px-3 py-2 text-xs text-textPrimary outline-none focus:border-textSecondary"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="px-3 py-1.5 text-[10px] font-bold text-textSecondary hover:text-textPrimary">Cancel</button>
            <button type="submit" className="px-4 py-1.5 bg-textPrimary text-surface rounded-md text-[10px] font-bold">Save Connector</button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-3">
        {loading ? (
          <div className="p-8 text-center"><Loader2 className="animate-spin mx-auto text-textSecondary" size={24} /></div>
        ) : sources.length === 0 ? (
          <div className="p-12 border-2 border-dashed border-border rounded-2xl text-center">
            <Database className="mx-auto text-textSecondary/20 mb-3" size={32} />
            <p className="text-xs font-bold text-textSecondary">No connectors configured yet.</p>
            <p className="text-[10px] text-textSecondary/50 uppercase tracking-widest mt-1">Add a source to automate your PO ingestion pipeline.</p>
          </div>
        ) : (
          sources.map(source => (
            <div key={source.id} className="flex items-center justify-between p-4 bg-surface border border-border rounded-xl hover:border-textSecondary transition-colors group">
              <div className="flex items-center gap-4">
                <div className={`p-2 rounded-lg ${source.sourceType === 'api' ? 'bg-blue-500/10 text-blue-500' : 'bg-green/10 text-green'}`}>
                  {source.sourceType === 'api' ? <Database size={18} /> : <FileText size={18} />}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-textPrimary uppercase tracking-tight">{source.sourceType} Connector</span>
                    {source.isHealthy ? (
                      <div className="flex items-center gap-1 text-[8px] font-bold text-green uppercase bg-green/10 px-1.5 py-0.5 rounded">
                        <CheckCircle size={8} /> Healthy
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 text-[8px] font-bold text-red uppercase bg-red/10 px-1.5 py-0.5 rounded">
                        <AlertCircle size={8} /> Error
                      </div>
                    )}
                  </div>
                  <p className="text-[10px] text-textSecondary font-mono truncate max-w-[300px] mt-0.5">{source.sourceUrl}</p>
                  {source.lastError && (
                    <p className="text-[9px] text-red/80 italic mt-1 max-w-[400px]">
                      Error: {source.lastError}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-6">
                <div className="text-right">
                  <p className="text-[9px] text-textSecondary uppercase font-bold tracking-tighter">Last Synced</p>
                  <p className="text-[10px] text-textPrimary font-bold">
                    {source.lastSyncedAt ? new Date(source.lastSyncedAt).toLocaleString() : 'Never'}
                  </p>
                </div>
                <button 
                  onClick={() => handleDelete(source.id)}
                  className="p-2 text-textSecondary hover:text-red transition-colors opacity-0 group-hover:opacity-100"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

const FileText: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg>
);
