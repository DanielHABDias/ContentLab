import { expect, test, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const shown = vi.hoisted(() => ({ props: null }));
vi.mock('@remotion/player', () => ({ Thumbnail: props => { shown.props = props; return <div data-testid="player"/>; } }));
vi.mock('../motion/kit/Thumbnail', () => ({ Thumbnail: () => null }));
vi.mock('./local-api.js', () => ({ localApi: { brandFileUrl: () => '/font' } }));
import { ThumbnailLivePreview } from './ThumbnailLivePreview.jsx';

const project = { media: [{ id: 'goblin', kind: 'image' }, { id: 'p1', kind: 'image', metadata: { width: 10, height: 20 } }], character: { poses: { parado: { arquivos: ['a.png'] } }, files: { 'a.png': 'p1' } } };
const sized = el => { Object.defineProperty(el, 'clientWidth', { value: 640, configurable: true }); Object.defineProperty(el, 'clientHeight', { value: 360, configurable: true }); };
const drag = (handle, from, to, pointerId = 1) => { fireEvent.pointerDown(handle, { clientX: from[0], clientY: from[1], pointerId, button: 0 }); fireEvent.pointerMove(handle, { clientX: to[0], clientY: to[1], pointerId }); };

test('passa mediaUrl e personagem ao Thumbnail do Remotion', () => {
  render(<ThumbnailLivePreview path="/p" project={project} recipe={{ label: 'A', text: 'x', mediaId: 'goblin' }} onCommit={() => {}}/>);
  expect(shown.props.inputProps.assets.goblin.src).toContain('media=goblin');
  expect(shown.props.inputProps.personagem.poses.a.src).toContain('media=p1');
  expect(shown.props.compositionWidth).toBe(1280);
});

test('arrastar a palavra converte pixels em 1280x720 e dispara um único onCommit no pointerup', () => {
  const onCommit = vi.fn(); const { container } = render(<ThumbnailLivePreview path="/p" project={project} recipe={{ label: 'A', layout: 'palavra', textX: .5, textY: .5 }} onCommit={onCommit}/>);
  sized(container.querySelector('.thumbnail-live'));
  const handle = screen.getByLabelText('Mover Palavra');
  drag(handle, [100, 100], [164, 136]); // +64px => +128 em X (0,1); +36px => +72 em Y (0,1)
  expect(onCommit).not.toHaveBeenCalled();
  fireEvent.pointerMove(handle, { clientX: 164, clientY: 136, pointerId: 1 });
  fireEvent.pointerUp(handle, { clientX: 164, clientY: 136, pointerId: 1 });
  expect(onCommit).toHaveBeenCalledTimes(1);
  expect(onCommit).toHaveBeenCalledWith({ textX: .6, textY: .6 });
});

test('subject: mover e redimensionar com escala X e Y independentes (9:16)', () => {
  const onCommit = vi.fn(); const recipe = { label: 'A', subject: { x: 100, y: 50, width: 400, height: 300 } };
  const { container } = render(<ThumbnailLivePreview path="/p" project={project} recipe={recipe} width={405} height={720} onCommit={onCommit}/>);
  const root = container.querySelector('.thumbnail-live'); Object.defineProperty(root, 'clientWidth', { value: 320 }); Object.defineProperty(root, 'clientHeight', { value: 720 });
  const resize = screen.getByLabelText('Redimensionar Assunto');
  drag(resize, [0, 0], [10, 20]); fireEvent.pointerUp(resize, { pointerId: 1 });
  expect(onCommit).toHaveBeenCalledTimes(1);
  expect(onCommit).toHaveBeenLastCalledWith({ subject: { x: 100, y: 50, width: 440, height: 320 } }); // X: 1280/320=4, Y: 720/720=1
  const body = screen.getByLabelText('Mover Assunto'); drag(body, [0, 0], [5, 5]); fireEvent.pointerUp(body, { pointerId: 1 });
  expect(onCommit).toHaveBeenLastCalledWith({ subject: { x: 120, y: 55, width: 400, height: 300 } });
});

test('hq: patch de hqBoxes preserva a outra caixa; clique sem arrasto só seleciona', () => {
  const onCommit = vi.fn(); const onSelect = vi.fn();
  const recipe = { label: 'A', layout: 'hq', question: 'E AGORA?', hqBoxes: { dots: .5 } };
  const { container } = render(<ThumbnailLivePreview path="/p" project={project} recipe={recipe} onCommit={onCommit} onSelect={onSelect}/>);
  sized(container.querySelector('.thumbnail-live'));
  const q = screen.getByLabelText('Mover Pergunta');
  fireEvent.pointerDown(q, { clientX: 0, clientY: 0, pointerId: 1, button: 0 }); fireEvent.pointerUp(q, { pointerId: 1 });
  expect(onSelect).toHaveBeenCalledWith('hq.question'); expect(onCommit).not.toHaveBeenCalled();
  drag(q, [0, 0], [10, -5]); fireEvent.pointerUp(q, { pointerId: 1 });
  expect(onCommit).toHaveBeenCalledWith({ hqBoxes: { dots: .5, question: { x: 90, y: 590, width: 380, size: 46, rotate: 1.5 } } });
});

test('durante o arraste a prévia mantém a grade', () => {
  const { container } = render(<ThumbnailLivePreview path="/p" project={project} recipe={{ label: 'A', layout: 'palavra', grade: { contrast: 1.2 } }} onCommit={() => {}}/>);
  sized(container.querySelector('.thumbnail-live'));
  expect(shown.props.inputProps.grade).toEqual({ contrast: 1.2 });
  const handle = screen.getByLabelText('Mover Palavra'); drag(handle, [0, 0], [10, 0]);
  expect(shown.props.inputProps.grade).toEqual({ contrast: 1.2 });
  fireEvent.pointerUp(handle, { pointerId: 1 });
  expect(shown.props.inputProps.grade).toEqual({ contrast: 1.2 });
});
