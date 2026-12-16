import { Columns3, LayoutList, Link as LinkIcon, LogOut, Radar, User } from "lucide-react";
import { NavLink, Outlet, useNavigate } from "react-router";
import { signOut, useSession } from "../lib/auth";
import { cx } from "./ui";

const NAV = [
  { to: "/", label: "Jobs", icon: LayoutList, end: true },
  { to: "/add", label: "Add link", icon: LinkIcon, end: false },
  { to: "/board", label: "Board", icon: Columns3, end: false },
  { to: "/profile", label: "Profile", icon: User, end: false },
];

export function Wordmark({ light = true }: { light?: boolean }) {
  return (
    <span className={cx("inline-flex items-center gap-2 text-[19px] font-bold tracking-tight", light ? "text-white" : "text-post-600")}>
      <Radar className="size-6" strokeWidth={2.2} aria-hidden />
      Job Radar
    </span>
  );
}

export function Shell() {
  const { data } = useSession();
  const navigate = useNavigate();
  const initial = (data?.user.name || data?.user.email || "?").trim().charAt(0).toUpperCase();

  return (
    <div className="min-h-dvh pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 bg-post-600 text-white shadow-[0_1px_0_rgba(0,0,0,0.12),0_2px_8px_rgba(118,20,25,0.18)]">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4">
          <NavLink to="/" aria-label="Job Radar home" className="no-underline">
            <Wordmark />
          </NavLink>
          <nav aria-label="Main" className="hidden h-full items-stretch gap-1 md:flex">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  cx(
                    "flex items-center gap-1.5 border-b-[3px] px-3 pt-[3px] text-[15px] font-semibold no-underline transition-colors",
                    isActive ? "border-white text-white" : "border-transparent text-white/80 hover:text-white",
                  )
                }
              >
                <n.icon className="size-4" aria-hidden />
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden max-w-[16rem] truncate text-sm text-white/85 sm:block">{data?.user.email}</span>
            <span className="grid size-8 place-items-center rounded-full bg-white/15 text-sm font-bold" aria-hidden>
              {initial}
            </span>
            <button
              type="button"
              onClick={async () => {
                await signOut();
                navigate("/sign-in");
              }}
              className="grid size-9 place-items-center rounded text-white/85 hover:bg-white/10 hover:text-white"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="size-[18px]" />
            </button>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-6xl px-4 py-5 md:py-7">
        <Outlet />
      </main>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-post-800 bg-post-600 pb-[env(safe-area-inset-bottom)] md:hidden">
        <ul className="grid h-16 grid-cols-4">
          {NAV.map((n) => (
            <li key={n.to}>
              <NavLink
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  cx("flex h-full flex-col items-center justify-center gap-0.5 text-xs font-semibold no-underline", isActive ? "text-white" : "text-white/70")
                }
              >
                {({ isActive }) => (
                  <>
                    <span className={cx("grid h-7 w-12 place-items-center rounded-full transition-colors", isActive && "bg-white/18")}>
                      <n.icon className="size-5" aria-hidden />
                    </span>
                    {n.label}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
