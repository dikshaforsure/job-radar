# Job Radar design system

Source of truth for tokens: `apps/web/src/styles.css`. Shared components: `apps/web/src/components/ui.tsx`. The direction contract is in `apps/web/.impeccable/surfaces/src.md`.

## World: India Post
Job Radar is about letters that go out and replies that may never come back, so it borrows from the Indian postal system: a postal-red frame, inland-letter blue paper, and round postmark date stamps. The red frames the app and the blue holds the content. Violet is used only for dates.

**Mode:** Operate. People open it daily to scan, decide and track. That calls for restraint and density. Ornament appears only in the stamps, and each stamp carries a fact (a date and a status).

## Color
| Role | Token | Value | Use |
|---|---|---|---|
| Shell | `post-600` / `700` / `800` | #b3202a / #951a22 / #761419 | Header, mobile tab bar, active-tab underline. Never body text or buttons |
| Paper | `inland-0`…`700` | #fbfcfe → #33455b | The only neutral ramp: page (`inland-50`), cards (`inland-0`), borders (`200`/`300`), secondary text (`500`/`600`) |
| Ink | `ink` | #16233a | Body text and the primary button |
| Postmark | `postmark` / `-50` | #5a3f8f / #f1ecf8 | Date stamps, "fresh" badges, focus ring |
| Pass / Info / Fail | `pass`, `info`, `fail` (+`-50`) | #1d6b45, #8a5a00, #b3361b | Eligibility checks only: meets, needs info, doesn't meet |

Rules:
- Status color always comes with an icon and a word (`CHECK_STYLE`). Color never carries meaning alone.
- The primary action is ink on paper, never red, so red stays the frame.

## Type
- **Mukta** (400/500/600/700), self-hosted through @fontsource. It is designed for Devanagari and Latin, so Hindi names and places render cleanly.
- Body text is 15px/1.5. Small meta text is 13px. Card titles are 17px bold. Page titles (`PageTitle`) are 24px bold.
- Counts and dates use `.tnum` (tabular figures).

## Shape and space
- Cards: `radius-card` 6px, 1px `inland-200` border, no shadows. Depth comes from the paper-on-page contrast.
- Spacing follows Tailwind's 4px grid. Card padding is `p-4` (16px); rows in lists are spaced `space-y-3`.
- Touch targets are at least 40px (buttons `h-10`, `sm` is `h-9` and used only next to other controls).

## Signature: the postmark
`components/Postmark.tsx` draws an SVG circular cancellation stamp: a ring label ("FRESH", "APPLIED", "NO REPLY", "CLOSED"), the date in the centre, "JOB RADAR" along the bottom, and a speckle filter for the inked look.
- `tone="postmark"` (violet) marks freshness and when you applied.
- `tone="cancel"` (rust, with wavy cancel bars) marks bad news: likely ghosted, posting closed.
- It enters with `stamp-in` (260ms, a slight overshoot rotation). With reduced motion it appears without animation.
- One stamp per card at most. The stamp shows facts the card also states in words.

## Layout
- **Feed and job pages:** a single column, max 48rem. The filters fold behind a "Filters" button below 768px.
- **Board:** five columns at 1024px and wider. Below that, chip tabs show one column at a time.
- **Navigation:** in the red header on desktop; on phones a red bottom tab bar (Jobs, Add link, Board, Profile).

## States
- **Loading:** skeleton shimmer blocks shaped like the content.
- **Empty:** `Empty` with a title, one sentence and one action.
- **Error:** `Notice tone="fail"` with a "Try again" action.

## Copy
- Plain and direct: "Can you apply?", "Gaps to close", "I've applied, track it".
- Never claim more than the data shows. Unknown requirements say "Not stated"; missing profile data says "add info".
