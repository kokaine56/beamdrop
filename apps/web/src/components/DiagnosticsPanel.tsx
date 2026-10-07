import { useState, useEffect } from 'react';
import { diagnostics } from '../core/diagnostics';
import { motion, AnimatePresence } from 'framer-motion';

export function DiagnosticsPanel() {
  const [isOpen, setIsOpen] = useState(false);
  const [data, setData] = useState<any>({});

  useEffect(() => {
    const isDebug = new URLSearchParams(window.location.search).get('debug') === '1';
    if (isDebug) {
      setIsOpen(true);
    }

    const interval = setInterval(() => {
      if (isOpen) {
        setData(diagnostics.getStages());
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [isOpen]);

  const copyDiagnostics = () => {
    navigator.clipboard.writeText(JSON.stringify(diagnostics.getStages(), null, 2));
    alert('Diagnostics copied to clipboard!');
  };

  if (!isOpen) {
    return (
      <button 
        onClick={() => setIsOpen(true)}
        className="fixed bottom-4 right-4 bg-gray-800 text-xs px-2 py-1 rounded text-gray-400 hover:text-white"
        style={{ zIndex: 9998 }}
      >
        Diagnostics (Debug)
      </button>
    );
  }

  return (
    <div className="fixed inset-0 bg-black/80 z-[9999] p-4 flex items-center justify-center backdrop-blur-sm">
      <div className="bg-[#07080C] border border-[#2A2D35] rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="p-4 border-b border-[#2A2D35] flex justify-between items-center bg-[#0F1117]">
          <h2 className="text-white font-bold tracking-wide">Diagnostics Panel</h2>
          <div className="flex gap-2">
            <button 
              onClick={copyDiagnostics}
              className="px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded-md text-sm font-medium transition-colors"
            >
              Copy Diagnostics
            </button>
            <button 
              onClick={() => setIsOpen(false)}
              className="px-3 py-1 bg-[#2A2D35] hover:bg-[#3A3D45] text-white rounded-md text-sm transition-colors"
            >
              Close
            </button>
          </div>
        </div>
        <div className="p-4 overflow-auto text-xs font-mono text-gray-300 flex-1">
          <pre className="whitespace-pre-wrap break-all">
            {JSON.stringify(data, null, 2)}
          </pre>
        </div>
      </div>
    </div>
  );
}
