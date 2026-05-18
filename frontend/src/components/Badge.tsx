import React from 'react';

interface BadgeProps {
  type: 'status' | 'confidence';
  value: string | number;
}

export const Badge: React.FC<BadgeProps> = ({ type, value }) => {
  if (type === 'status') {
    const status = (value as string).toUpperCase();
    
    let style = "bg-surface text-text-muted border-border";
    if (status === 'VALID') style = "status-badge status-valid";
    else if (status === 'REVIEW') style = "status-badge status-review";
    else if (status === 'ERROR') style = "status-badge status-error";
    else if (status === 'DUPLICATE') style = "status-badge border-border text-text-muted";
    else if (status === 'PENDING' || status === 'PROCESSING') style = "status-badge status-pending";

    return (
      <span className={`status-badge ${style}`}>
        {status}
      </span>
    );
  }

  // Confidence logic (restrained fallback if needed, but Table uses a bar now)
  const confidence = typeof value === 'number' ? value : 0.5;
  let style = "status-badge status-error";
  if (confidence >= 0.85) style = "status-badge status-valid";
  else if (confidence >= 0.70) style = "status-badge status-review";

  return (
    <span className={`status-badge ${style}`}>
      {Math.round(confidence * 100)}%
    </span>
  );
};
