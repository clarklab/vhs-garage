// Auto-stop timer for the capture deck: "record for N minutes, then stop"
// so someone can start a long tape and walk away.
//
// Deliberately self-contained: it never touches the recorder directly.
// It watches isRecording() once a second and, when time is up, clicks
// #rec-btn — the exact same stop-and-save path as a person pressing STOP
// (or the R shortcut). Nothing in the record/save pipeline changes.
//
// Behaviour:
//   - Set while recording   → stops N minutes from the moment it's set.
//   - Set while idle (armed) → counts from when REC starts.
//   - One-shot: any way a recording ends (STOP, auto-stop, card unplugged,
//     error) clears the timer, so the next take doesn't inherit it.
//   - Uses wall-clock deadlines, not tick counting, so a throttled
//     background tab can only fire late, never early.

const PRESETS = [
  { label: '1m', minutes: 1 },
  { label: '5m', minutes: 5 },
  { label: '15m', minutes: 15 },
  { label: '30m', minutes: 30 },
  { label: '1hr', minutes: 60 },
  { label: '2hr', minutes: 120 },
];

const MAX_MINUTES = 12 * 60;

// Accepts "90" (minutes), "1:30" (h:mm), "1h30m", "2h", "45m", "1.5h".
export function parseCustomDuration(raw) {
  const s = String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return null;
  let minutes = null;
  let m;
  if ((m = s.match(/^(\d+):([0-5]?\d)$/))) {
    minutes = Number(m[1]) * 60 + Number(m[2]);
  } else if ((m = s.match(/^(?:(\d+(?:\.\d+)?)h(?:rs?|ours?)?)?(?:(\d+(?:\.\d+)?)m(?:in(?:ute)?s?)?)?$/)) && (m[1] || m[2])) {
    minutes = Number(m[1] || 0) * 60 + Number(m[2] || 0);
  } else if (/^\d+(?:\.\d+)?$/.test(s)) {
    minutes = Number(s);
  }
  if (minutes == null || !isFinite(minutes) || minutes <= 0) return null;
  if (minutes > MAX_MINUTES) return null;
  return Math.round(minutes * 60) * 1000; // ms, whole seconds
}

function formatDurationLabel(ms) {
  const totalMin = Math.round(ms / 60000);
  if (totalMin < 1) return `${Math.round(ms / 1000)}s`;
  const h = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  if (!h) return `${mm}m`;
  return mm ? `${h}h ${mm}m` : `${h}hr`;
}

function formatRemaining(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

function formatClock(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function wireAutoStop({ isRecording, isFinalizing, onAutoStopped }) {
  const btn = document.getElementById('autostop-btn');
  const label = document.getElementById('autostop-label');
  const popover = document.getElementById('autostop-popover');
  const presetsEl = document.getElementById('autostop-presets');
  const customInput = document.getElementById('autostop-custom');
  const customSet = document.getElementById('autostop-custom-set');
  const customErr = document.getElementById('autostop-custom-error');
  const offBtn = document.getElementById('autostop-off');
  const statusEl = document.getElementById('autostop-status');
  const overlay = document.getElementById('rec-overlay-autostop');
  const recBtn = document.getElementById('rec-btn');
  if (!btn || !popover || !presetsEl || !recBtn) {
    console.warn('[auto-stop] controls missing from the page; auto-stop disabled');
    return;
  }

  // durationMs: what the user picked. deadline: wall-clock stop time, set
  // once a recording is running (immediately if set mid-take, at REC if
  // armed while idle).
  let durationMs = null;
  let deadline = null;
  let wasRecording = false;
  let firing = false;

  const clear = () => {
    durationMs = null;
    deadline = null;
    firing = false;
  };

  const render = () => {
    const armed = durationMs != null;
    btn.classList.toggle('is-armed', armed);
    if (!armed) {
      label.textContent = 'Auto-stop';
      btn.title = 'Stop recording automatically after a set time';
    } else if (deadline != null) {
      const left = deadline - Date.now();
      label.textContent = formatRemaining(left);
      btn.title = `Auto-stop at ${formatClock(deadline)} — click to change`;
    } else {
      label.textContent = `Auto ${formatDurationLabel(durationMs)}`;
      btn.title = `Will stop ${formatDurationLabel(durationMs)} after you press REC — click to change`;
    }

    if (overlay) {
      const show = armed && deadline != null;
      overlay.classList.toggle('hidden', !show);
      if (show) overlay.textContent = `AUTO-STOP ${formatRemaining(deadline - Date.now())}`;
    }

    if (statusEl) {
      if (!armed) {
        statusEl.textContent = isRecording()
          ? 'Stops this recording after:'
          : 'Stop the next recording after:';
      } else if (deadline != null) {
        statusEl.textContent = `Stopping at ${formatClock(deadline)} (${formatRemaining(deadline - Date.now())} left)`;
      } else {
        statusEl.textContent = `Armed: stops ${formatDurationLabel(durationMs)} after REC`;
      }
    }
    offBtn?.classList.toggle('hidden', !armed);
    presetsEl.querySelectorAll('button[data-minutes]').forEach((b) => {
      b.classList.toggle('is-active', armed && Number(b.dataset.minutes) * 60000 === durationMs);
    });
  };

  const setDuration = (ms) => {
    durationMs = ms;
    deadline = isRecording() ? Date.now() + ms : null;
    firing = false;
    render();
    closePopover();
  };

  const tick = () => {
    const rec = isRecording();
    if (rec && !wasRecording && durationMs != null && deadline == null) {
      deadline = Date.now() + durationMs; // armed before REC: start counting now
    }
    if (!rec && wasRecording) clear(); // recording ended by any path
    wasRecording = rec;

    if (rec && deadline != null && !firing && Date.now() >= deadline) {
      if (isFinalizing()) return;
      firing = true;
      const ran = durationMs;
      console.info('[auto-stop] time is up, stopping recording', { durationMs: ran, late: Date.now() - deadline });
      recBtn.click(); // same path as pressing STOP
      try { onAutoStopped?.(ran); } catch (e) { console.error('[auto-stop] onAutoStopped failed', e); }
    }
    render();
  };

  // --- popover ---
  const positionPopover = () => {
    popover.classList.remove('hidden');
    const r = btn.getBoundingClientRect();
    const pw = popover.offsetWidth;
    const ph = popover.offsetHeight;
    const left = Math.min(Math.max(8, r.left), window.innerWidth - pw - 8);
    // Controls sit under the preview, so open upward when there's room.
    const top = r.top - ph - 6 >= 8 ? r.top - ph - 6 : r.bottom + 6;
    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
  };
  const openPopover = () => {
    customErr?.classList.add('hidden');
    render();
    positionPopover();
    btn.setAttribute('aria-expanded', 'true');
  };
  function closePopover() {
    popover.classList.add('hidden');
    btn.setAttribute('aria-expanded', 'false');
  }

  presetsEl.innerHTML = PRESETS.map(p =>
    `<button type="button" class="autostop-chip" data-minutes="${p.minutes}">${p.label}</button>`
  ).join('');

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (popover.classList.contains('hidden')) openPopover();
    else closePopover();
  });
  presetsEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-minutes]');
    if (!b) return;
    setDuration(Number(b.dataset.minutes) * 60000);
  });
  const applyCustom = () => {
    const ms = parseCustomDuration(customInput.value);
    if (!ms) {
      customErr?.classList.remove('hidden');
      customInput.focus();
      return;
    }
    customErr?.classList.add('hidden');
    customInput.value = '';
    setDuration(ms);
  };
  customSet?.addEventListener('click', applyCustom);
  customInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); applyCustom(); }
    if (e.key === 'Escape') { e.preventDefault(); closePopover(); btn.focus(); }
  });
  offBtn?.addEventListener('click', () => {
    clear();
    render();
    closePopover();
  });
  document.addEventListener('mousedown', (e) => {
    if (popover.classList.contains('hidden')) return;
    if (popover.contains(e.target) || btn.contains(e.target)) return;
    closePopover();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !popover.classList.contains('hidden')) closePopover();
  });
  window.addEventListener('resize', () => {
    if (!popover.classList.contains('hidden')) positionPopover();
  });

  wasRecording = isRecording();
  render();
  setInterval(tick, 1000);
}
