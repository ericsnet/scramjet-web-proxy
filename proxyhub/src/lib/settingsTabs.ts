import {
  HardDrive,
  Palette,
  PanelLeft,
  Shield,
  SlidersHorizontal,
  type Icon,
} from "#lib/components/icons/index.ts";
import type { MessageKey } from "#lib/i18n.svelte.ts";

export const settingsTabs: {
  name: MessageKey;
  href: string;
  icon: Icon;
}[] = [
  {
    name: "settings.tabs.general",
    href: "/games/proxyhub/settings/general",
    icon: SlidersHorizontal,
  },
  { name: "settings.tabs.storage", href: "/games/proxyhub/settings/storage", icon: HardDrive },
  {
    name: "settings.tabs.appearance",
    href: "/games/proxyhub/settings/appearance",
    icon: Palette,
  },
  { name: "settings.tabs.sidebar", href: "/games/proxyhub/settings/sidebar", icon: PanelLeft },
  { name: "settings.tabs.cloaking", href: "/games/proxyhub/settings/cloaking", icon: Shield },
];
