/// <reference path="./worklet-env.d.ts" />
import { StringVoice } from "./dsp";
import { PROCESSOR_NAME, type StringBankMessage } from "./messages";

/** Banco polifónico: una voz física por cuerda, mezcla estéreo. */
class StringBank extends AudioWorkletProcessor {
  private voices = new Map<string, StringVoice>();
  private seed = 7;

  constructor() {
    super();
    this.port.onmessage = (ev: MessageEvent<StringBankMessage>) => this.handle(ev.data);
  }

  private handle(msg: StringBankMessage): void {
    switch (msg.type) {
      case "pluck": {
        let v = this.voices.get(msg.id);
        if (!v) {
          v = new StringVoice(sampleRate, this.seed++);
          this.voices.set(msg.id, v);
        }
        v.pluck(msg);
        break;
      }
      case "damp":
        this.voices.get(msg.id)?.damp();
        break;
      case "remove":
        this.voices.delete(msg.id);
        break;
      case "clear":
        this.voices.clear();
        break;
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    const L = out[0];
    const R = out[1] ?? out[0];
    const n = L.length;
    for (const v of this.voices.values()) {
      if (!v.active) continue;
      const gl = v.gainL;
      const gr = v.gainR;
      for (let i = 0; i < n; i++) {
        const s = v.tick();
        L[i] += s * gl;
        R[i] += s * gr;
      }
    }
    return true;
  }
}

registerProcessor(PROCESSOR_NAME, StringBank);
