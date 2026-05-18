import React, { useState, useEffect } from 'react';
import { Clock, Database, AlertTriangle, RefreshCw, Server, Zap, BarChart3 } from 'lucide-react';
import { getMetrics } from '../api';

export const SystemHealth: React.FC = () => {
  const [metrics, setMetrics] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchMetrics = async () => {
    try {
      const response = await getMetrics();
      if (response.data.success) {
        setMetrics(response.data.data);
        setError(null);
      }
    } catch (err: any) {
      console.error('Failed to fetch metrics:', err);
      setError(err.response?.data?.error || 'Failed to connect to infrastructure telemetry');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMetrics();
    const interval = setInterval(fetchMetrics, 30000); // Update every 30s
    return () => clearInterval(interval);
  }, []);

  if (loading && !metrics) {
    return (
      <div className="flex-1 flex items-center justify-center bg-bg">
        <RefreshCw className="animate-spin text-text-muted" size={24} />
      </div>
    );
  }

  if (error && !metrics) {
    return (
      <div className="flex-1 flex items-center justify-center bg-bg p-6">
        <div className="infra-card p-8 max-w-md text-center space-y-4">
          <AlertTriangle className="mx-auto text-red" size={32} />
          <h2 className="text-sm font-black text-text-primary uppercase tracking-tight">Telemetry Synchronized Failure</h2>
          <p className="text-[10px] font-bold text-text-muted uppercase leading-relaxed">{error}</p>
          <button 
            onClick={fetchMetrics}
            className="infra-btn-secondary px-6 py-2 text-[9px] uppercase font-black"
          >
            Re-establish Connection
          </button>
        </div>
      </div>
    );
  }

  const { invoices, poSync, system } = metrics;
  const totalInvoices = Object.values(invoices.distribution).reduce((a: any, b: any) => a + b, 0) as number;
  const successRate = totalInvoices > 0 ? ((invoices.distribution.VALID || 0) / totalInvoices * 100).toFixed(1) : '0.0';

  return (
    <div className="flex-1 overflow-auto bg-bg p-6 scrollbar-hide">
      <div className="max-w-7xl mx-auto space-y-8">
        <header className="flex items-center justify-between">
          <div>
            <span className="text-[10px] font-black text-text-muted uppercase tracking-[0.2em] mb-1 block">Operational Telemetry</span>
            <h1 className="text-xl font-black text-text-primary uppercase tracking-tight flex items-center gap-3">
              Valeron Platform Status
            </h1>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 bg-bg border border-border rounded text-[10px] font-bold text-text-muted uppercase">
            <div className="w-1.5 h-1.5 bg-green rounded-full animate-pulse" />
            Active Session
          </div>
        </header>

        {/* Global Performance Grid */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[
            { label: 'Automation Velocity', value: `${successRate}%`, icon: <Zap size={14} />, detail: 'Registry accuracy' },
            { label: 'Latency (Avg)', value: `${(invoices.avgProcessingTimeMs / 1000).toFixed(1)}s`, icon: <Clock size={14} />, detail: 'Extraction duration' },
            { label: 'Infrastructure Uptime', value: `${Math.floor(system.uptimeSeconds / 3600)}h ${Math.floor((system.uptimeSeconds % 3600) / 60)}m`, icon: <Server size={14} />, detail: 'Worker availability' },
            { label: 'Total Throughput', value: totalInvoices, icon: <Database size={14} />, detail: 'Lifetime volume' }
          ].map((stat, i) => (
            <div key={i} className="infra-card p-5 space-y-3">
              <div className="flex items-center justify-between text-text-muted">
                <span className="text-[9px] font-black uppercase tracking-widest">{stat.label}</span>
                {stat.icon}
              </div>
              <div>
                <div className="text-2xl font-black text-text-primary tracking-tighter">{stat.value}</div>
                <div className="text-[8px] font-bold text-text-muted uppercase mt-1">{stat.detail}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Pipeline State Distribution */}
          <div className="lg:col-span-2 infra-card overflow-hidden">
            <div className="px-5 py-4 border-b border-border bg-bg/50 flex items-center justify-between">
              <h2 className="text-[10px] font-black text-text-muted uppercase tracking-widest flex items-center gap-2">
                <BarChart3 size={12} />
                Pipeline State Distribution
              </h2>
            </div>
            <div className="p-6 space-y-6">
              {['VALID', 'REVIEW', 'PROCESSING', 'PENDING'].map(status => (
                <div key={status} className="space-y-2">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-tight">
                    <span className="text-text-secondary">{status}</span>
                    <span className="text-text-primary">{invoices.distribution[status] || 0} Records</span>
                  </div>
                  <div className="h-1.5 bg-border rounded-full overflow-hidden">
                    <div 
                      className={`h-full transition-all duration-500 ${status === 'VALID' ? 'bg-green' : status === 'REVIEW' ? 'bg-yellow' : 'bg-blue'}`}
                      style={{ width: `${totalInvoices > 0 ? (invoices.distribution[status] || 0) / totalInvoices * 100 : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Connector Integrity */}
          <div className="infra-card overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-border bg-bg/50">
              <h2 className="text-[10px] font-black text-text-muted uppercase tracking-widest flex items-center gap-2">
                <RefreshCw size={12} />
                Connector Integrity
              </h2>
            </div>
            <div className="p-6 flex-1 flex flex-col justify-between">
              <div className="space-y-6">
                <div>
                  <div className="text-3xl font-black text-text-primary tracking-tighter">{poSync.totalPOs}</div>
                  <div className="text-[9px] font-black text-text-muted uppercase tracking-[0.15em] mt-1">Registry References Cached</div>
                </div>

                <div className="grid grid-cols-2 gap-4 pt-4 border-t border-border">
                  <div>
                    <div className="text-lg font-black text-green">{poSync.healthyConnectors}</div>
                    <div className="text-[8px] font-black text-text-muted uppercase">Operational</div>
                  </div>
                  <div>
                    <div className="text-lg font-black text-red">{poSync.failingConnectors}</div>
                    <div className="text-[8px] font-black text-text-muted uppercase">Critical Errors</div>
                  </div>
                </div>
              </div>

              {poSync.failingConnectors > 0 && (
                <div className="mt-6 p-4 bg-red/5 border border-red/20 border-dashed rounded flex items-start gap-3">
                  <AlertTriangle className="text-red shrink-0" size={14} />
                  <p className="text-[10px] font-bold text-red uppercase leading-relaxed tracking-tight">
                    Sync Warning: {poSync.failingConnectors} critical infrastructure failure(s) detected in connector registry.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        <footer className="pt-6 border-t border-border flex items-center justify-between">
          <div className="flex items-center gap-4">
             <span className="text-[9px] font-black text-text-muted uppercase tracking-widest">Instance Core v2.4.1</span>
             <div className="w-1 h-1 bg-border rounded-full" />
             <span className="text-[9px] font-bold text-text-muted uppercase">Kernel 5.14.0-VALERON</span>
          </div>
          <span className="text-[9px] font-bold text-text-muted uppercase tracking-tighter">
            Last Telemetry Heartbeat: {new Date(system.timestamp).toLocaleTimeString()}
          </span>
        </footer>
      </div>
    </div>
  );
};
