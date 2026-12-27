(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GuitarPitch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  function freqToNote(freq) {
    if (!Number.isFinite(freq) || freq < 20 || freq > 2000) return null;
    const midi = Math.round(12 * Math.log2(freq / 440) + 69);
    const noteName = NOTE_NAMES[midi % 12];
    const octave = Math.floor(midi / 12) - 1;
    const targetFreq = 440 * Math.pow(2, (midi - 69) / 12);
    const cents = Math.round(1200 * Math.log2(freq / targetFreq));
    return { note: noteName + octave, name: noteName, octave, midi, cents, freq: targetFreq };
  }

  function estimateFrequency(buffer, sampleRate, options = {}) {
    const minFrequency = options.minFrequency || 70;
    const maxFrequency = options.maxFrequency || 400;
    const threshold = options.threshold || 0.22;
    const minRms = options.minRms || 0.002;
    if (!buffer || buffer.length < 128 || !Number.isFinite(sampleRate) || sampleRate <= 0) return null;

    const factor = Math.max(1, Math.round(sampleRate / 12000));
    const length = Math.floor(buffer.length / factor);
    if (length < 128) return null;

    const samples = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      let sum = 0;
      for (let j = 0; j < factor; j++) sum += buffer[i * factor + j];
      samples[i] = sum / factor;
    }

    let mean = 0;
    for (let i = 0; i < length; i++) mean += samples[i];
    mean /= length;

    let energy = 0;
    for (let i = 0; i < length; i++) {
      samples[i] -= mean;
      energy += samples[i] * samples[i];
    }
    const rms = Math.sqrt(energy / length);
    if (rms < minRms) return null;

    const rate = sampleRate / factor;
    const minLag = Math.max(2, Math.floor(rate / maxFrequency));
    const maxLag = Math.min(Math.ceil(rate / minFrequency), Math.floor(length / 2));
    if (maxLag <= minLag + 2) return null;

    const windowSize = Math.min(1024, length - maxLag);
    if (windowSize < 128) return null;

    const difference = new Float32Array(maxLag + 1);
    for (let lag = 0; lag <= maxLag; lag++) {
      let sum = 0;
      for (let i = 0; i < windowSize; i++) {
        const delta = samples[i] - samples[i + lag];
        sum += delta * delta;
      }
      difference[lag] = sum;
    }

    const normalized = new Float32Array(maxLag + 1);
    normalized[0] = 1;
    let runningSum = 0;
    for (let lag = 1; lag <= maxLag; lag++) {
      runningSum += difference[lag];
      normalized[lag] = runningSum > 0 ? difference[lag] * lag / runningSum : 1;
    }

    let lagEstimate = -1;
    for (let lag = minLag; lag <= maxLag; lag++) {
      if (normalized[lag] < threshold) {
        while (lag + 1 <= maxLag && normalized[lag + 1] < normalized[lag]) lag++;
        lagEstimate = lag;
        break;
      }
    }

    if (lagEstimate === -1) {
      let minimum = Infinity;
      for (let lag = minLag; lag <= maxLag; lag++) {
        if (normalized[lag] < minimum) {
          minimum = normalized[lag];
          lagEstimate = lag;
        }
      }
      if (minimum > 0.35) return null;
    }

    const clarity = 1 - normalized[lagEstimate];
    if (clarity < 0.65) return null;

    let refinedLag = lagEstimate;
    if (lagEstimate > 0 && lagEstimate < maxLag) {
      const left = normalized[lagEstimate - 1];
      const center = normalized[lagEstimate];
      const right = normalized[lagEstimate + 1];
      const denominator = left - 2 * center + right;
      if (Math.abs(denominator) > 1e-12) {
        const shift = 0.5 * (left - right) / denominator;
        if (Math.abs(shift) <= 1) refinedLag += shift;
      }
    }

    const frequency = rate / refinedLag;
    if (!Number.isFinite(frequency) || frequency < minFrequency || frequency > maxFrequency) return null;
    return { frequency, clarity, rms };
  }

  return { estimateFrequency, freqToNote };
});
