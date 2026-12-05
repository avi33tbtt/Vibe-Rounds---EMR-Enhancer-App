// Guided tour view (plan row U4.3b): a small panel, a highlight on the target, keyboard use. Prototype. Synthetic data only. Not for clinical use.
// MASTER FILE: it lives in the Studio repo (src/tour-panel.js). CCIS and the EMR take byte copies (U4.3c); do not edit a copy.
// No imports, so one byte copy works in all three apps. The pure model (src/tour-model.js: tourState, moveIndex, nextWhenMet) and the DOM helper `el` (it only sets textContent, so tour text can never become markup) are handed in.
// Nothing is stored: a tour starts at step 1 each time (decision D-U3 default). No inline style is set; the look is design/tour.css.
const TARGET_CLASS = 'vr-tour-target';

// mountTour({ document, el, model, view? }), model = { tourState, moveIndex, nextWhenMet } -> { start(tour), close(), isOpen() }. start() returns { ok: true } or { ok: false, sentence } and draws nothing for a bad tour.
export function mountTour({ document, el, model, view = document.defaultView }) {
  const { tourState, moveIndex, nextWhenMet } = model;
  let tour = null, index = 0, panel = null, parts = null, lastFocus = null, observer = null, marked = null;

  const reduced = () => { try { return Boolean(view?.matchMedia && view.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { return false; } };
  const unmark = () => { if (marked) { marked.classList.remove(TARGET_CLASS); marked = null; } };
  const find = (selector) => { try { return selector ? document.querySelector(selector) : null; } catch { return null; } };

  function draw() {
    const s = tourState(tour, index);
    index = s.index;
    parts.label.textContent = s.label;
    parts.text.textContent = s.step.text;
    parts.back.disabled = s.first;
    parts.next.textContent = s.last ? 'Done' : 'Next';
    unmark();
    const target = find(s.step.target);
    if (target) {
      target.classList.add(TARGET_CLASS);
      marked = target;
      if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
    }
    check();
  }

  // Tells the person when a step's own condition is already true. It never moves on by itself and never blocks Next.
  function check() {
    const s = tourState(tour, index);
    const say = nextWhenMet(document, s.step.nextWhen) ? 'This step is done. Press Next to go on.' : '';
    if (parts.note.textContent !== say) parts.note.textContent = say; // write only on a change, so the page observer below cannot loop on its own edit
  }

  function go(dir) {
    const s = tourState(tour, index);
    if (dir > 0 && s.last) { close(); return; }
    index = moveIndex(s.total, index, dir);
    draw();
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    const t = e.target;
    const inField = t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
    if (inField || !panel || !panel.contains(t)) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    else if (e.key === 'Enter' && t === panel) { e.preventDefault(); go(1); } // on a button, Enter presses that button
  }

  function open() {
    panel = el('div', undefined, 'vr-tour');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'false');
    panel.setAttribute('tabindex', '-1');
    const title = el('h2', tour.title, 'vr-tour-title');
    title.id = 'vr-tour-title';
    panel.setAttribute('aria-labelledby', 'vr-tour-title');
    const label = el('p', '', 'vr-tour-step');
    const text = el('p', '', 'vr-tour-text');
    const note = el('p', '', 'vr-tour-note');
    note.setAttribute('role', 'status');
    const back = el('button', 'Back');
    const next = el('button', 'Next', 'primary');
    const close_ = el('button', 'Close tour');
    for (const b of [back, next, close_]) b.setAttribute('type', 'button');
    const row = el('div', undefined, 'vr-tour-actions');
    row.append(back, next, close_);
    panel.append(title, label, text, note, row);
    parts = { label, text, note, back, next };
    back.addEventListener('click', () => go(-1));
    next.addEventListener('click', () => go(1));
    close_.addEventListener('click', () => close());
    document.addEventListener('keydown', onKey); // one listener only: it handles Escape anywhere and the arrows and Enter when focus is in the panel
    if (view?.MutationObserver) { observer = new view.MutationObserver(() => { if (panel) check(); }); observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true }); }
    document.body.append(panel);
  }

  function close() {
    if (!panel) return;
    unmark();
    if (observer) { observer.disconnect(); observer = null; }
    document.removeEventListener('keydown', onKey);
    panel.remove();
    panel = null; parts = null; tour = null;
    const back = lastFocus; lastFocus = null;
    if (back && typeof back.focus === 'function' && document.contains(back)) back.focus(); // focus returns to where the person was
  }

  function start(t) {
    const s = tourState(t, 0);
    if (!s.ok) return { ok: false, sentence: s.sentence };
    if (panel) close();
    lastFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    tour = t; index = 0;
    open();
    draw();
    panel.focus();
    return { ok: true };
  }

  return { start, close, isOpen: () => panel !== null };
}
