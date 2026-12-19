import React from 'react';
import { Activity, Check, Clock3, Printer, X, XCircle } from 'lucide-react';

export interface SessionSummaryData {
  startedAt: number;
  cardsSaved: number;
  printRequests: number;
  copiesPrinted: number;
  copiesWaiting: number;
  failedJobs: number;
}

interface Props { isOpen: boolean; onClose: () => void; summary: SessionSummaryData; }

export const SessionSummaryModal: React.FC<Props> = ({ isOpen, onClose, summary }) => {
  if (!isOpen) return null;
  const tiles = [
    { label: 'Cards saved', value: summary.cardsSaved, icon: Check, color: 'text-emerald-300' },
    { label: 'Print requests', value: summary.printRequests, icon: Printer, color: 'text-sky-300' },
    { label: 'Copies printed', value: summary.copiesPrinted, icon: Check, color: 'text-emerald-300' },
    { label: 'Copies waiting', value: summary.copiesWaiting, icon: Clock3, color: 'text-amber-300' },
    { label: 'Failed jobs', value: summary.failedJobs, icon: XCircle, color: 'text-rose-300' }
  ];
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="session-summary-title" className="w-full max-w-xl rounded-2xl border border-white/10 bg-[#11151e] shadow-2xl overflow-hidden">
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400/10 text-amber-300"><Activity className="w-4.5 h-4.5" /></span><div><h2 id="session-summary-title" className="text-base font-bold text-white">Session Summary</h2><p className="text-[11px] text-zinc-500">Since {new Date(summary.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p></div></div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-zinc-400 hover:bg-white/10 hover:text-white" aria-label="Close session summary"><X className="w-4 h-4" /></button>
        </header>
        <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3">
          {tiles.map(({ label, value, icon: Icon, color }) => <div key={label} className="rounded-xl border border-white/8 bg-white/[0.035] p-3.5"><div className="flex items-center justify-between"><span className="text-[11px] text-zinc-400">{label}</span><Icon className={`w-4 h-4 ${color}`} /></div><p className="mt-2 text-2xl font-bold tabular-nums text-white">{value}</p></div>)}
        </div>
        <p className="px-5 pb-4 text-[10px] text-zinc-600">Counts cover activity from this operator session. Waiting copies and failed jobs show the queue’s current status.</p>
      </section>
    </div>
  );
};
