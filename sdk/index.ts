import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

// The host owns the container. An app owns exactly one movable child and root.
export type Invoke<Request> = <T>(request: Request) => Promise<T>;
export function createStudioApp(command: string, view: () => ReactNode) {
  let root: Root | undefined;
  let mount: HTMLElement | undefined;
  function render() {
    if (root) root.render(view());
  }
  return {
    renderContent(container: HTMLElement) {
      if (!mount) {
        mount = document.createElement("div");
        mount.className = "plugin-app-mount";
        root = createRoot(mount);
      }
      if (mount.parentNode !== container) container.append(mount);
      render();
    },
    handlesCommand: (id: string) => id === command,
    executeCommand() {},
    deactivate() {},
    async refresh() { render(); },
    async setTarget() { render(); },
    destroy() {
      root?.unmount();
      root = undefined;
      mount?.remove();
      mount = undefined;
    },
  };
}
