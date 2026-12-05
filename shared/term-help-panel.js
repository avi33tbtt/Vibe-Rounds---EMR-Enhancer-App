// Term help view (plan row U4.8a): a small "?" button after each listed heading that opens a short popover. Prototype. Synthetic data only. Not for clinical use.
// MASTER FILE: it lives in the Studio repo (src/term-help-panel.js). CCIS and the EMR take byte copies (U4.8b, U4.8c); do not edit a copy.
// No imports. Handed in: `el` (the DOM helper, textContent only), `describe(name)` (glossary lookup) and `model` ({ checkTermHelpItems, helpContent }).
// Nothing is stored. No inline style is set; the look is design/term-help.css. Escape closes and focus returns to the "?" button.
const MARK = 'data-term-help';

// mountTermHelp({ document, el, root, items, describe, model, view? }) -> { ok, refresh(), close() } or { ok: false, sentence }.
// refresh() adds a button after every listed heading that has none yet (a view that redraws its section calls it, or the page observer does).
export function mountTermHelp({ document, el, root, items, describe, model, view = document.defaultView }) {
  const c = model.checkTermHelpItems(items);
  if (!c.ok) return { ok: false, sentence: c.sentence };
  let open = null; // { btn, box }
  let n = 0;

  function close() {
    if (!open) return;
    const { btn, box } = open;
    open = null;
    box.remove();
    btn.setAttribute('aria-expanded', 'false');
    if (document.contains(btn) && typeof btn.focus === 'function') btn.focus();
  }

  function show(btn, content) {
    if (open && open.btn === btn) { close(); return; }
    if (open) close();
    const box = el('div', undefined, 'vr-term-help');
    box.setAttribute('role', 'note');
    box.id = `vr-term-help-${++n}`;
    box.append(el('strong', content.title));
    for (const l of content.lines) box.append(el('p', l));
    const done = el('button', 'Close');
    done.setAttribute('type', 'button');
    done.addEventListener('click', () => close());
    box.append(done);
    btn.after(box);
    btn.setAttribute('aria-expanded', 'true');
    btn.setAttribute('aria-controls', box.id);
    open = { btn, box };
  }

  function refresh() {
    for (const it of items) {
      let nodes = [];
      try { nodes = [...root.querySelectorAll(it.selector)]; } catch { nodes = []; }
      for (const h of nodes) {
        if (h.nextElementSibling && h.nextElementSibling.hasAttribute(MARK)) continue;
        if (it.contains !== undefined && !String(h.textContent).toLowerCase().includes(it.contains.toLowerCase())) continue;
        const content = model.helpContent(describe(it.term));
        if (!content.ok) continue;
        const btn = el('button', '?', 'vr-term-btn');
        btn.setAttribute('type', 'button');
        btn.setAttribute(MARK, it.term.slice(0, 60));
        btn.setAttribute('aria-label', content.buttonLabel);
        btn.setAttribute('aria-expanded', 'false');
        btn.addEventListener('click', () => show(btn, content));
        h.after(btn);
      }
    }
  }

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { e.preventDefault(); close(); } });
  refresh();
  if (view?.MutationObserver) new view.MutationObserver(() => refresh()).observe(root, { childList: true, subtree: true }); // adds only when a button is missing, so it cannot loop on its own edit
  return { ok: true, refresh, close };
}
