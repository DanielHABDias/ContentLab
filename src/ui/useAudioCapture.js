import {useEffect,useRef,useState} from 'react';
import {createLiveRecording} from '../audio/live-recording.js';
import {localApi} from './local-api.js';

const label=value=>String(value||'').replace(/\([^)]*\)/g,'').trim().toLowerCase();
export function useAudioCapture({noiseOnly=false,limitSeconds=45*60,onRecorded}) {
  const [phase,setPhase]=useState('idle'),[error,setError]=useState(''),[seconds,setSeconds]=useState(0),[meter,setMeter]=useState(null),[countdown,setCountdown]=useState(0);
  const engine=useRef(null),stream=useRef(null),pending=useRef(null),alive=useRef(true),lock=useRef(false),running=useRef(false),stopping=useRef(false),clips=useRef(0),meta=useRef(null),issues=useRef([]),stopRef=useRef(null),saved=useRef(onRecorded);saved.current=onRecorded;
  const dispose=async()=>{const current=engine.current;engine.current=null;stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;await current?.dispose();};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;running.current=false;void dispose();};},[]);
  const act=async task=>{if(lock.current)return;lock.current=true;setError('');try{await task();}catch(e){if(alive.current)setError(e.message);}finally{lock.current=false;}};
  const save=async()=>{setPhase('saving');try{await saved.current(pending.current);pending.current=null;if(alive.current)setPhase('idle');}catch(e){if(alive.current)setPhase('unsaved');throw e;}};
  const stop=()=>act(async()=>{running.current=false;setPhase('finishing');try{const result=await engine.current.stop();pending.current={...result,metadata:{...result.metadata,...meta.current,issues:[...issues.current],clippedSamples:clips.current}};}catch(e){setPhase('idle');throw e;}finally{await dispose();}await save();});stopRef.current=stop;
  const requestStop=()=>{if(stopping.current||!running.current)return;stopping.current=true;const attempt=()=>{if(!alive.current||!running.current)return;if(lock.current){setTimeout(attempt,50);return;}void stopRef.current?.();};attempt();};
  const start=()=>act(async()=>{
    document.querySelectorAll('audio').forEach(audio=>audio.pause());
    setPhase('preparing');setSeconds(0);setMeter(null);clips.current=0;issues.current=[];stopping.current=false;
    try{
      const {profiles=[]}=await localApi.voiceNoise();
      if(!navigator.mediaDevices?.getUserMedia)throw Error('Este navegador não permite gravar áudio.');
      const input=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,sampleRate:48000,echoCancellation:false,noiseSuppression:false,autoGainControl:false,voiceIsolation:false}});stream.current=input;
      if(!alive.current){await dispose();return;}
      const track=input.getAudioTracks()[0],settings=track.getSettings?.()||{};
      if(settings.noiseSuppression||settings.autoGainControl||settings.echoCancellation||settings.voiceIsolation)throw Error('O navegador manteve outro tratamento de áudio ativo. Use o mesmo navegador da gravação anterior.');
      const sameLabel=profiles.filter(p=>p.migratedFromAudioLab&&label(track.label)&&label(p.device)===label(track.label));
      const profile=profiles.find(p=>p.settings.deviceId===settings.deviceId)||(sameLabel.length===1?sameLabel[0]:null);
      meta.current={settings,device:track.label,noiseProfileId:profile?.id||null,conditions:profile?.conditions||{gain:'Configuração atual',fan:'Ambiente atual'},recordingId:crypto.randomUUID(),purpose:noiseOnly?'noise-calibration':'recording'};
      engine.current=await createLiveRecording(input,{noiseOnly,onIssue:message=>{issues.current.push(message);if(alive.current)setError(message);},onMeter:value=>{if(!alive.current)return;clips.current+=value.clips||0;setMeter({...value,clips:clips.current});setSeconds(value.frames/48000);if(value.frames>=limitSeconds*48000)requestStop();},onLimit:requestStop});
      if(!alive.current){await dispose();return;}
      if(noiseOnly){setPhase('countdown');for(let n=3;n>0;n--){setCountdown(n);await new Promise(r=>setTimeout(r,1000));if(!alive.current||stopping.current)return;}}
      running.current=true;await engine.current.start();setPhase('recording');
    }catch(e){running.current=false;await dispose();if(alive.current)setPhase('idle');throw e;}
  });
  const pause=()=>act(async()=>{await engine.current.pause();setPhase('paused');});
  const resume=()=>act(async()=>{await engine.current.resume();setPhase('recording');});
  const cancel=async()=>{if(lock.current&&phase!=='countdown')return;running.current=false;stopping.current=true;await dispose();pending.current=null;setPhase('idle');setSeconds(0);setError('');};
  const reset=()=>{pending.current=null;setPhase('idle');setSeconds(0);setError('');};
  return {phase,error,seconds,meter,countdown,start,stop,pause,resume,cancel,reset,retry:()=>act(save),pendingId:pending.current?.metadata?.recordingId,busy:['preparing','countdown','recording','paused','finishing','saving'].includes(phase)};
}
