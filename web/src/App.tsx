import { lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { HubProvider } from "./hub/HubProvider";
import { AppProviders } from "./ui/AppProviders";
import { PageError } from "./ui/PageError";

/** A page loaded when opened. */
function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return lazy(() => load().then((m) => ({ default: m[name] })));
}

// Every page is loaded when opened, with the antd components it uses: phones that only view layouts never download
// the pages (and the components) only the PC uses.
const PairPage = page(() => import("./devices/PairPage"), "PairPage");
const LayoutsPage = page(() => import("./viewer/LayoutsPage"), "LayoutsPage");
const ViewerPage = page(() => import("./viewer/ViewerPage"), "ViewerPage");
const HomePage = page(() => import("./home/HomePage"), "HomePage");
const DebugPage = page(() => import("./debug/DebugPage"), "DebugPage");
const SetupPage = page(() => import("./setup/SetupPage"), "SetupPage");
const DevicesPage = page(() => import("./devices/DevicesPage"), "DevicesPage");
const EditorListPage = page(() => import("./editor/EditorListPage"), "EditorListPage");
const EditorPage = page(() => import("./editor/EditorPage"), "EditorPage");
const SettingsPage = page(() => import("./settings/SettingsPage"), "SettingsPage");

/** Suspense goes outside HubProvider, so the hub connects once the page is there to receive its first snapshot. */
function Lazy({ hub = false, children }: { hub?: boolean; children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary resetKey={pathname} fallback={(error) => <PageError error={error} />}>
      <Suspense fallback={null}>{hub ? <HubProvider>{children}</HubProvider> : children}</Suspense>
    </ErrorBoundary>
  );
}

/** Client routes. The server answers every one of them with index.html. */
export function App() {
  return (
    <BrowserRouter>
      <AppProviders>
        <Routes>
          <Route path="/" element={<Lazy><HomePage /></Lazy>} />
          <Route path="/debug/*" element={<Lazy><DebugPage /></Lazy>} />
          <Route path="/setup" element={<Lazy><SetupPage /></Lazy>} />
          <Route path="/settings" element={<Lazy><SettingsPage /></Lazy>} />
          <Route path="/devices" element={<Lazy><DevicesPage /></Lazy>} />
          <Route path="/pair" element={<Lazy><PairPage /></Lazy>} />
          <Route path="/view" element={<Lazy hub><LayoutsPage /></Lazy>} />
          <Route path="/view/:id" element={<Lazy hub><ViewerPage /></Lazy>} />
          <Route path="/edit" element={<Lazy hub><EditorListPage /></Lazy>} />
          <Route path="/edit/:id" element={<Lazy hub><EditorPage /></Lazy>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppProviders>
    </BrowserRouter>
  );
}
