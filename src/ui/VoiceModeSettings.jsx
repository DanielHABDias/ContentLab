import { useEffect, useState } from 'react';
import { Check, Cpu, Mic } from 'lucide-react';
import { VOICE_MODES, voiceMode } from '../core/voice-modes.js';
import { localApi } from './local-api.js';

export function VoiceModeSettings({ settings, busy, onSave, onOpenSetup, onConnectionChanged }) {
  const saved = voiceMode(settings.voice?.mode).id;
  const [mode, setMode] = useState(saved);
  const [compute,setCompute]=useState(settings.voice?.compute || "auto");
  const [language,setLanguage]=useState(settings.voice?.language || 'Portuguese');
  const [privateTest,setPrivateTest]=useState(settings.voice?.privateTest === true);
  const [connection,setConnection]=useState(null), [connecting,setConnecting]=useState(false);
  useEffect(() => { setMode(saved);setCompute(settings.voice?.compute || "auto");setLanguage(settings.voice?.language || 'Portuguese');setPrivateTest(settings.voice?.privateTest===true); }, [saved, settings.voice?.compute, settings.voice?.language, settings.voice?.privateTest]);
  const omni=mode==='omnivoice';
  const changed = mode!==saved || (omni && (compute!==settings.voice?.compute || language!==settings.voice?.language || privateTest!==settings.voice?.privateTest));
  async function connect(start) {
    setConnecting(true);setConnection(null);
    try {setConnection(await localApi.voiceConnect({start}));await onConnectionChanged?.();}catch(error){setConnection({ready:false,issues:[error.message]});}finally{setConnecting(false);}
  }
  const selected = voiceMode(mode);
  return <section className="workflow-card" aria-labelledby="voice-mode-title"><form onSubmit={event => { event.preventDefault(); onSave(omni ? {mode,compute,language,privateTest} : mode); }}>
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
      <p className="wide notice">O motor nativo OmniVoice GGUF Q8_0 com licença CC-BY-NC-4.0, termos do Higgs Audio 2 e Meta Llama 3. Disponível somente para experimentação privada não comercial; não utilize as amostras em conteúdo monetizado ou de finalidade comercial. Pesos e runtime ficam em ferramentas locais do Content Lab.</p>
      <label>Dispositivo<select value={compute} onChange={event=>setCompute(event.target.value)}><option value="auto">Automático (Vulkan/CPU)</option><option value="cpu">CPU</option></select></label>
      <label>Idioma da geração<select value={language} onChange={event=>setLanguage(event.target.value)}><option value="Portuguese">Português</option><option value="English">English</option></select></label>
      <label className="wide"><input type="checkbox" checked={privateTest} onChange={event=>setPrivateTest(event.target.checked)}/> Confirmo que este motor e suas amostras serão usados apenas em testes privados não comerciais.</label>
      {saved==='omnivoice' && !changed && <div className="wide">
        <button type="button" className="button quiet" disabled={connecting||busy} onClick={()=>connect(true)}>Verificar instalação nativa</button>
        
        {connection && <p role="status" className={connection.ready?'notice':'notice error'}>{connection.ready ? `OmniVoice ${connection.version} pronto · Q8_0 · dispositivo: ${connection.compute}` : connection.issues?.join(' ')}</p>}
      </div>}
      <p className="wide field-hint">Runtime local independente, sem serviço remoto ou VoiceStudio. Se a GPU falhar, o motor tenta CPU com os mesmos pesos Q8_0.</p>
    </div>}
    <p className="settings-note"><Mic size={16}/><span>Sua gravação permanece local. Para testes OmniVoice, escolha referências transcritas de 3–20 s, preferencialmente 3–10 s. Áudios já gerados continuam salvos.</span></p>
    <div className="setup-actions"><button className="button primary" disabled={busy || !changed || (omni && !privateTest)}>Salvar modo de voz</button>{omni && onOpenSetup && <button type="button" className="button quiet" disabled={busy} onClick={() => onOpenSetup([selected.dependency])}>Ver instalação do {selected.label.toLowerCase()}</button>}</div>
  </form></section>;
}

export async function saveVoiceMode(settings, mode) {
  return localApi.updateSettings({ baseRevision: settings.revision, voice: typeof mode === 'string' ? { mode } : mode });
}
