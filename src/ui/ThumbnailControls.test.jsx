import { expect, test, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { ThumbnailEditor } from './ThumbnailControls';
import { localApi } from './local-api';
import { CINEMA_GRADE } from '../core/thumbnail.js';
vi.mock('./local-api', () => ({ localApi: { productionThumbnails: vi.fn().mockResolvedValue({}), openProject: vi.fn().mockResolvedValue({ project: { revision: 7 } }) } }));
const previews = [];
vi.mock('./ThumbnailLivePreview.jsx', () => ({ ThumbnailLivePreview: props => { previews.push(props.recipe); return <div data-testid="preview"/>; } }));
beforeEach(() => { vi.clearAllMocks(); previews.length = 0; });

const media = [{ id: 'goblin', kind: 'image', name: 'goblin.png' }, { id: 'peter', kind: 'image', name: 'peter.png' }, { id: 'import', kind: 'image', role: 'thumbnail', name: 'capitao-thumbnail-A.png' }];
const saved = [{ label: 'A', text: 'O PAI DO', mediaId: 'goblin', layout: 'palavra', background: 'quadrinhos', renderedMediaId: 'gen-a' }, { label: 'B', text: 'VINGANÇA?', mediaId: 'peter', layout: 'palavra', border: { width: 7, radius: 24, colors: ['#2676E8', '#E63946'] }, renderedMediaId: 'gen-b' }];
const packaging = (over = {}) => ({ thumbnailA: 'gen-a', thumbnailMediaId: 'gen-a', thumbnailB: 'gen-b', thumbnailVariants: saved, ...over });
const editor = (props = {}) => render(<ThumbnailEditor path="/demo" project={{ type: 'long' }} value={packaging()} media={media} onChange={() => {}} onGenerated={() => {}} onClose={() => {}} {...props}/>);
const tab = name => fireEvent.click(screen.getByRole('tab', { name, hidden: true }));
const btn = name => screen.getByRole('button', { name, hidden: true });

test('modelo cenográfico adapta a prévia ao digitar e impede gerar palavra longa ou frase', () => {
  editor(); tab('Layout'); fireEvent.click(btn(/Palavra cenográfica/));
  fireEvent.change(screen.getByLabelText('Palavra principal'), { target: { value: 'EGOÍSTA' } });
  expect(previews.at(-1)).toMatchObject({ layout: 'cenografico', text: 'EGOÍSTA' });
  expect(screen.queryByLabelText('Tamanho do texto')).toBeNull();
  expect(btn('Aplicar e gerar A')).toBeEnabled();
  for (const text of ['PARALELEPÍPEDO', 'DUAS PALAVRAS']) {
    fireEvent.change(screen.getByLabelText('Palavra principal'), { target: { value: text } });
    expect(screen.getByRole('alert', { hidden: true })).toBeInTheDocument();
    expect(btn('Aplicar e gerar A')).toBeDisabled();
  }
});

test('abre em modo imagem quando renderedMediaId não bate com a thumbnail vinculada', () => {
  const onChange = vi.fn(); editor({ value: packaging({ thumbnailA: 'import', thumbnailMediaId: 'import' }), onChange });
  expect(screen.getByText(/Esta thumbnail é um arquivo importado/)).toBeInTheDocument();
  expect(previews.at(-1)).toEqual({ label: 'A', layout: 'hq', mediaId: 'import', text: '', tone: 'branco', zoom: 1, background: 'cena' });
  expect(onChange).not.toHaveBeenCalled();
});

test('receita antiga sem renderedMediaId também abre em modo imagem', () => {
  editor({ value: packaging({ thumbnailVariants: [{ ...saved[0], renderedMediaId: undefined }, saved[1]] }) });
  expect(screen.getByText(/arquivo importado/)).toBeInTheDocument();
  expect(previews.at(-1).mediaId).toBe('gen-a');
});

test('abre na receita quando renderedMediaId bate com a thumbnail vinculada', () => {
  editor();
  expect(screen.queryByText(/arquivo importado/)).toBeNull();
  expect(previews.at(-1)).toEqual(saved[0]);
});

test('sem thumbnail vinculada abre em branco, pedindo a imagem', () => {
  editor({ value: packaging({ thumbnailA: null, thumbnailMediaId: null }) });
  expect(screen.getByText(/Ainda não há thumbnail vinculada/)).toBeInTheDocument();
  expect(previews.at(-1).mediaId).toBeUndefined();
  expect(btn('Aplicar e gerar A')).toBeDisabled();
});

test('editar só mexe no rascunho: nada é gravado até Aplicar', () => {
  const onChange = vi.fn(); editor({ onChange });
  tab('Texto'); fireEvent.change(screen.getByLabelText('Palavra principal'), { target: { value: 'NOVA' } });
  expect(previews.at(-1).text).toBe('NOVA');
  expect(onChange).not.toHaveBeenCalled(); expect(localApi.productionThumbnails).not.toHaveBeenCalled();
});

test('Cancelar sem mudanças fecha sem gravar; com mudanças pede confirmação e descarta sem gravar', () => {
  const onChange = vi.fn(), onClose = vi.fn(); editor({ onChange, onClose });
  fireEvent.click(btn('Cancelar')); expect(onClose).toHaveBeenCalledTimes(1);
  tab('Texto'); fireEvent.change(screen.getByLabelText('Palavra principal'), { target: { value: 'NOVA' } });
  fireEvent.click(btn('Cancelar')); expect(onClose).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Descartar as alterações desta thumbnail?')).toBeInTheDocument();
  fireEvent.click(btn('Continuar editando')); expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.click(btn('Cancelar')); fireEvent.click(btn('Descartar'));
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(onChange).not.toHaveBeenCalled(); expect(localApi.productionThumbnails).not.toHaveBeenCalled();
});

test('Esc fecha sem gravar, com confirmação se houver mudanças', () => {
  const onChange = vi.fn(), onClose = vi.fn(); editor({ onChange, onClose });
  fireEvent.keyDown(screen.getByRole('dialog', { hidden: true }), { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/A abertura mostra o arquivo salvo/)).toBeInTheDocument();
  tab('Cor e filtro'); fireEvent.click(btn('Cinema'));
  fireEvent.keyDown(screen.getByRole('dialog', { hidden: true }), { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1); expect(screen.getByRole('alertdialog', { hidden: true })).toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
});

test('Aplicar grava a receita (preservando a outra versão) e gera só esta variante', async () => {
  const onChange = vi.fn(), onGenerated = vi.fn(), onClose = vi.fn();
  editor({ label: 'B', onChange, onGenerated, onClose });
  tab('Cor e filtro'); fireEvent.click(btn('Cinema'));
  const expected = { ...saved[1], grade: { ...CINEMA_GRADE, preset: 'cinema' } };
  fireEvent.click(btn('Aplicar e gerar B'));
  expect(onChange).toHaveBeenCalledWith('thumbnailVariants', [saved[0], expected]);
  await waitFor(() => expect(onGenerated).toHaveBeenCalled());
  expect(localApi.productionThumbnails).toHaveBeenLastCalledWith({ path: '/demo', variants: [expected] });
  expect(onClose).toHaveBeenCalled();
});

test('Aplicar espera o salvamento terminar antes de gerar', async () => {
  let finish; const Host = () => { const [saving, setSaving] = useState(false); finish = () => setSaving(false);
    return <ThumbnailEditor path="/demo" project={{ type: 'long' }} value={packaging()} media={media} saving={saving} onChange={() => setSaving(true)} onGenerated={() => {}} onClose={() => {}}/>; };
  render(<Host/>);
  fireEvent.click(btn('Cinema'));
  fireEvent.click(btn('Aplicar e gerar A'));
  await Promise.resolve(); expect(localApi.productionThumbnails).not.toHaveBeenCalled();
  act(() => finish());
  await waitFor(() => expect(localApi.productionThumbnails).toHaveBeenCalledTimes(1));
});

test('modo imagem: Aplicar gera com a imagem vinculada, sem texto e sem exigir palavra', async () => {
  const onChange = vi.fn(); editor({ value: packaging({ thumbnailA: 'import', thumbnailMediaId: 'import' }), onChange });
  expect(btn('Aplicar e gerar A')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Saturação'), { target: { value: '.9' } });
  fireEvent.click(btn('Aplicar e gerar A'));
  await waitFor(() => expect(localApi.productionThumbnails).toHaveBeenCalled());
  const sent = localApi.productionThumbnails.mock.calls[0][0].variants[0];
  expect(sent).toEqual({ label: 'A', layout: 'hq', mediaId: 'import', text: '', tone: 'branco', zoom: 1, background: 'cena', grade: { saturation: .9 } });
});

test('texto só é exigido fora do layout hq', () => {
  editor();
  tab('Texto'); fireEvent.change(screen.getByLabelText('Palavra principal'), { target: { value: '  ' } });
  expect(btn('Aplicar e gerar A')).toBeDisabled();
  tab('Layout'); fireEvent.click(btn(/^Caixinhas de HQ/));
  expect(btn('Aplicar e gerar A')).toBeEnabled();
});

test('no Short o botão principal não cita a letra', () => {
  editor({ project: { type: 'short', aspectRatio: '9:16' }, value: { thumbnailMediaId: 'gen-a', thumbnailVariants: [{ ...saved[0], renderedMediaId: 'gen-a' }] } });
  expect(btn('Aplicar e gerar')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Thumbnail do Short', hidden: true })).toBeInTheDocument();
});

test('abas: tablist com três abas, uma selecionada por vez e navegação por setas', () => {
  editor();
  expect(screen.getByRole('tablist', { hidden: true })).toBeInTheDocument();
  const tabs = screen.getAllByRole('tab', { hidden: true }); expect(tabs.map(t => t.textContent)).toEqual(['Cor e filtro', 'Texto', 'Layout']);
  expect(tabs[0]).toHaveAttribute('aria-selected', 'true'); expect(screen.getByLabelText('Contraste')).toBeInTheDocument();
  fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
  expect(tabs[1]).toHaveAttribute('aria-selected', 'true'); expect(screen.getByLabelText('Palavra principal')).toBeInTheDocument(); expect(screen.queryByLabelText('Contraste')).toBeNull();
  tab('Layout'); expect(screen.getByRole('group', { name: 'Layout', hidden: true })).toBeInTheDocument();
  expect(screen.getByLabelText('Imagem em destaque')).toBeInTheDocument();
});

test('filtro: presets, sliders com valor, mais ajustes e Restaurar', () => {
  editor();
  fireEvent.click(btn('Dramático')); expect(previews.at(-1).grade.contrast).toBe(1.3);
  fireEvent.change(screen.getByLabelText('Contraste'), { target: { value: '1.5' } });
  expect(previews.at(-1).grade.contrast).toBe(1.5); expect(screen.getByText('1.50')).toBeInTheDocument();
  expect(screen.getByText('Mais ajustes')).toBeInTheDocument();
  fireEvent.click(btn('Restaurar')); expect(previews.at(-1).grade).toBeUndefined();
  fireEvent.click(btn('Cinema')); expect(previews.at(-1).grade).toEqual({ ...CINEMA_GRADE, preset: 'cinema' });
});

test('layout hq mostra pergunta, caixas e imagem de apoio; só existem três modelos', () => {
  const hq = [{ label: 'A', text: 'AFIRMAÇÃO', question: 'E AGORA?', mediaId: 'goblin', layout: 'hq', renderedMediaId: 'gen-a' }];
  editor({ value: packaging({ thumbnailVariants: hq }) });
  tab('Texto'); expect(screen.getByLabelText('Pergunta')).toBeInTheDocument();
  tab('Layout'); expect(screen.getByText('Caixa da afirmação')).toBeInTheDocument(); expect(screen.getByText('Caixa da pergunta')).toBeInTheDocument();
  expect(within(screen.getByRole('group', { name: 'Layout', hidden: true })).getAllByRole('button', { hidden: true })).toHaveLength(3);
  expect(screen.queryByRole('button', { name: /Só a imagem/, hidden: true })).toBeNull();
  fireEvent.change(screen.getByLabelText('Cena de apoio à esquerda'), { target: { value: 'peter' } });
  expect(previews.at(-1).mediaIdB).toBe('peter');
});

test('somente leitura mostra o aviso e desabilita os controles e o Aplicar', () => {
  const onChange = vi.fn(); editor({ readOnly: true, onChange });
  expect(screen.getByText('Esta etapa está aprovada. Peça mudanças para editar.')).toBeInTheDocument();
  expect(btn('Cinema')).toBeDisabled(); expect(btn('Aplicar e gerar A')).toBeDisabled();
  fireEvent.click(btn('Cancelar')); expect(onChange).not.toHaveBeenCalled();
});

test('abre no arquivo atual e só mostra prévia depois de editar; comparar restaura o mesmo arquivo', () => {
  editor();
  expect(screen.getByText('Atual')).toBeInTheDocument();
  expect(screen.getByAltText('Thumbnail atual, como está salva')).toHaveAttribute('src', expect.stringContaining('media=gen-a'));
  const hold = btn('Segurar para ver a atual'); expect(hold).toBeDisabled();
  fireEvent.click(btn('Cinema'));
  expect(screen.getByText('Prévia das alterações')).toBeInTheDocument();
  expect(screen.queryByAltText('Thumbnail atual, como está salva')).toBeNull();
  fireEvent.pointerDown(hold); expect(screen.getByText('Atual')).toBeInTheDocument();
  expect(screen.getByAltText('Thumbnail atual, como está salva')).toHaveAttribute('src', expect.stringContaining('media=gen-a'));
  fireEvent.pointerUp(hold); expect(screen.getByText('Prévia das alterações')).toBeInTheDocument();
});

test.each(['A', 'B'])('a abertura de %s usa seu vínculo atual, inclusive com receita incompatível', label => {
  editor({ label, value: packaging({ [`thumbnail${label}`]: 'import' }) });
  expect(screen.getByAltText('Thumbnail atual, como está salva')).toHaveAttribute('src', expect.stringContaining('media=import'));
  expect(previews.at(-1).mediaId).toBe('import');
  expect(localApi.productionThumbnails).not.toHaveBeenCalled();
});

test.each(['cenografico', 'palavra', 'hq'])('Nox é opcional nos dois cantos do modelo %s', layout => {
  editor({ project: { type: 'long', character: { poses: {} } }, value: packaging({ thumbnailVariants: [{ ...saved[0], layout }] }) });
  tab('Layout');
  fireEvent.click(screen.getByLabelText('Mostrar reação no canto'));
  expect(previews.at(-1)).toMatchObject({ humor: 'surpreso', characterCorner: 'direita' });
  fireEvent.change(screen.getByLabelText('Canto'), { target: { value: 'esquerda' } });
  expect(previews.at(-1).characterCorner).toBe('esquerda');
  fireEvent.click(screen.getByLabelText('Mostrar reação no canto'));
  expect(previews.at(-1).humor).toBeUndefined();
});
