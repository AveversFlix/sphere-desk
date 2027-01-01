import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { DeskApp } from "@/components/desk/desk-app";
import "./app.css";

type BoundaryProps = { children: ReactNode };
type BoundaryState = { message: string };

class DeskBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { message: "" };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { message: error instanceof Error ? error.message : "Unknown application error" };
  }

  componentDidCatch(error: Error): void {
    try {
      console.error(error);
    } catch {
      /* console can be sealed */
    }
    const notice = document.getElementById("initial-notice");
    if (!notice) return;
    notice.hidden = false;
    const paragraph = notice.querySelector("p");
    if (paragraph) {
      paragraph.textContent = `Sphere Desk stopped because of an application error, not a security policy. ${error.message}`;
    }
  }

  render() {
    if (this.state.message) {
      return (
        <main className="desk">
          <h1>Sphere Desk could not draw the plan</h1>
          <p>{this.state.message}</p>
        </main>
      );
    }
    return this.props.children;
  }
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");
try {
  createRoot(root).render(
    <StrictMode>
      <DeskBoundary>
        <DeskApp />
      </DeskBoundary>
    </StrictMode>,
  );
} catch (error) {
  const message = error instanceof Error ? error.message : "The planner failed to start.";
  root.textContent = `Sphere Desk stopped because of an application error, not a security policy. ${message}`;
}
