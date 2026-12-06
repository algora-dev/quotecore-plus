'use client';
import { useRef, useState } from 'react';

interface IntelligenceDropzoneProps {
  label: string;
  hint: string;
  accept: string;
  disabled?: boolean;
  onFile: (file: File) => void;
  error?: string;
}

/**
 * Consistent drag-and-drop + click-to-upload dropzone matching the rest of
 * QuoteCore+ (FileUploader / AiUploadModal pattern).
 */
export function IntelligenceDropzone({
  label,
  hint,
  accept,
  disabled = false,
  onFile,
  error,
}: IntelligenceDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState('');

  const allowedTokens = accept
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  function acceptsFile(file: File): boolean {
    if (!allowedTokens.length) return true;
    const name = file.name.toLowerCase();
    const mime = file.type.toLowerCase();
    return allowedTokens.some((tok) => (tok.startsWith('.') ? name.endsWith(tok) : mime === tok));
  }

  function handleSelected(file: File | undefined) {
    if (!file || disabled) return;
    if (!acceptsFile(file)) {
      setLocalError(`Unsupported file type (${file.name}). Please choose: ${accept}`);
      return;
    }
    setLocalError('');
    onFile(file);
  }

  return (
    <div className="qc-intel-dropzone-wrap">
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        className={`qc-intel-dropzone${dragging ? ' is-dragging' : ''}${disabled ? ' is-disabled' : ''}`}
        onClick={() => {
          if (!disabled) inputRef.current?.click();
        }}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragging(false);
          handleSelected(e.dataTransfer.files?.[0]);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          disabled={disabled}
          className="qc-intel-dropzone-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            handleSelected(f);
          }}
        />
        <span className="qc-intel-dropzone-icon" aria-hidden="true">
          ⬆
        </span>
        <strong className="qc-intel-dropzone-label">
          {dragging ? 'Drop file to upload' : label}
        </strong>
        <span className="qc-intel-dropzone-hint">{hint}</span>
        <span className="qc-intel-dropzone-cta">Drag &amp; drop or click to browse</span>
      </div>
      {(localError || error) && (
        <p className="qc-owner-warning" role="alert">
          {localError || error}
        </p>
      )}
    </div>
  );
}
