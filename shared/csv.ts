export const csvCell = (value: unknown) => {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^(?:\s*[=+\-@]|[\t\r\n])/.test(text))
    text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};
