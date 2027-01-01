// Code stays as it is. A block may be open at the end, but messages are split so that it is not.
const code = /(?<block>```[^]*?(?:```|$))|(?<word>`[^`\n]+`)/gu;

const bold = '\u0001';

function prose(source: string): string {
  return source
    .replaceAll(/^ {0,3}#{1,6} +(?<title>.+?)(?: +#+)? *$/gmu, (_all, title: string) => {
      const plain = title.replaceAll(/\*\*|__/gu, '');
      return `${bold}${plain}${bold}`;
    })
    .replaceAll(
      /!?\[(?<label>[^\]\n]*)\]\((?<url>[^\s)]+)[^)\n]*\)/gu,
      (_all, label: string, url: string) =>
        label === '' || label === url ? url : `${label} (${url})`,
    )
    .replaceAll(/(?<sign>\*\*|__)(?=\S)(?<text>.+?)(?<=\S)\k<sign>/gu, `${bold}$<text>${bold}`)
    .replaceAll(/(?<![\w*])\*(?=[^\s*])(?<text>[^*\n]+?)(?<=\S)\*(?![\w*])/gu, '_$<text>_')
    .replaceAll(/~~(?=\S)(?<text>.+?)(?<=\S)~~/gu, '~$<text>~')
    .replaceAll(bold, '*');
}

/**
 * Turns Markdown into what WhatsApp shows. The result is never longer.
 * https://faq.whatsapp.com/539178204879377
 *
 * @param source - In Markdown.
 * @returns The same with the signs of WhatsApp. Links show their address.
 */
export function format(source: string): string {
  const clean = source.replaceAll(bold, '');
  let res = '';
  let from = 0;
  for (const found of clean.matchAll(code)) {
    res += prose(clean.slice(from, found.index));
    // WhatsApp would show the name of the language as a part of the code.
    res += found[0].replace(/^```[^\n`]*\n/u, '```\n');
    from = found.index + found[0].length;
  }
  return res + prose(clean.slice(from));
}
