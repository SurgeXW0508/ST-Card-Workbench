import { generateNonceHex } from './fingerprint';
import type { PreviewRenderSegment } from './previewSceneComposer';

/**
 * SECURITY IRON LAW (§2.3 item 2):
 * The preview iframe MUST strictly use `sandbox="allow-scripts"` and MUST NEVER
 * include `allow-same-origin` so untrusted preview code executes in an opaque origin
 * unable to touch `window.parent.SillyTavern`, cookies, auth headers, or real endpoints.
 */
export const SANDBOX_IFRAME_POLICY = 'allow-scripts' as const;

export const SANDBOX_BRIDGE_PROTOCOL = 'st_cw_sandbox_v1' as const;

export type SandboxBridgeNamespace =
  | 'vars'
  | 'events'
  | 'diagnostics'
  | 'layout'
  | 'extensions';

export interface SandboxBridgeMessage {
  protocol: typeof SANDBOX_BRIDGE_PROTOCOL;
  token: string;
  namespace: SandboxBridgeNamespace;
  action: string;
  payload?: unknown;
}

export interface BuildSandboxSrcdocOptions {
  segments: readonly PreviewRenderSegment[];
  initialVariables: Record<string, unknown>;
  sessionToken: string;
  allowExternalCdn?: boolean;
  cdnHost?: string;
}

/**
 * Safely serializes JSON for embedding inside an inline `<script>` element within `srcdoc`:
 * escapes `<` (`\u003c`), `>` (`\u003e`), and JS line separators so `</script>` or HTML comments
 * can NEVER break out of the script context (§2.3 item 2).
 */
export function escapeJsonForInlineScript(value: unknown): string {
  const raw = JSON.stringify(value ?? null);
  return raw
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function createSandboxSessionToken(): string {
  return generateNonceHex(12);
}

/**
 * Builds the modular in-sandbox host runtime stub script injected BEFORE any preview HTML/JS.
 * Provides TavernHelper / MVU / Lodash subset stubs and structured namespaced `postMessage` bridge:
 * - `vars`: `getAllVariables`, `getVariables`, `insertOrAssignVariables`, `updateVariablesWith`, `replaceVariables`, `Mvu.*`
 * - `diagnostics`: `window.onerror`, `unhandledrejection`, `errorCatched`, `console.error`, undefined var read tracking
 * - `events`: `eventOn`, `eventOnce`, `eventEmit`, `eventRemoveListener`, `waitGlobalInitialized`
 * - `layout`: auto-height measurement via ResizeObserver / load
 * - `extensions`: extensible hooks (`triggerSlash`, `generateRaw` mock) for future complex status bars
 */
function buildRuntimeStubScript(
  initialVariables: Record<string, unknown>,
  sessionToken: string,
): string {
  const safeInitJson = escapeJsonForInlineScript(initialVariables);
  const safeTokenJson = escapeJsonForInlineScript(sessionToken);
  const safeProtoJson = escapeJsonForInlineScript(SANDBOX_BRIDGE_PROTOCOL);

  return `
(function() {
  'use strict';
  var PROTOCOL = ${safeProtoJson};
  var TOKEN = ${safeTokenJson};
  var rawInit = ${safeInitJson};
  var state;
  if (rawInit && typeof rawInit === 'object' && !Array.isArray(rawInit)) {
    if (rawInit.stat_data && typeof rawInit.stat_data === 'object' && !Array.isArray(rawInit.stat_data)) {
      state = rawInit;
    } else {
      state = { stat_data: JSON.parse(JSON.stringify(rawInit)) };
    }
  } else {
    state = { stat_data: {} };
  }
  if (!state.stat_data || typeof state.stat_data !== 'object' || Array.isArray(state.stat_data)) {
    state.stat_data = {};
  }
  if (!state.display_data || typeof state.display_data !== 'object' || Array.isArray(state.display_data)) {
    state.display_data = JSON.parse(JSON.stringify(state.stat_data));
  }
  if (!state.delta_data || typeof state.delta_data !== 'object' || Array.isArray(state.delta_data)) {
    state.delta_data = {};
  }

  function post(namespace, action, payload) {
    try {
      window.parent.postMessage({
        protocol: PROTOCOL,
        token: TOKEN,
        namespace: namespace,
        action: action,
        payload: payload
      }, '*');
    } catch (_) {}
  }

  function clone(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (_) { return v; }
  }

  function isPlain(v) {
    return Object.prototype.toString.call(v) === '[object Object]';
  }

  function toPath(path) {
    if (Array.isArray(path)) return path.map(String);
    if (typeof path !== 'string') return [];
    return path
      .replace(/\\[\\s*(?:'([^']+)'|"([^"]+)"|(\\d+))\\s*\\]/g, function(_, a, b, c) { return '.' + (a || b || c); })
      .split('.')
      .filter(Boolean);
  }

  function getByPath(obj, path, defaultVal) {
    var segs = toPath(path);
    var cur = obj;
    for (var i = 0; i < segs.length; i++) {
      if (cur == null || typeof cur !== 'object' || !(segs[i] in cur)) {
        return defaultVal;
      }
      cur = cur[segs[i]];
    }
    return cur === undefined ? defaultVal : cur;
  }

  function setByPath(obj, path, value) {
    var segs = toPath(path);
    if (!segs.length || !obj || typeof obj !== 'object') return obj;
    var cur = obj;
    for (var i = 0; i < segs.length - 1; i++) {
      var k = segs[i];
      if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
      cur = cur[k];
    }
    cur[segs[segs.length - 1]] = value;
    return obj;
  }

  function unsetByPath(obj, path) {
    var segs = toPath(path);
    if (!segs.length || !obj || typeof obj !== 'object') return false;
    var cur = obj;
    for (var i = 0; i < segs.length - 1; i++) {
      if (!cur || typeof cur !== 'object') return false;
      cur = cur[segs[i]];
    }
    if (cur && typeof cur === 'object' && segs[segs.length - 1] in cur) {
      delete cur[segs[segs.length - 1]];
      return true;
    }
    return false;
  }

  function mergeDeep(target, source) {
    if (!isPlain(target) || !isPlain(source)) return clone(source);
    Object.keys(source).forEach(function(k) {
      var sv = source[k];
      if (isPlain(sv) && isPlain(target[k])) {
        target[k] = mergeDeep(target[k], sv);
      } else {
        target[k] = clone(sv);
      }
    });
    return target;
  }

  // Tracked read proxy to report undefined nested reads back to workbench diagnostics
  var reportedUndefined = Object.create(null);
  function trackProxy(target, prefix) {
    if (!target || typeof target !== 'object') return target;
    try {
      return new Proxy(target, {
        get: function(obj, prop, receiver) {
          if (typeof prop === 'symbol') return Reflect.get(obj, prop, receiver);
          if (prop === 'toJSON' || prop === 'valueOf' || prop === 'toString' || prop === 'constructor' || prop === '__proto__' || prop === 'then') {
            return Reflect.get(obj, prop, receiver);
          }
          if (!(prop in obj) && !Array.isArray(obj)) {
            var fullPath = prefix ? (prefix + '.' + String(prop)) : String(prop);
            if (!reportedUndefined[fullPath]) {
              reportedUndefined[fullPath] = true;
              post('diagnostics', 'diag:undefined_var', { path: fullPath });
            }
            return undefined;
          }
          var val = Reflect.get(obj, prop, receiver);
          if (isPlain(val)) {
            return trackProxy(val, prefix ? (prefix + '.' + String(prop)) : String(prop));
          }
          return val;
        }
      });
    } catch (_) {
      return target;
    }
  }

  // Event bus
  var listeners = Object.create(null);
  function eventOn(name, fn) {
    if (typeof fn !== 'function') return { stop: function() {} };
    if (!listeners[name]) listeners[name] = [];
    listeners[name].push(fn);
    return { stop: function() { eventRemoveListener(name, fn); } };
  }
  function eventOnce(name, fn) {
    var wrapped = function() {
      eventRemoveListener(name, wrapped);
      return fn.apply(this, arguments);
    };
    return eventOn(name, wrapped);
  }
  function eventRemoveListener(name, fn) {
    var list = listeners[name];
    if (!list) return;
    listeners[name] = list.filter(function(f) { return f !== fn; });
  }
  function eventEmit(name) {
    var args = Array.prototype.slice.call(arguments, 1);
    var list = (listeners[name] || []).slice();
    for (var i = 0; i < list.length; i++) {
      try { list[i].apply(null, args); } catch (err) {
        post('diagnostics', 'diag:error', { message: '事件处理器异常(' + name + '): ' + (err && err.message ? err.message : String(err)) });
      }
    }
    post('events', 'events:emit', { name: name });
  }

  function broadcastVarsChanged() {
    state.display_data = clone(state.stat_data);
    post('vars', 'vars:update', { stat_data: clone(state.stat_data), variables: clone(state) });
    eventEmit('mag_variable_update_ended', clone(state));
    eventEmit('cw:vars_updated', clone(state));
  }

  function getAllVariables() {
    var snapshot = clone(state);
    snapshot.stat_data = trackProxy(snapshot.stat_data, 'stat_data');
    snapshot.display_data = trackProxy(snapshot.display_data, 'display_data');
    return snapshot;
  }

  function getVariables() {
    return getAllVariables();
  }

  function insertOrAssignVariables(patch) {
    if (isPlain(patch)) {
      if ('stat_data' in patch && isPlain(patch.stat_data)) {
        mergeDeep(state.stat_data, patch.stat_data);
      } else {
        mergeDeep(state, patch);
        if (isPlain(patch)) {
          Object.keys(patch).forEach(function(k) {
            if (k !== 'stat_data' && k !== 'display_data' && k !== 'delta_data') {
              state.stat_data[k] = clone(patch[k]);
            }
          });
        }
      }
      broadcastVarsChanged();
    }
    return clone(state);
  }

  function updateVariablesWith(updater) {
    if (typeof updater === 'function') {
      var draft = clone(state);
      var ret = updater(draft);
      var next = isPlain(ret) ? ret : draft;
      if (isPlain(next.stat_data)) {
        state = next;
      } else if (isPlain(next)) {
        state.stat_data = next;
      }
      broadcastVarsChanged();
    }
    return clone(state);
  }

  function replaceVariables(nextVars) {
    if (isPlain(nextVars)) {
      state = clone(nextVars);
      if (!isPlain(state.stat_data)) state.stat_data = {};
      broadcastVarsChanged();
    }
    return clone(state);
  }

  var MvuApi = {
    events: {
      VARIABLE_INITIALIZED: 'mag_variable_initialized',
      VARIABLE_UPDATE_STARTED: 'mag_variable_update_started',
      VARIABLE_UPDATE_ENDED: 'mag_variable_update_ended',
      SINGLE_VARIABLE_UPDATED: 'mag_single_variable_updated',
      COMMAND_PARSED: 'mag_command_parsed'
    },
    replaceMvuData: function(data) {
      return Promise.resolve(replaceVariables(data));
    },
    getMvuData: function() {
      return getAllVariables();
    },
    getMvuVariable: function(data, path, opts) {
      var root = data && isPlain(data.stat_data) ? data.stat_data : (isPlain(data) ? data : state.stat_data);
      var val = getByPath(root, path, undefined);
      if (val === undefined) {
        post('diagnostics', 'diag:undefined_var', { path: 'stat_data.' + String(path || '') });
        return opts && 'default_value' in opts ? opts.default_value : undefined;
      }
      return val;
    },
    setMvuVariable: function(data, path, value) {
      if (data && isPlain(data.stat_data)) setByPath(data.stat_data, path, value);
      setByPath(state.stat_data, path, value);
      broadcastVarsChanged();
      return true;
    },
    parseMessage: function(_msg, prevData) {
      return Promise.resolve(prevData ? clone(prevData) : clone(state));
    }
  };

  function waitGlobalInitialized(name) {
    return Promise.resolve(window[name] || MvuApi);
  }

  function errorCatched(fn) {
    if (typeof fn !== 'function') return fn;
    return function() {
      try {
        var r = fn.apply(this, arguments);
        if (r && typeof r.catch === 'function') {
          return r.catch(function(err) {
            post('diagnostics', 'diag:error', { message: err && err.message ? err.message : String(err) });
          });
        }
        return r;
      } catch (err) {
        post('diagnostics', 'diag:error', { message: err && err.message ? err.message : String(err) });
      }
    };
  }

  function getCurrentMessageId() {
    return 0;
  }

  function createChatMessages(messages) {
    if (Array.isArray(messages)) messages.forEach(function(msg) {
      if (msg && msg.role === 'user') post('extensions', 'ext:slash_command', { command: '/setinput ' + String(msg.message || '') });
    });
    return Promise.resolve();
  }
  window.createChatMessages = createChatMessages;
  window.getCurrentMessageId = getCurrentMessageId;

  function triggerSlash(command) {
    post('extensions', 'ext:slash_command', { command: String(command || '') });
    return Promise.resolve('');
  }

  // Built-in minimal Lodash fallback (when external CDN is OFF)
  if (!window._) {
    window._ = {
      get: getByPath,
      set: setByPath,
      unset: unsetByPath,
      has: function(o, p) { return getByPath(o, p, '__cw_missing__') !== '__cw_missing__'; },
      merge: mergeDeep,
      cloneDeep: clone,
      clamp: function(n, lo, hi) { return Math.min(Math.max(Number(n), lo), hi); },
      isPlainObject: isPlain,
      isEqual: function(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
    };
  }

  // Built-in minimal $ helper fallback (when external CDN jQuery is OFF)
  if (!window.$) {
    window.$ = function(arg) {
      if (typeof arg === 'function') {
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', errorCatched(arg));
        } else {
          setTimeout(errorCatched(arg), 0);
        }
        return;
      }
      var els = typeof arg === 'string' ? Array.prototype.slice.call(document.querySelectorAll(arg)) : (arg ? [arg] : []);
      return {
        length: els.length,
        0: els[0],
        text: function(v) { if (v === undefined) return els[0] ? els[0].textContent : ''; els.forEach(function(e) { e.textContent = String(v); }); return this; },
        html: function(v) { if (v === undefined) return els[0] ? els[0].innerHTML : ''; els.forEach(function(e) { e.innerHTML = String(v); }); return this; },
        on: function(ev, fn) { els.forEach(function(e) { e.addEventListener(ev, errorCatched(fn)); }); return this; },
        css: function(k, v) { els.forEach(function(e) { e.style[k] = v; }); return this; },
        addClass: function(c) { els.forEach(function(e) { e.classList.add(c); }); return this; },
        removeClass: function(c) { els.forEach(function(e) { e.classList.remove(c); }); return this; }
      };
    };
  }

  window.getAllVariables = getAllVariables;
  window.getVariables = getVariables;
  window.insertOrAssignVariables = insertOrAssignVariables;
  window.updateVariablesWith = updateVariablesWith;
  window.replaceVariables = replaceVariables;
  window.Mvu = MvuApi;
  window.waitGlobalInitialized = waitGlobalInitialized;
  window.errorCatched = errorCatched;
  window.eventOn = eventOn;
  window.eventOnce = eventOnce;
  window.eventEmit = eventEmit;
  window.eventRemoveListener = eventRemoveListener;
  window.triggerSlash = triggerSlash;
  window.TavernHelper = {
    getCurrentMessageId: getCurrentMessageId,
    createChatMessages: createChatMessages,
    getAllVariables: getAllVariables,
    getVariables: getVariables,
    insertOrAssignVariables: insertOrAssignVariables,
    updateVariablesWith: updateVariablesWith,
    replaceVariables: replaceVariables,
    eventOn: eventOn,
    eventOnce: eventOnce,
    eventEmit: eventEmit,
    eventRemoveListener: eventRemoveListener,
    triggerSlash: triggerSlash,
    errorCatched: errorCatched,
    generateRaw: function(opts) {
      post('extensions', 'ext:generate_mock', { opts: opts ? String(opts.user_input || '') : '' });
      return Promise.resolve('[沙盒 Mock 生成响应]');
    }
  };

  // Global error & console capture
  window.addEventListener('error', function(ev) {
    post('diagnostics', 'diag:error', {
      message: ev.message || 'Unknown script error',
      lineno: ev.lineno || 0,
      colno: ev.colno || 0
    });
  });

  window.addEventListener('unhandledrejection', function(ev) {
    var reason = ev.reason;
    post('diagnostics', 'diag:error', {
      message: 'UnhandledRejection: ' + (reason && reason.message ? reason.message : String(reason))
    });
  });

  var origErr = console.error;
  console.error = function() {
    var msg = Array.prototype.slice.call(arguments).map(function(a) {
      return typeof a === 'string' ? a : (a && a.message ? a.message : String(a));
    }).join(' ');
    post('diagnostics', 'diag:console', { level: 'error', message: msg });
    if (origErr) origErr.apply(console, arguments);
  };

  // Parent -> Child variable sync channel
  window.addEventListener('message', function(ev) {
    var d = ev.data;
    if (!d || d.protocol !== PROTOCOL || d.token !== TOKEN) return;
    if (d.namespace === 'vars' && d.action === 'vars:sync' && d.payload && isPlain(d.payload.stat_data)) {
      state.stat_data = clone(d.payload.stat_data);
      state.display_data = clone(d.payload.stat_data);
      eventEmit('mag_variable_update_ended', clone(state));
      eventEmit('cw:vars_synced', clone(state));
    }
  });

  // Auto-height reporting
  function reportHeight() {
    var h = Math.max(
      document.documentElement ? document.documentElement.scrollHeight : 0,
      document.body ? document.body.scrollHeight : 0
    );
    post('layout', 'layout:resize', { height: h });
  }
  window.addEventListener('load', function() {
    reportHeight();
    if (typeof ResizeObserver !== 'undefined' && document.body) {
      try {
        var ro = new ResizeObserver(reportHeight);
        ro.observe(document.body);
      } catch (_) {}
    }
  });
})();
`;
}

export const SANDBOX_CSP_OFFLINE =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob:; style-src 'unsafe-inline' data: blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src blob:; form-action 'none';";

export const SANDBOX_CSP_WITH_CDN =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob: https:; style-src 'unsafe-inline' data: blob: https:; img-src data: blob: https:; font-src data: blob: https:; media-src data: blob: https:; connect-src https:; frame-src 'none'; child-src 'none'; worker-src blob:; form-action 'none';";

export function buildSandboxCspPolicy(allowExternalCdn: boolean): string {
  return allowExternalCdn ? SANDBOX_CSP_WITH_CDN : SANDBOX_CSP_OFFLINE;
}

export function buildSandboxCspMetaTag(allowExternalCdn: boolean): string {
  return `<meta http-equiv="Content-Security-Policy" content="${buildSandboxCspPolicy(allowExternalCdn)}" />`;
}

function buildOptionalExternalCdnTags(cdnHost: string): string {
  const safeHost = cdnHost.replace(/[^a-zA-Z0-9.-]/g, '') || 'testingcf.jsdelivr.net';
  return [
    `<script src="https://${safeHost}/npm/jquery@3.7.1/dist/jquery.min.js"></script>`,
    `<script src="https://${safeHost}/npm/lodash@4.17.21/lodash.min.js"></script>`,
  ].join('\n');
}

function stripLeadingWsAndComments(input: string): string {
  let rest = input;
  while (rest.length > 0) {
    const trimmed = rest.replace(/^[\s\uFEFF]+/, '');
    if (trimmed !== rest) {
      rest = trimmed;
      continue;
    }
    const commentMatch = rest.match(/^<!--[\s\S]*?-->/);
    if (commentMatch) {
      rest = rest.slice(commentMatch[0].length);
      continue;
    }
    break;
  }
  return rest;
}

function extractSafeHtmlAttributes(rawAttrText: string): string {
  const safe: string[] = [];
  const attrRe = /\b(lang|dir|class|style|data-[a-z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(rawAttrText)) !== null) {
    const name = m[1].toLowerCase();
    const val = (m[2] ?? m[3] ?? '').replace(/"/g, '&quot;');
    safe.push(`${name}="${val}"`);
  }
  return safe.join(' ');
}

function stripOuterDocumentPrefix(rawHtml: string): {
  safeHtmlAttrs: string;
  openedTemplateHead: boolean;
  rest: string;
} {
  let rest = stripLeadingWsAndComments(rawHtml);

  const doctypeMatch = rest.match(/^<!doctype\b[^>]*>/i);
  if (doctypeMatch) {
    rest = stripLeadingWsAndComments(rest.slice(doctypeMatch[0].length));
  }

  let safeHtmlAttrs = '';
  const htmlOpenMatch = rest.match(/^<html\b([^>]*)>/i);
  if (htmlOpenMatch) {
    safeHtmlAttrs = extractSafeHtmlAttributes(htmlOpenMatch[1] ?? '');
    rest = stripLeadingWsAndComments(rest.slice(htmlOpenMatch[0].length));
  }

  let openedTemplateHead = false;
  const headOpenMatch = rest.match(/^<head\b[^>]*>/i);
  if (headOpenMatch) {
    const isSelfClosing = /\/\s*>$/.test(headOpenMatch[0]);
    rest = rest.slice(headOpenMatch[0].length).replace(/^\r?\n/, '');
    openedTemplateHead = !isSelfClosing;
  }

  return { safeHtmlAttrs, openedTemplateHead, rest };
}

/**
 * Guarantees byte-0 workbench ownership of `<!DOCTYPE html>`, `<html>`, `<head>`, and CSP
 * before any template byte is parsed (§2.3): strips ONLY prefix-anchored (`^`) outer document
 * tags (never running global regex replacements that could corrupt `<script>` string literals).
 */
function injectStubIntoFrontendDocument(
  frontendHtml: string,
  headInjection: string,
): string {
  const { safeHtmlAttrs, openedTemplateHead, rest } = stripOuterDocumentPrefix(frontendHtml);
  const htmlOpenTag = safeHtmlAttrs ? `<html ${safeHtmlAttrs}>` : '<html>';
  const hasClosingHtml = /<\/html\s*>\s*$/i.test(rest);

  if (openedTemplateHead) {
    return `<!DOCTYPE html>\n${htmlOpenTag}\n<head>\n${headInjection}\n${rest}${hasClosingHtml ? '' : '\n</html>'}`;
  }

  const headShell = `<!DOCTYPE html>\n${htmlOpenTag}\n<head>\n${headInjection}\n</head>\n`;
  if (/<body\b/i.test(rest)) {
    return `${headShell}${rest}${hasClosingHtml ? '' : '\n</html>'}`;
  }

  const bodyInner = rest.replace(/<\/html\s*>\s*$/i, '').trimEnd();
  return `${headShell}<body>\n${bodyInner}\n</body>\n</html>`;
}

/**
 * Generates the isolated `srcdoc` HTML string for `<iframe sandbox="allow-scripts">`.
 * Always owns byte-0 `<!DOCTYPE html><html><head>` and injects an explicit CSP `<meta>`
 * before any scripts or template markup (§2.3). Supports pure inline status bars, single full
 * ```` ```html ```` frontend widgets, and mixed message + frontend widget layouts.
 */
export function buildSandboxSrcdoc(options: BuildSandboxSrcdocOptions): string {
  const allowCdn = Boolean(options.allowExternalCdn);
  const cspMetaTag = buildSandboxCspMetaTag(allowCdn);
  const cdnTags = allowCdn
    ? buildOptionalExternalCdnTags(options.cdnHost ?? 'testingcf.jsdelivr.net')
    : '';
  const stubScriptTag = `<script>${buildRuntimeStubScript(options.initialVariables, options.sessionToken)}</script>`;
  const headInjection = [cspMetaTag, cdnTags, stubScriptTag].filter(Boolean).join('\n');

  // Single full frontend document: workbench owns byte-0 <!DOCTYPE html><html><head> + CSP
  if (
    options.segments.length === 1 &&
    options.segments[0].kind === 'frontend_block'
  ) {
    return injectStubIntoFrontendDocument(options.segments[0].html, headInjection);
  }

  // Inline HTML or mixed segments: render cleanly inside a dark SillyTavern-like message container
  const bodyParts = options.segments.map((seg) => {
    if (seg.kind === 'inline_html') {
      return `<div class="cw-sb-inline">${seg.html}</div>`;
    }
    // Strip only prefix/suffix outer document tags (never global regex across <script> literals)
    let inner = stripOuterDocumentPrefix(seg.html).rest;
    inner = inner
      .replace(/^<body\b[^>]*>/i, '')
      .replace(/<\/html\s*>\s*$/i, '')
      .replace(/<\/body\s*>\s*$/i, '');
    return `<div class="cw-sb-frontend-frame">${inner}</div>`;
  });

  return [
    '<!DOCTYPE html>',
    '<html>',
    '<head>',
    cspMetaTag,
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    '<style>',
    'html,body{margin:0;padding:0;background:#111622;color:#eef2f9;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC",sans-serif;font-size:14px;line-height:1.6;}',
    '.cw-sb-root{padding:12px;display:flex;flex-direction:column;gap:10px;}',
    '.cw-sb-inline p{margin:0 0 8px;}',
    '.cw-sb-inline p:last-child{margin-bottom:0;}',
    '.cw-sb-frontend-frame{border:1px solid rgba(109,139,255,0.28);border-radius:10px;overflow:hidden;background:#0c1018;}',
    '</style>',
    cdnTags,
    stubScriptTag,
    '</head>',
    '<body>',
    `<div class="cw-sb-root">${bodyParts.join('\n')}</div>`,
    '</body>',
    '</html>',
  ]
    .filter(Boolean)
    .join('\n');
}

// --- Parent-Side Sandbox Bridge Controller (Closed-Loop Lifecycle) ---

export interface SandboxBridgeHandlers {
  onVarsUpdate?: (statData: Record<string, unknown>) => void;
  onRuntimeError?: (message: string) => void;
  onUndefinedVarRead?: (path: string) => void;
  onResize?: (height: number) => void;
  onExtensionEvent?: (action: string, payload: unknown) => void;
}

export type SandboxExtensionHandler = (payload: unknown) => void;

/**
 * Closed-loop parent-side `postMessage` bridge for the isolated preview iframe:
 * - Strictly validates `event.source === iframe.contentWindow`, `protocol`, and per-session `token`.
 * - Supports modular extension handlers (`ext:*`) for future complex status bars.
 * - Immediately detaches window `message` listener on `dispose()`.
 */
export class SandboxBridgeController {
  private readonly getIframeWindow: () => Window | null;
  private token: string;
  private readonly handlers: SandboxBridgeHandlers;
  private readonly extensionHandlers = new Map<string, SandboxExtensionHandler>();
  private disposed = false;

  constructor(
    getIframeWindow: () => Window | null,
    token: string,
    handlers: SandboxBridgeHandlers = {},
  ) {
    this.getIframeWindow = getIframeWindow;
    this.token = token;
    this.handlers = handlers;

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('message', this.handleWindowMessage);
    }
  }

  public setSessionToken(nextToken: string): void {
    this.token = nextToken;
  }

  public registerExtensionHandler(action: string, handler: SandboxExtensionHandler): void {
    this.extensionHandlers.set(action, handler);
  }

  /**
   * Validates and dispatches an incoming `MessageEvent` (also directly callable in unit tests).
   */
  public handleWindowMessage = (event: MessageEvent): boolean => {
    if (this.disposed) return false;
    const expectedWin = this.getIframeWindow();
    if (!expectedWin || event.source !== expectedWin) {
      return false;
    }

    const msg = event.data as Partial<SandboxBridgeMessage> | null | undefined;
    if (
      !msg ||
      typeof msg !== 'object' ||
      msg.protocol !== SANDBOX_BRIDGE_PROTOCOL ||
      msg.token !== this.token
    ) {
      return false;
    }

    const payload = msg.payload as Record<string, unknown> | undefined;

    if (msg.namespace === 'vars' && msg.action === 'vars:update') {
      if (payload && payload.stat_data && typeof payload.stat_data === 'object' && !Array.isArray(payload.stat_data)) {
        this.handlers.onVarsUpdate?.(payload.stat_data as Record<string, unknown>);
      }
      return true;
    }

    if (msg.namespace === 'diagnostics') {
      if (msg.action === 'diag:error' || msg.action === 'diag:console') {
        const text = typeof payload?.message === 'string' ? payload.message : '未知沙盒脚本错误';
        this.handlers.onRuntimeError?.(text);
        return true;
      }
      if (msg.action === 'diag:undefined_var') {
        const path = typeof payload?.path === 'string' ? payload.path : '';
        if (path) {
          this.handlers.onUndefinedVarRead?.(path);
        }
        return true;
      }
    }

    if (msg.namespace === 'layout' && msg.action === 'layout:resize') {
      const h = typeof payload?.height === 'number' && Number.isFinite(payload.height) ? payload.height : 0;
      if (h > 0) {
        this.handlers.onResize?.(h);
      }
      return true;
    }

    if (msg.namespace === 'extensions') {
      const extHandler = this.extensionHandlers.get(String(msg.action ?? ''));
      extHandler?.(msg.payload);
      this.handlers.onExtensionEvent?.(String(msg.action ?? ''), msg.payload);
      return true;
    }

    return true;
  };

  /**
   * Pushes updated Mock `stat_data` into the running sandbox iframe without requiring full reload.
   */
  public syncVariablesToSandbox(statData: Record<string, unknown>): boolean {
    if (this.disposed) return false;
    const win = this.getIframeWindow();
    if (!win) return false;
    try {
      const message: SandboxBridgeMessage = {
        protocol: SANDBOX_BRIDGE_PROTOCOL,
        token: this.token,
        namespace: 'vars',
        action: 'vars:sync',
        payload: { stat_data: JSON.parse(JSON.stringify(statData)) },
      };
      win.postMessage(message, '*');
      return true;
    } catch {
      return false;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.extensionHandlers.clear();
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('message', this.handleWindowMessage);
    }
  }
}
