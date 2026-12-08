import { useState } from 'react';
import { Brain, ChevronDown } from 'lucide-react';

interface ReasoningBlockProps {
  text: string;
  streaming?: boolean;
}

/**
 * Real model reasoning (OpenAI `reasoning_content`, Anthropic thinking
 * blocks, Gemini thought parts). Collapsed by default so the answer stays
 * the focus; never shown for providers that do not return reasoning.
 */
export function ReasoningBlock({ text, streaming = false }: ReasoningBlockProps) {
  const [open, setOpen] = useState(streaming);
  if (!text.trim()) return null;
  return (
    <div className="reasoning-block">
      <button
        type="button"
        className="reasoning-toggle"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        <Brain size={13} />
        <span>{streaming ? 'Thinking…' : 'Reasoning'}</span>
        <ChevronDown
          size={12}
          style={{ marginLeft: 'auto', transform: open ? 'rotate(180deg)' : undefined }}
        />
      </button>
      {open && <div className="reasoning-text">{text}</div>}
    </div>
  );
}
