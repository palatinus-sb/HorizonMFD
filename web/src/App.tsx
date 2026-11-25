import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { DebugPage } from "./debug/DebugPage";
import { DevicesPage } from "./devices/DevicesPage";
import { PairPage } from "./devices/PairPage";
import { HubProvider } from "./hub/HubProvider";
import { SetupPage } from "./setup/SetupPage";
import { LayoutsPage } from "./viewer/LayoutsPage";
import { ViewerPage } from "./viewer/ViewerPage";

/** Client routes. The server answers every one of them with index.html. */
export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/debug/*" element={<DebugPage />} />
        <Route path="/setup" element={<SetupPage />} />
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
        <Route path="*" element={<Navigate to="/debug/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
