/** Modelin yine de yazabildiği etiket satırlarını ("DURUM: ...") ve LaTeX karmaşıklık gösterimini temizler. */
export function cleanAnswer(text: string): string {
  return text
    .replace(/^[\s*_>#-]*(DURUM|ADIM)[\s*_]*:[^\n]*(\n|$)/gim, '')
    .replace(/\$([OΘΩ]\([^$\n]*\))\$/g, '$1')
    .replace(/\$([^\s$]{1,20})\$/g, '$1')
    .replace(/^\s+/, '');
}
