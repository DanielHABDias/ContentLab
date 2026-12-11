import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { ProjectCard } from './ProjectManagement.jsx';
import { ProjectFilter, PublicationControl, PublicationDialog, matchesFilter, publishedDate } from './Publication.jsx';

const items = [{ title: 'Antigo', published: true, publishedAt: '2026-11-20' }, { title: 'Novo', published: false }, { title: 'Outro', published: false }];
const TODAY = '2026-12-09';

test('o filtro padrão esconde os publicados e conta cada grupo', () => {
  expect(items.filter(item => matchesFilter(item, 'production', TODAY)).map(item => item.title)).toEqual(['Novo', 'Outro']);
  expect(items.filter(item => matchesFilter(item, 'published', TODAY)).map(item => item.title)).toEqual(['Antigo']);
  expect(items.filter(item => matchesFilter(item, 'all', TODAY))).toHaveLength(3);
  const onChange = vi.fn();
  render(<ProjectFilter value="production" items={items} onChange={onChange} today={TODAY}/>);
  expect(screen.getByRole('radio', { name: /Em produção/ })).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByRole('radio', { name: /Publicados/ })).toHaveTextContent('1');
  fireEvent.click(screen.getByRole('radio', { name: /Publicados/ }));
  expect(onChange).toHaveBeenCalledWith('published');
});

test('mostra a data da publicação e permite desfazer', () => {
  expect(publishedDate('2026-11-20T10:00:00.000Z')).toBe('20/11/2026');
  const onSet = vi.fn();
  render(<PublicationControl project={{ title: 'Vídeo', publication: { published: true, publishedAt: '2026-11-20', url: null } }} onSet={onSet}/>);
  expect(screen.getByText(/Publicado/)).toHaveTextContent('20/11/2026');
  fireEvent.click(screen.getByRole('button', { name: /Desfazer/ }));
  expect(onSet).toHaveBeenCalledWith({ published: false });
});

test('agendado não conta como publicado nem como em produção, e há um filtro só dele', () => {
  const all = [...items, { title: 'Agendado', published: true, publishedAt: '2026-12-20' }, { title: 'Hoje', published: true, publishedAt: TODAY }];
  const names = filter => all.filter(item => matchesFilter(item, filter, TODAY)).map(item => item.title);
  expect(names('production')).toEqual(['Novo', 'Outro']);
  expect(names('scheduled')).toEqual(['Agendado']);
  expect(names('published')).toEqual(['Antigo', 'Hoje']);
  expect(names('all')).toHaveLength(5);
  const onChange = vi.fn();
  render(<ProjectFilter value="production" items={all} onChange={onChange} today={TODAY}/>);
  expect(screen.getAllByRole('radio').map(radio => radio.textContent.replace(/\d+$/, ''))).toEqual(['Em produção', 'Agendados', 'Publicados', 'Todos']);
  expect(screen.getByRole('radio', { name: /Agendados/ })).toHaveTextContent('1');
  fireEvent.click(screen.getByRole('radio', { name: /Agendados/ }));
  expect(onChange).toHaveBeenCalledWith('scheduled');
});

test('o cartão mostra o badge Agendado · dd/mm com estilo próprio e o ID de produção', () => {
  const card = { title: 'Vídeo', type: 'long', aspectRatio: '16:9', status: 'ready', progress: 100, revision: 3, stage: 'review', published: true, publishedAt: '2099-03-10', productionId: 'VD_0003', path: '/x' };
  const { container, rerender } = render(<ProjectCard project={card} onOpen={() => {}} onAction={() => {}}/>);
  expect(screen.getByText(/Agendado/)).toHaveTextContent('Agendado · 10/03');
  expect(container.querySelector('.scheduled-badge')).toBeInTheDocument();
  expect(container.querySelector('.published-badge')).toBeNull();
  expect(screen.getByText('VD_0003')).toBeInTheDocument();
  rerender(<ProjectCard project={{ ...card, publishedAt: '2020-03-10' }} onOpen={() => {}} onAction={() => {}}/>);
  expect(container.querySelector('.published-badge')).toBeInTheDocument();
  expect(container.querySelector('.scheduled-badge')).toBeNull();
});

test('o diálogo aceita data futura: sem limite, rótulo novo, botão e título de agendamento', () => {
  const onSave = vi.fn().mockResolvedValue();
  render(<PublicationDialog publication={null} title="Vídeo" today={TODAY} onClose={() => {}} onSave={onSave}/>);
  const input = screen.getByLabelText('Data de publicação ou agendamento');
  expect(input).not.toHaveAttribute('max');
  expect(screen.getByRole('heading', { name: 'Marcar como publicado' })).toBeInTheDocument();
  expect(screen.getByText(/Registre aqui o agendamento que você fez no YouTube/)).toBeInTheDocument();
  fireEvent.change(input, { target: { value: '2026-12-25' } });
  expect(screen.getByRole('heading', { name: 'Marcar como agendado' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Horário (Brasília)'), {target:{value:'19:15'}});
  fireEvent.click(screen.getByRole('button', { name: /Marcar como agendado/ }));
  expect(onSave).toHaveBeenCalledWith({ published: true, publishedAt: '2026-12-25T19:15:00-03:00', url: null });
});

test('editar um agendamento: título, badge e botão próprios', () => {
  const publication = { published: true, publishedAt: '2026-12-25', url: null };
  render(<PublicationControl project={{ title: 'Vídeo', publication }} today={TODAY} onSet={() => {}}/>);
  expect(screen.getByText(/Agendado/)).toHaveTextContent('Agendado · 25/12');
  fireEvent.click(screen.getByRole('button', { name: /Editar agendamento/ }));
  expect(screen.getByRole('heading', { name: 'Editar agendamento' })).toBeInTheDocument();
});
