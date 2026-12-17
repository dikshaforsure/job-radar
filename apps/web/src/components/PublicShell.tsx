import type { ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { useSession } from "../lib/auth";
import { Wordmark } from "./Shell";
import { cx, linkButton } from "./ui";

/** Pages anyone can open without an account: the eligibility checker and fresh-jobs listings. */
export function PublicShell({ children }: { children: ReactNode }) {
  const { data } = useSession();
  const tab = ({ isActive }: { isActive: boolean }) => cx("flex items-center whitespace-nowrap border-b-[3px] px-1.5 pt-[3px] text-[15px] font-semibold no-underline sm:px-2", isActive ? "border-white text-white" : "border-transparent text-white/80 hover:text-white");
  return (
    <div className="min-h-dvh">
      <header className="bg-post-600 text-white">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4 sm:gap-5">
          <Link to={data ? "/" : "/check"} aria-label="Job Radar" className="shrink-0 no-underline">
            <Wordmark compact />
          </Link>
          <nav aria-label="Public" className="flex h-full items-stretch gap-2">
            <NavLink to="/check" className={tab}>
              Check a JD
            </NavLink>
            <NavLink to="/fresh" className={tab}>
              Fresh jobs
            </NavLink>
            <NavLink to="/directory" className={(a) => cx(tab(a), "max-sm:hidden")}>
              Who's hiring
            </NavLink>
            <NavLink to="/insights" className={(a) => cx(tab(a), "max-md:hidden")}>
              Market
            </NavLink>
            <NavLink to="/companies" className={(a) => cx(tab(a), "max-lg:hidden")}>
              Who replies
            </NavLink>
          </nav>
          <Link to={data ? "/" : "/sign-in"} className={cx(linkButton("secondary", "sm"), "ml-auto shrink-0 whitespace-nowrap border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white")}>
            {data ? "My feed" : "Sign in"}
          </Link>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-5xl px-4 py-6 md:py-10">
        {children}
      </main>
      <footer className="mx-auto max-w-5xl px-4 pb-10 text-[13px] text-inland-500">
        Job Radar reads official company job boards and never applies for you. Jobs link to the company's own page.
      </footer>
    </div>
  );
}
