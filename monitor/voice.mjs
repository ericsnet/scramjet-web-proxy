import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
const MAX_AUDIO_SECONDS = 300;
const AUDIO_EXTENSIONS = /\.(?:ogg|opus|mp3|wav|m4a|webm|flac|aac)$/i;

function shellQuote(value) {
  return `'${String(value ?? "").replace(/'/g, `'\\''`)}'`;
}

function config(overrides = {}) {
  return {
    remoteHost:
      overrides.remoteHost ||
      process.env.WHISPER_REMOTE_HOST ||
      process.env.MONITOR_REMOTE_HOST ||
      "ericsf@192.168.1.250",
    sharedDir: overrides.sharedDir || process.env.WHISPER_SHARED_DIR || "/srv/webproxy-data/data/voice-tmp",
    bin: overrides.bin || process.env.WHISPER_BIN || "/home/ericsf/whisper.cpp/build/bin/whisper-cli",
    model:
      overrides.model ||
      process.env.WHISPER_MODEL ||
      "/home/ericsf/whisper.cpp/models/ggml-base-q5_1.bin",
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
  const localDir = fs.mkdtempSync(path.join(os.tmpdir(), "wp-voice-"));
  let sharedWav = "";
  let sharedTxt = "";
  try {
    fs.mkdirSync(cfg.sharedDir, { recursive: true, mode: 0o700 });
    const id = `${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}`;
    sharedWav = path.join(cfg.sharedDir, `v-${id}.wav`);
    sharedTxt = path.join(cfg.sharedDir, `v-${id}.txt`);
    const input = path.join(localDir, "input-audio");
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
        sharedWav,
      ],
      { timeout: 30000, maxBuffer: 1024 * 1024 },
    );
    const stat = fs.statSync(sharedWav);
    if (!stat.size) throw new Error("no se pudo convertir el audio");
    const remote = [
      shellQuote(cfg.bin),
      "-m",
      shellQuote(cfg.model),
      "-f",
      shellQuote(sharedWav),
      "-l",
      shellQuote(cfg.lang),
      "-t",
      shellQuote(cfg.threads),
      "-nt",
      "-otxt",
      "-of",
      shellQuote(sharedTxt.replace(/\.txt$/, "")),
      ">/dev/null 2>&1",
      "&&",
      "cat",
      shellQuote(sharedTxt),
      ";",
      "rc=$?;",
      "rm -f",
      shellQuote(sharedWav),
      shellQuote(sharedTxt),
      ";",
      "exit $rc",
    ].join(" ");
    let stdout = "";
    try {
      const result = await execFileAsync(
        "ssh",
        ["-o", "BatchMode=yes", "-o", "ConnectTimeout=8", cfg.remoteHost, remote],
        { timeout: 120000, maxBuffer: 2 * 1024 * 1024, encoding: "utf8" },
      );
      stdout = String(result.stdout || "");
    } catch (error) {
      const message = String(error?.stderr || error?.message || error);
      throw new Error(
        error?.killed || error?.signal ? "la transcripción tardó demasiado" : `servidor de transcripción: ${message.slice(0, 180)}`,
      );
    }
    let text = stdout.trim();
    text = text
      .replace(/^```[\w-]*\s*/i, "")
      .replace(/\s*```$/i, "")
      .replace(/\[(?:BLANK_AUDIO|MUSIC|SILENCE|INAUDIBLE)\]/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!text || /^\[?\s*(?:sin voz|silencio|blank_audio|music)\s*\]?$/i.test(text)) return "";
    return text.slice(0, 4000);
  } finally {
    for (const file of [sharedWav, sharedTxt]) {
      if (!file) continue;
      try {
        fs.rmSync(file, { force: true });
      } catch {}
    }
    try {
      fs.rmSync(localDir, { recursive: true, force: true });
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
