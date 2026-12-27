// guitar-ghiro — Guida interattiva all'accordatura della chitarra

// ─── Dati delle corde (accordatura standard) ───
const STRINGS = [
  { number: 6, note: 'E2', name: 'Mi grave', freq: 82.41, color: '#5D4037', peg: 'left-3', direction: 'antiorario' },
  { number: 5, note: 'A2', name: 'La', freq: 110.00, color: '#6D4C41', peg: 'left-2', direction: 'antiorario' },
  { number: 4, note: 'D3', name: 'Re', freq: 146.83, color: '#795548', peg: 'left-1', direction: 'antiorario' },
  { number: 3, note: 'G3', name: 'Sol', freq: 196.00, color: '#8D6E63', peg: 'right-1', direction: 'orario' },
  { number: 2, note: 'B3', name: 'Si', freq: 246.94, color: '#A1887F', peg: 'right-2', direction: 'orario' },
  { number: 1, note: 'E4', name: 'Mi acuto', freq: 329.63, color: '#BCAAA4', peg: 'right-3', direction: 'orario' },
];

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// ─── Stato ───
const state = {
  currentStringIndex: 0,
  tunedStrings: new Set(),
  audioContext: null,
  analyser: null,
  microphone: null,
  mediaStream: null,
  detectorTimer: null,
  pitchBuffer: null,
  referenceOscillator: null,
  referenceGain: null,
  referenceTimer: null,
  referenceRequest: 0,
  isPlayingReference: false,
  micStarting: false,
  stablePitchCount: 0,
};

// ─── Elementi DOM ───
const $ = (id) => document.getElementById(id);

// ─── Utility ───
function freqToNote(freq) {
  if (!freq || freq < 20 || freq > 2000) return null;
  const midi = Math.round(12 * Math.log2(freq / 440) + 69);
  const noteName = NOTE_NAMES[midi % 12];
  const octave = Math.floor(midi / 12) - 1;
  const targetFreq = 440 * Math.pow(2, (midi - 69) / 12);
  const cents = Math.round(1200 * Math.log2(freq / targetFreq));
  return { note: noteName + octave, name: noteName, octave, midi, cents, freq: targetFreq };
}

function findClosestString(freq) {
  if (!freq) return null;
  let closest = null;
  let minDiff = Infinity;
  for (let i = 0; i < STRINGS.length; i++) {
    const diff = Math.abs(1200 * Math.log2(freq / STRINGS[i].freq));
    if (diff < minDiff) {
      minDiff = diff;
      closest = i;
    }
  }
  return minDiff < 200 ? closest : null; // entro 200 cents
}

function showToast(msg, duration = 3000) {
  const toast = $('toast');
  toast.textContent = msg;
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), duration);
}

function setAudioStatus(message) {
  const element = $('audio-status');
  if (element) element.textContent = message;
}

// ─── Audio: nota di riferimento ───
async function ensureAudioContext() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw new Error('Web Audio non supportato dal browser.');
  if (!state.audioContext || state.audioContext.state === 'closed') {
    state.audioContext = new AudioContextClass();
  }
  if (state.audioContext.state !== 'running') {
    await state.audioContext.resume();
  }
  return state.audioContext;
}

async function playReferenceTone(freq, duration = 3000) {
  stopReferenceTone();
  const request = state.referenceRequest;
  state.isPlayingReference = true;
  updateReferenceButton();
  setAudioStatus('Avvio dell’audio…');
  try {
    const ctx = await ensureAudioContext();
    if (request !== state.referenceRequest) return false;

    state.referenceOscillator = ctx.createOscillator();
    state.referenceGain = ctx.createGain();
    const now = ctx.currentTime;
    if (typeof ctx.createPeriodicWave === 'function') {
      const real = new Float32Array(8);
      const imag = new Float32Array([0, 0.65, 0.35, 0.22, 0.14, 0.09, 0.06, 0.03]);
      state.referenceOscillator.setPeriodicWave(ctx.createPeriodicWave(real, imag));
    } else {
      state.referenceOscillator.type = 'triangle';
    }
    state.referenceOscillator.frequency.setValueAtTime(freq, now);
    state.referenceGain.gain.setValueAtTime(0, now);
    state.referenceGain.gain.linearRampToValueAtTime(0.22, now + 0.03);
    state.referenceOscillator.connect(state.referenceGain);
    state.referenceGain.connect(ctx.destination);
    state.referenceOscillator.start(now);
    setAudioStatus(`In riproduzione: ${freq.toFixed(1)} Hz`);

    state.referenceTimer = setTimeout(() => {
      if (request === state.referenceRequest) {
        stopReferenceTone();
        setAudioStatus('Nota terminata.');
      }
    }, duration);
    return true;
  } catch (err) {
    if (request === state.referenceRequest) {
      stopReferenceTone();
      const message = `Audio non disponibile: ${err.message}`;
      setAudioStatus(message);
      showToast(message, 6000);
    }
    return false;
  }
}

function stopReferenceTone() {
  state.referenceRequest += 1;
  if (state.referenceTimer !== null) {
    clearTimeout(state.referenceTimer);
    state.referenceTimer = null;
  }
  const oscillator = state.referenceOscillator;
  const gain = state.referenceGain;
  state.referenceOscillator = null;
  state.referenceGain = null;
  state.isPlayingReference = false;
  if (oscillator && gain && state.audioContext) {
    try {
      const now = state.audioContext.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + 0.04);
      oscillator.stop(now + 0.06);
    } catch (e) {}
  }
  updateReferenceButton();
}

function updateReferenceButton() {
  const btn = $('btn-play-reference');
  const s = STRINGS[state.currentStringIndex];
  btn.textContent = state.isPlayingReference
    ? '⏹ Ferma il suono'
    : `▶ Ascolta ${s.note} (${s.freq.toFixed(1)} Hz)`;
  if (state.isPlayingReference) btn.classList.remove('primary');
  else btn.classList.add('primary');
}

// ─── Audio: rilevamento microfono ───
function microphoneErrorMessage(err) {
  if (err && err.name === 'NotAllowedError') {
    return 'Permesso microfono negato: consenti l’accesso nelle impostazioni del browser e riprova.';
  }
  if (err && err.name === 'NotFoundError') {
    return 'Nessun microfono disponibile su questo dispositivo.';
  }
  if (err && err.name === 'NotReadableError') {
    return 'Il microfono è occupato da un’altra app. Chiudila e riprova.';
  }
  return `Impossibile attivare il microfono: ${err && err.message ? err.message : err}`;
}

async function startMicrophone() {
  if (state.micStarting || state.mediaStream) return;
  state.micStarting = true;
  const button = $('btn-mic');
  button.disabled = true;
  button.textContent = '🎤 Attesa permesso…';
  stopReferenceTone();
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microfono non disponibile: apri l’app in HTTPS oppure in localhost con un browser aggiornato.');
    }
    if (!window.GuitarPitch) throw new Error('Modulo di rilevamento non caricato: ricarica la pagina.');
    const audioPromise = ensureAudioContext();
    const mediaPromise = navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        autoGainControl: false,
        noiseSuppression: false,
      },
    });
    const [audioResult, mediaResult] = await Promise.allSettled([audioPromise, mediaPromise]);
    if (mediaResult.status === 'fulfilled') state.mediaStream = mediaResult.value;
    if (audioResult.status === 'rejected') throw audioResult.reason;
    if (mediaResult.status === 'rejected') throw mediaResult.reason;
    const ctx = audioResult.value;
    state.microphone = ctx.createMediaStreamSource(state.mediaStream);
    state.analyser = ctx.createAnalyser();
    state.analyser.fftSize = 8192;
    state.pitchBuffer = new Float32Array(state.analyser.fftSize);
    state.microphone.connect(state.analyser);
    state.stablePitchCount = 0;

    button.textContent = '🎤 Ferma microfono';
    button.classList.remove('primary');
    button.disabled = false;
    $('detector-panel').style.display = 'block';
    setAudioStatus('Microfono attivo: suona una corda vicino al telefono.');
    detectPitch();
    showToast('Microfono attivo! Suona una corda.');
  } catch (err) {
    stopMicrophone();
    const message = microphoneErrorMessage(err);
    setAudioStatus(message);
    showToast(message, 7000);
  } finally {
    state.micStarting = false;
    button.disabled = false;
  }
}

function stopMicrophone() {
  if (state.detectorTimer !== null) {
    clearTimeout(state.detectorTimer);
    state.detectorTimer = null;
  }
  if (state.mediaStream) {
    state.mediaStream.getTracks().forEach((track) => track.stop());
  }
  state.mediaStream = null;
  state.analyser = null;
  state.microphone = null;
  state.pitchBuffer = null;
  state.stablePitchCount = 0;
  $('btn-mic').textContent = '🎤 Attiva microfono';
  $('btn-mic').classList.add('primary');
  $('btn-mic').disabled = false;
  $('detector-panel').style.display = 'none';
  clearPitchDisplay();
}

function autoCorrelate(buffer, sampleRate) {
  if (!window.GuitarPitch) return -1;
  const result = window.GuitarPitch.estimateFrequency(buffer, sampleRate, { minFrequency: 60, maxFrequency: 500 });
  return result ? result.frequency : -1;
}

function clearPitchDisplay() {
  $('detected-note').textContent = '—';
  $('detected-frequency').textContent = '— Hz';
  $('tuning-status').textContent = 'Suona la corda e regola il meccanico';
  $('tuning-status').className = 'tuning-status';
  $('cents-display').textContent = '';
  $('meter-needle').style.left = '50%';
}

function detectPitch() {
  if (!state.analyser || !state.audioContext) return;
  if (state.isPlayingReference) {
    state.stablePitchCount = 0;
    state.detectorTimer = setTimeout(detectPitch, 100);
    return;
  }

  try {
    const buf = state.pitchBuffer || new Float32Array(state.analyser.fftSize);
    if (typeof state.analyser.getFloatTimeDomainData === 'function') {
      state.analyser.getFloatTimeDomainData(buf);
    } else {
      const bytes = new Uint8Array(buf.length);
      state.analyser.getByteTimeDomainData(bytes);
      for (let i = 0; i < buf.length; i++) buf[i] = (bytes[i] - 128) / 128;
    }

    const freq = autoCorrelate(buf, state.audioContext.sampleRate);
    if (Number.isFinite(freq) && freq > 0 && freq < 2000) {
      const noteInfo = freqToNote(freq);
      const target = STRINGS[state.currentStringIndex];

      if (noteInfo) {
        $('detected-note').textContent = noteInfo.note;
        $('detected-frequency').textContent = `${freq.toFixed(1)} Hz`;
        const centsDiff = Math.round(1200 * Math.log2(freq / target.freq));
        const absCents = Math.abs(centsDiff);
        const clampedCents = Math.max(-50, Math.min(50, centsDiff));
        $('meter-needle').style.left = `${((clampedCents + 50) / 100) * 100}%`;

        const statusEl = $('tuning-status');
        const centsEl = $('cents-display');
        state.stablePitchCount = absCents < 5 ? state.stablePitchCount + 1 : 0;

        if (absCents < 5 && state.stablePitchCount >= 3) {
          statusEl.textContent = '✓ Perfetto! Corda accordata!';
          statusEl.className = 'tuning-status tuned';
          centsEl.textContent = `${centsDiff > 0 ? '+' : ''}${centsDiff} cents`;
          markStringTuned(state.currentStringIndex);
        } else if (absCents < 5) {
          statusEl.textContent = 'Quasi: mantieni la nota…';
          statusEl.className = 'tuning-status';
          centsEl.textContent = `${centsDiff > 0 ? '+' : ''}${centsDiff} cents`;
        } else if (centsDiff < 0) {
          statusEl.textContent = '↓ Troppo bassa — stringi il meccanico';
          statusEl.className = 'tuning-status flat';
          centsEl.textContent = `${centsDiff} cents (calante)`;
        } else {
          statusEl.textContent = '↑ Troppo alta — allenta il meccanico';
          statusEl.className = 'tuning-status sharp';
          centsEl.textContent = `+${centsDiff} cents (crescente)`;
        }
      }
    } else {
      state.stablePitchCount = 0;
      clearPitchDisplay();
      $('tuning-status').textContent = 'Suona la corda: segnale assente o non chiaro.';
    }
  } catch (err) {
    stopMicrophone();
    const message = `Rilevamento interrotto: ${err.message}`;
    setAudioStatus(message);
    showToast(message, 6000);
    return;
  }

  state.detectorTimer = setTimeout(detectPitch, 100);
}

// ─── Navigazione step ───
function renderStep() {
  if (state.isPlayingReference) stopReferenceTone();
  state.stablePitchCount = 0;
  const s = STRINGS[state.currentStringIndex];
  const total = STRINGS.length;

  $('step-number').textContent = `Passo ${state.currentStringIndex + 1} di ${total}`;
  $('step-title').textContent = `La ${ordinal(s.number)} corda — ${s.name} (${s.note})`;

  // Istruzioni
  const pegSide = s.peg.startsWith('left') ? 'sinistro' : 'destro';
  const pegPosition = s.peg.endsWith('1') ? 'in alto' : s.peg.endsWith('2') ? 'al centro' : 'in basso';
  $('instruction-text').innerHTML = `
    <strong>Corda ${s.number} — ${s.name} (${s.note}, ${s.freq.toFixed(1)} Hz)</strong><br><br>
    1. Trova il meccanico <strong>${pegSide} ${pegPosition}</strong> sulla paletta (vedi figura).<br>
    2. Pizzica la corda ${s.number} (quella più ${s.number === 6 ? 'spessa e grave' : s.number === 1 ? 'sottile e acuta' : 'di mezzo'}).<br>
    3. Ascolta la nota di riferimento e confrontala con la tua corda.<br>
    4. Gira il meccanico <strong>in senso ${s.direction}</strong> per ${s.direction === 'antiorario' ? 'alzare' : 'abbassare'} la tensione e aumentare l'altezza della nota.<br>
    5. Continua finché la corda non suona alla stessa altezza della nota di riferimento.
  `;

  // Suggerimento
  const tips = [
    'questa è la corda più spessa. Suona con il pollice per un suono più pieno.',
    'questa corda è spesso quella che si scorda più facilmente. Controllala spesso!',
    'questa corda è al centro del manico. Usala come riferimento per le altre.',
    'questa corda è la prima delle tre acute. Fai attenzione a non confonderla con la 2ª.',
    'questa corda è molto sensibile: basta poco per variarne l\'accordatura.',
    'questa è la corda più sottile. Suonala con delicatezza per non romperla.',
  ];
  $('tip-text').textContent = tips[state.currentStringIndex];

  // Figura: evidenzia la corda attiva
  highlightActiveString(s.number);

  // Nota di riferimento
  $('target-note').textContent = `Target: ${s.note} (${s.freq.toFixed(1)} Hz)`;

  // Pulsanti navigazione
  $('btn-prev').disabled = state.currentStringIndex === 0;
  $('btn-next').disabled = state.currentStringIndex === total - 1;

  // Progress dots
  renderProgress();
  renderReferenceTable();
  updateReferenceButton();
}

function ordinal(n) {
  return ['zero', 'prima', 'seconda', 'terza', 'quarta', 'quinta', 'sesta'][n] || `${n}ª`;
}

function highlightActiveString(stringNum) {
  // Nascondi tutti gli evidenziazioni
  for (let i = 1; i <= 6; i++) {
    const el = $(`string-${i}`);
    if (el) {
      el.setAttribute('stroke-width', i === 6 ? '3' : i === 5 ? '2.5' : i === 4 ? '2' : i === 3 ? '1.8' : i === 2 ? '1.5' : '1.2');
      el.setAttribute('stroke', ['#989898', '#A8A8A8', '#B8B8B8', '#C8C8C8', '#D8D8D8', '#E8E8E8'][i - 1]);
    }
  }

  // Evidenzia la corda attiva
  const activeEl = $(`string-${stringNum}`);
  if (activeEl) {
    activeEl.setAttribute('stroke', '#4CAF50');
    activeEl.setAttribute('stroke-width', '5');
  }

  // Evidenzia il meccanico corrispondente
  const s = STRINGS[state.currentStringIndex];
  for (const side of ['left', 'right']) {
    for (let i = 1; i <= 3; i++) {
      const peg = $(`peg-${side}-${i}`);
      if (peg) {
        const circle = peg.querySelector('circle');
        if (circle) {
          circle.setAttribute('fill', `# peg-${side}-${i}` === `#${s.peg}` ? '#4CAF50' : '#C0C0C0');
          circle.setAttribute('stroke', `# peg-${side}-${i}` === `#${s.peg}` ? '#2E7D32' : '#888');
        }
      }
    }
  }

  // Aggiorna didascalia
  const pegSide = s.peg.startsWith('left') ? 'sinistra' : 'destra';
  $('figure-caption').textContent = `Il meccanico della ${ordinal(s.number)} corda è quello ${pegSide} (evidenziato in verde). Gira in senso ${s.direction} per accordare.`;
}

function renderProgress() {
  const container = $('string-progress');
  container.innerHTML = '';
  for (let i = 0; i < STRINGS.length; i++) {
    const s = STRINGS[i];
    const dot = document.createElement('div');
    dot.className = 'string-dot';
    if (i === state.currentStringIndex) dot.classList.add('active');
    if (state.tunedStrings.has(i)) dot.classList.add('tuned');
    dot.textContent = s.number;
    dot.title = `${s.name} (${s.note})`;
    dot.style.borderColor = s.color;
    dot.addEventListener('click', () => {
      state.currentStringIndex = i;
      renderStep();
    });
    container.appendChild(dot);
  }
}

function renderReferenceTable() {
  const tbody = $('reference-table-body');
  tbody.innerHTML = '';
  for (let i = 0; i < STRINGS.length; i++) {
    const s = STRINGS[i];
    const tr = document.createElement('tr');
    if (i === state.currentStringIndex) tr.className = 'active-row';

    const pegSide = s.peg.startsWith('left') ? 'Sinistro' : 'Destro';
    const pegPos = s.peg.endsWith('1') ? 'alto' : s.peg.endsWith('2') ? 'centro' : 'basso';

    tr.innerHTML = `
      <td><span class="string-badge" style="background:${s.color}">${s.number}</span></td>
      <td><strong>${s.note}</strong> — ${s.name}</td>
      <td>${s.freq.toFixed(2)} Hz</td>
      <td>${pegSide} ${pegPos}</td>
      <td><button class="btn ghost" data-freq="${s.freq}" data-note="${s.note}" style="padding:4px 10px;font-size:12px">▶</button></td>
    `;

    tr.querySelector('button').addEventListener('click', async (e) => {
      const button = e.currentTarget;
      const freq = parseFloat(button.dataset.freq);
      const played = await playReferenceTone(freq);
      if (played) showToast(`Riproduco ${button.dataset.note} (${freq.toFixed(1)} Hz)`);
    });

    tbody.appendChild(tr);
  }
}

function markStringTuned(index) {
  if (!state.tunedStrings.has(index)) {
    state.tunedStrings.add(index);
    renderProgress();
    showToast(`✓ Corda ${STRINGS[index].number} accordata!`, 2000);

    // Passa automaticamente alla corda successiva se non è l'ultima
    if (index < STRINGS.length - 1) {
      setTimeout(() => {
        state.currentStringIndex = index + 1;
        renderStep();
      }, 1500);
    } else {
      showToast('🎉 Tutte le corde sono accordate! Buon suonare!', 5000);
    }
  }
}

// ─── Event listener ───
function init() {
  $('btn-prev').addEventListener('click', () => {
    if (state.currentStringIndex > 0) {
      state.currentStringIndex--;
      renderStep();
    }
  });

  $('btn-next').addEventListener('click', () => {
    if (state.currentStringIndex < STRINGS.length - 1) {
      state.currentStringIndex++;
      renderStep();
    }
  });

  $('btn-play-reference').addEventListener('click', async () => {
    if (state.isPlayingReference) {
      stopReferenceTone();
      setAudioStatus('Audio fermato.');
    } else {
      const s = STRINGS[state.currentStringIndex];
      await playReferenceTone(s.freq);
    }
  });

  $('btn-mic').addEventListener('click', async () => {
    if (state.mediaStream) {
      stopMicrophone();
      setAudioStatus('Microfono fermato.');
    } else {
      await startMicrophone();
    }
  });

  $('btn-reference').addEventListener('click', () => {
    // Suona tutte le note in sequenza
    let i = 0;
    const playNext = async () => {
      if (i >= STRINGS.length) return;
      const played = await playReferenceTone(STRINGS[i].freq, 1400);
      if (!played) return;
      showToast(`Nota ${STRINGS[i].note} — ${STRINGS[i].name}`, 1500);
      i++;
      if (i < STRINGS.length) setTimeout(playNext, 1600);
    };
    playNext();
  });

  // Inizializza
  renderStep();
}

document.addEventListener('DOMContentLoaded', init);
