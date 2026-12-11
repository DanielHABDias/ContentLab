export function numberTakes(session) {
  const visible = session.takes.filter(take => take.origin !== 'generated');
  const numbered = visible.filter(take => Number.isSafeInteger(take.number) && take.number > 0);
  let next = numbered.reduce((max, take) => Math.max(max, take.number + 1), Math.max(1, session.nextTakeNumber || 1));
  const unnumbered = visible.filter(take => !Number.isSafeInteger(take.number) || take.number < 1);
  unnumbered.sort((a,b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  for (const take of unnumbered) take.number = next++;
  session.nextTakeNumber = next;
  return session;
}

