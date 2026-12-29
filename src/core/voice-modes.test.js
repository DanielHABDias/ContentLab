import {expect,test} from 'vitest';
import {normalizeVoiceSettings,voiceIdentity,OMNIVOICE_STEPS} from './voice-modes.js';
import {weightsForPrecision} from '../audio/omnivoice-runtime.js';
test('precisao BF16 por padrao, FP32 opcional, cache distinto e pesos fixos',()=>{
 const base={mode:'omnivoice',privateTest:true,language:'Portuguese',compute:'auto'};
 expect(normalizeVoiceSettings(base).precision).toBe('BF16');
 expect(normalizeVoiceSettings({...base,precision:'Q8_0'}).precision).toBe('BF16');
 expect(normalizeVoiceSettings({...base,precision:'F32'}).precision).toBe('F32');
 expect(voiceIdentity(base)).toContain('BF16');
 expect(voiceIdentity({...base,precision:'F32'})).toContain('F32');
 expect(voiceIdentity(base)).not.toBe(voiceIdentity({...base,precision:'F32'}));
 expect(voiceIdentity(base)).toContain('steps48');expect(OMNIVOICE_STEPS).toBe(48);
 expect(weightsForPrecision('BF16').map(w=>w.name)).toEqual(['omnivoice-base-BF16.gguf','omnivoice-tokenizer-BF16.gguf']);
 expect(weightsForPrecision('F32').map(w=>w.name)).toEqual(['omnivoice-base-F32.gguf','omnivoice-tokenizer-F32.gguf']);
 expect(weightsForPrecision().every(w=>w.sha256.length===64)).toBe(true);
});
