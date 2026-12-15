import { useEffect, useState } from 'react';

// Day 1 placeholder: shows whether the API and database are reachable.
// The real layout, login and business switcher come later in Week 1.
export function App() {
  const [health, setHealth] = useState<string>('checking…');

  useEffect(() => {
    fetch('/api/v1/health')
      .then((r) => r.json())
      .then((b: { status: string; db: string }) => setHealth(`API ${b.status}, database ${b.db}`))
      .catch(() => setHealth('API not reachable'));
  }, []);

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 24 }}>
      <h1>Owner Business Helper</h1>
      <p>{health}</p>
    </main>
  );
}
