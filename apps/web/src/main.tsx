import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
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
const AdminPage = lazy(() => import("./pages/Admin").then((m) => ({ default: m.AdminPage })));
const page = (el: ReactNode) => <Suspense fallback={<Loading />}>{el}</Suspense>;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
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
      { path: "/admin", element: page(<AdminPage />) },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
