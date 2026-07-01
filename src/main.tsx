import { createRoot } from "react-dom/client";
import App from "./App";
import { syncViewportCssVars } from "./viewport";

syncViewportCssVars();

createRoot(document.getElementById("root")!).render(<App />);
