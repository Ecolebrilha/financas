import { useEffect, useState } from 'react';

// Faixa no topo enquanto o servidor acorda (ver api/client.js).
export default function ServerStatus() {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const onSlow = (e) => setSlow(e.detail);
    window.addEventListener('financas:slow', onSlow);
    return () => window.removeEventListener('financas:slow', onSlow);
  }, []);

  if (!slow) return null;
  return (
    <div role="status" className="sticky top-0 z-20 bg-[#23406f] text-white text-sm text-center px-4 py-2">
      O servidor estava dormindo e está acordando. Pode levar até 1 minuto.
    </div>
  );
}
