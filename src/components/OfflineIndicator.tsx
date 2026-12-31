import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export const OfflineIndicator: React.FC = () => {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-[60] inline-flex items-center gap-2 rounded-xl bg-amber-500/95 border border-amber-300/60 px-3 py-1.5 text-xs font-bold text-[#090A0D] shadow-lg">
      <WifiOff className="w-3.5 h-3.5" />
      Modo Offline — Ejecutando localmente
    </div>
  );
};
