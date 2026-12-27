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
  rafId: null,
  referenceOscillator: null,
  referenceGain: null,
  isPlayingReference: false,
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

// ─── Audio: nota di riferimento ───
function ensureAudioContext() {
  if (!state.audioContext) {
    state.audioContext = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (state.audioContext.state === 'suspended') {
    state.audioContext.resume();
  }
  return state.audioContext;
}

function playReferenceTone(freq) {
  const ctx = ensureAudioContext();
  stopReferenceTone();

  state.referenceOscillator = ctx.createOscillator();
  state.referenceGain = ctx.createGain();

  state.referenceOscillator.type = 'sine';
  state.referenceOscillator.frequency.setValueAtTime(freq, ctx.currentTime);

  state.referenceGain.gain.setValueAtTime(0, ctx.currentTime);
  state.referenceGain.gain.linearRampToValueAtTime(0.3, ctx.currentTime + 0.05);

  state.referenceOscillator.connect(state.referenceGain);
  state.referenceGain.connect(ctx.destination);

  state.referenceOscillator.start();
  state.isPlayingReference = true;

  // Auto-stop dopo 3 secondi
  setTimeout(() => {
    if (state.isPlayingReference) stopReferenceTone();
  }, 3000);
}

function stopReferenceTone() {
  if (state.referenceOscillator) {
    try {
      const ctx = state.audioContext;
      state.referenceGain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.1);
      state.referenceOscillator.stop(ctx.currentTime + 0.15);
    } catch (e) { /* già fermato */ }
    state.referenceOscillator = null;
    state.referenceGain = null;
    state.isPlayingReference = false;
    updateReferenceButton();
  }
}

function updateReferenceButton() {
  const btn = $('btn-play-reference');
  const s = STRINGS[state.currentStringIndex];
  if (state.isPlayingReference) {
    btn.innerHTML = '⏹ Ferma il suono';
    btn.classList.remove('primary');
  } else {
    btn.innerHTML = `▶ Ascolta <span id="reference-note-name">${s.note}</span> (<span id="reference-freq">${s.freq.toFixed(1)}</span> Hz)`;
    btn.classList.add('primary');
  }
}

// ─── Audio: rilevamento microfono ───
async function startMicrophone() {
  try {
    const ctx = ensureAudioContext();
    state.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        autoGainControl: false,
        noiseSuppression: false,
      },
    });

    state.microphone = ctx.createMediaStreamSource(state.mediaStream);
    state.analyser = ctx.createAnalyser();
    state.analyser.fftSize = 4096;
    state.microphone.connect(state.analyser);

    $('btn-mic').textContent = '🎤 Microfono attivo';
    $('btn-mic').classList.remove('primary');
    $('btn-mic').disabled = true;
    $('detector-panel').style.display = 'block';

    detectPitch();
    showToast('Microfono attivo! Suona una corda.');
  } catch (err) {
    showToast('Impossibile accedere al microfono: ' + err.message, 5000);
  }
}

function stopMicrophone() {
  if (state.rafId) cancelAnimationFrame(state.rafId);
  if (state.mediaStream) {
    state.mediaStream.getTracks().forEach((t) => t.stop());
    state.mediaStream = null;
  }
  state.analyser = null;
  state.microphone = null;
  $('btn-mic').textContent = '🎤 Attiva microfono';
  $('btn-mic').classList.add('primary');
  $('btn-mic').disabled = false;
  $('detector-panel').style.display = 'none';
}

function autoCorrelate(buffer, sampleRate) {
  // Algoritmo di autocorrelazione per rilevamento pitch
  const SIZE = buffer.length;
  let rms = 0;
  for (let i = 0; i < SIZE; i++) rms += buffer[i] * buffer[i];
  rms = Math.sqrt(rms / SIZE);
  if (rms < 0.01) return -1; // segnale troppo debole

  let r1 = 0, r2 = SIZE - 1;
  const threshold = 0.2;
  for (let i = 0; i < SIZE / 2; i++) {
    if (Math.abs(buffer[i]) < threshold) { r1 = i; break; }
  }
  for (let i = 1; i < SIZE / 2; i++) {
    if (Math.abs(buffer[SIZE - i]) < threshold) { r2 = SIZE - i; break; }
  }

  const buf = buffer.slice(r1, r2);
  const n = buf.length;
  const c = new Array(n).fill(0);

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n - i; j++) {
      c[i] += buf[j] * buf[j + i];
    }
  }

  let d = 0;
  while (c[d] > c[d + 1]) d++;
  let maxval = -1, maxpos = -1;
  for (let i = d; i < n; i++) {
    if (c[i] > maxval) { maxval = c[i]; maxpos = i; }
  }

  let T0 = maxpos;
  const x1 = c[T0 - 1], x2 = c[T0], x3 = c[T0 + 1];
  const a = (x1 + x3 - 2 * x2) / 2;
  const b = (x3 - x1) / 2;
  if (a) T0 = T0 - b / (2 * a);

  return sampleRate / T0;
}

function detectPitch() {
  if (!state.analyser) return;

  const buf = new Float32Array(state.analyser.fftSize);
  state.analyser.getFloatTimeDomainData(buf);

  const freq = autoCorrelate(buf, state.audioContext.sampleRate);

  if (freq > 0 && freq < 2000) {
    const noteInfo = freqToNote(freq);
    const target = STRINGS[state.currentStringIndex];

    if (noteInfo) {
      $('detected-note').textContent = noteInfo.note;

      // Calcola i cents rispetto alla corda target
      const centsDiff = Math.round(1200 * Math.log2(freq / target.freq));
      const absCents = Math.abs(centsDiff);

      // Aggiorna il meter (range: -50 a +50 cents)
      const clampedCents = Math.max(-50, Math.min(50, centsDiff));
      const percentage = (clampedCents + 50) / 100;
      $('meter-needle').style.left = `${percentage * 100}%`;

      // Stato
      const statusEl = $('tuning-status');
      const centsEl = $('cents-display');

      if (absCents < 5) {
        statusEl.textContent = '✓ Perfetto! Corda accordata!';
        statusEl.className = 'tuning-status tuned';
        centsEl.textContent = `${centsDiff > 0 ? '+' : ''}${centsDiff} cents`;
        markStringTuned(state.currentStringIndex);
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
    $('detected-note').textContent = '—';
    $('tuning-status').textContent = 'Suona la corda…';
    $('tuning-status').className = 'tuning-status';
    $('cents-display').textContent = '';
  }

  state.rafId = requestAnimationFrame(detectPitch);
}

// ─── Navigazione step ───
function renderStep() {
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
  $('reference-note-name').textContent = s.note;
  $('reference-freq').textContent = s.freq.toFixed(1);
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

    tr.querySelector('button').addEventListener('click', (e) => {
      const freq = parseFloat(e.target.dataset.freq);
      playReferenceTone(freq);
      showToast(`Riproduco ${e.target.dataset.note} (${freq.toFixed(1)} Hz)`);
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

  $('btn-play-reference').addEventListener('click', () => {
    if (state.isPlayingReference) {
      stopReferenceTone();
    } else {
      const s = STRINGS[state.currentStringIndex];
      playReferenceTone(s.freq);
      updateReferenceButton();
    }
  });

  $('btn-mic').addEventListener('click', () => {
    if (state.mediaStream) {
      stopMicrophone();
    } else {
      startMicrophone();
    }
  });

  $('btn-reference').addEventListener('click', () => {
    // Suona tutte le note in sequenza
    let i = 0;
    const playNext = () => {
      if (i >= STRINGS.length) return;
      playReferenceTone(STRINGS[i].freq);
      showToast(`Nota ${STRINGS[i].note} — ${STRINGS[i].name}`, 1500);
      i++;
      if (i < STRINGS.length) setTimeout(playNext, 1800);
    };
    playNext();
  });

  // Inizializza
  renderStep();
}

document.addEventListener('DOMContentLoaded', init);
