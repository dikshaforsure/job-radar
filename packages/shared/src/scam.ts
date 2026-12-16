/**
 * Scam filter for job posts shared by the community (Telegram, paste, share target).
 * Pure rules, so every flag can be explained to the user and unit-tested.
 */
export interface ScamInput {
  text: string;
  /** The apply or posting URL, if any. */
  url?: string | null;
  companyName?: string | null;
}

export interface ScamResult {
  level: "ok" | "caution" | "block";
  score: number;
  reasons: string[];
}

const ATS_HOSTS = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|myworkdayjobs\.com|darwinbox\.(in|com)|keka\.com|zohorecruit\.(com|in)|freshteam\.com|successfactors\.(com|eu)|taleo\.net|icims\.com|recruitee\.com|teamtailor\.com|bamboohr\.com|jobvite\.com|docs\.google\.com|forms\.gle|oraclecloud\.com|eightfold\.ai|phenompeople\.com)$/i;
const SHORTENERS = /(^|\.)(bit\.ly|tinyurl\.com|t\.co|goo\.gl|cutt\.ly|rb\.gy|is\.gd|shorturl\.at|rebrand\.ly|ow\.ly|tiny\.cc|s\.id|linktr\.ee)$/i;
const FREE_MAIL = /\b[\w.+-]+@(gmail|yahoo|outlook|hotmail|rediffmail|ymail|protonmail|icloud)\.(com|in|co\.in)\b/i;

const FEE = /\b(registration|training|security|processing|joining|onboarding|laptop|kit|document(ation)?|verification|interview|certification|application)\s+(fee|fees|charges?|deposit|amount)\b|\b(refundable|security)\s+deposit\b|\bdeposit\s+(rs\.?|₹|inr)\s*\d|(rs\.?|₹|inr)\s*\d[\d,]*[^.]{0,30}\b(refundable|deposit)\b|\bpay\s+(rs\.?|₹|inr)?\s*\d[\d,]*\s*(to|for)\s+(register|join|confirm|book|receive)|\bfee\s+of\s+(rs\.?|₹|inr)/gi;
/** "We never charge a registration fee" is a good sign, not a scam. */
const NEGATED = /\b(never|no|not|don'?t|doesn'?t|won'?t|without|zero|free of)\b[^.]{0,25}$/i;

const RULES: { re: RegExp; points: number; reason: string }[] = [
  {
    re: /\b(placement|job)\s+guarantee(d)?\b|\b(100%|guaranteed)\s+(placement|job)\b|\b(buy|enrol+|enroll|join)\b[^.]{0,40}\b(course|bootcamp|certification program(me)?)\b|\bpaid\s+(certification|course|training|internship\s+program)/i,
    points: 40,
    reason: "Looks like a course or paid program sold as a job.",
  },
  {
    re: /\b(earn|income|salary)\b[^.]{0,20}(rs\.?|₹|inr)?\s*\d[\d,]*\s*(k\s*)?(per|\/|a)\s*(day|week)\b|\bwork\s+from\s+home\b[^.]{0,60}\bearn\b|\b(part[- ]time|data entry|typing)\b[^.]{0,60}\b(daily|weekly)\s+payout/i,
    points: 40,
    reason: "Promises daily or weekly earnings, a common scam pattern.",
  },
  {
    re: /\bonly\s+(on|via|through)?\s*(whatsapp|telegram|dm)\b|\b(whatsapp|telegram)\s+(only|me|us)\b|\bcontact\s+(on|via)\s+whatsapp\b|\bwa\.me\//i,
    points: 30,
    reason: "Asks you to apply over WhatsApp or Telegram instead of an official page.",
  },
  {
    re: /\b(urgent(ly)?\s+hiring|limited\s+seats|hurry|apply\s+immediately|last\s+\d+\s+seats)\b/i,
    points: 10,
    reason: "Pushes urgency.",
  },
];

function asksForFee(text: string): boolean {
  for (const m of text.matchAll(FEE)) {
    if (!NEGATED.test(text.slice(Math.max(0, m.index! - 40), m.index!))) return true;
  }
  return false;
}

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !["pvt", "ltd", "private", "limited", "inc", "technologies", "technology", "solutions", "india", "the", "labs", "software"].includes(w));

function hostOf(url: string | null | undefined): string | null {
  const m = url?.match(/^https?:\/\/(?:[^@/]*@)?([^/:?#]+)/i);
  return m ? m[1]!.toLowerCase().replace(/^www\./, "") : null;
}

/** Fresher CTC above this (LPA) is far outside the Indian market and worth a warning. */
const TOO_GOOD_LPA = 25;

export function checkScam(input: ScamInput): ScamResult {
  const text = input.text ?? "";
  const reasons: string[] = [];
  let score = 0;
  if (asksForFee(text)) {
    score += 80;
    reasons.push("Asks you to pay a fee or deposit. Real employers never charge candidates.");
  }
  for (const r of RULES) {
    if (r.re.test(text)) {
      score += r.points;
      reasons.push(r.reason);
    }
  }

  if (FREE_MAIL.test(text) && /\b(hr|recruit(er|ment)|hiring|talent|send (your )?(cv|resume))\b/i.test(text)) {
    score += 30;
    reasons.push("The recruiter uses a free email address, not a company one.");
  }

  const urls = [input.url, ...(text.match(/https?:\/\/[^\s)>"']+/gi) ?? [])].filter(Boolean) as string[];
  const hosts = [...new Set(urls.map(hostOf).filter(Boolean) as string[])];
  if (hosts.some((h) => SHORTENERS.test(h))) {
    score += 30;
    reasons.push("Uses a shortened link that hides where it goes.");
  }

  const applyHost = hostOf(input.url);
  if (applyHost && input.companyName && !ATS_HOSTS.test(applyHost) && !SHORTENERS.test(applyHost)) {
    const cw = words(input.companyName);
    const hostWords = applyHost.replace(/\.(com|in|co|io|ai|org|net|tech|dev|app)(\.[a-z]{2})?$/, "");
    if (cw.length && !cw.some((w) => hostWords.includes(w))) {
      score += 30;
      reasons.push(`The link goes to ${applyHost}, which doesn't match ${input.companyName}.`);
    }
  }

  const lpa = [...text.matchAll(/(\d{2,3}(?:\.\d)?)\s*(?:-|to)?\s*(?:\d{2,3}\s*)?(lpa|lakhs?\s+per\s+annum)/gi)].map((m) => Number(m[1]));
  if (/\bfresher|\b0\s*-\s*1\s*y|\bentry[- ]level|\bgraduate\b/i.test(text) && lpa.some((v) => v > TOO_GOOD_LPA)) {
    score += 30;
    reasons.push(`Offers more than ${TOO_GOOD_LPA} LPA to freshers, far above the market.`);
  }

  score = Math.min(100, score);
  return { level: score >= 70 ? "block" : score >= 30 ? "caution" : "ok", score, reasons };
}
