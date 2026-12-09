// Microphone capture (16 kHz PCM for Gemini Live) and playback of the 24 kHz PCM it sends back.

const WORKLET = `
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("tap", Tap);`;

const toBase64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

export interface Mic {
  stop: () => void;
  setMuted: (m: boolean) => void;
}

/** Streams the mic as base64 16-bit PCM at 16 kHz, in ~100 ms chunks, and reports the loudness (0 to 1). */
export async function startMic(onChunk: (b64: string) => void, onLevel: (level: number) => void): Promise<Mic> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const ctx = new AudioContext();
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
  await ctx.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);
  const src = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "tap");
  src.connect(node);

  const ratio = ctx.sampleRate / 16000;
  let muted = false;
  let pending: number[] = [];
  node.port.onmessage = (e: MessageEvent<Float32Array>) => {
    const f = e.data;
    let peak = 0;
    for (let i = 0; i < f.length; i++) peak = Math.max(peak, Math.abs(f[i]));
    onLevel(muted ? 0 : Math.min(1, peak * 2.2));
    if (muted) return;
    // Average down to 16 kHz.
    for (let i = 0; i + ratio <= f.length; i += ratio) {
      let sum = 0, n = 0;
      for (let j = Math.floor(i); j < Math.floor(i + ratio); j++) { sum += f[j]; n++; }
      pending.push(n ? sum / n : 0);
    }
    if (pending.length >= 1600) {
      const pcm = new Int16Array(pending.length);
      pending.forEach((v, i) => (pcm[i] = Math.max(-1, Math.min(1, v)) * 0x7fff));
      pending = [];
      onChunk(toBase64(new Uint8Array(pcm.buffer)));
    }
  };

  return {
    stop: () => {
      node.port.onmessage = null;
      stream.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => {});
    },
    setMuted: (m) => {
      muted = m;
      stream.getAudioTracks().forEach((t) => (t.enabled = !m));
    },
  };
}

/** Plays Gemini's 24 kHz PCM chunks back to back. */
export class Speaker {
  private ctx = new AudioContext({ sampleRate: 24000 });
  private next = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private analyser: AnalyserNode;
  private buf = new Uint8Array(256);

  constructor() {
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.connect(this.ctx.destination);
  }

  async resume() {
    if (this.ctx.state === "suspended") await this.ctx.resume();
  }

  play(b64: string) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1);
    const audio = this.ctx.createBuffer(1, pcm.length, 24000);
    const ch = audio.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
    const src = this.ctx.createBufferSource();
    src.buffer = audio;
    src.connect(this.analyser);
    const at = Math.max(this.ctx.currentTime + 0.04, this.next);
    src.start(at);
    this.next = at + audio.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  /** The interviewer was interrupted: drop what's queued. */
  flush() {
    this.sources.forEach((s) => { try { s.stop(); } catch { /* already stopped */ } });
    this.sources.clear();
    this.next = 0;
  }

  get playing() {
    return this.next > this.ctx.currentTime;
  }

  level() {
    this.analyser.getByteTimeDomainData(this.buf);
    let peak = 0;
    for (const v of this.buf) peak = Math.max(peak, Math.abs(v - 128));
    return peak / 128;
  }

  close() {
    this.flush();
    this.ctx.close().catch(() => {});
  }
}
