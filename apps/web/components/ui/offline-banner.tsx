'use client';

import * as React from 'react';

/** Shows a banner when the browser goes offline (frontend rules §7). */
export function OfflineBanner() {
  const [offline, setOffline] = React.useState(false);

  React.useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  if (!offline) return null;
  return (
    <div
      role="status"
      className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-800"
    >
      You appear to be offline. Your changes will not be saved until you reconnect.
    </div>
  );
}
