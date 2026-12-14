import React from 'react';
import { AlertTriangle, Check, ShieldAlert, X } from 'lucide-react';
import type { ConfirmationRequest } from '../../shared/types';

interface ConfirmationModalProps {
  request: ConfirmationRequest | null;
  onResolve: (id: string, approved: boolean) => void;
}

export const ConfirmationModal: React.FC<ConfirmationModalProps> = ({ request, onResolve }) => {
  if (!request) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl hud-panel border-2 border-amber-bee/50 p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <div
            className={`p-3 rounded-xl ${
              request.riskLevel === 'high' ? 'bg-red-500/20 text-red-400' : 'bg-amber-bee/20 text-amber-bee'
            }`}
          >
            {request.riskLevel === 'high' ? <ShieldAlert className="w-6 h-6" /> : <AlertTriangle className="w-6 h-6" />}
          </div>
          <div className="flex-1">
            <div className="text-xs font-mono uppercase tracking-wider text-amber-bee">
              Security Confirmation Required • {request.riskLevel.toUpperCase()} RISK
            </div>
            <h3 className="text-lg font-semibold text-white mt-1">{request.title}</h3>
            <p className="text-sm text-slate-300 mt-1">{request.description}</p>
          </div>
        </div>

        <div className="mt-4 p-3 rounded-xl bg-black/50 border border-slate-800 font-mono text-xs text-slate-300 max-h-40 overflow-auto">
          <div className="text-slate-500 mb-1">Action: {request.toolName}</div>
          <pre className="whitespace-pre-wrap">{JSON.stringify(request.paramsSummary, null, 2)}</pre>
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <button
            onClick={() => onResolve(request.id, false)}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium transition"
          >
            <X className="w-4 h-4" />
            <span>Deny Action</span>
          </button>
          <button
            onClick={() => onResolve(request.id, true)}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-bee hover:bg-amber-glow text-black text-sm font-semibold transition"
          >
            <Check className="w-4 h-4" />
            <span>Approve & Execute</span>
          </button>
        </div>
      </div>
    </div>
  );
};

