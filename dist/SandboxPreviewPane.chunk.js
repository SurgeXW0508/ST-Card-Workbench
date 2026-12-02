import{C as _e,E as Se,R as fe,V as Ve,X as De,Y as re,a as M,Z as He,_ as ze,$ as Ge,a0 as Ke,I as qe,J as Ee,z as Ze,a1 as Xe,K as Ye,A as Qe,Q as pe,B as et,a2 as Ce,a3 as tt,G as at,a4 as nt,d as Pe,a5 as st,b as u,e as c,f as n,t as w,g as A,F as R,r as T,q as oe,i as G,v as ie,a6 as rt,x as _,y as P,o as ot,a7 as it,w as Ie,n as X,k as ve,h as U,a8 as me,u as Ae,a9 as lt,aa as dt,D as ut}from"./workbenchMount.chunk.js";import{e as Oe,g as ct}from"./mvuPathAuditor.chunk.js";const le=[{id:"status_placeholder",label:"\u6807\u51C6\u6B63\u6587 + \u72B6\u6001\u680F\u5360\u4F4D\u7B26",content:["\u591C\u8272\u5FAE\u51C9\uFF0C\u7A97\u5916\u7EC6\u96E8\u8F7B\u6572\u7740\u73BB\u7483\u3002\u5979\u653E\u4E0B\u624B\u4E2D\u7684\u8336\u676F\uFF0C\u62AC\u773C\u671B\u5411\u4F60\uFF0C\u5507\u89D2\u6D6E\u8D77\u4E00\u4E1D\u82E5\u6709\u4F3C\u65E0\u7684\u7B11\u610F\u3002","","<StatusPlaceHolderImpl/>"].join(`
`)},{id:"update_and_status",label:"\u542B <UpdateVariable> + \u72B6\u6001\u680F",content:["\u300C\u539F\u6765\u4F60\u8FD8\u8BB0\u5F97\u8FD9\u4EF6\u4E8B\u5440\u3002\u300D\u5979\u8F7B\u8F7B\u62E8\u5F00\u989D\u524D\u788E\u53D1\uFF0C\u795E\u60C5\u660E\u663E\u67D4\u548C\u4E86\u4E0B\u6765\u3002","","<UpdateVariable>","<Analysis>","\u5BF9\u8BDD\u6C1B\u56F4\u878D\u6D3D\uFF0C\u597D\u611F\u5EA6\u5C0F\u5E45\u63D0\u5347\u3002","</Analysis>","_.add('\u89D2\u8272.\u597D\u611F\u5EA6', 3);","_.set('\u89D2\u8272.\u5FC3\u60C5', '\u5F00\u5FC3');","</UpdateVariable>","<StatusPlaceHolderImpl/>"].join(`
`)},{id:"forum_micro_ui",label:"\u5FAE\u754C\u9762\u793A\u4F8B (<forum>)",content:["\u5979\u628A\u624B\u673A\u9012\u7ED9\u4F60\uFF0C\u5C4F\u5E55\u4E0A\u6B63\u663E\u793A\u7740\u6821\u56ED\u533F\u540D\u8BBA\u575B\u521A\u5237\u65B0\u51FA\u6765\u7684\u70ED\u5E16\u3002","","<forum>","title: \u3010\u70ED\u8BAE\u3011\u4ECA\u665A\u56FE\u4E66\u9986\u4E09\u697C\u662F\u4E0D\u662F\u53C8\u505C\u7535\u4E86\uFF1F","author: \u533F\u540D\u540C\u5B66A | replies: 12","content: \u521A\u8DEF\u8FC7\u770B\u5230\u6709\u4EBA\u63D0\u7740\u94F6\u706F\u8D70\u8FC7\u53BB\uFF0C\u6C14\u6C1B\u76F4\u63A5\u62C9\u6EE1\u2026\u2026","</forum>"].join(`
`)}];function ft(e,l={}){let s=M(e.card),a=e.worldbook?M(e.worldbook):null;const p=[];let v=0,b=0;if(l.overlayStagedDiff&&Array.isArray(l.stagedDiffItems)){const f=l.stagedDiffItems.filter(d=>d.selected&&d.status!=="applied");if(f.length>0)for(const d of f){const V=He(d,s,a,e.primaryWorldbookName,e.avatar,l.unlockedScriptIds);if(V){p.push(`\u5F85\u5BA1\u63D0\u6848\u300C${d.summary}\u300D\u5DF2\u8DF3\u8FC7\u9884\u89C8\u53E0\u52A0\uFF1A${V.reason}`);continue}const S=ze(e.avatar,[d],s,a);S.ok?(s=S.nextCard,a=S.nextWorldbook,v++):p.push(`\u5F85\u5BA1\u63D0\u6848\u300C${d.summary}\u300D\u65E0\u6CD5\u53E0\u52A0\u5230\u9884\u89C8\uFF1A${S.error}`)}}const o=l.overlayUnsavedDraft?l.unsavedDraft:null;if(o){if(s.data||(s.data={}),s.data.extensions||(s.data.extensions={}),o.cardDraft&&o.cardBaseline&&(o.cardDraft.first_mes!==o.cardBaseline.first_mes&&(s.first_mes=o.cardDraft.first_mes,s.data.first_mes=o.cardDraft.first_mes,b++),o.cardDraft.description!==o.cardBaseline.description&&(s.description=o.cardDraft.description,s.data.description=o.cardDraft.description,b++)),o.editingWbUid!==null&&o.editingWbUid!==void 0&&o.wbDraftForm){const f=(o.wbOwnerName??"").trim(),d=(e.primaryWorldbookName??"").trim(),V=!!(f&&f!==d);if(o.editingWbUid==="new"){if(V)p.push(`\u672A\u4FDD\u5B58\u4E16\u754C\u4E66\u65B0\u5EFA\u8349\u7A3F\u5F52\u5C5E\u300C${f}\u300D\uFF0C\u4E0E\u5F53\u524D\u4E3B\u4E16\u754C\u4E66\u300C${d||"\u672A\u7ED1\u5B9A"}\u300D\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u8DF3\u8FC7\u8DE8\u4E16\u754C\u4E66\u9884\u89C8\u53E0\u52A0\u3002`);else if(a){const S=Ge(a),x=o.wbDraftForm;a.entries[String(S)]=Ke(S,{comment:x.comment,content:x.content,constant:x.constant,disable:x.disable,key:Ee(x.keyText),keysecondary:Ee(x.keysecondaryText),selective:x.selective,selectiveLogic:x.selectiveLogic,position:x.position,depth:x.depth,role:x.role,order:x.order,delayUntilRecursion:qe(x.delayUntilRecursionText)}),b++}}else if(typeof o.editingWbUid=="number"&&o.wbBaselineEntry&&o.wbInitialForm){const S=Ze(o.wbBaselineEntry,o.wbInitialForm,o.wbDraftForm,f||d);if(S){if(V)p.push(`\u672A\u4FDD\u5B58\u4E16\u754C\u4E66\u6761\u76EE\u8349\u7A3F (uid=${o.editingWbUid}) \u5F52\u5C5E\u300C${f}\u300D\uFF0C\u4E0E\u5F53\u524D\u4E3B\u4E16\u754C\u4E66\u300C${d||"\u672A\u7ED1\u5B9A"}\u300D\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u8DF3\u8FC7\u8DE8\u4E16\u754C\u4E66\u9884\u89C8\u53E0\u52A0\u3002`);else if(a){const x=Ve(a,S.uid);x&&(a.entries[x]={...a.entries[x],...M(S.fields)},b++)}}}}if(o.editingRegexId!==null&&o.editingRegexId!==void 0&&o.rxDraftForm){const f=[...Se(s)];if(o.editingRegexId==="new"){const d=o.rxDraftForm;d.findRegex.trim()&&(f.push(Xe({id:Ye("rx_preview"),scriptName:d.scriptName||"\u672A\u4FDD\u5B58\u6B63\u5219\u8349\u7A3F",findRegex:d.findRegex,replaceString:d.replaceString,trimStrings:d.trimStringsText.split(`
`).map(V=>V.trim()).filter(Boolean),placement:d.placement.length>0?[...d.placement]:[fe.AI_OUTPUT],disabled:d.disabled,markdownOnly:d.markdownOnly,promptOnly:d.promptOnly,runOnEdit:d.runOnEdit,substituteRegex:d.substituteRegex})),s.data.extensions.regex_scripts=f,b++)}else if(o.rxBaselineEntry&&o.rxInitialForm){const d=Qe(o.rxBaselineEntry,o.rxInitialForm,o.rxDraftForm);if(d){const V=f.findIndex(S=>S.id===d.id);V>=0&&(f[V]={...f[V],...M(d.patch)},s.data.extensions.regex_scripts=f,b++)}}}if(o.editingScriptId!==null&&o.editingScriptId!==void 0&&o.scriptDraftForm&&o.scriptInitialForm){if(o.editingScriptId==="new"&&o.scriptDraftForm.content.trim()){const f=pe(s);f.rawTree.push({type:"script",id:"preview_draft_script",name:o.scriptDraftForm.name||"\u672A\u4FDD\u5B58\u811A\u672C\u8349\u7A3F",enabled:o.scriptDraftForm.enabled,info:o.scriptDraftForm.info,content:o.scriptDraftForm.content}),s.data.extensions.tavern_helper={...f.topExtras,scripts:f.rawTree,variables:f.variables},b++}else if(typeof o.editingScriptId=="string"&&o.scriptBaselineEntry){const f=et(o.scriptBaselineEntry,o.scriptInitialForm,o.scriptDraftForm);if(f){const d=pe(s);Ce(d.rawTree,f.id,f.patch),s.data.extensions.tavern_helper={...d.topExtras,scripts:d.rawTree,variables:d.variables},b++}}}if(o.mvuSchemaDraft&&o.mvuSchemaDraft.ownerScriptId&&o.mvuSchemaDraft.draftCode!==o.mvuSchemaDraft.initialCode){const f=pe(s);Ce(f.rawTree,o.mvuSchemaDraft.ownerScriptId,{content:o.mvuSchemaDraft.draftCode})&&(s.data.extensions.tavern_helper={...f.topExtras,scripts:f.rawTree,variables:f.variables},b++)}}const y={...e,card:s,worldbook:a},D=tt(y);return{virtualAsset:y,overlaidDiffCount:v,overlaidDraftCount:b,overlayWarnings:p,mvuState:D}}function pt(e){return/html>|<head\b|<body\b/i.test(e)}function vt(e){return e.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}function mt(e,l){const s=at(l.findRegex);if(!s)return{ok:!1,error:`\u6B63\u5219\u8BED\u6CD5\u65E0\u6548: ${l.findRegex}`};try{const a=Array.isArray(l.trimStrings)?l.trimStrings.filter(Boolean):[];return{ok:!0,output:e.replace(s,(...v)=>{let o=String(v[0]??"");for(const D of a)o=o.split(D).join("");let y=(l.replaceString??"").replace(/\{\{match\}\}/gi,o);return y=y.replace(/\$(\d+|&)/g,(D,f)=>{if(f==="&")return o;const d=Number.parseInt(f,10);return Number.isInteger(d)&&d>=1&&d<v.length-2?v[d]===void 0?"":String(v[d]):D}),y})}}catch(a){return{ok:!1,error:`\u6B63\u5219\u8FD0\u884C\u5F02\u5E38: ${a instanceof Error?a.message:String(a)}`}}}function gt(e,l){return e==null?"":typeof e=="string"||typeof e=="number"||typeof e=="boolean"?String(e):l?JSON.stringify(e,null,2):JSON.stringify(e)}function $e(e,l,s,a,p){let v=e.replace(/\{\{char\}\}/gi,l).replace(/\{\{user\}\}/gi,s);const b=/\{\{\s*(get_message_variable|format_message_variable|getvar)\s*::\s*([^}]+?)\s*\}\}/gi;return v=v.replace(b,(o,y,D)=>{const f=D.trim(),d=ct(a,f);return d.found?gt(d.value,y.toLowerCase()==="format_message_variable"):(p.add(f),`[\u672A\u5B9A\u4E49:${f}]`)}),v}function bt(e){const l=e.trim();if(!l)return[{kind:"inline_html",html:'<p style="opacity:0.6;">\uFF08\u6E32\u67D3\u8F93\u51FA\u4E3A\u7A7A\uFF09</p>'}];if(/^<!doctype\s+html/i.test(l)||/^<html\b/i.test(l))return[{kind:"frontend_block",html:l,index:0}];const s=[],a=/```(?:html|htm)\s*\r?\n([\s\S]*?)```/gi;let p=0,v,b=0;for(;(v=a.exec(e))!==null;){const y=v[1];if(!pt(y))continue;const D=e.slice(p,v.index);D.trim()&&s.push({kind:"inline_html",html:ge(D)}),s.push({kind:"frontend_block",html:y.trim(),index:b++}),p=a.lastIndex}const o=e.slice(p);return o.trim()&&s.push({kind:"inline_html",html:ge(o)}),s.length>0?s:[{kind:"inline_html",html:ge(e)}]}function ge(e){return/<(?:div|table|section|article|style|svg|details|span|p|b|i|strong|em|br|hr|ul|ol|li|h[1-6])\b/i.test(e)?e:e.trim().split(/\n{2,}/).map(s=>`<p>${vt(s).replace(/\n/g,"<br/>")}</p>`).join(`
`)}function ht(e){const l=[],s=new Set;let a=0;for(const h of e.overlayWarnings??[])l.push({id:`diag_${++a}`,source:"overlay",severity:"warning",label:"\u6682\u5B58\u53E0\u52A0\u63D0\u793A",message:h});const p=_e(e.virtualAsset.card,"name")||e.virtualAsset.avatar||"Alice",v=e.userName?.trim()||"User",b={stat_data:e.mockStatData,display_data:e.mockStatData,delta_data:{}},o=Se(e.virtualAsset.card);let y=e.sampleMessage,D=0;for(const h of o){if(h.disabled||!(Array.isArray(h.placement)?h.placement:[fe.AI_OUTPUT]).includes(fe.AI_OUTPUT)||h.promptOnly&&!h.markdownOnly)continue;const g=mt(y,h);g.ok?(y=g.output,D++):l.push({id:`diag_${++a}`,source:"regex",severity:"error",label:`\u5C40\u90E8\u6B63\u5219\u300C${h.scriptName||h.id}\u300D`,message:g.error})}if(y=$e(y,p,v,b,s),y.includes("<%")){const h=Oe(y,b);y=h.output;for(const k of h.errors)l.push({id:`diag_${++a}`,source:"ejs",severity:"error",label:"\u793A\u4F8B\u6B63\u6587 EJS",message:k});for(const k of h.undefinedReads)s.add(k)}let f;if(typeof e.worldbookPreviewUid=="number"&&e.virtualAsset.worldbook){const h=Ve(e.virtualAsset.worldbook,e.worldbookPreviewUid);if(h){const k=e.virtualAsset.worldbook.entries[h],g=$e(k.content??"",p,v,b,s),$=Oe(g,b);f=$.output;for(const m of $.errors)l.push({id:`diag_${++a}`,source:"ejs",severity:"error",label:`\u4E16\u754C\u4E66\u6761\u76EE uid=${k.uid} EJS`,message:m});for(const m of $.undefinedReads)s.add(m)}}for(const h of s)l.push({id:`diag_${++a}`,source:"variable",severity:"warning",label:"\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6",message:`\u5F15\u7528\u4E86\u672A\u5B9A\u4E49\u7684\u53D8\u91CF\u8DEF\u5F84 \`${h}\``});const d=e.mvuState.activeTree?De(e.mvuState.activeTree,e.mockStatData):[];for(const h of d)l.push({id:`diag_${++a}`,source:"zod",severity:"warning",label:`Schema \u6821\u9A8C (${h.path})`,message:h.message});const V=bt(y),S=V.some(h=>h.kind==="frontend_block"),x=V.some(h=>h.kind==="inline_html");return{processedText:y,segments:V,mode:S&&x?"mixed":S?"frontend":"inline",appliedRegexCount:D,diagnostics:l,undefinedVariableReads:Array.from(s),validationIssues:d,ejsEntryOutput:f}}function Ne(e){if(e.activeTree){const l=re(e.activeTree);if(l&&typeof l=="object"&&!Array.isArray(l))return l}return e.initVar.found&&Object.keys(e.initVar.data).length>0?M(e.initVar.data):{}}function wt(e){const l=["\u6211\u5728\u9694\u79BB\u6C99\u76D2\u9884\u89C8\u72B6\u6001\u680F/\u5FAE\u754C\u9762\u65F6\u9047\u5230\u4E86\u4EE5\u4E0B\u95EE\u9898\uFF0C\u8BF7\u5E2E\u6211\u5B9A\u4F4D\u5E76\u7ED9\u51FA\u4FEE\u590D\u540E\u7684 `<cw_patch>` \u63D0\u6848\uFF1A",`- \u9884\u89C8\u89C6\u53E3\uFF1A${e.viewportLabel} (${e.viewportWidth==="auto"?"\u81EA\u9002\u5E94\u5BBD":`${e.viewportWidth}px`} \xD7 ${e.viewportHeight}px)`,`- \u9884\u89C8\u53E0\u52A0\u6001\uFF1A\u5F85\u5BA1 Diff ${e.overlaidDiffCount} \u9879\uFF0C\u672A\u4FDD\u5B58\u8349\u7A3F ${e.overlaidDraftCount} \u9879`];if(e.runtimeErrors.length>0){l.push("- \u6C99\u76D2\u8FD0\u884C\u65F6\u62A5\u9519\uFF1A");for(const a of e.runtimeErrors.slice(0,8))l.push(`  * ${a}`)}const s=e.diagnostics.filter(a=>a.source!=="variable");if(s.length>0){l.push("- \u5408\u6210/\u6821\u9A8C\u8BCA\u65AD\uFF1A");for(const a of s.slice(0,10))l.push(`  * [${a.label}] ${a.message}`)}return e.undefinedPaths.length>0&&l.push(`- \u6355\u83B7\u5230\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6\uFF1A${e.undefinedPaths.slice(0,12).map(a=>`\`${a}\``).join("\u3001")}`),e.userNote?.trim()?l.push(`- \u8865\u5145\u9700\u6C42\uFF1A${e.userNote.trim()}`):e.runtimeErrors.length===0&&s.length===0&&e.undefinedPaths.length===0&&l.push("- \u8BF7\u8FDB\u4E00\u6B65\u4F18\u5316\u8BE5\u89C6\u53E3\u4E0B\u7684\u6392\u7248\u7F8E\u89C2\u5EA6\u4E0E\u4FE1\u606F\u5BC6\u5EA6\uFF1A"),l.join(`
`)}const yt="allow-scripts",be="st_cw_sandbox_v1";function he(e){return JSON.stringify(e??null).replace(/</g,"\\u003c").replace(/>/g,"\\u003e").replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029")}function Re(){return nt(12)}function kt(e,l){const s=he(e),a=he(l);return`
(function() {
  'use strict';
  var PROTOCOL = ${he(be)};
  var TOKEN = ${a};
  var rawInit = ${s};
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
`}const xt="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob:; style-src 'unsafe-inline' data: blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src blob:; form-action 'none';",_t="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob: https:; style-src 'unsafe-inline' data: blob: https:; img-src data: blob: https:; font-src data: blob: https:; media-src data: blob: https:; connect-src https:; frame-src 'none'; child-src 'none'; worker-src blob:; form-action 'none';";function St(e){return e?_t:xt}function Vt(e){return`<meta http-equiv="Content-Security-Policy" content="${St(e)}" />`}function Dt(e){const l=e.replace(/[^a-zA-Z0-9.-]/g,"")||"testingcf.jsdelivr.net";return[`<script src="https://${l}/npm/jquery@3.7.1/dist/jquery.min.js"><\/script>`,`<script src="https://${l}/npm/lodash@4.17.21/lodash.min.js"><\/script>`].join(`
`)}function Et(e,l){return/<head\b[^>]*>/i.test(e)?e.replace(/<head\b[^>]*>/i,s=>`${s}
${l}`):/<html\b[^>]*>/i.test(e)?e.replace(/<html\b[^>]*>/i,s=>`${s}
<head>
${l}
</head>`):`<!DOCTYPE html><html><head>
${l}
<meta charset="utf-8" /></head><body>${e}</body></html>`}function Ct(e){const l=!!e.allowExternalCdn,s=Vt(l),a=l?Dt(e.cdnHost??"testingcf.jsdelivr.net"):"",p=`<script>${kt(e.initialVariables,e.sessionToken)}<\/script>`,v=[s,a,p].filter(Boolean).join(`
`);if(e.segments.length===1&&e.segments[0].kind==="frontend_block")return Et(e.segments[0].html,v);const b=e.segments.map(o=>o.kind==="inline_html"?`<div class="cw-sb-inline">${o.html}</div>`:`<div class="cw-sb-frontend-frame">${o.html.replace(/^<!doctype[^>]*>/i,"").replace(/<\/?html[^>]*>/gi,"").replace(/<\/?head[^>]*>/gi,"").replace(/<\/?body[^>]*>/gi,"")}</div>`);return["<!DOCTYPE html>","<html>","<head>",s,'<meta charset="utf-8" />','<meta name="viewport" content="width=device-width, initial-scale=1.0" />',"<style>",'html,body{margin:0;padding:0;background:#111622;color:#eef2f9;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC",sans-serif;font-size:14px;line-height:1.6;}',".cw-sb-root{padding:12px;display:flex;flex-direction:column;gap:10px;}",".cw-sb-inline p{margin:0 0 8px;}",".cw-sb-inline p:last-child{margin-bottom:0;}",".cw-sb-frontend-frame{border:1px solid rgba(109,139,255,0.28);border-radius:10px;overflow:hidden;background:#0c1018;}","</style>",a,p,"</head>","<body>",`<div class="cw-sb-root">${b.join(`
`)}</div>`,"</body>","</html>"].filter(Boolean).join(`
`)}class Pt{getIframeWindow;token;handlers;extensionHandlers=new Map;disposed=!1;constructor(l,s,a={}){this.getIframeWindow=l,this.token=s,this.handlers=a,typeof window<"u"&&typeof window.addEventListener=="function"&&window.addEventListener("message",this.handleWindowMessage)}setSessionToken(l){this.token=l}registerExtensionHandler(l,s){this.extensionHandlers.set(l,s)}handleWindowMessage=l=>{if(this.disposed)return!1;const s=this.getIframeWindow();if(!s||l.source!==s)return!1;const a=l.data;if(!a||typeof a!="object"||a.protocol!==be||a.token!==this.token)return!1;const p=a.payload;if(a.namespace==="vars"&&a.action==="vars:update")return p&&p.stat_data&&typeof p.stat_data=="object"&&!Array.isArray(p.stat_data)&&this.handlers.onVarsUpdate?.(p.stat_data),!0;if(a.namespace==="diagnostics"){if(a.action==="diag:error"||a.action==="diag:console"){const v=typeof p?.message=="string"?p.message:"\u672A\u77E5\u6C99\u76D2\u811A\u672C\u9519\u8BEF";return this.handlers.onRuntimeError?.(v),!0}if(a.action==="diag:undefined_var"){const v=typeof p?.path=="string"?p.path:"";return v&&this.handlers.onUndefinedVarRead?.(v),!0}}if(a.namespace==="layout"&&a.action==="layout:resize"){const v=typeof p?.height=="number"&&Number.isFinite(p.height)?p.height:0;return v>0&&this.handlers.onResize?.(v),!0}return a.namespace==="extensions"&&(this.extensionHandlers.get(String(a.action??""))?.(a.payload),this.handlers.onExtensionEvent?.(String(a.action??""),a.payload)),!0};syncVariablesToSandbox(l){if(this.disposed)return!1;const s=this.getIframeWindow();if(!s)return!1;try{const a={protocol:be,token:this.token,namespace:"vars",action:"vars:sync",payload:{stat_data:JSON.parse(JSON.stringify(l))}};return s.postMessage(a,"*"),!0}catch{return!1}}dispose(){this.disposed||(this.disposed=!0,this.extensionHandlers.clear(),typeof window<"u"&&typeof window.removeEventListener=="function"&&window.removeEventListener("message",this.handleWindowMessage))}}const It={class:"st-cw-mock-field"},At={class:"st-cw-mock-field-head"},Ot={key:0,class:"st-cw-card-desc",style:{"margin-left":"6px"}},$t={class:"st-cw-mono-hint"},Nt={key:0,class:"st-cw-toolbar-row"},Rt=["min","max","step","value"],Tt=["min","max","step","value"],jt={key:1,style:{display:"flex","align-items":"center",gap:"6px","font-size":"12.5px"}},Mt=["checked"],Ut=["value"],Bt=["value"],Ft=["value"],Wt={key:4,class:"st-cw-mock-nested"},Lt={key:5,class:"st-cw-mock-nested"},Jt={class:"st-cw-toolbar-row",style:{"justify-content":"space-between"}},Ht={class:"st-cw-badge st-cw-badge--accent"},zt=["onClick"],Gt={class:"st-cw-toolbar-row"},Kt=["disabled"],qt={key:6,class:"st-cw-mock-nested"},Zt={style:{flex:"1 1 auto"}},Xt=["onClick"],Yt=["value"],Qt=Pe({name:"MockVarNodeEditor",__name:"MockVarNodeEditor",props:{node:{},modelValue:{},pathLabel:{}},emits:["update:modelValue"],setup(e,{emit:l}){const s=e,a=l,p=_(""),v=P(()=>s.modelValue&&typeof s.modelValue=="object"&&!Array.isArray(s.modelValue)?s.modelValue:{}),b=P(()=>Array.isArray(s.modelValue)?s.modelValue:[]),o=P(()=>{const k=Number(s.modelValue);return Number.isFinite(k)?k:typeof s.node.defaultValue=="number"?s.node.defaultValue:0}),y=P(()=>s.node.kind==="number"&&typeof s.node.min=="number"&&typeof s.node.max=="number"&&s.node.max>s.node.min);function D(k,g){a("update:modelValue",{...v.value,[k]:g})}function f(){const k=p.value.trim();if(!k)return;const g=s.node.valueNode?re(s.node.valueNode):"";a("update:modelValue",{...v.value,[k]:g}),p.value=""}function d(k){const g={...v.value};delete g[k],a("update:modelValue",g)}function V(k,g){const $=[...b.value];$[k]=g,a("update:modelValue",$)}function S(){const k=s.node.itemNode?re(s.node.itemNode):"";a("update:modelValue",[...b.value,k])}function x(k){const g=[...b.value];g.splice(k,1),a("update:modelValue",g)}function B(k){try{a("update:modelValue",JSON.parse(k))}catch{a("update:modelValue",k)}}const h=P(()=>{if(typeof s.modelValue=="string")return s.modelValue;try{return JSON.stringify(s.modelValue??null)}catch{return String(s.modelValue??"")}});return(k,g)=>{const $=st("MockVarNodeEditor",!0);return u(),c("div",It,[n("div",At,[n("span",null,[n("strong",null,w(e.pathLabel||e.node.key),1),e.node.description?(u(),c("span",Ot,w(e.node.description),1)):A("",!0)]),n("span",$t,w(e.node.kind),1)]),e.node.kind==="number"?(u(),c("div",Nt,[y.value?(u(),c("input",{key:0,type:"range",class:"st-cw-range",style:{flex:"1 1 auto"},min:e.node.min,max:e.node.max,step:e.node.isInt?1:"any",value:o.value,onInput:g[0]||(g[0]=m=>a("update:modelValue",Number(m.target.value)))},null,40,Rt)):A("",!0),n("input",{type:"number",class:"st-cw-input st-cw-viewport-px",min:e.node.min,max:e.node.max,step:e.node.isInt?1:"any",value:o.value,onInput:g[1]||(g[1]=m=>a("update:modelValue",Number(m.target.value)))},null,40,Tt)])):e.node.kind==="boolean"?(u(),c("label",jt,[n("input",{type:"checkbox",class:"st-cw-checkbox",checked:!!e.modelValue,onChange:g[2]||(g[2]=m=>a("update:modelValue",m.target.checked))},null,40,Mt),n("span",null,w(e.modelValue?"true\uFF08\u5DF2\u5F00\u542F\uFF09":"false\uFF08\u5DF2\u5173\u95ED\uFF09"),1)])):e.node.kind==="enum"?(u(),c("select",{key:2,class:"st-cw-select",value:String(e.modelValue??e.node.enumValues?.[0]??""),onChange:g[3]||(g[3]=m=>a("update:modelValue",m.target.value))},[(u(!0),c(R,null,T(e.node.enumValues??[],m=>(u(),c("option",{key:m,value:m},w(m),9,Bt))),128))],40,Ut)):e.node.kind==="string"?(u(),c("input",{key:3,type:"text",class:"st-cw-input",value:String(e.modelValue??""),onInput:g[4]||(g[4]=m=>a("update:modelValue",m.target.value))},null,40,Ft)):e.node.kind==="object"?(u(),c("div",Wt,[(u(!0),c(R,null,T(e.node.children??[],m=>(u(),oe($,{key:m.id,node:m,"model-value":v.value[m.key],"onUpdate:modelValue":E=>D(m.key,E)},null,8,["node","model-value","onUpdate:modelValue"]))),128))])):e.node.kind==="record"?(u(),c("div",Lt,[(u(!0),c(R,null,T(v.value,(m,E)=>(u(),c("div",{key:String(E),class:"st-cw-zod-node",style:{padding:"6px"}},[n("div",Jt,[n("span",Ht,w(E),1),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--danger",onClick:F=>d(String(E))}," \u5220\u9664\u952E ",8,zt)]),e.node.valueNode?(u(),oe($,{key:0,node:e.node.valueNode,"path-label":String(E),"model-value":m,"onUpdate:modelValue":F=>D(String(E),F)},null,8,["node","path-label","model-value","onUpdate:modelValue"])):A("",!0)]))),128)),n("div",Gt,[G(n("input",{"onUpdate:modelValue":g[5]||(g[5]=m=>p.value=m),type:"text",class:"st-cw-input",style:{flex:"1 1 auto"},placeholder:"\u65B0\u589E\u52A8\u6001\u952E\u540D\uFF08\u5982\uFF1A\u89D2\u8272B\uFF09",onKeyup:rt(f,["enter"])},null,544),[[ie,p.value]]),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",disabled:!p.value.trim(),onClick:f}," + \u6DFB\u52A0\u952E ",8,Kt)])])):e.node.kind==="array"?(u(),c("div",qt,[(u(!0),c(R,null,T(b.value,(m,E)=>(u(),c("div",{key:E,class:"st-cw-toolbar-row",style:{"align-items":"flex-start"}},[n("div",Zt,[e.node.itemNode?(u(),oe($,{key:0,node:e.node.itemNode,"path-label":`#${E}`,"model-value":m,"onUpdate:modelValue":F=>V(E,F)},null,8,["node","path-label","model-value","onUpdate:modelValue"])):A("",!0)]),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--danger",onClick:F=>x(E)}," \u5220 ",8,Xt)]))),128)),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:S}," + \u6DFB\u52A0\u5143\u7D20 ")])):(u(),c("input",{key:7,type:"text",class:"st-cw-input st-cw-code-textarea",value:h.value,onChange:g[6]||(g[6]=m=>B(m.target.value))},null,40,Yt))])}}}),ea={class:"st-cw-panel"},ta={key:0,class:"st-cw-empty-state"},aa={key:1,class:"st-cw-panel-scroll"},na={class:"st-cw-card"},sa={class:"st-cw-toolbar-row",style:{"justify-content":"space-between"}},ra={class:"st-cw-toolbar-row"},oa={key:0,class:"st-cw-badge st-cw-badge--accent"},ia={key:1,class:"st-cw-badge st-cw-badge--warn"},la={class:"st-cw-toolbar-row"},da=["disabled"],ua={class:"st-cw-chip-row"},ca={class:"st-cw-toolbar-row",style:{"margin-top":"4px"}},fa={style:{display:"flex","align-items":"center",gap:"5px","font-size":"12px"}},pa={style:{display:"flex","align-items":"center",gap:"5px","font-size":"12px"}},va={style:{display:"flex","align-items":"center",gap:"5px","font-size":"12px"},title:"\u9ED8\u8BA4\u5173\u95ED\u4EE5\u4FDD\u6301\u79BB\u7EBF\u6781\u901F\u4E0E\u6700\u5C0F\u5916\u90E8\u4F9D\u8D56\uFF1B\u82E5\u72B6\u6001\u680F\u4F9D\u8D56\u5916\u90E8 jQuery/Lodash/Vue/Tailwind CDN \u53EF\u6309\u9700\u5F00\u542F"},ma={class:"st-cw-card"},ga={class:"st-cw-viewport-bar"},ba=["onClick"],ha={class:"st-cw-toolbar-row"},wa=["value"],ya=["value"],ka={key:0,class:"st-cw-badge st-cw-badge--accent"},xa=["sandbox","srcdoc"],_a={class:"st-cw-mock-panel",open:""},Sa={key:0,class:"st-cw-badge st-cw-badge--danger",style:{"margin-left":"6px"}},Va={key:1,class:"st-cw-badge st-cw-badge--success",style:{"margin-left":"6px"}},Da={class:"st-cw-toolbar-row",style:{"margin-top":"8px","justify-content":"space-between"}},Ea={class:"st-cw-toolbar-row"},Ca={class:"st-cw-card-desc"},Pa={key:0,class:"st-cw-audit-list",style:{"margin-top":"8px"}},Ia={key:1,class:"st-cw-field",style:{"margin-top":"8px"}},Aa={key:0,class:"st-cw-card-desc",style:{color:"var(--st-cw-danger)"}},Oa={key:2,class:"st-cw-mock-grid"},$a={key:3,class:"st-cw-card-desc",style:{"margin-top":"8px"}},Na={class:"st-cw-mock-panel"},Ra={class:"st-cw-form-grid",style:{"margin-top":"8px"}},Ta={class:"st-cw-field"},ja=["value"],Ma=["value"],Ua={class:"st-cw-field"},Ba=["value"],Fa=["value"],Wa={class:"st-cw-field st-cw-field--full"},La={key:0,class:"st-cw-field st-cw-field--full"},Ja={class:"st-cw-preview-item-body",style:{"max-height":"180px"}},Ha={class:"st-cw-card"},za={class:"st-cw-toolbar-row",style:{"justify-content":"space-between"}},Ga={class:"st-cw-toolbar-row"},Ka={key:0,class:"st-cw-audit-list"},qa={class:"st-cw-toolbar-row"},Za=["disabled"],Xa=Pe({__name:"SandboxPreviewPane",props:{store:{}},emits:["open-card-picker","open-diff","open-mvu","insert-to-chat","send-to-chat"],setup(e,{expose:l,emit:s}){const a=e,p=s,v=P(()=>a.store.config.promptPacks.find(r=>r.id===lt)??null),b=P(()=>a.store.config.promptPacks.find(r=>r.id===dt)??null),o=_(!0),y=_(!0),D=P({get:()=>!!a.store.mvuCdnPreference.value.allowSandboxCdn,set:r=>{a.store.updateMvuCdnPreference({allowSandboxCdn:r})}}),f=[{id:"auto",label:"\u81EA\u9002\u5E94",width:"auto",height:480},{id:"desktop",label:"\u684C\u9762 960\xD7640",width:960,height:640},{id:"tablet",label:"\u5E73\u677F 768\xD71024",width:768,height:1024},{id:"mobile",label:"\u624B\u673A 390\xD7844",width:390,height:844}],d=_("auto"),V=_(960),S=_(640),x=_(420),B=_(null),h=_(640);function k(r){d.value=r;const t=f.find(i=>i.id===r);t&&typeof t.width=="number"&&(V.value=t.width,S.value=t.height)}function g(r){const t=Number(r);Number.isFinite(t)&&(V.value=Math.max(240,Math.min(2400,Math.round(t))),d.value="custom")}function $(r){const t=Number(r);Number.isFinite(t)&&(S.value=Math.max(200,Math.min(2400,Math.round(t))),d.value="custom")}const m=P(()=>d.value==="auto"?"auto":Math.max(240,Math.min(2400,V.value||960))),E=P(()=>d.value==="auto"?Math.max(300,Math.min(1400,x.value+16)):Math.max(200,Math.min(2400,S.value||640))),F=P(()=>d.value==="custom"?"\u81EA\u5B9A\u4E49\u5C3A\u5BF8":f.find(r=>r.id===d.value)?.label??"\u81EA\u9002\u5E94"),Y=P(()=>{if(m.value==="auto")return 1;const r=Math.max(240,h.value-24);return m.value<=r?1:Math.max(.25,Math.min(1,r/m.value))}),Te=P(()=>{if(m.value==="auto")return{width:"100%",height:`${E.value}px`};const r=Y.value;return{width:`${Math.round(m.value*r)}px`,height:`${Math.round(E.value*r)}px`}}),je=P(()=>{if(m.value==="auto")return{width:"100%",height:`${E.value}px`,transform:"none"};const r=Y.value;return{width:`${m.value}px`,height:`${E.value}px`,transform:r<1?`scale(${r})`:"none"}}),we=_(le[0].id),K=_(le[0].content),Z=_(null),de=_("");function Me(r){if(we.value=r,r==="__first_mes__"){const i=C.value?.virtualAsset??a.store.boundAsset.value;K.value=i?_e(i.card,"first_mes"):"";return}const t=le.find(i=>i.id===r);t&&(K.value=t.content)}const C=_(null),N=_(null),I=_({}),Q=_(!1),W=_("{}"),q=_(null),L=_([]),J=_([]),ee=_(""),ye=_(null),ke=_(Re());let ue=null,H=null,j=null,te=null;const ae=P(()=>{const r=C.value?.mvuState.activeTree;return r?De(r,I.value):[]}),Ue=P(()=>C.value?ut(C.value.virtualAsset):[]),Be=P(()=>{const r=new Set;for(const t of N.value?.undefinedVariableReads??[])r.add(t);for(const t of J.value)r.add(t);return[...r]}),ne=P(()=>(N.value?.diagnostics.length??0)+L.value.length+J.value.length);function Fe(r=!1){const t=a.store.boundAsset.value;if(!t){C.value=null,N.value=null,ee.value="",ue=null;return}const i=new Set;for(const se of a.store.stagingDiffItems.value)(se.op.kind==="card_script_update"||se.op.kind==="card_script_delete")&&a.store.isCardScriptUnlocked(t.avatar,se.op.id)&&i.add(se.op.id);const O=ft(t,{overlayStagedDiff:o.value,stagedDiffItems:a.store.stagingDiffItems.value,overlayUnsavedDraft:y.value,unsavedDraft:a.store.assetEditorDraft,unlockedScriptIds:i});C.value=O,(ue!==t.avatar||r)&&(ue=t.avatar,I.value=Ne(O.mvuState),W.value=JSON.stringify(I.value,null,2))}function z(r={}){if(a.store.isGenerating.value)return;Fe(!1);const t=C.value;if(!t)return;const i=ht({virtualAsset:t.virtualAsset,mvuState:t.mvuState,sampleMessage:K.value,mockStatData:I.value,worldbookPreviewUid:Z.value,overlayWarnings:t.overlayWarnings});if(N.value=i,r.reloadIframe!==!1){L.value=[],J.value=[];const O=Re();ke.value=O,j?.setSessionToken(O),ee.value=Ct({segments:i.segments,initialVariables:{stat_data:M(I.value)},sessionToken:O,allowExternalCdn:D.value,cdnHost:a.store.mvuCdnPreference.value.cdnHost})}}function ce(r=180){a.store.isGenerating.value||(H!==null&&clearTimeout(H),H=setTimeout(()=>{H=null,z({reloadIframe:!0})},r))}function We(r,t){I.value={...I.value,[r]:t},W.value=JSON.stringify(I.value,null,2),j?.syncVariablesToSandbox(I.value),(N.value?.mode!=="frontend"||Z.value!==null)&&ce(140)}function Le(){const r=C.value;if(!r)return;const t=r.mvuState.activeTree?re(r.mvuState.activeTree):Ne(r.mvuState);I.value=M(t&&typeof t=="object"?t:{}),W.value=JSON.stringify(I.value,null,2),q.value=null,j?.syncVariablesToSandbox(I.value),z({reloadIframe:!0})}function Je(){q.value=null;try{const r=JSON.parse(W.value);if(!r||typeof r!="object"||Array.isArray(r)){q.value="Mock \u53D8\u91CF JSON \u6839\u8282\u70B9\u5FC5\u987B\u662F\u666E\u901A\u5BF9\u8C61 { ... }\u3002";return}I.value=r,j?.syncVariablesToSandbox(I.value),z({reloadIframe:!0})}catch(r){q.value=`JSON \u89E3\u6790\u5931\u8D25\uFF1A${r instanceof Error?r.message:String(r)}`}}function xe(r){const t=wt({viewportLabel:F.value,viewportWidth:m.value,viewportHeight:E.value,overlaidDiffCount:C.value?.overlaidDiffCount??0,overlaidDraftCount:C.value?.overlaidDraftCount??0,diagnostics:N.value?.diagnostics??[],runtimeErrors:L.value,undefinedPaths:Be.value,userNote:de.value});p(r?"send-to-chat":"insert-to-chat",t)}return ot(()=>{j=new Pt(()=>ye.value?.contentWindow??null,ke.value,{onVarsUpdate(r){I.value=M(r),W.value=JSON.stringify(I.value,null,2),z({reloadIframe:!1})},onRuntimeError(r){L.value.includes(r)||(L.value=[...L.value,r].slice(0,20))},onUndefinedVarRead(r){J.value.includes(r)||(J.value=[...J.value,r].slice(0,30))},onResize(r){Number.isFinite(r)&&r>40&&(x.value=Math.round(r))}}),B.value&&(h.value=B.value.clientWidth||640,typeof ResizeObserver<"u"&&(te=new ResizeObserver(r=>{for(const t of r)t.contentRect.width>0&&(h.value=t.contentRect.width)}),te.observe(B.value))),z({reloadIframe:!0})}),it(()=>{H!==null&&(clearTimeout(H),H=null),j?.dispose(),j=null,te?.disconnect(),te=null,ee.value=""}),Ie(()=>[a.store.boundAsset.value?.avatar,a.store.boundAsset.value?.cardFingerprint,a.store.boundAsset.value?.worldbookFingerprint,o.value,y.value,D.value,a.store.stagingDiffItems.value.map(r=>`${r.id}:${r.selected}:${r.status}:${r.updatedAt}`).join("|"),a.store.assetEditorDraft.mvuSchemaDraft.draftCode,a.store.assetEditorDraft.rxDraftForm.replaceString,a.store.assetEditorDraft.rxDraftForm.findRegex,a.store.assetEditorDraft.rxDraftForm.disabled,a.store.assetEditorDraft.wbDraftForm.content,a.store.assetEditorDraft.scriptDraftForm.content,Z.value,a.store.isGenerating.value],([,,,,,,,,,,,,,,r])=>{r||ce(180)}),Ie(K,()=>{a.store.isGenerating.value||ce(220)}),l({rebuildPreviewScene:z,getBridgeController:()=>j}),(r,t)=>(u(),c("section",ea,[e.store.boundAsset.value?(u(),c("div",aa,[n("div",na,[n("div",sa,[n("div",ra,[t[21]||(t[21]=n("strong",null,"\u{1F441}\uFE0F \u72B6\u6001\u680F\u4E0E\u5FAE\u754C\u9762\u9694\u79BB\u6C99\u76D2",-1)),t[22]||(t[22]=n("span",{class:"st-cw-badge st-cw-badge--success",title:"\u4E25\u7981\u5F00\u542F allow-same-origin\uFF0C\u9884\u89C8\u811A\u672C\u65E0\u6CD5\u89E6\u78B0\u5BBF\u4E3B\u9152\u9986\u4E0A\u4E0B\u6587"},' sandbox="allow-scripts" ',-1)),C.value&&C.value.overlaidDiffCount>0?(u(),c("span",oa," \u5DF2\u53E0\u52A0 "+w(C.value.overlaidDiffCount)+" \u9879\u5F85\u5BA1 Diff ",1)):A("",!0),C.value&&C.value.overlaidDraftCount>0?(u(),c("span",ia," \u5DF2\u53E0\u52A0 "+w(C.value.overlaidDraftCount)+" \u9879\u672A\u4FDD\u5B58\u8349\u7A3F ",1)):A("",!0)]),n("div",la,[n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[1]||(t[1]=i=>p("open-mvu"))}," \u{1F9EC} MVU \u5DE5\u574A "),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[2]||(t[2]=i=>p("open-diff"))}," \u2696\uFE0F Diff ("+w(e.store.pendingDiffCount.value)+") ",1),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",disabled:e.store.isGenerating.value,onClick:t[3]||(t[3]=i=>z({reloadIframe:!0}))}," \u21BB \u5237\u65B0\u9884\u89C8 ",8,da)])]),n("div",ua,[v.value?(u(),c("button",{key:0,type:"button",class:X(["st-cw-pack-chip",{"st-cw-pack-chip--on":v.value.enabled}]),onClick:t[4]||(t[4]=i=>e.store.togglePackEnabled(v.value.id))},[n("span",null,w(v.value.enabled?"\u2713":"\u25CB"),1),n("span",null,"\u63D2\u69FD\uFF1A"+w(v.value.name),1)],2)):A("",!0),b.value?(u(),c("button",{key:1,type:"button",class:X(["st-cw-pack-chip",{"st-cw-pack-chip--on":b.value.enabled}]),onClick:t[5]||(t[5]=i=>e.store.togglePackEnabled(b.value.id))},[n("span",null,w(b.value.enabled?"\u2713":"\u25CB"),1),n("span",null,"\u63D2\u69FD\uFF1A"+w(b.value.name),1)],2)):A("",!0)]),n("div",ca,[n("label",fa,[G(n("input",{"onUpdate:modelValue":t[6]||(t[6]=i=>o.value=i),type:"checkbox",class:"st-cw-checkbox"},null,512),[[ve,o.value]]),t[23]||(t[23]=U(" \u53E0\u52A0\u5DF2\u52FE\u9009\u5F85\u5BA1 Diff\uFF08\u96F6\u843D\u76D8\u5373\u65F6\u9884\u89C8\uFF09 ",-1))]),n("label",pa,[G(n("input",{"onUpdate:modelValue":t[7]||(t[7]=i=>y.value=i),type:"checkbox",class:"st-cw-checkbox"},null,512),[[ve,y.value]]),t[24]||(t[24]=U(" \u53E0\u52A0\u5F53\u524D\u672A\u4FDD\u5B58\u8349\u7A3F ",-1))]),n("label",va,[G(n("input",{"onUpdate:modelValue":t[8]||(t[8]=i=>D.value=i),type:"checkbox",class:"st-cw-checkbox"},null,512),[[ve,D.value]]),t[25]||(t[25]=U(" \u5141\u8BB8\u6C99\u76D2\u52A0\u8F7D\u5916\u90E8 CDN \u5E93 ",-1))])])]),n("div",ma,[n("div",ga,[(u(),c(R,null,T(f,i=>n("button",{key:i.id,type:"button",class:X(["st-cw-btn st-cw-btn--sm",{"st-cw-btn--primary":d.value===i.id}]),onClick:O=>k(i.id)},w(i.label),11,ba)),64)),n("div",ha,[t[26]||(t[26]=n("span",{class:"st-cw-card-desc"},"\u81EA\u5B9A\u4E49 px:",-1)),n("input",{type:"number",class:"st-cw-input st-cw-viewport-px","aria-label":"\u81EA\u5B9A\u4E49\u89C6\u53E3\u5BBD\u5EA6",min:"240",max:"2400",value:V.value,onInput:t[9]||(t[9]=i=>g(i.target.value))},null,40,wa),t[27]||(t[27]=n("span",null,"\xD7",-1)),n("input",{type:"number",class:"st-cw-input st-cw-viewport-px","aria-label":"\u81EA\u5B9A\u4E49\u89C6\u53E3\u9AD8\u5EA6",min:"200",max:"2400",value:S.value,onInput:t[10]||(t[10]=i=>$(i.target.value))},null,40,ya),Y.value<1?(u(),c("span",ka," \u7F29\u653E "+w(Math.round(Y.value*100))+"% ",1)):A("",!0)])])]),n("div",{ref_key:"stageRef",ref:B,class:"st-cw-viewport-stage"},[n("div",{class:"st-cw-viewport-scaler",style:me(Te.value)},[n("div",{class:"st-cw-viewport-frame",style:me(je.value)},[n("iframe",{ref_key:"iframeRef",ref:ye,class:"st-cw-sandbox-iframe",style:me({height:`${E.value}px`}),sandbox:Ae(yt),srcdoc:ee.value,title:"\u72B6\u6001\u680F\u4E0E\u5FAE\u754C\u9762\u9694\u79BB\u6C99\u76D2\u9884\u89C8"},null,12,xa)],4)],4)],512),n("details",_a,[n("summary",null,[n("span",null,[t[28]||(t[28]=U(" \u{1F39B}\uFE0F Mock \u53D8\u91CF\u63A7\u5236\u53F0 ",-1)),ae.value.length>0?(u(),c("span",Sa," Zod \u6821\u9A8C\u5F02\u5E38 "+w(ae.value.length),1)):C.value?.mvuState.activeTree?(u(),c("span",Va," Schema \u6821\u9A8C\u901A\u8FC7 ")):A("",!0)]),t[29]||(t[29]=n("span",{class:"st-cw-card-desc"},"\u53CC\u5411\u8054\u52A8\u6C99\u76D2",-1))]),n("div",Da,[n("div",Ea,[n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:Le}," \u91CD\u7F6E\u4E3A Schema \u9ED8\u8BA4\u503C "),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--ghost",onClick:t[11]||(t[11]=i=>Q.value=!Q.value)},w(Q.value?"\u6536\u8D77 JSON \u89C6\u56FE":"JSON \u7F16\u8F91"),1)]),n("span",Ca," \u6A21\u5F0F\uFF1A"+w(N.value?.mode==="frontend"?"\u524D\u7AEF\u754C\u9762\u5757":N.value?.mode==="mixed"?"\u6DF7\u5408\u6E32\u67D3":"\u5185\u8054\u6587\u672C/\u5B8F")+" \xB7 \u5DF2\u5E94\u7528 "+w(N.value?.appliedRegexCount??0)+" \u6761\u663E\u793A\u6B63\u5219 ",1)]),ae.value.length>0?(u(),c("div",Pa,[(u(!0),c(R,null,T(ae.value,(i,O)=>(u(),c("div",{key:O,class:"st-cw-audit-item st-cw-audit-item--error"},[n("code",null,w(i.path),1),U("\uFF1A"+w(i.message),1)]))),128))])):A("",!0),Q.value?(u(),c("div",Ia,[G(n("textarea",{"onUpdate:modelValue":t[12]||(t[12]=i=>W.value=i),class:"st-cw-textarea st-cw-code-textarea",rows:"6"},null,512),[[ie,W.value]]),q.value?(u(),c("div",Aa,w(q.value),1)):A("",!0),n("div",{class:"st-cw-toolbar-row"},[n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",onClick:Je}," \u5E94\u7528 Mock JSON ")])])):C.value?.mvuState.activeTree?.children?.length?(u(),c("div",Oa,[(u(!0),c(R,null,T(C.value.mvuState.activeTree.children,i=>(u(),oe(Qt,{key:i.id,node:i,"model-value":I.value[i.key],"onUpdate:modelValue":O=>We(i.key,O)},null,8,["node","model-value","onUpdate:modelValue"]))),128))])):(u(),c("p",$a," \u5F53\u524D\u672A\u68C0\u6D4B\u5230 Schema \u6216 [InitVar] \u53D8\u91CF\u6811\uFF0C\u53EF\u70B9\u51FB\u300CJSON \u7F16\u8F91\u300D\u624B\u52A8\u8F93\u5165\u6D4B\u8BD5\u53D8\u91CF\uFF0C\u6216\u524D\u5F80\u300CMVU \u5DE5\u574A\u300D\u751F\u6210\u811A\u624B\u67B6\u3002 "))]),n("details",Na,[t[36]||(t[36]=n("summary",null,[n("span",null,"\u{1F4DD} \u793A\u4F8B\u6D88\u606F\u4E0E\u4E16\u754C\u4E66 EJS \u6761\u4EF6\u9884\u89C8"),n("span",{class:"st-cw-card-desc"},"\u5C55\u5F00\u53EF\u81EA\u7531\u7F16\u8F91\u6D4B\u8BD5\u6587\u672C")],-1)),n("div",Ra,[n("div",Ta,[t[31]||(t[31]=n("label",null,"\u793A\u4F8B\u6D88\u606F\u6A21\u677F",-1)),n("select",{class:"st-cw-select",value:we.value,onChange:t[13]||(t[13]=i=>Me(i.target.value))},[(u(!0),c(R,null,T(Ae(le),i=>(u(),c("option",{key:i.id,value:i.id},w(i.label),9,Ma))),128)),t[30]||(t[30]=n("option",{value:"__first_mes__"},"\u5F53\u524D\u89D2\u8272\u4E3B\u5F00\u573A\u767D (first_mes)",-1))],40,ja)]),n("div",Ua,[t[33]||(t[33]=n("label",null,"\u4E16\u754C\u4E66\u6761\u76EE EJS \u5C55\u5F00\u9884\u89C8\uFF08\u9009\u586B\uFF09",-1)),n("select",{class:"st-cw-select",value:Z.value??"",onChange:t[14]||(t[14]=i=>Z.value=i.target.value===""?null:Number(i.target.value))},[t[32]||(t[32]=n("option",{value:""},"-- \u4E0D\u9884\u89C8\u4E16\u754C\u4E66\u6761\u76EE --",-1)),(u(!0),c(R,null,T(Ue.value,i=>(u(),c("option",{key:i.uid,value:i.uid}," #"+w(i.uid)+" "+w(i.comment||"\u672A\u547D\u540D\u6761\u76EE"),9,Fa))),128))],40,Ba)]),n("div",Wa,[t[34]||(t[34]=n("label",null,"\u6D4B\u8BD5\u6D88\u606F\u6B63\u6587\uFF08\u652F\u6301 <StatusPlaceHolderImpl/>\u3001<forum> \u4E0E\u81EA\u5B9A\u4E49\u6807\u7B7E\uFF09",-1)),G(n("textarea",{"onUpdate:modelValue":t[15]||(t[15]=i=>K.value=i),class:"st-cw-textarea st-cw-code-textarea",rows:"5"},null,512),[[ie,K.value]])]),N.value?.ejsEntryOutput!==void 0?(u(),c("div",La,[t[35]||(t[35]=n("label",null,"\u4E16\u754C\u4E66\u6761\u76EE\u8F7B\u91CF EJS \u5C55\u5F00\u7ED3\u679C",-1)),n("pre",Ja,w(N.value.ejsEntryOutput),1)])):A("",!0)])]),n("div",Ha,[n("div",za,[n("div",Ga,[t[37]||(t[37]=n("strong",null,"\u{1F50D} \u9884\u89C8\u8BCA\u65AD\u4E0E\u4E00\u952E\u53CD\u9988 AI",-1)),n("span",{class:X(["st-cw-badge",ne.value>0?"st-cw-badge--danger":"st-cw-badge--success"])},w(ne.value>0?`${ne.value} \u9879\u8BCA\u65AD`:"\u8FD0\u884C\u6B63\u5E38"),3)])]),ne.value>0?(u(),c("div",Ka,[(u(!0),c(R,null,T(L.value,(i,O)=>(u(),c("div",{key:`rt_${O}`,class:"st-cw-audit-item st-cw-audit-item--error"},[t[38]||(t[38]=n("strong",null,"[\u6C99\u76D2\u811A\u672C\u5F02\u5E38]",-1)),U(" "+w(i),1)]))),128)),(u(!0),c(R,null,T(N.value?.diagnostics??[],i=>(u(),c("div",{key:i.id,class:X(["st-cw-audit-item",i.severity==="error"?"st-cw-audit-item--error":"st-cw-audit-item--warn"])},[n("strong",null,"["+w(i.label)+"]",1),U(" "+w(i.message),1)],2))),128)),(u(!0),c(R,null,T(J.value,i=>(u(),c("div",{key:`u_${i}`,class:"st-cw-audit-item st-cw-audit-item--warn"},[t[39]||(t[39]=n("strong",null,"[\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6]",-1)),t[40]||(t[40]=U(" \u6C99\u76D2\u4EE3\u7801\u5C1D\u8BD5\u8BFB\u53D6 ",-1)),n("code",null,w(i),1)]))),128))])):A("",!0),n("div",qa,[G(n("input",{"onUpdate:modelValue":t[16]||(t[16]=i=>de.value=i),type:"text",class:"st-cw-input",style:{flex:"1 1 auto"},placeholder:"\u8865\u5145\u6837\u5F0F/\u5E03\u5C40\u5FAE\u8C03\u8981\u6C42\uFF08\u9009\u586B\uFF0C\u4F8B\u5982\uFF1A\u628A\u597D\u611F\u5EA6\u8FDB\u5EA6\u6761\u6539\u6210\u5706\u89D2\u6E10\u53D8\uFF09"},null,512),[[ie,de.value]]),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[17]||(t[17]=i=>xe(!1))}," \u586B\u5165\u5BF9\u8BDD\u5FAE\u8C03 "),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",disabled:e.store.isGenerating.value||!!e.store.boundAssetBlockReason.value,onClick:t[18]||(t[18]=i=>xe(!0))}," \u5E26\u9884\u89C8\u95EE\u9898\u76F4\u63A5\u53D1\u7ED9 AI ",8,Za)])])])):(u(),c("div",ta,[t[19]||(t[19]=n("h3",null,"\u672A\u7ED1\u5B9A\u89D2\u8272\u5361",-1)),t[20]||(t[20]=n("p",null,"\u7ED1\u5B9A\u4E00\u5F20\u89D2\u8272\u5361\u540E\uFF0C\u5373\u53EF\u5728\u5F3A\u9694\u79BB\u6C99\u76D2\u4E2D\u5B9E\u65F6\u9884\u89C8\u72B6\u6001\u680F\u3001\u5FAE\u754C\u9762\u4E0E\u5F85\u5BA1 Staging Diff \u6548\u679C\u3002",-1)),n("button",{type:"button",class:"st-cw-btn st-cw-btn--primary",onClick:t[0]||(t[0]=i=>p("open-card-picker"))}," \u9009\u62E9\u6216\u65B0\u5EFA\u89D2\u8272\u5361 ")]))]))}});export{Xa as default};
