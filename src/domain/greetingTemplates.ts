import type { BoundAssetState, StagingDiffItem } from '@/types';
import { getCardAlternateGreetings, getCardScopedRegexes, getCardTextField } from './cardCatalogBuilder';
import { generateSafeId } from './fingerprint';

export function appendOpeningOverride(text: string, path: string, rawValue: string): string {
  if (!/^\/(?:[^/]+\/)*[^/]+$/.test(path) || /\/_|~(?![01])/.test(path)) {
    throw Error('请使用 /角色/好感度 形式的可写路径。');
  }
  if (/<UpdateVariable\b/i.test(text)) throw Error('此开场已有变量更新块，请直接编辑原块。');
  let value: unknown;
  try { value = JSON.parse(rawValue); } catch { throw Error('请输入 JSON 值，例如 20、true 或 "傍晚"。'); }
  const json = JSON.stringify([{ op: 'replace', path, value }], null, 2).replace(/</g, '\\u003c');
  return [text, '<UpdateVariable>', '<JSONPatch>', json, '</JSONPatch>', '</UpdateVariable>'].join('\n');
}

const marker = '[开局设置]';
const panel = [
  '```html',
  '<!DOCTYPE html>',
  '<html lang="zh-CN">',
  '<head>',
  '<meta charset="utf-8">',
  '<style>',
  '*{box-sizing:border-box}body{margin:0;padding:12px;background:transparent;color:#eef2f9;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}',
  '#cw-opening{display:flex;flex-direction:column;gap:10px;width:100%;max-width:520px;padding:14px;border:1px solid rgba(109,139,255,.35);border-radius:10px;background:rgba(20,25,37,.88)}',
  '#cw-opening label{display:flex;flex-direction:column;gap:4px;font-size:13px}',
  '#cw-opening input,#cw-opening select,#cw-opening button{padding:8px 10px;border-radius:6px;border:1px solid rgba(255,255,255,.18);background:rgba(12,16,24,.9);color:inherit;font:inherit}',
  '#cw-opening button{cursor:pointer;background:#4f6df5;border-color:transparent;font-weight:600}',
  '#cw-opening button:disabled{opacity:.6;cursor:not-allowed}',
  '</style>',
  '</head>',
  '<body>',
  '<form id="cw-opening"><label>姓名 <input name="hero" required></label>',
  '<label>旁白人称 <select name="voice"><option>我</option><option>你</option></select></label>',
  '<button type="submit">开始故事</button><output></output></form>',
  '<script>',
  'const form = document.getElementById("cw-opening");',
  'form.onsubmit = async event => {',
  '  event.preventDefault();',
  '  const button = form.querySelector("button");',
  '  if (button.disabled) return;',
  '  button.disabled = true;',
  '  let sent = false;',
  '  try {',
  '    const name = form.elements.hero.value.trim();',
  '    const voice = form.elements.voice.value;',
  '    const message = "姓名：" + name + "（姓名仅用于他人称呼或面板展示，旁白主语全程用“" + voice + "”，不以姓名代替人称）。请直接展开首幕。";',
  '    await createChatMessages([{role:"user", message}]);',
  '    sent = true;',
  '    await triggerSlash("/trigger");',
  '  } catch {',
  '    button.disabled = sent;',
  '    form.querySelector("output").textContent = sent ? "已提交，请手动触发生成" : "提交失败，请检查酒馆助手";',
  '  }',
  '};',
  '</script>',
  '</body>',
  '</html>',
  '```',
].join('\n');

export function openingSetupProposals(asset: BoundAssetState, staged: StagingDiffItem[]) {
  const now = Date.now();
  const result: StagingDiffItem[] = [];
  const pending = staged.filter(i => i.targetAvatar === asset.avatar && i.status !== 'applied');
  function add(op: StagingDiffItem['op'], summary: string) {
    result.push({ id: generateSafeId('opening'), targetAvatar: asset.avatar, op, summary,
      status: 'pending', selected: true, createdAt: now, updatedAt: now });
  }
  if (![getCardTextField(asset.card, 'first_mes'), ...getCardAlternateGreetings(asset.card)].some(t => t.includes(marker)) &&
      !pending.some(i => i.op.kind === 'greeting_add' && i.op.value.includes(marker))) {
    add({ kind: 'greeting_add', value: marker }, '新增第 0 楼开局设置备选开场');
  }
  const findRegex = '/\\[开局设置\\]/g';
  if (!getCardScopedRegexes(asset.card).some(r => r.findRegex.includes('开局设置')) &&
      !pending.some(i => i.op.kind === 'regex_add' && i.op.script.findRegex === findRegex)) {
    add({ kind: 'regex_add', script: { scriptName: '开局设置 · 旁白人称', placement: [2], markdownOnly: true,
      promptOnly: false, runOnEdit: true, disabled: false, findRegex, replaceString: panel } }, '新增开局设置表单 · 卡级显示正则');
  }
  return result;
}
