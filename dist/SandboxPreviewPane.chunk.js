import{A as Se,C as Ve,R as fe,V as De,Y as Ee,Z as re,K as M,_ as Ge,$ as Ke,a0 as qe,a1 as Ze,G as Xe,H as Ce,x as Ye,a2 as Qe,I as et,y as tt,P as pe,z as at,a3 as $e,a4 as nt,D as st,a5 as rt,d as Pe,a6 as ot,a as c,c as p,b as s,t as w,e as A,F as T,r as R,m as oe,g as G,v as ie,a7 as it,q as _,s as $,o as lt,a8 as dt,w as Ae,n as X,i as ve,f as U,a9 as me,u as Oe,aa as ut,ab as ct,B as ft}from"./workbenchMount.chunk.js";import{e as Ie,g as pt}from"./mvuPathAuditor.chunk.js";const le=[{id:"status_placeholder",label:"\u6807\u51C6\u6B63\u6587 + \u72B6\u6001\u680F\u5360\u4F4D\u7B26",content:["\u591C\u8272\u5FAE\u51C9\uFF0C\u7A97\u5916\u7EC6\u96E8\u8F7B\u6572\u7740\u73BB\u7483\u3002\u5979\u653E\u4E0B\u624B\u4E2D\u7684\u8336\u676F\uFF0C\u62AC\u773C\u671B\u5411\u4F60\uFF0C\u5507\u89D2\u6D6E\u8D77\u4E00\u4E1D\u82E5\u6709\u4F3C\u65E0\u7684\u7B11\u610F\u3002","","<StatusPlaceHolderImpl/>"].join(`
`)},{id:"update_and_status",label:"\u542B <UpdateVariable> + \u72B6\u6001\u680F",content:["\u300C\u539F\u6765\u4F60\u8FD8\u8BB0\u5F97\u8FD9\u4EF6\u4E8B\u5440\u3002\u300D\u5979\u8F7B\u8F7B\u62E8\u5F00\u989D\u524D\u788E\u53D1\uFF0C\u795E\u60C5\u660E\u663E\u67D4\u548C\u4E86\u4E0B\u6765\u3002","","<UpdateVariable>","<Analysis>","\u5BF9\u8BDD\u6C1B\u56F4\u878D\u6D3D\uFF0C\u597D\u611F\u5EA6\u5C0F\u5E45\u63D0\u5347\u3002","</Analysis>","_.add('\u89D2\u8272.\u597D\u611F\u5EA6', 3);","_.set('\u89D2\u8272.\u5FC3\u60C5', '\u5F00\u5FC3');","</UpdateVariable>","<StatusPlaceHolderImpl/>"].join(`
`)},{id:"forum_micro_ui",label:"\u5FAE\u754C\u9762\u793A\u4F8B (<forum>)",content:["\u5979\u628A\u624B\u673A\u9012\u7ED9\u4F60\uFF0C\u5C4F\u5E55\u4E0A\u6B63\u663E\u793A\u7740\u6821\u56ED\u533F\u540D\u8BBA\u575B\u521A\u5237\u65B0\u51FA\u6765\u7684\u70ED\u5E16\u3002","","<forum>","title: \u3010\u70ED\u8BAE\u3011\u4ECA\u665A\u56FE\u4E66\u9986\u4E09\u697C\u662F\u4E0D\u662F\u53C8\u505C\u7535\u4E86\uFF1F","author: \u533F\u540D\u540C\u5B66A | replies: 12","content: \u521A\u8DEF\u8FC7\u770B\u5230\u6709\u4EBA\u63D0\u7740\u94F6\u706F\u8D70\u8FC7\u53BB\uFF0C\u6C14\u6C1B\u76F4\u63A5\u62C9\u6EE1\u2026\u2026","</forum>"].join(`
`)}];function vt(e,r={}){let n=M(e.card),a=e.worldbook?M(e.worldbook):null;const u=[];let f=0,m=0;if(r.overlayStagedDiff&&Array.isArray(r.stagedDiffItems)){const v=r.stagedDiffItems.filter(d=>d.selected&&d.status!=="applied");if(v.length>0)for(const d of v){const V=Ge(d,n,a,e.primaryWorldbookName,e.avatar,r.unlockedScriptIds);if(V){u.push(`\u5F85\u5BA1\u63D0\u6848\u300C${d.summary}\u300D\u5DF2\u8DF3\u8FC7\u9884\u89C8\u53E0\u52A0\uFF1A${V.reason}`);continue}const S=Ke(e.avatar,[d],n,a);S.ok?(n=S.nextCard,a=S.nextWorldbook,f++):u.push(`\u5F85\u5BA1\u63D0\u6848\u300C${d.summary}\u300D\u65E0\u6CD5\u53E0\u52A0\u5230\u9884\u89C8\uFF1A${S.error}`)}}const o=r.overlayUnsavedDraft?r.unsavedDraft:null;if(o){if(n.data||(n.data={}),n.data.extensions||(n.data.extensions={}),o.cardDraft&&o.cardBaseline&&(o.cardDraft.first_mes!==o.cardBaseline.first_mes&&(n.first_mes=o.cardDraft.first_mes,n.data.first_mes=o.cardDraft.first_mes,m++),o.cardDraft.description!==o.cardBaseline.description&&(n.description=o.cardDraft.description,n.data.description=o.cardDraft.description,m++)),o.editingWbUid!==null&&o.editingWbUid!==void 0&&o.wbDraftForm){const v=(o.wbOwnerName??"").trim(),d=(e.primaryWorldbookName??"").trim(),V=!!(v&&v!==d);if(o.editingWbUid==="new"){if(V)u.push(`\u672A\u4FDD\u5B58\u4E16\u754C\u4E66\u65B0\u5EFA\u8349\u7A3F\u5F52\u5C5E\u300C${v}\u300D\uFF0C\u4E0E\u5F53\u524D\u4E3B\u4E16\u754C\u4E66\u300C${d||"\u672A\u7ED1\u5B9A"}\u300D\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u8DF3\u8FC7\u8DE8\u4E16\u754C\u4E66\u9884\u89C8\u53E0\u52A0\u3002`);else if(a){const S=qe(a),x=o.wbDraftForm;a.entries[String(S)]=Ze(S,{comment:x.comment,content:x.content,constant:x.constant,disable:x.disable,key:Ce(x.keyText),keysecondary:Ce(x.keysecondaryText),selective:x.selective,selectiveLogic:x.selectiveLogic,position:x.position,depth:x.depth,role:x.role,order:x.order,delayUntilRecursion:Xe(x.delayUntilRecursionText)}),m++}}else if(typeof o.editingWbUid=="number"&&o.wbBaselineEntry&&o.wbInitialForm){const S=Ye(o.wbBaselineEntry,o.wbInitialForm,o.wbDraftForm,v||d);if(S){if(V)u.push(`\u672A\u4FDD\u5B58\u4E16\u754C\u4E66\u6761\u76EE\u8349\u7A3F (uid=${o.editingWbUid}) \u5F52\u5C5E\u300C${v}\u300D\uFF0C\u4E0E\u5F53\u524D\u4E3B\u4E16\u754C\u4E66\u300C${d||"\u672A\u7ED1\u5B9A"}\u300D\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u8DF3\u8FC7\u8DE8\u4E16\u754C\u4E66\u9884\u89C8\u53E0\u52A0\u3002`);else if(a){const x=De(a,S.uid);x&&(a.entries[x]={...a.entries[x],...M(S.fields)},m++)}}}}if(o.editingRegexId!==null&&o.editingRegexId!==void 0&&o.rxDraftForm){const v=[...Ve(n)];if(o.editingRegexId==="new"){const d=o.rxDraftForm;d.findRegex.trim()&&(v.push(Qe({id:et("rx_preview"),scriptName:d.scriptName||"\u672A\u4FDD\u5B58\u6B63\u5219\u8349\u7A3F",findRegex:d.findRegex,replaceString:d.replaceString,trimStrings:d.trimStringsText.split(`
`).map(V=>V.trim()).filter(Boolean),placement:d.placement.length>0?[...d.placement]:[fe.AI_OUTPUT],disabled:d.disabled,markdownOnly:d.markdownOnly,promptOnly:d.promptOnly,runOnEdit:d.runOnEdit,substituteRegex:d.substituteRegex})),n.data.extensions.regex_scripts=v,m++)}else if(o.rxBaselineEntry&&o.rxInitialForm){const d=tt(o.rxBaselineEntry,o.rxInitialForm,o.rxDraftForm);if(d){const V=v.findIndex(S=>S.id===d.id);V>=0&&(v[V]={...v[V],...M(d.patch)},n.data.extensions.regex_scripts=v,m++)}}}if(o.editingScriptId!==null&&o.editingScriptId!==void 0&&o.scriptDraftForm&&o.scriptInitialForm){if(o.editingScriptId==="new"&&o.scriptDraftForm.content.trim()){const v=pe(n);v.rawTree.push({type:"script",id:"preview_draft_script",name:o.scriptDraftForm.name||"\u672A\u4FDD\u5B58\u811A\u672C\u8349\u7A3F",enabled:o.scriptDraftForm.enabled,info:o.scriptDraftForm.info,content:o.scriptDraftForm.content}),n.data.extensions.tavern_helper={...v.topExtras,scripts:v.rawTree,variables:v.variables},m++}else if(typeof o.editingScriptId=="string"&&o.scriptBaselineEntry){const v=at(o.scriptBaselineEntry,o.scriptInitialForm,o.scriptDraftForm);if(v){const d=pe(n);$e(d.rawTree,v.id,v.patch),n.data.extensions.tavern_helper={...d.topExtras,scripts:d.rawTree,variables:d.variables},m++}}}if(o.mvuSchemaDraft&&o.mvuSchemaDraft.ownerScriptId&&o.mvuSchemaDraft.draftCode!==o.mvuSchemaDraft.initialCode){const v=pe(n);$e(v.rawTree,o.mvuSchemaDraft.ownerScriptId,{content:o.mvuSchemaDraft.draftCode})&&(n.data.extensions.tavern_helper={...v.topExtras,scripts:v.rawTree,variables:v.variables},m++)}}const b={...e,card:n,worldbook:a},D=nt(b);return{virtualAsset:b,overlaidDiffCount:f,overlaidDraftCount:m,overlayWarnings:u,mvuState:D}}function mt(e){return/html>|<head\b|<body\b/i.test(e)}function gt(e){return e.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}function bt(e,r){const n=st(r.findRegex);if(!n)return{ok:!1,error:`\u6B63\u5219\u8BED\u6CD5\u65E0\u6548: ${r.findRegex}`};try{const a=Array.isArray(r.trimStrings)?r.trimStrings.filter(Boolean):[];return{ok:!0,output:e.replace(n,(...f)=>{let o=String(f[0]??"");for(const D of a)o=o.split(D).join("");let b=(r.replaceString??"").replace(/\{\{match\}\}/gi,o);return b=b.replace(/\$(\d+|&)/g,(D,v)=>{if(v==="&")return o;const d=Number.parseInt(v,10);return Number.isInteger(d)&&d>=1&&d<f.length-2?f[d]===void 0?"":String(f[d]):D}),b})}}catch(a){return{ok:!1,error:`\u6B63\u5219\u8FD0\u884C\u5F02\u5E38: ${a instanceof Error?a.message:String(a)}`}}}function ht(e,r){return e==null?"":typeof e=="string"||typeof e=="number"||typeof e=="boolean"?String(e):r?JSON.stringify(e,null,2):JSON.stringify(e)}function Ne(e,r,n,a,u){let f=e.replace(/\{\{char\}\}/gi,r).replace(/\{\{user\}\}/gi,n);const m=/\{\{\s*(get_message_variable|format_message_variable|getvar)\s*::\s*([^}]+?)\s*\}\}/gi;return f=f.replace(m,(o,b,D)=>{const v=D.trim(),d=pt(a,v);return d.found?ht(d.value,b.toLowerCase()==="format_message_variable"):(u.add(v),`[\u672A\u5B9A\u4E49:${v}]`)}),f}function yt(e){const r=e.trim();if(!r)return[{kind:"inline_html",html:'<p style="opacity:0.6;">\uFF08\u6E32\u67D3\u8F93\u51FA\u4E3A\u7A7A\uFF09</p>'}];if(/^<!doctype\s+html/i.test(r)||/^<html\b/i.test(r))return[{kind:"frontend_block",html:r,index:0}];const n=[],a=/```(?:html|htm)\s*\r?\n([\s\S]*?)```/gi;let u=0,f,m=0;for(;(f=a.exec(e))!==null;){const b=f[1];if(!mt(b))continue;const D=e.slice(u,f.index);D.trim()&&n.push({kind:"inline_html",html:ge(D)}),n.push({kind:"frontend_block",html:b.trim(),index:m++}),u=a.lastIndex}const o=e.slice(u);return o.trim()&&n.push({kind:"inline_html",html:ge(o)}),n.length>0?n:[{kind:"inline_html",html:ge(e)}]}function ge(e){return/<(?:div|table|section|article|style|svg|details|span|p|b|i|strong|em|br|hr|ul|ol|li|h[1-6])\b/i.test(e)?e:e.trim().split(/\n{2,}/).map(n=>`<p>${gt(n).replace(/\n/g,"<br/>")}</p>`).join(`
`)}function wt(e){const r=[],n=new Set;let a=0;for(const y of e.overlayWarnings??[])r.push({id:`diag_${++a}`,source:"overlay",severity:"warning",label:"\u6682\u5B58\u53E0\u52A0\u63D0\u793A",message:y});const u=Se(e.virtualAsset.card,"name")||e.virtualAsset.avatar||"Alice",f=e.userName?.trim()||"User",m={stat_data:e.mockStatData,display_data:e.mockStatData,delta_data:{}},o=Ve(e.virtualAsset.card);let b=e.sampleMessage,D=0;for(const y of o){if(y.disabled||!(Array.isArray(y.placement)?y.placement:[fe.AI_OUTPUT]).includes(fe.AI_OUTPUT)||y.promptOnly&&!y.markdownOnly)continue;const h=bt(b,y);h.ok?(b=h.output,D++):r.push({id:`diag_${++a}`,source:"regex",severity:"error",label:`\u5C40\u90E8\u6B63\u5219\u300C${y.scriptName||y.id}\u300D`,message:h.error})}if(b=Ne(b,u,f,m,n),b.includes("<%")){const y=Ie(b,m);b=y.output;for(const k of y.errors)r.push({id:`diag_${++a}`,source:"ejs",severity:"error",label:"\u793A\u4F8B\u6B63\u6587 EJS",message:k});for(const k of y.undefinedReads)n.add(k)}let v;if(typeof e.worldbookPreviewUid=="number"&&e.virtualAsset.worldbook){const y=De(e.virtualAsset.worldbook,e.worldbookPreviewUid);if(y){const k=e.virtualAsset.worldbook.entries[y],h=Ne(k.content??"",u,f,m,n),I=Ie(h,m);v=I.output;for(const g of I.errors)r.push({id:`diag_${++a}`,source:"ejs",severity:"error",label:`\u4E16\u754C\u4E66\u6761\u76EE uid=${k.uid} EJS`,message:g});for(const g of I.undefinedReads)n.add(g)}}for(const y of n)r.push({id:`diag_${++a}`,source:"variable",severity:"warning",label:"\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6",message:`\u5F15\u7528\u4E86\u672A\u5B9A\u4E49\u7684\u53D8\u91CF\u8DEF\u5F84 \`${y}\``});const d=e.mvuState.activeTree?Ee(e.mvuState.activeTree,e.mockStatData):[];for(const y of d)r.push({id:`diag_${++a}`,source:"zod",severity:"warning",label:`Schema \u6821\u9A8C (${y.path})`,message:y.message});const V=yt(b),S=V.some(y=>y.kind==="frontend_block"),x=V.some(y=>y.kind==="inline_html");return{processedText:b,segments:V,mode:S&&x?"mixed":S?"frontend":"inline",appliedRegexCount:D,diagnostics:r,undefinedVariableReads:Array.from(n),validationIssues:d,ejsEntryOutput:v}}function Te(e){if(e.activeTree){const r=re(e.activeTree);if(r&&typeof r=="object"&&!Array.isArray(r))return r}return e.initVar.found&&Object.keys(e.initVar.data).length>0?M(e.initVar.data):{}}function kt(e){const r=["\u6211\u5728\u9694\u79BB\u6C99\u76D2\u9884\u89C8\u72B6\u6001\u680F/\u5FAE\u754C\u9762\u65F6\u9047\u5230\u4E86\u4EE5\u4E0B\u95EE\u9898\uFF0C\u8BF7\u5E2E\u6211\u5B9A\u4F4D\u5E76\u7ED9\u51FA\u4FEE\u590D\u540E\u7684 `<cw_patch>` \u63D0\u6848\uFF1A",`- \u9884\u89C8\u89C6\u53E3\uFF1A${e.viewportLabel} (${e.viewportWidth==="auto"?"\u81EA\u9002\u5E94\u5BBD":`${e.viewportWidth}px`} \xD7 ${e.viewportHeight}px)`,`- \u9884\u89C8\u53E0\u52A0\u6001\uFF1A\u5F85\u5BA1 Diff ${e.overlaidDiffCount} \u9879\uFF0C\u672A\u4FDD\u5B58\u8349\u7A3F ${e.overlaidDraftCount} \u9879`];if(e.runtimeErrors.length>0){r.push("- \u6C99\u76D2\u8FD0\u884C\u65F6\u62A5\u9519\uFF1A");for(const a of e.runtimeErrors.slice(0,8))r.push(`  * ${a}`)}const n=e.diagnostics.filter(a=>a.source!=="variable");if(n.length>0){r.push("- \u5408\u6210/\u6821\u9A8C\u8BCA\u65AD\uFF1A");for(const a of n.slice(0,10))r.push(`  * [${a.label}] ${a.message}`)}return e.undefinedPaths.length>0&&r.push(`- \u6355\u83B7\u5230\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6\uFF1A${e.undefinedPaths.slice(0,12).map(a=>`\`${a}\``).join("\u3001")}`),e.userNote?.trim()?r.push(`- \u8865\u5145\u9700\u6C42\uFF1A${e.userNote.trim()}`):e.runtimeErrors.length===0&&n.length===0&&e.undefinedPaths.length===0&&r.push("- \u8BF7\u8FDB\u4E00\u6B65\u4F18\u5316\u8BE5\u89C6\u53E3\u4E0B\u7684\u6392\u7248\u7F8E\u89C2\u5EA6\u4E0E\u4FE1\u606F\u5BC6\u5EA6\uFF1A"),r.join(`
`)}const xt="allow-scripts",be="st_cw_sandbox_v1";function he(e){return JSON.stringify(e??null).replace(/</g,"\\u003c").replace(/>/g,"\\u003e").replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029")}function Re(){return rt(12)}function _t(e,r){const n=he(e),a=he(r);return`
(function() {
  'use strict';
  var PROTOCOL = ${he(be)};
  var TOKEN = ${a};
  var rawInit = ${n};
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
`}const St="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob:; style-src 'unsafe-inline' data: blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src blob:; form-action 'none';",Vt="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob: https:; style-src 'unsafe-inline' data: blob: https:; img-src data: blob: https:; font-src data: blob: https:; media-src data: blob: https:; connect-src https:; frame-src 'none'; child-src 'none'; worker-src blob:; form-action 'none';";function Dt(e){return e?Vt:St}function Et(e){return`<meta http-equiv="Content-Security-Policy" content="${Dt(e)}" />`}function Ct(e){const r=e.replace(/[^a-zA-Z0-9.-]/g,"")||"testingcf.jsdelivr.net";return[`<script src="https://${r}/npm/jquery@3.7.1/dist/jquery.min.js"><\/script>`,`<script src="https://${r}/npm/lodash@4.17.21/lodash.min.js"><\/script>`].join(`
`)}function ye(e){let r=e;for(;r.length>0;){const n=r.replace(/^[\s\uFEFF]+/,"");if(n!==r){r=n;continue}const a=r.match(/^<!--[\s\S]*?-->/);if(a){r=r.slice(a[0].length);continue}break}return r}function $t(e){const r=[],n=/\b(lang|dir|class|style|data-[a-z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;let a;for(;(a=n.exec(e))!==null;){const u=a[1].toLowerCase(),f=(a[2]??a[3]??"").replace(/"/g,"&quot;");r.push(`${u}="${f}"`)}return r.join(" ")}function je(e){let r=ye(e);const n=r.match(/^<!doctype\b[^>]*>/i);n&&(r=ye(r.slice(n[0].length)));let a="";const u=r.match(/^<html\b([^>]*)>/i);u&&(a=$t(u[1]??""),r=ye(r.slice(u[0].length)));let f=!1;const m=r.match(/^<head\b[^>]*>/i);if(m){const o=/\/\s*>$/.test(m[0]);r=r.slice(m[0].length).replace(/^\r?\n/,""),f=!o}return{safeHtmlAttrs:a,openedTemplateHead:f,rest:r}}function Pt(e,r){const{safeHtmlAttrs:n,openedTemplateHead:a,rest:u}=je(e),f=n?`<html ${n}>`:"<html>",m=/<\/html\s*>\s*$/i.test(u);if(a)return`<!DOCTYPE html>
${f}
<head>
${r}
${u}${m?"":`
</html>`}`;const o=`<!DOCTYPE html>
${f}
<head>
${r}
</head>
`;if(/<body\b/i.test(u))return`${o}${u}${m?"":`
</html>`}`;const b=u.replace(/<\/html\s*>\s*$/i,"").trimEnd();return`${o}<body>
${b}
</body>
</html>`}function At(e){const r=!!e.allowExternalCdn,n=Et(r),a=r?Ct(e.cdnHost??"testingcf.jsdelivr.net"):"",u=`<script>${_t(e.initialVariables,e.sessionToken)}<\/script>`,f=[n,a,u].filter(Boolean).join(`
`);if(e.segments.length===1&&e.segments[0].kind==="frontend_block")return Pt(e.segments[0].html,f);const m=e.segments.map(o=>{if(o.kind==="inline_html")return`<div class="cw-sb-inline">${o.html}</div>`;let b=je(o.html).rest;return b=b.replace(/^<body\b[^>]*>/i,"").replace(/<\/html\s*>\s*$/i,"").replace(/<\/body\s*>\s*$/i,""),`<div class="cw-sb-frontend-frame">${b}</div>`});return["<!DOCTYPE html>","<html>","<head>",n,'<meta charset="utf-8" />','<meta name="viewport" content="width=device-width, initial-scale=1.0" />',"<style>",'html,body{margin:0;padding:0;background:#111622;color:#eef2f9;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC",sans-serif;font-size:14px;line-height:1.6;}',".cw-sb-root{padding:12px;display:flex;flex-direction:column;gap:10px;}",".cw-sb-inline p{margin:0 0 8px;}",".cw-sb-inline p:last-child{margin-bottom:0;}",".cw-sb-frontend-frame{border:1px solid rgba(109,139,255,0.28);border-radius:10px;overflow:hidden;background:#0c1018;}","</style>",a,u,"</head>","<body>",`<div class="cw-sb-root">${m.join(`
`)}</div>`,"</body>","</html>"].filter(Boolean).join(`
`)}class Ot{getIframeWindow;token;handlers;extensionHandlers=new Map;disposed=!1;constructor(r,n,a={}){this.getIframeWindow=r,this.token=n,this.handlers=a,typeof window<"u"&&typeof window.addEventListener=="function"&&window.addEventListener("message",this.handleWindowMessage)}setSessionToken(r){this.token=r}registerExtensionHandler(r,n){this.extensionHandlers.set(r,n)}handleWindowMessage=r=>{if(this.disposed)return!1;const n=this.getIframeWindow();if(!n||r.source!==n)return!1;const a=r.data;if(!a||typeof a!="object"||a.protocol!==be||a.token!==this.token)return!1;const u=a.payload;if(a.namespace==="vars"&&a.action==="vars:update")return u&&u.stat_data&&typeof u.stat_data=="object"&&!Array.isArray(u.stat_data)&&this.handlers.onVarsUpdate?.(u.stat_data),!0;if(a.namespace==="diagnostics"){if(a.action==="diag:error"||a.action==="diag:console"){const f=typeof u?.message=="string"?u.message:"\u672A\u77E5\u6C99\u76D2\u811A\u672C\u9519\u8BEF";return this.handlers.onRuntimeError?.(f),!0}if(a.action==="diag:undefined_var"){const f=typeof u?.path=="string"?u.path:"";return f&&this.handlers.onUndefinedVarRead?.(f),!0}}if(a.namespace==="layout"&&a.action==="layout:resize"){const f=typeof u?.height=="number"&&Number.isFinite(u.height)?u.height:0;return f>0&&this.handlers.onResize?.(f),!0}return a.namespace==="extensions"&&(this.extensionHandlers.get(String(a.action??""))?.(a.payload),this.handlers.onExtensionEvent?.(String(a.action??""),a.payload)),!0};syncVariablesToSandbox(r){if(this.disposed)return!1;const n=this.getIframeWindow();if(!n)return!1;try{const a={protocol:be,token:this.token,namespace:"vars",action:"vars:sync",payload:{stat_data:JSON.parse(JSON.stringify(r))}};return n.postMessage(a,"*"),!0}catch{return!1}}dispose(){this.disposed||(this.disposed=!0,this.extensionHandlers.clear(),typeof window<"u"&&typeof window.removeEventListener=="function"&&window.removeEventListener("message",this.handleWindowMessage))}}const It={class:"st-cw-mock-field"},Nt={class:"st-cw-mock-field-head"},Tt={key:0,class:"st-cw-card-desc",style:{"margin-left":"6px"}},Rt={class:"st-cw-mono-hint"},jt={key:0,class:"st-cw-toolbar-row"},Mt=["min","max","step","value"],Ut=["min","max","step","value"],Ft={key:1,style:{display:"flex","align-items":"center",gap:"6px","font-size":"12.5px"}},Bt=["checked"],Wt=["value"],Lt=["value"],Ht=["value"],Jt={key:4,class:"st-cw-mock-nested"},zt={key:5,class:"st-cw-mock-nested"},Gt={class:"st-cw-toolbar-row",style:{"justify-content":"space-between"}},Kt={class:"st-cw-badge st-cw-badge--accent"},qt=["onClick"],Zt={class:"st-cw-toolbar-row"},Xt=["disabled"],Yt={key:6,class:"st-cw-mock-nested"},Qt={style:{flex:"1 1 auto"}},ea=["onClick"],ta=["value"],aa=Pe({name:"MockVarNodeEditor",__name:"MockVarNodeEditor",props:{node:{},modelValue:{},pathLabel:{}},emits:["update:modelValue"],setup(e,{emit:r}){const n=e,a=r,u=_(""),f=$(()=>n.modelValue&&typeof n.modelValue=="object"&&!Array.isArray(n.modelValue)?n.modelValue:{}),m=$(()=>Array.isArray(n.modelValue)?n.modelValue:[]),o=$(()=>{const k=Number(n.modelValue);return Number.isFinite(k)?k:typeof n.node.defaultValue=="number"?n.node.defaultValue:0}),b=$(()=>n.node.kind==="number"&&typeof n.node.min=="number"&&typeof n.node.max=="number"&&n.node.max>n.node.min);function D(k,h){a("update:modelValue",{...f.value,[k]:h})}function v(){const k=u.value.trim();if(!k)return;const h=n.node.valueNode?re(n.node.valueNode):"";a("update:modelValue",{...f.value,[k]:h}),u.value=""}function d(k){const h={...f.value};delete h[k],a("update:modelValue",h)}function V(k,h){const I=[...m.value];I[k]=h,a("update:modelValue",I)}function S(){const k=n.node.itemNode?re(n.node.itemNode):"";a("update:modelValue",[...m.value,k])}function x(k){const h=[...m.value];h.splice(k,1),a("update:modelValue",h)}function F(k){try{a("update:modelValue",JSON.parse(k))}catch{a("update:modelValue",k)}}const y=$(()=>{if(typeof n.modelValue=="string")return n.modelValue;try{return JSON.stringify(n.modelValue??null)}catch{return String(n.modelValue??"")}});return(k,h)=>{const I=ot("MockVarNodeEditor",!0);return c(),p("div",It,[s("div",Nt,[s("span",null,[s("strong",null,w(e.pathLabel||e.node.key),1),e.node.description?(c(),p("span",Tt,w(e.node.description),1)):A("",!0)]),s("span",Rt,w(e.node.kind),1)]),e.node.kind==="number"?(c(),p("div",jt,[b.value?(c(),p("input",{key:0,type:"range",class:"st-cw-range",style:{flex:"1 1 auto"},min:e.node.min,max:e.node.max,step:e.node.isInt?1:"any",value:o.value,onInput:h[0]||(h[0]=g=>a("update:modelValue",Number(g.target.value)))},null,40,Mt)):A("",!0),s("input",{type:"number",class:"st-cw-input st-cw-viewport-px",min:e.node.min,max:e.node.max,step:e.node.isInt?1:"any",value:o.value,onInput:h[1]||(h[1]=g=>a("update:modelValue",Number(g.target.value)))},null,40,Ut)])):e.node.kind==="boolean"?(c(),p("label",Ft,[s("input",{type:"checkbox",class:"st-cw-checkbox",checked:!!e.modelValue,onChange:h[2]||(h[2]=g=>a("update:modelValue",g.target.checked))},null,40,Bt),s("span",null,w(e.modelValue?"true\uFF08\u5DF2\u5F00\u542F\uFF09":"false\uFF08\u5DF2\u5173\u95ED\uFF09"),1)])):e.node.kind==="enum"?(c(),p("select",{key:2,class:"st-cw-select",value:String(e.modelValue??e.node.enumValues?.[0]??""),onChange:h[3]||(h[3]=g=>a("update:modelValue",g.target.value))},[(c(!0),p(T,null,R(e.node.enumValues??[],g=>(c(),p("option",{key:g,value:g},w(g),9,Lt))),128))],40,Wt)):e.node.kind==="string"?(c(),p("input",{key:3,type:"text",class:"st-cw-input",value:String(e.modelValue??""),onInput:h[4]||(h[4]=g=>a("update:modelValue",g.target.value))},null,40,Ht)):e.node.kind==="object"?(c(),p("div",Jt,[(c(!0),p(T,null,R(e.node.children??[],g=>(c(),oe(I,{key:g.id,node:g,"model-value":f.value[g.key],"onUpdate:modelValue":E=>D(g.key,E)},null,8,["node","model-value","onUpdate:modelValue"]))),128))])):e.node.kind==="record"?(c(),p("div",zt,[(c(!0),p(T,null,R(f.value,(g,E)=>(c(),p("div",{key:String(E),class:"st-cw-zod-node",style:{padding:"6px"}},[s("div",Gt,[s("span",Kt,w(E),1),s("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--danger",onClick:B=>d(String(E))}," \u5220\u9664\u952E ",8,qt)]),e.node.valueNode?(c(),oe(I,{key:0,node:e.node.valueNode,"path-label":String(E),"model-value":g,"onUpdate:modelValue":B=>D(String(E),B)},null,8,["node","path-label","model-value","onUpdate:modelValue"])):A("",!0)]))),128)),s("div",Zt,[G(s("input",{"onUpdate:modelValue":h[5]||(h[5]=g=>u.value=g),type:"text",class:"st-cw-input",style:{flex:"1 1 auto"},placeholder:"\u65B0\u589E\u52A8\u6001\u952E\u540D\uFF08\u5982\uFF1A\u89D2\u8272B\uFF09",onKeyup:it(v,["enter"])},null,544),[[ie,u.value]]),s("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",disabled:!u.value.trim(),onClick:v}," + \u6DFB\u52A0\u952E ",8,Xt)])])):e.node.kind==="array"?(c(),p("div",Yt,[(c(!0),p(T,null,R(m.value,(g,E)=>(c(),p("div",{key:E,class:"st-cw-toolbar-row",style:{"align-items":"flex-start"}},[s("div",Qt,[e.node.itemNode?(c(),oe(I,{key:0,node:e.node.itemNode,"path-label":`#${E}`,"model-value":g,"onUpdate:modelValue":B=>V(E,B)},null,8,["node","path-label","model-value","onUpdate:modelValue"])):A("",!0)]),s("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--danger",onClick:B=>x(E)}," \u5220 ",8,ea)]))),128)),s("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:S}," + \u6DFB\u52A0\u5143\u7D20 ")])):(c(),p("input",{key:7,type:"text",class:"st-cw-input st-cw-code-textarea",value:y.value,onChange:h[6]||(h[6]=g=>F(g.target.value))},null,40,ta))])}}}),na={class:"st-cw-panel"},sa={key:0,class:"st-cw-empty-state"},ra={key:1,class:"st-cw-panel-scroll"},oa={class:"st-cw-card"},ia={class:"st-cw-toolbar-row",style:{"justify-content":"space-between"}},la={class:"st-cw-toolbar-row"},da={key:0,class:"st-cw-badge st-cw-badge--accent"},ua={key:1,class:"st-cw-badge st-cw-badge--warn"},ca={class:"st-cw-toolbar-row"},fa=["disabled"],pa={class:"st-cw-chip-row"},va={class:"st-cw-toolbar-row",style:{"margin-top":"4px"}},ma={style:{display:"flex","align-items":"center",gap:"5px","font-size":"12px"}},ga={style:{display:"flex","align-items":"center",gap:"5px","font-size":"12px"}},ba={style:{display:"flex","align-items":"center",gap:"5px","font-size":"12px"},title:"\u9ED8\u8BA4\u5173\u95ED\u4EE5\u4FDD\u6301\u79BB\u7EBF\u6781\u901F\u4E0E\u6700\u5C0F\u5916\u90E8\u4F9D\u8D56\uFF1B\u82E5\u72B6\u6001\u680F\u4F9D\u8D56\u5916\u90E8 jQuery/Lodash/Vue/Tailwind CDN \u53EF\u6309\u9700\u5F00\u542F"},ha={class:"st-cw-card"},ya={class:"st-cw-viewport-bar"},wa=["onClick"],ka={class:"st-cw-toolbar-row"},xa=["value"],_a=["value"],Sa={key:0,class:"st-cw-badge st-cw-badge--accent"},Va=["sandbox","srcdoc"],Da={class:"st-cw-mock-panel",open:""},Ea={key:0,class:"st-cw-badge st-cw-badge--danger",style:{"margin-left":"6px"}},Ca={key:1,class:"st-cw-badge st-cw-badge--success",style:{"margin-left":"6px"}},$a={class:"st-cw-toolbar-row",style:{"margin-top":"8px","justify-content":"space-between"}},Pa={class:"st-cw-toolbar-row"},Aa={class:"st-cw-card-desc"},Oa={key:0,class:"st-cw-audit-list",style:{"margin-top":"8px"}},Ia={key:1,class:"st-cw-field",style:{"margin-top":"8px"}},Na={key:0,class:"st-cw-card-desc",style:{color:"var(--st-cw-danger)"}},Ta={key:2,class:"st-cw-mock-grid"},Ra={key:3,class:"st-cw-card-desc",style:{"margin-top":"8px"}},ja={class:"st-cw-mock-panel"},Ma={class:"st-cw-form-grid",style:{"margin-top":"8px"}},Ua={class:"st-cw-field"},Fa=["value"],Ba=["value"],Wa={class:"st-cw-field"},La=["value"],Ha=["value"],Ja={class:"st-cw-field st-cw-field--full"},za={key:0,class:"st-cw-field st-cw-field--full"},Ga={class:"st-cw-preview-item-body",style:{"max-height":"180px"}},Ka={class:"st-cw-card"},qa={class:"st-cw-toolbar-row",style:{"justify-content":"space-between"}},Za={class:"st-cw-toolbar-row"},Xa={key:0,class:"st-cw-audit-list"},Ya={class:"st-cw-toolbar-row"},Qa=["disabled"],en=Pe({__name:"SandboxPreviewPane",props:{store:{}},emits:["open-card-picker","open-diff","open-mvu","insert-to-chat","send-to-chat"],setup(e,{expose:r,emit:n}){const a=e,u=n,f=$(()=>a.store.config.promptPacks.find(i=>i.id===ut)??null),m=$(()=>a.store.config.promptPacks.find(i=>i.id===ct)??null),o=_(!0),b=_(!0),D=$({get:()=>!!a.store.mvuCdnPreference.value.allowSandboxCdn,set:i=>{a.store.updateMvuCdnPreference({allowSandboxCdn:i})}}),v=[{id:"auto",label:"\u81EA\u9002\u5E94",width:"auto",height:480},{id:"desktop",label:"\u684C\u9762 960\xD7640",width:960,height:640},{id:"tablet",label:"\u5E73\u677F 768\xD71024",width:768,height:1024},{id:"mobile",label:"\u624B\u673A 390\xD7844",width:390,height:844}],d=_("auto"),V=_(960),S=_(640),x=_(420),F=_(null),y=_(640);function k(i){d.value=i;const t=v.find(l=>l.id===i);t&&typeof t.width=="number"&&(V.value=t.width,S.value=t.height)}function h(i){const t=Number(i);Number.isFinite(t)&&(V.value=Math.max(240,Math.min(2400,Math.round(t))),d.value="custom")}function I(i){const t=Number(i);Number.isFinite(t)&&(S.value=Math.max(200,Math.min(2400,Math.round(t))),d.value="custom")}const g=$(()=>d.value==="auto"?"auto":Math.max(240,Math.min(2400,V.value||960))),E=$(()=>d.value==="auto"?Math.max(300,Math.min(1400,x.value+16)):Math.max(200,Math.min(2400,S.value||640))),B=$(()=>d.value==="custom"?"\u81EA\u5B9A\u4E49\u5C3A\u5BF8":v.find(i=>i.id===d.value)?.label??"\u81EA\u9002\u5E94"),Y=$(()=>{if(g.value==="auto")return 1;const i=Math.max(240,y.value-24);return g.value<=i?1:Math.max(.25,Math.min(1,i/g.value))}),Me=$(()=>{if(g.value==="auto")return{width:"100%",height:`${E.value}px`};const i=Y.value;return{width:`${Math.round(g.value*i)}px`,height:`${Math.round(E.value*i)}px`}}),Ue=$(()=>{if(g.value==="auto")return{width:"100%",height:`${E.value}px`,transform:"none"};const i=Y.value;return{width:`${g.value}px`,height:`${E.value}px`,transform:i<1?`scale(${i})`:"none"}}),we=_(le[0].id),K=_(le[0].content),Z=_(null),de=_("");function Fe(i){if(we.value=i,i==="__first_mes__"){const l=C.value?.virtualAsset??a.store.boundAsset.value;K.value=l?Se(l.card,"first_mes"):"";return}const t=le.find(l=>l.id===i);t&&(K.value=t.content)}const C=_(null),N=_(null),P=_({}),Q=_(!1),W=_("{}"),q=_(null),L=_([]),H=_([]),ee=_(""),ke=_(null),xe=_(Re());let ue=null,J=null,j=null,te=null;const ae=$(()=>{const i=C.value?.mvuState.activeTree;return i?Ee(i,P.value):[]}),Be=$(()=>C.value?ft(C.value.virtualAsset):[]),We=$(()=>{const i=new Set;for(const t of N.value?.undefinedVariableReads??[])i.add(t);for(const t of H.value)i.add(t);return[...i]}),ne=$(()=>(N.value?.diagnostics.length??0)+L.value.length+H.value.length);function Le(i=!1){const t=a.store.boundAsset.value;if(!t){C.value=null,N.value=null,ee.value="",ue=null;return}const l=new Set;for(const se of a.store.stagingDiffItems.value)(se.op.kind==="card_script_update"||se.op.kind==="card_script_delete")&&a.store.isCardScriptUnlocked(t.avatar,se.op.id)&&l.add(se.op.id);const O=vt(t,{overlayStagedDiff:o.value,stagedDiffItems:a.store.stagingDiffItems.value,overlayUnsavedDraft:b.value,unsavedDraft:a.store.assetEditorDraft,unlockedScriptIds:l});C.value=O,(ue!==t.avatar||i)&&(ue=t.avatar,P.value=Te(O.mvuState),W.value=JSON.stringify(P.value,null,2))}function z(i={}){if(a.store.isGenerating.value)return;Le(!1);const t=C.value;if(!t)return;const l=wt({virtualAsset:t.virtualAsset,mvuState:t.mvuState,sampleMessage:K.value,mockStatData:P.value,worldbookPreviewUid:Z.value,overlayWarnings:t.overlayWarnings});if(N.value=l,i.reloadIframe!==!1){L.value=[],H.value=[];const O=Re();xe.value=O,j?.setSessionToken(O),ee.value=At({segments:l.segments,initialVariables:{stat_data:M(P.value)},sessionToken:O,allowExternalCdn:D.value,cdnHost:a.store.mvuCdnPreference.value.cdnHost})}}function ce(i=180){a.store.isGenerating.value||(J!==null&&clearTimeout(J),J=setTimeout(()=>{J=null,z({reloadIframe:!0})},i))}function He(i,t){P.value={...P.value,[i]:t},W.value=JSON.stringify(P.value,null,2),j?.syncVariablesToSandbox(P.value),(N.value?.mode!=="frontend"||Z.value!==null)&&ce(140)}function Je(){const i=C.value;if(!i)return;const t=i.mvuState.activeTree?re(i.mvuState.activeTree):Te(i.mvuState);P.value=M(t&&typeof t=="object"?t:{}),W.value=JSON.stringify(P.value,null,2),q.value=null,j?.syncVariablesToSandbox(P.value),z({reloadIframe:!0})}function ze(){q.value=null;try{const i=JSON.parse(W.value);if(!i||typeof i!="object"||Array.isArray(i)){q.value="Mock \u53D8\u91CF JSON \u6839\u8282\u70B9\u5FC5\u987B\u662F\u666E\u901A\u5BF9\u8C61 { ... }\u3002";return}P.value=i,j?.syncVariablesToSandbox(P.value),z({reloadIframe:!0})}catch(i){q.value=`JSON \u89E3\u6790\u5931\u8D25\uFF1A${i instanceof Error?i.message:String(i)}`}}function _e(i){const t=kt({viewportLabel:B.value,viewportWidth:g.value,viewportHeight:E.value,overlaidDiffCount:C.value?.overlaidDiffCount??0,overlaidDraftCount:C.value?.overlaidDraftCount??0,diagnostics:N.value?.diagnostics??[],runtimeErrors:L.value,undefinedPaths:We.value,userNote:de.value});u(i?"send-to-chat":"insert-to-chat",t)}return lt(()=>{j=new Ot(()=>ke.value?.contentWindow??null,xe.value,{onVarsUpdate(i){P.value=M(i),W.value=JSON.stringify(P.value,null,2),z({reloadIframe:!1})},onRuntimeError(i){L.value.includes(i)||(L.value=[...L.value,i].slice(0,20))},onUndefinedVarRead(i){H.value.includes(i)||(H.value=[...H.value,i].slice(0,30))},onResize(i){Number.isFinite(i)&&i>40&&(x.value=Math.round(i))}}),F.value&&(y.value=F.value.clientWidth||640,typeof ResizeObserver<"u"&&(te=new ResizeObserver(i=>{for(const t of i)t.contentRect.width>0&&(y.value=t.contentRect.width)}),te.observe(F.value))),z({reloadIframe:!0})}),dt(()=>{J!==null&&(clearTimeout(J),J=null),j?.dispose(),j=null,te?.disconnect(),te=null,ee.value=""}),Ae(()=>[a.store.boundAsset.value?.avatar,a.store.boundAsset.value?.cardFingerprint,a.store.boundAsset.value?.worldbookFingerprint,o.value,b.value,D.value,a.store.stagingDiffItems.value.map(i=>`${i.id}:${i.selected}:${i.status}:${i.updatedAt}`).join("|"),a.store.assetEditorDraft.mvuSchemaDraft.draftCode,a.store.assetEditorDraft.rxDraftForm.replaceString,a.store.assetEditorDraft.rxDraftForm.findRegex,a.store.assetEditorDraft.rxDraftForm.disabled,a.store.assetEditorDraft.wbDraftForm.content,a.store.assetEditorDraft.scriptDraftForm.content,Z.value,a.store.isGenerating.value],([,,,,,,,,,,,,,,i])=>{i||ce(180)}),Ae(K,()=>{a.store.isGenerating.value||ce(220)}),r({rebuildPreviewScene:z,getBridgeController:()=>j}),(i,t)=>(c(),p("section",na,[e.store.boundAsset.value?(c(),p("div",ra,[s("div",oa,[s("div",ia,[s("div",la,[t[21]||(t[21]=s("strong",null,"\u{1F441}\uFE0F \u72B6\u6001\u680F\u4E0E\u5FAE\u754C\u9762\u9694\u79BB\u6C99\u76D2",-1)),t[22]||(t[22]=s("span",{class:"st-cw-badge st-cw-badge--success",title:"\u4E25\u7981\u5F00\u542F allow-same-origin\uFF0C\u9884\u89C8\u811A\u672C\u65E0\u6CD5\u89E6\u78B0\u5BBF\u4E3B\u9152\u9986\u4E0A\u4E0B\u6587"},' sandbox="allow-scripts" ',-1)),C.value&&C.value.overlaidDiffCount>0?(c(),p("span",da," \u5DF2\u53E0\u52A0 "+w(C.value.overlaidDiffCount)+" \u9879\u5F85\u5BA1 Diff ",1)):A("",!0),C.value&&C.value.overlaidDraftCount>0?(c(),p("span",ua," \u5DF2\u53E0\u52A0 "+w(C.value.overlaidDraftCount)+" \u9879\u672A\u4FDD\u5B58\u8349\u7A3F ",1)):A("",!0)]),s("div",ca,[s("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[1]||(t[1]=l=>u("open-mvu"))}," \u{1F9EC} MVU \u5DE5\u574A "),s("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[2]||(t[2]=l=>u("open-diff"))}," \u2696\uFE0F Diff ("+w(e.store.pendingDiffCount.value)+") ",1),s("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",disabled:e.store.isGenerating.value,onClick:t[3]||(t[3]=l=>z({reloadIframe:!0}))}," \u21BB \u5237\u65B0\u9884\u89C8 ",8,fa)])]),s("div",pa,[f.value?(c(),p("button",{key:0,type:"button",class:X(["st-cw-pack-chip",{"st-cw-pack-chip--on":f.value.enabled}]),onClick:t[4]||(t[4]=l=>e.store.togglePackEnabled(f.value.id))},[s("span",null,w(f.value.enabled?"\u2713":"\u25CB"),1),s("span",null,"\u63D2\u69FD\uFF1A"+w(f.value.name),1)],2)):A("",!0),m.value?(c(),p("button",{key:1,type:"button",class:X(["st-cw-pack-chip",{"st-cw-pack-chip--on":m.value.enabled}]),onClick:t[5]||(t[5]=l=>e.store.togglePackEnabled(m.value.id))},[s("span",null,w(m.value.enabled?"\u2713":"\u25CB"),1),s("span",null,"\u63D2\u69FD\uFF1A"+w(m.value.name),1)],2)):A("",!0)]),s("div",va,[s("label",ma,[G(s("input",{"onUpdate:modelValue":t[6]||(t[6]=l=>o.value=l),type:"checkbox",class:"st-cw-checkbox"},null,512),[[ve,o.value]]),t[23]||(t[23]=U(" \u53E0\u52A0\u5DF2\u52FE\u9009\u5F85\u5BA1 Diff\uFF08\u96F6\u843D\u76D8\u5373\u65F6\u9884\u89C8\uFF09 ",-1))]),s("label",ga,[G(s("input",{"onUpdate:modelValue":t[7]||(t[7]=l=>b.value=l),type:"checkbox",class:"st-cw-checkbox"},null,512),[[ve,b.value]]),t[24]||(t[24]=U(" \u53E0\u52A0\u5F53\u524D\u672A\u4FDD\u5B58\u8349\u7A3F ",-1))]),s("label",ba,[G(s("input",{"onUpdate:modelValue":t[8]||(t[8]=l=>D.value=l),type:"checkbox",class:"st-cw-checkbox"},null,512),[[ve,D.value]]),t[25]||(t[25]=U(" \u5141\u8BB8\u6C99\u76D2\u52A0\u8F7D\u5916\u90E8 CDN \u5E93 ",-1))])])]),s("div",ha,[s("div",ya,[(c(),p(T,null,R(v,l=>s("button",{key:l.id,type:"button",class:X(["st-cw-btn st-cw-btn--sm",{"st-cw-btn--primary":d.value===l.id}]),onClick:O=>k(l.id)},w(l.label),11,wa)),64)),s("div",ka,[t[26]||(t[26]=s("span",{class:"st-cw-card-desc"},"\u81EA\u5B9A\u4E49 px:",-1)),s("input",{type:"number",class:"st-cw-input st-cw-viewport-px","aria-label":"\u81EA\u5B9A\u4E49\u89C6\u53E3\u5BBD\u5EA6",min:"240",max:"2400",value:V.value,onInput:t[9]||(t[9]=l=>h(l.target.value))},null,40,xa),t[27]||(t[27]=s("span",null,"\xD7",-1)),s("input",{type:"number",class:"st-cw-input st-cw-viewport-px","aria-label":"\u81EA\u5B9A\u4E49\u89C6\u53E3\u9AD8\u5EA6",min:"200",max:"2400",value:S.value,onInput:t[10]||(t[10]=l=>I(l.target.value))},null,40,_a),Y.value<1?(c(),p("span",Sa," \u7F29\u653E "+w(Math.round(Y.value*100))+"% ",1)):A("",!0)])])]),s("div",{ref_key:"stageRef",ref:F,class:"st-cw-viewport-stage"},[s("div",{class:"st-cw-viewport-scaler",style:me(Me.value)},[s("div",{class:"st-cw-viewport-frame",style:me(Ue.value)},[s("iframe",{ref_key:"iframeRef",ref:ke,class:"st-cw-sandbox-iframe",style:me({height:`${E.value}px`}),sandbox:Oe(xt),srcdoc:ee.value,title:"\u72B6\u6001\u680F\u4E0E\u5FAE\u754C\u9762\u9694\u79BB\u6C99\u76D2\u9884\u89C8"},null,12,Va)],4)],4)],512),s("details",Da,[s("summary",null,[s("span",null,[t[28]||(t[28]=U(" \u{1F39B}\uFE0F Mock \u53D8\u91CF\u63A7\u5236\u53F0 ",-1)),ae.value.length>0?(c(),p("span",Ea," Zod \u6821\u9A8C\u5F02\u5E38 "+w(ae.value.length),1)):C.value?.mvuState.activeTree?(c(),p("span",Ca," Schema \u6821\u9A8C\u901A\u8FC7 ")):A("",!0)]),t[29]||(t[29]=s("span",{class:"st-cw-card-desc"},"\u53CC\u5411\u8054\u52A8\u6C99\u76D2",-1))]),s("div",$a,[s("div",Pa,[s("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:Je}," \u91CD\u7F6E\u4E3A Schema \u9ED8\u8BA4\u503C "),s("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--ghost",onClick:t[11]||(t[11]=l=>Q.value=!Q.value)},w(Q.value?"\u6536\u8D77 JSON \u89C6\u56FE":"JSON \u7F16\u8F91"),1)]),s("span",Aa," \u6A21\u5F0F\uFF1A"+w(N.value?.mode==="frontend"?"\u524D\u7AEF\u754C\u9762\u5757":N.value?.mode==="mixed"?"\u6DF7\u5408\u6E32\u67D3":"\u5185\u8054\u6587\u672C/\u5B8F")+" \xB7 \u5DF2\u5E94\u7528 "+w(N.value?.appliedRegexCount??0)+" \u6761\u663E\u793A\u6B63\u5219 ",1)]),ae.value.length>0?(c(),p("div",Oa,[(c(!0),p(T,null,R(ae.value,(l,O)=>(c(),p("div",{key:O,class:"st-cw-audit-item st-cw-audit-item--error"},[s("code",null,w(l.path),1),U("\uFF1A"+w(l.message),1)]))),128))])):A("",!0),Q.value?(c(),p("div",Ia,[G(s("textarea",{"onUpdate:modelValue":t[12]||(t[12]=l=>W.value=l),class:"st-cw-textarea st-cw-code-textarea",rows:"6"},null,512),[[ie,W.value]]),q.value?(c(),p("div",Na,w(q.value),1)):A("",!0),s("div",{class:"st-cw-toolbar-row"},[s("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",onClick:ze}," \u5E94\u7528 Mock JSON ")])])):C.value?.mvuState.activeTree?.children?.length?(c(),p("div",Ta,[(c(!0),p(T,null,R(C.value.mvuState.activeTree.children,l=>(c(),oe(aa,{key:l.id,node:l,"model-value":P.value[l.key],"onUpdate:modelValue":O=>He(l.key,O)},null,8,["node","model-value","onUpdate:modelValue"]))),128))])):(c(),p("p",Ra," \u5F53\u524D\u672A\u68C0\u6D4B\u5230 Schema \u6216 [InitVar] \u53D8\u91CF\u6811\uFF0C\u53EF\u70B9\u51FB\u300CJSON \u7F16\u8F91\u300D\u624B\u52A8\u8F93\u5165\u6D4B\u8BD5\u53D8\u91CF\uFF0C\u6216\u524D\u5F80\u300CMVU \u5DE5\u574A\u300D\u751F\u6210\u811A\u624B\u67B6\u3002 "))]),s("details",ja,[t[36]||(t[36]=s("summary",null,[s("span",null,"\u{1F4DD} \u793A\u4F8B\u6D88\u606F\u4E0E\u4E16\u754C\u4E66 EJS \u6761\u4EF6\u9884\u89C8"),s("span",{class:"st-cw-card-desc"},"\u5C55\u5F00\u53EF\u81EA\u7531\u7F16\u8F91\u6D4B\u8BD5\u6587\u672C")],-1)),s("div",Ma,[s("div",Ua,[t[31]||(t[31]=s("label",null,"\u793A\u4F8B\u6D88\u606F\u6A21\u677F",-1)),s("select",{class:"st-cw-select",value:we.value,onChange:t[13]||(t[13]=l=>Fe(l.target.value))},[(c(!0),p(T,null,R(Oe(le),l=>(c(),p("option",{key:l.id,value:l.id},w(l.label),9,Ba))),128)),t[30]||(t[30]=s("option",{value:"__first_mes__"},"\u5F53\u524D\u89D2\u8272\u4E3B\u5F00\u573A\u767D (first_mes)",-1))],40,Fa)]),s("div",Wa,[t[33]||(t[33]=s("label",null,"\u4E16\u754C\u4E66\u6761\u76EE EJS \u5C55\u5F00\u9884\u89C8\uFF08\u9009\u586B\uFF09",-1)),s("select",{class:"st-cw-select",value:Z.value??"",onChange:t[14]||(t[14]=l=>Z.value=l.target.value===""?null:Number(l.target.value))},[t[32]||(t[32]=s("option",{value:""},"-- \u4E0D\u9884\u89C8\u4E16\u754C\u4E66\u6761\u76EE --",-1)),(c(!0),p(T,null,R(Be.value,l=>(c(),p("option",{key:l.uid,value:l.uid}," #"+w(l.uid)+" "+w(l.comment||"\u672A\u547D\u540D\u6761\u76EE"),9,Ha))),128))],40,La)]),s("div",Ja,[t[34]||(t[34]=s("label",null,"\u6D4B\u8BD5\u6D88\u606F\u6B63\u6587\uFF08\u652F\u6301 <StatusPlaceHolderImpl/>\u3001<forum> \u4E0E\u81EA\u5B9A\u4E49\u6807\u7B7E\uFF09",-1)),G(s("textarea",{"onUpdate:modelValue":t[15]||(t[15]=l=>K.value=l),class:"st-cw-textarea st-cw-code-textarea",rows:"5"},null,512),[[ie,K.value]])]),N.value?.ejsEntryOutput!==void 0?(c(),p("div",za,[t[35]||(t[35]=s("label",null,"\u4E16\u754C\u4E66\u6761\u76EE\u8F7B\u91CF EJS \u5C55\u5F00\u7ED3\u679C",-1)),s("pre",Ga,w(N.value.ejsEntryOutput),1)])):A("",!0)])]),s("div",Ka,[s("div",qa,[s("div",Za,[t[37]||(t[37]=s("strong",null,"\u{1F50D} \u9884\u89C8\u8BCA\u65AD\u4E0E\u4E00\u952E\u53CD\u9988 AI",-1)),s("span",{class:X(["st-cw-badge",ne.value>0?"st-cw-badge--danger":"st-cw-badge--success"])},w(ne.value>0?`${ne.value} \u9879\u8BCA\u65AD`:"\u8FD0\u884C\u6B63\u5E38"),3)])]),ne.value>0?(c(),p("div",Xa,[(c(!0),p(T,null,R(L.value,(l,O)=>(c(),p("div",{key:`rt_${O}`,class:"st-cw-audit-item st-cw-audit-item--error"},[t[38]||(t[38]=s("strong",null,"[\u6C99\u76D2\u811A\u672C\u5F02\u5E38]",-1)),U(" "+w(l),1)]))),128)),(c(!0),p(T,null,R(N.value?.diagnostics??[],l=>(c(),p("div",{key:l.id,class:X(["st-cw-audit-item",l.severity==="error"?"st-cw-audit-item--error":"st-cw-audit-item--warn"])},[s("strong",null,"["+w(l.label)+"]",1),U(" "+w(l.message),1)],2))),128)),(c(!0),p(T,null,R(H.value,l=>(c(),p("div",{key:`u_${l}`,class:"st-cw-audit-item st-cw-audit-item--warn"},[t[39]||(t[39]=s("strong",null,"[\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6]",-1)),t[40]||(t[40]=U(" \u6C99\u76D2\u4EE3\u7801\u5C1D\u8BD5\u8BFB\u53D6 ",-1)),s("code",null,w(l),1)]))),128))])):A("",!0),s("div",Ya,[G(s("input",{"onUpdate:modelValue":t[16]||(t[16]=l=>de.value=l),type:"text",class:"st-cw-input",style:{flex:"1 1 auto"},placeholder:"\u8865\u5145\u6837\u5F0F/\u5E03\u5C40\u5FAE\u8C03\u8981\u6C42\uFF08\u9009\u586B\uFF0C\u4F8B\u5982\uFF1A\u628A\u597D\u611F\u5EA6\u8FDB\u5EA6\u6761\u6539\u6210\u5706\u89D2\u6E10\u53D8\uFF09"},null,512),[[ie,de.value]]),s("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[17]||(t[17]=l=>_e(!1))}," \u586B\u5165\u5BF9\u8BDD\u5FAE\u8C03 "),s("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",disabled:e.store.isGenerating.value||!!e.store.boundAssetBlockReason.value,onClick:t[18]||(t[18]=l=>_e(!0))}," \u5E26\u9884\u89C8\u95EE\u9898\u76F4\u63A5\u53D1\u7ED9 AI ",8,Qa)])])])):(c(),p("div",sa,[t[19]||(t[19]=s("h3",null,"\u672A\u7ED1\u5B9A\u89D2\u8272\u5361",-1)),t[20]||(t[20]=s("p",null,"\u7ED1\u5B9A\u4E00\u5F20\u89D2\u8272\u5361\u540E\uFF0C\u5373\u53EF\u5728\u5F3A\u9694\u79BB\u6C99\u76D2\u4E2D\u5B9E\u65F6\u9884\u89C8\u72B6\u6001\u680F\u3001\u5FAE\u754C\u9762\u4E0E\u5F85\u5BA1 Staging Diff \u6548\u679C\u3002",-1)),s("button",{type:"button",class:"st-cw-btn st-cw-btn--primary",onClick:t[0]||(t[0]=l=>u("open-card-picker"))}," \u9009\u62E9\u6216\u65B0\u5EFA\u89D2\u8272\u5361 ")]))]))}});export{en as default};
