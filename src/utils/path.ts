import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export function sanitizeFileName(name: string): string {
  return name
    .replace(/[\u2000-\u200f\u202a-\u202e\ufeff]/g, '')
    .replace(/[/\\:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
}

export function expandHome(inputPath: string): string {
  if (inputPath === '~') return homedir();
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return join(homedir(), inputPath.slice(2));
  }
  return inputPath;
}

export function resolveOutputDir(outputDir?: string, defaultSubdir?: string): string {
  if (outputDir) {
    return resolve(expandHome(outputDir));
  }
  const base = join(homedir(), 'xiaoetong_download');
  return defaultSubdir ? join(base, sanitizeFileName(defaultSubdir)) : base;
}

export function formatDuration(seconds?: number): string {
  if (!seconds || seconds <= 0) return '';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function parseRangeSpec(spec: string, maxLen: number): number[] {
  const result = new Set<number>();
  const parts = spec.split(',').map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const rangeMatch = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (start < 1 || end < start) {
        throw new Error(`无效范围: "${part}"`);
      }
      for (let i = start; i <= Math.min(end, maxLen); i++) {
        result.add(i);
      }
    } else if (/^\d+$/.test(part)) {
      const n = Number(part);
      if (n >= 1 && n <= maxLen) result.add(n);
    } else {
      throw new Error(`无效序号或范围: "${part}" (示例: 1-5,7,10-11)`);
    }
  }
  return [...result].sort((a, b) => a - b);
}
