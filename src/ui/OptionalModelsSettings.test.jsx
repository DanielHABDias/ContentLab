import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { OptionalModelsSettings } from './OptionalModelsSettings.jsx';
import { localApi } from './local-api.js';
vi.mock('./local-api.js', () => ({ localApi: { setupStatus: vi.fn(), setupAutomatic: vi.fn() } }));
test('chooses optional weights with automatic off, then explicitly enables automatic installation', async () => {
  localApi.setupStatus.mockResolvedValue({ optionalModels: { enabled: false, ids: [] }, items: [{ id: 'face-hyperswap_1b_256', label: 'HyperSwap 1b', downloadBytes: 402742682, license: 'ResearchRAIL', origin: 'https://huggingface.co/facefusion/models-3.3.0' }] });
  localApi.setupAutomatic.mockImplementation(async value => value);
  render(<OptionalModelsSettings/>);
  const model = await screen.findByRole('checkbox', { name: /HyperSwap 1b/ });
  fireEvent.click(model);
  await waitFor(() => expect(localApi.setupAutomatic).toHaveBeenCalledWith({ enabled: false, ids: ['face-hyperswap_1b_256'] }));
  const automatic = screen.getByRole('checkbox', { name: /Instalar e atualizar automaticamente/ });
  await waitFor(() => expect(automatic).toBeEnabled());
  fireEvent.click(automatic);
  await waitFor(() => expect(localApi.setupAutomatic).toHaveBeenCalledWith({ enabled: true, ids: ['face-hyperswap_1b_256'] }));
});
