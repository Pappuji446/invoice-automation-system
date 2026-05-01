import { formatReason } from '../utils/formatters';

interface BadgeProps {
  type: 'status' | 'confidence';
  value: string | number;
}

export const Badge: React.FC<BadgeProps> = ({ type, value }) => {
  if (type === 'status') {
    const status = (value as string).toUpperCase();
    const styles: Record<string, string> = {
      VALID: "bg-green/10 text-green",
      ERROR: "bg-red/10 text-red",
      DUPLICATE: "bg-gray-500/10 text-gray-400"
    };

    return (
      <span className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-tight ${styles[status] || "bg-gray-500/10 text-gray-400"}`}>
        {status}
      </span>
    );
  }

  // Confidence logic
  const confidence = typeof value === 'string' ? parseFloat(value) : (value as number);
  const { text: reasonText, tooltip } = formatReason(typeof value === 'string' ? value : undefined);
  
  let colorClass = "text-red bg-red/10";
  let displayReason = reasonText || "Low confidence: requires review";

  if (confidence > 0.9) {
    colorClass = "text-green bg-green/10";
    displayReason = "High confidence";
  } else if (confidence > 0.70) {
    colorClass = "text-yellow bg-yellow/10";
    displayReason = "Moderate confidence";
  }

  return (
    <span 
      className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-help ${colorClass}`}
      title={tooltip || displayReason}
    >
      {Math.round(confidence * 100)}%
    </span>
  );
};
