import { QueryClient, useQuery } from "@tanstack/react-query";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { StrictMode, Suspense, lazy, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Navigate, useLocation } from "react-router";
import { RouterProvider } from "react-router/dom";
import "./styles.css";
import { Shell } from "./components/Shell";
import { Skeleton } from "./components/ui";
import { ApiError, api } from "./lib/api";
import { useSession } from "./lib/auth";
import type { ProfileResponse } from "./lib/types";
import { FeedPage } from "./pages/Feed";
import { SignInPage } from "./pages/SignIn";

// Less-visited screens load on demand so a phone on mobile data gets the feed first.
const JobPage = lazy(() => import("./pages/Job").then((m) => ({ default: m.JobPage })));
const BoardPage = lazy(() => import("./pages/Board").then((m) => ({ default: m.BoardPage })));
const AddLinkPage = lazy(() => import("./pages/AddLink").then((m) => ({ default: m.AddLinkPage })));
const ProfilePage = lazy(() => import("./pages/Profile").then((m) => ({ default: m.ProfilePage })));
const WelcomePage = lazy(() => import("./pages/Profile").then((m) => ({ default: m.WelcomePage })));
const QueuePage = lazy(() => import("./pages/Queue").then((m) => ({ default: m.QueuePage })));
const QueueItemPage = lazy(() => import("./pages/Queue").then((m) => ({ default: m.QueueItemPage })));
const AnswersPage = lazy(() => import("./pages/Answers").then((m) => ({ default: m.AnswersPage })));
const ConnectionsPage = lazy(() => import("./pages/Connections").then((m) => ({ default: m.ConnectionsPage })));
const SharePage = lazy(() => import("./pages/Share").then((m) => ({ default: m.SharePage })));
const CheckPage = lazy(() => import("./pages/Check").then((m) => ({ default: m.CheckPage })));
const FreshPage = lazy(() => import("./pages/Fresh").then((m) => ({ default: m.FreshPage })));
const InsightsPage = lazy(() => import("./pages/Insights").then((m) => ({ default: m.InsightsPage })));
const DirectoryPage = lazy(() => import("./pages/Directory").then((m) => ({ default: m.DirectoryPage })));
const CompaniesPage = lazy(() => import("./pages/Companies").then((m) => ({ default: m.CompaniesPage })));
const CompanyPage = lazy(() => import("./pages/Companies").then((m) => ({ default: m.CompanyPage })));
const ReferralsPage = lazy(() => import("./pages/Referrals").then((m) => ({ default: m.ReferralsPage })));
const AdminPage = lazy(() => import("./pages/Admin").then((m) => ({ default: m.AdminPage })));
const page = (el: ReactNode) => <Suspense fallback={<Loading />}>{el}</Suspense>;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      // Kept for a day so the last feed and board can be read offline (see persister below).
      gcTime: 24 * 3600_000,
      refetchOnWindowFocus: false,
      retry: (n, err) => !(err instanceof ApiError && err.status < 500) && n < 2,
    },
  },
});

function Loading() {
  return (
    <div className="mx-auto max-w-6xl space-y-3 px-4 py-8" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

/** Signed-in users only; without a profile they go to onboarding first. */
function RequireUser({ children }: { children: ReactNode }) {
  const { data, isPending } = useSession();
  const location = useLocation();
  const profile = useQuery({ queryKey: ["profile"], queryFn: () => api<ProfileResponse>("/profile"), enabled: !!data });
  if (isPending || (data && profile.isPending)) return <Loading />;
  if (!data) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  if (!profile.data?.profile && location.pathname !== "/welcome") return <Navigate to="/welcome" replace />;
  return <>{children}</>;
}

const router = createBrowserRouter([
  { path: "/sign-in", element: <SignInPage /> },
  // Public: no account needed.
  { path: "/check", element: page(<CheckPage />) },
  { path: "/fresh", element: page(<FreshPage />) },
  { path: "/fresh/:facet/:value", element: page(<FreshPage />) },
  { path: "/insights", element: page(<InsightsPage />) },
  { path: "/companies", element: page(<CompaniesPage />) },
  { path: "/directory", element: page(<DirectoryPage />) },
  { path: "/companies/:slug", element: page(<CompanyPage />) },
  {
    element: (
      <RequireUser>
        <Shell />
      </RequireUser>
    ),
    children: [
      { path: "/", element: <FeedPage /> },
      { path: "/welcome", element: page(<WelcomePage />) },
      { path: "/jobs/:id", element: page(<JobPage />) },
      { path: "/add", element: page(<AddLinkPage />) },
      { path: "/board", element: page(<BoardPage />) },
      { path: "/profile", element: page(<ProfilePage />) },
      { path: "/queue", element: page(<QueuePage />) },
      { path: "/queue/:id", element: page(<QueueItemPage />) },
      { path: "/answers", element: page(<AnswersPage />) },
      { path: "/connections", element: page(<ConnectionsPage />) },
      { path: "/share", element: page(<SharePage />) },
      { path: "/referrals", element: page(<ReferralsPage />) },
      { path: "/admin", element: page(<AdminPage />) },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
]);

// Offline reading: the feed, board, saved jobs and queue are mirrored to localStorage. Only the
// user's own lists; sign-out clears it (lib/auth). Public pages and admin data are never stored.
const PERSISTED = new Set(["feed", "applications", "saved", "queue", "profile"]);
const persister = createSyncStoragePersister({ storage: window.localStorage, key: "jobradar-cache" });

// The service worker makes the app installable (and a share target on Android). It caches only the app shell.
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => undefined));
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={{ persister, maxAge: 24 * 3600_000, buster: "v2", dehydrateOptions: { shouldDehydrateQuery: (q) => PERSISTED.has(String(q.queryKey[0])) && q.state.status === "success" } }}>
      <RouterProvider router={router} />
    </PersistQueryClientProvider>
  </StrictMode>,
);
