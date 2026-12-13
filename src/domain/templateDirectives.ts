export const TEMPLATE_DIRECTIVES = new Set([
  'activate', 'dont_activate', 'message_formatting', 'generate_before', 'generate_after',
  'render_before', 'render_after', 'dont_preload', 'preload', 'only_preload',
  'initial_variables', 'always_enabled', 'private', 'if', 'iframe', 'preprocessing',
]);

export function hasEjs(text: string): boolean {
  return /<%[\s\S]*?%>|\bgetPromptsInjected\b/.test(text);
}

/** Keep misplaced lines visible. Unknown leading directives are consumed by the template plugin. */
export function parseTemplateHeader(source: string) {
  const directives = new Map<string, string>();
  const warnings: string[] = [];
  const lines = source.split(/\r?\n/);
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/^\s*@@[A-Za-z_]/.test(line)) continue;
    const match = /^@@(\S+)(?:\s+(.*))?$/.exec(line);
    if (!line.startsWith('@@') || i !== start) {
      warnings.push('第 ' + (i + 1) + ' 行装饰器未从首行连续顶格排列，检查缩进或空行。');
      continue;
    }
    start++;
    const name = match?.[1] ?? '';
    if (!TEMPLATE_DIRECTIVES.has(name)) {
      warnings.push('第 ' + (i + 1) + ' 行未知装饰器 @@' + name + '，插件会吞掉这一行。');
      continue;
    }
    directives.set(name, match?.[2]?.trim() ?? '');
  }
  return { directives, warnings, body: start ? lines.slice(start).join('\n') : source };
}

export function previewSlashInput(payload: unknown): string | null {
  const command = (payload as { command?: unknown } | null)?.command;
  if (typeof command !== 'string') return null;
  const match = /^\/setinput(?:\s+([\s\S]*))?$/i.exec(command.trim());
  return match ? (match[1] ?? '') : null;
}
