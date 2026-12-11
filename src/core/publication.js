/** Data local de hoje em AAAA-MM-DD (o criador agenda pelo calendário dele, não em UTC). */
export function localToday(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const BRASILIA = 'America/Sao_Paulo';
const parts = new Intl.DateTimeFormat('en', {timeZone:BRASILIA, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
const offset = new Intl.DateTimeFormat('en', {timeZone:BRASILIA, timeZoneName:'longOffset'});
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

export function publicationParts(value) {
  const bare = String(value || '');
  if (dayPattern.test(bare)) return { date:bare, time:'' };
  const instant = bare.includes('T') ? new Date(bare) : new Date(NaN);
  if (Number.isNaN(+instant)) return { date:'', time:'' };
  const p = Object.fromEntries(parts.formatToParts(instant).map(({type,value})=>[type,value]));
  return {date:`${p.year}-${p.month}-${p.day}`,time:`${p.hour}:${p.minute}`};
}

export const publicationToday = (now = new Date()) => publicationParts(now.toISOString()).date;

export function publicationAt(date, time) {
  if (!dayPattern.test(date) || !timePattern.test(time)) throw new Error('Informe data e horário de publicação válidos.');
  const probe = new Date(`${date}T${time}:00Z`);
  if (Number.isNaN(+probe) || probe.toISOString().slice(0,10)!==date) throw new Error('Informe uma data de publicação válida.');
  const zone=offset.formatToParts(probe).find(part=>part.type==='timeZoneName').value.slice(3)||'+00:00';
  return `${date}T${time}:00${zone}`;
}

/** Datas antigas viram publicadas no dia; agendamentos com horário esperam a hora. */
export function publicationState(publication, today = publicationToday(), now = new Date()) {
  if (!publication?.published) return 'none';
  const {date, time} = publicationParts(publication.publishedAt);
  if (date > today) return 'scheduled';
  if (date===today && time && today===publicationToday(now) && Date.parse(publication.publishedAt)>+now) return 'scheduled';
  return 'published';
}
