/** Keep recording order independent of list order, but compact the sequence on deletion. */
export function numberTakes(session) {
  const visible = session.takes.filter(take => take.origin !== 'generated');
  const rank = take => Number.isSafeInteger(take.number) && take.number > 0 ? take.number : Infinity;
  visible.sort((a,b) => rank(a) - rank(b) || (a.createdAt || '').localeCompare(b.createdAt || ''));
  visible.forEach((take, index) => { take.number = index + 1; });
  delete session.nextTakeNumber; // Discard the previous high-water mark in existing manifests.
  return session;
}
