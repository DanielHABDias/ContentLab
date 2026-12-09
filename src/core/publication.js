/** Data local de hoje em AAAA-MM-DD (o criador agenda pelo calendário dele, não em UTC). */
export function localToday(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/**
 * Estado derivado do registro manual de publicação, sem gravar nada:
 * 'none' (em produção), 'scheduled' (marcado com data depois de hoje) ou 'published'.
 * Datas AAAA-MM-DD comparam como texto; quando o dia chega, vira 'published' sozinho.
 */
export function publicationState(publication, today = localToday()) {
  if (!publication?.published) return 'none';
  const date = String(publication.publishedAt || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date > today ? 'scheduled' : 'published';
}
