import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { DebugPage } from "./debug/DebugPage";
import { SetupPage } from "./setup/SetupPage";

/** Client routes. The server answers every one of them with index.html. */
export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/debug/*" element={<DebugPage />} />
        <Route path="/setup" element={<SetupPage />} />
        <Route path="*" element={<Navigate to="/debug/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
