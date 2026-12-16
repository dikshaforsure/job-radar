import { CircleCheck, CircleQuestionMark, CircleX, Info, LoaderCircle, Minus } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
export { cx };

type Variant = "primary" | "secondary" | "ghost" | "danger";
const VARIANT: Record<Variant, string> = {
  primary: "bg-ink text-white hover:bg-inland-700 active:bg-ink disabled:bg-inland-300",
  secondary: "bg-inland-0 text-ink border border-inland-300 hover:border-inland-400 hover:bg-inland-50 disabled:text-inland-400",
  ghost: "text-inland-700 hover:bg-inland-100 hover:text-ink disabled:text-inland-300",
  danger: "bg-inland-0 text-fail border border-inland-300 hover:border-fail hover:bg-fail-50",
};

export function Button({
  variant = "secondary",
  size = "md",
  loading,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md"; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-card)] font-semibold transition-colors duration-150 disabled:cursor-not-allowed",
        size === "sm" ? "h-8 px-2.5 text-sm" : "h-10 px-4 text-[15px]",
        VARIANT[variant],
        className,
      )}
    >
      {loading && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export const linkButton = (variant: Variant = "secondary", size: "sm" | "md" = "md") =>
  cx(
    "inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-card)] font-semibold no-underline transition-colors duration-150",
    size === "sm" ? "h-8 px-2.5 text-sm" : "h-10 px-4 text-[15px]",
    VARIANT[variant],
  );

/** Full width unless the caller sets its own width. */
const width = (className?: string) => (className && /(^|\s)(sm:|md:)?w-/.test(className) ? "" : "w-full");
const control =
  "rounded-[var(--radius-card)] border border-inland-300 bg-inland-0 px-3 text-[15px] text-ink placeholder:text-inland-400 hover:border-inland-400 focus:border-postmark focus:outline-none focus:ring-2 focus:ring-postmark/20 disabled:bg-inland-50 aria-invalid:border-fail";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(control, width(props.className), "h-10", props.className)} />;
}
export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(control, width(props.className), "h-10 pr-8", props.className)} />;
}
export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(control, width(props.className), "py-2 leading-relaxed", props.className)} />;
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1 block text-sm font-semibold text-inland-700">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-sm text-fail">{error}</span> : hint ? <span className="mt-1 block text-sm text-inland-500">{hint}</span> : null}
    </label>
  );
}

export function Panel({ children, className, as: Tag = "section" }: { children: ReactNode; className?: string; as?: "section" | "div" | "article" }) {
  return <Tag className={cx("rounded-[var(--radius-card)] border border-inland-200 bg-inland-0", className)}>{children}</Tag>;
}

export function Notice({ tone = "info", children, action }: { tone?: "info" | "fail" | "pass" | "plain"; children: ReactNode; action?: ReactNode }) {
  const map = {
    info: "bg-info-50 text-info border-info/25",
    fail: "bg-fail-50 text-fail border-fail/25",
    pass: "bg-pass-50 text-pass border-pass/25",
    plain: "bg-inland-100 text-inland-700 border-inland-200",
  } as const;
  return (
    <div role={tone === "fail" ? "alert" : "status"} className={cx("flex items-start gap-2 rounded-[var(--radius-card)] border px-3 py-2 text-sm", map[tone])}>
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

export type CheckState = "pass" | "fail" | "unknown" | "na";
export const CHECK_STYLE: Record<CheckState, { icon: typeof CircleCheck; text: string; bg: string; word: string }> = {
  pass: { icon: CircleCheck, text: "text-pass", bg: "bg-pass-50", word: "Meets" },
  fail: { icon: CircleX, text: "text-fail", bg: "bg-fail-50", word: "Doesn't meet" },
  unknown: { icon: CircleQuestionMark, text: "text-info", bg: "bg-info-50", word: "Add info" },
  na: { icon: Minus, text: "text-inland-400", bg: "bg-inland-50", word: "Not stated" },
};

export function CheckIcon({ state, className }: { state: CheckState; className?: string }) {
  const S = CHECK_STYLE[state];
  return <S.icon className={cx("size-4 shrink-0", S.text, className)} aria-label={S.word} />;
}

export function Tag({ children, tone = "plain", className }: { children: ReactNode; tone?: "plain" | "pass" | "fail" | "info" | "postmark"; className?: string }) {
  const map = {
    plain: "bg-inland-100 text-inland-700",
    pass: "bg-pass-50 text-pass",
    fail: "bg-fail-50 text-fail",
    info: "bg-info-50 text-info",
    postmark: "bg-postmark-50 text-postmark",
  } as const;
  return <span className={cx("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[13px] font-medium leading-5", map[tone], className)}>{children}</span>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("skeleton", className)} aria-hidden />;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-dashed border-inland-300 bg-inland-0 px-5 py-8 text-center">
      <p className="text-base font-semibold text-ink">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-inland-600">{children}</div>}
      {action && <div className="mt-4 flex justify-center gap-2">{action}</div>}
    </div>
  );
}

export function PageTitle({ children, sub, right }: { children: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[22px] font-bold leading-tight text-ink text-balance">{children}</h1>
        {sub && <p className="mt-0.5 text-sm text-inland-600">{sub}</p>}
      </div>
      {right}
    </div>
  );
}
