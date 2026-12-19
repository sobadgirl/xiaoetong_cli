import { createWriteStream, existsSync, mkdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import { createDecipheriv } from 'node:crypto';
import axios from 'axios';
import type { AxiosInstance } from 'axios';
import chalk from 'chalk';
import ora, { type Ora } from 'ora';
import { getVideoDetail, getPlayUrl, getAliveBaseInfo, getLookbackList } from '../api/course.js';
import { buildTree, flattenLessons, getH5AuthContext } from './course.js';
import { createH5ApiClient } from '../api/client.js';
import { parseRangeSpec, resolveOutputDir, sanitizeFileName } from '../utils/path.js';

// ── Video URL decoding ─────────────────────────────────────────────

interface VideoUrlItem {
  definition_name: string;
  definition_p: string;
  url: string;
}

function decodeVideoUrls(encoded: string): VideoUrlItem[] {
  // Strategy 1: direct base64
  try {
    const decoded = Buffer.from(encoded, 'base64').toString('utf-8');
    const parsed = JSON.parse(decoded);
    if (Array.isArray(parsed)) return parsed;
  } catch { /* try next */ }

  // Strategy 2: replace known special chars then base64
  try {
    const cleaned = encoded
      .replace(/@/g, 'M')
      .replace(/\$/g, 'c')
      .replace(/#/g, 'g')
      .replace(/%/g, '4');
    const decoded = Buffer.from(cleaned, 'base64').toString('utf-8');
    const parsed = JSON.parse(decoded);
    if (Array.isArray(parsed)) return parsed;
  } catch { /* try next */ }

  // Strategy 3: URL-safe base64
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const base64 = padded + '='.repeat((4 - padded.length % 4) % 4);
    const decoded = Buffer.from(base64, 'base64').toString('utf-8');
    const parsed = JSON.parse(decoded);
    if (Array.isArray(parsed)) return parsed;
  } catch { /* give up */ }

  return [];
}

// ── File download with progress ────────────────────────────────────

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatSpeed(bytesPerSec: number): string {
  return `${formatBytes(bytesPerSec)}/s`;
}

async function downloadFile(
  url: string,
  destPath: string,
  spinner: Ora,
): Promise<void> {
  const response = await axios.get(url, {
    responseType: 'stream',
    timeout: 30000,
  });

  const totalLength = parseInt(String(response.headers['content-length'] || '0'), 10);
  let downloaded = 0;
  let lastTime = Date.now();
  let lastDownloaded = 0;

  // Check if it's an m3u8 playlist
  const contentType = String(response.headers['content-type'] || '');
  if (
    contentType.includes('mpegurl') ||
    contentType.includes('application/vnd.apple.mpegurl') ||
    url.includes('.m3u8')
  ) {
    throw new Error(
      '该视频使用 HLS (m3u8) 流式传输，无法直接下载。\n' +
      '提示: 可安装 ffmpeg 后使用命令下载:\n' +
      chalk.cyan(`  ffmpeg -i "${url}" -c copy "${destPath}"`),
    );
  }

  await new Promise<void>((resolve, reject) => {
    const stream = createWriteStream(destPath);

    response.data.on('data', (chunk: Buffer) => {
      downloaded += chunk.length;
      const now = Date.now();
      const elapsed = (now - lastTime) / 1000;

      if (elapsed >= 0.5) {
        const speed = (downloaded - lastDownloaded) / elapsed;
        lastTime = now;
        lastDownloaded = downloaded;

        if (totalLength > 0) {
          const pct = ((downloaded / totalLength) * 100).toFixed(1);
          spinner.text = `${formatBytes(downloaded)} / ${formatBytes(totalLength)} (${pct}%) ${formatSpeed(speed)}`;
        } else {
          spinner.text = `已下载 ${formatBytes(downloaded)} ${formatSpeed(speed)}`;
        }
      }
    });

    response.data.pipe(stream);

    stream.on('finish', () => {
      spinner.text = `${formatBytes(downloaded)} 下载完成`;
      resolve();
    });

    stream.on('error', reject);
    response.data.on('error', reject);
  });
}

// ── M3U8 parsing ───────────────────────────────────────────────────

interface M3U8Info {
  keyUrl: string;
  ivHex: string;
  segments: string[];
}

function parseM3U8(text: string, m3u8Url: string): M3U8Info {
  const lines = text.split('\n');
  let keyUrl = '';
  let ivHex = '00000000000000000000000000000000';
  const segments: string[] = [];
  const baseUrl = m3u8Url.substring(0, m3u8Url.lastIndexOf('/') + 1);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('#EXT-X-KEY')) {
      const uriMatch = line.match(/URI="([^"]+)"/);
      if (uriMatch) keyUrl = uriMatch[1];
      const ivMatch = line.match(/IV=0x([0-9a-fA-F]+)/);
      if (ivMatch) ivHex = ivMatch[1];
    } else if (line && !line.startsWith('#')) {
      try {
        segments.push(new URL(line, baseUrl).href);
      } catch {
        segments.push(line);
      }
    }
  }

  return { keyUrl, ivHex, segments };
}

// ── AES-128-CBC decryption ─────────────────────────────────────────

function decryptSegment(encrypted: Buffer, key: Buffer, iv: Buffer): Buffer {
  const decipher = createDecipheriv('aes-128-cbc', key, iv);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

async function fetchSegmentWithRetry(
  url: string,
  headers: Record<string, string>,
  maxRetries = 5,
): Promise<Buffer> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const resp = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 30000,
        headers,
      });
      return Buffer.from(resp.data as ArrayBuffer);
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries) {
        const delayMs = Math.min(500 * Math.pow(2, attempt), 8000);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastErr;
}

async function downloadHlsSegments(
  segments: string[],
  outputPath: string,
  cdnHeaders: Record<string, string>,
  spinner: Ora,
  aesKey?: Buffer,
  iv?: Buffer,
  concurrency = 8,
): Promise<void> {
  const total = segments.length;
  const writeStream = createWriteStream(outputPath);
  const ready = new Map<number, Buffer>();
  let nextFetch = 0;
  let nextWrite = 0;
  let completed = 0;
  let downloadedBytes = 0;
  let aborted = false;
  let writeChain: Promise<void> = Promise.resolve();

  const flushReady = () => {
    writeChain = writeChain.then(async () => {
      while (ready.has(nextWrite)) {
        const buf = ready.get(nextWrite)!;
        ready.delete(nextWrite);
        nextWrite++;
        await new Promise<void>((resolve, reject) => {
          writeStream.write(buf, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      }
    });
    return writeChain;
  };

  const worker = async () => {
    while (!aborted) {
      const idx = nextFetch++;
      if (idx >= total) return;

      const raw = await fetchSegmentWithRetry(segments[idx], cdnHeaders);
      if (aborted) return;

      const chunk = aesKey && iv ? decryptSegment(raw, aesKey, iv) : raw;
      downloadedBytes += raw.length;
      completed++;
      spinner.text = `下载分片 ${completed}/${total} (${formatBytes(downloadedBytes)})`;

      ready.set(idx, chunk);
      await flushReady();
    }
  };

  try {
    const workerCount = Math.min(concurrency, total);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    await writeChain;
  } catch (err) {
    aborted = true;
    writeStream.destroy();
    try { unlinkSync(outputPath); } catch { /* ignore */ }
    throw err;
  }

  await new Promise<void>((resolve, reject) => {
    writeStream.end((err: Error | null | undefined) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

// ── ffmpeg conversion ───────────────────────────────────────────────

function hasFfmpeg(): boolean {
  try {
    execSync('ffmpeg -version', { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function convertTsToMp4(tsPath: string): string {
  const mp4Path = tsPath.replace(/\.ts$/, '.mp4');
  execSync(`ffmpeg -y -i "${tsPath}" -c copy "${mp4Path}"`, { stdio: 'ignore' });
  unlinkSync(tsPath);
  return mp4Path;
}

// ── Live replay download ────────────────────────────────────────────

async function downloadLiveReplay(
  h5Client: ReturnType<typeof import('../api/client.js')['createH5ApiClient']>,
  koToken: string,
  appId: string,
  courseId: string,
  lessonId: string,
  outputPath: string,
  spinner: Ora,
): Promise<void> {
  // Phase A: get base info (title, alive_state)
  spinner.text = '正在获取直播回放信息...';
  const baseResult = await getAliveBaseInfo(h5Client, koToken, {
    resourceId: lessonId,
    productId: courseId,
  });

  if (baseResult.code !== 0) {
    throw new Error(`获取直播信息失败: ${baseResult.msg}`);
  }

  const { alive_info, alive_conf } = baseResult.data;

  if (alive_info.alive_state !== 3) {
    throw new Error('该直播尚未结束，无法下载回放');
  }

  if (!alive_conf.is_lookback) {
    throw new Error('该直播不支持回放下载');
  }

  // Phase B: get lookback m3u8 URL
  spinner.text = '正在获取回放播放地址...';
  const lookbackResult = await getLookbackList(h5Client, koToken, {
    appId,
    aliveId: lessonId,
  });

  if (lookbackResult.code !== 0) {
    throw new Error(`获取回放列表失败: ${lookbackResult.msg}`);
  }

  const lines = lookbackResult.data;
  if (!lines || lines.length === 0) {
    throw new Error('未找到回放视频');
  }

  // Pick default line, then first line
  const line = lines.find(l => l.default) || lines[0];
  if (!line.line_sharpness || line.line_sharpness.length === 0) {
    throw new Error('回放列表中无可用清晰度');
  }

  // Pick default sharpness (usually origin)
  const sharpness = line.line_sharpness.find(s => s.default) || line.line_sharpness[0];
  const m3u8Url = sharpness.url;

  // Phase C: download m3u8
  const cdnHeaders = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
    Referer: 'https://study.xiaoe-tech.com/',
  };

  spinner.text = '正在下载播放列表...';
  let m3u8Text: string;
  try {
    const m3u8Resp = await axios.get(m3u8Url, { responseType: 'text', headers: cdnHeaders });
    m3u8Text = m3u8Resp.data as string;
  } catch (err) {
    throw new Error(
      `下载播放列表失败 (${(err as { response?: { status: number } }).response?.status ?? '网络错误'}): ${m3u8Url}`,
    ), { cause: err };
  }
  const m3u8Info = parseM3U8(m3u8Text, m3u8Url);

  if (m3u8Info.segments.length === 0) {
    throw new Error('播放列表中无视频分片');
  }

  // Phase D: optionally fetch AES key
  let aesKey: Buffer | undefined;
  let iv: Buffer | undefined;
  if (m3u8Info.keyUrl) {
    spinner.text = '正在获取解密密钥...';
    const keyResp = await axios.get(m3u8Info.keyUrl, { responseType: 'arraybuffer', headers: cdnHeaders });
    aesKey = Buffer.from(keyResp.data as ArrayBuffer);
    if (aesKey.length !== 16) {
      throw new Error(`无效加密密钥长度: ${aesKey.length} (期望 16 字节)`);
    }
    iv = Buffer.from(m3u8Info.ivHex.padStart(32, '0'), 'hex');
  }

  // Phase E: download segments concurrently (decrypt if encrypted)
  await downloadHlsSegments(m3u8Info.segments, outputPath, cdnHeaders, spinner, aesKey, iv);
}

// ── DRM video download ─────────────────────────────────────────────

interface SelectedDrmStream {
  key: string;
  url: string;
  isHls: boolean;
}

function selectDrmStream(
  playList: Record<string, Record<string, unknown>>,
  quality?: string,
  audioOnly?: boolean,
): SelectedDrmStream {
  const entries = Object.entries(playList).filter(
    ([, v]) => typeof v?.play_url === 'string' && v.play_url.length > 0,
  );

  if (entries.length === 0) {
    throw new Error('getPlayUrl 响应中没有可用的播放地址');
  }

  const normalized = (audioOnly ? 'mp3' : quality)?.toLowerCase().trim();
  if (normalized) {
    const exact = entries.find(([k]) => k.toLowerCase() === normalized);
    if (exact) {
      return {
        key: exact[0],
        url: exact[1].play_url as string,
        isHls: exact[0].toLowerCase().includes('hls') || (exact[1].play_url as string).includes('.m3u8'),
      };
    }
    const hlsMatch = entries.find(([k]) => k.toLowerCase() === `${normalized}_hls`);
    if (hlsMatch) {
      return {
        key: hlsMatch[0],
        url: hlsMatch[1].play_url as string,
        isHls: true,
      };
    }
    const partial = entries.find(([k]) => k.toLowerCase().includes(normalized));
    if (partial) {
      return {
        key: partial[0],
        url: partial[1].play_url as string,
        isHls: partial[0].toLowerCase().includes('hls') || (partial[1].play_url as string).includes('.m3u8'),
      };
    }
    throw new Error(
      `未找到清晰度/格式 "${normalized}"，可用: ${entries.map(([k]) => k).join(', ')}`,
    );
  }

  const preferredOrder = ['1080p_hls', '720p_hls', '480p_hls', '360p_hls'];
  for (const key of preferredOrder) {
    const found = entries.find(([k]) => k === key);
    if (found) {
      return { key: found[0], url: found[1].play_url as string, isHls: true };
    }
  }
  const anyHls = entries.find(([k]) => k.endsWith('_hls'));
  if (anyHls) {
    return { key: anyHls[0], url: anyHls[1].play_url as string, isHls: true };
  }
  return {
    key: entries[0][0],
    url: entries[0][1].play_url as string,
    isHls: (entries[0][1].play_url as string).includes('.m3u8'),
  };
}

async function downloadDrmVideo(
  h5Client: AxiosInstance,
  koToken: string,
  appId: string,
  userId: string,
  playSign: string,
  outputBasePath: string,
  spinner: Ora,
  options: { quality?: string; audioOnly?: boolean } = {},
): Promise<{ outputPath: string; streamKey: string; isHls: boolean }> {
  // Phase A: get play URL via getPlayUrl API
  const playResult = await getPlayUrl(h5Client, koToken, {
    orgAppId: appId,
    appId,
    userId: userId || '',
    playSign: [playSign],
  });

  if (playResult.code !== 0) {
    throw new Error(`获取 DRM 播放地址失败: ${playResult.msg}`);
  }

  // Response structure: data.<hash>.play_list.<quality>.play_url
  const data = playResult.data as Record<string, unknown>;
  const firstEntry = Object.values(data)[0] as Record<string, unknown> | undefined;
  const playList = firstEntry?.play_list as Record<string, Record<string, unknown>> | undefined;

  if (!playList) {
    throw new Error(
      `getPlayUrl 响应中无 play_list\n` +
      `API code=${playResult.code} data=${JSON.stringify(playResult.data)}`,
    );
  }

  const stream = selectDrmStream(playList, options.quality, options.audioOnly);

  if (!stream.isHls) {
    const ext = stream.key.toLowerCase().includes('mp3') ? '.mp3' : '.mp4';
    const destPath = `${outputBasePath}${ext}`;
    await downloadFile(stream.url, destPath, spinner);
    return { outputPath: destPath, streamKey: stream.key, isHls: false };
  }

  const outputPath = `${outputBasePath}.ts`;

  // Headers to mimic browser behavior (CDN may reject without these)
  const cdnHeaders = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
    Referer: 'https://study.xiaoe-tech.com/',
  };

  // Phase B: download and parse m3u8
  spinner.text = '正在下载播放列表...';
  let m3u8Text: string;
  try {
    const m3u8Resp = await axios.get(stream.url, { responseType: 'text', headers: cdnHeaders });
    m3u8Text = m3u8Resp.data as string;
  } catch (err) {
    throw new Error(
      `下载播放列表失败 (${(err as { response?: { status: number } }).response?.status ?? '网络错误'}): ${stream.url}`,
      { cause: err },
    );
  }
  const m3u8Info = parseM3U8(m3u8Text, stream.url);

  if (m3u8Info.segments.length === 0) {
    throw new Error('播放列表中无视频分片');
  }

  if (!m3u8Info.keyUrl) {
    throw new Error('播放列表中未找到加密密钥地址');
  }

  // Phase C: fetch AES key
  spinner.text = '正在获取解密密钥...';
  const keyResp = await axios.get(m3u8Info.keyUrl, { responseType: 'arraybuffer', headers: cdnHeaders });
  const aesKey = Buffer.from(keyResp.data as ArrayBuffer);

  if (aesKey.length !== 16) {
    throw new Error(`无效加密密钥长度: ${aesKey.length} (期望 16 字节)`);
  }

  const iv = Buffer.from(m3u8Info.ivHex.padStart(32, '0'), 'hex');

  // Phase D: download and decrypt segments concurrently
  await downloadHlsSegments(m3u8Info.segments, outputPath, cdnHeaders, spinner, aesKey, iv);
  return { outputPath, streamKey: stream.key, isHls: true };
}

// ── Shared download core ────────────────────────────────────────────

export interface DownloadContext {
  appId: string;
  userId: string;
  title: string;
  h5Client: AxiosInstance;
  koToken: string;
  cookies?: Record<string, string>;
}

export interface DownloadOptions {
  quality?: string;
  audioOnly?: boolean;
  outputDir?: string;
  fileName?: string;
  force?: boolean;
  json?: boolean;
  all?: boolean;
  range?: string;
  prefixIndex?: boolean;
  subfolder?: boolean;
  concurrency?: number;
}

export interface DownloadResult {
  lessonId: string;
  title: string;
  outputPath: string;
  sizeBytes?: number;
  skipped: boolean;
  format: string;
  stream?: string;
}

function findExistingFile(basePath: string, exts: string[]): { path: string; size: number } | null {
  for (const ext of exts) {
    const candidate = `${basePath}${ext}`;
    if (existsSync(candidate)) {
      try {
        const stat = statSync(candidate);
        if (stat.size > 0) return { path: candidate, size: stat.size };
      } catch { /* ignore */ }
    }
  }
  return null;
}

export async function downloadAttachment(
  url: string,
  destPath: string,
  label?: string,
  json = false,
): Promise<{ path: string; sizeBytes: number; skipped: boolean }> {
  if (existsSync(destPath)) {
    const stat = statSync(destPath);
    if (stat.size > 0) {
      if (!json) {
        console.log(chalk.yellow(`文件已存在，跳过: ${destPath} (${formatBytes(stat.size)})`));
      }
      return { path: destPath, sizeBytes: stat.size, skipped: true };
    }
  }

  const spinner = json ? ora({ isSilent: true }) : ora(`正在下载附件: ${label || destPath}`).start();
  try {
    await downloadFile(url, destPath, spinner);
    const size = statSync(destPath).size;
    if (!json) spinner.succeed(chalk.green(`附件下载完成: ${destPath} (${formatBytes(size)})`));
    return { path: destPath, sizeBytes: size, skipped: false };
  } catch (err) {
    if (!json) spinner.fail(chalk.red(`附件下载失败: ${err instanceof Error ? err.message : String(err)}`));
    throw err;
  }
}

export async function downloadWithContext(
  ctx: DownloadContext,
  targetCourseId: string,
  lessonId: string,
  options: DownloadOptions = {},
): Promise<DownloadResult> {
  const quiet = Boolean(options.json);
  const spinner = ora({ text: '正在获取视频信息...', isSilent: quiet }).start();

  try {
    const baseDir = resolveOutputDir(options.outputDir, ctx.title || targetCourseId);
    mkdirSync(baseDir, { recursive: true });

    // ── Live replay path (l_ prefix) ────────────────────────────────
    if (lessonId.startsWith('l_')) {
      const aliveBaseUrl = ctx.h5Client.defaults.baseURL?.replace('xiaoeknow.com', 'xiaoecloud.com')
        || ctx.h5Client.defaults.baseURL;
      const aliveClient = aliveBaseUrl !== ctx.h5Client.defaults.baseURL
        ? createH5ApiClient(aliveBaseUrl!)
        : ctx.h5Client;

      spinner.text = '正在获取直播回放信息...';

      const baseResult = await getAliveBaseInfo(aliveClient, ctx.koToken, {
        resourceId: lessonId,
        productId: targetCourseId,
      });

      if (baseResult.code !== 0) {
        throw new Error(`获取直播信息失败: ${baseResult.msg}`);
      }

      const { alive_info, alive_conf } = baseResult.data;
      const title = alive_info.title || lessonId;

      if (alive_info.alive_state !== 3) {
        throw new Error('该直播尚未结束，无法下载回放');
      }
      if (!alive_conf.is_lookback) {
        throw new Error('该直播不支持回放');
      }

      const videoName = sanitizeFileName(options.fileName || title);
      const basePath = join(baseDir, videoName);
      const outputPath = `${basePath}.ts`;

      if (!options.force) {
        const existing = findExistingFile(basePath, ['.mp4', '.ts']);
        if (existing) {
          spinner.info(chalk.yellow(`文件已存在: ${existing.path} (${formatBytes(existing.size)})`));
          return {
            lessonId,
            title,
            outputPath: existing.path,
            sizeBytes: existing.size,
            skipped: true,
            format: 'live_replay',
          };
        }
      }

      spinner.succeed(chalk.green(`${title} (直播回放)`));
      if (!quiet) {
        console.log(chalk.gray('使用 HLS 分片下载模式'));
        console.log(chalk.gray(`保存到: ${outputPath}`));
        console.log();
      }

      const downloadSpinner = ora({ text: '正在获取回放播放地址...', isSilent: quiet }).start();
      await downloadLiveReplay(
        aliveClient,
        ctx.koToken,
        ctx.appId,
        targetCourseId,
        lessonId,
        outputPath,
        downloadSpinner,
      );

      let finalPath = outputPath;
      if (hasFfmpeg()) {
        downloadSpinner.text = '正在转换为 mp4...';
        try {
          finalPath = convertTsToMp4(outputPath);
          downloadSpinner.succeed(chalk.green(`下载完成: ${finalPath}`));
        } catch {
          downloadSpinner.succeed(chalk.green(`下载完成: ${outputPath}`));
          if (!quiet) console.log(chalk.yellow('提示: ffmpeg 转换失败，已保留 .ts 文件'));
        }
      } else {
        downloadSpinner.succeed(chalk.green(`下载完成: ${outputPath}`));
        if (!quiet) {
          console.log(
            chalk.yellow('提示: 未检测到 ffmpeg，文件保存为 .ts 格式') + '\n' +
            chalk.cyan('      macOS: brew install ffmpeg'),
          );
        }
      }
      const sizeBytes = existsSync(finalPath) ? statSync(finalPath).size : undefined;
      return { lessonId, title, outputPath: finalPath, sizeBytes, skipped: false, format: 'live_replay' };
    }

    // ── Video path (v_ prefix) ──────────────────────────────────────
    spinner.text = '正在获取视频详情...';

    const videoResult = await getVideoDetail(ctx.h5Client, ctx.koToken, {
      resourceId: lessonId,
      productId: targetCourseId,
    });

    if (videoResult.code !== 0) {
      throw new Error(`获取视频详情失败: ${videoResult.msg}`);
    }

    const { video_info, video_urls } = videoResult.data;
    if (!video_info) {
      throw new Error('未找到视频信息，请确认课时 ID 是否为视频类型');
    }

    const rawTitle = video_info.file_name
      ? video_info.file_name.replace(/\.mp4$/i, '')
      : lessonId;
    const videoName = sanitizeFileName(options.fileName || rawTitle);
    const basePath = join(baseDir, videoName);

    if (video_info.is_drm) {
      const checkExts = options.audioOnly || options.quality?.toLowerCase() === 'mp3'
        ? ['.mp3']
        : ['.mp4', '.ts'];

      if (!options.force) {
        const existing = findExistingFile(basePath, checkExts);
        if (existing) {
          spinner.info(chalk.yellow(`文件已存在: ${existing.path} (${formatBytes(existing.size)})`));
          return {
            lessonId,
            title: video_info.file_name || lessonId,
            outputPath: existing.path,
            sizeBytes: existing.size,
            skipped: true,
            format: 'drm',
          };
        }
      }

      if (!video_info.play_sign) {
        throw new Error('未获取到 play_sign，无法下载 DRM 视频');
      }

      spinner.succeed(chalk.green(`${video_info.file_name || lessonId} (DRM加密视频)`));
      if (!quiet) {
        console.log(chalk.gray(options.audioOnly ? '音频模式 (mp3)' : '检测到 DRM 加密，使用 HLS 分片下载模式'));
        console.log(chalk.gray(`目标目录: ${baseDir}`));
        console.log();
      }

      const downloadSpinner = ora({ text: '正在获取 DRM 播放地址...', isSilent: quiet }).start();
      const { outputPath, streamKey, isHls } = await downloadDrmVideo(
        ctx.h5Client,
        ctx.koToken,
        video_info.app_id || ctx.appId,
        ctx.userId,
        video_info.play_sign,
        basePath,
        downloadSpinner,
        { quality: options.quality, audioOnly: options.audioOnly },
      );

      let finalPath = outputPath;
      if (isHls) {
        if (hasFfmpeg()) {
          downloadSpinner.text = '正在转换为 mp4...';
          try {
            finalPath = convertTsToMp4(outputPath);
            downloadSpinner.succeed(chalk.green(`下载完成: ${finalPath}`));
          } catch {
            downloadSpinner.succeed(chalk.green(`下载完成: ${outputPath}`));
            if (!quiet) console.log(chalk.yellow('提示: ffmpeg 转换失败，已保留 .ts 文件'));
          }
        } else {
          downloadSpinner.succeed(chalk.green(`下载完成: ${outputPath}`));
          if (!quiet) {
            console.log(
              chalk.yellow('提示: 未检测到 ffmpeg，文件保存为 .ts 格式') + '\n' +
              chalk.cyan('      macOS: brew install ffmpeg'),
            );
          }
        }
      } else {
        downloadSpinner.succeed(chalk.green(`下载完成: ${finalPath}`));
      }

      const sizeBytes = existsSync(finalPath) ? statSync(finalPath).size : undefined;
      return {
        lessonId,
        title: video_info.file_name || lessonId,
        outputPath: finalPath,
        sizeBytes,
        skipped: false,
        format: isHls ? 'drm_hls' : 'drm_direct',
        stream: streamKey,
      };
    }

    // Non-DRM path
    let urlList: VideoUrlItem[] = [];
    if (video_urls) {
      urlList = decodeVideoUrls(video_urls);
    }

    if (urlList.length === 0) {
      throw new Error('无法解析视频播放地址');
    }

    let selected: VideoUrlItem;
    if (options.quality) {
      const match = urlList.find(
        (item) =>
          item.definition_name === options.quality ||
          item.definition_p === options.quality,
      );
      if (!match) {
        throw new Error(
          `未找到清晰度 "${options.quality}"，可用: ${urlList.map((u) => u.definition_name).join(', ')}`,
        );
      }
      selected = match;
    } else {
      selected = urlList[urlList.length - 1];
    }

    const ext = selected.url.includes('.m3u8') ? '.ts' : '.mp4';
    const outputPath = `${basePath}${ext}`;

    if (!options.force) {
      const existing = findExistingFile(basePath, ['.mp4', '.ts']);
      if (existing) {
        spinner.info(chalk.yellow(`文件已存在: ${existing.path} (${formatBytes(existing.size)})`));
        return {
          lessonId,
          title: video_info.file_name || lessonId,
          outputPath: existing.path,
          sizeBytes: existing.size,
          skipped: true,
          format: 'direct',
          stream: selected.definition_name,
        };
      }
    }

    spinner.succeed(
      chalk.green(`${video_info.file_name || lessonId} (${selected.definition_name})`),
    );
    if (!quiet) {
      console.log(chalk.gray(`清晰度: ${selected.definition_name} (${selected.definition_p})`));
      console.log(chalk.gray(`保存到: ${outputPath}`));
      console.log();
    }

    const downloadSpinner = ora({ text: '正在下载...', isSilent: quiet }).start();
    await downloadFile(selected.url, outputPath, downloadSpinner);
    downloadSpinner.succeed(chalk.green(`下载完成: ${outputPath}`));
    const sizeBytes = existsSync(outputPath) ? statSync(outputPath).size : undefined;
    return {
      lessonId,
      title: video_info.file_name || lessonId,
      outputPath,
      sizeBytes,
      skipped: false,
      format: 'direct',
      stream: selected.definition_name,
    };
  } catch (err) {
    spinner.fail(chalk.red(err instanceof Error ? err.message : String(err)));
    throw err;
  }
}

export interface BatchLessonInput {
  index: number;
  id: string;
  title: string;
  resourceType: number;
}

export async function downloadBatchWithContext(
  ctx: DownloadContext,
  targetCourseId: string,
  lessons: BatchLessonInput[],
  options: DownloadOptions = {},
): Promise<DownloadResult[]> {
  const downloadable = lessons.filter(
    (l) => l.resourceType === 3 || l.resourceType === 4 || l.id.startsWith('v_') || l.id.startsWith('l_'),
  );
  if (downloadable.length === 0) {
    throw new Error('该课程中没有可下载的视频/直播回放课时');
  }

  let selected = downloadable;
  if (options.range) {
    const indices = new Set(parseRangeSpec(options.range, downloadable.length));
    selected = downloadable.filter((_, i) => indices.has(i + 1));
  }

  if (selected.length === 0) {
    throw new Error('按指定范围筛选后没有匹配到任何课时');
  }

  const rootDir = resolveOutputDir(options.outputDir, ctx.title || targetCourseId);
  const padWidth = Math.max(2, String(downloadable.length).length);
  const results: DownloadResult[] = [];
  const errors: Array<{ id: string; title: string; error: string }> = [];

  if (!options.json) {
    console.log(chalk.cyan(`准备批量下载 ${selected.length} 个课时到: ${rootDir}`));
    console.log();
  }

  for (let i = 0; i < selected.length; i++) {
    const lesson = selected[i];
    const num = String(lesson.index).padStart(padWidth, '0');
    const cleanTitle = sanitizeFileName(lesson.title);
    const lessonDir = options.subfolder ? join(rootDir, `${num} ${cleanTitle}`) : rootDir;
    const fileName = options.prefixIndex ? `${num}-${cleanTitle}` : undefined;

    if (!options.json) {
      console.log(chalk.bold(`[${i + 1}/${selected.length}] ${num}. ${lesson.title} (${lesson.id})`));
    }

    try {
      const res = await downloadWithContext(ctx, targetCourseId, lesson.id, {
        ...options,
        outputDir: lessonDir,
        fileName,
      });
      results.push(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push({ id: lesson.id, title: lesson.title, error: msg });
      if (!options.json) {
        console.log(chalk.red(`  下载失败，继续下一个: ${msg}`));
      }
    }

    if (!options.json && i < selected.length - 1) {
      console.log();
    }
  }

  if (options.json) {
    console.log(JSON.stringify({
      course_id: targetCourseId,
      title: ctx.title,
      output_dir: rootDir,
      total: selected.length,
      succeeded: results.length,
      failed: errors.length,
      results,
      errors,
    }, null, 2));
  } else {
    console.log();
    console.log(chalk.green(`批量下载结束：成功 ${results.length} / ${selected.length}，失败 ${errors.length}`));
  }

  if (errors.length > 0 && results.length === 0) {
    throw new Error(`全部 ${errors.length} 个课时下载失败`);
  }

  return results;
}

// ── Main download function (regular courses) ────────────────────────

export async function downloadVideo(
  courseId: string,
  lessonId: string | undefined,
  options: DownloadOptions = {},
): Promise<void> {
  try {
    const { course, h5Client, koToken, cookies } = await getH5AuthContext(courseId);
    const ctx: DownloadContext = {
      appId: course.app_id,
      userId: course.user_id || '',
      title: course.title || courseId,
      h5Client,
      koToken,
      cookies,
    };

    if (options.all || options.range || !lessonId) {
      const tree = await buildTree(h5Client, koToken, course.app_id, courseId, '0');
      const lessons = flattenLessons(tree).map((l, idx) => ({
        index: idx + 1,
        id: l.resourceId || l.id,
        title: l.title,
        resourceType: l.resourceType,
      }));
      await downloadBatchWithContext(ctx, courseId, lessons, options);
      return;
    }

    const res = await downloadWithContext(ctx, courseId, lessonId, options);
    if (options.json) {
      console.log(JSON.stringify(res, null, 2));
    }
  } catch (err) {
    if (options.json) {
      console.log(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    } else {
      console.error(chalk.red(`错误: ${err instanceof Error ? err.message : String(err)}`));
    }
    process.exit(1);
  }
}
