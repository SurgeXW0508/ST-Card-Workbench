// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import type { BoundAssetState, RawWorldbookEntry } from '@/types';
import { createDefaultWorldbookEntry, parseHostRegexString } from '@/domain/worldbookDefaults';
import { buildMvuZodScaffoldOps, resolveCardMvuState } from '@/domain/mvuScaffold';
import { analyzeLiveFloor, extractHostFloorSnapshots, extractUpdateVariableBlocks } from '@/domain/liveFloorDiagnostics';
import { applyOpsToFresh, evaluateOpsAgainstFresh } from '@/domain/diffEngine';
import { getSortedWorldbookEntries, getCardScopedRegexes } from '@/domain/cardCatalogBuilder';
import { appendOpeningOverride, openingSetupProposals } from '@/domain/greetingTemplates';
import { hasEjs, parseTemplateHeader, previewSlashInput, TEMPLATE_DIRECTIVES } from '@/domain/templateDirectives';
import { buildSandboxSrcdoc } from '@/domain/sandboxRuntimeProvider';
import { runWorldInfoDryRun } from '@/domain/worldInfoDryRun';
import { bookLanes, activationMatrix, budgetByLight, orderProposals, traceBook, traceVariables } from '@/domain/worldbookTopology';
import { inspectCard, inspectMarkup, sampleStageRanges } from '@/domain/cardAudit';
import { probeRegexes } from '@/domain/regexProbe';
import { createWorkbenchStore } from '@/state/workbenchStore';
import MvuStudioPane from '@/ui/components/MvuStudioPane.vue';
import CardAuditPane from '@/ui/components/CardAuditPane.vue';
import WorldbookTopologyPane from '@/ui/components/WorldbookTopologyPane.vue';

function asset(...entries: Partial<RawWorldbookEntry>[]): BoundAssetState {
  return {
    avatar: 'Alice.png', cardFingerprint: 'card', worldbookFingerprint: 'book',
    primaryWorldbookName: 'Alice_WB', primaryWorldbookStatus: 'loaded', loadedAt: 1, externalModified: false,
    card: { name: 'Alice', avatar: 'Alice.png', data: { name: 'Alice', first_mes: 'lake\nrain',
      alternate_greetings: ['sun'], extensions: { world: 'Alice_WB' } } },
    worldbook: { entries: Object.fromEntries(entries.map((e, i) => [i, createDefaultWorldbookEntry(i, e)])) },
  };
}

function scaffold(a = asset()) {
  const ops = buildMvuZodScaffoldOps(a);
  const result = applyOpsToFresh(a.avatar, ops, a.card, a.worldbook);
  if (!result.ok) throw Error(result.error);
  return { ...a, card: result.nextCard, worldbook: result.nextWorldbook };
}

describe('MVU and opening helpers', () => {
  it('creates four roles with safe defaults, repairs only the missing role and preserves a tuned legacy D1', () => {
    const a = scaffold();
    const entries = getSortedWorldbookEntries(a);
    expect(entries.map(e => e.comment)).toEqual(['[InitVar]变量初始化', '变量状态列表', '[mvu_update]变量更新规则', '[mvu_update]变量输出格式']);
    expect(entries.every(e => e.excludeRecursion && e.preventRecursion)).toBe(true);
    expect(entries[0]).toMatchObject({ position: 0, disable: true });
    expect(entries.slice(1).map(e => [e.position,e.depth,e.role,e.order])).toEqual([[4,0,0,100],[4,0,0,110],[4,0,0,120]]);
    expect(entries[1].content).toContain('</status_current_variable>\n// Readonly');
    expect(entries[2].content).toContain('好感度');
    expect(entries[3].content).toContain('<JSONPatch>');
    const schema = resolveCardMvuState(a).schemaScript!.content;
    expect(schema).toContain('z.boolean()');
    expect(schema).toContain('_.clamp');
    expect(buildMvuZodScaffoldOps(a)).toHaveLength(0);
    delete a.worldbook!.entries['2'];
    expect(buildMvuZodScaffoldOps(a).map(i => i.op.kind)).toEqual(['worldbook_add']);
    const legacy = scaffold(asset({ comment: '[MVU] D1 变量更新规则', content: "<UpdateVariable>_.set('x',1)</UpdateVariable>" }));
    expect(getSortedWorldbookEntries(legacy)).toHaveLength(2);
    expect(buildMvuZodScaffoldOps(legacy)).toHaveLength(0);
  });

  it('strips partial and closed updates without eating following text', () => {
    const rx = getCardScopedRegexes(scaffold().card).find(r => r.promptOnly)!;
    const pattern = parseHostRegexString(rx.findRegex)!;
    expect('a<UpdateVariable>x</UpdateVariable>b<UpdateVariable>stream'.replace(pattern,'')).toBe('ab');
    expect('a<StatusPlaceHolderImpl/>b'.replace(pattern,'')).toBe('ab');
  });

  it('distinguishes actual commands, intentional empty updates, malformed JSON and unclosed blocks', () => {
    const wrap = (s: string) => '<UpdateVariable><JSONPatch>' + s + '</JSONPatch></UpdateVariable>';
    expect(extractUpdateVariableBlocks(wrap('[{"op":"delta","path":"/v","value":1}]')).hasUpdateCommands).toBe(true);
    expect(extractUpdateVariableBlocks("<UpdateVariable>_.set('v',1)</UpdateVariable>").hasUpdateCommands).toBe(true);
    const floors = extractHostFloorSnapshots(['start', wrap('[]'), wrap('oops'), '<UpdateVariable>...'].map(mes => ({ mes })));
    const state = resolveCardMvuState(scaffold());
    expect(analyzeLiveFloor(floors,1,state).anomalies).toEqual([]);
    expect(analyzeLiveFloor(floors,2,state).anomalies.join()).toContain('JSONPatch');
    expect(analyzeLiveFloor(floors,3,state).anomalies.join()).toContain('未闭合');
  });

  it('offers a pair of staged opening proposals and a valid per-greeting patch', () => {
    const a = asset();
    const old = JSON.stringify(a);
    const ops = openingSetupProposals(a, []);
    expect(ops.map(o => o.op.kind)).toEqual(['greeting_add','regex_add']);
    expect(openingSetupProposals(a, ops)).toEqual([]);
    expect(JSON.stringify(ops)).toContain('旁白主语');
    expect(JSON.stringify(a)).toBe(old);
    const text = appendOpeningOverride('one','/角色/好感度','42');
    expect(extractUpdateVariableBlocks(text).hasUpdateCommands).toBe(true);
    expect(() => appendOpeningOverride(text,'/x','1')).toThrow();
    expect(() => appendOpeningOverride('','/_id','1')).toThrow();
  });
});

describe('template and sandbox', () => {
  it('strips only the header, surfaces swallowed or misplaced directives and identifies EJS presets', () => {
    expect(TEMPLATE_DIRECTIVES.size).toBe(16);
    const header = [...TEMPLATE_DIRECTIVES].map(s => '@@' + s).join('\r\n');
    expect(parseTemplateHeader(header + '\r\nbody').body).toBe('body');
    const broken = parseTemplateHeader('@@unknown\n@@private\n\n@@if flag\n  @@activate\ntext');
    expect(broken.warnings).toHaveLength(3);
    expect(broken.body).toContain('@@if flag');
    expect(hasEjs('getPromptsInjected()')).toBe(true);
    expect(hasEjs('<%= x %>')).toBe(true);
  });

  it('keeps variable replacement and setinput entirely inside the sandbox channel', async () => {
    const doc = new DOMParser().parseFromString(buildSandboxSrcdoc({
      segments: [], sessionToken: 'token', initialVariables: { stat_data: { v: 1 } },
    }), 'text/html');
    const postMessage = vi.fn();
    const win = { parent: { postMessage }, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    new Function('window','document','console', doc.querySelector('script')!.textContent!)(win, doc, { error: vi.fn() });
    const api = win as unknown as { Mvu: { replaceMvuData: (v: object) => Promise<void> }; triggerSlash: (s: string) => Promise<void> };
    await api.Mvu.replaceMvuData({ stat_data: { v: 9 } });
    await api.triggerSlash('/setinput hello');
    const messages = postMessage.mock.calls.map(c => c[0]);
    expect(messages.find(m => m.action === 'vars:update').payload.stat_data.v).toBe(9);
    expect(previewSlashInput(messages.find(m => m.action === 'ext:slash_command').payload)).toBe('hello');
    expect(previewSlashInput({command:'/trigger'})).toBeNull();
  });
});

describe('worldbook simulation', () => {
  it('respects 0 through recursive scan, macro keys, whole words and group weights', async () => {
    const a = asset({ constant:true,content:'@@private\nriver' }, { key:['river'], scanDepth:0 },
      { key:['river'], scanDepth:null }, { key:['{{char}}'],group:'g',groupWeight:1 },
      { key:['{{user}}'],group:'g',groupWeight:3 }, {key:['猫'],matchWholeWords:true},
      { key:['@@private'] }, { key:['Alice'], keysecondary:['missing'], selective:true });
    const {primaryItems: rows} = await runWorldInfoDryRun({asset:a,context:{name1:'Bob'},liveHostAvatar:null,
      sourceMode:'custom_text',customText:'Alice Bob X猫1'});
    expect(rows[1].skipReason).toContain('深度为 0');
    expect(rows[2].status).toBe('activated_recursive');
    expect(rows[3].groupOdds).toEqual(['g 25%']);
    expect(rows[4].groupOdds).toEqual(['g 75%']);
    expect(rows[5].activated).toBe(false);
    expect(rows[6].activated).toBe(false);
    expect(rows[7].skipReason).toContain('副词');
  });

  it('keeps multiline greetings as one floor and tests neutral controls without consuming host chat', async () => {
    const options = { asset:asset({key:['lake'],scanDepth:1},{key:['sun']},{key:['今天']}), context:null };
    const matrix = await activationMatrix(options,false);
    expect(matrix.map(row => row.items.map(i => i.hit))).toEqual([[true,false,false],[false,true,false]]);
    expect((await activationMatrix(options,true))[0].items[2].hit).toBe(true);
  });

  it('groups by slot and depth, proposes order changes without touching data and checks stale baselines', () => {
    const a = asset({position:4,depth:1,order:55,content:'river'}, {position:4,depth:2,key:['river'],content:"getvar('stat_data.hp')"});
    const before = JSON.stringify(a);
    expect(bookLanes(a)).toHaveLength(9);
    const ops = orderProposals(a);
    expect(ops).toHaveLength(2);
    expect(traceBook(getSortedWorldbookEntries(a), {char:'Alice',user:'Bob'})).toHaveLength(1);
    expect(traceVariables(a.worldbook!.entries[1])).toContain('stat_data.hp');
    expect(budgetByLight(a)[1].charShare).toBe(100);
    expect(JSON.stringify(a)).toBe(before);
    expect(evaluateOpsAgainstFresh(ops, a.card, a.worldbook, 'Other', a.avatar)).toHaveLength(2);
  });
});

describe('card inspection', () => {
  it('reports silent misses, recursion cycles, decorators and stage gaps without editing the book', () => {
    const a = asset({ key:['A'], content:'B' }, { key:['B'],content:'A' },
      { key:['甲档案'],keysecondary:['B'],selective:false,scanDepth:0,matchWholeWords:true,
        content:'@@if flag\n@@typo\n<% const n=1; if(n<5) { %>a<% } else if(n>5) { %>b<% } %>' });
    const before = JSON.stringify(a);
    const problems = inspectCard(a).issues.map(i => i.problem).join();
    for (const part of ['循环触发','副关键词','扫描深度','整词','目录后缀','@@private','@@if','@@typo','区间空缺','多阶段']) {
      expect(problems).toContain(part);
    }
    expect(JSON.stringify(a)).toBe(before);
    expect(sampleStageRanges('if(x<=10){} else if (x>=10){}').join()).toContain('重叠');
    expect(sampleStageRanges('if(x<10){} else if(x>=10){}')).toEqual([]);
  });

  it('checks duplicate schema keys, child defaults, boolean conversion and dead greeting paths', () => {
    const a = asset();
    a.card.data!.extensions!.tavern_helper = { scripts: [{id:'schema',name:'schema',type:'script',enabled:true,
      content:'export const Schema=z.object({x:z.coerce.boolean(),x:z.string()}).prefault({}); registerMvuSchema(Schema);'}] };
    a.card.data!.first_mes = appendOpeningOverride('one','/missing','42');
    const issues = inspectCard(a).issues;
    expect(issues.map(i => i.problem).join()).toContain('重复');
    expect(issues.map(i => i.problem).join()).toContain('默认值');
    expect(issues.map(i => i.problem).join()).toContain('coerce.boolean');
    expect(issues.some(i => i.label === '主开场' && i.problem.includes('missing'))).toBe(true);
  });

  it('identifies replacement hazards, global styles and iframe sizing issues', () => {
    const badIframe = '<html><style>body {height:100vh;position:fixed}</style><script>const v="$1"</script></html>';
    expect(inspectMarkup(badIframe, true)).toHaveLength(4);
    expect(inspectMarkup('<style>body { color: red; } div span { font-size: 12px; }</style>', true)).toHaveLength(1);
    expect(inspectMarkup('<script type="text/plain">$1</script>', true)).toEqual([]);
  });

  it('reclaims a blocked worker after exactly one second and aborts immediately on teardown', async () => {
    vi.useFakeTimers();
    const terminate = vi.fn();
    const revoke = vi.fn();
    vi.stubGlobal('Worker', class { terminate = terminate; postMessage() {} });
    vi.stubGlobal('URL', {createObjectURL: () => 'blob:mock', revokeObjectURL: revoke});
    try {
      const jobs = [{label:'test',pattern:'/test/'}];
      const task = new AbortController();
      const result = probeRegexes(jobs, task.signal);
      await vi.advanceTimersByTimeAsync(999);
      expect(terminate).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect((await result)[0].problem).toContain('1 秒');
      const next = probeRegexes(jobs,task.signal);
      task.abort();
      expect(terminate).toHaveBeenCalledTimes(2);
      await next;
      expect(revoke).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
  });

  it('prevents staging the same scaffold twice before applying it', async () => {
    const store = createWorkbenchStore();
    store.boundAsset.value = asset();
    const root = document.createElement('div');
    const app = createApp({render: () => h(MvuStudioPane, {store})});
    app.mount(root);
    try {
      const button = Array.from(root.querySelectorAll('button')).find(b => b.textContent?.includes('生成脚手架并推入'))!;
      button.click();
      const count = store.stagingDiffItems.value.length;
      expect(count).toBeGreaterThan(0);
      button.click();
      await nextTick();
      expect(root.textContent).toContain('已有脚手架');
      expect(store.stagingDiffItems.value).toHaveLength(count);
    } finally { app.unmount(); await store.dispose(); }
  });

  it('mounts topology and audit panels, stages order changes only once and provides inspection results', async () => {
    const a = asset({order:14,comment:'lore'});
    const store = createWorkbenchStore();
    store.boundAsset.value = a;
    const root = document.createElement('div');
    const app = createApp({render: () => h('div', [
      h(WorldbookTopologyPane, {asset:a,store}), h(CardAuditPane, {asset:a}),
    ])});
    app.mount(root);
    const click = (text: string) => Array.from(root.querySelectorAll('button')).find(b => b.textContent?.includes(text))!.click();
    try {
      click('整十重排');
      click('整十重排');
      expect(store.stagingDiffItems.value).toHaveLength(1);
      expect(a.worldbook!.entries[0].order).toBe(14);
      click('开始体检');
      await Promise.resolve();
      await nextTick();
      expect(root.textContent).toContain('绿灯条目没有主关键词');
      click('全开场冷启动');
      await vi.waitFor(() => expect(root.textContent).toContain('备选 1'));
    } finally { app.unmount(); await store.dispose(); }
  });
});
