'use strict';
// Chunk L1: the AI call, made from the browser. One global, EMR_LLM. Ported from the server's ai.js (prompts, payload whitelist, request builder,
// provider call, reply parsing). It stores nothing and reads no page state: the key, model and provider are passed in by the page (chunk L2).
// Only a whitelisted payload (diagnosis, titles/ids of library items, optional instructions) can be sent, after de-identification (deid.js), and the
// exact request is built first so the person can read it before anything leaves the browser. The key is never part of the preview.
// Prototype. Synthetic data only. Not for clinical use.
const EMR_LLM = (() => {
  const MAX_TOKENS = 3000;
  const MAX_REPLY_CHARS = 200000;
  const LIMITS = { diagnosis: 200, instructions: 500, title: 200, items: 50, candidates: 80, systems: 6 };
  const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
  const MODEL_RE = /^[A-Za-z0-9._:\/-]{1,100}$/;
  const PROVIDERS = ['openrouter', 'anthropic'];
  const DEFAULT_BASE = { openrouter: 'https://openrouter.ai/api/v1', anthropic: 'https://api.anthropic.com' };
  const deid = () => (typeof EmrDeid !== 'undefined' ? EmrDeid : require('../deid'));

  /* ---------- prompts ---------- */
  const SYS_HINT = {
    snomed: 'SNOMED CT for findings and procedures',
    loinc: 'LOINC for lab and vital-sign observations',
    rxnorm: 'RxNorm only for medication fields (drug names, never doses)',
    icd10: 'ICD-10 only for diagnosis/condition fields (cannot be machine-verified here: leave empty unless certain)',
    icd11: 'ICD-11 only for diagnosis/condition fields (cannot be machine-verified here: leave empty unless certain)',
    atc: 'ATC only for medication-class fields (cannot be machine-verified here: leave empty unless certain)',
  };
  const SYSTEM_KEYS = Object.keys(SYS_HINT);   // Local is never proposed by AI; CPT is off

  const SYS_RANK = 'You rank EXISTING library items for relevance to a diagnosis. Return ONLY valid JSON: {"ranked":["id","id"]}. Use only ids from "candidates", at most 8, most relevant first. Do not include doses, thresholds or protocol advice.';

  function genPrompt(systems) {
    const sy = (systems || []).filter(k => SYS_HINT[k]);
    const b = sy.length ? `,"bindings":[{"system":"${sy.join('|')}","code":"","display":""}]` : '';
    const term = sy.length
      ? `\nTerminology: "bindings" are CANDIDATES that will be machine-verified, so give the exact official display term. Allowed systems ONLY: ${sy.join(', ')} (${sy.map(k => SYS_HINT[k]).join('; ')}). Never use any other system. Leave "bindings" out when you are not sure of a code.`
      : '\nTerminology: do NOT include codes or bindings.';
    return `You are a clinical informatics assistant. Return ONLY valid JSON (no prose, no markdown):
{"id":"snake_case","kind":"disease|care","title":"","desc":"","fields":[{"id":"snake_case","label":"","type":"datetime|number|integer|select|boolean|text","unit":"","options":[],"required":false,"repeat":false${b},"rationale":""}]
8-14 high-yield fields. Prioritise time-critical intervals, severity, therapy. Use select only with options. For serial observations set repeat:true.${term}
Safety: do NOT include drug doses, dose calculations, therapeutic target ranges, or protocol thresholds anywhere (labels, options, rationale). Capture what to record, not what to do. Use the diagnosis as title.`;
  }

  /* ---------- configuration (passed in by the page) ---------- */
  function readConfig(o = {}) {
    const provider = String(o.provider || 'openrouter').trim().toLowerCase();
    const key = String(o.key || '').trim();
    const model = String(o.model || '').trim();
    let baseUrl = String(o.baseUrl || '').trim().replace(/\/+$/, '');
    let problem = null;
    if (!PROVIDERS.includes(provider)) problem = 'The provider must be openrouter or anthropic.';
    else if (!key) problem = 'No API key is saved in this browser yet.';
    else if (!model) problem = 'No model is set.';
    else if (!MODEL_RE.test(model)) problem = 'The model may only contain letters, digits and . _ : / - (max 100).';
    if (!baseUrl) baseUrl = DEFAULT_BASE[provider] || DEFAULT_BASE.openrouter;
    else if (!o.allowAnyBase && !/^https:\/\//i.test(baseUrl)) problem = 'The provider address must start with https://';
    return {
      provider, key, model, baseUrl, problem, configured: !problem,
      timeoutMs: Number(o.timeoutMs) || 55000,
      fetch: o.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null),
    };
  }

  /* ---------- payload whitelist ---------- */
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

  // Validates the shape and returns a clean copy. Unknown keys are rejected, never silently passed on.
  function validatePayload(kind, p) {
    if (!['gen', 'rank'].includes(kind)) return { error: 'kind must be gen or rank.' };
    if (!isObj(p)) return { error: 'The AI request must be an object.' };
    const allowed = kind === 'gen'
      ? ['diagnosis', 'instructions', 'systems']
      : ['diagnosis', 'instructions', 'applied_sets', 'applied_pathways', 'candidates'];
    const extra = Object.keys(p).filter(k => !allowed.includes(k));
    if (extra.length) return { error: `Not allowed in an AI request: ${extra.join(', ')}. Only a diagnosis, titles/ids of library items and your instructions can be sent.` };
    const out = {};
    if (typeof p.diagnosis !== 'string' || !p.diagnosis.trim()) return { error: 'A diagnosis is required.' };
    if (p.diagnosis.trim().length > LIMITS.diagnosis) return { error: `Diagnosis is too long (max ${LIMITS.diagnosis} characters).` };
    out.diagnosis = p.diagnosis.trim();
    if (p.instructions != null && p.instructions !== '') {
      if (typeof p.instructions !== 'string') return { error: 'Instructions must be text.' };
      if (p.instructions.trim().length > LIMITS.instructions) return { error: `Instructions are too long (max ${LIMITS.instructions} characters).` };
      if (p.instructions.trim()) out.instructions = p.instructions.trim();
    }
    if (kind === 'gen') {
      const sys = p.systems == null ? [] : p.systems;
      if (!Array.isArray(sys) || sys.length > LIMITS.systems || sys.some(k => !SYSTEM_KEYS.includes(k)))
        return { error: `systems must be a list of: ${SYSTEM_KEYS.join(', ')}.` };
      out.systems = [...new Set(sys)];
      return { value: out };
    }
    const item = (x, withType) => {
      if (!isObj(x)) return null;
      const keys = Object.keys(x).filter(k => !['id', 'title'].concat(withType ? ['type'] : []).includes(k));
      if (keys.length || typeof x.id !== 'string' || !ID_RE.test(x.id) || typeof x.title !== 'string') return null;
      const title = x.title.trim();
      if (!title || title.length > LIMITS.title) return null;
      if (withType && !['element', 'pathway'].includes(x.type)) return null;
      return withType ? { type: x.type, id: x.id, title } : { id: x.id, title };
    };
    const list = (v, max, withType, name) => {
      if (v == null) v = [];
      if (!Array.isArray(v) || v.length > max) return { error: `${name} must be a list of at most ${max} items.` };
      const r = v.map(x => item(x, withType));
      if (r.some(x => !x)) return { error: `${name} items must be {${withType ? 'type, ' : ''}id, title} with a plain id and a short title.` };
      return { value: r };
    };
    for (const [key, max, withType] of [['applied_sets', LIMITS.items, false], ['applied_pathways', LIMITS.items, false], ['candidates', LIMITS.candidates, true]]) {
      const r = list(p[key], max, withType, key);
      if (r.error) return r;
      out[key] = r.value;
    }
    if (!out.candidates.length) return { error: 'There is nothing to rank (no candidates).' };
    return { value: out };
  }

  // De-identify every free-text string. Ids are validated by pattern and left untouched so rankings can be mapped back.
  // `known` (optional) holds matchers built from the registered patients (EmrDeid.buildKnown), so a typed name is always caught.
  function deidentify(kind, v, known) {
    const counts = {};
    const s = t => deid().scrub(t, known || null, counts).text;
    const out = { diagnosis: s(v.diagnosis) };
    if (v.instructions) out.instructions = s(v.instructions);
    if (kind === 'gen') out.systems = v.systems;
    else {
      out.applied_sets = v.applied_sets.map(x => ({ id: x.id, title: s(x.title) }));
      out.applied_pathways = v.applied_pathways.map(x => ({ id: x.id, title: s(x.title) }));
      out.candidates = v.candidates.map(x => ({ type: x.type, id: x.id, title: s(x.title) }));
    }
    return { payload: out, counts };
  }

  /* ---------- provider request / call ---------- */
  // The request WITHOUT the key. The key is added only inside callProvider.
  function buildRequest(cfg, kind, payload, model) {
    const system = kind === 'rank' ? SYS_RANK : genPrompt(payload.systems);
    const user = kind === 'rank'
      ? JSON.stringify(payload)
      : `Diagnosis: ${payload.diagnosis}` + (payload.instructions ? `\nExtra: ${payload.instructions}` : '');
    if (cfg.provider === 'anthropic') {
      return {
        url: `${cfg.baseUrl}/v1/messages`,
        headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        authName: 'x-api-key',
        body: JSON.stringify({ model, max_tokens: MAX_TOKENS, system, messages: [{ role: 'user', content: user }] }),
      };
    }
    return {
      url: `${cfg.baseUrl}/chat/completions`,
      headers: { 'content-type': 'application/json' },
      authName: 'Authorization',
      body: JSON.stringify({ model, max_tokens: MAX_TOKENS, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    };
  }

  const fail = (code, message, extra = {}) => Object.assign(new Error(message), { llmCode: code, ...extra });

  // Sends the stored request, once. Provider error bodies are never passed on (they can echo headers).
  async function callProvider(cfg, rq) {
    if (!cfg.fetch) throw fail('no_fetch', 'This browser cannot make the request.');
    const authValue = cfg.provider === 'anthropic' ? cfg.key : 'Bearer ' + cfg.key;
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), cfg.timeoutMs) : null;
    let res, text;
    try {
      res = await cfg.fetch(rq.url, {
        method: 'POST', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl ? ctl.signal : undefined,
        headers: { ...rq.headers, [rq.authName]: authValue }, body: rq.body,
      });
      text = await res.text();
    } catch (e) {
      if (e && (e.name === 'TimeoutError' || e.name === 'AbortError'))
        throw fail('provider_timeout', `The AI provider did not answer within ${Math.round(cfg.timeoutMs / 1000)} seconds.`);
      throw fail('provider_unreachable', 'Could not reach the AI provider: the network is down, the address is wrong, or the browser or the page\'s security policy blocked the request.');
    } finally { if (timer) clearTimeout(timer); }
    if (!res.ok) throw fail('provider_error', `The AI provider returned an error (HTTP ${res.status}).` + (res.status === 401 || res.status === 403 ? ' Check the API key.' : ''), { providerStatus: res.status });
    if (text.length > MAX_REPLY_CHARS) throw fail('provider_bad_reply', 'The AI provider reply was too large.');
    let j;
    try { j = JSON.parse(text); } catch (_) { throw fail('provider_bad_reply', 'The AI provider reply was not valid JSON.'); }
    const out = cfg.provider === 'anthropic'
      ? (Array.isArray(j.content) ? j.content.filter(b => b && b.type === 'text').map(b => b.text).join('') : null)
      : (j.choices && j.choices[0] && j.choices[0].message ? j.choices[0].message.content : null);
    if (typeof out !== 'string' || !out) throw fail('provider_bad_reply', 'The AI provider reply had no text.');
    return out;
  }

  /* ---------- the two steps the page uses ---------- */
  // Step 1: validate, de-identify and build the exact request. Nothing is sent. `shown` is what the person reads: it never holds the key.
  function prepare(kind, payload, cfgIn, known) {
    const cfg = cfgIn && cfgIn.configured !== undefined ? cfgIn : readConfig(cfgIn);
    if (!cfg.configured) return { ok: false, message: cfg.problem };
    const v = validatePayload(kind, payload);
    if (v.error) return { ok: false, message: v.error };
    const { payload: clean, counts } = deidentify(kind, v.value, known);
    if (!clean.diagnosis || /^(\[[A-Z]+\]\s*)+$/.test(clean.diagnosis))
      return { ok: false, message: 'After removing identifying details the diagnosis is empty. Enter the diagnosis only, with no patient details.' };
    const rq = buildRequest(cfg, kind, clean, cfg.model);
    return {
      ok: true, kind, cfg, rq, counts,
      shown: {
        kind, provider: cfg.provider, model: cfg.model, method: 'POST', url: rq.url, headers: rq.headers,
        auth: `${rq.authName}: (your key, kept in this browser, never shown here)`,
        body: rq.body,
        redactions: Object.entries(counts).map(([k, count]) => ({ kind: k, count })),
      },
    };
  }

  // Step 2: send exactly what was prepared.
  async function run(prepared) {
    if (!prepared || !prepared.ok) throw fail('not_prepared', 'Nothing was prepared to send.');
    const text = await callProvider(prepared.cfg, prepared.rq);
    return { text, model: prepared.cfg.model };
  }

  // The model is told to return JSON only, but may wrap it in a code fence or add a sentence. Returns { ok, value } or { ok:false, message }.
  function parseModelJson(text) {
    let t = String(text == null ? '' : text).trim();
    const fence = /^```[a-z]*\s*([\s\S]*?)\s*```$/i.exec(t);
    if (fence) t = fence[1].trim();
    try { return { ok: true, value: JSON.parse(t) }; } catch (_) { /* try the outermost braces */ }
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return { ok: true, value: JSON.parse(t.slice(a, b + 1)) }; } catch (_) { /* fall through */ } }
    return { ok: false, message: 'The AI reply was not valid JSON. Nothing was changed.' };
  }

  return { LIMITS, SYSTEM_KEYS, SYS_RANK, genPrompt, readConfig, validatePayload, deidentify, buildRequest, callProvider, prepare, run, parseModelJson };
})();
if (typeof module === 'object' && module.exports) module.exports = EMR_LLM;
