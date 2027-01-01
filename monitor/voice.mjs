import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
const MAX_AUDIO_SECONDS = 300;
const AUDIO_EXTENSIONS = /\.(?:ogg|opus|mp3|wav|m4a|webm|flac|aac)$/i;

function config(overrides = {}) {
  return {
    bin: overrides.bin || process.env.WHISPER_BIN || "/home/eric/whisper.cpp/build/bin/whisper-cli",
    model:
      overrides.model ||
      process.env.WHISPER_MODEL ||
      "/var/lib/webproxy-ai-bot/models/ggml-base-q5_1.bin",
    lang: overrides.lang || process.env.WHISPER_LANG || "es",
    threads: String(
      Math.max(1, Math.min(8, Number(overrides.threads || process.env.WHISPER_THREADS) || 4)),
    ),
  };
}

export function isAudioAttachment(attachment) {
  if (!attachment?.url) return false;
  const type = String(attachment.contentType || "").toLowerCase();
  const name = String(attachment.name || "");
  return type.startsWith("audio/") || AUDIO_EXTENSIONS.test(name);
}

export async function transcribeAudioBuffer(buffer, overrides = {}) {
  if (!buffer?.length) throw new Error("audio vacío");
  if (buffer.length > MAX_AUDIO_BYTES) throw new Error("audio demasiado grande");
  const cfg = config(overrides);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wp-voice-"));
  try {
    const input = path.join(dir, "input-audio");
    const wav = path.join(dir, "audio.wav");
    const outBase = path.join(dir, "transcript");
    const outTxt = `${outBase}.txt`;
    fs.writeFileSync(input, buffer, { mode: 0o600 });
    await execFileAsync(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        input,
        "-vn",
        "-t",
        String(MAX_AUDIO_SECONDS),
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        wav,
      ],
      { timeout: 30000, maxBuffer: 1024 * 1024 },
    );
    const stat = fs.statSync(wav);
    if (!stat.size) throw new Error("no se pudo convertir el audio");
    try {
      await execFileAsync(
        cfg.bin,
        ["-m", cfg.model, "-f", wav, "-l", cfg.lang, "-t", cfg.threads, "-nt", "-otxt", "-of", outBase],
        { timeout: 180000, maxBuffer: 2 * 1024 * 1024, encoding: "utf8" },
      );
    } catch (error) {
      throw new Error(
        error?.killed || error?.signal
          ? "la transcripción tardó demasiado"
          : `whisper-cli: ${String(error?.stderr || error?.message || error).slice(0, 180)}`,
      );
    }
    let text = "";
    if (fs.existsSync(outTxt)) text = fs.readFileSync(outTxt, "utf8");
    text = text
      .replace(/^```[\w-]*\s*/i, "")
      .replace(/\s*```$/i, "")
      .replace(/[\[(](?:BLANK_AUDIO|MUSIC|SILENCE|INAUDIBLE|M[ÚU]SICA)[\])]/gi, " ")
      .replace(/\b(?:BLANK_AUDIO|MUSIC|SILENCE|INAUDIBLE)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!text || /^\[?\s*(?:sin voz|silencio|blank_audio|music)\s*\]?$/i.test(text)) return "";
    return text.slice(0, 4000);
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {}
  }
}

export async function transcribeDiscordAudio(attachment, overrides = {}) {
  if (!attachment?.url) throw new Error("audio sin URL");
  if (Number(attachment.size || 0) > MAX_AUDIO_BYTES) throw new Error("audio demasiado grande");
  const response = await fetch(attachment.url, {
    headers: { "User-Agent": "ProxyWebBot/1.0" },
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`descarga del audio HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  return transcribeAudioBuffer(buffer, overrides);
}
