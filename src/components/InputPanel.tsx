import { useCallback, useEffect, useState } from "react";
import { getFontFamily, type FontPresetId } from "../constants";
import {
  syncCharFonts,
  toDepositChars,
  type DepositChar,
} from "../deposit";
import { filterDepositableText } from "../utils";
import { FontPicker } from "./FontPicker";
import { LiquidGlassCard } from "./LiquidGlassCard";
import { ThemeToggle } from "./ThemeToggle";
import { VolumeToggle } from "./VolumeToggle";
import type { ThemeId } from "../theme";

interface InputPanelProps {
  fontId: FontPresetId;
  muted: boolean;
  theme: ThemeId;
  onFontChange: (id: FontPresetId) => void;
  onMuteToggle: () => void;
  onThemeChange: (theme: ThemeId) => void;
  onDeposit: (chars: DepositChar[]) => void;
  onType: () => void;
  onPrimeAudio: () => void;
}

export function InputPanel({
  fontId,
  muted,
  theme,
  onFontChange,
  onMuteToggle,
  onThemeChange,
  onDeposit,
  onType,
  onPrimeAudio,
}: InputPanelProps) {
  const [text, setText] = useState("");
  const [charFonts, setCharFonts] = useState<FontPresetId[]>([]);
  const [fontMenuOpen, setFontMenuOpen] = useState(false);

  useEffect(() => {
    if (!fontMenuOpen) return;

    const closeMenu = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      if (
        !target.closest(".font-picker") &&
        !target.closest(".font-picker__menu")
      ) {
        setFontMenuOpen(false);
      }
    };

    const attachTimer = window.setTimeout(() => {
      document.addEventListener("pointerdown", closeMenu);
    }, 0);

    return () => {
      window.clearTimeout(attachTimer);
      document.removeEventListener("pointerdown", closeMenu);
    };
  }, [fontMenuOpen]);

  const handleDeposit = useCallback(() => {
    const filtered = filterDepositableText(text);
    if (!filtered.trim()) return;

    const chars = toDepositChars(filtered, charFonts, fontId);
    if (chars.length === 0) return;

    onDeposit(chars);
    setText("");
    setCharFonts([]);
  }, [charFonts, fontId, onDeposit, text]);

  const handleChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    const prevText = text;
    const next = filterDepositableText(event.target.value);

    if (next.length > prevText.length) {
      onType();
    }

    setCharFonts(syncCharFonts(prevText, next, charFonts, fontId));
    setText(next);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleDeposit();
    }
  };

  return (
    <div className="input-panel">
      <LiquidGlassCard
        className="input-panel__glass"
        blurIntensity="xl"
        shadowIntensity="md"
        glowIntensity="md"
        borderRadius="18px"
        distortion={false}
        draggable
      >
        <div className="input-panel__toolbar">
          <FontPicker
            fontId={fontId}
            open={fontMenuOpen}
            onToggle={() => {
              onPrimeAudio();
              setFontMenuOpen((open) => !open);
            }}
            onSelect={(id) => {
              onFontChange(id);
            }}
          />
          <VolumeToggle
            muted={muted}
            onToggle={() => {
              onPrimeAudio();
              onMuteToggle();
            }}
          />
          <ThemeToggle
            theme={theme}
            onChange={(nextTheme) => {
              onPrimeAudio();
              onThemeChange(nextTheme);
            }}
          />
        </div>

        <textarea
          className="input-panel__textarea"
          style={{ fontFamily: getFontFamily(fontId) }}
          value={text}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={onPrimeAudio}
          placeholder="write something..."
          rows={3}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          enterKeyHint="send"
        />

        <div className="input-panel__actions">
          <span className="input-panel__enter-hint">
            <EnterIcon />
            <span>to deposit</span>
          </span>
          <button
            type="button"
            className="deposit-button"
            onClick={() => {
              onPrimeAudio();
              handleDeposit();
            }}
            disabled={!text.trim()}
          >
            deposit
          </button>
        </div>
      </LiquidGlassCard>
    </div>
  );
}

function EnterIcon() {
  return (
    <span
      className="input-panel__enter-icon"
      aria-label="press enter to deposit"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M9 10H4v5" />
        <path d="m4 15 5-5" />
        <path d="M4 15h12a4 4 0 0 0 4-4V4" />
      </svg>
    </span>
  );
}
