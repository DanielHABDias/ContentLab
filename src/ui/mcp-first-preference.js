export const MCP_FIRST_PREFERENCE_KEY = 'contentlab:mcp-first';

export function readMcpFirstPreference(storage) {
  try { return (storage ?? globalThis.localStorage).getItem(MCP_FIRST_PREFERENCE_KEY) === '1'; }
  catch { return false; }
}

export function writeMcpFirstPreference(enabled, storage) {
  try { (storage ?? globalThis.localStorage).setItem(MCP_FIRST_PREFERENCE_KEY, enabled ? '1' : '0'); }
  catch { /* sem armazenamento: só nesta sessão do workspace */ }
}

export function timelinePresentation(project, enabled) {
  const hasMotion = Boolean(project.motion?.beats?.length);
  return { hasMotion, advancedTimeline: hasMotion && enabled === true };
}
