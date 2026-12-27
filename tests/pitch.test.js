const test = require('node:test');
const assert = require('node:assert/strict');
const { estimateFrequency, freqToNote } = require('../public/pitch.js');

const STRINGS = [82.41, 110, 146.83, 196, 246.94, 329.63];

function makeSignal({ frequency, sampleRate = 48000, size = 8192, amplitude = 0.25, noise = 0, harmonics = [1, 0.45, 0.22, 0.1], decay = 0 }) {
  const input = new Float32Array(size);
  let seed = 123456789;
  const random = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  for (let i = 0; i < size; i++) {
    const t = i / sampleRate;
    const envelope = Math.exp(-decay * t);
    input[i] = noise * random();
    for (let h = 1; h <= harmonics.length; h++) {
      input[i] += amplitude * envelope * harmonics[h - 1] * Math.sin(2 * Math.PI * frequency * h * t + h * 0.17);
    }
  }
  return input;
}

function centsBetween(actual, expected) {
  return Math.abs(1200 * Math.log2(actual / expected));
}

test('freqToNote riconosce le note e rifiuta frequenze non valide', () => {
  assert.equal(freqToNote(82.41).note, 'E2');
  assert.equal(freqToNote(110).note, 'A2');
  assert.equal(freqToNote(329.63).note, 'E4');
  assert.equal(freqToNote(NaN), null);
  assert.equal(freqToNote(Infinity), null);
  assert.equal(freqToNote(0), null);
});

test('rilevance tutte le corde con armoniche a due sample rate e due dimensioni buffer', () => {
  for (const sampleRate of [44100, 48000]) {
    for (const size of [4096, 8192]) {
      for (const frequency of STRINGS) {
        const result = estimateFrequency(makeSignal({ frequency, sampleRate, size }), sampleRate);
        assert.ok(result, `${frequency} Hz non rilevato a ${sampleRate} Hz/${size} campioni`);
        assert.ok(centsBetween(result.frequency, frequency) < 2, `${frequency} Hz: errore ${centsBetween(result.frequency, frequency)} cents`);
        assert.ok(result.clarity > 0.9);
      }
    }
  }
});

test('segue una corda scordata di quaranta cents', () => {
  for (const cents of [-40, -15, 15, 40]) {
    const frequency = 82.41 * Math.pow(2, cents / 1200);
    const result = estimateFrequency(makeSignal({ frequency }), 48000);
    assert.ok(result);
    assert.ok(centsBetween(result.frequency, frequency) < 2);
  }
});

test('non scambia la fondamentale per una armonica forte', () => {
  const result = estimateFrequency(makeSignal({ frequency: 110, harmonics: [0.25, 1, 0.3], noise: 0.005 }), 48000);
  assert.ok(result);
  assert.ok(centsBetween(result.frequency, 110) < 2);
});

test('rileva un segnale chitarra decayente con rumore', () => {
  const result = estimateFrequency(makeSignal({ frequency: 146.83, noise: 0.002, decay: 3 }), 48000);
  assert.ok(result);
  assert.ok(centsBetween(result.frequency, 146.83) < 5);
});

test('rifiuta silenzio, segnale troppo debole e rumore bianco', () => {
  assert.equal(estimateFrequency(new Float32Array(8192), 48000), null);
  assert.equal(estimateFrequency(makeSignal({ frequency: 110, amplitude: 0.0005 }), 48000), null);
  assert.equal(estimateFrequency(makeSignal({ frequency: 0, amplitude: 0, harmonics: [], noise: 0.08 }), 48000), null);
});

test('accetta un segnale debole ma leggibile', () => {
  const result = estimateFrequency(makeSignal({ frequency: 110, amplitude: 0.003 }), 48000);
  assert.ok(result);
  assert.ok(centsBetween(result.frequency, 110) < 2);
});
