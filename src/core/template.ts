export interface TemplateValues {
  author: string;
  authorEmail: string;
  ago: string;
  agoOrDate: string;
  date: string;
  message: string;
  sha: string;
}

export function renderTemplate(format: string, values: TemplateValues): string {
  return format.replace(/\$\{(\w+)\}/g, (match, key: string) =>
    Object.hasOwn(values, key) ? values[key as keyof TemplateValues] : match,
  );
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= 1) return "…";
  let end = max - 1;
  if (/[\uD800-\uDBFF]/.test(text[end - 1]!)) end--;
  return text.slice(0, end) + "…";
}

export function usesToken(format: string, token: keyof TemplateValues): boolean {
  return format.includes(`\${${token}}`);
}
