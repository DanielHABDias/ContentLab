import { useEffect, useState } from 'react';
import { Check, Cpu, Mic } from 'lucide-react';
import { VOICE_MODES, voiceMode } from '../core/voice-modes.js';
import { localApi } from './local-api.js';

export function VoiceModeSettings({ settings, busy, onSave, onOpenSetup, onConnectionChanged }) {
  const saved = voiceMode(settings.voice?.mode).id;
  const [mode, setMode] = useState(saved);
  const [port,setPort]=useState(settings.voice?.port ?? 3900);
  const [language,setLanguage]=useState(settings.voice?.language || 'Portuguese');
  const [privateTest,setPrivateTest]=useState(settings.voice?.privateTest === true);
  const [connection,setConnection]=useState(null), [connecting,setConnecting]=useState(false);
  useEffect(() => { setMode(saved);setPort(settings.voice?.port ?? 3900);setLanguage(settings.voice?.language || 'Portuguese');setPrivateTest(settings.voice?.privateTest===true); }, [saved, settings.voice?.port, settings.voice?.language, settings.voice?.privateTest]);
  const omni=mode==='omnivoice';
  const changed = mode!==saved || (omni && (port!==settings.voice?.port || language!==settings.voice?.language || privateTest!==settings.voice?.privateTest));
  async function connect(start) {
    setConnecting(true);setConnection(null);
    try {setConnection(await localApi.voiceConnect({start}));await onConnectionChanged?.();}catch(error){setConnection({ready:false,issues:[error.message]});}finally{setConnecting(false);}
  }
  const selected = voiceMode(mode);
  return <section className="workflow-card" aria-labelledby="voice-mode-title"><form onSubmit={event => { event.preventDefault(); onSave(omni ? {mode,port,language,privateTest} : mode); }}>
    <div className="section-title"><h2 id="voice-mode-title"><Cpu size={20}/> Voz de IA</h2></div>
    <p className="settings-lead">Escolha o motor de geração local da voz. Vale para a narração dos projetos e para “Ouvir como ficou”.</p>
    <fieldset className="choice-group" disabled={busy}>
      <legend>Modo de geração</legend>
      {VOICE_MODES.map(item => <label key={item.id} className={`choice-card${mode === item.id ? ' selected' : ''}`}>
        <input type="radio" name="voice-mode" value={item.id} checked={mode === item.id} onChange={() => setMode(item.id)}/>
        <span className="choice-head"><strong>{item.label}</strong>{saved === item.id && <span className="choice-badge"><Check size={12}/> Em uso</span>}</span>
        <span className="choice-chip">{item.memory}</span>
        <small>{item.summary}</small>
      </label>)}
    </fieldset>
    {omni && <div className="voice-fields">
      <p className="wide notice">O VoiceStudio 0.6.3 usa o OmniVoice GGUF Q8_0 com licença CC-BY-NC-4.0, termos do Higgs Audio 2 e Meta Llama 3. Disponível somente para experimentação privada não comercial; não utilize as amostras em conteúdo monetizado ou de finalidade comercial. Pesos e licenças ficam no VoiceStudio.</p>
      <label>Porta do serviço local<input type="number" min="1024" max="65535" required value={port} onChange={event=>setPort(Number(event.target.value))}/></label>
      <label>Idioma da geração<select value={language} onChange={event=>setLanguage(event.target.value)}><option value="Portuguese">Português</option><option value="English">English</option></select></label>
      <label className="wide"><input type="checkbox" checked={privateTest} onChange={event=>setPrivateTest(event.target.checked)}/> Confirmo que este motor e suas amostras serão usados apenas em testes privados não comerciais.</label>
      {saved==='omnivoice' && !changed && <div className="wide">
        <button type="button" className="button quiet" disabled={connecting||busy} onClick={()=>connect(true)}>Iniciar e testar conexão local</button>
        <button type="button" className="button quiet" disabled={connecting||busy} onClick={()=>connect(false)}>Testar conexão</button>
        {connection && <p role="status" className={connection.ready?'notice':'notice error'}>{connection.ready ? `VoiceStudio ${connection.version} pronto · Q8_0 · dispositivo: ${connection.compute}` : connection.issues?.join(' ')}</p>}
      </div>}
      <p className="wide field-hint">Selecione Q8_0 (não Auto) no VoiceStudio, aceite seus termos e desative sincronização na nuvem, telemetria e relatórios de diagnóstico. Se a GPU falhar, fixe CPU no VoiceStudio e mantenha Q8_0. Nenhuma configuração do VoiceStudio será alterada silenciosamente.</p>
    </div>}
    <p className="settings-note"><Mic size={16}/><span>Sua gravação em Minha voz serve para os dois modos VoxCPM2. No OmniVoice, escolha referências transcritas de 3–20 s, preferencialmente 3–10 s. Áudios já gerados continuam salvos.</span></p>
    <div className="setup-actions"><button className="button primary" disabled={busy || !changed || (omni && !privateTest)}>Salvar modo de voz</button>{onOpenSetup && <button type="button" className="button quiet" disabled={busy} onClick={() => onOpenSetup([selected.dependency])}>Ver instalação do {selected.label.toLowerCase()}</button>}</div>
  </form></section>;
}

export async function saveVoiceMode(settings, mode) {
  return localApi.updateSettings({ baseRevision: settings.revision, voice: typeof mode === 'string' ? { mode } : mode });
}
