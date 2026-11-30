import {useEffect,useState} from 'react';
import {CloudUpload} from 'lucide-react';
import {localApi} from './local-api.js';

export function ProjectDriveSync({details}) {
  const [status,setStatus]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const projectPath=details.path;
  useEffect(()=>{
    if(typeof localApi.googleStatus!=='function')return;
    let live=true;
    const load=()=>localApi.googleStatus().then(value=>{if(live)setStatus(value)}).catch(()=>{});
    load();const timer=window.setInterval(load,busy?1000:5000);
    return()=>{live=false;window.clearInterval(timer)};
  },[projectPath,busy]);
  if(!status?.connected||!status.prepared)return null;
  const attempt=status.attempt?.path===projectPath?status.attempt:null;
  const blocked=status.attempt?.state==='partial'&&!attempt;
  const sync=async()=>{
    setBusy(true);setError('');
    try {const result=await localApi.googleSync({path:projectPath,...(attempt?.state==='partial'?{reconcile:true}:{})});setStatus(result.status||await localApi.googleStatus());}
    catch(issue){setError(issue.message);setStatus(await localApi.googleStatus().catch(()=>status));}
    finally{setBusy(false)}
  };
  return <div className="project-drive-sync"><button className="button quiet" disabled={busy||status.running||blocked} onClick={sync}><CloudUpload size={17}/>{attempt?.state==='partial'?'Reconciliar Drive':'Sincronizar com o Drive'}</button>
    {(busy||attempt?.state==='running')&&<small role="status">{attempt?.phase||'Preparando envio…'}{attempt?.total? ` · ${attempt.done}/${attempt.total}`:''}</small>}
    {attempt?.state==='completed'&&!busy&&<small role="status">Última sincronização conferida</small>}
    {attempt?.state==='partial'&&<small role="alert">Envio parcial: {attempt.error}. Reconciliar antes de repetir.</small>}
    {blocked&&<small>Outra sincronização precisa de reconciliação.</small>}
    {error&&<small role="alert">{error}</small>}
  </div>;
}
