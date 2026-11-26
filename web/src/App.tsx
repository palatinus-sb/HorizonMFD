import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { DebugPage } from "./debug/DebugPage";
import { DevicesPage } from "./devices/DevicesPage";
import { PairPage } from "./devices/PairPage";
import { HubProvider } from "./hub/HubProvider";
import { SetupPage } from "./setup/SetupPage";
import { LayoutsPage } from "./viewer/LayoutsPage";
import { ViewerPage } from "./viewer/ViewerPage";

// The editor and the settings are loaded when opened: phones that only view layouts never download them. Suspense goes
// outside HubProvider, so the hub connects once the page is there to receive its first snapshot.
const EditorListPage = lazy(() => import("./editor/EditorListPage").then((m) => ({ default: m.EditorListPage })));
const EditorPage = lazy(() => import("./editor/EditorPage").then((m) => ({ default: m.EditorPage })));
const SettingsPage = lazy(() => import("./settings/SettingsPage").then((m) => ({ default: m.SettingsPage })));

/** Client routes. The server answers every one of them with index.html. */
export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/debug/*" element={<DebugPage />} />
        <Route path="/setup" element={<SetupPage />} />
        <Route
          path="/settings"
          element={
            <Suspense fallback={null}>
              <SettingsPage />
            </Suspense>
          }
        />
        <Route path="/devices" element={<DevicesPage />} />
        <Route path="/pair" element={<PairPage />} />
        <Route
          path="/view"
          element={
            <HubProvider>
              <LayoutsPage />
            </HubProvider>
          }
        />
        <Route
          path="/view/:id"
          element={
            <HubProvider>
              <ViewerPage />
            </HubProvider>
          }
        />
        <Route
          path="/edit"
          element={
            <Suspense fallback={null}>
              <HubProvider>
                <EditorListPage />
              </HubProvider>
            </Suspense>
          }
        />
        <Route
          path="/edit/:id"
          element={
            <Suspense fallback={null}>
              <HubProvider>
                <EditorPage />
              </HubProvider>
            </Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/debug/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
