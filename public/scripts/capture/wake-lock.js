// Keep the screen (and with it, an idle computer) awake while a take is
// recording or still saving, so "start the tape and walk away" doesn't
// end with the machine asleep and the recording cut off.
//
// Same hands-off approach as auto-stop.js: it watches isRecording() /
// isFinalizing() once a second and never touches the recorder.
//
// The browser drops a screen wake lock whenever the tab is hidden
// (switched away, window minimised), so we ask again as soon as the tab
// is visible. A closed laptop lid still sleeps — nothing a page can do.

export function wireWakeLock({ isRecording, isFinalizing }) {
  if (!('wakeLock' in navigator)) {
    console.warn('[wake-lock] Screen Wake Lock API not available; the computer may sleep during long recordings');
    return { isSupported: false, isHeld: () => false };
  }

  let sentinel = null;
  let requesting = false;
  let lastFailure = null;

  const wanted = () => isRecording() || isFinalizing();

  const acquire = async () => {
    if (sentinel || requesting || document.visibilityState !== 'visible') return;
    requesting = true;
    try {
      const s = await navigator.wakeLock.request('screen');
      // The take may have ended while we waited.
      if (!wanted()) { s.release().catch(() => {}); return; }
      sentinel = s;
      lastFailure = null;
      s.addEventListener('release', () => {
        if (sentinel === s) sentinel = null;
      });
      console.info('[wake-lock] holding screen awake while recording');
    } catch (e) {
      // Usually "not allowed" (battery saver, policy) — log once per reason.
      const msg = e?.message || String(e);
      if (msg !== lastFailure) {
        console.warn('[wake-lock] could not keep the screen awake:', msg);
        lastFailure = msg;
      }
    } finally {
      requesting = false;
    }
  };

  const release = () => {
    const s = sentinel;
    sentinel = null;
    if (s) {
      s.release()
        .then(() => console.info('[wake-lock] released'))
        .catch((e) => console.warn('[wake-lock] release failed:', e));
    }
  };

  const sync = () => {
    if (wanted()) acquire();
    else release();
  };

  document.addEventListener('visibilitychange', sync);
  setInterval(sync, 1000);
  sync();

  return { isSupported: true, isHeld: () => !!sentinel };
}
