import { AlertTriangle, CheckCircle, AlertCircle } from 'lucide-react';

export const ConfidenceBadge = ({ confidence, reason, state }: { confidence: number | null, reason?: string | null, state?: string }) => {
  if (state && state !== 'VALID') {
    let label = state;
    let color = "confidence-yellow";
    if (state === 'DEGRADED') label = "DEGRADED";
    if (state === 'SKIPPED') { label = "SKIPPED"; color = "confidence-red"; }
    
    return (
      <div className={`confidence-badge ${color}`} title={`System State: ${state}`}>
        <AlertTriangle size={14} />
        <span className="font-black text-[9px]">{label}</span>
      </div>
    );
  }

  if (confidence === null || confidence === undefined || !Number.isFinite(confidence)) return <span className="text-text-muted text-[10px]">N/A</span>;
  const conf = Math.max(0, Math.min(1, confidence));
  let className = "confidence-green";
  let icon = <CheckCircle size={14} />;
  
  if (conf < 0.7) {
    className = "confidence-red";
    icon = <AlertCircle size={14} />;
  } else if (conf < 0.9) {
    className = "confidence-yellow";
    icon = <AlertTriangle size={14} />;
  }

  const tooltip = (conf < 0.7 && reason) 
    ? `Low confidence due to: ${reason}` 
    : `Confidence Score: ${(conf * 100).toFixed(0)}%`;

  return (
    <div className={`confidence-badge ${className}`} title={tooltip}>
      {icon}
      <span>{(conf * 100).toFixed(0)}%</span>
    </div>
  );
};
