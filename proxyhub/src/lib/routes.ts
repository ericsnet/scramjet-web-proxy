import { getTagId } from "#lib/tags.ts";

const CORES = [
  "a2600",
  "a5200",
  "a7800",
  "jaguar",
  "lynx",
  "coleco",
  "gb",
  "gba",
  "gbc",
  "segaMD",
  "fbneo",
  "neocd",
  "ngp",
  "n64",
  "nds",
  "nes",
  "pce",
  "psx",
  "psp",
  "saturn",
  "snes",
  "vb",
  "ws",
  "atari5200",
  "arcade",
  "segaMS",
  "segaGG",
  "segaCD",
  "sega32x",
  "sega",
  "mame",
  "pcfx",
  "3do",
  "atari7800",
  "atari2600",
  "segaSaturn",
  "amiga",
  "c64",
  "c128",
  "pet",
  "plus4",
  "vic20",
  "dos",
];

export function getCoreId(core: string) {
  const index = CORES.indexOf(core);
  return index >= 0 ? `c${index}` : core;
}

export function resolveCoreId(coreOrId: string) {
  if (!/^c\d+$/.test(coreOrId)) return coreOrId;
  return CORES[Number(coreOrId.slice(1))] ?? coreOrId;
}

export const ROUTES = {
  storeFlash: "/games/proxyhub/store/archive",
  storeRetro: "/games/proxyhub/store/classic",
  emulation: "/games/proxyhub/runtimes",
  launchPrefix: "/games/proxyhub/view",
  emuPrefix: "/games/proxyhub/run",
  flashPrefix: "/games/proxyhub/embed",
  tagPrefix: "/games/proxyhub/store/t",
};

const EXACT: Record<string, string> = {
  "/games/proxyhub/store/archive": "/games/proxyhub/store/flash",
  "/games/proxyhub/store/classic": "/games/proxyhub/store/retro",
  "/games/proxyhub/runtimes": "/games/proxyhub/emulation",
  "/games/proxyhub/view": "/games/proxyhub/launch",
};

const PREFIXES: [string, string][] = [
  ["/games/proxyhub/view/", "/games/proxyhub/launch/"],
  ["/games/proxyhub/run/", "/games/proxyhub/emu/"],
  ["/games/proxyhub/embed/", "/games/proxyhub/flash/"],
  ["/games/proxyhub/runtimes/", "/games/proxyhub/emulation/"],
  ["/games/proxyhub/store/t/", "/games/proxyhub/store/tag/"],
];

export function reroutePath(pathname: string): string | undefined {
  if (!pathname) return undefined;

  const trimmed =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;

  if (EXACT[trimmed]) {
    return EXACT[trimmed];
  }

  for (const [alias, target] of PREFIXES) {
    if (pathname.startsWith(alias)) {
      return target + pathname.slice(alias.length);
    }
  }
}

export function canonicalPath(pathname: string) {
  return reroutePath(pathname) || pathname;
}

export function storeItemUrl(id: string) {
  return `/games/proxyhub/store/${id}`;
}

export function libraryItemUrl(id: string) {
  return `/games/proxyhub/library/${id}`;
}

export function itemRouteUrl(id: string, installed: boolean) {
  return installed ? libraryItemUrl(id) : storeItemUrl(id);
}

export function collectionUrl(id: string) {
  return `/games/proxyhub/store/collection/${id}`;
}

export function tagUrl(tag: string) {
  return `${ROUTES.tagPrefix}/${getTagId(tag)}`;
}

export function launchItemUrl(id: string, versionKey: string | null = null) {
  const base = `${ROUTES.launchPrefix}/${id}`;
  return versionKey
    ? `${base}?version=${encodeURIComponent(versionKey)}`
    : base;
}

export function emuItemUrl(id: string) {
  return `${ROUTES.emulation}/${encodeURIComponent(id)}`;
}

function withoutBase(path: string) {
  return path.startsWith("/games/proxyhub/")
    ? path.slice("/games/proxyhub".length)
    : path;
}

export function emuPlayerUrl(core: string, romPath: string) {
  const clean = withoutBase(romPath);
  const suffix = clean.startsWith("/") ? clean : `/${clean}`;
  return `${ROUTES.emuPrefix}/${encodeURIComponent(getCoreId(core))}${suffix}`;
}

export function flashPlayerUrl(swfPath: string) {
  const clean = withoutBase(swfPath);
  const suffix = clean.startsWith("/") ? clean : `/${clean}`;
  return `${ROUTES.flashPrefix}${suffix}`;
}
