// Broken fonts and files give characters that nobody can see and some databases refuse.
export function clean(text: string): string {
  return text.toWellFormed().replaceAll(/[^\P{Cc}\t\n]/gu, '');
}

// Browsers write some signs as radicals that look the same, and no search finds those.
export function plain(text: string): string {
  return text.replaceAll(/[\u2E80-\u2FDF]/gu, (sign) => sign.normalize('NFKC'));
}
