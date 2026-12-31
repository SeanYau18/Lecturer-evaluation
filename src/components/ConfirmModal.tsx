import React from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  actionLabel: string;
  targetLabel: string;
  itemCountLabel: string;
  extraDetails?: Array<{ label: string; value: string }>;
  confirmText?: string;
  cancelText?: string;
  tone?: 'primary' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  actionLabel,
  targetLabel,
  itemCountLabel,
  extraDetails = [],
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={() => !busy && onCancel()}>
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row" style={{ marginBottom: '0.5rem' }}>
          {tone === 'danger' ? (
            <AlertTriangle size={20} color="var(--danger)" />
          ) : (
            <CheckCircle2 size={20} color="var(--bg-navy)" />
          )}
          <h3 id="confirm-modal-title" style={{ fontSize: '1.1rem', fontWeight: 700 }}>
            {title}
          </h3>
        </div>
        <p style={{ margin: '0.35rem 0 0', fontSize: '0.9rem', color: 'var(--ink-secondary)' }}>
          {description}
        </p>

        <div className="modal-meta">
          <div className="modal-meta-row">
            <span className="modal-meta-label">Action</span>
            <span className="modal-meta-val">{actionLabel}</span>
          </div>
          <div className="modal-meta-row">
            <span className="modal-meta-label">Target</span>
            <span className="modal-meta-val">{targetLabel}</span>
          </div>
          <div className="modal-meta-row">
            <span className="modal-meta-label">Affected Items</span>
            <span className="modal-meta-val">{itemCountLabel}</span>
          </div>
          {extraDetails.map((d) => (
            <div className="modal-meta-row" key={d.label}>
              <span className="modal-meta-label">{d.label}</span>
              <span className="modal-meta-val">{d.value}</span>
            </div>
          ))}
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            {cancelText}
          </button>
          <button
            type="button"
            className={`btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy && <span className="spinner" />}
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
