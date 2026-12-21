import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { ErrorScene } from "@/components/ErrorScene";
import { DiagnosticsActions } from "@/features/diagnostics/DiagnosticsActions";
import { logToFile } from "@/lib/logger";
import { dismissSplash } from "./splash";
import { t } from "@/i18n";

/** Last resort for a render crash: keep the window usable, log it, and offer the report. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    logToFile("error", "render crash:", error, info.componentStack ?? "");
    dismissSplash();
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <ErrorScene
        kind="crash"
        detail={this.state.error.message}
        action={
          <div className="flex flex-col items-center gap-3">
            <Button size="sm" onClick={() => this.setState({ error: null })}>
              {t("Try again")}
            </Button>
            <DiagnosticsActions />
          </div>
        }
      >
        {t("The app hit an unexpected error and logged it. If it keeps happening, send the report to the developer.")}
      </ErrorScene>
    );
  }
}
