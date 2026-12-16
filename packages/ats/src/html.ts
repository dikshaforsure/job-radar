const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "'", lsquo: "'",
  rdquo: '"', ldquo: '"', hellip: "…", bull: "•", middot: "·", rupee: "₹", inr: "₹",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

/**
 * Turn job-description HTML into readable plain text. The app renders this text, never the
 * third-party HTML, so there is nothing to sanitize at display time.
 */
export function htmlToText(html: string): string {
  let s = html;
  // Greenhouse returns HTML that is itself entity-escaped.
  if (/&lt;[a-z/]/i.test(s) && !/<[a-z/]/i.test(s)) s = decodeEntities(s);
  s = s
    .replace(/<(script|style|noscript|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<\/(p|div|h[1-6]|ul|ol|li|tr|section)>/gi, "\n")
    .replace(/<\/?(strong|b|em|i|u|span|a|code|small|sup|sub|mark)\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);
  return s
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
