import { useEffect } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";

import { GuestOnly, RequireAdmin, RequireAuth } from "./components/auth/RouteGuards";
import { AppShell } from "./components/layout/AppShell";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { ToastRegion } from "./components/ui/ToastRegion";
import { Account } from "./pages/Account";
import { DeckDetail } from "./pages/DeckDetail";
import { Decks } from "./pages/Decks";
import { Generate } from "./pages/Generate";
import { FeedbackDemo } from "./pages/FeedbackDemo";
import { Home } from "./pages/Home";
import { Login } from "./pages/Login";
import { Moderation } from "./pages/Moderation";
import { NotFound } from "./pages/NotFound";
import { Import } from "./pages/Import";
import { Progress } from "./pages/Progress";
import { PublicDeck } from "./pages/PublicDeck";
import { Register } from "./pages/Register";
import { Study } from "./pages/Study";
import { Unsubscribe } from "./pages/Unsubscribe";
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
          <Route path="decks" element={<Decks />} />
          <Route path="decks/:deckId" element={<DeckDetail />} />
          <Route path="decks/:deckId/study" element={<Study />} />
          <Route path="study" element={<Study />} />
          <Route path="progress" element={<Progress />} />
          <Route path="import" element={<Import />} />
          <Route path="generate" element={<Generate />} />
          <Route path="account" element={<Account />} />
          <Route element={<RequireAdmin />}>
            <Route path="moderation" element={<Moderation />} />
          </Route>
        </Route>
        <Route path="s/:slug" element={<PublicDeck />} />
        <Route path="unsubscribe" element={<Unsubscribe />} />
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
