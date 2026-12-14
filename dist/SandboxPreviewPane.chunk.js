import{g as Ve,b as Ce,R as pe,X as De,Z as Ee,_ as oe,L as j,$ as Ke,a0 as qe,a1 as Ze,a2 as Xe,I as Ye,J as Pe,B as Qe,a3 as et,c as tt,C as at,Q as me,D as nt,a4 as $e,a5 as st,G as rt,a6 as ot,d as Ie,a7 as it,e as c,f,h as n,t as y,i as I,F as N,r as M,s as ie,k as G,v as le,a8 as lt,z as S,A as P,o as dt,a9 as ut,w as Ae,n as X,m as ve,j as U,aa as ge,u as Oe,ab as ct,ac as ft,E as pt}from"./workbenchMount.chunk.js";import{p as mt,a as vt}from"./templateDirectives.chunk.js";import{e as Ne,g as gt}from"./mvuPathAuditor.chunk.js";const de=[{id:"status_placeholder",label:"\u6807\u51C6\u6B63\u6587 + \u72B6\u6001\u680F\u5360\u4F4D\u7B26",content:["\u591C\u8272\u5FAE\u51C9\uFF0C\u7A97\u5916\u7EC6\u96E8\u8F7B\u6572\u7740\u73BB\u7483\u3002\u5979\u653E\u4E0B\u624B\u4E2D\u7684\u8336\u676F\uFF0C\u62AC\u773C\u671B\u5411\u4F60\uFF0C\u5507\u89D2\u6D6E\u8D77\u4E00\u4E1D\u82E5\u6709\u4F3C\u65E0\u7684\u7B11\u610F\u3002","","<StatusPlaceHolderImpl/>"].join(`
`)},{id:"update_and_status",label:"\u542B <UpdateVariable> + \u72B6\u6001\u680F",content:["\u300C\u539F\u6765\u4F60\u8FD8\u8BB0\u5F97\u8FD9\u4EF6\u4E8B\u5440\u3002\u300D\u5979\u8F7B\u8F7B\u62E8\u5F00\u989D\u524D\u788E\u53D1\uFF0C\u795E\u60C5\u660E\u663E\u67D4\u548C\u4E86\u4E0B\u6765\u3002","","<UpdateVariable>","<Analysis>","\u5BF9\u8BDD\u6C1B\u56F4\u878D\u6D3D\uFF0C\u597D\u611F\u5EA6\u5C0F\u5E45\u63D0\u5347\u3002","</Analysis>","_.add('\u89D2\u8272.\u597D\u611F\u5EA6', 3);","_.set('\u89D2\u8272.\u5FC3\u60C5', '\u5F00\u5FC3');","</UpdateVariable>","<StatusPlaceHolderImpl/>"].join(`
`)},{id:"forum_micro_ui",label:"\u5FAE\u754C\u9762\u793A\u4F8B (<forum>)",content:["\u5979\u628A\u624B\u673A\u9012\u7ED9\u4F60\uFF0C\u5C4F\u5E55\u4E0A\u6B63\u663E\u793A\u7740\u6821\u56ED\u533F\u540D\u8BBA\u575B\u521A\u5237\u65B0\u51FA\u6765\u7684\u70ED\u5E16\u3002","","<forum>","title: \u3010\u70ED\u8BAE\u3011\u4ECA\u665A\u56FE\u4E66\u9986\u4E09\u697C\u662F\u4E0D\u662F\u53C8\u505C\u7535\u4E86\uFF1F","author: \u533F\u540D\u540C\u5B66A | replies: 12","content: \u521A\u8DEF\u8FC7\u770B\u5230\u6709\u4EBA\u63D0\u7740\u94F6\u706F\u8D70\u8FC7\u53BB\uFF0C\u6C14\u6C1B\u76F4\u63A5\u62C9\u6EE1\u2026\u2026","</forum>"].join(`
`)}];function bt(e,r={}){let s=j(e.card),a=e.worldbook?j(e.worldbook):null;const u=[];let p=0,v=0;if(r.overlayStagedDiff&&Array.isArray(r.stagedDiffItems)){const m=r.stagedDiffItems.filter(d=>d.selected&&d.status!=="applied");if(m.length>0)for(const d of m){const V=Ke(d,s,a,e.primaryWorldbookName,e.avatar,r.unlockedScriptIds);if(V){u.push(`\u5F85\u5BA1\u63D0\u6848\u300C${d.summary}\u300D\u5DF2\u8DF3\u8FC7\u9884\u89C8\u53E0\u52A0\uFF1A${V.reason}`);continue}const D=!a&&e.primaryWorldbookStatus==="none"&&!e.primaryWorldbookName&&d.op.kind==="worldbook_add",x=qe(e.avatar,[d],s,D?{entries:{}}:a);x.ok?(s=x.nextCard,a=x.nextWorldbook,p++):u.push(`\u5F85\u5BA1\u63D0\u6848\u300C${d.summary}\u300D\u65E0\u6CD5\u53E0\u52A0\u5230\u9884\u89C8\uFF1A${x.error}`)}}const o=r.overlayUnsavedDraft?r.unsavedDraft:null;if(o){if(s.data||(s.data={}),s.data.extensions||(s.data.extensions={}),o.cardDraft&&o.cardBaseline&&(o.cardDraft.first_mes!==o.cardBaseline.first_mes&&(s.first_mes=o.cardDraft.first_mes,s.data.first_mes=o.cardDraft.first_mes,v++),o.cardDraft.description!==o.cardBaseline.description&&(s.description=o.cardDraft.description,s.data.description=o.cardDraft.description,v++)),o.editingWbUid!==null&&o.editingWbUid!==void 0&&o.wbDraftForm){const m=(o.wbOwnerName??"").trim(),d=(e.primaryWorldbookName??"").trim(),V=!!(m&&m!==d);if(o.editingWbUid==="new"){if(V)u.push(`\u672A\u4FDD\u5B58\u4E16\u754C\u4E66\u65B0\u5EFA\u8349\u7A3F\u5F52\u5C5E\u300C${m}\u300D\uFF0C\u4E0E\u5F53\u524D\u4E3B\u4E16\u754C\u4E66\u300C${d||"\u672A\u7ED1\u5B9A"}\u300D\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u8DF3\u8FC7\u8DE8\u4E16\u754C\u4E66\u9884\u89C8\u53E0\u52A0\u3002`);else if(a){const D=Ze(a),x=o.wbDraftForm;a.entries[String(D)]=Xe(D,{comment:x.comment,content:x.content,constant:x.constant,disable:x.disable,key:Pe(x.keyText),keysecondary:Pe(x.keysecondaryText),selective:x.selective,selectiveLogic:x.selectiveLogic,position:x.position,depth:x.depth,role:x.role,order:x.order,delayUntilRecursion:Ye(x.delayUntilRecursionText)}),v++}}else if(typeof o.editingWbUid=="number"&&o.wbBaselineEntry&&o.wbInitialForm){const D=Qe(o.wbBaselineEntry,o.wbInitialForm,o.wbDraftForm,m||d);if(D){if(V)u.push(`\u672A\u4FDD\u5B58\u4E16\u754C\u4E66\u6761\u76EE\u8349\u7A3F (uid=${o.editingWbUid}) \u5F52\u5C5E\u300C${m}\u300D\uFF0C\u4E0E\u5F53\u524D\u4E3B\u4E16\u754C\u4E66\u300C${d||"\u672A\u7ED1\u5B9A"}\u300D\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u8DF3\u8FC7\u8DE8\u4E16\u754C\u4E66\u9884\u89C8\u53E0\u52A0\u3002`);else if(a){const x=De(a,D.uid);x&&(a.entries[x]={...a.entries[x],...j(D.fields)},v++)}}}}if(o.editingRegexId!==null&&o.editingRegexId!==void 0&&o.rxDraftForm){const m=[...Ce(s)];if(o.editingRegexId==="new"){const d=o.rxDraftForm;d.findRegex.trim()&&(m.push(et({id:tt("rx_preview"),scriptName:d.scriptName||"\u672A\u4FDD\u5B58\u6B63\u5219\u8349\u7A3F",findRegex:d.findRegex,replaceString:d.replaceString,trimStrings:d.trimStringsText.split(`
`).map(V=>V.trim()).filter(Boolean),placement:d.placement.length>0?[...d.placement]:[pe.AI_OUTPUT],disabled:d.disabled,markdownOnly:d.markdownOnly,promptOnly:d.promptOnly,runOnEdit:d.runOnEdit,substituteRegex:d.substituteRegex})),s.data.extensions.regex_scripts=m,v++)}else if(o.rxBaselineEntry&&o.rxInitialForm){const d=at(o.rxBaselineEntry,o.rxInitialForm,o.rxDraftForm);if(d){const V=m.findIndex(D=>D.id===d.id);V>=0&&(m[V]={...m[V],...j(d.patch)},s.data.extensions.regex_scripts=m,v++)}}}if(o.editingScriptId!==null&&o.editingScriptId!==void 0&&o.scriptDraftForm&&o.scriptInitialForm){if(o.editingScriptId==="new"&&o.scriptDraftForm.content.trim()){const m=me(s);m.rawTree.push({type:"script",id:"preview_draft_script",name:o.scriptDraftForm.name||"\u672A\u4FDD\u5B58\u811A\u672C\u8349\u7A3F",enabled:o.scriptDraftForm.enabled,info:o.scriptDraftForm.info,content:o.scriptDraftForm.content}),s.data.extensions.tavern_helper={...m.topExtras,scripts:m.rawTree,variables:m.variables},v++}else if(typeof o.editingScriptId=="string"&&o.scriptBaselineEntry){const m=nt(o.scriptBaselineEntry,o.scriptInitialForm,o.scriptDraftForm);if(m){const d=me(s);$e(d.rawTree,m.id,m.patch),s.data.extensions.tavern_helper={...d.topExtras,scripts:d.rawTree,variables:d.variables},v++}}}if(o.mvuSchemaDraft&&o.mvuSchemaDraft.ownerScriptId&&o.mvuSchemaDraft.draftCode!==o.mvuSchemaDraft.initialCode){const m=me(s);$e(m.rawTree,o.mvuSchemaDraft.ownerScriptId,{content:o.mvuSchemaDraft.draftCode})&&(s.data.extensions.tavern_helper={...m.topExtras,scripts:m.rawTree,variables:m.variables},v++)}}const h={...e,card:s,worldbook:a},C=st(h);return{virtualAsset:h,overlaidDiffCount:p,overlaidDraftCount:v,overlayWarnings:u,mvuState:C}}function ht(e){return/html>|<head\b|<body\b/i.test(e)}function wt(e){return e.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}function yt(e,r){const s=rt(r.findRegex);if(!s)return{ok:!1,error:`\u6B63\u5219\u8BED\u6CD5\u65E0\u6548: ${r.findRegex}`};try{const a=Array.isArray(r.trimStrings)?r.trimStrings.filter(Boolean):[];return{ok:!0,output:e.replace(s,(...p)=>{let o=String(p[0]??"");for(const C of a)o=o.split(C).join("");let h=(r.replaceString??"").replace(/\{\{match\}\}/gi,o);return h=h.replace(/\$(\d+|&)/g,(C,m)=>{if(m==="&")return o;const d=Number.parseInt(m,10);return Number.isInteger(d)&&d>=1&&d<p.length-2?p[d]===void 0?"":String(p[d]):C}),h})}}catch(a){return{ok:!1,error:`\u6B63\u5219\u8FD0\u884C\u5F02\u5E38: ${a instanceof Error?a.message:String(a)}`}}}function kt(e,r){return e==null?"":typeof e=="string"||typeof e=="number"||typeof e=="boolean"?String(e):r?JSON.stringify(e,null,2):JSON.stringify(e)}function Me(e,r,s,a,u){let p=e.replace(/\{\{char\}\}/gi,r).replace(/\{\{user\}\}/gi,s);const v=/\{\{\s*(get_message_variable|format_message_variable|getvar)\s*::\s*([^}]+?)\s*\}\}/gi;return p=p.replace(v,(o,h,C)=>{const m=C.trim(),d=gt(a,m);return d.found?kt(d.value,h.toLowerCase()==="format_message_variable"):(u.add(m),`[\u672A\u5B9A\u4E49:${m}]`)}),p}function xt(e){const r=e.trim();if(!r)return[{kind:"inline_html",html:'<p style="opacity:0.6;">\uFF08\u6E32\u67D3\u8F93\u51FA\u4E3A\u7A7A\uFF09</p>'}];if(/^<!doctype\s+html/i.test(r)||/^<html\b/i.test(r))return[{kind:"frontend_block",html:r,index:0}];const s=[],a=/```(?:html|htm)\s*\r?\n([\s\S]*?)```/gi;let u=0,p,v=0;for(;(p=a.exec(e))!==null;){const h=p[1];if(!ht(h))continue;const C=e.slice(u,p.index);C.trim()&&s.push({kind:"inline_html",html:be(C)}),s.push({kind:"frontend_block",html:h.trim(),index:v++}),u=a.lastIndex}const o=e.slice(u);return o.trim()&&s.push({kind:"inline_html",html:be(o)}),s.length>0?s:[{kind:"inline_html",html:be(e)}]}function be(e){return/<(?:div|table|section|article|style|svg|details|span|p|b|i|strong|em|br|hr|ul|ol|li|h[1-6])\b/i.test(e)?e:e.trim().split(/\n{2,}/).map(s=>`<p>${wt(s).replace(/\n/g,"<br/>")}</p>`).join(`
`)}function _t(e){const r=[],s=new Set;let a=0;for(const w of e.overlayWarnings??[])r.push({id:`diag_${++a}`,source:"overlay",severity:"warning",label:"\u6682\u5B58\u53E0\u52A0\u63D0\u793A",message:w});const u=Ve(e.virtualAsset.card,"name")||e.virtualAsset.avatar||"Alice",p=e.userName?.trim()||"User",v={stat_data:e.mockStatData,display_data:e.mockStatData,delta_data:{}},o=Ce(e.virtualAsset.card);let h=e.sampleMessage,C=0;for(const w of o){if(w.disabled||!(Array.isArray(w.placement)?w.placement:[pe.AI_OUTPUT]).includes(pe.AI_OUTPUT)||w.promptOnly&&!w.markdownOnly)continue;const b=yt(h,w);b.ok?(h=b.output,C++):r.push({id:`diag_${++a}`,source:"regex",severity:"error",label:`\u5C40\u90E8\u6B63\u5219\u300C${w.scriptName||w.id}\u300D`,message:b.error})}if(h=Me(h,u,p,v,s),h.includes("<%")){const w=Ne(h,v);h=w.output;for(const k of w.errors)r.push({id:`diag_${++a}`,source:"ejs",severity:"error",label:"\u793A\u4F8B\u6B63\u6587 EJS",message:k});for(const k of w.undefinedReads)s.add(k)}let m;if(typeof e.worldbookPreviewUid=="number"&&e.virtualAsset.worldbook){const w=De(e.virtualAsset.worldbook,e.worldbookPreviewUid);if(w){const k=e.virtualAsset.worldbook.entries[w],b=mt(k.content??"");for(const _ of b.warnings)r.push({id:"diag_"+ ++a,source:"ejs",severity:"warning",label:"\u4E16\u754C\u4E66\u6761\u76EE #"+k.uid,message:_});const T=Me(b.body,u,p,v,s),g=Ne(T,v);m=g.output;for(const _ of g.errors)r.push({id:`diag_${++a}`,source:"ejs",severity:"error",label:`\u4E16\u754C\u4E66\u6761\u76EE uid=${k.uid} EJS`,message:_});for(const _ of g.undefinedReads)s.add(_)}}for(const w of s)r.push({id:`diag_${++a}`,source:"variable",severity:"warning",label:"\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6",message:`\u5F15\u7528\u4E86\u672A\u5B9A\u4E49\u7684\u53D8\u91CF\u8DEF\u5F84 \`${w}\``});const d=e.mvuState.activeTree?Ee(e.mvuState.activeTree,e.mockStatData):[];for(const w of d)r.push({id:`diag_${++a}`,source:"zod",severity:"warning",label:`Schema \u6821\u9A8C (${w.path})`,message:w.message});const V=xt(h),D=V.some(w=>w.kind==="frontend_block"),x=V.some(w=>w.kind==="inline_html");return{processedText:h,segments:V,mode:D&&x?"mixed":D?"frontend":"inline",appliedRegexCount:C,diagnostics:r,undefinedVariableReads:Array.from(s),validationIssues:d,ejsEntryOutput:m}}function Te(e){if(e.activeTree){const r=oe(e.activeTree);if(r&&typeof r=="object"&&!Array.isArray(r))return r}return e.initVar.found&&Object.keys(e.initVar.data).length>0?j(e.initVar.data):{}}function St(e){const r=["\u6211\u5728\u9694\u79BB\u6C99\u76D2\u9884\u89C8\u72B6\u6001\u680F/\u5FAE\u754C\u9762\u65F6\u9047\u5230\u4E86\u4EE5\u4E0B\u95EE\u9898\uFF0C\u8BF7\u5E2E\u6211\u5B9A\u4F4D\u5E76\u7ED9\u51FA\u4FEE\u590D\u540E\u7684 `<cw_patch>` \u63D0\u6848\uFF1A",`- \u9884\u89C8\u89C6\u53E3\uFF1A${e.viewportLabel} (${e.viewportWidth==="auto"?"\u81EA\u9002\u5E94\u5BBD":`${e.viewportWidth}px`} \xD7 ${e.viewportHeight}px)`,`- \u9884\u89C8\u53E0\u52A0\u6001\uFF1A\u5F85\u5BA1 Diff ${e.overlaidDiffCount} \u9879\uFF0C\u672A\u4FDD\u5B58\u8349\u7A3F ${e.overlaidDraftCount} \u9879`];if(e.runtimeErrors.length>0){r.push("- \u6C99\u76D2\u8FD0\u884C\u65F6\u62A5\u9519\uFF1A");for(const a of e.runtimeErrors.slice(0,8))r.push(`  * ${a}`)}const s=e.diagnostics.filter(a=>a.source!=="variable");if(s.length>0){r.push("- \u5408\u6210/\u6821\u9A8C\u8BCA\u65AD\uFF1A");for(const a of s.slice(0,10))r.push(`  * [${a.label}] ${a.message}`)}return e.undefinedPaths.length>0&&r.push(`- \u6355\u83B7\u5230\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6\uFF1A${e.undefinedPaths.slice(0,12).map(a=>`\`${a}\``).join("\u3001")}`),e.userNote?.trim()?r.push(`- \u8865\u5145\u9700\u6C42\uFF1A${e.userNote.trim()}`):e.runtimeErrors.length===0&&s.length===0&&e.undefinedPaths.length===0&&r.push("- \u8BF7\u8FDB\u4E00\u6B65\u4F18\u5316\u8BE5\u89C6\u53E3\u4E0B\u7684\u6392\u7248\u7F8E\u89C2\u5EA6\u4E0E\u4FE1\u606F\u5BC6\u5EA6\uFF1A"),r.join(`
`)}const Vt="allow-scripts",he="st_cw_sandbox_v1";function we(e){return JSON.stringify(e??null).replace(/</g,"\\u003c").replace(/>/g,"\\u003e").replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029")}function Re(){return ot(12)}function Ct(e,r){const s=we(e),a=we(r);return`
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
`}const Dt="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob:; style-src 'unsafe-inline' data: blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src blob:; form-action 'none';",Et="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob: https:; style-src 'unsafe-inline' data: blob: https:; img-src data: blob: https:; font-src data: blob: https:; media-src data: blob: https:; connect-src https:; frame-src 'none'; child-src 'none'; worker-src blob:; form-action 'none';";function Pt(e){return e?Et:Dt}function $t(e){return`<meta http-equiv="Content-Security-Policy" content="${Pt(e)}" />`}function It(e){const r=e.replace(/[^a-zA-Z0-9.-]/g,"")||"testingcf.jsdelivr.net";return[`<script src="https://${r}/npm/jquery@3.7.1/dist/jquery.min.js"><\/script>`,`<script src="https://${r}/npm/lodash@4.17.21/lodash.min.js"><\/script>`].join(`
`)}function ye(e){let r=e;for(;r.length>0;){const s=r.replace(/^[\s\uFEFF]+/,"");if(s!==r){r=s;continue}const a=r.match(/^<!--[\s\S]*?-->/);if(a){r=r.slice(a[0].length);continue}break}return r}function At(e){const r=[],s=/\b(lang|dir|class|style|data-[a-z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;let a;for(;(a=s.exec(e))!==null;){const u=a[1].toLowerCase(),p=(a[2]??a[3]??"").replace(/"/g,"&quot;");r.push(`${u}="${p}"`)}return r.join(" ")}function je(e){let r=ye(e);const s=r.match(/^<!doctype\b[^>]*>/i);s&&(r=ye(r.slice(s[0].length)));let a="";const u=r.match(/^<html\b([^>]*)>/i);u&&(a=At(u[1]??""),r=ye(r.slice(u[0].length)));let p=!1;const v=r.match(/^<head\b[^>]*>/i);if(v){const o=/\/\s*>$/.test(v[0]);r=r.slice(v[0].length).replace(/^\r?\n/,""),p=!o}return{safeHtmlAttrs:a,openedTemplateHead:p,rest:r}}function Ot(e,r){const{safeHtmlAttrs:s,openedTemplateHead:a,rest:u}=je(e),p=s?`<html ${s}>`:"<html>",v=/<\/html\s*>\s*$/i.test(u);if(a)return`<!DOCTYPE html>
${p}
<head>
${r}
${u}${v?"":`
</html>`}`;const o=`<!DOCTYPE html>
${p}
<head>
${r}
</head>
`;if(/<body\b/i.test(u))return`${o}${u}${v?"":`
</html>`}`;const h=u.replace(/<\/html\s*>\s*$/i,"").trimEnd();return`${o}<body>
${h}
</body>
</html>`}function Nt(e){const r=!!e.allowExternalCdn,s=$t(r),a=r?It(e.cdnHost??"testingcf.jsdelivr.net"):"",u=`<script>${Ct(e.initialVariables,e.sessionToken)}<\/script>`,p=[s,a,u].filter(Boolean).join(`
`);if(e.segments.length===1&&e.segments[0].kind==="frontend_block")return Ot(e.segments[0].html,p);const v=e.segments.map(o=>{if(o.kind==="inline_html")return`<div class="cw-sb-inline">${o.html}</div>`;let h=je(o.html).rest;return h=h.replace(/^<body\b[^>]*>/i,"").replace(/<\/html\s*>\s*$/i,"").replace(/<\/body\s*>\s*$/i,""),`<div class="cw-sb-frontend-frame">${h}</div>`});return["<!DOCTYPE html>","<html>","<head>",s,'<meta charset="utf-8" />','<meta name="viewport" content="width=device-width, initial-scale=1.0" />',"<style>",'html,body{margin:0;padding:0;background:#111622;color:#eef2f9;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC",sans-serif;font-size:14px;line-height:1.6;}',".cw-sb-root{padding:12px;display:flex;flex-direction:column;gap:10px;}",".cw-sb-inline p{margin:0 0 8px;}",".cw-sb-inline p:last-child{margin-bottom:0;}",".cw-sb-frontend-frame{border:1px solid rgba(109,139,255,0.28);border-radius:10px;overflow:hidden;background:#0c1018;}","</style>",a,u,"</head>","<body>",`<div class="cw-sb-root">${v.join(`
`)}</div>`,"</body>","</html>"].filter(Boolean).join(`
`)}class Mt{getIframeWindow;token;handlers;extensionHandlers=new Map;disposed=!1;constructor(r,s,a={}){this.getIframeWindow=r,this.token=s,this.handlers=a,typeof window<"u"&&typeof window.addEventListener=="function"&&window.addEventListener("message",this.handleWindowMessage)}setSessionToken(r){this.token=r}registerExtensionHandler(r,s){this.extensionHandlers.set(r,s)}handleWindowMessage=r=>{if(this.disposed)return!1;const s=this.getIframeWindow();if(!s||r.source!==s)return!1;const a=r.data;if(!a||typeof a!="object"||a.protocol!==he||a.token!==this.token)return!1;const u=a.payload;if(a.namespace==="vars"&&a.action==="vars:update")return u&&u.stat_data&&typeof u.stat_data=="object"&&!Array.isArray(u.stat_data)&&this.handlers.onVarsUpdate?.(u.stat_data),!0;if(a.namespace==="diagnostics"){if(a.action==="diag:error"||a.action==="diag:console"){const p=typeof u?.message=="string"?u.message:"\u672A\u77E5\u6C99\u76D2\u811A\u672C\u9519\u8BEF";return this.handlers.onRuntimeError?.(p),!0}if(a.action==="diag:undefined_var"){const p=typeof u?.path=="string"?u.path:"";return p&&this.handlers.onUndefinedVarRead?.(p),!0}}if(a.namespace==="layout"&&a.action==="layout:resize"){const p=typeof u?.height=="number"&&Number.isFinite(u.height)?u.height:0;return p>0&&this.handlers.onResize?.(p),!0}return a.namespace==="extensions"&&(this.extensionHandlers.get(String(a.action??""))?.(a.payload),this.handlers.onExtensionEvent?.(String(a.action??""),a.payload)),!0};syncVariablesToSandbox(r){if(this.disposed)return!1;const s=this.getIframeWindow();if(!s)return!1;try{const a={protocol:he,token:this.token,namespace:"vars",action:"vars:sync",payload:{stat_data:JSON.parse(JSON.stringify(r))}};return s.postMessage(a,"*"),!0}catch{return!1}}dispose(){this.disposed||(this.disposed=!0,this.extensionHandlers.clear(),typeof window<"u"&&typeof window.removeEventListener=="function"&&window.removeEventListener("message",this.handleWindowMessage))}}const Tt={class:"st-cw-mock-field"},Rt={class:"st-cw-mock-field-head"},jt={key:0,class:"st-cw-card-desc",style:{"margin-left":"6px"}},Ut={class:"st-cw-mono-hint"},Ft={key:0,class:"st-cw-toolbar-row"},Bt=["min","max","step","value"],Wt=["min","max","step","value"],Lt={key:1,style:{display:"flex","align-items":"center",gap:"6px","font-size":"12.5px"}},Ht=["checked"],Jt=["value"],zt=["value"],Gt=["value"],Kt={key:4,class:"st-cw-mock-nested"},qt={key:5,class:"st-cw-mock-nested"},Zt={class:"st-cw-toolbar-row",style:{"justify-content":"space-between"}},Xt={class:"st-cw-badge st-cw-badge--accent"},Yt=["onClick"],Qt={class:"st-cw-toolbar-row"},ea=["disabled"],ta={key:6,class:"st-cw-mock-nested"},aa={style:{flex:"1 1 auto"}},na=["onClick"],sa=["value"],ra=Ie({name:"MockVarNodeEditor",__name:"MockVarNodeEditor",props:{node:{},modelValue:{},pathLabel:{}},emits:["update:modelValue"],setup(e,{emit:r}){const s=e,a=r,u=S(""),p=P(()=>s.modelValue&&typeof s.modelValue=="object"&&!Array.isArray(s.modelValue)?s.modelValue:{}),v=P(()=>Array.isArray(s.modelValue)?s.modelValue:[]),o=P(()=>{const k=Number(s.modelValue);return Number.isFinite(k)?k:typeof s.node.defaultValue=="number"?s.node.defaultValue:0}),h=P(()=>s.node.kind==="number"&&typeof s.node.min=="number"&&typeof s.node.max=="number"&&s.node.max>s.node.min);function C(k,b){a("update:modelValue",{...p.value,[k]:b})}function m(){const k=u.value.trim();if(!k)return;const b=s.node.valueNode?oe(s.node.valueNode):"";a("update:modelValue",{...p.value,[k]:b}),u.value=""}function d(k){const b={...p.value};delete b[k],a("update:modelValue",b)}function V(k,b){const T=[...v.value];T[k]=b,a("update:modelValue",T)}function D(){const k=s.node.itemNode?oe(s.node.itemNode):"";a("update:modelValue",[...v.value,k])}function x(k){const b=[...v.value];b.splice(k,1),a("update:modelValue",b)}function F(k){try{a("update:modelValue",JSON.parse(k))}catch{a("update:modelValue",k)}}const w=P(()=>{if(typeof s.modelValue=="string")return s.modelValue;try{return JSON.stringify(s.modelValue??null)}catch{return String(s.modelValue??"")}});return(k,b)=>{const T=it("MockVarNodeEditor",!0);return c(),f("div",Tt,[n("div",Rt,[n("span",null,[n("strong",null,y(e.pathLabel||e.node.key),1),e.node.description?(c(),f("span",jt,y(e.node.description),1)):I("",!0)]),n("span",Ut,y(e.node.kind),1)]),e.node.kind==="number"?(c(),f("div",Ft,[h.value?(c(),f("input",{key:0,type:"range",class:"st-cw-range",style:{flex:"1 1 auto"},min:e.node.min,max:e.node.max,step:e.node.isInt?1:"any",value:o.value,onInput:b[0]||(b[0]=g=>a("update:modelValue",Number(g.target.value)))},null,40,Bt)):I("",!0),n("input",{type:"number",class:"st-cw-input st-cw-viewport-px",min:e.node.min,max:e.node.max,step:e.node.isInt?1:"any",value:o.value,onInput:b[1]||(b[1]=g=>a("update:modelValue",Number(g.target.value)))},null,40,Wt)])):e.node.kind==="boolean"?(c(),f("label",Lt,[n("input",{type:"checkbox",class:"st-cw-checkbox",checked:!!e.modelValue,onChange:b[2]||(b[2]=g=>a("update:modelValue",g.target.checked))},null,40,Ht),n("span",null,y(e.modelValue?"true\uFF08\u5DF2\u5F00\u542F\uFF09":"false\uFF08\u5DF2\u5173\u95ED\uFF09"),1)])):e.node.kind==="enum"?(c(),f("select",{key:2,class:"st-cw-select",value:String(e.modelValue??e.node.enumValues?.[0]??""),onChange:b[3]||(b[3]=g=>a("update:modelValue",g.target.value))},[(c(!0),f(N,null,M(e.node.enumValues??[],g=>(c(),f("option",{key:g,value:g},y(g),9,zt))),128))],40,Jt)):e.node.kind==="string"?(c(),f("input",{key:3,type:"text",class:"st-cw-input",value:String(e.modelValue??""),onInput:b[4]||(b[4]=g=>a("update:modelValue",g.target.value))},null,40,Gt)):e.node.kind==="object"?(c(),f("div",Kt,[(c(!0),f(N,null,M(e.node.children??[],g=>(c(),ie(T,{key:g.id,node:g,"model-value":p.value[g.key],"onUpdate:modelValue":_=>C(g.key,_)},null,8,["node","model-value","onUpdate:modelValue"]))),128))])):e.node.kind==="record"?(c(),f("div",qt,[(c(!0),f(N,null,M(p.value,(g,_)=>(c(),f("div",{key:String(_),class:"st-cw-zod-node",style:{padding:"6px"}},[n("div",Zt,[n("span",Xt,y(_),1),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--danger",onClick:B=>d(String(_))}," \u5220\u9664\u952E ",8,Yt)]),e.node.valueNode?(c(),ie(T,{key:0,node:e.node.valueNode,"path-label":String(_),"model-value":g,"onUpdate:modelValue":B=>C(String(_),B)},null,8,["node","path-label","model-value","onUpdate:modelValue"])):I("",!0)]))),128)),n("div",Qt,[G(n("input",{"onUpdate:modelValue":b[5]||(b[5]=g=>u.value=g),type:"text",class:"st-cw-input",style:{flex:"1 1 auto"},placeholder:"\u65B0\u589E\u52A8\u6001\u952E\u540D\uFF08\u5982\uFF1A\u89D2\u8272B\uFF09",onKeyup:lt(m,["enter"])},null,544),[[le,u.value]]),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",disabled:!u.value.trim(),onClick:m}," + \u6DFB\u52A0\u952E ",8,ea)])])):e.node.kind==="array"?(c(),f("div",ta,[(c(!0),f(N,null,M(v.value,(g,_)=>(c(),f("div",{key:_,class:"st-cw-toolbar-row",style:{"align-items":"flex-start"}},[n("div",aa,[e.node.itemNode?(c(),ie(T,{key:0,node:e.node.itemNode,"path-label":`#${_}`,"model-value":g,"onUpdate:modelValue":B=>V(_,B)},null,8,["node","path-label","model-value","onUpdate:modelValue"])):I("",!0)]),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--danger",onClick:B=>x(_)}," \u5220 ",8,na)]))),128)),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:D}," + \u6DFB\u52A0\u5143\u7D20 ")])):(c(),f("input",{key:7,type:"text",class:"st-cw-input st-cw-code-textarea",value:w.value,onChange:b[6]||(b[6]=g=>F(g.target.value))},null,40,sa))])}}}),oa={class:"st-cw-panel"},ia={key:0,class:"st-cw-empty-state"},la={key:1,class:"st-cw-panel-scroll"},da={class:"st-cw-card"},ua={class:"st-cw-toolbar-row",style:{"justify-content":"space-between"}},ca={class:"st-cw-toolbar-row"},fa={key:0,class:"st-cw-badge st-cw-badge--accent"},pa={key:1,class:"st-cw-badge st-cw-badge--warn"},ma={class:"st-cw-toolbar-row"},va=["disabled"],ga={class:"st-cw-chip-row"},ba={class:"st-cw-toolbar-row",style:{"margin-top":"4px"}},ha={style:{display:"flex","align-items":"center",gap:"5px","font-size":"12px"}},wa={style:{display:"flex","align-items":"center",gap:"5px","font-size":"12px"}},ya={style:{display:"flex","align-items":"center",gap:"5px","font-size":"12px"},title:"\u9ED8\u8BA4\u5173\u95ED\u4EE5\u4FDD\u6301\u79BB\u7EBF\u6781\u901F\u4E0E\u6700\u5C0F\u5916\u90E8\u4F9D\u8D56\uFF1B\u82E5\u72B6\u6001\u680F\u4F9D\u8D56\u5916\u90E8 jQuery/Lodash/Vue/Tailwind CDN \u53EF\u6309\u9700\u5F00\u542F"},ka={class:"st-cw-card"},xa={class:"st-cw-viewport-bar"},_a=["onClick"],Sa={class:"st-cw-toolbar-row"},Va=["value"],Ca=["value"],Da={key:0,class:"st-cw-badge st-cw-badge--accent"},Ea=["sandbox","srcdoc"],Pa={class:"st-cw-mock-panel",open:""},$a={key:0,class:"st-cw-badge st-cw-badge--danger",style:{"margin-left":"6px"}},Ia={key:1,class:"st-cw-badge st-cw-badge--success",style:{"margin-left":"6px"}},Aa={class:"st-cw-toolbar-row",style:{"margin-top":"8px","justify-content":"space-between"}},Oa={class:"st-cw-toolbar-row"},Na={class:"st-cw-card-desc"},Ma={key:0,class:"st-cw-audit-list",style:{"margin-top":"8px"}},Ta={key:1,class:"st-cw-field",style:{"margin-top":"8px"}},Ra={key:0,class:"st-cw-card-desc",style:{color:"var(--st-cw-danger)"}},ja={key:2,class:"st-cw-mock-grid"},Ua={key:3,class:"st-cw-card-desc",style:{"margin-top":"8px"}},Fa={key:0,class:"st-cw-card"},Ba={class:"st-cw-preview-item-body"},Wa={class:"st-cw-mock-panel"},La={class:"st-cw-form-grid",style:{"margin-top":"8px"}},Ha={class:"st-cw-field"},Ja=["value"],za=["value"],Ga={class:"st-cw-field"},Ka=["value"],qa=["value"],Za={class:"st-cw-field st-cw-field--full"},Xa={key:0,class:"st-cw-field st-cw-field--full"},Ya={class:"st-cw-preview-item-body",style:{"max-height":"180px"}},Qa={class:"st-cw-card"},en={class:"st-cw-toolbar-row",style:{"justify-content":"space-between"}},tn={class:"st-cw-toolbar-row"},an={key:0,class:"st-cw-audit-list"},nn={class:"st-cw-toolbar-row"},sn=["disabled"],rn=Ie({__name:"SandboxPreviewPane",props:{store:{},isDualPane:{type:Boolean}},emits:["open-card-picker","open-diff","open-audition","open-mvu","insert-to-chat","send-to-chat"],setup(e,{expose:r,emit:s}){const a=e,u=s,p=P(()=>a.store.config.promptPacks.find(i=>i.id===ct)??null),v=P(()=>a.store.config.promptPacks.find(i=>i.id===ft)??null),o=S(!0),h=S(!0),C=P({get:()=>!!a.store.mvuCdnPreference.value.allowSandboxCdn,set:i=>{a.store.updateMvuCdnPreference({allowSandboxCdn:i})}}),m=[{id:"auto",label:"\u81EA\u9002\u5E94",width:"auto",height:480},{id:"desktop",label:"\u684C\u9762 960\xD7640",width:960,height:640},{id:"tablet",label:"\u5E73\u677F 768\xD71024",width:768,height:1024},{id:"mobile",label:"\u624B\u673A 390\xD7844",width:390,height:844}],d=S("auto"),V=S(960),D=S(640),x=S(420),F=S(null),w=S(640);function k(i){d.value=i;const t=m.find(l=>l.id===i);t&&typeof t.width=="number"&&(V.value=t.width,D.value=t.height)}function b(i){const t=Number(i);Number.isFinite(t)&&(V.value=Math.max(240,Math.min(2400,Math.round(t))),d.value="custom")}function T(i){const t=Number(i);Number.isFinite(t)&&(D.value=Math.max(200,Math.min(2400,Math.round(t))),d.value="custom")}const g=P(()=>d.value==="auto"?"auto":Math.max(240,Math.min(2400,V.value||960))),_=P(()=>d.value==="auto"?Math.max(300,Math.min(1400,x.value+16)):Math.max(200,Math.min(2400,D.value||640))),B=P(()=>d.value==="custom"?"\u81EA\u5B9A\u4E49\u5C3A\u5BF8":m.find(i=>i.id===d.value)?.label??"\u81EA\u9002\u5E94"),Y=P(()=>{if(g.value==="auto")return 1;const i=Math.max(240,w.value-24);return g.value<=i?1:Math.max(.25,Math.min(1,i/g.value))}),Ue=P(()=>{if(g.value==="auto")return{width:"100%",height:`${_.value}px`};const i=Y.value;return{width:`${Math.round(g.value*i)}px`,height:`${Math.round(_.value*i)}px`}}),Fe=P(()=>{if(g.value==="auto")return{width:"100%",height:`${_.value}px`,transform:"none"};const i=Y.value;return{width:`${g.value}px`,height:`${_.value}px`,transform:i<1?`scale(${i})`:"none"}}),ke=S(de[0].id),K=S(de[0].content),Z=S(null),ue=S("");function Be(i){if(ke.value=i,i==="__first_mes__"){const l=E.value?.virtualAsset??a.store.boundAsset.value;K.value=l?Ve(l.card,"first_mes"):"";return}const t=de.find(l=>l.id===i);t&&(K.value=t.content)}const E=S(null),O=S(null),$=S({}),Q=S(!1),W=S("{}"),q=S(null),L=S([]),H=S([]),ee=S(""),xe=S(null),te=S(null),_e=S(Re());let ce=null,J=null,R=null,ae=null;const ne=P(()=>{const i=E.value?.mvuState.activeTree;return i?Ee(i,$.value):[]}),We=P(()=>E.value?pt(E.value.virtualAsset):[]),Le=P(()=>{const i=new Set;for(const t of O.value?.undefinedVariableReads??[])i.add(t);for(const t of H.value)i.add(t);return[...i]}),se=P(()=>(O.value?.diagnostics.length??0)+L.value.length+H.value.length);function He(i=!1){const t=a.store.boundAsset.value;if(!t){E.value=null,O.value=null,ee.value="",ce=null;return}const l=new Set;for(const re of a.store.stagingDiffItems.value)(re.op.kind==="card_script_update"||re.op.kind==="card_script_delete")&&a.store.isCardScriptUnlocked(t.avatar,re.op.id)&&l.add(re.op.id);const A=bt(t,{overlayStagedDiff:o.value,stagedDiffItems:a.store.stagingDiffItems.value,overlayUnsavedDraft:h.value,unsavedDraft:a.store.assetEditorDraft,unlockedScriptIds:l});E.value=A,(ce!==t.avatar||i)&&(ce=t.avatar,$.value=Te(A.mvuState),W.value=JSON.stringify($.value,null,2))}function z(i={}){if(a.store.isGenerating.value)return;He(!1);const t=E.value;if(!t)return;const l=_t({virtualAsset:t.virtualAsset,mvuState:t.mvuState,sampleMessage:K.value,mockStatData:$.value,worldbookPreviewUid:Z.value,overlayWarnings:t.overlayWarnings});if(O.value=l,i.reloadIframe!==!1){te.value=null,L.value=[],H.value=[];const A=Re();_e.value=A,R?.setSessionToken(A),ee.value=Nt({segments:l.segments,initialVariables:{stat_data:j($.value)},sessionToken:A,allowExternalCdn:C.value,cdnHost:a.store.mvuCdnPreference.value.cdnHost})}}function fe(i=180){a.store.isGenerating.value||(J!==null&&clearTimeout(J),J=setTimeout(()=>{J=null,z({reloadIframe:!0})},i))}function Je(i,t){$.value={...$.value,[i]:t},W.value=JSON.stringify($.value,null,2),R?.syncVariablesToSandbox($.value),(O.value?.mode!=="frontend"||Z.value!==null)&&fe(140)}function ze(){const i=E.value;if(!i)return;const t=i.mvuState.activeTree?oe(i.mvuState.activeTree):Te(i.mvuState);$.value=j(t&&typeof t=="object"?t:{}),W.value=JSON.stringify($.value,null,2),q.value=null,R?.syncVariablesToSandbox($.value),z({reloadIframe:!0})}function Ge(){q.value=null;try{const i=JSON.parse(W.value);if(!i||typeof i!="object"||Array.isArray(i)){q.value="Mock \u53D8\u91CF JSON \u6839\u8282\u70B9\u5FC5\u987B\u662F\u666E\u901A\u5BF9\u8C61 { ... }\u3002";return}$.value=i,R?.syncVariablesToSandbox($.value),z({reloadIframe:!0})}catch(i){q.value=`JSON \u89E3\u6790\u5931\u8D25\uFF1A${i instanceof Error?i.message:String(i)}`}}function Se(i){const t=St({viewportLabel:B.value,viewportWidth:g.value,viewportHeight:_.value,overlaidDiffCount:E.value?.overlaidDiffCount??0,overlaidDraftCount:E.value?.overlaidDraftCount??0,diagnostics:O.value?.diagnostics??[],runtimeErrors:L.value,undefinedPaths:Le.value,userNote:ue.value});u(i?"send-to-chat":"insert-to-chat",t)}return dt(()=>{R=new Mt(()=>xe.value?.contentWindow??null,_e.value,{onVarsUpdate(i){$.value=j(i),W.value=JSON.stringify($.value,null,2),z({reloadIframe:!1})},onRuntimeError(i){L.value.includes(i)||(L.value=[...L.value,i].slice(0,20))},onUndefinedVarRead(i){H.value.includes(i)||(H.value=[...H.value,i].slice(0,30))},onResize(i){Number.isFinite(i)&&i>40&&(x.value=Math.round(i))}}),R.registerExtensionHandler("ext:slash_command",i=>{const t=vt(i);t!==null&&(te.value=t)}),F.value&&(w.value=F.value.clientWidth||640,typeof ResizeObserver<"u"&&(ae=new ResizeObserver(i=>{for(const t of i)t.contentRect.width>0&&(w.value=t.contentRect.width)}),ae.observe(F.value))),z({reloadIframe:!0})}),ut(()=>{J!==null&&(clearTimeout(J),J=null),R?.dispose(),R=null,ae?.disconnect(),ae=null,ee.value=""}),Ae(()=>[a.store.boundAsset.value?.avatar,a.store.boundAsset.value?.cardFingerprint,a.store.boundAsset.value?.worldbookFingerprint,o.value,h.value,C.value,a.store.stagingDiffItems.value.map(i=>`${i.id}:${i.selected}:${i.status}:${i.updatedAt}`).join("|"),a.store.assetEditorDraft.mvuSchemaDraft.draftCode,a.store.assetEditorDraft.rxDraftForm.replaceString,a.store.assetEditorDraft.rxDraftForm.findRegex,a.store.assetEditorDraft.rxDraftForm.disabled,a.store.assetEditorDraft.wbDraftForm.content,a.store.assetEditorDraft.scriptDraftForm.content,Z.value,a.store.isGenerating.value],([,,,,,,,,,,,,,,i])=>{i||fe(180)}),Ae(K,()=>{a.store.isGenerating.value||fe(220)}),r({rebuildPreviewScene:z,getBridgeController:()=>R}),(i,t)=>(c(),f("section",oa,[e.store.boundAsset.value?(c(),f("div",la,[n("div",da,[n("div",ua,[n("div",ca,[t[21]||(t[21]=n("strong",null,"\u{1F441}\uFE0F \u72B6\u6001\u680F\u4E0E\u5FAE\u754C\u9762\u9694\u79BB\u6C99\u76D2",-1)),t[22]||(t[22]=n("span",{class:"st-cw-badge st-cw-badge--success",title:"\u4E25\u7981\u5F00\u542F allow-same-origin\uFF0C\u9884\u89C8\u811A\u672C\u65E0\u6CD5\u89E6\u78B0\u5BBF\u4E3B\u9152\u9986\u4E0A\u4E0B\u6587"},' sandbox="allow-scripts" ',-1)),E.value&&E.value.overlaidDiffCount>0?(c(),f("span",fa," \u5DF2\u53E0\u52A0 "+y(E.value.overlaidDiffCount)+" \u9879\u5F85\u5BA1 Diff ",1)):I("",!0),E.value&&E.value.overlaidDraftCount>0?(c(),f("span",pa," \u5DF2\u53E0\u52A0 "+y(E.value.overlaidDraftCount)+" \u9879\u672A\u4FDD\u5B58\u8349\u7A3F ",1)):I("",!0)]),n("div",ma,[n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[1]||(t[1]=l=>u("open-mvu"))}," \u{1F9EC} MVU \u5DE5\u574A "),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[2]||(t[2]=l=>u("open-diff"))}," \u2696\uFE0F Diff ("+y(e.store.pendingDiffCount.value)+") ",1),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",disabled:e.store.isGenerating.value,onClick:t[3]||(t[3]=l=>z({reloadIframe:!0}))}," \u21BB \u5237\u65B0\u9884\u89C8 ",8,va)])]),n("div",ga,[p.value?(c(),f("button",{key:0,type:"button",class:X(["st-cw-pack-chip",{"st-cw-pack-chip--on":p.value.enabled}]),onClick:t[4]||(t[4]=l=>e.store.togglePackEnabled(p.value.id))},[n("span",null,y(p.value.enabled?"\u2713":"\u25CB"),1),n("span",null,"\u63D2\u69FD\uFF1A"+y(p.value.name),1)],2)):I("",!0),v.value?(c(),f("button",{key:1,type:"button",class:X(["st-cw-pack-chip",{"st-cw-pack-chip--on":v.value.enabled}]),onClick:t[5]||(t[5]=l=>e.store.togglePackEnabled(v.value.id))},[n("span",null,y(v.value.enabled?"\u2713":"\u25CB"),1),n("span",null,"\u63D2\u69FD\uFF1A"+y(v.value.name),1)],2)):I("",!0)]),n("div",ba,[n("label",ha,[G(n("input",{"onUpdate:modelValue":t[6]||(t[6]=l=>o.value=l),type:"checkbox",class:"st-cw-checkbox"},null,512),[[ve,o.value]]),t[23]||(t[23]=U(" \u53E0\u52A0\u5DF2\u52FE\u9009\u5F85\u5BA1 Diff\uFF08\u96F6\u843D\u76D8\u5373\u65F6\u9884\u89C8\uFF09 ",-1))]),n("label",wa,[G(n("input",{"onUpdate:modelValue":t[7]||(t[7]=l=>h.value=l),type:"checkbox",class:"st-cw-checkbox"},null,512),[[ve,h.value]]),t[24]||(t[24]=U(" \u53E0\u52A0\u5F53\u524D\u672A\u4FDD\u5B58\u8349\u7A3F ",-1))]),n("label",ya,[G(n("input",{"onUpdate:modelValue":t[8]||(t[8]=l=>C.value=l),type:"checkbox",class:"st-cw-checkbox"},null,512),[[ve,C.value]]),t[25]||(t[25]=U(" \u5141\u8BB8\u6C99\u76D2\u52A0\u8F7D\u5916\u90E8 CDN \u5E93 ",-1))])])]),n("div",ka,[n("div",xa,[(c(),f(N,null,M(m,l=>n("button",{key:l.id,type:"button",class:X(["st-cw-btn st-cw-btn--sm",{"st-cw-btn--primary":d.value===l.id}]),onClick:A=>k(l.id)},y(l.label),11,_a)),64)),n("div",Sa,[t[26]||(t[26]=n("span",{class:"st-cw-card-desc"},"\u81EA\u5B9A\u4E49 px:",-1)),n("input",{type:"number",class:"st-cw-input st-cw-viewport-px","aria-label":"\u81EA\u5B9A\u4E49\u89C6\u53E3\u5BBD\u5EA6",min:"240",max:"2400",value:V.value,onInput:t[9]||(t[9]=l=>b(l.target.value))},null,40,Va),t[27]||(t[27]=n("span",null,"\xD7",-1)),n("input",{type:"number",class:"st-cw-input st-cw-viewport-px","aria-label":"\u81EA\u5B9A\u4E49\u89C6\u53E3\u9AD8\u5EA6",min:"200",max:"2400",value:D.value,onInput:t[10]||(t[10]=l=>T(l.target.value))},null,40,Ca),Y.value<1?(c(),f("span",Da," \u7F29\u653E "+y(Math.round(Y.value*100))+"% ",1)):I("",!0)])])]),n("div",{ref_key:"stageRef",ref:F,class:"st-cw-viewport-stage"},[n("div",{class:"st-cw-viewport-scaler",style:ge(Ue.value)},[n("div",{class:"st-cw-viewport-frame",style:ge(Fe.value)},[n("iframe",{ref_key:"iframeRef",ref:xe,class:"st-cw-sandbox-iframe",style:ge({height:`${_.value}px`}),sandbox:Oe(Vt),srcdoc:ee.value,title:"\u72B6\u6001\u680F\u4E0E\u5FAE\u754C\u9762\u9694\u79BB\u6C99\u76D2\u9884\u89C8"},null,12,Ea)],4)],4)],512),n("details",Pa,[n("summary",null,[n("span",null,[t[28]||(t[28]=U(" \u{1F39B}\uFE0F Mock \u53D8\u91CF\u63A7\u5236\u53F0 ",-1)),ne.value.length>0?(c(),f("span",$a," Zod \u6821\u9A8C\u5F02\u5E38 "+y(ne.value.length),1)):E.value?.mvuState.activeTree?(c(),f("span",Ia," Schema \u6821\u9A8C\u901A\u8FC7 ")):I("",!0)]),t[29]||(t[29]=n("span",{class:"st-cw-card-desc"},"\u53CC\u5411\u8054\u52A8\u6C99\u76D2",-1))]),n("div",Aa,[n("div",Oa,[n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:ze}," \u91CD\u7F6E\u4E3A Schema \u9ED8\u8BA4\u503C "),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--ghost",onClick:t[11]||(t[11]=l=>Q.value=!Q.value)},y(Q.value?"\u6536\u8D77 JSON \u89C6\u56FE":"JSON \u7F16\u8F91"),1)]),n("span",Na," \u6A21\u5F0F\uFF1A"+y(O.value?.mode==="frontend"?"\u524D\u7AEF\u754C\u9762\u5757":O.value?.mode==="mixed"?"\u6DF7\u5408\u6E32\u67D3":"\u5185\u8054\u6587\u672C/\u5B8F")+" \xB7 \u5DF2\u5E94\u7528 "+y(O.value?.appliedRegexCount??0)+" \u6761\u663E\u793A\u6B63\u5219 ",1)]),ne.value.length>0?(c(),f("div",Ma,[(c(!0),f(N,null,M(ne.value,(l,A)=>(c(),f("div",{key:A,class:"st-cw-audit-item st-cw-audit-item--error"},[n("code",null,y(l.path),1),U("\uFF1A"+y(l.message),1)]))),128))])):I("",!0),Q.value?(c(),f("div",Ta,[G(n("textarea",{"onUpdate:modelValue":t[12]||(t[12]=l=>W.value=l),class:"st-cw-textarea st-cw-code-textarea",rows:"6"},null,512),[[le,W.value]]),q.value?(c(),f("div",Ra,y(q.value),1)):I("",!0),n("div",{class:"st-cw-toolbar-row"},[n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",onClick:Ge}," \u5E94\u7528 Mock JSON ")])])):E.value?.mvuState.activeTree?.children?.length?(c(),f("div",ja,[(c(!0),f(N,null,M(E.value.mvuState.activeTree.children,l=>(c(),ie(ra,{key:l.id,node:l,"model-value":$.value[l.key],"onUpdate:modelValue":A=>Je(l.key,A)},null,8,["node","model-value","onUpdate:modelValue"]))),128))])):(c(),f("p",Ua," \u5F53\u524D\u672A\u68C0\u6D4B\u5230 Schema \u6216 [InitVar] \u53D8\u91CF\u6811\uFF0C\u53EF\u70B9\u51FB\u300CJSON \u7F16\u8F91\u300D\u624B\u52A8\u8F93\u5165\u6D4B\u8BD5\u53D8\u91CF\uFF0C\u6216\u524D\u5F80\u300CMVU \u5DE5\u574A\u300D\u751F\u6210\u811A\u624B\u67B6\u3002 "))]),te.value!==null?(c(),f("div",Fa,[t[30]||(t[30]=n("strong",null,"\u6C99\u76D2\u586B\u8BCD\u9884\u89C8 \xB7 \u672A\u53D1\u9001\u5230\u9152\u9986",-1)),n("pre",Ba,y(te.value),1)])):I("",!0),n("details",Wa,[t[37]||(t[37]=n("summary",null,[n("span",null,"\u{1F4DD} \u793A\u4F8B\u6D88\u606F\u4E0E\u4E16\u754C\u4E66 EJS \u6761\u4EF6\u9884\u89C8"),n("span",{class:"st-cw-card-desc"},"\u5C55\u5F00\u53EF\u81EA\u7531\u7F16\u8F91\u6D4B\u8BD5\u6587\u672C")],-1)),n("div",La,[n("div",Ha,[t[32]||(t[32]=n("label",null,"\u793A\u4F8B\u6D88\u606F\u6A21\u677F",-1)),n("select",{class:"st-cw-select",value:ke.value,onChange:t[13]||(t[13]=l=>Be(l.target.value))},[(c(!0),f(N,null,M(Oe(de),l=>(c(),f("option",{key:l.id,value:l.id},y(l.label),9,za))),128)),t[31]||(t[31]=n("option",{value:"__first_mes__"},"\u5F53\u524D\u89D2\u8272\u4E3B\u5F00\u573A\u767D (first_mes)",-1))],40,Ja)]),n("div",Ga,[t[34]||(t[34]=n("label",null,"\u4E16\u754C\u4E66\u6761\u76EE EJS \u5C55\u5F00\u9884\u89C8\uFF08\u9009\u586B\uFF09",-1)),n("select",{class:"st-cw-select",value:Z.value??"",onChange:t[14]||(t[14]=l=>Z.value=l.target.value===""?null:Number(l.target.value))},[t[33]||(t[33]=n("option",{value:""},"-- \u4E0D\u9884\u89C8\u4E16\u754C\u4E66\u6761\u76EE --",-1)),(c(!0),f(N,null,M(We.value,l=>(c(),f("option",{key:l.uid,value:l.uid}," #"+y(l.uid)+" "+y(l.comment||"\u672A\u547D\u540D\u6761\u76EE"),9,qa))),128))],40,Ka)]),n("div",Za,[t[35]||(t[35]=n("label",null,"\u6D4B\u8BD5\u6D88\u606F\u6B63\u6587\uFF08\u652F\u6301 <StatusPlaceHolderImpl/>\u3001<forum> \u4E0E\u81EA\u5B9A\u4E49\u6807\u7B7E\uFF09",-1)),G(n("textarea",{"onUpdate:modelValue":t[15]||(t[15]=l=>K.value=l),class:"st-cw-textarea st-cw-code-textarea",rows:"5"},null,512),[[le,K.value]])]),O.value?.ejsEntryOutput!==void 0?(c(),f("div",Xa,[t[36]||(t[36]=n("label",null,"\u4E16\u754C\u4E66\u6761\u76EE\u8F7B\u91CF EJS \u5C55\u5F00\u7ED3\u679C",-1)),n("pre",Ya,y(O.value.ejsEntryOutput),1)])):I("",!0)])]),n("div",Qa,[n("div",en,[n("div",tn,[t[38]||(t[38]=n("strong",null,"\u{1F50D} \u9884\u89C8\u8BCA\u65AD\u4E0E\u4E00\u952E\u53CD\u9988 AI",-1)),n("span",{class:X(["st-cw-badge",se.value>0?"st-cw-badge--danger":"st-cw-badge--success"])},y(se.value>0?`${se.value} \u9879\u8BCA\u65AD`:"\u8FD0\u884C\u6B63\u5E38"),3)])]),se.value>0?(c(),f("div",an,[(c(!0),f(N,null,M(L.value,(l,A)=>(c(),f("div",{key:`rt_${A}`,class:"st-cw-audit-item st-cw-audit-item--error"},[t[39]||(t[39]=n("strong",null,"[\u6C99\u76D2\u811A\u672C\u5F02\u5E38]",-1)),U(" "+y(l),1)]))),128)),(c(!0),f(N,null,M(O.value?.diagnostics??[],l=>(c(),f("div",{key:l.id,class:X(["st-cw-audit-item",l.severity==="error"?"st-cw-audit-item--error":"st-cw-audit-item--warn"])},[n("strong",null,"["+y(l.label)+"]",1),U(" "+y(l.message),1)],2))),128)),(c(!0),f(N,null,M(H.value,l=>(c(),f("div",{key:`u_${l}`,class:"st-cw-audit-item st-cw-audit-item--warn"},[t[40]||(t[40]=n("strong",null,"[\u672A\u5B9A\u4E49\u53D8\u91CF\u8BFB\u53D6]",-1)),t[41]||(t[41]=U(" \u6C99\u76D2\u4EE3\u7801\u5C1D\u8BD5\u8BFB\u53D6 ",-1)),n("code",null,y(l),1)]))),128))])):I("",!0),n("div",nn,[G(n("input",{"onUpdate:modelValue":t[16]||(t[16]=l=>ue.value=l),type:"text",class:"st-cw-input",style:{flex:"1 1 auto"},placeholder:"\u8865\u5145\u6837\u5F0F/\u5E03\u5C40\u5FAE\u8C03\u8981\u6C42\uFF08\u9009\u586B\uFF0C\u4F8B\u5982\uFF1A\u628A\u597D\u611F\u5EA6\u8FDB\u5EA6\u6761\u6539\u6210\u5706\u89D2\u6E10\u53D8\uFF09"},null,512),[[le,ue.value]]),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm",onClick:t[17]||(t[17]=l=>Se(!1))}," \u586B\u5165\u5BF9\u8BDD\u5FAE\u8C03 "),n("button",{type:"button",class:"st-cw-btn st-cw-btn--sm st-cw-btn--primary",disabled:e.store.isGenerating.value||!!e.store.boundAssetBlockReason.value,onClick:t[18]||(t[18]=l=>Se(!0))}," \u5E26\u9884\u89C8\u95EE\u9898\u76F4\u63A5\u53D1\u7ED9 AI ",8,sn)])])])):(c(),f("div",ia,[t[19]||(t[19]=n("h3",null,"\u672A\u7ED1\u5B9A\u89D2\u8272\u5361",-1)),t[20]||(t[20]=n("p",null,"\u7ED1\u5B9A\u4E00\u5F20\u89D2\u8272\u5361\u540E\uFF0C\u5373\u53EF\u5728\u5F3A\u9694\u79BB\u6C99\u76D2\u4E2D\u5B9E\u65F6\u9884\u89C8\u72B6\u6001\u680F\u3001\u5FAE\u754C\u9762\u4E0E\u5F85\u5BA1 Staging Diff \u6548\u679C\u3002",-1)),n("button",{type:"button",class:"st-cw-btn st-cw-btn--primary",onClick:t[0]||(t[0]=l=>u("open-card-picker"))}," \u9009\u62E9\u6216\u65B0\u5EFA\u89D2\u8272\u5361 ")]))]))}});export{rn as default};
