/**
 * Texto de publicação por plataforma. O YouTube usa os campos `description` e `tags` da embalagem
 * (como sempre foi); Meta (Instagram e Facebook) e TikTok têm os seus. `limit` é o teto de caracteres.
 */
export const PLATFORMS = [
  { id: 'youtube', label: 'YouTube', limit: 5000, tagsLabel: 'Tags (separadas por vírgula)' },
  { id: 'meta', label: 'Instagram e Facebook', limit: 2200, tagsLabel: 'Hashtags' },
  { id: 'tiktok', label: 'TikTok', limit: 2200, tagsLabel: 'Hashtags' },
];

export function platformCopy(packaging, id) {
  const source = id === 'youtube' ? packaging : packaging?.[id];
  return { description: source?.description || '', tags: source?.tags || '' };
}
