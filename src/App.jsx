import { Suspense, lazy, useEffect, useRef } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext.jsx";
import { SlipProvider } from "./context/SlipContext.jsx";
import { ToastStack } from "./components/UI.jsx";
import AppShell from "./components/AppShell.jsx";

// Route-level code splitting so mobile users only download the active screen
const LandingPage = lazy(() => import("./pages/LandingPage.jsx"));
const LoginPage = lazy(() => import("./pages/LoginPage.jsx"));
const RegisterPage = lazy(() => import("./pages/RegisterPage.jsx"));
const ForgotPasswordPage = lazy(() => import("./pages/ForgotPasswordPage.jsx"));
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage.jsx"));
const LegalPage = lazy(() => import("./pages/LegalPage.jsx"));
const MatchesPage = lazy(() => import("./pages/MatchesPage.jsx"));
const MatchDetailPage = lazy(() => import("./pages/MatchDetailPage.jsx"));
const GeneratorPage = lazy(() => import("./pages/GeneratorPage.jsx"));
const TicketsPage = lazy(() => import("./pages/TicketsPage.jsx"));
const LeaguesPage = lazy(() => import("./pages/LeaguesPage.jsx"));
const VipPage = lazy(() => import("./pages/VipPage.jsx"));
const StrategiesPage = lazy(() => import("./pages/StrategiesPage.jsx"));
const ProfilePage = lazy(() => import("./pages/ProfilePage.jsx"));

const savedScrollByRoute = new Map();

function ScrollManager() {
  const location = useLocation();
  const navType = useNavigationType();
  const prevPathRef = useRef(location.pathname);
  const fullKeyRef = useRef(`${location.pathname}${location.search}`);
  fullKeyRef.current = `${location.pathname}${location.search}`;

  useEffect(() => {
    const onScroll = () => {
      savedScrollByRoute.set(fullKeyRef.current, window.scrollY);
      savedScrollByRoute.set(location.pathname, window.scrollY);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [location.pathname]);

  useEffect(() => {
    const pathnameChanged = prevPathRef.current !== location.pathname;
    prevPathRef.current = location.pathname;
    if (!pathnameChanged) return;

    const shouldRestore = navType === "POP" || Boolean(location.state?.restoreScroll);
    if (shouldRestore) {
      const targetY =
        savedScrollByRoute.get(`${location.pathname}${location.search}`) ??
        savedScrollByRoute.get(location.pathname) ??
        0;
      requestAnimationFrame(() => {
        window.scrollTo({ top: targetY, left: 0, behavior: "instant" });
      });
    } else {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }, [location.pathname, location.search, location.state, navType]);

  return null;
}

function FullScreenSpinner() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#EDF1F6] dark:bg-[#12141C]" aria-busy="true">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#374DF5] border-t-transparent" />
    </div>
  );
}

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullScreenSpinner />;
  if (!user) {
    return (
      <Navigate
        to="/login"
        state={{ from: `${location.pathname}${location.search}` }}
        replace
      />
    );
  }
  return children;
}

function AppRoutes() {
  const { toasts, dismissToast } = useAuth();
  return (
    <>
      <ScrollManager />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      <Suspense fallback={<FullScreenSpinner />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/terms" element={<LegalPage type="terms" />} />
          <Route path="/privacy" element={<LegalPage type="privacy" />} />

          <Route
            path="/app"
            element={
              <ProtectedRoute>
                <AppShell />
              </ProtectedRoute>
            }
          >
            <Route index element={<MatchesPage />} />
            <Route path="match/:id" element={<MatchDetailPage />} />
            <Route path="generator" element={<GeneratorPage />} />
            <Route path="strategies" element={<StrategiesPage />} />
            <Route path="tickets" element={<TicketsPage />} />
            <Route path="leagues" element={<LeaguesPage />} />
            <Route path="vip" element={<VipPage />} />
            <Route path="profile" element={<ProfilePage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <SlipProvider>
          <AppRoutes />
        </SlipProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
