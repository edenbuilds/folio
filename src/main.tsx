import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./styles/app.css";
import "./styles/json.css";
import "./styles/motion-kit.css";

async function bootstrap() {
  let captureModule: typeof import("./lib/captureShots") | null = null;
  if (import.meta.env.DEV) {
    const mod = await import("./lib/captureShots");
    if (await mod.isCaptureMode()) {
      captureModule = mod;
      await mod.seedCaptureLocalStorage();
    }
  }

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ErrorBoundary>
        <App captureMode={Boolean(captureModule)} />
      </ErrorBoundary>
    </StrictMode>
  );

  if (captureModule) {
    void captureModule.runCaptureShots();
  }
}

void bootstrap();
