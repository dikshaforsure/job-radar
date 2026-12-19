import { cx } from "./ui";

/** Adzuna's terms: each of their ads shows this label, at least 116 by 23 px, linked to their site. */
export function AdzunaLabel({ className }: { className?: string }) {
  return (
    <a
      href="https://www.adzuna.in/"
      target="_blank"
      rel="noopener noreferrer"
      className={cx("inline-flex h-7 min-w-[124px] items-center justify-center rounded border border-inland-300 bg-inland-0 px-2 text-[13px] font-semibold text-inland-700 no-underline hover:border-inland-400 hover:text-ink", className)}
    >
      Jobs by Adzuna
    </a>
  );
}
