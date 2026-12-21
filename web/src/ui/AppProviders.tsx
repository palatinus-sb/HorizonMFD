import { App as AntApp, ConfigProvider } from "antd";
import type { ReactNode } from "react";
import { ChamferStyles } from "./chamfer";
import { ScrollbarStyles } from "./scrollbars";
import { appTheme } from "./theme";

/**
 * The app's antd theme, plus antd's App, which gives `App.useApp()` (modal.confirm, message) a themed context.
 * Wraps every page; the viewer nests its own ConfigProvider (not on top of this one) for its layout-themed toolbar.
 */
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ConfigProvider theme={appTheme}>
      <ChamferStyles />
      <ScrollbarStyles />
      {/* Messages float under the app header, top right (ui/notices.tsx). */}
      <AntApp notification={{ placement: "topRight", top: 64, stack: { threshold: 3 } }}>{children}</AntApp>
    </ConfigProvider>
  );
}
