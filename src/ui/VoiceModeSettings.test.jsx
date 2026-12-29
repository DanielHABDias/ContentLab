import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {test, expect, vi} from 'vitest';
import { VoiceModeSettings, saveVoiceMode } from './VoiceModeSettings.jsx';
import {localApi} from './local-api.js';

test('OmniVoice exige confirmação privada, persiste idioma/dispositivo e permite testar ou iniciar o backend local', async()=>{
  const onSave=vi.fn();
  const {rerender}=render(<VoiceModeSettings settings={{revision:1,voice:{mode:'manual'}}} onSave={onSave}/>);
  fireEvent.click(screen.getByRole('radio',{name:/OmniVoice GGUF Q8/i}));
  const save=screen.getByRole('button',{name:'Salvar modo de voz'});
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByRole('combobox',{name:'Idioma da geração'}),{target:{value:'English'}});
  fireEvent.change(screen.getByRole('combobox',{name:'Dispositivo'}),{target:{value:'cpu'}});
  fireEvent.click(screen.getByRole('checkbox',{name:/confirmo que este motor/i}));
  expect(save).not.toBeDisabled();fireEvent.click(save);
  expect(onSave).toHaveBeenCalledWith({mode:'omnivoice',compute:'cpu',language:'English',privateTest:true});
  const capture=vi.spyOn(localApi,'updateSettings').mockResolvedValue();
  const settings={revision:2,voice:{mode:'omnivoice',compute:'cpu',language:'English',privateTest:true}};
  try{
    await saveVoiceMode(settings,settings.voice);
    expect(capture).toHaveBeenCalledWith({baseRevision:2,voice:settings.voice});
    const connect=vi.spyOn(localApi,'voiceConnect').mockResolvedValue({ready:true,version:'040c8b3',compute:'cpu'});
    rerender(<VoiceModeSettings settings={settings} onSave={onSave}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Verificar instalação nativa'}));
    await waitFor(()=>expect(connect).toHaveBeenCalledWith({start:true}));
    expect(await screen.findByText(/040c8b3 pronto · Q8_0 · dispositivo: cpu/)).toBeInTheDocument();
    connect.mockRestore();
  }finally{capture.mockRestore();}
});
