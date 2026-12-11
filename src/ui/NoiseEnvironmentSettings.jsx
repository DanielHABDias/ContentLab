import {useState} from 'react';
import {localApi} from './local-api.js';
import {useAudioCapture} from './useAudioCapture.js';
import {WaveAudioPlayer} from './WaveAudioPlayer.jsx';

export function NoiseEnvironmentSettings({profiles=[],onChanged}) {
  const [error,setError]=useState(''),[message,setMessage]=useState(''),[clearing,setClearing]=useState(false);
  const recorder=useAudioCapture({noiseOnly:true,limitSeconds:10,onRecorded:async payload=>{await localApi.uploadVoiceNoise(payload);setMessage('Ruído salvo. A limpeza será automática nas suas gravações.');await onChanged?.();}});
  const profile=profiles[0];
  const clear=async()=>{setClearing(true);setError('');try{await localApi.clearVoiceNoise(profile.id);await onChanged?.();setMessage('Ruído removido. Seus perfis de voz e gravações continuam preservados.');}catch(e){setError(e.message);}finally{setClearing(false);}};
  return <section className="workflow-card" aria-labelledby="environment-title"><div className="section-title"><div><span className="eyebrow">Vale para todas as gravações</span><h2 id="environment-title">Ruído do ambiente</h2></div></div>
    <p>Grave dez segundos sem falar, respirar perto do microfone ou tocar nele. Vou usar esse som para reduzir o ventilador e o chiado automaticamente.</p>
    <p className="hint">Atualize se mudar o microfone, o ganho ou o ventilador. Esta amostra fica separada da referência usada para clonar sua voz.</p>
    {profile&&<><p><strong>Ruído salvo</strong> · {profile.device} · {new Date(profile.createdAt).toLocaleDateString('pt-BR')}</p><WaveAudioPlayer src={'/api/v1/voice/noise-file?id='+profile.id} label="Ouvir ruído do ambiente" duration={10}/></>}
    {(error||recorder.error)&&<div className="notice error" role="alert">{error||recorder.error}</div>}{message&&<p role="status">{message}</p>}
    {recorder.phase==='countdown'&&<p role="status">Fique em silêncio. Começando em {recorder.countdown}…</p>}
    {recorder.phase==='recording'&&<p role="status">Gravando ruído: {Math.max(0,10-recorder.seconds).toFixed(0)} s restantes. Fique em silêncio.</p>}
    {['saving','finishing'].includes(recorder.phase)&&<p role="status">Conferindo e salvando o ruído…</p>}
    <div className="dialog-actions">{recorder.phase==='recording'?<button className="button quiet" onClick={recorder.cancel}>Cancelar</button>:recorder.phase==='unsaved'?<><button className="button primary" onClick={recorder.retry}>Tentar salvar novamente</button><button className="button quiet" onClick={recorder.reset}>Gravar de novo</button></>:<button className="button primary" disabled={recorder.busy||clearing} onClick={()=>{setMessage('');void recorder.start();}}>{recorder.busy?'Aguarde…':profile?'Atualizar ruído':'Gravar ruído do ambiente'}</button>}{profile&&<button className="button quiet" disabled={recorder.busy||recorder.phase==='unsaved'||clearing} onClick={clear}>Apagar ruído salvo</button>}</div>
  </section>;
}
