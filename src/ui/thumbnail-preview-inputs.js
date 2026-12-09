import { thumbnailProps } from '../core/thumbnail.js';
import { mediaUrl } from './MediaLibrary.jsx';
import { localApi } from './local-api.js';

/** IDs `media:<id>` citados em qualquer prop da receita já convertida. */
const refs = value => { const found = new Set(); const walk = item => { if (typeof item === 'string') { const match = /^media:([\w.-]+)$/.exec(item); if (match) found.add(match[1]); } else if (item && typeof item === 'object') Object.values(item).forEach(walk); }; walk(value); return [...found]; };

/**
 * Entradas do `Thumbnail` do kit no navegador, no formato do render (`#stageMedia`/`stageCharacter`),
 * mas com URLs da API local no lugar dos caminhos `public:`. Mídia ausente do projeto fica de fora.
 */
export function previewInputs(path, project, recipe) {
  const media = project?.media || []; const byId = new Map(media.map(item => [item.id, item]));
  const props = thumbnailProps(recipe || {});
  const assets = {};
  for (const id of refs(props)) {
    const item = byId.get(id); if (!item) continue;
    const { width, height } = item.metadata || {};
    const png = item.kind === 'image' && /\.png$/i.test(item.uri || item.name || '');
    assets[id] = { src: mediaUrl(path, id), kind: item.kind === 'video' ? 'video' : 'image', ...(width && height ? { w: width, h: height } : {}), ...(png ? { format: 'png' } : {}), ...(item.obra ? { obra: item.obra } : {}) };
  }
  const personagem = { poses: {}, tons: {} }; const character = project?.character;
  if (character) {
    const especiais = [];
    for (const [pose, entry] of Object.entries(character.poses || {})) {
      personagem.tons[pose] = entry.tons || [];
      if (entry.especial) especiais.push(pose);
      for (const file of entry.arquivos || []) {
        const id = character.files?.[file]; const item = id && byId.get(id); if (!item) continue;
        const { width, height } = item.metadata || {};
        personagem.poses[file.slice(0, -4)] = { src: mediaUrl(path, id), ...(width && height ? { w: width, h: height } : {}), pose };
      }
    }
    if (especiais.length) personagem.especiais = especiais;
  }
  return { inputProps: { ...props, scenicFontUrl: localApi.brandFileUrl('font', recipe?.scenicType?.font || 'teko'), assets, personagem, width: 1280, height: 720 }, assets, personagem };
}
