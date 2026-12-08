import { useEffect, useState } from 'react';

/** Two-tap delete: first tap arms it, second tap confirms. */
export default function ConfirmButton({ children, onConfirm, className = 'btn danger-ghost', disabled }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const t = setTimeout(() => setArmed(false), 3500);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      className={className}
      data-armed={armed || undefined}
      disabled={disabled}
      onClick={() => (armed ? onConfirm() : setArmed(true))}
    >
      {armed ? 'Tap again to confirm' : children}
    </button>
  );
}
