/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { MotionKnowledgePanel } from '../ui/MotionKnowledgePanel.jsx';
import { localApi } from '../ui/local-api.js';

vi.mock('../ui/local-api.js', () => ({ localApi: { motionKnowledge: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

test('painel consulta o vault local por escopo, abre a nota e o grafo', async () => {
  const node = { id: 'canal-a--estilo', title: 'Preferência visual', scope: 'canal-a', kind: 'preference', summary: 'Contraste alto' };
  localApi.motionKnowledge.mockImplementation(async input => {
    if (input.action === 'search') return { vault: '/vault', total: 1, nextOffset: null, items: [node] };
    if (input.action === 'get') return { note: { ...node, body: 'Contraste alto confirmado', links: [] } };
    return { vault: '/vault', total: 1, nextOffset: null, nodes: [node], edges: [] };
  });
  render(<MotionKnowledgePanel/>);
  fireEvent.change(screen.getByLabelText('Escopo da memória'), { target: { value: 'canal-a' } });
  fireEvent.click(screen.getByRole('button', {name:'Buscar notas'}));
  const result = await screen.findByRole('button', {name:/Preferência visual/});
  expect(localApi.motionKnowledge).toHaveBeenCalledWith(expect.objectContaining({action:'search',scope:'canal-a'}));
  fireEvent.click(result);
  expect(await screen.findByText('Contraste alto confirmado')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', {name:'Ver grafo'}));
  expect(await screen.findByRole('img', {name:'Grafo de relações das notas'})).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Escopo da memória'), {target:{value:'canal-b'}});
  expect(screen.queryByText('Contraste alto confirmado')).toBeNull();
  expect(screen.queryByRole('img')).toBeNull();
});
