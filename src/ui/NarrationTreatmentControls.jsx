import { useId } from 'react';
import { PAUSE_STYLES } from '../audio/treatment-settings.js';

export function NarrationTreatmentControls({ settings, set, pauseDisabled = false }) {
  const volumeId = useId();
  return <div className="treat-groups">
      <fieldset className="treat-group"><legend>Ritmo das pausas</legend>
        <p>Corta o silêncio das pontas e encurta pausas longas, sem suavizar as emendas.</p>
        <div className="treat-target">{Object.entries(PAUSE_STYLES).map(([style, option]) => <label key={style} className={settings.pauseStyle === style ? 'active' : ''}>
          <input className="sr-only" type="radio" name={volumeId + "-pause-style"} checked={settings.pauseStyle === style} disabled={pauseDisabled && style !== "original"} onChange={() => set('pauseStyle', style)}/>
          <strong>{option.label}</strong>
        </label>)}</div>
      </fieldset>
      <fieldset className="treat-group"><legend>Volume</legend>
        <div className="manual-volume">
          <div className="manual-volume-heading"><label htmlFor={volumeId}>Volume geral</label><output htmlFor={volumeId}>{settings.volumePercent}%</output></div>
          <div className="manual-volume-track" style={{'--volume-fill': `${(settings.volumePercent - 10) / 190 * 100}%`}}>
            <input id={volumeId} type="range" min="10" max="200" value={settings.volumePercent} aria-valuetext={`${settings.volumePercent}%`} onChange={event => set('volumePercent', Number(event.target.value))}/>
            <div className="manual-volume-scale" role="group" aria-label="Marcas da barra de volume">
              {[75,100,110,125,150].map(percent => <button key={percent} type="button"
                className="manual-volume-mark" data-lower={percent === 110} aria-pressed={settings.volumePercent === percent}
                style={{'--mark-at': `${(percent - 10) / 190 * 100}%`}} onClick={() => set('volumePercent', percent)}>
                <span>{percent}%</span>
              </button>)}
            </div>
          </div>
          <p className="hint">{settings.volumePercent > 100 ? 'Confira o preview: aumentar demais pode estourar o áudio.' : '100% mantém o volume do take. Não há ajuste automático.'}</p>
        </div>
      </fieldset>
    </div>;
}
