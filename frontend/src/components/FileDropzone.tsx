import React, { useState, useRef } from 'react';
import { Upload, FileText, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { uploadInvoice } from '../api';

interface FileDropzoneProps {
  onUploadSuccess: () => void;
}

export const FileDropzone: React.FC<FileDropzoneProps> = ({ onUploadSuccess }) => {
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFile(e.target.files[0]);
    }
  };

  const processFile = async (file: File) => {
    const validTypes = ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png'];
    if (!validTypes.includes(file.type) && !file.name.endsWith('.docx')) {
       setStatus('error');
       setErrorMsg('Only PDF, DOCX, and images are supported.');
       return;
    }

    setUploading(true);
    setStatus('idle');
    const formData = new FormData();
    formData.append('file', file);

    try {
      await uploadInvoice(formData);
      setStatus('success');
      onUploadSuccess();
      setTimeout(() => setStatus('idle'), 3000);
    } catch (err: any) {
      setStatus('error');
      setErrorMsg(err.response?.data?.error || 'Upload failed. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div 
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => fileInputRef.current?.click()}
      className={`
        relative overflow-hidden group cursor-pointer
        border-2 border-dashed rounded-xl p-5 transition-all duration-300
        flex flex-col items-center justify-center gap-2.5 text-center
        ${isDragging ? 'border-green bg-green/5 scale-[1.01]' : 'border-border bg-bg/50 hover:border-text-secondary'}
        ${uploading ? 'pointer-events-none opacity-80' : ''}
      `}
    >
      <input 
        type="file" 
        ref={fileInputRef}
        onChange={handleFileSelect}
        accept=".pdf,.jpeg,.png,.docx"
        className="hidden"
      />

      {uploading ? (
        <div className="flex flex-col items-center gap-3 animate-in fade-in zoom-in duration-300">
          <div className="relative">
             <Loader2 className="animate-spin text-text-primary" size={48} />
             <div className="absolute inset-0 flex items-center justify-center">
                <div className="w-2 h-2 bg-green rounded-full animate-ping" />
             </div>
          </div>
          <p className="text-sm font-bold text-text-primary">Uploading Document...</p>
          <p className="text-[10px] text-text-secondary uppercase tracking-widest">Enqueuing for OCR extraction</p>
        </div>
      ) : status === 'success' ? (
        <div className="flex flex-col items-center gap-3 animate-in fade-in zoom-in duration-300">
          <div className="p-4 bg-green/10 rounded-full">
            <CheckCircle2 className="text-green" size={40} />
          </div>
          <p className="text-sm font-bold text-text-primary">Upload Successful!</p>
          <p className="text-[10px] text-text-secondary">Invoice added to processing queue.</p>
        </div>
      ) : status === 'error' ? (
        <div className="flex flex-col items-center gap-3 animate-in fade-in zoom-in duration-300">
          <div className="p-4 bg-red/10 rounded-full">
            <AlertCircle className="text-red" size={40} />
          </div>
          <p className="text-sm font-bold text-red">{errorMsg}</p>
          <button 
            onClick={(e) => { e.stopPropagation(); setStatus('idle'); }}
            className="text-[10px] font-bold text-text-secondary hover:text-text-primary underline underline-offset-4"
          >
            Try Again
          </button>
        </div>
      ) : (
        <>
          <div className={`
            p-5 rounded-2xl bg-surface border border-border shadow-sm transition-transform duration-500
            ${isDragging ? 'scale-110 rotate-3' : 'group-hover:-translate-y-1'}
          `}>
            {isDragging ? <Upload className="text-green animate-bounce" size={32} /> : <FileText className="text-text-secondary" size={32} />}
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-text-primary">
              {isDragging ? 'Drop to Upload' : 'Drag & Drop Invoice'}
            </p>
            <p className="text-xs text-text-secondary">
              or <span className="text-text-primary font-bold">click to browse</span> files
            </p>
          </div>
          <p className="text-[10px] text-text-secondary/50 uppercase font-medium tracking-tighter">
            Supported: PDF, JPEG, PNG, DOCX (Max 10MB)
          </p>
        </>
      )}

      {/* Progress Background Decoration */}
      {uploading && (
        <div className="absolute bottom-0 left-0 h-1 bg-green animate-progress-indefinite w-full" />
      )}
    </div>
  );
};

