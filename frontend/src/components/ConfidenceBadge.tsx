import { AlertTriangle, CheckCircle, AlertCircle } from 'lucide-react';

export const ConfidenceBadge = ({ confidence, reason }: { confidence: number | null, reason?: string | null }) => {
  if (confidence === null || confidence === undefined) return <span>---</span>;
  
  let className = "confidence-green";
  let icon = <CheckCircle size={14} />;
  
  if (confidence < 0.7) {
    className = "confidence-red";
    icon = <AlertCircle size={14} />;
  } else if (confidence < 0.9) {
    className = "confidence-yellow";
    icon = <AlertTriangle size={14} />;
  }

  const tooltip = (confidence < 0.7 && reason) 
    ? `Low confidence due to: ${reason}` 
    : `Confidence Score: ${(confidence * 100).toFixed(0)}%`;

  return (
    <div className={`confidence-badge ${className}`} title={tooltip}>
      {icon}
      <span>{(confidence * 100).toFixed(0)}%</span>
    </div>
  );
};
