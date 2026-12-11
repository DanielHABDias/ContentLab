import {useState} from 'react';
import {Mic,Pause,Play,Square} from 'lucide-react';
import {useAudioCapture} from './useAudioCapture.js';
import {localApi} from './local-api.js';
import {clock} from './MediaLibrary.jsx';

export function NarrationRecorder({projectPath,onDone}) {
  const [notice,setNotice]=useState('');
  const recorder=useAudioCapture({onRecorded:async payload=>{
    const result=await localApi.uploadTake({path:projectPath,...payload});
    setNotice(result.take?.cleanupError?'Original salvo. A limpeza será tentada novamente ao montar a narração.':'Gravação salva e limpa.');
    try{await onDone(result.take);}catch(e){setNotice('Gravação salva. Não foi possível atualizar a tela: '+e.message);}
  }});
  const labels={idle:'Pronto para gravar',preparing:'Preparando microfone…',recording:'Gravando',paused:'Gravação pausada',finishing:'Preservando o fim da fala…',saving:'Salvando e limpando automaticamente…',unsaved:'Áudio aguardando envio'};
  return <div className={'recorder recorder-'+recorder.phase} aria-label="Gravador de narração" role="region">
    <div className="recorder-monitor"><div className="recorder-heading"><strong role="status">{labels[recorder.phase]}</strong><output className="recorder-time" aria-label="Tempo gravado">{clock(recorder.seconds)}</output></div>
      <p>A limpeza é automática. O original fica preservado.</p><meter aria-label="Nível de entrada" min="0" max="1" value={recorder.meter?.peak||0}/>
      {recorder.meter?.clips>0&&<p>A entrada estourou em alguns pontos. Reduza um pouco o ganho do microfone e grave novamente.</p>}
    </div>
    {recorder.error&&<p className="notice error" role="alert">{recorder.error} {recorder.phase==='unsaved'?'O áudio continua nesta aba. Tente salvar novamente.':''}</p>}{notice&&<p role="status">{notice}</p>}
    <div className="recorder-actions">
      {recorder.phase==='recording'?<><button className="button primary" onClick={recorder.stop}><Square size={16}/> Parar e salvar</button><button className="button quiet" onClick={recorder.pause}><Pause size={16}/> Pausar</button></>:recorder.phase==='paused'?<><button className="button primary" onClick={recorder.resume}><Play size={16}/> Continuar</button><button className="button quiet" onClick={recorder.stop}><Square size={16}/> Parar e salvar</button></>:recorder.phase==='unsaved'?<button className="button primary" onClick={recorder.retry}>Tentar salvar novamente</button>:<button className="button primary" disabled={recorder.busy} onClick={()=>{setNotice('');void recorder.start();}}><Mic size={16}/> {recorder.busy?'Aguarde…':'Gravar'}</button>}
    </div>
  </div>;
}
