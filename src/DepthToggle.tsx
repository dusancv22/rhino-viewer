import { useState } from 'react';
import { Contrast } from 'lucide-react';

export function DepthToggle({
  onChange,
  disabled,
}: {
  onChange: (enabled: boolean) => void;
  disabled: boolean;
}) {
  const [enabled, setEnabled] = useState(true);
  return (
    <button
      className="icon-button"
      aria-label="Depth shading and edges"
      aria-pressed={enabled && !disabled}
      disabled={disabled}
      title={
        disabled
          ? 'Depth shading is available in Colors, Materials and Clay'
          : 'Depth shading and edges'
      }
      onClick={() => {
        setEnabled(!enabled);
        onChange(!enabled);
      }}
    >
      <Contrast size={17} />
    </button>
  );
}
