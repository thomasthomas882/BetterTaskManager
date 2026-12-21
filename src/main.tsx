import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { MiniHudOverlay } from "./components/MiniHudOverlay";

const isHudMode =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("mode") === "hud";

createRoot(document.getElementById("root")!).render(
  <StrictMode>{isHudMode ? <MiniHudOverlay standalone /> : <App />}</StrictMode>
);
