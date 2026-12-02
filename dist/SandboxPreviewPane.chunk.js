import{C as xe,E as _e,R as ce,V as Se,X as Ve,Y as se,a as j,Z as Je,_ as He,$ as ze,I as Ge,J as Ee,z as Ke,a0 as qe,K as Ze,A as Xe,Q as fe,B as Ye,a1 as De,a2 as Qe,G as et,a3 as tt,d as Ce,a4 as at,b as u,e as c,f as n,t as w,g as P,F as A,r as I,q as re,i as z,v as oe,a5 as nt,x,y as D,o as st,a6 as rt,w as Pe,n as X,k as pe,h as M,a7 as ve,u as Oe,a8 as ot,a9 as it,D as lt}from"./workbenchMount.chunk.js";import{e as $e,g as dt}from"./mvuPathAuditor.chunk.js";const ie=[{id:"status_placeholder",label:"\u6807\u51C6\u6B63\u6587 + \u72B6\u6001\u680F\u5360\u4F4D\u7B26",content:["\u591C\u8272\u5FAE\u51C9\uFF0C\u7A97\u5916\u7EC6\u96E8\u8F7B\u6572\u7740\u73BB\u7483\u3002\u5979\u653E\u4E0B\u624B\u4E2D\u7684\u8336\u676F\uFF0C\u62AC\u773C\u671B\u5411\u4F60\uFF0C\u5507\u89D2\u6D6E\u8D77\u4E00\u4E1D\u82E5\u6709\u4F3C\u65E0\u7684\u7B11\u610F\u3002","","<StatusPlaceHolderImpl/>"].join(`
`)},{id:"update_and_status",label:"\u542B <UpdateVariable> + \u72B6\u6001\u680F",content:["\u300C\u539F\u6765\u4F60\u8FD8\u8BB0\u5F97\u8FD9\u4EF6\u4E8B\u5440\u3002\u300D\u5979\u8F7B\u8F7B\u62E8\u5F00\u989D\u524D\u788E\u53D1\uFF0C\u795E\u60C5\u660E\u663E\u67D4\u548C\u4E86\u4E0B\u6765\u3002","","<UpdateVariable>","<Analysis>","\u5BF9\u8BDD\u6C1B\u56F4\u878D\u6D3D\uFF0C\u597D\u611F\u5EA6\u5C0F\u5E45\u63D0\u5347\u3002","</Analysis>","_.add('\u89D2\u8272.\u597D\u611F\u5EA6', 3);","_.set('\u89D2\u8272.\u5FC3\u60C5', '\u5F00\u5FC3');","</UpdateVariable>","<StatusPlaceHolderImpl/>"].join(`
`)},{id:"forum_micro_ui",label:"\u5FAE\u754C\u9762\u793A\u4F8B (<forum>)",content:["\u5979\u628A\u624B\u673A\u9012\u7ED9\u4F60\uFF0C\u5C4F\u5E55\u4E0A\u6B63\u663E\u793A\u7740\u6821\u56ED\u533F\u540D\u8BBA\u575B\u521A\u5237\u65B0\u51FA\u6765\u7684\u70ED\u5E16\u3002","","<forum>","title: \u3010\u70ED\u8BAE\u3011\u4ECA\u665A\u56FE\u4E66\u9986\u4E09\u697C\u662F\u4E0D\u662F\u53C8\u505C\u7535\u4E86\uFF1F","author: \u533F\u540D\u540C\u5B66A | replies: 12","content: \u521A\u8DEF\u8FC7\u770B\u5230\u6709\u4EBA\u63D0\u7740\u94F6\u706F\u8D70\u8FC7\u53BB\uFF0C\u6C14\u6C1B\u76F4\u63A5\u62C9\u6EE1\u2026\u2026","</forum>"].join(`
`)}];function ut(e,l={}){let s=j(e.card),a=e.worldbook?j(e.worldbook):null;const v=[];let p=0,b=0;if(l.overlayStagedDiff&&Array.isArray(l.stagedDiffItems)){const f=l.stagedDiffItems.filter(d=>d.selected&&d.status!=="applied"&&(!d.targetAvatar||d.targetAvatar===e.avatar));if(f.length>0)for(const d of f){const S=Je(e.avatar,[d],s,a);S.ok?(s=S.nextCard,a=S.nextWorldbook,p++):v.push(`\u5F85\u5BA1\u63D0\u6848\u300C${d.summary}\u300D\u65E0\u6CD5\u53E0\u52A0\u5230\u9884\u89C8\uFF1A${S.error}`)}}const i=l.overlayUnsavedDraft?l.unsavedDraft:null;if(i){if(s.data||(s.data={}),s.data.extensions||(s.data.extensions={}),i.cardDraft&&i.cardBaseline&&(i.cardDraft.first_mes!==i.cardBaseline.first_mes&&(s.first_mes=i.cardDraft.first_mes,s.data.first_mes=i.cardDraft.first_mes,b++),i.cardDraft.description!==i.cardBaseline.description&&(s.description=i.cardDraft.description,s.data.description=i.cardDraft.description,b++)),a&&i.editingWbUid!==null&&i.editingWbUid!==void 0&&i.wbDraftForm){if(i.editingWbUid==="new"){const f=He(a),d=i.wbDraftForm;a.entries[String(f)]=ze(f,{comment:d.comment,content:d.content,constant:d.constant,disable:d.disable,key:Ee(d.keyText),keysecondary:Ee(d.keysecondaryText),selective:d.selective,selectiveLogic:d.selectiveLogic,position:d.position,depth:d.depth,role:d.role,order:d.order,delayUntilRecursion:Ge(d.delayUntilRecursionText)}),b++}else if(typeof i.editingWbUid=="number"&&i.wbBaselineEntry&&i.wbInitialForm){const f=Ke(i.wbBaselineEntry,i.wbInitialForm,i.wbDraftForm,i.wbOwnerName??e.primaryWorldbookName);if(f){const d=Se(a,f.uid);d&&(a.entries[d]={...a.entries[d],...j(f.fields)},b++)}}}if(i.editingRegexId!==null&&i.editingRegexId!==void 0&&i.rxDraftForm){const f=[..._e(s)];if(i.editingRegexId==="new"){const d=i.rxDraftForm;d.findRegex.trim()&&(f.push(qe({id:Ze("rx_preview"),scriptName:d.scriptName||"\u672A\u4FDD\u5B58\u6B63\u5219\u8349\u7A3F",findRegex:d.findRegex,replaceString:d.replaceString,trimStrings:d.trimStringsText.split(`
`).map(S=>S.trim()).filter(Boolean),placement:d.placement.length>0?[...d.placement]:[ce.AI_OUTPUT],disabled:d.disabled,markdownOnly:d.markdownOnly,promptOnly:d.promptOnly,runOnEdit:d.runOnEdit,substituteRegex:d.substituteRegex})),s.data.extensions.regex_scripts=f,b++)}else if(i.rxBaselineEntry&&i.rxInitialForm){const d=Xe(i.rxBaselineEntry,i.rxInitialForm,i.rxDraftForm);if(d){const S=f.findIndex(R=>R.id===d.id);S>=0&&(f[S]={...f[S],...j(d.patch)},s.data.extensions.regex_scripts=f,b++)}}}if(i.editingScriptId!==null&&i.editingScriptId!==void 0&&i.scriptDraftForm&&i.scriptInitialForm){if(i.editingScriptId==="new"&&i.scriptDraftForm.content.trim()){const f=fe(s);f.rawTree.push({type:"script",id:"preview_draft_script",name:i.scriptDraftForm.name||"\u672A\u4FDD\u5B58\u811A\u672C\u8349\u7A3F",enabled:i.scriptDraftForm.enabled,info:i.scriptDraftForm.info,content:i.scriptDraftForm.content}),s.data.extensions.tavern_helper={...f.topExtras,scripts:f.rawTree,variables:f.variables},b++}else if(typeof i.editingScriptId=="string"&&i.scriptBaselineEntry){const f=Ye(i.scriptBaselineEntry,i.scriptInitialForm,i.scriptDraftForm);if(f){const d=fe(s);De(d.rawTree,f.id,f.patch),s.data.extensions.tavern_helper={...d.topExtras,scripts:d.rawTree,variables:d.variables},b++}}}if(i.mvuSchemaDraft&&i.mvuSchemaDraft.ownerScriptId&&i.mvuSchemaDraft.draftCode!==i.mvuSchemaDraft.initialCode){const f=fe(s);De(f.rawTree,i.mvuSchemaDraft.ownerScriptId,{content:i.mvuSchemaDraft.draftCode})&&(s.data.extensions.tavern_helper={...f.topExtras,scripts:f.rawTree,variables:f.variables},b++)}}const k={...e,card:s,worldbook:a},_=Qe(k);return{virtualAsset:k,overlaidDiffCount:p,overlaidDraftCount:b,overlayWarnings:v,mvuState:_}}function ct(e){return/html>|<head\b|<body\b/i.test(e)}function ft(e){return e.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}function pt(e,l){const s=et(l.findRegex);if(!s)return{ok:!1,error:`\u6B63\u5219\u8BED\u6CD5\u65E0\u6548: ${l.findRegex}`};try{const a=Array.isArray(l.trimStrings)?l.trimStrings.filter(Boolean):[];return{ok:!0,output:e.replace(s,(...p)=>{let i=String(p[0]??"");for(const _ of a)i=i.split(_).join("");let k=(l.replaceString??"").replace(/\{\{match\}\}/gi,i);return k=k.replace(/\$(\d+|&)/g,(_,f)=>{if(f==="&")return i;const d=Number.parseInt(f,10);return Number.isInteger(d)&&d>=1&&d<p.length-2?p[d]===void 0?"":String(p[d]):_}),k})}}catch(a){return{ok:!1,error:`\u6B63\u5219\u8FD0\u884C\u5F02\u5E38: ${a instanceof Error?a.message:String(a)}`}}}function vt(e,l){return e==null?"":typeof e=="string"||typeof e=="number"||typeof e=="boolean"?String(e):l?JSON.stringify(e,null,2):JSON.stringify(e)}function Ae(e,l,s,a,v){let p=e.replace(/\{\{char\}\}/gi,l).replace(/\{\{user\}\}/gi,s);const b=/\{\{\s*(get_message_variable|format_message_variable|getvar)\s*::\s*([^}]+?)\s*\}\}/gi;return p=p.replace(b,(i,k,_)=>{const f=_.trim(),d=dt(a,f);return d.found?vt(d.value,k.toLowerCase()==="format_message_variable"):(v.add(f),`[\u672A\u5B9A\u4E49:${f}]`)}),p}function mt(e){const l=e.trim();if(!l)return[{kind:"inline_html",html:'<p style="opacity:0.6;">\uFF08\u6E32\u67D3\u8F93\u51FA\u4E3A\u7A7A\uFF09</p>'}];if(/^<!doctype\s+html/i.test(l)||/^<html\b/i.test(l))return[{kind:"frontend_block",html:l,index:0}];const s=[],a=/```(?:html|htm)\s*\r?\n([\s\S]*?)```/gi;let v=0,p,b=0;for(;(p=a.exec(e))!==null;){const k=p[1];if(!ct(k))continue;const _=e.slice(v,p.index);_.trim()&&s.push({kind:"inline_html",html:me(_)}),s.push({kind:"frontend_block",html:k.trim(),index:b++}),v=a.lastIndex}const i=e.slice(v);return i.trim()&&s.push({kind:"inline_html",html:me(i)}),s.length>0?s:[{kind:"inline_html",html:me(e)}]}function me(e){return/<(?:div|table|section|article|style|svg|details|span|p|b|i|strong|em|br|hr|ul|ol|li|h[1-6])\b/i.test(e)?e:e.trim().split(/\n{2,}/).map(s=>`<p>${ft(s).replace(/\n/g,"<br/>")}</p>`).join(`
`)}function gt(e){const l=[],s=new Set;let a=0;for(const h of e.overlayWarnings??[])l.push({id:`diag_${++a}`,source:"overlay",severity:"warning",label:"\u6682\u5B58\u53E0\u52A0\u63D0\u793A",message:h});const v=xe(e.virtualAsset.card,"name")||e.virtualAsset.avatar||"Alice",p=e.userName?.trim()||"User",b={stat_data:e.mockStatData,display_data:e.mockStatData,delta_data:{}},i=_e(e.virtualAsset.card);let k=e.sampleMessage,_=0;for(const h of i){if(h.disabled||!(Array.isArray(h.placement)?h.placement:[ce.AI_OUTPUT]).includes(ce.AI_OUTPUT)||h.promptOnly&&!h.markdownOnly)continue;const g=pt(k,h);g.ok?(k=g.output,_++):l.push({id:`diag_${++a}`,source:"regex",severity:"error",label:`\u5C40\u90E8\u6B63\u5219\u300C${h.scriptName||h.id}\u300D`,message:g.error})}if(k=Ae(k,v,p,b,s),k.includes("<%")){const h=$e(k,b);k=h.output;for(const y of h.errors)l.push({id:`diag_${++a}`,source:"ejs",severity:"error",label:"\u793A\u4F8B\u6B63\u6587 EJS",message:y});for(const y of h.undefinedReads)s.add(y)}let f;if(typeof e.worldbookPreviewUid=="number"&&e.virtualAsset.worldbook){const h=Se(e.virtualAsset.worldbook,e.worldbookPreviewUid);if(h){const y=e.virtualAsset.worldbook.entries[h],g=Ae(y.content??"",v,p,b,s),O=$e(g,b);f=O.output;for(const m of O.errors)l.push({id:`diag_${++a}`,source:"ejs",severity:"error",label:`\u4E16\u754C\u4E66\u6761\u76EE uid=${y.uid} EJS`,message:m});for(const m of O.undefinedReads)s.add(m)}}for(const h of s)l.push({id:`diag_${++a}`,source:"variable",severity:"warning",label:"\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6",message:`\u5F15\u7528\u4E86\u672A\u5B9A\u4E49\u7684\u53D8\u91CF\u8DEF\u5F84 \`${h}\``});const d=e.mvuState.activeTree?Ve(e.mvuState.activeTree,e.mockStatData):[];for(const h of d)l.push({id:`diag_${++a}`,source:"zod",severity:"warning",label:`Schema \u6821\u9A8C (${h.path})`,message:h.message});const S=mt(k),R=S.some(h=>h.kind==="frontend_block"),G=S.some(h=>h.kind==="inline_html");return{processedText:k,segments:S,mode:R&&G?"mixed":R?"frontend":"inline",appliedRegexCount:_,diagnostics:l,undefinedVariableReads:Array.from(s),validationIssues:d,ejsEntryOutput:f}}function Ie(e){if(e.activeTree){const l=se(e.activeTree);if(l&&typeof l=="object"&&!Array.isArray(l))return l}return e.initVar.found&&Object.keys(e.initVar.data).length>0?j(e.initVar.data):{}}function bt(e){const l=["\u6211\u5728\u9694\u79BB\u6C99\u76D2\u9884\u89C8\u72B6\u6001\u680F/\u5FAE\u754C\u9762\u65F6\u9047\u5230\u4E86\u4EE5\u4E0B\u95EE\u9898\uFF0C\u8BF7\u5E2E\u6211\u5B9A\u4F4D\u5E76\u7ED9\u51FA\u4FEE\u590D\u540E\u7684 `<cw_patch>` \u63D0\u6848\uFF1A",`- \u9884\u89C8\u89C6\u53E3\uFF1A${e.viewportLabel} (${e.viewportWidth==="auto"?"\u81EA\u9002\u5E94\u5BBD":`${e.viewportWidth}px`} \xD7 ${e.viewportHeight}px)`,`- \u9884\u89C8\u53E0\u52A0\u6001\uFF1A\u5F85\u5BA1 Diff ${e.overlaidDiffCount} \u9879\uFF0C\u672A\u4FDD\u5B58\u8349\u7A3F ${e.overlaidDraftCount} \u9879`];if(e.runtimeErrors.length>0){l.push("- \u6C99\u76D2\u8FD0\u884C\u65F6\u62A5\u9519\uFF1A");for(const a of e.runtimeErrors.slice(0,8))l.push(`  * ${a}`)}const s=e.diagnostics.filter(a=>a.source!=="variable");if(s.length>0){l.push("- \u5408\u6210/\u6821\u9A8C\u8BCA\u65AD\uFF1A");for(const a of s.slice(0,10))l.push(`  * [${a.label}] ${a.message}`)}return e.undefinedPaths.length>0&&l.push(`- \u6355\u83B7\u5230\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6\uFF1A${e.undefinedPaths.slice(0,12).map(a=>`\`${a}\``).join("\u3001")}`),e.userNote?.trim()?l.push(`- \u8865\u5145\u9700\u6C42\uFF1A${e.userNote.trim()}`):e.runtimeErrors.length===0&&s.length===0&&e.undefinedPaths.length===0&&l.push("- \u8BF7\u8FDB\u4E00\u6B65\u4F18\u5316\u8BE5\u89C6\u53E3\u4E0B\u7684\u6392\u7248\u7F8E\u89C2\u5EA6\u4E0E\u4FE1\u606F\u5BC6\u5EA6\uFF1A"),l.join(`
`)}const ht="allow-scripts",ge="st_cw_sandbox_v1";function be(e){return JSON.stringify(e??null).replace(/</g,"\\u003c").replace(/>/g,"\\u003e").replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029")}function Re(){return tt(12)}function wt(e,l){const s=be(e),a=be(l);return`
(function() {
  'use strict';
  var PROTOCOL = ${be(ge)};
  var TOKEN = ${a};
  var state = ${s};
  if (!state || typeof state !== 'object') state = {};
  if (!state.stat_data || typeof state.stat_data !== 'object') state.stat_data = {};
  if (!state.display_data || typeof state.display_data !== 'object') state.display_data = JSON.parse(JSON.stringify(state.stat_data));
  if (!state.delta_data || typeof state.delta_data !== 'object') state.delta_data = {};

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
        post('diagnostics', 'diag:error', { message: '\u4E8B\u4EF6\u5904\u7406\u5668\u5F02\u5E38(' + name + '): ' + (err && err.message ? err.message : String(err)) });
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
      SINGLE_VARIABLE_UPDATED: 'mag_single_variable_updated'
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
      return Promise.resolve('[\u6C99\u76D2 Mock \u751F\u6210\u54CD\u5E94]');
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
`}function yt(e){const l=e.replace(/[^a-zA-Z0-9.-]/g,"")||"testingcf.jsdelivr.net";return[`<script src="https://${l}/npm/jquery@3.7.1/dist/jquery.min.js"><\/script>`,`<script src="https://${l}/npm/lodash@4.17.21/lodash.min.js"><\/script>`].join(`
`)}function kt(e,l){return/<head\b[^>]*>/i.test(e)?e.replace(/<head\b[^>]*>/i,s=>`${s}
${l}`):/<html\b[^>]*>/i.test(e)?e.replace(/<html\b[^>]*>/i,s=>`${s}
<head>${l}</head>`):`<!DOCTYPE html><html><head><meta charset="utf-8" />${l}</head><body>${e}</body></html>`}function xt(e){const l=e.allowExternalCdn?yt(e.cdnHost??"testingcf.jsdelivr.net"):"",s=`<script>${wt(e.initialVariables,e.sessionToken)}<\/script>`,a=`${l}
${s}`;if(e.segments.length===1&&e.segments[0].kind==="frontend_block")return kt(e.segments[0].html,a);const v=e.segments.map(p=>p.kind==="inline_html"?`<div class="cw-sb-inline">${p.html}</div>`:`<div class="cw-sb-frontend-frame">${p.html.replace(/^<!doctype[^>]*>/i,"").replace(/<\/?html[^>]*>/gi,"").replace(/<\/?head[^>]*>/gi,"").replace(/<\/?body[^>]*>/gi,"")}</div>`);return["<!DOCTYPE html>","<html>","<head>",'<meta charset="utf-8" />','<meta name="viewport" content="width=device-width, initial-scale=1.0" />',"<style>",'html,body{margin:0;padding:0;background:#111622;color:#eef2f9;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC",sans-serif;font-size:14px;line-height:1.6;}',".cw-sb-root{padding:12px;display:flex;flex-direction:column;gap:10px;}",".cw-sb-inline p{margin:0 0 8px;}",".cw-sb-inline p:last-child{margin-bottom:0;}",".cw-sb-frontend-frame{border:1px solid rgba(109,139,255,0.28);border-radius:10px;overflow:hidden;background:#0c1018;}","</style>",a,"</head>","<body>",`<div class="cw-sb-root">${v.join(`
`)}</div>`,"</body>","</html>"].join(`
`)}class _t{getIframeWindow;token;handlers;extensionHandlers=new Map;disposed=!1;constructor(l,s,a={}){this.getIframeWindow=l,this.token=s,this.handlers=a,typeof window<"u"&&typeof window.addEventListener=="function"&&window.addEventListener("message",this.handleWindowMessage)}setSessionToken(l){this.token=l}registerExtensionHandler(l,s){this.extensionHandlers.set(l,s)}handleWindowMessage=l=>{if(this.disposed)return!1;const s=this.getIframeWindow();if(!s||l.source!==s)return!1;const a=l.data;if(!a||typeof a!="object"||a.protocol!==ge||a.token!==this.token)return!1;const v=a.payload;if(a.namespace==="vars"&&a.action==="vars:update")return v&&v.stat_data&&typeof v.stat_data=="object"&&!Array.isArray(v.stat_data)&&this.handlers.onVarsUpdate?.(v.stat_data),!0;if(a.namespace==="diagnostics"){if(a.action==="diag:error"||a.action==="diag:console"){const p=typeof v?.message=="string"?v.message:"\u672A\u77E5\u6C99\u76D2\u811A\u672C\u9519\u8BEF";return this.handlers.onRuntimeError?.(p),!0}if(a.action==="diag:undefined_var"){const p=typeof v?.path=="string"?v.path:"";return p&&this.handlers.onUndefinedVarRead?.(p),!0}}if(a.namespace==="layout"&&a.action==="layout:resize"){const p=typeof v?.height=="number"&&Number.isFinite(v.height)?v.height:0;return p>0&&this.handlers.onResize?.(p),!0}return a.namespace==="extensions"&&(this.extensionHandlers.get(String(a.action??""))?.(a.payload),this.handlers.onExtensionEvent?.(String(a.action??""),a.payload)),!0};syncVariablesToSandbox(l){if(this.disposed)return!1;const s=this.getIframeWindow();if(!s)return!1;try{const a={protocol:ge,token:this.token,namespace:"vars",action:"vars:sync",payload:{stat_data:JSON.parse(JSON.stringify(l))}};return s.postMessage(a,"*"),!0}catch{return!1}}dispose(){this.disposed||(this.disposed=!0,this.extensionHandlers.clear(),typeof window<"u"&&typeof window.removeEventListener=="function"&&window.removeEventListener("message",this.handleWindowMessage))}}const St={class:"st-cw-mock-field"},Vt={class:"st-cw-mock-field-head"},Et={key:0,class:"st-cw-card-desc",style:{"margin-left":"6px"}},Dt={class:"st-cw-mono-hint"},Ct={key:0,class:"st-cw-toolbar-row"},Pt=["min","max","step","value"],Ot=["min","max","step","value"],$t={key:1,style:{display:"flex","align-items":"center",gap:"6px","font-size":"12.5px"}},At=["checked"],It=["value"],Rt=["value"],Nt=["value"],Tt={key:4,class:"st-cw-mock-nested"},jt={key:5,class:"st-cw-mock-nested"},Mt={class:"st-cw-toolbar-row",style:{"justify-content":"space-between"}},Ut={class:"st-cw-badge st-cw-badge--accent"},Ft=["onClick"],Bt={class:"st-cw-toolbar-row"},Lt=["disabled"],Wt={key:6,class:"st-cw-mock-nested"},Jt={style:{flex:"1 1 auto"}},Ht=["onClick"],zt=["value"],Gt=Ce({name:"MockVarNodeEditor",__name:"MockVarNodeEditor",props:{node:{},modelValue:{},pathLabel:{}},emits:["update:modelValue"],setup(e,{emit:l}){const s=e,a=l,v=x(""),p=D(()=>s.modelValue&&typeof s.modelValue=="object"&&!Array.isArray(s.modelValue)?s.modelValue:{}),b=D(()=>Array.isArray(s.modelValue)?s.modelValue:[]),i=D(()=>{const y=Number(s.modelValue);return Number.isFinite(y)?y:typeof s.node.defaultValue=="number"?s.node.defaultValue:0}),k=D(()=>s.node.kind==="number"&&typeof s.node.min=="number"&&typeof s.node.max=="number"&&s.node.max>s.node.min);function _(y,g){a("update:modelValue",{...p.value,[y]:g})}function f(){const y=v.value.trim();if(!y)return;const g=s.node.valueNode?se(s.node.valueNode):"";a("update:modelValue",{...p.value,[y]:g}),v.value=""}function d(y){const g={...p.value};delete g[y],a("update:modelValue",g)}function S(y,g){const O=[...b.value];O[y]=g,a("update:modelValue",O)}function R(){const y=s.node.itemNode?se(s.node.itemNode):"";a("update:modelValue",[...b.value,y])}function G(y){const g=[...b.value];g.splice(y,1),a("update:modelValue",g)}function U(y){try{a("update:modelValue",JSON.parse(y))}catch{a("update:modelValue",y)}}const h=D(()=>{if(typeof s.modelValue=="string")return s.modelValue;try{return JSON.stringify(s.modelValue??null)}catch{return String(s.modelValue??"")}});return(y,g)=>{const O=at("MockVarNodeEditor",!0);return u(),c("div",St,[n("div",Vt,[n("span",null,[n("strong",null,w(e.pathLabel||e.node.key),1),e.node.description?(u(),c("span",Et,w(e.node.description),1)):P("",!0)]),n("span",Dt,w(e.node.kind),1)]),e.node.kind==="number"?(u(),c("div",Ct,[k.value?(u(),c("input",{key:0,type:"range",class:"st-cw-range",style:{flex:"1 1 auto"},min:e.node.min,max:e.node.max,step:e.node.isInt?1:"any",value:i.value,onInput:g[0]||(g[0]=m=>a("update:modelValue",Number(m.target.value)))},null,40,Pt)):P("",!0),n("input",{type:"number",class:"st-cw-input st-cw-viewport-px",min:e.node.min,max:e.node.max,step:e.node.isInt?1:"any",value:i.value,onInput:g[1]||(g[1]=m=>a("update:modelValue",Number(m.target.value)))},null,40,Ot)])):e.node.kind==="boolean"?(u(),c("label",$t,[n("input",{type:"checkbox",class:"st-cw-checkbox",checked:!!e.modelValue,onChange:g[2]||(g[2]=m=>a("update:modelValue",m.target.checked))},null,40,At),n("span",null,w(e.modelValue?"true\uFF08\u5DF2\u5F00\u542F\uFF09":"false\uFF08\u5DF2\u5173\u95ED\uFF09"),1)])):e.node.kind==="enum"?(u(),c("select",{key:2,class:"st-cw-select",value:String(e.modelValue??e.node.enumValues?.[0]??""),onChange:g[3]||(g[3]=m=>a("update:modelValue",m.target.value))},[(u(!0),c(A,null,I(e.node.enumValues??[],m=>(u(),c("option",{key:m,value:m},w(m),9,Rt))),128))],40,It)):e.node.kind==="string"?(u(),c("input",{key:3,type:"text",class:"st-cw-input",value:String(e.modelValue??""),onInput:g[4]||(g[4]=m=>a("update:modelValue",m.target.value))},null,40,Nt)):e.node.kind==="object"?(u(),c("div",Tt,[(u(!0),c(A,null,I(e.node.children??[],m=>(u(),re(O,{key:m.id,node:m,"model-value":p.value[m.key],"onUpdate:modelValue":V=>_(m.key,V)},null,8,["node","model-value","onUpdate:modelValue"]))),128))])):e.node.kind==="record"?(u(),c("div",jt,[(u(!0),c(A,null,I(p.value,(m,V)=>(u(),c("div",{key:String(V),class:"st-cw-zod-node",style:{padding:"6px"}},[n("div",Mt,[n("span",Ut,w(V),1),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--danger",onClick:F=>d(String(V))}," \u5220\u9664\u952E ",8,Ft)]),e.node.valueNode?(u(),re(O,{key:0,node:e.node.valueNode,"path-label":String(V),"model-value":m,"onUpdate:modelValue":F=>_(String(V),F)},null,8,["node","path-label","model-value","onUpdate:modelValue"])):P("",!0)]))),128)),n("div",Bt,[z(n("input",{"onUpdate:modelValue":g[5]||(g[5]=m=>v.value=m),type:"text",class:"st-cw-input",style:{flex:"1 1 auto"},placeholder:"\u65B0\u589E\u52A8\u6001\u952E\u540D\uFF08\u5982\uFF1A\u89D2\u8272B\uFF09",onKeyup:nt(f,["enter"])},null,544),[[oe,v.value]]),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",disabled:!v.value.trim(),onClick:f}," + \u6DFB\u52A0\u952E ",8,Lt)])])):e.node.kind==="array"?(u(),c("div",Wt,[(u(!0),c(A,null,I(b.value,(m,V)=>(u(),c("div",{key:V,class:"st-cw-toolbar-row",style:{"align-items":"flex-start"}},[n("div",Jt,[e.node.itemNode?(u(),re(O,{key:0,node:e.node.itemNode,"path-label":`#${V}`,"model-value":m,"onUpdate:modelValue":F=>S(V,F)},null,8,["node","path-label","model-value","onUpdate:modelValue"])):P("",!0)]),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--danger",onClick:F=>G(V)}," \u5220 ",8,Ht)]))),128)),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:R}," + \u6DFB\u52A0\u5143\u7D20 ")])):(u(),c("input",{key:7,type:"text",class:"st-cw-input st-cw-code-textarea",value:h.value,onChange:g[6]||(g[6]=m=>U(m.target.value))},null,40,zt))])}}}),Kt={class:"st-cw-panel"},qt={key:0,class:"st-cw-empty-state"},Zt={key:1,class:"st-cw-panel-scroll"},Xt={class:"st-cw-card"},Yt={class:"st-cw-toolbar-row",style:{"justify-content":"space-between"}},Qt={class:"st-cw-toolbar-row"},ea={key:0,class:"st-cw-badge st-cw-badge--accent"},ta={key:1,class:"st-cw-badge st-cw-badge--warn"},aa={class:"st-cw-toolbar-row"},na=["disabled"],sa={class:"st-cw-chip-row"},ra={class:"st-cw-toolbar-row",style:{"margin-top":"4px"}},oa={style:{display:"flex","align-items":"center",gap:"5px","font-size":"12px"}},ia={style:{display:"flex","align-items":"center",gap:"5px","font-size":"12px"}},la={style:{display:"flex","align-items":"center",gap:"5px","font-size":"12px"},title:"\u9ED8\u8BA4\u5173\u95ED\u4EE5\u4FDD\u6301\u79BB\u7EBF\u6781\u901F\u4E0E\u6700\u5C0F\u5916\u90E8\u4F9D\u8D56\uFF1B\u82E5\u72B6\u6001\u680F\u4F9D\u8D56\u5916\u90E8 jQuery/Lodash/Vue/Tailwind CDN \u53EF\u6309\u9700\u5F00\u542F"},da={class:"st-cw-card"},ua={class:"st-cw-viewport-bar"},ca=["onClick"],fa={class:"st-cw-toolbar-row"},pa=["value"],va=["value"],ma={key:0,class:"st-cw-badge st-cw-badge--accent"},ga=["sandbox","srcdoc"],ba={class:"st-cw-mock-panel",open:""},ha={key:0,class:"st-cw-badge st-cw-badge--danger",style:{"margin-left":"6px"}},wa={key:1,class:"st-cw-badge st-cw-badge--success",style:{"margin-left":"6px"}},ya={class:"st-cw-toolbar-row",style:{"margin-top":"8px","justify-content":"space-between"}},ka={class:"st-cw-toolbar-row"},xa={class:"st-cw-card-desc"},_a={key:0,class:"st-cw-audit-list",style:{"margin-top":"8px"}},Sa={key:1,class:"st-cw-field",style:{"margin-top":"8px"}},Va={key:0,class:"st-cw-card-desc",style:{color:"var(--st-cw-danger)"}},Ea={key:2,class:"st-cw-mock-grid"},Da={key:3,class:"st-cw-card-desc",style:{"margin-top":"8px"}},Ca={class:"st-cw-mock-panel"},Pa={class:"st-cw-form-grid",style:{"margin-top":"8px"}},Oa={class:"st-cw-field"},$a=["value"],Aa=["value"],Ia={class:"st-cw-field"},Ra=["value"],Na=["value"],Ta={class:"st-cw-field st-cw-field--full"},ja={key:0,class:"st-cw-field st-cw-field--full"},Ma={class:"st-cw-preview-item-body",style:{"max-height":"180px"}},Ua={class:"st-cw-card"},Fa={class:"st-cw-toolbar-row",style:{"justify-content":"space-between"}},Ba={class:"st-cw-toolbar-row"},La={key:0,class:"st-cw-audit-list"},Wa={class:"st-cw-toolbar-row"},Ja=["disabled"],Ha=Ce({__name:"SandboxPreviewPane",props:{store:{}},emits:["open-card-picker","open-diff","open-mvu","insert-to-chat","send-to-chat"],setup(e,{expose:l,emit:s}){const a=e,v=s,p=D(()=>a.store.config.promptPacks.find(r=>r.id===ot)??null),b=D(()=>a.store.config.promptPacks.find(r=>r.id===it)??null),i=x(!0),k=x(!0),_=D({get:()=>!!a.store.mvuCdnPreference.value.allowSandboxCdn,set:r=>{a.store.updateMvuCdnPreference({allowSandboxCdn:r})}}),f=[{id:"auto",label:"\u81EA\u9002\u5E94",width:"auto",height:480},{id:"desktop",label:"\u684C\u9762 960\xD7640",width:960,height:640},{id:"tablet",label:"\u5E73\u677F 768\xD71024",width:768,height:1024},{id:"mobile",label:"\u624B\u673A 390\xD7844",width:390,height:844}],d=x("auto"),S=x(960),R=x(640),G=x(420),U=x(null),h=x(640);function y(r){d.value=r;const t=f.find(o=>o.id===r);t&&typeof t.width=="number"&&(S.value=t.width,R.value=t.height)}function g(r){const t=Number(r);Number.isFinite(t)&&(S.value=Math.max(240,Math.min(2400,Math.round(t))),d.value="custom")}function O(r){const t=Number(r);Number.isFinite(t)&&(R.value=Math.max(200,Math.min(2400,Math.round(t))),d.value="custom")}const m=D(()=>d.value==="auto"?"auto":Math.max(240,Math.min(2400,S.value||960))),V=D(()=>d.value==="auto"?Math.max(300,Math.min(1400,G.value+16)):Math.max(200,Math.min(2400,R.value||640))),F=D(()=>d.value==="custom"?"\u81EA\u5B9A\u4E49\u5C3A\u5BF8":f.find(r=>r.id===d.value)?.label??"\u81EA\u9002\u5E94"),Y=D(()=>{if(m.value==="auto")return 1;const r=Math.max(240,h.value-24);return m.value<=r?1:Math.max(.25,Math.min(1,r/m.value))}),Ne=D(()=>{if(m.value==="auto")return{width:"100%",height:`${V.value}px`};const r=Y.value;return{width:`${Math.round(m.value*r)}px`,height:`${Math.round(V.value*r)}px`}}),Te=D(()=>{if(m.value==="auto")return{width:"100%",height:`${V.value}px`,transform:"none"};const r=Y.value;return{width:`${m.value}px`,height:`${V.value}px`,transform:r<1?`scale(${r})`:"none"}}),he=x(ie[0].id),K=x(ie[0].content),Z=x(null),le=x("");function je(r){if(he.value=r,r==="__first_mes__"){const o=E.value?.virtualAsset??a.store.boundAsset.value;K.value=o?xe(o.card,"first_mes"):"";return}const t=ie.find(o=>o.id===r);t&&(K.value=t.content)}const E=x(null),$=x(null),C=x({}),Q=x(!1),B=x("{}"),q=x(null),L=x([]),W=x([]),ee=x(""),we=x(null),ye=x(Re());let de=null,J=null,T=null,te=null;const ae=D(()=>{const r=E.value?.mvuState.activeTree;return r?Ve(r,C.value):[]}),Me=D(()=>E.value?lt(E.value.virtualAsset):[]),Ue=D(()=>{const r=new Set;for(const t of $.value?.undefinedVariableReads??[])r.add(t);for(const t of W.value)r.add(t);return[...r]}),ne=D(()=>($.value?.diagnostics.length??0)+L.value.length+W.value.length);function Fe(r=!1){const t=a.store.boundAsset.value;if(!t){E.value=null,$.value=null,ee.value="",de=null;return}const o=ut(t,{overlayStagedDiff:i.value,stagedDiffItems:a.store.stagingDiffItems.value,overlayUnsavedDraft:k.value,unsavedDraft:a.store.assetEditorDraft});E.value=o,(de!==t.avatar||r)&&(de=t.avatar,C.value=Ie(o.mvuState),B.value=JSON.stringify(C.value,null,2))}function H(r={}){if(a.store.isGenerating.value)return;Fe(!1);const t=E.value;if(!t)return;const o=gt({virtualAsset:t.virtualAsset,mvuState:t.mvuState,sampleMessage:K.value,mockStatData:C.value,worldbookPreviewUid:Z.value,overlayWarnings:t.overlayWarnings});if($.value=o,r.reloadIframe!==!1){L.value=[],W.value=[];const N=Re();ye.value=N,T?.setSessionToken(N),ee.value=xt({segments:o.segments,initialVariables:j(C.value),sessionToken:N,allowExternalCdn:_.value,cdnHost:a.store.mvuCdnPreference.value.cdnHost})}}function ue(r=180){a.store.isGenerating.value||(J!==null&&clearTimeout(J),J=setTimeout(()=>{J=null,H({reloadIframe:!0})},r))}function Be(r,t){C.value={...C.value,[r]:t},B.value=JSON.stringify(C.value,null,2),T?.syncVariablesToSandbox(C.value),($.value?.mode!=="frontend"||Z.value!==null)&&ue(140)}function Le(){const r=E.value;if(!r)return;const t=r.mvuState.activeTree?se(r.mvuState.activeTree):Ie(r.mvuState);C.value=j(t&&typeof t=="object"?t:{}),B.value=JSON.stringify(C.value,null,2),q.value=null,T?.syncVariablesToSandbox(C.value),H({reloadIframe:!0})}function We(){q.value=null;try{const r=JSON.parse(B.value);if(!r||typeof r!="object"||Array.isArray(r)){q.value="Mock \u53D8\u91CF JSON \u6839\u8282\u70B9\u5FC5\u987B\u662F\u666E\u901A\u5BF9\u8C61 { ... }\u3002";return}C.value=r,T?.syncVariablesToSandbox(C.value),H({reloadIframe:!0})}catch(r){q.value=`JSON \u89E3\u6790\u5931\u8D25\uFF1A${r instanceof Error?r.message:String(r)}`}}function ke(r){const t=bt({viewportLabel:F.value,viewportWidth:m.value,viewportHeight:V.value,overlaidDiffCount:E.value?.overlaidDiffCount??0,overlaidDraftCount:E.value?.overlaidDraftCount??0,diagnostics:$.value?.diagnostics??[],runtimeErrors:L.value,undefinedPaths:Ue.value,userNote:le.value});v(r?"send-to-chat":"insert-to-chat",t)}return st(()=>{T=new _t(()=>we.value?.contentWindow??null,ye.value,{onVarsUpdate(r){C.value=j(r),B.value=JSON.stringify(C.value,null,2),H({reloadIframe:!1})},onRuntimeError(r){L.value.includes(r)||(L.value=[...L.value,r].slice(0,20))},onUndefinedVarRead(r){W.value.includes(r)||(W.value=[...W.value,r].slice(0,30))},onResize(r){Number.isFinite(r)&&r>40&&(G.value=Math.round(r))}}),U.value&&(h.value=U.value.clientWidth||640,typeof ResizeObserver<"u"&&(te=new ResizeObserver(r=>{for(const t of r)t.contentRect.width>0&&(h.value=t.contentRect.width)}),te.observe(U.value))),H({reloadIframe:!0})}),rt(()=>{J!==null&&(clearTimeout(J),J=null),T?.dispose(),T=null,te?.disconnect(),te=null,ee.value=""}),Pe(()=>[a.store.boundAsset.value?.avatar,a.store.boundAsset.value?.cardFingerprint,a.store.boundAsset.value?.worldbookFingerprint,i.value,k.value,_.value,a.store.stagingDiffItems.value.map(r=>`${r.id}:${r.selected}:${r.status}:${r.updatedAt}`).join("|"),a.store.assetEditorDraft.mvuSchemaDraft.draftCode,a.store.assetEditorDraft.rxDraftForm.replaceString,a.store.assetEditorDraft.rxDraftForm.findRegex,a.store.assetEditorDraft.rxDraftForm.disabled,a.store.assetEditorDraft.wbDraftForm.content,a.store.assetEditorDraft.scriptDraftForm.content,Z.value,a.store.isGenerating.value],([,,,,,,,,,,,,,,r])=>{r||ue(180)}),Pe(K,()=>{a.store.isGenerating.value||ue(220)}),l({rebuildPreviewScene:H,getBridgeController:()=>T}),(r,t)=>(u(),c("section",Kt,[e.store.boundAsset.value?(u(),c("div",Zt,[n("div",Xt,[n("div",Yt,[n("div",Qt,[t[21]||(t[21]=n("strong",null,"\u{1F441}\uFE0F \u72B6\u6001\u680F\u4E0E\u5FAE\u754C\u9762\u9694\u79BB\u6C99\u76D2",-1)),t[22]||(t[22]=n("span",{class:"st-cw-badge st-cw-badge--success",title:"\u4E25\u7981\u5F00\u542F allow-same-origin\uFF0C\u9884\u89C8\u811A\u672C\u65E0\u6CD5\u89E6\u78B0\u5BBF\u4E3B\u9152\u9986\u4E0A\u4E0B\u6587"},' sandbox="allow-scripts" ',-1)),E.value&&E.value.overlaidDiffCount>0?(u(),c("span",ea," \u5DF2\u53E0\u52A0 "+w(E.value.overlaidDiffCount)+" \u9879\u5F85\u5BA1 Diff ",1)):P("",!0),E.value&&E.value.overlaidDraftCount>0?(u(),c("span",ta," \u5DF2\u53E0\u52A0 "+w(E.value.overlaidDraftCount)+" \u9879\u672A\u4FDD\u5B58\u8349\u7A3F ",1)):P("",!0)]),n("div",aa,[n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[1]||(t[1]=o=>v("open-mvu"))}," \u{1F9EC} MVU \u5DE5\u574A "),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[2]||(t[2]=o=>v("open-diff"))}," \u2696\uFE0F Diff ("+w(e.store.pendingDiffCount.value)+") ",1),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",disabled:e.store.isGenerating.value,onClick:t[3]||(t[3]=o=>H({reloadIframe:!0}))}," \u21BB \u5237\u65B0\u9884\u89C8 ",8,na)])]),n("div",sa,[p.value?(u(),c("button",{key:0,type:"button",class:X(["st-cw-pack-chip",{"st-cw-pack-chip--on":p.value.enabled}]),onClick:t[4]||(t[4]=o=>e.store.togglePackEnabled(p.value.id))},[n("span",null,w(p.value.enabled?"\u2713":"\u25CB"),1),n("span",null,"\u63D2\u69FD\uFF1A"+w(p.value.name),1)],2)):P("",!0),b.value?(u(),c("button",{key:1,type:"button",class:X(["st-cw-pack-chip",{"st-cw-pack-chip--on":b.value.enabled}]),onClick:t[5]||(t[5]=o=>e.store.togglePackEnabled(b.value.id))},[n("span",null,w(b.value.enabled?"\u2713":"\u25CB"),1),n("span",null,"\u63D2\u69FD\uFF1A"+w(b.value.name),1)],2)):P("",!0)]),n("div",ra,[n("label",oa,[z(n("input",{"onUpdate:modelValue":t[6]||(t[6]=o=>i.value=o),type:"checkbox",class:"st-cw-checkbox"},null,512),[[pe,i.value]]),t[23]||(t[23]=M(" \u53E0\u52A0\u5DF2\u52FE\u9009\u5F85\u5BA1 Diff\uFF08\u96F6\u843D\u76D8\u5373\u65F6\u9884\u89C8\uFF09 ",-1))]),n("label",ia,[z(n("input",{"onUpdate:modelValue":t[7]||(t[7]=o=>k.value=o),type:"checkbox",class:"st-cw-checkbox"},null,512),[[pe,k.value]]),t[24]||(t[24]=M(" \u53E0\u52A0\u5F53\u524D\u672A\u4FDD\u5B58\u8349\u7A3F ",-1))]),n("label",la,[z(n("input",{"onUpdate:modelValue":t[8]||(t[8]=o=>_.value=o),type:"checkbox",class:"st-cw-checkbox"},null,512),[[pe,_.value]]),t[25]||(t[25]=M(" \u5141\u8BB8\u6C99\u76D2\u52A0\u8F7D\u5916\u90E8 CDN \u5E93 ",-1))])])]),n("div",da,[n("div",ua,[(u(),c(A,null,I(f,o=>n("button",{key:o.id,type:"button",class:X(["st-cw-btn st-cw-btn--sm",{"st-cw-btn--primary":d.value===o.id}]),onClick:N=>y(o.id)},w(o.label),11,ca)),64)),n("div",fa,[t[26]||(t[26]=n("span",{class:"st-cw-card-desc"},"\u81EA\u5B9A\u4E49 px:",-1)),n("input",{type:"number",class:"st-cw-input st-cw-viewport-px","aria-label":"\u81EA\u5B9A\u4E49\u89C6\u53E3\u5BBD\u5EA6",min:"240",max:"2400",value:S.value,onInput:t[9]||(t[9]=o=>g(o.target.value))},null,40,pa),t[27]||(t[27]=n("span",null,"\xD7",-1)),n("input",{type:"number",class:"st-cw-input st-cw-viewport-px","aria-label":"\u81EA\u5B9A\u4E49\u89C6\u53E3\u9AD8\u5EA6",min:"200",max:"2400",value:R.value,onInput:t[10]||(t[10]=o=>O(o.target.value))},null,40,va),Y.value<1?(u(),c("span",ma," \u7F29\u653E "+w(Math.round(Y.value*100))+"% ",1)):P("",!0)])])]),n("div",{ref_key:"stageRef",ref:U,class:"st-cw-viewport-stage"},[n("div",{class:"st-cw-viewport-scaler",style:ve(Ne.value)},[n("div",{class:"st-cw-viewport-frame",style:ve(Te.value)},[n("iframe",{ref_key:"iframeRef",ref:we,class:"st-cw-sandbox-iframe",style:ve({height:`${V.value}px`}),sandbox:Oe(ht),srcdoc:ee.value,title:"\u72B6\u6001\u680F\u4E0E\u5FAE\u754C\u9762\u9694\u79BB\u6C99\u76D2\u9884\u89C8"},null,12,ga)],4)],4)],512),n("details",ba,[n("summary",null,[n("span",null,[t[28]||(t[28]=M(" \u{1F39B}\uFE0F Mock \u53D8\u91CF\u63A7\u5236\u53F0 ",-1)),ae.value.length>0?(u(),c("span",ha," Zod \u6821\u9A8C\u5F02\u5E38 "+w(ae.value.length),1)):E.value?.mvuState.activeTree?(u(),c("span",wa," Schema \u6821\u9A8C\u901A\u8FC7 ")):P("",!0)]),t[29]||(t[29]=n("span",{class:"st-cw-card-desc"},"\u53CC\u5411\u8054\u52A8\u6C99\u76D2",-1))]),n("div",ya,[n("div",ka,[n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:Le}," \u91CD\u7F6E\u4E3A Schema \u9ED8\u8BA4\u503C "),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--ghost",onClick:t[11]||(t[11]=o=>Q.value=!Q.value)},w(Q.value?"\u6536\u8D77 JSON \u89C6\u56FE":"JSON \u7F16\u8F91"),1)]),n("span",xa," \u6A21\u5F0F\uFF1A"+w($.value?.mode==="frontend"?"\u524D\u7AEF\u754C\u9762\u5757":$.value?.mode==="mixed"?"\u6DF7\u5408\u6E32\u67D3":"\u5185\u8054\u6587\u672C/\u5B8F")+" \xB7 \u5DF2\u5E94\u7528 "+w($.value?.appliedRegexCount??0)+" \u6761\u663E\u793A\u6B63\u5219 ",1)]),ae.value.length>0?(u(),c("div",_a,[(u(!0),c(A,null,I(ae.value,(o,N)=>(u(),c("div",{key:N,class:"st-cw-audit-item st-cw-audit-item--error"},[n("code",null,w(o.path),1),M("\uFF1A"+w(o.message),1)]))),128))])):P("",!0),Q.value?(u(),c("div",Sa,[z(n("textarea",{"onUpdate:modelValue":t[12]||(t[12]=o=>B.value=o),class:"st-cw-textarea st-cw-code-textarea",rows:"6"},null,512),[[oe,B.value]]),q.value?(u(),c("div",Va,w(q.value),1)):P("",!0),n("div",{class:"st-cw-toolbar-row"},[n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",onClick:We}," \u5E94\u7528 Mock JSON ")])])):E.value?.mvuState.activeTree?.children?.length?(u(),c("div",Ea,[(u(!0),c(A,null,I(E.value.mvuState.activeTree.children,o=>(u(),re(Gt,{key:o.id,node:o,"model-value":C.value[o.key],"onUpdate:modelValue":N=>Be(o.key,N)},null,8,["node","model-value","onUpdate:modelValue"]))),128))])):(u(),c("p",Da," \u5F53\u524D\u672A\u68C0\u6D4B\u5230 Schema \u6216 [InitVar] \u53D8\u91CF\u6811\uFF0C\u53EF\u70B9\u51FB\u300CJSON \u7F16\u8F91\u300D\u624B\u52A8\u8F93\u5165\u6D4B\u8BD5\u53D8\u91CF\uFF0C\u6216\u524D\u5F80\u300CMVU \u5DE5\u574A\u300D\u751F\u6210\u811A\u624B\u67B6\u3002 "))]),n("details",Ca,[t[36]||(t[36]=n("summary",null,[n("span",null,"\u{1F4DD} \u793A\u4F8B\u6D88\u606F\u4E0E\u4E16\u754C\u4E66 EJS \u6761\u4EF6\u9884\u89C8"),n("span",{class:"st-cw-card-desc"},"\u5C55\u5F00\u53EF\u81EA\u7531\u7F16\u8F91\u6D4B\u8BD5\u6587\u672C")],-1)),n("div",Pa,[n("div",Oa,[t[31]||(t[31]=n("label",null,"\u793A\u4F8B\u6D88\u606F\u6A21\u677F",-1)),n("select",{class:"st-cw-select",value:he.value,onChange:t[13]||(t[13]=o=>je(o.target.value))},[(u(!0),c(A,null,I(Oe(ie),o=>(u(),c("option",{key:o.id,value:o.id},w(o.label),9,Aa))),128)),t[30]||(t[30]=n("option",{value:"__first_mes__"},"\u5F53\u524D\u89D2\u8272\u4E3B\u5F00\u573A\u767D (first_mes)",-1))],40,$a)]),n("div",Ia,[t[33]||(t[33]=n("label",null,"\u4E16\u754C\u4E66\u6761\u76EE EJS \u5C55\u5F00\u9884\u89C8\uFF08\u9009\u586B\uFF09",-1)),n("select",{class:"st-cw-select",value:Z.value??"",onChange:t[14]||(t[14]=o=>Z.value=o.target.value===""?null:Number(o.target.value))},[t[32]||(t[32]=n("option",{value:""},"-- \u4E0D\u9884\u89C8\u4E16\u754C\u4E66\u6761\u76EE --",-1)),(u(!0),c(A,null,I(Me.value,o=>(u(),c("option",{key:o.uid,value:o.uid}," #"+w(o.uid)+" "+w(o.comment||"\u672A\u547D\u540D\u6761\u76EE"),9,Na))),128))],40,Ra)]),n("div",Ta,[t[34]||(t[34]=n("label",null,"\u6D4B\u8BD5\u6D88\u606F\u6B63\u6587\uFF08\u652F\u6301 <StatusPlaceHolderImpl/>\u3001<forum> \u4E0E\u81EA\u5B9A\u4E49\u6807\u7B7E\uFF09",-1)),z(n("textarea",{"onUpdate:modelValue":t[15]||(t[15]=o=>K.value=o),class:"st-cw-textarea st-cw-code-textarea",rows:"5"},null,512),[[oe,K.value]])]),$.value?.ejsEntryOutput!==void 0?(u(),c("div",ja,[t[35]||(t[35]=n("label",null,"\u4E16\u754C\u4E66\u6761\u76EE\u8F7B\u91CF EJS \u5C55\u5F00\u7ED3\u679C",-1)),n("pre",Ma,w($.value.ejsEntryOutput),1)])):P("",!0)])]),n("div",Ua,[n("div",Fa,[n("div",Ba,[t[37]||(t[37]=n("strong",null,"\u{1F50D} \u9884\u89C8\u8BCA\u65AD\u4E0E\u4E00\u952E\u53CD\u9988 AI",-1)),n("span",{class:X(["st-cw-badge",ne.value>0?"st-cw-badge--danger":"st-cw-badge--success"])},w(ne.value>0?`${ne.value} \u9879\u8BCA\u65AD`:"\u8FD0\u884C\u6B63\u5E38"),3)])]),ne.value>0?(u(),c("div",La,[(u(!0),c(A,null,I(L.value,(o,N)=>(u(),c("div",{key:`rt_${N}`,class:"st-cw-audit-item st-cw-audit-item--error"},[t[38]||(t[38]=n("strong",null,"[\u6C99\u76D2\u811A\u672C\u5F02\u5E38]",-1)),M(" "+w(o),1)]))),128)),(u(!0),c(A,null,I($.value?.diagnostics??[],o=>(u(),c("div",{key:o.id,class:X(["st-cw-audit-item",o.severity==="error"?"st-cw-audit-item--error":"st-cw-audit-item--warn"])},[n("strong",null,"["+w(o.label)+"]",1),M(" "+w(o.message),1)],2))),128)),(u(!0),c(A,null,I(W.value,o=>(u(),c("div",{key:`u_${o}`,class:"st-cw-audit-item st-cw-audit-item--warn"},[t[39]||(t[39]=n("strong",null,"[\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6]",-1)),t[40]||(t[40]=M(" \u6C99\u76D2\u4EE3\u7801\u5C1D\u8BD5\u8BFB\u53D6 ",-1)),n("code",null,w(o),1)]))),128))])):P("",!0),n("div",Wa,[z(n("input",{"onUpdate:modelValue":t[16]||(t[16]=o=>le.value=o),type:"text",class:"st-cw-input",style:{flex:"1 1 auto"},placeholder:"\u8865\u5145\u6837\u5F0F/\u5E03\u5C40\u5FAE\u8C03\u8981\u6C42\uFF08\u9009\u586B\uFF0C\u4F8B\u5982\uFF1A\u628A\u597D\u611F\u5EA6\u8FDB\u5EA6\u6761\u6539\u6210\u5706\u89D2\u6E10\u53D8\uFF09"},null,512),[[oe,le.value]]),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[17]||(t[17]=o=>ke(!1))}," \u586B\u5165\u5BF9\u8BDD\u5FAE\u8C03 "),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",disabled:e.store.isGenerating.value||!!e.store.boundAssetBlockReason.value,onClick:t[18]||(t[18]=o=>ke(!0))}," \u5E26\u9884\u89C8\u95EE\u9898\u76F4\u63A5\u53D1\u7ED9 AI ",8,Ja)])])])):(u(),c("div",qt,[t[19]||(t[19]=n("h3",null,"\u672A\u7ED1\u5B9A\u89D2\u8272\u5361",-1)),t[20]||(t[20]=n("p",null,"\u7ED1\u5B9A\u4E00\u5F20\u89D2\u8272\u5361\u540E\uFF0C\u5373\u53EF\u5728\u5F3A\u9694\u79BB\u6C99\u76D2\u4E2D\u5B9E\u65F6\u9884\u89C8\u72B6\u6001\u680F\u3001\u5FAE\u754C\u9762\u4E0E\u5F85\u5BA1 Staging Diff \u6548\u679C\u3002",-1)),n("button",{type:"button",class:"st-cw-btn st-cw-btn--primary",onClick:t[0]||(t[0]=o=>v("open-card-picker"))}," \u9009\u62E9\u6216\u65B0\u5EFA\u89D2\u8272\u5361 ")]))]))}});export{Ha as default};
