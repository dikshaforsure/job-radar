/**
 * Form filling, kept free of chrome.* APIs so it can be tested on plain pages.
 *
 * Rules that never bend:
 *  - nothing here submits a form, clicks a submit button or presses Enter;
 *  - sensitive questions (gender, caste, religion, disability, DOB, IDs, salary history…) are skipped;
 *  - anything filled with less than full confidence is outlined for the user to check.
 */

export interface AutofillData {
  fields: Record<string, string | number | null>;
  answers: { key: string; question: string; answer: string }[];
}

export interface FillReport {
  filled: { label: string; key: string; confidence: number }[];
  uncertain: { label: string; key: string; confidence: number }[];
  skippedSensitive: string[];
  resumeAttached: boolean;
}

export const SENSITIVE =
  /\b(gender|sex|pronouns?|race|racial|ethnic(ity)?|caste|category \(sc|religio(n|us)|disab(led|ility)|handicap|veteran|military status|date of birth|birth ?date|\bdob\b|age|marital|married|aadh?aa?r|pan( card| number)?|passport|national id|social security|ssn|current (ctc|salary|compensation)|salary history|previous (salary|ctc)|last drawn|sexual orientation|nationality|citizenship|criminal|convict)\b/i;

const FIELD_RULES: { key: string; re: RegExp; autocomplete?: string[] }[] = [
  { key: "firstName", re: /\b(first|given|fore)\s*name\b/i, autocomplete: ["given-name"] },
  { key: "lastName", re: /\b(last|family|sur)\s*name\b|\bsurname\b/i, autocomplete: ["family-name"] },
  { key: "fullName", re: /^\s*(full\s*)?name\s*\*?\s*$|\b(your|candidate|applicant|full)\s+name\b/i, autocomplete: ["name"] },
  { key: "email", re: /\be-?mail\b/i, autocomplete: ["email"] },
  { key: "phone", re: /\b(phone|mobile|contact)\s*(number|no\.?)?\b|\bwhatsapp number\b/i, autocomplete: ["tel", "tel-national"] },
  { key: "linkedin", re: /linked\s*in/i },
  { key: "github", re: /git\s*hub/i },
  { key: "portfolio", re: /\b(portfolio|personal (website|site)|website|blog)\b/i, autocomplete: ["url"] },
  { key: "city", re: /\b(current\s+)?(city|location)\b|where (are you|do you) (based|live)/i, autocomplete: ["address-level2"] },
  { key: "institution", re: /\b(college|university|institut(e|ion)|school)\b/i },
  { key: "degree", re: /\b(degree|qualification)\b/i },
  { key: "branch", re: /\b(branch|major|discipline|speciali[sz]ation|stream|field of study)\b/i },
  { key: "batch", re: /\b(graduation|passing|passout|pass-out)\s*year\b|\bbatch\b|year of (graduation|passing)/i },
  { key: "cgpa", re: /\b(cgpa|gpa|cpi|grade point)\b/i },
];

/** Fields about someone else: never put the user's own name, email or phone in them. */
export const OTHER_PERSON = /\b(referr(er|al|ed by)|referee|reference|emergency|guardian|parent|father|mother|spouse|manager|supervisor|recommend(er|ation)|hr contact|point of contact)\b/i;

const ANSWER_RULES: { key: string; re: RegExp }[] = [
  { key: "notice_period", re: /notice period|when can you (start|join)|earliest (start|joining)/i },
  { key: "relocate", re: /relocat/i },
  { key: "expected_ctc", re: /expected (ctc|salary|compensation|stipend)/i },
  { key: "why_company", re: /why (do you want|are you interested|would you like|.*join)|what (interests|excites) you/i },
  { key: "work_auth_india", re: /authori[sz]ed to work|work authori[sz]ation|right to work|require (visa )?sponsorship/i },
];

type Fillable = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** Best human-readable label for a control: <label for>, wrapping label, aria, Google Forms heading, nearby text. */
export function labelFor(el: Element): string {
  const doc = el.ownerDocument;
  const id = el.getAttribute("id");
  if (id) {
    const l = doc.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (l) return clean(l.textContent);
  }
  const wrap = el.closest("label");
  if (wrap) return clean(wrap.textContent);
  const aria = el.getAttribute("aria-label");
  if (aria) return clean(aria);
  const by = el.getAttribute("aria-labelledby");
  if (by) {
    const t = by.split(/\s+/).map((x) => doc.getElementById(x)?.textContent ?? "").join(" ");
    if (clean(t)) return clean(t);
  }
  const gItem = el.closest('[role="listitem"]');
  const gHead = gItem?.querySelector('[role="heading"]');
  if (gHead) return clean(gHead.textContent);
  let node: Element | null = el.parentElement;
  for (let i = 0; i < 4 && node; i++, node = node.parentElement) {
    const t = node.querySelector("label, legend, .application-label, [class*='label' i], [class*='question' i]");
    if (t && !t.contains(el) && clean(t.textContent)) return clean(t.textContent);
  }
  return clean(el.getAttribute("placeholder"));
}

function hints(el: Element) {
  return [el.getAttribute("name"), el.getAttribute("id"), el.getAttribute("placeholder")].filter(Boolean).join(" ").replace(/[_\-[\]]+/g, " ");
}

function isVisible(el: HTMLElement) {
  if (el.hidden || el.getAttribute("type") === "hidden" || el.getAttribute("aria-hidden") === "true") return false;
  const s = el.ownerDocument.defaultView?.getComputedStyle(el);
  return !s || (s.display !== "none" && s.visibility !== "hidden");
}

/** Set a value the way a user would, so React/Vue forms see the change. */
export function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  el.focus();
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.blur();
}

function chooseOption(sel: HTMLSelectElement, value: string): number {
  const v = value.toLowerCase();
  const opts = [...sel.options].filter((o) => o.value !== "");
  const exact = opts.find((o) => clean(o.text).toLowerCase() === v || o.value.toLowerCase() === v);
  const loose = exact ?? opts.find((o) => clean(o.text).toLowerCase().includes(v) || v.includes(clean(o.text).toLowerCase()));
  if (!loose) return 0;
  sel.value = loose.value;
  sel.dispatchEvent(new Event("change", { bubbles: true }));
  return exact ? 1 : 0.7;
}

export function matchKey(label: string, el: Element, data: AutofillData): { key: string; value: string; confidence: number } | null {
  const ac = (el.getAttribute("autocomplete") ?? "").toLowerCase();
  const aboutSomeoneElse = OTHER_PERSON.test(label);
  for (const r of FIELD_RULES) {
    const v = data.fields[r.key];
    if (v == null || v === "") continue;
    if (aboutSomeoneElse) break;
    if (r.autocomplete?.includes(ac)) return { key: r.key, value: String(v), confidence: 1 };
    if (r.re.test(label)) return { key: r.key, value: String(v), confidence: 1 };
  }
  for (const r of aboutSomeoneElse ? [] : FIELD_RULES) {
    const v = data.fields[r.key];
    if (v != null && v !== "" && r.re.test(hints(el))) return { key: r.key, value: String(v), confidence: 0.85 };
  }
  for (const r of ANSWER_RULES) {
    if (!r.re.test(label)) continue;
    const a = data.answers.find((x) => x.key === r.key && x.answer);
    if (a) return { key: r.key, value: a.answer, confidence: 0.75 };
  }
  // A custom saved question with the same wording.
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
  const a = data.answers.find((x) => x.answer && norm(x.question) && norm(label).startsWith(norm(x.question)));
  if (a) return { key: a.key, value: a.answer, confidence: 0.75 };
  return null;
}

const MARK = "data-jobradar";

function outline(el: HTMLElement, sure: boolean) {
  el.setAttribute(MARK, sure ? "filled" : "check");
  el.style.outline = sure ? "2px solid #2f7d4f" : "3px solid #d58a00";
  el.style.outlineOffset = "1px";
  if (!sure) el.title = "Filled by Job Radar: please check this answer";
}

/** Fill every recognised field in `root`. Returns what was done; never submits. */
export function fillForm(root: Document | Element, data: AutofillData): FillReport {
  const report: FillReport = { filled: [], uncertain: [], skippedSensitive: [], resumeAttached: false };
  const controls = [...root.querySelectorAll<Fillable>("input, textarea, select")].filter((el) => {
    const t = (el.getAttribute("type") ?? "text").toLowerCase();
    return !["hidden", "submit", "button", "reset", "image", "file", "checkbox", "radio", "password"].includes(t) && isVisible(el) && !el.disabled && !(el as HTMLInputElement).readOnly;
  });
  for (const el of controls) {
    const label = labelFor(el);
    if (SENSITIVE.test(label) || SENSITIVE.test(hints(el))) {
      report.skippedSensitive.push(label || hints(el));
      continue;
    }
    if ((el as HTMLInputElement).value && el.getAttribute(MARK) == null) continue; // don't overwrite what the user typed
    const m = matchKey(label, el, data);
    if (!m) continue;
    let confidence = m.confidence;
    if (el instanceof HTMLSelectElement) {
      const c = chooseOption(el, m.value);
      if (!c) continue;
      confidence = Math.min(confidence, c);
    } else setValue(el, m.value);
    const entry = { label, key: m.key, confidence };
    if (confidence >= 0.8) report.filled.push(entry);
    else report.uncertain.push(entry);
    outline(el, confidence >= 0.8);
  }
  // Yes/No radio questions with a saved yes/no answer (relocation, work authorisation).
  const groups = new Map<string, HTMLInputElement[]>();
  for (const r of root.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
    if (!r.name) continue;
    groups.set(r.name, [...(groups.get(r.name) ?? []), r]);
  }
  for (const radios of groups.values()) {
    if (radios.some((r) => r.checked)) continue;
    const fieldset = radios[0]!.closest("fieldset");
    const question = clean(fieldset?.querySelector("legend")?.textContent) || labelFor(radios[0]!.closest("div, li") ?? radios[0]!);
    if (SENSITIVE.test(question)) {
      report.skippedSensitive.push(question);
      continue;
    }
    const m = ANSWER_RULES.find((r) => r.re.test(question));
    const ans = m && data.answers.find((a) => a.key === m.key)?.answer;
    const yn = ans?.trim().match(/^(yes|no)\b/i)?.[1]?.toLowerCase();
    if (!yn) continue;
    const pick = radios.find((r) => new RegExp(`^${yn}\\b`, "i").test(labelFor(r) || r.value));
    if (!pick) continue;
    pick.click();
    report.uncertain.push({ label: question, key: m!.key, confidence: 0.75 });
    outline(pick.parentElement ?? pick, false);
  }
  return report;
}

/** The resume upload control, if the form has one. */
export function findResumeInput(root: Document | Element): HTMLInputElement | null {
  const files = [...root.querySelectorAll<HTMLInputElement>('input[type="file"]')];
  return files.find((f) => /resume|cv|curriculum/i.test(`${labelFor(f)} ${hints(f)}`)) ?? (files.length === 1 ? files[0]! : null);
}

export function attachFile(input: HTMLInputElement, file: File): boolean {
  try {
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  } catch {
    return false;
  }
}

const CONFIRM_TEXT = /thank(s| you) for (applying|your application|your interest)|application (has been |was )?(submitted|received)|we('ve| have) received your application|your response has been recorded|successfully (applied|submitted)/i;
const CONFIRM_URL = /\/(confirmation|thank-?you|thanks|submitted|success)(\/|$|\?)|[#?&](confirmation|submitted)\b/i;

/** True on the page an ATS shows after a successful submit. */
export function isConfirmationPage(doc: Document, url: string): boolean {
  if (CONFIRM_URL.test(url)) return true;
  const text = (doc.body?.innerText ?? doc.body?.textContent ?? "").slice(0, 20000);
  const hasForm = !!doc.querySelector('form input[type="email"], form textarea, form input[type="file"]');
  return CONFIRM_TEXT.test(text) && !hasForm;
}
