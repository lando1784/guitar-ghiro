const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const GuitarPitch = require('../public/pitch.js');

const appSource = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const html = fs.readFileSync(require.resolve('../public/index.html'), 'utf8');

class FakeClassList {
  constructor() { this.values = new Set(); }
  add(...names) { names.forEach((name) => this.values.add(name)); }
  remove(...names) { names.forEach((name) => this.values.delete(name)); }
  contains(name) { return this.values.has(name); }
}

class FakeElement {
  constructor(id = '', tagName = 'div') {
    this.id = id;
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.style = {};
    this.dataset = {};
    this.attributes = {};
    this.listeners = {};
    this.classList = new FakeClassList();
    this.className = '';
    this.textContent = '';
    this.disabled = false;
    this._innerHTML = '';
  }
  set innerHTML(value) {
    this._innerHTML = value;
    if (this.tagName === 'TR') {
      this.button = new FakeElement('', 'button');
      const freq = value.match(/data-freq="([^"]+)"/);
      const note = value.match(/data-note="([^"]+)"/);
      if (freq) this.button.dataset.freq = freq[1];
      if (note) this.button.dataset.note = note[1];
    }
  }
  get innerHTML() { return this._innerHTML; }
  addEventListener(type, callback) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(callback);
  }
  appendChild(child) { this.children.push(child); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  querySelector(selector) {
    if (selector === 'circle') {
      if (!this.circle) this.circle = new FakeElement('', 'circle');
      return this.circle;
    }
    if (selector === 'button') return this.button || null;
    return null;
  }
}

function createHarness({ resume, getUserMedia, frequency = 82.41 } = {}) {
  const ids = [...html.matchAll(/id="([^"]+)"/g)].map((match) => match[1]);
  const elements = new Map(ids.map((id) => [id, new FakeElement(id)]));
  const document = {
    getElementById(id) { return elements.get(id) || null; },
    createElement(tagName) { return new FakeElement('', tagName); },
    addEventListener() {},
  };
  const timers = new Map();
  let timerId = 0;
  const setTimeoutFake = (callback, delay) => {
    const id = ++timerId;
    timers.set(id, { callback, delay });
    return id;
  };
  const clearTimeoutFake = (id) => timers.delete(id);

  class FakeAudioContext {
    constructor() {
      this.state = 'suspended';
      this.currentTime = 0;
      this.sampleRate = 48000;
      this.destination = {};
      this.resumeCalls = 0;
      this.oscillators = [];
    }
    async resume() {
      this.resumeCalls += 1;
      if (resume) return resume(this);
      this.state = 'running';
    }
    createOscillator() {
      const context = this;
      const oscillator = {
        frequency: { setValueAtTime(value) { oscillator.frequencyValue = value; } },
        connect() {},
        start() { oscillator.started = true; oscillator.startedState = context.state; },
        stop() { oscillator.stopped = true; },
        setPeriodicWave(wave) { oscillator.wave = wave; },
      };
      this.oscillators.push(oscillator);
      return oscillator;
    }
    createGain() {
      return {
        gain: {
          value: 0,
          setValueAtTime(value) { this.value = value; },
          linearRampToValueAtTime(value) { this.value = value; },
          cancelScheduledValues() {},
        },
        connect() {},
      };
    }
    createPeriodicWave(real, imag) { return { real, imag }; }
    createMediaStreamSource() { return { connect() {} }; }
    createAnalyser() {
      const context = this;
      return {
        fftSize: 2048,
        getFloatTimeDomainData(buffer) {
          for (let i = 0; i < buffer.length; i++) {
            const t = i / context.sampleRate;
            buffer[i] = 0.25 * Math.sin(2 * Math.PI * frequency * t)
              + 0.1 * Math.sin(2 * Math.PI * frequency * 2 * t);
          }
        },
      };
    }
  }

  const stream = {
    tracks: [{ stopped: false, stop() { this.stopped = true; } }],
    getTracks() { return this.tracks; },
  };
  const navigator = {
    mediaDevices: {
      getUserMedia: getUserMedia || (async () => stream),
    },
  };
  const window = { AudioContext: FakeAudioContext, GuitarPitch };
  const context = vm.createContext({
    window,
    document,
    navigator,
    console,
    Float32Array,
    Uint8Array,
    setTimeout: setTimeoutFake,
    clearTimeout: clearTimeoutFake,
  });
  const exposed = `${appSource}\n;globalThis.__app = { state, init, renderStep, playReferenceTone, stopReferenceTone, startMicrophone, stopMicrophone, detectPitch };`;
  vm.runInContext(exposed, context);
  return { app: context.__app, elements, stream, timers, window };
}

test('la nota di riferimento attende lo sblocco audio e sopravvive al cambio passo', async () => {
  let releaseResume;
  const harness = createHarness({
    resume: (context) => new Promise((resolve) => {
      releaseResume = () => {
        context.state = 'running';
        resolve();
      };
    }),
  });
  harness.app.init();
  const playing = harness.app.playReferenceTone(82.41);
  assert.equal(harness.app.state.isPlayingReference, true);
  assert.equal(harness.app.state.audioContext.oscillators.length, 0);
  releaseResume();
  assert.equal(await playing, true);
  const audio = harness.app.state.audioContext;
  assert.equal(audio.resumeCalls, 1);
  assert.equal(audio.oscillators[0].startedState, 'running');
  assert.ok(audio.oscillators[0].wave.imag.length > 2);
  assert.match(harness.elements.get('btn-play-reference').textContent, /Ferma/);
  harness.app.state.currentStringIndex = 1;
  assert.doesNotThrow(() => harness.app.renderStep());
  assert.match(harness.elements.get('btn-play-reference').textContent, /A2/);
  assert.equal(audio.oscillators[0].stopped, true);
});

test('fermare la nota durante lo sblocco audio annulla l’avvio in attesa', async () => {
  let releaseResume;
  const harness = createHarness({
    resume: (context) => new Promise((resolve) => {
      releaseResume = () => {
        context.state = 'running';
        resolve();
      };
    }),
  });
  harness.app.init();
  const playing = harness.app.playReferenceTone(82.41);
  harness.app.stopReferenceTone();
  releaseResume();
  assert.equal(await playing, false);
  assert.equal(harness.app.state.isPlayingReference, false);
  assert.equal(harness.app.state.audioContext.oscillators.length, 0);
  assert.match(harness.elements.get('btn-play-reference').textContent, /Ascolta/);
});

test('un errore di sblocco audio viene mostrato senza lasciare il pulsante bloccato', async () => {
  const harness = createHarness({ resume: async () => { throw new Error('autoplay bloccato'); } });
  harness.app.init();
  assert.equal(await harness.app.playReferenceTone(82.41), false);
  assert.equal(harness.app.state.isPlayingReference, false);
  assert.match(harness.elements.get('audio-status').textContent, /autoplay bloccato/);
  assert.match(harness.elements.get('btn-play-reference').textContent, /Ascolta/);
});

test('il microfono mostra la nota rilevata e può essere fermato', async () => {
  const harness = createHarness();
  harness.app.init();
  await harness.app.startMicrophone();
  assert.equal(harness.app.state.mediaStream, harness.stream);
  assert.equal(harness.elements.get('detected-note').textContent, 'E2');
  assert.notEqual(harness.elements.get('detected-frequency').textContent, '— Hz');
  assert.equal(harness.elements.get('btn-mic').disabled, false);
  assert.match(harness.elements.get('btn-mic').textContent, /Ferma/);
  harness.app.detectPitch();
  harness.app.detectPitch();
  assert.equal(harness.app.state.tunedStrings.has(0), true);
  harness.app.stopMicrophone();
  assert.equal(harness.stream.tracks[0].stopped, true);
  assert.equal(harness.app.state.mediaStream, null);
  assert.equal(harness.elements.get('detector-panel').style.display, 'none');
});

test('il permesso microfono negato mostra un errore e riattiva il pulsante', async () => {
  const harness = createHarness({
    getUserMedia: async () => {
      const error = new Error('permesso negato');
      error.name = 'NotAllowedError';
      throw error;
    },
  });
  harness.app.init();
  await harness.app.startMicrophone();
  assert.equal(harness.app.state.mediaStream, null);
  assert.equal(harness.elements.get('btn-mic').disabled, false);
  assert.match(harness.elements.get('audio-status').textContent, /Permesso microfono negato/);
});
