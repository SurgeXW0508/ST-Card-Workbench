import{a as Ve,c as Ce,R as me,$ as Ee,a6 as De,a7 as ie,y as R,a8 as Ke,a9 as qe,aa as Ze,ab as Xe,ac as Ye,a1 as $e,O as Qe,ad as et,g as tt,J as at,A as pe,z as nt,ae as Pe,af as st,H as rt,ag as ot,d as Ie,ah as it,o as c,e as m,f as n,t as y,h as I,F as N,r as M,K as Z,j as z,k as le,ai as lt,p as S,n as $,T as dt,aj as ut,w as Ae,U as ct,q as X,v as ve,ak as ge,C as Oe,i as Y,al as ft,am as mt,L as pt}from"./workbenchMount.chunk.js";import{p as vt,a as gt}from"./templateDirectives.chunk.js";import{e as Ne,g as bt}from"./mvuPathAuditor.chunk.js";import{_ as ht}from"./EmptyState.vue_vue_type_script_setup_true_lang.chunk.js";const de=[{id:"status_placeholder",label:"\u6807\u51C6\u6B63\u6587 + \u72B6\u6001\u680F\u5360\u4F4D\u7B26",content:["\u591C\u8272\u5FAE\u51C9\uFF0C\u7A97\u5916\u7EC6\u96E8\u8F7B\u6572\u7740\u73BB\u7483\u3002\u5979\u653E\u4E0B\u624B\u4E2D\u7684\u8336\u676F\uFF0C\u62AC\u773C\u671B\u5411\u4F60\uFF0C\u5507\u89D2\u6D6E\u8D77\u4E00\u4E1D\u82E5\u6709\u4F3C\u65E0\u7684\u7B11\u610F\u3002","","<StatusPlaceHolderImpl/>"].join(`
`)},{id:"update_and_status",label:"\u542B <UpdateVariable> + \u72B6\u6001\u680F",content:["\u300C\u539F\u6765\u4F60\u8FD8\u8BB0\u5F97\u8FD9\u4EF6\u4E8B\u5440\u3002\u300D\u5979\u8F7B\u8F7B\u62E8\u5F00\u989D\u524D\u788E\u53D1\uFF0C\u795E\u60C5\u660E\u663E\u67D4\u548C\u4E86\u4E0B\u6765\u3002","","<UpdateVariable>","<Analysis>","\u5BF9\u8BDD\u6C1B\u56F4\u878D\u6D3D\uFF0C\u597D\u611F\u5EA6\u5C0F\u5E45\u63D0\u5347\u3002","</Analysis>","_.add('\u89D2\u8272.\u597D\u611F\u5EA6', 3);","_.set('\u89D2\u8272.\u5FC3\u60C5', '\u5F00\u5FC3');","</UpdateVariable>","<StatusPlaceHolderImpl/>"].join(`
`)},{id:"forum_micro_ui",label:"\u5FAE\u754C\u9762\u793A\u4F8B (<forum>)",content:["\u5979\u628A\u624B\u673A\u9012\u7ED9\u4F60\uFF0C\u5C4F\u5E55\u4E0A\u6B63\u663E\u793A\u7740\u6821\u56ED\u533F\u540D\u8BBA\u575B\u521A\u5237\u65B0\u51FA\u6765\u7684\u70ED\u5E16\u3002","","<forum>","title: \u3010\u70ED\u8BAE\u3011\u4ECA\u665A\u56FE\u4E66\u9986\u4E09\u697C\u662F\u4E0D\u662F\u53C8\u505C\u7535\u4E86\uFF1F","author: \u533F\u540D\u540C\u5B66A | replies: 12","content: \u521A\u8DEF\u8FC7\u770B\u5230\u6709\u4EBA\u63D0\u7740\u94F6\u706F\u8D70\u8FC7\u53BB\uFF0C\u6C14\u6C1B\u76F4\u63A5\u62C9\u6EE1\u2026\u2026","</forum>"].join(`
`)}];function wt(e,r={}){let s=R(e.card),a=e.worldbook?R(e.worldbook):null;const u=[];let f=0,v=0;if(r.overlayStagedDiff&&Array.isArray(r.stagedDiffItems)){const p=r.stagedDiffItems.filter(d=>d.selected&&d.status!=="applied");if(p.length>0)for(const d of p){const V=Ke(d,s,a,e.primaryWorldbookName,e.avatar,r.unlockedScriptIds);if(V){u.push(`\u5F85\u5BA1\u63D0\u6848\u300C${d.summary}\u300D\u5DF2\u8DF3\u8FC7\u9884\u89C8\u53E0\u52A0\uFF1A${V.reason}`);continue}const E=!a&&e.primaryWorldbookStatus==="none"&&!e.primaryWorldbookName&&d.op.kind==="worldbook_add",_=qe(e.avatar,[d],s,E?{entries:{}}:a);_.ok?(s=_.nextCard,a=_.nextWorldbook,f++):u.push(`\u5F85\u5BA1\u63D0\u6848\u300C${d.summary}\u300D\u65E0\u6CD5\u53E0\u52A0\u5230\u9884\u89C8\uFF1A${_.error}`)}}const o=r.overlayUnsavedDraft?r.unsavedDraft:null;if(o){if(s.data||(s.data={}),s.data.extensions||(s.data.extensions={}),o.cardDraft&&o.cardBaseline&&(o.cardDraft.first_mes!==o.cardBaseline.first_mes&&(s.first_mes=o.cardDraft.first_mes,s.data.first_mes=o.cardDraft.first_mes,v++),o.cardDraft.description!==o.cardBaseline.description&&(s.description=o.cardDraft.description,s.data.description=o.cardDraft.description,v++)),o.editingWbUid!==null&&o.editingWbUid!==void 0&&o.wbDraftForm){const p=(o.wbOwnerName??"").trim(),d=(e.primaryWorldbookName??"").trim(),V=!!(p&&p!==d);if(o.editingWbUid==="new"){if(V)u.push(`\u672A\u4FDD\u5B58\u4E16\u754C\u4E66\u65B0\u5EFA\u8349\u7A3F\u5F52\u5C5E\u300C${p}\u300D\uFF0C\u4E0E\u5F53\u524D\u4E3B\u4E16\u754C\u4E66\u300C${d||"\u672A\u7ED1\u5B9A"}\u300D\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u8DF3\u8FC7\u8DE8\u4E16\u754C\u4E66\u9884\u89C8\u53E0\u52A0\u3002`);else if(a){const E=Ze(a),_=o.wbDraftForm;a.entries[String(E)]=Xe(E,{comment:_.comment,content:_.content,constant:_.constant,disable:_.disable,key:$e(_.keyText),keysecondary:$e(_.keysecondaryText),selective:_.selective,selectiveLogic:_.selectiveLogic,position:_.position,depth:_.depth,role:_.role,order:_.order,delayUntilRecursion:Ye(_.delayUntilRecursionText)}),v++}}else if(typeof o.editingWbUid=="number"&&o.wbBaselineEntry&&o.wbInitialForm){const E=Qe(o.wbBaselineEntry,o.wbInitialForm,o.wbDraftForm,p||d);if(E){if(V)u.push(`\u672A\u4FDD\u5B58\u4E16\u754C\u4E66\u6761\u76EE\u8349\u7A3F (uid=${o.editingWbUid}) \u5F52\u5C5E\u300C${p}\u300D\uFF0C\u4E0E\u5F53\u524D\u4E3B\u4E16\u754C\u4E66\u300C${d||"\u672A\u7ED1\u5B9A"}\u300D\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u8DF3\u8FC7\u8DE8\u4E16\u754C\u4E66\u9884\u89C8\u53E0\u52A0\u3002`);else if(a){const _=Ee(a,E.uid);_&&(a.entries[_]={...a.entries[_],...R(E.fields)},v++)}}}}if(o.editingRegexId!==null&&o.editingRegexId!==void 0&&o.rxDraftForm){const p=[...Ce(s)];if(o.editingRegexId==="new"){const d=o.rxDraftForm;d.findRegex.trim()&&(p.push(et({id:tt("rx_preview"),scriptName:d.scriptName||"\u672A\u4FDD\u5B58\u6B63\u5219\u8349\u7A3F",findRegex:d.findRegex,replaceString:d.replaceString,trimStrings:d.trimStringsText.split(`
`).map(V=>V.trim()).filter(Boolean),placement:d.placement.length>0?[...d.placement]:[me.AI_OUTPUT],disabled:d.disabled,markdownOnly:d.markdownOnly,promptOnly:d.promptOnly,runOnEdit:d.runOnEdit,substituteRegex:d.substituteRegex})),s.data.extensions.regex_scripts=p,v++)}else if(o.rxBaselineEntry&&o.rxInitialForm){const d=at(o.rxBaselineEntry,o.rxInitialForm,o.rxDraftForm);if(d){const V=p.findIndex(E=>E.id===d.id);V>=0&&(p[V]={...p[V],...R(d.patch)},s.data.extensions.regex_scripts=p,v++)}}}if(o.editingScriptId!==null&&o.editingScriptId!==void 0&&o.scriptDraftForm&&o.scriptInitialForm){if(o.editingScriptId==="new"&&o.scriptDraftForm.content.trim()){const p=pe(s);p.rawTree.push({type:"script",id:"preview_draft_script",name:o.scriptDraftForm.name||"\u672A\u4FDD\u5B58\u811A\u672C\u8349\u7A3F",enabled:o.scriptDraftForm.enabled,info:o.scriptDraftForm.info,content:o.scriptDraftForm.content}),s.data.extensions.tavern_helper={...p.topExtras,scripts:p.rawTree,variables:p.variables},v++}else if(typeof o.editingScriptId=="string"&&o.scriptBaselineEntry){const p=nt(o.scriptBaselineEntry,o.scriptInitialForm,o.scriptDraftForm);if(p){const d=pe(s);Pe(d.rawTree,p.id,p.patch),s.data.extensions.tavern_helper={...d.topExtras,scripts:d.rawTree,variables:d.variables},v++}}}if(o.mvuSchemaDraft&&o.mvuSchemaDraft.ownerScriptId&&o.mvuSchemaDraft.draftCode!==o.mvuSchemaDraft.initialCode){const p=pe(s);Pe(p.rawTree,o.mvuSchemaDraft.ownerScriptId,{content:o.mvuSchemaDraft.draftCode})&&(s.data.extensions.tavern_helper={...p.topExtras,scripts:p.rawTree,variables:p.variables},v++)}}const h={...e,card:s,worldbook:a},C=st(h);return{virtualAsset:h,overlaidDiffCount:f,overlaidDraftCount:v,overlayWarnings:u,mvuState:C}}function yt(e){return/html>|<head\b|<body\b/i.test(e)}function kt(e){return e.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}function _t(e,r){const s=rt(r.findRegex);if(!s)return{ok:!1,error:`\u6B63\u5219\u8BED\u6CD5\u65E0\u6548: ${r.findRegex}`};try{const a=Array.isArray(r.trimStrings)?r.trimStrings.filter(Boolean):[];return{ok:!0,output:e.replace(s,(...f)=>{let o=String(f[0]??"");for(const C of a)o=o.split(C).join("");let h=(r.replaceString??"").replace(/\{\{match\}\}/gi,o);return h=h.replace(/\$(\d+|&)/g,(C,p)=>{if(p==="&")return o;const d=Number.parseInt(p,10);return Number.isInteger(d)&&d>=1&&d<f.length-2?f[d]===void 0?"":String(f[d]):C}),h})}}catch(a){return{ok:!1,error:`\u6B63\u5219\u8FD0\u884C\u5F02\u5E38: ${a instanceof Error?a.message:String(a)}`}}}function xt(e,r){return e==null?"":typeof e=="string"||typeof e=="number"||typeof e=="boolean"?String(e):r?JSON.stringify(e,null,2):JSON.stringify(e)}function Me(e,r,s,a,u){let f=e.replace(/\{\{char\}\}/gi,r).replace(/\{\{user\}\}/gi,s);const v=/\{\{\s*(get_message_variable|format_message_variable|getvar)\s*::\s*([^}]+?)\s*\}\}/gi;return f=f.replace(v,(o,h,C)=>{const p=C.trim(),d=bt(a,p);return d.found?xt(d.value,h.toLowerCase()==="format_message_variable"):(u.add(p),`[\u672A\u5B9A\u4E49:${p}]`)}),f}function St(e){const r=e.trim();if(!r)return[{kind:"inline_html",html:'<p style="opacity:0.6;">\uFF08\u6E32\u67D3\u8F93\u51FA\u4E3A\u7A7A\uFF09</p>'}];if(/^<!doctype\s+html/i.test(r)||/^<html\b/i.test(r))return[{kind:"frontend_block",html:r,index:0}];const s=[],a=/```(?:html|htm)\s*\r?\n([\s\S]*?)```/gi;let u=0,f,v=0;for(;(f=a.exec(e))!==null;){const h=f[1];if(!yt(h))continue;const C=e.slice(u,f.index);C.trim()&&s.push({kind:"inline_html",html:be(C)}),s.push({kind:"frontend_block",html:h.trim(),index:v++}),u=a.lastIndex}const o=e.slice(u);return o.trim()&&s.push({kind:"inline_html",html:be(o)}),s.length>0?s:[{kind:"inline_html",html:be(e)}]}function be(e){return/<(?:div|table|section|article|style|svg|details|span|p|b|i|strong|em|br|hr|ul|ol|li|h[1-6])\b/i.test(e)?e:e.trim().split(/\n{2,}/).map(s=>`<p>${kt(s).replace(/\n/g,"<br/>")}</p>`).join(`
`)}function Vt(e){const r=[],s=new Set;let a=0;for(const w of e.overlayWarnings??[])r.push({id:`diag_${++a}`,source:"overlay",severity:"warning",label:"\u6682\u5B58\u53E0\u52A0\u63D0\u793A",message:w});const u=Ve(e.virtualAsset.card,"name")||e.virtualAsset.avatar||"Alice",f=e.userName?.trim()||"User",v={stat_data:e.mockStatData,display_data:e.mockStatData,delta_data:{}},o=Ce(e.virtualAsset.card);let h=e.sampleMessage,C=0;for(const w of o){if(w.disabled||!(Array.isArray(w.placement)?w.placement:[me.AI_OUTPUT]).includes(me.AI_OUTPUT)||w.promptOnly&&!w.markdownOnly)continue;const b=_t(h,w);b.ok?(h=b.output,C++):r.push({id:`diag_${++a}`,source:"regex",severity:"error",label:`\u5C40\u90E8\u6B63\u5219\u300C${w.scriptName||w.id}\u300D`,message:b.error})}if(h=Me(h,u,f,v,s),h.includes("<%")){const w=Ne(h,v);h=w.output;for(const k of w.errors)r.push({id:`diag_${++a}`,source:"ejs",severity:"error",label:"\u793A\u4F8B\u6B63\u6587 EJS",message:k});for(const k of w.undefinedReads)s.add(k)}let p;if(typeof e.worldbookPreviewUid=="number"&&e.virtualAsset.worldbook){const w=Ee(e.virtualAsset.worldbook,e.worldbookPreviewUid);if(w){const k=e.virtualAsset.worldbook.entries[w],b=vt(k.content??"");for(const x of b.warnings)r.push({id:"diag_"+ ++a,source:"ejs",severity:"warning",label:"\u4E16\u754C\u4E66\u6761\u76EE #"+k.uid,message:x});const T=Me(b.body,u,f,v,s),g=Ne(T,v);p=g.output;for(const x of g.errors)r.push({id:`diag_${++a}`,source:"ejs",severity:"error",label:`\u4E16\u754C\u4E66\u6761\u76EE uid=${k.uid} EJS`,message:x});for(const x of g.undefinedReads)s.add(x)}}for(const w of s)r.push({id:`diag_${++a}`,source:"variable",severity:"warning",label:"\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6",message:`\u5F15\u7528\u4E86\u672A\u5B9A\u4E49\u7684\u53D8\u91CF\u8DEF\u5F84 \`${w}\``});const d=e.mvuState.activeTree?De(e.mvuState.activeTree,e.mockStatData):[];for(const w of d)r.push({id:`diag_${++a}`,source:"zod",severity:"warning",label:`Schema \u6821\u9A8C (${w.path})`,message:w.message});const V=St(h),E=V.some(w=>w.kind==="frontend_block"),_=V.some(w=>w.kind==="inline_html");return{processedText:h,segments:V,mode:E&&_?"mixed":E?"frontend":"inline",appliedRegexCount:C,diagnostics:r,undefinedVariableReads:Array.from(s),validationIssues:d,ejsEntryOutput:p}}function Te(e){if(e.activeTree){const r=ie(e.activeTree);if(r&&typeof r=="object"&&!Array.isArray(r))return r}return e.initVar.found&&Object.keys(e.initVar.data).length>0?R(e.initVar.data):{}}function Ct(e){const r=["\u6211\u5728\u9694\u79BB\u6C99\u76D2\u9884\u89C8\u72B6\u6001\u680F/\u5FAE\u754C\u9762\u65F6\u9047\u5230\u4E86\u4EE5\u4E0B\u95EE\u9898\uFF0C\u8BF7\u5E2E\u6211\u5B9A\u4F4D\u5E76\u7ED9\u51FA\u4FEE\u590D\u540E\u7684 `<cw_patch>` \u63D0\u6848\uFF1A",`- \u9884\u89C8\u89C6\u53E3\uFF1A${e.viewportLabel} (${e.viewportWidth==="auto"?"\u81EA\u9002\u5E94\u5BBD":`${e.viewportWidth}px`} \xD7 ${e.viewportHeight}px)`,`- \u9884\u89C8\u53E0\u52A0\u6001\uFF1A\u5F85\u5BA1 Diff ${e.overlaidDiffCount} \u9879\uFF0C\u672A\u4FDD\u5B58\u8349\u7A3F ${e.overlaidDraftCount} \u9879`];if(e.runtimeErrors.length>0){r.push("- \u6C99\u76D2\u8FD0\u884C\u65F6\u62A5\u9519\uFF1A");for(const a of e.runtimeErrors.slice(0,8))r.push(`  * ${a}`)}const s=e.diagnostics.filter(a=>a.source!=="variable");if(s.length>0){r.push("- \u5408\u6210/\u6821\u9A8C\u8BCA\u65AD\uFF1A");for(const a of s.slice(0,10))r.push(`  * [${a.label}] ${a.message}`)}return e.undefinedPaths.length>0&&r.push(`- \u6355\u83B7\u5230\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6\uFF1A${e.undefinedPaths.slice(0,12).map(a=>`\`${a}\``).join("\u3001")}`),e.userNote?.trim()?r.push(`- \u8865\u5145\u9700\u6C42\uFF1A${e.userNote.trim()}`):e.runtimeErrors.length===0&&s.length===0&&e.undefinedPaths.length===0&&r.push("- \u8BF7\u8FDB\u4E00\u6B65\u4F18\u5316\u8BE5\u89C6\u53E3\u4E0B\u7684\u6392\u7248\u7F8E\u89C2\u5EA6\u4E0E\u4FE1\u606F\u5BC6\u5EA6\uFF1A"),r.join(`
`)}const Et="allow-scripts",he="st_cw_sandbox_v1";function we(e){return JSON.stringify(e??null).replace(/</g,"\\u003c").replace(/>/g,"\\u003e").replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029")}function je(){return ot(12)}function Dt(e,r){const s=we(e),a=we(r);return`
(function() {
  'use strict';
  var PROTOCOL = ${we(he)};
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
`}const $t="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob:; style-src 'unsafe-inline' data: blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src blob:; form-action 'none';",Pt="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob: https:; style-src 'unsafe-inline' data: blob: https:; img-src data: blob: https:; font-src data: blob: https:; media-src data: blob: https:; connect-src https:; frame-src 'none'; child-src 'none'; worker-src blob:; form-action 'none';";function It(e){return e?Pt:$t}function At(e){return`<meta http-equiv="Content-Security-Policy" content="${It(e)}" />`}function Ot(e){const r=e.replace(/[^a-zA-Z0-9.-]/g,"")||"testingcf.jsdelivr.net";return[`<script src="https://${r}/npm/jquery@3.7.1/dist/jquery.min.js"><\/script>`,`<script src="https://${r}/npm/lodash@4.17.21/lodash.min.js"><\/script>`].join(`
`)}function ye(e){let r=e;for(;r.length>0;){const s=r.replace(/^[\s\uFEFF]+/,"");if(s!==r){r=s;continue}const a=r.match(/^<!--[\s\S]*?-->/);if(a){r=r.slice(a[0].length);continue}break}return r}function Nt(e){const r=[],s=/\b(lang|dir|class|style|data-[a-z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;let a;for(;(a=s.exec(e))!==null;){const u=a[1].toLowerCase(),f=(a[2]??a[3]??"").replace(/"/g,"&quot;");r.push(`${u}="${f}"`)}return r.join(" ")}function Re(e){let r=ye(e);const s=r.match(/^<!doctype\b[^>]*>/i);s&&(r=ye(r.slice(s[0].length)));let a="";const u=r.match(/^<html\b([^>]*)>/i);u&&(a=Nt(u[1]??""),r=ye(r.slice(u[0].length)));let f=!1;const v=r.match(/^<head\b[^>]*>/i);if(v){const o=/\/\s*>$/.test(v[0]);r=r.slice(v[0].length).replace(/^\r?\n/,""),f=!o}return{safeHtmlAttrs:a,openedTemplateHead:f,rest:r}}function Mt(e,r){const{safeHtmlAttrs:s,openedTemplateHead:a,rest:u}=Re(e),f=s?`<html ${s}>`:"<html>",v=/<\/html\s*>\s*$/i.test(u);if(a)return`<!DOCTYPE html>
${f}
<head>
${r}
${u}${v?"":`
</html>`}`;const o=`<!DOCTYPE html>
${f}
<head>
${r}
</head>
`;if(/<body\b/i.test(u))return`${o}${u}${v?"":`
</html>`}`;const h=u.replace(/<\/html\s*>\s*$/i,"").trimEnd();return`${o}<body>
${h}
</body>
</html>`}function Tt(e){const r=!!e.allowExternalCdn,s=At(r),a=r?Ot(e.cdnHost??"testingcf.jsdelivr.net"):"",u=`<script>${Dt(e.initialVariables,e.sessionToken)}<\/script>`,f=[s,a,u].filter(Boolean).join(`
`);if(e.segments.length===1&&e.segments[0].kind==="frontend_block")return Mt(e.segments[0].html,f);const v=e.segments.map(o=>{if(o.kind==="inline_html")return`<div class="cw-sb-inline">${o.html}</div>`;let h=Re(o.html).rest;return h=h.replace(/^<body\b[^>]*>/i,"").replace(/<\/html\s*>\s*$/i,"").replace(/<\/body\s*>\s*$/i,""),`<div class="cw-sb-frontend-frame">${h}</div>`});return["<!DOCTYPE html>","<html>","<head>",s,'<meta charset="utf-8" />','<meta name="viewport" content="width=device-width, initial-scale=1.0" />',"<style>",'html,body{margin:0;padding:0;background:#111622;color:#eef2f9;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC",sans-serif;font-size:14px;line-height:1.6;}',".cw-sb-root{padding:12px;display:flex;flex-direction:column;gap:10px;}",".cw-sb-inline p{margin:0 0 8px;}",".cw-sb-inline p:last-child{margin-bottom:0;}",".cw-sb-frontend-frame{border:1px solid rgba(109,139,255,0.28);border-radius:10px;overflow:hidden;background:#0c1018;}","</style>",a,u,"</head>","<body>",`<div class="cw-sb-root">${v.join(`
`)}</div>`,"</body>","</html>"].filter(Boolean).join(`
`)}class jt{getIframeWindow;token;handlers;extensionHandlers=new Map;disposed=!1;constructor(r,s,a={}){this.getIframeWindow=r,this.token=s,this.handlers=a,typeof window<"u"&&typeof window.addEventListener=="function"&&window.addEventListener("message",this.handleWindowMessage)}setSessionToken(r){this.token=r}registerExtensionHandler(r,s){this.extensionHandlers.set(r,s)}handleWindowMessage=r=>{if(this.disposed)return!1;const s=this.getIframeWindow();if(!s||r.source!==s)return!1;const a=r.data;if(!a||typeof a!="object"||a.protocol!==he||a.token!==this.token)return!1;const u=a.payload;if(a.namespace==="vars"&&a.action==="vars:update")return u&&u.stat_data&&typeof u.stat_data=="object"&&!Array.isArray(u.stat_data)&&this.handlers.onVarsUpdate?.(u.stat_data),!0;if(a.namespace==="diagnostics"){if(a.action==="diag:error"||a.action==="diag:console"){const f=typeof u?.message=="string"?u.message:"\u672A\u77E5\u6C99\u76D2\u811A\u672C\u9519\u8BEF";return this.handlers.onRuntimeError?.(f),!0}if(a.action==="diag:undefined_var"){const f=typeof u?.path=="string"?u.path:"";return f&&this.handlers.onUndefinedVarRead?.(f),!0}}if(a.namespace==="layout"&&a.action==="layout:resize"){const f=typeof u?.height=="number"&&Number.isFinite(u.height)?u.height:0;return f>0&&this.handlers.onResize?.(f),!0}return a.namespace==="extensions"&&(this.extensionHandlers.get(String(a.action??""))?.(a.payload),this.handlers.onExtensionEvent?.(String(a.action??""),a.payload)),!0};syncVariablesToSandbox(r){if(this.disposed)return!1;const s=this.getIframeWindow();if(!s)return!1;try{const a={protocol:he,token:this.token,namespace:"vars",action:"vars:sync",payload:{stat_data:JSON.parse(JSON.stringify(r))}};return s.postMessage(a,"*"),!0}catch{return!1}}dispose(){this.disposed||(this.disposed=!0,this.extensionHandlers.clear(),typeof window<"u"&&typeof window.removeEventListener=="function"&&window.removeEventListener("message",this.handleWindowMessage))}}const Rt={class:"st-cw-mock-field"},Ut={class:"st-cw-mock-field-head"},Ft={key:0,class:"st-cw-card-desc st-cw-ml-xs"},Bt={class:"st-cw-mono-hint"},Wt={key:0,class:"st-cw-toolbar-row"},Lt=["min","max","step","value"],Ht=["min","max","step","value"],Jt={key:1,class:"st-cw-inline-check"},zt=["checked"],Gt=["value"],Kt=["value"],qt=["value"],Zt={key:4,class:"st-cw-mock-nested"},Xt={key:5,class:"st-cw-mock-nested"},Yt={class:"st-cw-toolbar-row st-cw-justify-between"},Qt={class:"st-cw-badge st-cw-badge--accent"},ea=["onClick"],ta={class:"st-cw-toolbar-row"},aa=["disabled"],na={key:6,class:"st-cw-mock-nested"},sa={class:"st-cw-flex-1"},ra=["onClick"],oa=["value"],ia=Ie({name:"MockVarNodeEditor",__name:"MockVarNodeEditor",props:{node:{},modelValue:{},pathLabel:{}},emits:["update:modelValue"],setup(e,{emit:r}){const s=e,a=r,u=S(""),f=$(()=>s.modelValue&&typeof s.modelValue=="object"&&!Array.isArray(s.modelValue)?s.modelValue:{}),v=$(()=>Array.isArray(s.modelValue)?s.modelValue:[]),o=$(()=>{const k=Number(s.modelValue);return Number.isFinite(k)?k:typeof s.node.defaultValue=="number"?s.node.defaultValue:0}),h=$(()=>s.node.kind==="number"&&typeof s.node.min=="number"&&typeof s.node.max=="number"&&s.node.max>s.node.min);function C(k,b){a("update:modelValue",{...f.value,[k]:b})}function p(){const k=u.value.trim();if(!k)return;const b=s.node.valueNode?ie(s.node.valueNode):"";a("update:modelValue",{...f.value,[k]:b}),u.value=""}function d(k){const b={...f.value};delete b[k],a("update:modelValue",b)}function V(k,b){const T=[...v.value];T[k]=b,a("update:modelValue",T)}function E(){const k=s.node.itemNode?ie(s.node.itemNode):"";a("update:modelValue",[...v.value,k])}function _(k){const b=[...v.value];b.splice(k,1),a("update:modelValue",b)}function U(k){try{a("update:modelValue",JSON.parse(k))}catch{a("update:modelValue",k)}}const w=$(()=>{if(typeof s.modelValue=="string")return s.modelValue;try{return JSON.stringify(s.modelValue??null)}catch{return String(s.modelValue??"")}});return(k,b)=>{const T=it("MockVarNodeEditor",!0);return c(),m("div",Rt,[n("div",Ut,[n("span",null,[n("strong",null,y(e.pathLabel||e.node.key),1),e.node.description?(c(),m("span",Ft,y(e.node.description),1)):I("",!0)]),n("span",Bt,y(e.node.kind),1)]),e.node.kind==="number"?(c(),m("div",Wt,[h.value?(c(),m("input",{key:0,type:"range",class:"st-cw-range st-cw-flex-1",min:e.node.min,max:e.node.max,step:e.node.isInt?1:"any",value:o.value,onInput:b[0]||(b[0]=g=>a("update:modelValue",Number(g.target.value)))},null,40,Lt)):I("",!0),n("input",{type:"number",class:"st-cw-input st-cw-viewport-px",min:e.node.min,max:e.node.max,step:e.node.isInt?1:"any",value:o.value,onInput:b[1]||(b[1]=g=>a("update:modelValue",Number(g.target.value)))},null,40,Ht)])):e.node.kind==="boolean"?(c(),m("label",Jt,[n("input",{type:"checkbox",class:"st-cw-checkbox",checked:!!e.modelValue,onChange:b[2]||(b[2]=g=>a("update:modelValue",g.target.checked))},null,40,zt),n("span",null,y(e.modelValue?"true\uFF08\u5DF2\u5F00\u542F\uFF09":"false\uFF08\u5DF2\u5173\u95ED\uFF09"),1)])):e.node.kind==="enum"?(c(),m("select",{key:2,class:"st-cw-select",value:String(e.modelValue??e.node.enumValues?.[0]??""),onChange:b[3]||(b[3]=g=>a("update:modelValue",g.target.value))},[(c(!0),m(N,null,M(e.node.enumValues??[],g=>(c(),m("option",{key:g,value:g},y(g),9,Kt))),128))],40,Gt)):e.node.kind==="string"?(c(),m("input",{key:3,type:"text",class:"st-cw-input",value:String(e.modelValue??""),onInput:b[4]||(b[4]=g=>a("update:modelValue",g.target.value))},null,40,qt)):e.node.kind==="object"?(c(),m("div",Zt,[(c(!0),m(N,null,M(e.node.children??[],g=>(c(),Z(T,{key:g.id,node:g,"model-value":f.value[g.key],"onUpdate:modelValue":x=>C(g.key,x)},null,8,["node","model-value","onUpdate:modelValue"]))),128))])):e.node.kind==="record"?(c(),m("div",Xt,[(c(!0),m(N,null,M(f.value,(g,x)=>(c(),m("div",{key:String(x),class:"st-cw-zod-node st-cw-pad-sm"},[n("div",Yt,[n("span",Qt,y(x),1),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--danger",onClick:F=>d(String(x))}," \u5220\u9664\u952E ",8,ea)]),e.node.valueNode?(c(),Z(T,{key:0,node:e.node.valueNode,"path-label":String(x),"model-value":g,"onUpdate:modelValue":F=>C(String(x),F)},null,8,["node","path-label","model-value","onUpdate:modelValue"])):I("",!0)]))),128)),n("div",ta,[z(n("input",{"onUpdate:modelValue":b[5]||(b[5]=g=>u.value=g),type:"text",class:"st-cw-input st-cw-flex-1",placeholder:"\u65B0\u589E\u52A8\u6001\u952E\u540D\uFF08\u5982\uFF1A\u89D2\u8272B\uFF09",onKeyup:lt(p,["enter"])},null,544),[[le,u.value]]),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",disabled:!u.value.trim(),onClick:p}," + \u6DFB\u52A0\u952E ",8,aa)])])):e.node.kind==="array"?(c(),m("div",na,[(c(!0),m(N,null,M(v.value,(g,x)=>(c(),m("div",{key:x,class:"st-cw-toolbar-row st-cw-align-start"},[n("div",sa,[e.node.itemNode?(c(),Z(T,{key:0,node:e.node.itemNode,"path-label":`#${x}`,"model-value":g,"onUpdate:modelValue":F=>V(x,F)},null,8,["node","path-label","model-value","onUpdate:modelValue"])):I("",!0)]),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--danger",onClick:F=>_(x)}," \u5220 ",8,ra)]))),128)),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:E}," + \u6DFB\u52A0\u5143\u7D20 ")])):(c(),m("input",{key:7,type:"text",class:"st-cw-input st-cw-code-textarea",value:w.value,onChange:b[6]||(b[6]=g=>U(g.target.value))},null,40,oa))])}}}),la={class:"st-cw-panel"},da={key:1,class:"st-cw-panel-scroll"},ua={class:"st-cw-card"},ca={class:"st-cw-toolbar-row st-cw-justify-between"},fa={class:"st-cw-toolbar-row"},ma={key:0,class:"st-cw-badge st-cw-badge--accent"},pa={key:1,class:"st-cw-badge st-cw-badge--warn"},va={class:"st-cw-toolbar-row"},ga=["disabled"],ba={class:"st-cw-chip-row"},ha={class:"st-cw-toolbar-row st-cw-toolbar-row--wrap st-cw-mt-xs"},wa={class:"st-cw-inline-check"},ya={class:"st-cw-inline-check"},ka={class:"st-cw-inline-check",title:"\u9ED8\u8BA4\u5173\u95ED\u4EE5\u4FDD\u6301\u79BB\u7EBF\u6781\u901F\u4E0E\u6700\u5C0F\u5916\u90E8\u4F9D\u8D56\uFF1B\u82E5\u72B6\u6001\u680F\u4F9D\u8D56\u5916\u90E8 jQuery/Lodash/Vue/Tailwind CDN \u53EF\u6309\u9700\u5F00\u542F"},_a={class:"st-cw-card"},xa={class:"st-cw-viewport-bar"},Sa=["onClick"],Va={class:"st-cw-toolbar-row"},Ca=["value"],Ea=["value"],Da={key:0,class:"st-cw-badge st-cw-badge--accent"},$a=["sandbox","srcdoc"],Pa={key:0,class:"st-cw-card"},Ia={class:"st-cw-preview-item-body"},Aa={class:"st-cw-card st-cw-preview-diagnostics"},Oa={class:"st-cw-toolbar-row st-cw-justify-between"},Na={class:"st-cw-toolbar-row"},Ma={class:"st-cw-card-desc"},Ta={key:0,class:"st-cw-audit-list"},ja={class:"st-cw-toolbar-row"},Ra=["disabled"],Ua={class:"st-cw-mock-panel"},Fa={key:0,class:"st-cw-badge st-cw-badge--danger st-cw-ml-xs"},Ba={key:1,class:"st-cw-badge st-cw-badge--success st-cw-ml-xs"},Wa={class:"st-cw-toolbar-row st-cw-mt-sm st-cw-justify-between"},La={class:"st-cw-toolbar-row"},Ha={key:0,class:"st-cw-audit-list st-cw-mt-sm"},Ja={key:1,class:"st-cw-field st-cw-mt-sm"},za={key:0,class:"st-cw-card-desc st-cw-text-danger"},Ga={key:2,class:"st-cw-mock-grid"},Ka={key:3,class:"st-cw-card-desc st-cw-mt-sm"},qa={class:"st-cw-mock-panel"},Za={class:"st-cw-form-grid st-cw-mt-sm"},Xa={class:"st-cw-field"},Ya=["value"],Qa=["value"],en={class:"st-cw-field"},tn=["value"],an=["value"],nn={class:"st-cw-field st-cw-field--full"},sn={key:0,class:"st-cw-field st-cw-field--full"},rn={class:"st-cw-preview-item-body st-cw-max-h-md"},on=Ie({__name:"SandboxPreviewPane",props:{store:{},isDualPane:{type:Boolean}},emits:["open-card-picker","open-diff","open-audition","open-mvu","insert-to-chat","send-to-chat"],setup(e,{expose:r,emit:s}){const a=e,u=s,f=$(()=>a.store.config.promptPacks.find(i=>i.id===ft)??null),v=$(()=>a.store.config.promptPacks.find(i=>i.id===mt)??null),o=S(!0),h=S(!0),C=$({get:()=>!!a.store.mvuCdnPreference.value.allowSandboxCdn,set:i=>{a.store.updateMvuCdnPreference({allowSandboxCdn:i})}}),p=[{id:"auto",label:"\u81EA\u9002\u5E94",width:"auto",height:480},{id:"desktop",label:"\u684C\u9762 960\xD7640",width:960,height:640},{id:"tablet",label:"\u5E73\u677F 768\xD71024",width:768,height:1024},{id:"mobile",label:"\u624B\u673A 390\xD7844",width:390,height:844}],d=S("auto"),V=S(960),E=S(640),_=S(420),U=S(null),w=S(640);function k(i){d.value=i;const t=p.find(l=>l.id===i);t&&typeof t.width=="number"&&(V.value=t.width,E.value=t.height)}function b(i){const t=Number(i);Number.isFinite(t)&&(V.value=Math.max(240,Math.min(2400,Math.round(t))),d.value="custom")}function T(i){const t=Number(i);Number.isFinite(t)&&(E.value=Math.max(200,Math.min(2400,Math.round(t))),d.value="custom")}const g=$(()=>d.value==="auto"?"auto":Math.max(240,Math.min(2400,V.value||960))),x=$(()=>d.value==="auto"?Math.max(300,Math.min(1400,_.value+16)):Math.max(200,Math.min(2400,E.value||640))),F=$(()=>d.value==="custom"?"\u81EA\u5B9A\u4E49\u5C3A\u5BF8":p.find(i=>i.id===d.value)?.label??"\u81EA\u9002\u5E94"),Q=$(()=>{if(g.value==="auto")return 1;const i=Math.max(240,w.value-24);return g.value<=i?1:Math.max(.25,Math.min(1,i/g.value))}),Ue=$(()=>{if(g.value==="auto")return{width:"100%",height:`${x.value}px`};const i=Q.value;return{width:`${Math.round(g.value*i)}px`,height:`${Math.round(x.value*i)}px`}}),Fe=$(()=>{if(g.value==="auto")return{width:"100%",height:`${x.value}px`,transform:"none"};const i=Q.value;return{width:`${g.value}px`,height:`${x.value}px`,transform:i<1?`scale(${i})`:"none"}}),ke=S(de[0].id),G=S(de[0].content),q=S(null),ue=S("");function Be(i){if(ke.value=i,i==="__first_mes__"){const l=D.value?.virtualAsset??a.store.boundAsset.value;G.value=l?Ve(l.card,"first_mes"):"";return}const t=de.find(l=>l.id===i);t&&(G.value=t.content)}const D=S(null),O=S(null),P=S({}),ee=S(!1),B=S("{}"),K=S(null),W=S([]),L=S([]),te=S(""),_e=S(null),ae=S(null),xe=S(je());let ce=null,H=null,j=null,ne=null;const se=$(()=>{const i=D.value?.mvuState.activeTree;return i?De(i,P.value):[]}),We=$(()=>D.value?pt(D.value.virtualAsset):[]),Le=$(()=>{const i=new Set;for(const t of O.value?.undefinedVariableReads??[])i.add(t);for(const t of L.value)i.add(t);return[...i]}),re=$(()=>(O.value?.diagnostics.length??0)+W.value.length+L.value.length);function He(i=!1){const t=a.store.boundAsset.value;if(!t){D.value=null,O.value=null,te.value="",ce=null;return}const l=new Set;for(const oe of a.store.stagingDiffItems.value)(oe.op.kind==="card_script_update"||oe.op.kind==="card_script_delete")&&a.store.isCardScriptUnlocked(t.avatar,oe.op.id)&&l.add(oe.op.id);const A=wt(t,{overlayStagedDiff:o.value,stagedDiffItems:a.store.stagingDiffItems.value,overlayUnsavedDraft:h.value,unsavedDraft:a.store.assetEditorDraft,unlockedScriptIds:l});D.value=A,(ce!==t.avatar||i)&&(ce=t.avatar,P.value=Te(A.mvuState),B.value=JSON.stringify(P.value,null,2))}function J(i={}){if(a.store.isGenerating.value)return;He(!1);const t=D.value;if(!t)return;const l=Vt({virtualAsset:t.virtualAsset,mvuState:t.mvuState,sampleMessage:G.value,mockStatData:P.value,worldbookPreviewUid:q.value,overlayWarnings:t.overlayWarnings});if(O.value=l,i.reloadIframe!==!1){ae.value=null,W.value=[],L.value=[];const A=je();xe.value=A,j?.setSessionToken(A),te.value=Tt({segments:l.segments,initialVariables:{stat_data:R(P.value)},sessionToken:A,allowExternalCdn:C.value,cdnHost:a.store.mvuCdnPreference.value.cdnHost})}}function fe(i=180){a.store.isGenerating.value||(H!==null&&clearTimeout(H),H=setTimeout(()=>{H=null,J({reloadIframe:!0})},i))}function Je(i,t){P.value={...P.value,[i]:t},B.value=JSON.stringify(P.value,null,2),j?.syncVariablesToSandbox(P.value),(O.value?.mode!=="frontend"||q.value!==null)&&fe(140)}function ze(){const i=D.value;if(!i)return;const t=i.mvuState.activeTree?ie(i.mvuState.activeTree):Te(i.mvuState);P.value=R(t&&typeof t=="object"?t:{}),B.value=JSON.stringify(P.value,null,2),K.value=null,j?.syncVariablesToSandbox(P.value),J({reloadIframe:!0})}function Ge(){K.value=null;try{const i=JSON.parse(B.value);if(!i||typeof i!="object"||Array.isArray(i)){K.value="Mock \u53D8\u91CF JSON \u6839\u8282\u70B9\u5FC5\u987B\u662F\u666E\u901A\u5BF9\u8C61 { ... }\u3002";return}P.value=i,j?.syncVariablesToSandbox(P.value),J({reloadIframe:!0})}catch(i){K.value=`JSON \u89E3\u6790\u5931\u8D25\uFF1A${i instanceof Error?i.message:String(i)}`}}function Se(i){const t=Ct({viewportLabel:F.value,viewportWidth:g.value,viewportHeight:x.value,overlaidDiffCount:D.value?.overlaidDiffCount??0,overlaidDraftCount:D.value?.overlaidDraftCount??0,diagnostics:O.value?.diagnostics??[],runtimeErrors:W.value,undefinedPaths:Le.value,userNote:ue.value});u(i?"send-to-chat":"insert-to-chat",t)}return dt(()=>{j=new jt(()=>_e.value?.contentWindow??null,xe.value,{onVarsUpdate(i){P.value=R(i),B.value=JSON.stringify(P.value,null,2),J({reloadIframe:!1})},onRuntimeError(i){W.value.includes(i)||(W.value=[...W.value,i].slice(0,20))},onUndefinedVarRead(i){L.value.includes(i)||(L.value=[...L.value,i].slice(0,30))},onResize(i){Number.isFinite(i)&&i>40&&(_.value=Math.round(i))}}),j.registerExtensionHandler("ext:slash_command",i=>{const t=gt(i);t!==null&&(ae.value=t)}),U.value&&(w.value=U.value.clientWidth||640,typeof ResizeObserver<"u"&&(ne=new ResizeObserver(i=>{for(const t of i)t.contentRect.width>0&&(w.value=t.contentRect.width)}),ne.observe(U.value))),J({reloadIframe:!0})}),ut(()=>{H!==null&&(clearTimeout(H),H=null),j?.dispose(),j=null,ne?.disconnect(),ne=null,te.value=""}),Ae(()=>[a.store.boundAsset.value?.avatar,a.store.boundAsset.value?.cardFingerprint,a.store.boundAsset.value?.worldbookFingerprint,o.value,h.value,C.value,a.store.stagingDiffItems.value.map(i=>`${i.id}:${i.selected}:${i.status}:${i.updatedAt}`).join("|"),a.store.assetEditorDraft.mvuSchemaDraft.draftCode,a.store.assetEditorDraft.rxDraftForm.replaceString,a.store.assetEditorDraft.rxDraftForm.findRegex,a.store.assetEditorDraft.rxDraftForm.disabled,a.store.assetEditorDraft.wbDraftForm.content,a.store.assetEditorDraft.scriptDraftForm.content,q.value,a.store.isGenerating.value],([,,,,,,,,,,,,,,i])=>{i||fe(180)}),Ae(G,()=>{a.store.isGenerating.value||fe(220)}),r({rebuildPreviewScene:J,getBridgeController:()=>j}),(i,t)=>(c(),m("section",la,[e.store.boundAsset.value?(c(),m("div",da,[n("div",ua,[n("div",ca,[n("div",fa,[t[20]||(t[20]=n("strong",null,"\u{1F441}\uFE0F \u72B6\u6001\u680F\u4E0E\u5FAE\u754C\u9762\u9694\u79BB\u6C99\u76D2",-1)),t[21]||(t[21]=n("span",{class:"st-cw-badge st-cw-badge--success",title:"\u4E25\u683C\u9694\u79BB sandbox='allow-scripts'\uFF08\u65E0 allow-same-origin\uFF09\uFF0C\u9884\u89C8\u811A\u672C\u65E0\u6CD5\u89E6\u78B0\u5BBF\u4E3B\u9152\u9986\u4E0A\u4E0B\u6587"}," \u9694\u79BB\u6C99\u76D2 ",-1)),D.value&&D.value.overlaidDiffCount>0?(c(),m("span",ma," \u5DF2\u53E0\u52A0 "+y(D.value.overlaidDiffCount)+" \u9879\u5F85\u5BA1\u63D0\u6848 ",1)):I("",!0),D.value&&D.value.overlaidDraftCount>0?(c(),m("span",pa," \u5DF2\u53E0\u52A0 "+y(D.value.overlaidDraftCount)+" \u9879\u672A\u4FDD\u5B58\u8349\u7A3F ",1)):I("",!0)]),n("div",va,[n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[1]||(t[1]=l=>u("open-audition"))}," \u{1F9EA} \u8FDB\u5165\u8BD5\u6F14 "),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[2]||(t[2]=l=>u("open-diff"))}," \u2696\uFE0F \u67E5\u770B\u63D0\u6848 ("+y(e.store.pendingDiffCount.value)+") ",1),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[3]||(t[3]=l=>u("open-mvu"))}," \u{1F9EC} MVU "),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",disabled:e.store.isGenerating.value,onClick:t[4]||(t[4]=l=>J({reloadIframe:!0}))}," \u21BB \u5237\u65B0\u9884\u89C8 ",8,ga)])]),n("div",ba,[f.value?(c(),m("button",{key:0,type:"button",class:X(["st-cw-pack-chip",{"st-cw-pack-chip--on":f.value.enabled}]),onClick:t[5]||(t[5]=l=>e.store.togglePackEnabled(f.value.id))},[n("span",null,y(f.value.enabled?"\u2713":"\u25CB"),1),n("span",null,"\u79EF\u6728\uFF1A"+y(f.value.name),1)],2)):I("",!0),v.value?(c(),m("button",{key:1,type:"button",class:X(["st-cw-pack-chip",{"st-cw-pack-chip--on":v.value.enabled}]),onClick:t[6]||(t[6]=l=>e.store.togglePackEnabled(v.value.id))},[n("span",null,y(v.value.enabled?"\u2713":"\u25CB"),1),n("span",null,"\u79EF\u6728\uFF1A"+y(v.value.name),1)],2)):I("",!0)]),n("div",ha,[n("label",wa,[z(n("input",{"onUpdate:modelValue":t[7]||(t[7]=l=>o.value=l),type:"checkbox",class:"st-cw-checkbox"},null,512),[[ve,o.value]]),t[22]||(t[22]=n("span",null,"\u53E0\u52A0\u5DF2\u52FE\u9009\u5F85\u5BA1\u63D0\u6848\uFF08\u96F6\u5199\u5165\u5373\u65F6\u9884\u89C8\uFF09",-1))]),n("label",ya,[z(n("input",{"onUpdate:modelValue":t[8]||(t[8]=l=>h.value=l),type:"checkbox",class:"st-cw-checkbox"},null,512),[[ve,h.value]]),t[23]||(t[23]=n("span",null,"\u53E0\u52A0\u5F53\u524D\u672A\u4FDD\u5B58\u8349\u7A3F",-1))]),n("label",ka,[z(n("input",{"onUpdate:modelValue":t[9]||(t[9]=l=>C.value=l),type:"checkbox",class:"st-cw-checkbox"},null,512),[[ve,C.value]]),t[24]||(t[24]=n("span",null,"\u5141\u8BB8\u6C99\u76D2\u52A0\u8F7D\u5916\u90E8 CDN \u5E93",-1))])])]),n("div",_a,[n("div",xa,[(c(),m(N,null,M(p,l=>n("button",{key:l.id,type:"button",class:X(["st-cw-btn st-cw-btn--sm",{"st-cw-btn--primary":d.value===l.id}]),onClick:A=>k(l.id)},y(l.label),11,Sa)),64)),n("div",Va,[t[25]||(t[25]=n("span",{class:"st-cw-card-desc"},"\u81EA\u5B9A\u4E49 px:",-1)),n("input",{type:"number",class:"st-cw-input st-cw-viewport-px","aria-label":"\u81EA\u5B9A\u4E49\u89C6\u53E3\u5BBD\u5EA6",min:"240",max:"2400",value:V.value,onInput:t[10]||(t[10]=l=>b(l.target.value))},null,40,Ca),t[26]||(t[26]=n("span",null,"\xD7",-1)),n("input",{type:"number",class:"st-cw-input st-cw-viewport-px","aria-label":"\u81EA\u5B9A\u4E49\u89C6\u53E3\u9AD8\u5EA6",min:"200",max:"2400",value:E.value,onInput:t[11]||(t[11]=l=>T(l.target.value))},null,40,Ea),Q.value<1?(c(),m("span",Da," \u7F29\u653E "+y(Math.round(Q.value*100))+"% ",1)):I("",!0)])])]),n("div",{ref_key:"stageRef",ref:U,class:"st-cw-viewport-stage"},[n("div",{class:"st-cw-viewport-scaler",style:ge(Ue.value)},[n("div",{class:"st-cw-viewport-frame",style:ge(Fe.value)},[n("iframe",{ref_key:"iframeRef",ref:_e,class:"st-cw-sandbox-iframe",style:ge({height:`${x.value}px`}),sandbox:Oe(Et),srcdoc:te.value,title:"\u72B6\u6001\u680F\u4E0E\u5FAE\u754C\u9762\u9694\u79BB\u6C99\u76D2\u9884\u89C8"},null,12,$a)],4)],4)],512),ae.value!==null?(c(),m("div",Pa,[t[27]||(t[27]=n("strong",null,"\u6C99\u76D2\u586B\u8BCD\u9884\u89C8 \xB7 \u672A\u53D1\u9001\u5230\u9152\u9986",-1)),n("pre",Ia,y(ae.value),1)])):I("",!0),n("div",Aa,[n("div",Oa,[n("div",Na,[t[28]||(t[28]=n("strong",null,"\u{1F50D} \u9884\u89C8\u8BCA\u65AD\u4E0E\u4E00\u952E\u53CD\u9988 AI",-1)),n("span",{class:X(["st-cw-badge",re.value>0?"st-cw-badge--danger":"st-cw-badge--success"])},y(re.value>0?`${re.value} \u9879\u8BCA\u65AD`:"\u8FD0\u884C\u6B63\u5E38"),3)]),n("span",Ma," \u6A21\u5F0F\uFF1A"+y(O.value?.mode==="frontend"?"\u524D\u7AEF\u754C\u9762\u5757":O.value?.mode==="mixed"?"\u6DF7\u5408\u6E32\u67D3":"\u5185\u8054\u6587\u672C/\u5B8F")+" \xB7 \u5DF2\u5E94\u7528 "+y(O.value?.appliedRegexCount??0)+" \u6761\u663E\u793A\u6B63\u5219 ",1)]),re.value>0?(c(),m("div",Ta,[(c(!0),m(N,null,M(W.value,(l,A)=>(c(),m("div",{key:`rt_${A}`,class:"st-cw-audit-item st-cw-audit-item--error"},[t[29]||(t[29]=n("strong",null,"[\u6C99\u76D2\u811A\u672C\u5F02\u5E38]",-1)),Y(" "+y(l),1)]))),128)),(c(!0),m(N,null,M(O.value?.diagnostics??[],l=>(c(),m("div",{key:l.id,class:X(["st-cw-audit-item",l.severity==="error"?"st-cw-audit-item--error":"st-cw-audit-item--warn"])},[n("strong",null,"["+y(l.label)+"]",1),Y(" "+y(l.message),1)],2))),128)),(c(!0),m(N,null,M(L.value,l=>(c(),m("div",{key:`u_${l}`,class:"st-cw-audit-item st-cw-audit-item--warn"},[t[30]||(t[30]=n("strong",null,"[\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6]",-1)),t[31]||(t[31]=Y(" \u6C99\u76D2\u4EE3\u7801\u5C1D\u8BD5\u8BFB\u53D6 ",-1)),n("code",null,y(l),1)]))),128))])):I("",!0),n("div",ja,[z(n("input",{"onUpdate:modelValue":t[12]||(t[12]=l=>ue.value=l),type:"text",class:"st-cw-input st-cw-flex-1",placeholder:"\u8865\u5145\u6837\u5F0F/\u5E03\u5C40\u5FAE\u8C03\u8981\u6C42\uFF08\u9009\u586B\uFF0C\u4F8B\u5982\uFF1A\u628A\u597D\u611F\u5EA6\u8FDB\u5EA6\u6761\u6539\u6210\u5706\u89D2\u6E10\u53D8\uFF09"},null,512),[[le,ue.value]]),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[13]||(t[13]=l=>Se(!1))}," \u586B\u5165\u5BF9\u8BDD\u5FAE\u8C03 "),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",disabled:e.store.isGenerating.value||!!e.store.boundAssetBlockReason.value,onClick:t[14]||(t[14]=l=>Se(!0))}," \u5E26\u9884\u89C8\u95EE\u9898\u76F4\u63A5\u53D1\u7ED9 AI ",8,Ra)])]),n("details",Ua,[n("summary",null,[n("span",null,[t[32]||(t[32]=Y(" \u{1F39B}\uFE0F Mock \u53D8\u91CF\u63A7\u5236\u53F0 ",-1)),se.value.length>0?(c(),m("span",Fa," Zod \u6821\u9A8C\u5F02\u5E38 "+y(se.value.length),1)):D.value?.mvuState.activeTree?(c(),m("span",Ba," Schema \u6821\u9A8C\u901A\u8FC7 ")):I("",!0)]),t[33]||(t[33]=n("span",{class:"st-cw-card-desc"},"\u5C55\u5F00\u8C03\u8282\u6D4B\u8BD5\u53D8\u91CF",-1))]),n("div",Wa,[n("div",La,[n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:ze}," \u91CD\u7F6E\u4E3A Schema \u9ED8\u8BA4\u503C "),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--ghost",onClick:t[15]||(t[15]=l=>ee.value=!ee.value)},y(ee.value?"\u6536\u8D77 JSON \u89C6\u56FE":"JSON \u7F16\u8F91"),1)])]),se.value.length>0?(c(),m("div",Ha,[(c(!0),m(N,null,M(se.value,(l,A)=>(c(),m("div",{key:A,class:"st-cw-audit-item st-cw-audit-item--error"},[n("code",null,y(l.path),1),Y("\uFF1A"+y(l.message),1)]))),128))])):I("",!0),ee.value?(c(),m("div",Ja,[z(n("textarea",{"onUpdate:modelValue":t[16]||(t[16]=l=>B.value=l),class:"st-cw-textarea st-cw-code-textarea",rows:"6"},null,512),[[le,B.value]]),K.value?(c(),m("div",za,y(K.value),1)):I("",!0),n("div",{class:"st-cw-toolbar-row"},[n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",onClick:Ge}," \u5E94\u7528 Mock JSON ")])])):D.value?.mvuState.activeTree?.children?.length?(c(),m("div",Ga,[(c(!0),m(N,null,M(D.value.mvuState.activeTree.children,l=>(c(),Z(ia,{key:l.id,node:l,"model-value":P.value[l.key],"onUpdate:modelValue":A=>Je(l.key,A)},null,8,["node","model-value","onUpdate:modelValue"]))),128))])):(c(),m("p",Ka," \u5F53\u524D\u672A\u68C0\u6D4B\u5230 Schema \u6216 [InitVar] \u53D8\u91CF\u6811\uFF0C\u53EF\u70B9\u51FB\u300CJSON \u7F16\u8F91\u300D\u624B\u52A8\u8F93\u5165\u6D4B\u8BD5\u53D8\u91CF\uFF0C\u6216\u524D\u5F80\u300CMVU \u5DE5\u574A\u300D\u751F\u6210\u811A\u624B\u67B6\u3002 "))]),n("details",qa,[t[40]||(t[40]=n("summary",null,[n("span",null,"\u{1F4DD} \u793A\u4F8B\u6D88\u606F\u4E0E\u4E16\u754C\u4E66 EJS \u6761\u4EF6\u9884\u89C8"),n("span",{class:"st-cw-card-desc"},"\u5C55\u5F00\u53EF\u81EA\u7531\u7F16\u8F91\u6D4B\u8BD5\u6587\u672C")],-1)),n("div",Za,[n("div",Xa,[t[35]||(t[35]=n("label",null,"\u793A\u4F8B\u6D88\u606F\u6A21\u677F",-1)),n("select",{class:"st-cw-select",value:ke.value,onChange:t[17]||(t[17]=l=>Be(l.target.value))},[(c(!0),m(N,null,M(Oe(de),l=>(c(),m("option",{key:l.id,value:l.id},y(l.label),9,Qa))),128)),t[34]||(t[34]=n("option",{value:"__first_mes__"},"\u5F53\u524D\u89D2\u8272\u4E3B\u5F00\u573A\u767D",-1))],40,Ya)]),n("div",en,[t[37]||(t[37]=n("label",null,"\u4E16\u754C\u4E66\u6761\u76EE EJS \u5C55\u5F00\u9884\u89C8\uFF08\u9009\u586B\uFF09",-1)),n("select",{class:"st-cw-select",value:q.value??"",onChange:t[18]||(t[18]=l=>q.value=l.target.value===""?null:Number(l.target.value))},[t[36]||(t[36]=n("option",{value:""},"-- \u4E0D\u9884\u89C8\u4E16\u754C\u4E66\u6761\u76EE --",-1)),(c(!0),m(N,null,M(We.value,l=>(c(),m("option",{key:l.uid,value:l.uid}," #"+y(l.uid)+" "+y(l.comment||"\u672A\u547D\u540D\u6761\u76EE"),9,an))),128))],40,tn)]),n("div",nn,[t[38]||(t[38]=n("label",null,"\u6D4B\u8BD5\u6D88\u606F\u6B63\u6587\uFF08\u652F\u6301 <StatusPlaceHolderImpl/>\u3001<forum> \u4E0E\u81EA\u5B9A\u4E49\u6807\u7B7E\uFF09",-1)),z(n("textarea",{"onUpdate:modelValue":t[19]||(t[19]=l=>G.value=l),class:"st-cw-textarea st-cw-code-textarea",rows:"5"},null,512),[[le,G.value]])]),O.value?.ejsEntryOutput!==void 0?(c(),m("div",sn,[t[39]||(t[39]=n("label",null,"\u4E16\u754C\u4E66\u6761\u76EE\u8F7B\u91CF EJS \u5C55\u5F00\u7ED3\u679C",-1)),n("pre",rn,y(O.value.ejsEntryOutput),1)])):I("",!0)])])])):(c(),Z(ht,{key:0,title:"\u672A\u7ED1\u5B9A\u89D2\u8272\u5361",description:"\u9009\u62E9\u4E00\u5F20\u89D2\u8272\u5361\u540E\uFF0C\u5373\u53EF\u5728\u9694\u79BB\u6C99\u76D2\u4E2D\u5B9E\u65F6\u9884\u89C8\u72B6\u6001\u680F\u3001\u5FAE\u754C\u9762\u4E0E\u5F85\u5BA1\u63D0\u6848\u6548\u679C\u3002","is-dual-pane":e.isDualPane},{actions:ct(()=>[n("button",{type:"button",class:"st-cw-btn st-cw-btn--primary",onClick:t[0]||(t[0]=l=>u("open-card-picker"))}," \u9009\u62E9\u89D2\u8272\u5361 ")]),_:1},8,["is-dual-pane"]))]))}});export{on as default};
