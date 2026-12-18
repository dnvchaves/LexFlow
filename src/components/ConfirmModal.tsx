import React, { useState, useRef, useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  details?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  isDestructive?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export default function ConfirmModal({
  isOpen,
  title,
  message,
  details,
  confirmLabel = 'Confirmar Exclusão',
  cancelLabel = 'Cancelar',
  isDestructive = true,
  onConfirm,
  onCancel
}: ConfirmModalProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const confirmLockRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      confirmLockRef.current = false;
      setIsProcessing(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleConfirmClick = async () => {
    if (confirmLockRef.current || isProcessing) return;
    confirmLockRef.current = true;
    setIsProcessing(true);
    try {
      await onConfirm();
    } catch (err) {
      console.error('[ConfirmModal] Falha ao executar confirmação:', err);
    } finally {
      confirmLockRef.current = false;
      if (isMountedRef.current) {
        setIsProcessing(false);
      }
    }
  };

  const handleCancelClick = () => {
    if (confirmLockRef.current || isProcessing) return;
    onCancel();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-fade-in text-left">
      <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-2xl p-6 space-y-4 relative">
        <button
          type="button"
          disabled={isProcessing}
          onClick={handleCancelClick}
          className="absolute top-4 right-4 p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <X size={18} />
        </button>

        <div className="flex items-start gap-3.5">
          <div className={`p-3 rounded-xl shrink-0 ${
            isDestructive 
              ? 'bg-red-50 text-red-600 border border-red-100' 
              : 'bg-amber-50 text-amber-600 border border-amber-100'
          }`}>
            <AlertTriangle size={24} />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">{title}</h3>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">{message}</p>
            {details && (
              <p className="text-[11px] text-slate-500 mt-2 bg-slate-50 p-2.5 rounded-lg border border-slate-100 italic">
                {details}
              </p>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
          <button
            type="button"
            disabled={isProcessing}
            onClick={handleCancelClick}
            className="px-4 py-2 border border-slate-200 text-slate-700 font-semibold text-xs rounded-xl hover:bg-slate-50 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={handleConfirmClick}
            className={`px-4 py-2 text-white font-bold text-xs rounded-xl cursor-pointer transition-colors shadow-xs disabled:opacity-50 disabled:cursor-not-allowed ${
              isDestructive 
                ? 'bg-red-600 hover:bg-red-700' 
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {isProcessing ? 'Processando...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
