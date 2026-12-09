'use client';
import { useRef, useState } from 'react';

interface IntelligenceDropzoneProps {
  label: string;
  hint: string;
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  onFile?: (file: File) => void;
  onFiles?: (files: File[]) => void;
  error?: string;
}

/**
 * Clean v2 drag-and-drop + click-to-upload dropzone supporting single or
 * multi-file plan intake.
 */
export function IntelligenceDropzone({
  label,
  hint,
  accept,
  multiple = false,
  disabled = false,
  onFile,
  onFiles,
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

  function handleSelectedList(list: FileList | null | undefined) {
    if (!list || !list.length || disabled) return;
    const files = Array.from(list);
    const invalid = files.find((f) => !acceptsFile(f));
    if (invalid) {
      setLocalError(`Unsupported file (${invalid.name}). Supported: PDF, PNG, JPEG, DXF.`);
      return;
    }
    setLocalError('');
    if (onFiles) {
      onFiles(multiple ? files : [files[0]]);
    } else if (onFile) {
      onFile(files[0]);
    }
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
          handleSelectedList(e.dataTransfer.files);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          className="qc-intel-dropzone-input"
          onChange={(e) => {
            const files = e.target.files;
            handleSelectedList(files);
            e.target.value = '';
          }}
        />
        <span className="qc-intel-dropzone-icon" aria-hidden="true">
          ⬆
        </span>
        <strong className="qc-intel-dropzone-label">
          {dragging ? 'Drop drawings to upload' : label}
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
