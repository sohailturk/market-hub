'use client';
import { useEffect, useState } from 'react';
export default function Home() {
  const [health, setHealth] = useState<unknown>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then(setHealth)
      .catch((e) => setErr(String(e)));
  }, []);
  return (
    <main style={{ padding: 24, fontFamily: 'system-ui' }}>
      <h1>MarketHub — Walking Skeleton</h1>
      <p>API health via Nginx (one origin):</p>
      {err ? <pre>Error: {err}</pre> : <pre>{JSON.stringify(health, null, 2)}</pre>}
    </main>
  );
}
