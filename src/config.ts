import * as vscode from "vscode";
import type { DateStyle } from "./core/time";

export interface GitectiveConfig {
  inlineEnabled: boolean;
  inlineFormat: string;
  inlineAgeTint: boolean;
  hoverEnabled: boolean;
  hoverFormat: string;
  hoverShowBody: boolean;
  statusBarTooltipFormat: string;
  commitMenuFormat: string;
  hoverTrigger: "annotation" | "line";
  hoverAvatars: boolean;
  hoverShowChanges: boolean;
  statusBarEnabled: boolean;
  statusBarFormat: string;
  messageMaxLength: number;
  dateStyle: DateStyle;
  blameIgnoreWhitespace: boolean;
  blameIgnoreRevsFile: boolean;
}

let cached: GitectiveConfig | undefined;

export function getConfig(): GitectiveConfig {
  return (cached ??= readConfig());
}

export function invalidateConfig(): void {
  cached = undefined;
}

function readConfig(): GitectiveConfig {
  const config = vscode.workspace.getConfiguration("gitective");
  const format = (key: string) => {
    const value = config.get(key);
    return typeof value === "string" ? value : (config.inspect<string>(key)?.defaultValue ?? "");
  };
  const hoverFormat = format("hover.format").trim();
  return {
    hoverFormat,
    hoverShowBody: config.get("hover.showBody", true),
    statusBarTooltipFormat: format("statusBar.tooltipFormat").trim() || hoverFormat,
    commitMenuFormat: format("commitMenu.format"),
    inlineEnabled: config.get("inline.enabled", true),
    inlineFormat: format("inline.format"),
    inlineAgeTint: config.get("inline.ageTint", true),
    hoverEnabled: config.get("hover.enabled", true),
    hoverTrigger: config.get("hover.trigger", "annotation" as const),
    hoverAvatars:
      config.get("hover.avatars") === true &&
      config.inspect<boolean>("hover.avatars")?.globalValue !== false,
    hoverShowChanges: config.get("hover.showChanges", true),
    statusBarEnabled: config.get("statusBar.enabled", true),
    statusBarFormat: format("statusBar.format"),
    messageMaxLength: Math.max(4, config.get("message.maxLength", 60)),
    dateStyle: config.get("dateFormat", "medium" as const),
    blameIgnoreWhitespace: config.get("blame.ignoreWhitespace", false),
    blameIgnoreRevsFile: config.get("blame.ignoreRevsFile", true),
  };
}
