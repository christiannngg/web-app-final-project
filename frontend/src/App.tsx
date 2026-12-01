import { useEffect } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";

import { GuestOnly, RequireAdmin, RequireAuth } from "./components/auth/RouteGuards";
import { AppShell } from "./components/layout/AppShell";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { ToastRegion } from "./components/ui/ToastRegion";
import { Account } from "./pages/Account";
import { FeedbackDemo } from "./pages/FeedbackDemo";
import { Home } from "./pages/Home";
import { Login } from "./pages/Login";
import { Moderation } from "./pages/Moderation";
import { NotFound } from "./pages/NotFound";
import { Register } from "./pages/Register";
import { useAuthStore } from "./stores/authStore";

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Home />} />
        <Route element={<GuestOnly />}>
          <Route path="login" element={<Login />} />
          <Route path="register" element={<Register />} />
        </Route>
        <Route element={<RequireAuth />}>
          <Route path="account" element={<Account />} />
          <Route element={<RequireAdmin />}>
            <Route path="moderation" element={<Moderation />} />
          </Route>
        </Route>
        <Route path="feedback-demo" element={<FeedbackDemo />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  const restore = useAuthStore((s) => s.restore);
  // The access token lives in memory, so after a reload ask the API for a new one.
  useEffect(() => {
    void restore();
  }, [restore]);

  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
      <ToastRegion />
    </ErrorBoundary>
  );
}
