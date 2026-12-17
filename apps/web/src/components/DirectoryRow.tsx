import { ExternalLink } from "lucide-react";
import { EMPLOYER_TYPE_LABEL, volumeText, wherePlace } from "../lib/directory";
import type { DirectoryCompany } from "../lib/types";
import { Tag } from "./ui";

/** One company row: who they are, where and what they hire for, and how Job Radar covers them. */
export function DirectoryRow({ c, reasons }: { c: DirectoryCompany; reasons?: string[] }) {
  const volume = volumeText(c);
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-64">
        <p className="font-bold leading-snug text-ink">{c.name}</p>
        <p className="text-sm text-inland-600">
          {EMPLOYER_TYPE_LABEL[c.employerType] ?? "Company"}
          {c.sector ? ` · ${c.sector}` : ""} · {wherePlace(c)}
        </p>
        {reasons?.length ? (
          <p className="mt-1 text-sm text-inland-700">{reasons.join(" · ")}</p>
        ) : c.roleHints.length ? (
          <p className="mt-1 text-sm text-inland-700">Hires for {c.roleHints.slice(0, 5).join(", ")}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {c.hiresFreshers === true && <Tag tone="pass">Hires freshers</Tag>}
        {volume && <span className="tnum text-[13px] text-inland-500">{volume}</span>}
        {c.tracked ? (
          <Tag tone="postmark">{c.openJobs ? `${c.openJobs} open on the radar` : "On the radar"}</Tag>
        ) : c.linkOnly ? (
          <Tag>Link only</Tag>
        ) : null}
        <a
          href={c.careersUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] px-2 text-sm font-medium text-ink underline-offset-2 hover:underline"
        >
          Careers page <ExternalLink size={14} aria-hidden />
          <span className="sr-only">(opens {c.name}'s site in a new tab)</span>
        </a>
      </div>
    </li>
  );
}

