import workletUrl from "./string-bank.worklet.ts?worker&url";
import { PROCESSOR_NAME, type StringBankMessage } from "./messages";

/**
 * Cadena de audio:
 *   banco de cuerdas (AudioWorklet) → resonancia de caja (EQ de modos)
 *   → reverberación de sala (convolución) → volumen → limitador → salida
 */
export class AudioEngine {
  readonly ctx: AudioContext;
  private bank!: AudioWorkletNode;
  private master!: GainNode;
  private ready = false;

  constructor() {
    this.ctx = new AudioContext({ latencyHint: "interactive" });
  }

  async start(): Promise<void> {
    if (this.ready) {
      await this.ctx.resume();
      return;
    }
    const ctx = this.ctx;
    await ctx.audioWorklet.addModule(workletUrl);
    this.bank = new AudioWorkletNode(ctx, PROCESSOR_NAME, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });

    // Caja acústica: modos de aire y tapa de una guitarra de cuerpo medio.
    const body = this.bodyChain([
      { type: "highpass", f: 70, q: 0.7 },
      { type: "peaking", f: 102, q: 2.2, g: 7 },
      { type: "peaking", f: 215, q: 2.5, g: 5 },
      { type: "peaking", f: 410, q: 2, g: 2.5 },
      { type: "peaking", f: 1200, q: 1, g: -2 },
      { type: "peaking", f: 2600, q: 1.4, g: 2.5 },
      { type: "highshelf", f: 6500, q: 0.7, g: -6 },
    ]);
    this.bank.connect(body.input);

    const reverb = ctx.createConvolver();
    reverb.buffer = this.roomImpulse(2.3);
    const wet = ctx.createGain();
    wet.gain.value = 0.2;
    const dry = ctx.createGain();
    dry.gain.value = 1;

    this.master = ctx.createGain();
    this.master.gain.value = 0.8;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.knee.value = 4;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.18;

    body.output.connect(dry).connect(this.master);
    body.output.connect(reverb).connect(wet).connect(this.master);
    this.master.connect(limiter).connect(ctx.destination);

    this.ready = true;
    await ctx.resume();
  }

  get latencyMs(): number {
    return Math.round(((this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0)) * 1000);
  }

  setVolume(v: number): void {
    if (!this.master) return;
    this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
  }

  send(msg: StringBankMessage): void {
    if (!this.ready) return;
    this.bank.port.postMessage(msg);
  }

  pluck(id: string, freq: number, amp: number, pos: number, pan: number): void {
    if (this.ctx.state !== "running") void this.ctx.resume();
    this.send({ type: "pluck", id, freq, amp, pos, pan });
  }

  private bodyChain(
    bands: { type: BiquadFilterType; f: number; q: number; g?: number }[],
  ): { input: AudioNode; output: AudioNode } {
    const nodes = bands.map((b) => {
      const n = this.ctx.createBiquadFilter();
      n.type = b.type;
      n.frequency.value = b.f;
      n.Q.value = b.q;
      if (b.g !== undefined) n.gain.value = b.g;
      return n;
    });
    for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
    const trim = this.ctx.createGain();
    trim.gain.value = 0.55;
    nodes[nodes.length - 1].connect(trim);
    return { input: nodes[0], output: trim };
  }

  /** Respuesta al impulso de una sala cálida: ruido estéreo con decaimiento y oscurecimiento. */
  private roomImpulse(seconds: number): AudioBuffer {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buf = this.ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const env = Math.exp((-6.9 * t) / seconds); // −60 dB al final
        const cutoff = 0.55 - 0.45 * (t / seconds); // se oscurece con el tiempo
        const x = Math.random() * 2 - 1;
        lp += cutoff * (x - lp);
        const predelay = t < 0.012 ? 0 : 1;
        d[i] = lp * env * predelay;
      }
    }
    return buf;
  }
}
