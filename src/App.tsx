import { useCallback, useEffect, useState } from "react";
import { Background } from "./components/Background";
import { InputPanel } from "./components/InputPanel";
import { DEFAULT_FONT_ID, type FontPresetId } from "./constants";
import type { DepositChar } from "./deposit";
import { usePhysicsWorld } from "./hooks/usePhysicsWorld";
import { useSounds } from "./hooks/useSounds";
import { loadTheme, saveTheme, type ThemeId } from "./theme";
import { subscribeViewport } from "./viewport";
import "./styles/global.css";

export default function App() {
  const [fontId, setFontId] = useState<FontPresetId>(DEFAULT_FONT_ID);
  const [theme, setTheme] = useState<ThemeId>(() => {
    const loaded = loadTheme();
    document.documentElement.dataset.theme = loaded;
    return loaded;
  });
  const [depositToken, setDepositToken] = useState(0);
  const [depositChars, setDepositChars] = useState<DepositChar[]>([]);
  const { muted, setMuted, playTypewriter, playChime, prime } = useSounds();

  const handleCollision = useCallback(() => {
    void playChime();
  }, [playChime]);

  const { canvasRef } = usePhysicsWorld({
    depositToken,
    depositChars,
    theme,
    onCollision: handleCollision,
  });

  const handleDeposit = useCallback((chars: DepositChar[]) => {
    setDepositChars(chars);
    setDepositToken((t) => t + 1);
  }, []);

  const handleThemeChange = useCallback((nextTheme: ThemeId) => {
    setTheme(nextTheme);
    saveTheme(nextTheme);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => subscribeViewport(), []);

  return (
    <div className="app">
      <Background />
      <canvas ref={canvasRef} className="physics-canvas" aria-hidden="true" />
      <p className="site-header">
        project sendiment —{" "}
        <a
          className="site-header__about"
          href="#"
          onClick={(event) => event.preventDefault()}
        >
          about
        </a>
      </p>
      <InputPanel
        fontId={fontId}
        muted={muted}
        theme={theme}
        onFontChange={setFontId}
        onMuteToggle={() => setMuted(!muted)}
        onThemeChange={handleThemeChange}
        onDeposit={handleDeposit}
        onType={() => void playTypewriter()}
        onPrimeAudio={() => void prime()}
      />
    </div>
  );
}
