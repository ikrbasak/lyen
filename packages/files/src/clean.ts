// Broken fonts and files give characters that nobody can see and some databases refuse.
export function clean(text: string): string {
  return text.toWellFormed().replaceAll(/[^\P{Cc}\t\n]/gu, '');
}
