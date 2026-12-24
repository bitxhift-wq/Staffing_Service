export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
}

export function sanitizeFilename(filename: string): string {
  const base = filename.replace(/[/\\]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_')
  return base.slice(0, 120) || 'file'
}
