/* =========================================================================
   AIRINK OS - High-Fidelity Futuristic Audio Synthesizer
   ========================================================================= */

class CyberSynthEngine {
  constructor() {
    this.ctx = null;
    this.isMuted = false;
    this.masterGain = null;
    this.laserOsc = null;
    this.laserGain = null;
    this.ambientHum = null;
  }

  init() {
    if (this.ctx) return;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioContextClass();
      
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.isMuted ? 0 : 0.6, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);

      this.startAmbientHum();
    } catch (e) {
      console.warn("Web Audio API not supported or blocked by browser policy.", e);
    }
  }

  toggleMute() {
    this.isMuted = !this.isMuted;
    if (this.masterGain && this.ctx) {
      const targetGain = this.isMuted ? 0 : 0.6;
      this.masterGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.15);
    }
    return this.isMuted;
  }

  startAmbientHum() {
    if (!this.ctx || this.isMuted) return;

    // Sub-bass structural hum
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const humGain = this.ctx.createGain();
    const lowpass = this.ctx.createBiquadFilter();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(55, this.ctx.currentTime); // A1 note
    
    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(55.5, this.ctx.currentTime); // detuned

    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(80, this.ctx.currentTime);

    humGain.gain.setValueAtTime(0.08, this.ctx.currentTime);

    osc1.connect(lowpass);
    osc2.connect(lowpass);
    lowpass.connect(humGain);
    humGain.connect(this.masterGain);

    osc1.start();
    osc2.start();

    this.ambientHum = { osc1, osc2, humGain };
  }

  playStartup() {
    this.init();
    if (!this.ctx || this.isMuted) return;

    const now = this.ctx.currentTime;
    
    // Sub-drop
    const dropOsc = this.ctx.createOscillator();
    const dropGain = this.ctx.createGain();
    dropOsc.type = 'sine';
    dropOsc.frequency.setValueAtTime(150, now);
    dropOsc.frequency.exponentialRampToValueAtTime(30, now + 2.5);

    dropGain.gain.setValueAtTime(0.4, now);
    dropGain.gain.exponentialRampToValueAtTime(0.001, now + 2.5);

    dropOsc.connect(dropGain);
    dropGain.connect(this.masterGain);
    dropOsc.start(now);
    dropOsc.stop(now + 2.6);

    // High energy rise chime
    const riseOsc = this.ctx.createOscillator();
    const riseGain = this.ctx.createGain();
    riseOsc.type = 'triangle';
    riseOsc.frequency.setValueAtTime(300, now + 0.5);
    riseOsc.frequency.exponentialRampToValueAtTime(1200, now + 2.0);

    riseGain.gain.setValueAtTime(0.001, now + 0.5);
    riseGain.gain.linearRampToValueAtTime(0.15, now + 1.2);
    riseGain.gain.exponentialRampToValueAtTime(0.001, now + 2.2);

    riseOsc.connect(riseGain);
    riseGain.connect(this.masterGain);
    riseOsc.start(now + 0.5);
    riseOsc.stop(now + 2.3);
  }

  startLaser() {
    this.init();
    if (!this.ctx || this.isMuted) return;
    if (this.laserOsc) return;

    const now = this.ctx.currentTime;
    this.laserOsc = this.ctx.createOscillator();
    this.laserGain = this.ctx.createGain();
    
    // FM synthesis filter for laser plasma hum
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'peaking';
    filter.frequency.setValueAtTime(440, now);
    filter.Q.setValueAtTime(8, now);

    this.laserOsc.type = 'sawtooth';
    this.laserOsc.frequency.setValueAtTime(220, now);
    this.laserGain.gain.setValueAtTime(0.001, now);
    this.laserGain.gain.linearRampToValueAtTime(0.08, now + 0.05);

    this.laserOsc.connect(filter);
    filter.connect(this.laserGain);
    this.laserGain.connect(this.masterGain);
    
    this.laserOsc.start();
  }

  updateLaser(velocity) {
    if (!this.ctx || !this.laserOsc || this.isMuted) return;
    
    const now = this.ctx.currentTime;
    // Map velocity to laser pitch and amplitude
    const freq = 120 + Math.min(velocity * 800, 480);
    const volume = 0.03 + Math.min(velocity * 0.15, 0.08);

    this.laserOsc.frequency.setTargetAtTime(freq, now, 0.05);
    this.laserGain.gain.setTargetAtTime(volume, now, 0.05);
  }

  stopLaser() {
    if (!this.laserOsc || !this.ctx) return;
    const now = this.ctx.currentTime;
    try {
      this.laserGain.gain.cancelScheduledValues(now);
      this.laserGain.gain.setValueAtTime(this.laserGain.gain.value, now);
      this.laserGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      
      const osc = this.laserOsc;
      setTimeout(() => {
        try { osc.stop(); } catch(e) {}
      }, 200);
    } catch(e) {}
    this.laserOsc = null;
    this.laserGain = null;
  }

  playErase() {
    this.init();
    if (!this.ctx || this.isMuted) return;

    const now = this.ctx.currentTime;
    const bufferSize = this.ctx.sampleRate * 0.4;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1000, now);
    filter.frequency.exponentialRampToValueAtTime(100, now + 0.35);
    filter.Q.setValueAtTime(3, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    noise.start(now);
    noise.stop(now + 0.4);
  }

  playClick() {
    this.init();
    if (!this.ctx || this.isMuted) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(1600, now);
    osc.frequency.exponentialRampToValueAtTime(600, now + 0.05);

    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    osc.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    osc.stop(now + 0.07);
  }

  playHover() {
    this.init();
    if (!this.ctx || this.isMuted) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(2400, now);
    gain.gain.setValueAtTime(0.015, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.02);

    osc.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    osc.stop(now + 0.03);
  }

  playExplosion() {
    this.init();
    if (!this.ctx || this.isMuted) return;

    const now = this.ctx.currentTime;
    
    // Sub drop
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(100, now);
    subOsc.frequency.linearRampToValueAtTime(10, now + 1.2);
    
    subGain.gain.setValueAtTime(0.6, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
    
    subOsc.connect(subGain);
    subGain.connect(this.masterGain);
    
    subOsc.start(now);
    subOsc.stop(now + 1.3);

    // Noise crackle
    const bufferSize = this.ctx.sampleRate * 0.8;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noiseNode = this.ctx.createBufferSource();
    noiseNode.buffer = buffer;

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(300, now);
    lowpass.frequency.linearRampToValueAtTime(20, now + 0.8);

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.4, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);

    noiseNode.connect(lowpass);
    lowpass.connect(noiseGain);
    noiseGain.connect(this.masterGain);

    noiseNode.start(now);
    noiseNode.stop(now + 0.9);
  }
}

export const Synth = new CyberSynthEngine();
