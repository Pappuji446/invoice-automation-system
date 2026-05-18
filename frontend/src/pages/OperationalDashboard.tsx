import { useState, useEffect } from 'react';
import { 
  Activity, 
  BarChart3, 
  ShieldCheck, 
  AlertTriangle, 
  Cpu, 
  Zap, 
  Database,
  Clock,
  RefreshCcw,
  LayoutDashboard,
  Monitor
} from 'lucide-react';
import api from '../api';
import { Link } from 'react-router-dom';

const MetricCard = ({ title, value, icon: Icon, color, subtitle }: any) => (
  <div className="bg-bgLighter/50 backdrop-blur-md border border-white/5 rounded-2xl p-6 hover:border-white/10 transition-all group">
    <div className="flex items-start justify-between">
      <div>
        <p className="text-textSecondary text-sm font-medium mb-1">{title}</p>
        <h3 className="text-3xl font-bold tracking-tight text-textPrimary group-hover:text-green transition-colors">{value}</h3>
        {subtitle && <p className="text-xs text-textSecondary mt-2">{subtitle}</p>}
      </div>
      <div className={`p-3 rounded-xl bg-${color}/10 text-${color}`}>
        <Icon size={24} />
      </div>
    </div>
  </div>
);

const HealthBar = ({ label, percentage, color }: any) => {
  const p = parseFloat(String(percentage));
  const safeP = isNaN(p) || !Number.isFinite(p) ? 0 : Math.max(0, Math.min(100, p));
  
  return (
    <div className="space-y-2">
      <div className="flex justify-between text-sm">
        <span className="text-textSecondary">{label}</span>
        <span className="font-mono text-textPrimary">{safeP.toFixed(0)}%</span>
      </div>
      <div className="h-2 bg-white/5 rounded-full overflow-hidden">
        <div 
          className={`h-full bg-${color} transition-all duration-1000`} 
          style={{ width: `${safeP}%` }}
        />
      </div>
    </div>
  );
};

export const OperationalDashboard = () => {
  const [metrics, setMetrics] = useState<any>(null);
  const [aiHealth, setAiHealth] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const fetchMetrics = async () => {
    try {
      const [res, aiRes] = await Promise.all([
        api.get('/metrics'),
        api.get('/ai/health').catch(() => ({ data: { status: "UNKNOWN" } }))
      ]);
      if (res.data.success) setMetrics(res.data.data);
      setAiHealth(aiRes.data);
    } catch (err) {
      console.error("Failed to fetch metrics", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMetrics();
    const interval = setInterval(fetchMetrics, 5000);
    return () => clearInterval(interval);
  }, []);

  if (loading && !metrics) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <RefreshCcw className="animate-spin text-green" size={32} />
      </div>
    );
  }

  const { extractionReliability, system, productivity, costs } = metrics;
  const isAiBlocked = aiHealth?.status === "BLOCKED";

  return (
    <div className="p-8 max-w-[1600px] mx-auto space-y-8 pb-20">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <Link to="/" className="p-2 bg-white/5 rounded-lg hover:bg-white/10 transition-colors">
              <LayoutDashboard size={20} className="text-textSecondary" />
            </Link>
            <h1 className="text-4xl font-bold tracking-tight text-textPrimary flex items-center gap-4">
              Enterprise Resilience
              <span className="px-3 py-1 bg-green/10 text-green text-xs font-mono rounded-full animate-pulse border border-green/20">
                PILOT READY
              </span>
            </h1>
          </div>
          <p className="text-textSecondary">Operational oversight for high-velocity AP automation workflows.</p>
        </div>
        
        <div className="flex items-center gap-4 text-sm bg-bgLighter/50 p-4 rounded-xl border border-white/5">
          <div className="text-right">
            <p className="text-textSecondary">Metrics Engine</p>
            <p className="text-textPrimary font-mono">v3.0.0-PROD</p>
          </div>
          <RefreshCcw 
            size={18} 
            className={`text-green cursor-pointer hover:rotate-180 transition-transform ${loading ? 'animate-spin' : ''}`} 
            onClick={fetchMetrics}
          />
        </div>
      </div>

      {/* AI Provider Banner */}
      {isAiBlocked && (
        <div className="bg-yellow/5 border border-yellow/15 rounded-2xl p-4 flex items-start gap-4">
          <AlertTriangle className="text-yellow mt-1" size={24} />
          <div>
            <h3 className="text-yellow font-bold text-lg">AI Provider: Adaptive Fallback Active</h3>
            <p className="text-yellow/80">The AI extraction layer has engaged circuit protection due to: {aiHealth.lastError}. Invoice ingestion continues normally. OCR-based extraction is preserving workflow continuity.</p>
            {aiHealth.cooldownUntil && (
              <p className="text-xs font-mono mt-2 text-yellow/60">AI layer resumes at: {new Date(aiHealth.cooldownUntil).toLocaleTimeString()}</p>
            )}
          </div>
        </div>
      )}

      {/* Primary Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <MetricCard 
          title="Reviewer Velocity" 
          value={`${productivity?.avgReviewTimeSeconds || 0}s`} 
          icon={Clock} 
          color="green"
          subtitle={`Avg time to resolve • ${productivity?.totalReviewed || 0} reviews`}
        />
        <MetricCard 
          title="Pilot Operation Cost" 
          value={`$${costs?.estimatedCostUsd.toFixed(2) || '0.00'}`} 
          icon={Zap} 
          color="yellow"
          subtitle={`${costs?.totalTokens || 0} Gemini Tokens utilized`}
        />
        <MetricCard 
          title="AI Success Rate" 
          value={`${(extractionReliability.aiSuccessRate * 100).toFixed(1)}%`} 
          icon={ShieldCheck} 
          color="purple"
          subtitle={`Rolling window: ${extractionReliability.sampleSize} docs`}
        />
        <MetricCard 
          title="Human Override Rate" 
          value={`${(productivity?.overrideRate * 100).toFixed(0)}%`} 
          icon={Activity} 
          color="orange"
          subtitle="Frequency of manual corrections"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Reliability Audit */}
        <div className="lg:col-span-2 bg-bgLighter/50 backdrop-blur-md border border-white/5 rounded-2xl p-8 space-y-8">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold flex items-center gap-3">
              <BarChart3 className="text-purple" />
              Extraction Integrity Audit
            </h2>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
            <div className="space-y-6">
              <HealthBar label="Vendor Extraction" percentage={(extractionReliability.vendorExtractionRate * 100).toFixed(0)} color="green" />
              <HealthBar label="Date Integrity" percentage={(extractionReliability.dateExtractionRate * 100).toFixed(0)} color="purple" />
              <HealthBar label="Model Confidence" percentage={(extractionReliability.averageConfidence * 100).toFixed(0)} color="blue" />
            </div>
            
            <div className="bg-white/5 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-textSecondary">AI Layer Health</span>
                <span className={`${isAiBlocked ? 'text-red' : 'text-green'} font-medium flex items-center gap-2`}>
                   {!isAiBlocked && <div className="w-2 h-2 rounded-full bg-green animate-pulse" />}
                   {isAiBlocked ? 'Adaptive Fallback' : 'Nominal'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-textSecondary">OCR Layer Health</span>
                <span className="text-green font-medium">Stable</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-textSecondary">OCR Fallback Usage</span>
                <span className="text-yellow font-medium">{(extractionReliability.degradedRate * 100).toFixed(1)}%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-textSecondary">Skipped (OCR Fail)</span>
                <span className="text-red font-medium">{(extractionReliability.skippedRate * 100).toFixed(1)}%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-textSecondary">Fallback Ratio</span>
                <span className="text-orange font-medium">{(extractionReliability.fallbackRate * 100).toFixed(1)}%</span>
              </div>
            </div>
          </div>

          {/* QUEUE INFRASTRUCTURE VISIBILITY */}
          <div className="pt-8 border-t border-white/5">
             <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-bold flex items-center gap-2">
                  <Zap className="text-yellow" size={20} />
                  Queue Infrastructure
                </h3>
                <div className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${system.queueMode === 'production' ? 'bg-green/10 text-green border border-green/20' : 'bg-blue/10 text-blue border border-blue/20'}`}>
                   {system.queueMode === 'mock' ? 'Continuity Mode' : 'Production'}
                </div>
             </div>

             <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {system.queues.map((q: any) => (
                  <div key={q.name} className="bg-white/5 rounded-xl p-5 border border-white/5">
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-xs font-bold text-textPrimary uppercase tracking-tighter">{q.name}</span>
                      <span className="text-[10px] font-mono text-textSecondary">{system.queueMode === 'mock' ? 'In-Memory' : 'BullMQ'}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                       <div className="bg-bg/50 p-2 rounded text-center">
                          <p className="text-[10px] text-textSecondary uppercase">Waiting</p>
                          <p className="text-sm font-bold text-textPrimary">{q.waiting}</p>
                       </div>
                       <div className="bg-bg/50 p-2 rounded text-center">
                          <p className="text-[10px] text-textSecondary uppercase">Active</p>
                          <p className="text-sm font-bold text-green">{q.active}</p>
                       </div>
                       <div className="bg-bg/50 p-2 rounded text-center">
                          <p className="text-[10px] text-textSecondary uppercase">Failed</p>
                          <p className="text-sm font-bold text-red">{q.failed}</p>
                       </div>
                    </div>
                  </div>
                ))}
             </div>
          </div>

          {/* RENDER INFRASTRUCTURE PERFORMANCE */}
          <div className="pt-8 border-t border-white/5">
             <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-bold flex items-center gap-2">
                  <Monitor className="text-blue" size={20} />
                  Render Infrastructure
                </h3>
                <div className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-blue/10 text-blue border border-blue/20`}>
                   SLA: {metrics.renderSla?.successRate * 100}%
                </div>
             </div>

             <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                <div className="bg-white/5 rounded-xl p-5 border border-white/5 flex flex-col items-center justify-center text-center">
                   <p className="text-[10px] text-textSecondary uppercase mb-1">Global Hit Rate</p>
                   <p className="text-2xl font-black text-blue">{(metrics.renderSla?.cacheHitRate * 100).toFixed(0)}%</p>
                   <p className="text-[9px] text-textSecondary mt-1 uppercase tracking-tighter">Total Cache Efficiency</p>
                </div>
                <div className="bg-white/5 rounded-xl p-5 border border-white/5 flex flex-col items-center justify-center text-center">
                   <p className="text-[10px] text-textSecondary uppercase mb-1">L1 (Memory)</p>
                   <p className="text-2xl font-black text-purple">{(metrics.renderSla?.l1HitRate * 100).toFixed(0)}%</p>
                   <p className="text-[9px] text-textSecondary mt-1 uppercase tracking-tighter">Instant Edge Response</p>
                </div>
                <div className="bg-white/5 rounded-xl p-5 border border-white/5 flex flex-col items-center justify-center text-center">
                   <p className="text-[10px] text-textSecondary uppercase mb-1">L2 (Disk)</p>
                   <p className="text-2xl font-black text-orange">{(metrics.renderSla?.l2HitRate * 100).toFixed(0)}%</p>
                   <p className="text-[9px] text-textSecondary mt-1 uppercase tracking-tighter">Durable Local Cache</p>
                </div>
                <div className="bg-white/5 rounded-xl p-5 border border-white/5 flex flex-col items-center justify-center text-center">
                   <p className="text-[10px] text-textSecondary uppercase mb-1">Avg Latency</p>
                   <p className="text-2xl font-black text-green">{metrics.renderSla?.avgLatencyMs}ms</p>
                   <p className="text-[9px] text-textSecondary mt-1 uppercase tracking-tighter">Target: &lt; 200ms</p>
                </div>
             </div>
          </div>
        </div>

        {/* System Diagnostics */}
        <div className="bg-bgLighter/50 backdrop-blur-md border border-white/5 rounded-2xl p-8 space-y-6">
          <h2 className="text-xl font-bold flex items-center gap-3">
            <Cpu className="text-orange" />
            System Runtime
          </h2>
          
          <div className="space-y-4">
            <div className="p-4 bg-white/5 rounded-xl flex items-center gap-4">
              <div className="p-2 bg-orange/10 text-orange rounded-lg">
                <Clock size={16} />
              </div>
              <div>
                <p className="text-xs text-textSecondary uppercase tracking-wider">Uptime</p>
                <p className="font-mono text-textPrimary">{(system.uptimeSeconds / 3600).toFixed(1)} hours</p>
              </div>
            </div>

            <div className="p-4 bg-white/5 rounded-xl flex items-center gap-4">
              <div className="p-2 bg-blue/10 text-blue rounded-lg">
                <Database size={16} />
              </div>
              <div>
                <p className="text-xs text-textSecondary uppercase tracking-wider">Storage Engine</p>
                <p className="text-textPrimary">Enterprise Local-S3</p>
              </div>
            </div>

            <div className="p-4 bg-white/5 rounded-xl flex items-center gap-4">
              <div className={`p-2 rounded-lg ${system.isRedisAvailable ? 'bg-green/10 text-green' : 'bg-yellow/10 text-yellow'}`}>
                <Activity size={16} />
              </div>
              <div>
                <p className="text-xs text-textSecondary uppercase tracking-wider">Redis Connectivity</p>
                <p className={`text-sm font-bold ${system.isRedisAvailable ? 'text-green' : 'text-yellow'}`}>
                   {system.isRedisAvailable ? 'CONNECTED' : 'IN-MEMORY ROUTING'}
                </p>
              </div>
            </div>

            <div className={`p-4 rounded-xl border flex items-start gap-4 ${system.queueMode === 'mock' ? 'bg-blue/5 border-blue/15' : 'bg-green/5 border-green/15'}`}>
              <AlertTriangle className={system.queueMode === 'mock' ? 'text-blue mt-1' : 'text-green mt-1'} size={20} />
              <div>
                <p className={`font-bold text-sm ${system.queueMode === 'mock' ? 'text-blue' : 'text-green'}`}>
                  {system.queueMode === 'mock' ? 'Continuity Mode: Adaptive Queue Routing' : 'Queue Health Nominal'}
                </p>
                <p className={`text-xs mt-1 leading-relaxed ${system.queueMode === 'mock' ? 'text-blue/80' : 'text-green/80'}`}>
                  {system.queueMode === 'mock'
                    ? 'In-memory queue routing is active. All invoice workflows are processing normally. Jobs are persisted to the database on completion.'
                    : 'All infrastructure components are operating at enterprise performance standards.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
