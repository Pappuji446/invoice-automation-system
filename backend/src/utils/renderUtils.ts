/**
 * UNIFIED ENTERPRISE RENDER ENGINE
 * Provides consistent document visualization across API and Background Workers.
 */

export const renderSafeHtml = (title: string, content: string, subtext?: string, isError = false) => {
  const color = isError ? "#ef4444" : "#111827";
  const bg = isError ? "#fef2f2" : "#f9fafb";
  const contentStyle = isError ? "font-family: sans-serif; text-align: center;" : "font-family: 'Courier New', monospace; white-space: pre-wrap;";
  
  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>${title}</title>
      <style>
        body { padding: 40px; background: ${bg}; color: ${color}; margin: 0; min-height: 100vh; display: flex; flex-direction: column; }
        .viewer-container { max-width: 900px; margin: 0 auto; width: 100%; background: white; border-radius: 8px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); overflow: hidden; display: flex; flex-direction: column; }
        .viewer-header { padding: 16px 24px; background: #ffffff; border-bottom: 1px solid #e5e7eb; display: flex; justify-content: space-between; align-items: center; }
        .viewer-title { font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.1em; color: #6b7280; }
        .viewer-content { padding: 40px; flex: 1; ${contentStyle} line-height: 1.7; font-size: 13px; }
        .viewer-footer { padding: 12px 24px; background: #f3f4f6; border-top: 1px solid #e5e7eb; font-size: 10px; font-weight: 600; color: #9ca3af; text-transform: uppercase; }
      </style>
    </head>
    <body>
      <div class="viewer-container">
        <div class="viewer-header">
          <span class="viewer-title">${title}</span>
          ${isError ? '<span style="color: #ef4444; font-size: 10px; font-weight: 900;">⚠️ SYSTEM ALERT</span>' : '<span style="color: #10b981; font-size: 10px; font-weight: 900;">✓ PRE-RENDERED ARTIFACT</span>'}
        </div>
        <div class="viewer-content">
          ${isError ? `<h2>${content}</h2><p>${subtext || ''}</p>` : content.replace(/</g, '&lt;').replace(/>/g, '&gt;')}
        </div>
        <div class="viewer-footer">
          Valeron Infrastructure Node • Rendering finalized at ${new Date().toISOString()}
        </div>
      </div>
    </body>
    </html>
  `;
};
