import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { FONT_PRESETS, type FontPresetId } from "../constants";

interface FontPickerProps {
  fontId: FontPresetId;
  open: boolean;
  onToggle: () => void;
  onSelect: (id: FontPresetId) => void;
}

export function FontPicker({
  fontId,
  open,
  onToggle,
  onSelect,
}: FontPickerProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});

  useEffect(() => {
    if (!open || !buttonRef.current) return;

    const updatePosition = () => {
      const button = buttonRef.current;
      if (!button) return;

      const rect = button.getBoundingClientRect();
      setMenuStyle({
        position: "fixed",
        top: rect.bottom + 6,
        left: rect.left,
        minWidth: Math.max(rect.width, 120),
        zIndex: 1000,
      });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);

    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);

  return (
    <div className="font-picker">
      <button
        ref={buttonRef}
        type="button"
        className={`icon-button${open ? " icon-button--active" : ""}`}
        onPointerDown={(event) => {
          event.stopPropagation();
        }}
        onClick={(event) => {
          event.stopPropagation();
          onToggle();
        }}
        aria-label="choose font"
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <PenIcon />
      </button>
      {open &&
        createPortal(
          <div
            className="font-picker__menu font-picker__menu--portal"
            style={menuStyle}
            role="menu"
            onClick={(event) => event.stopPropagation()}
          >
            {FONT_PRESETS.map((preset) => {
              const isActive = preset.id === fontId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="menuitem"
                  className={`font-picker__option${
                    isActive ? " font-picker__option--active" : ""
                  }`}
                  style={{ fontFamily: preset.family }}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelect(preset.id);
                  }}
                >
                  <span className="font-picker__check" aria-hidden="true">
                    {isActive ? <CheckIcon /> : null}
                  </span>
                  <span className="font-picker__label">{preset.label}</span>
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}

function PenIcon() {
  return (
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
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
