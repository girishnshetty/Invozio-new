export const escapeHTML = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
export const invoicePrice = (value: number) => new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value) || 0);
export const invoiceImage = (url?: string) => url && /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(url) ? escapeHTML(url) : '';

/** Indian currency wording, including paise, without rounding away a balance. */
export function invoiceAmountInWords(value: number): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const words = (n: number): string => {
    if (!n) return '';
    if (n < 20) return ones[n];
    if (n < 100) return [tens[Math.floor(n / 10)], words(n % 10)].filter(Boolean).join(' ');
    for (const [unit, name] of [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']] as const) {
      if (n >= unit) return [words(Math.floor(n / unit)), name, words(n % unit)].filter(Boolean).join(' ');
    }
    return '';
  };
  const paise = Math.round(Math.abs(Number(value) || 0) * 100);
  const amount = Math.floor(paise / 100);
  return `${value < 0 ? 'Minus ' : ''}${words(amount) || 'Zero'} Rupees${paise % 100 ? ` and ${words(paise % 100)} Paise` : ''} Only`;
}
