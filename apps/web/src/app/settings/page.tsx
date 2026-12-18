"use client";

import { version as bundledAppVersion } from "../../../package.json";

import * as React from "react";
import { EnvironmentImportButton } from "@/components/shared/environment-import";
import { toast } from "sonner";
import { useTheme } from "next-themes";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Palette,
  Sun,
  Moon,
  Monitor,
  Settings2,
  Rocket,
  FolderTree,
  Download,
  RefreshCw,
  Accessibility,
  Archive,
  Upload,
  HardDriveDownload,
  Network,
  ScrollText,
  ShieldAlert,
  FileJson,
  Type,
  SlidersHorizontal,
  RotateCcw,
  Pencil,
  StretchHorizontal,
  Server,
  Check,
  Globe,
  Activity,
  Terminal,
} from "lucide-react";
import { isDesktop, listen, normalizeError } from "@/lib/backend";
import {
  ACCENT_PRESETS,
  CODE_THEME_OPTIONS,
  MONO_FONT_OPTIONS,
  UI_FONT_OPTIONS,
  type AppSettings,
} from "@nsb/schema";
import { cn, fmtBytes, formatAppVersion } from "@/lib/utils";
import { useUI, useT } from "@/lib/store";
import { expectedPorts, toastError, useStacks } from "@/lib/hooks";
import * as api from "@/lib/api";
import { applyAppearance, matchingPreset, effectiveHue, hslToHex } from "@/lib/appearance";
import { detectLocalFonts, scanLocalFonts as scanFonts } from "@/lib/fonts";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CodeBlock } from "@/components/shared/code-block";
import { CopyButton, ConfirmDialog } from "@/components/shared/misc";
import { ToolMirrorCard } from "@/components/shared/tool-mirror-card";
import { UpdateDialog } from "@/components/shared/update-dialog";
import { PageHeader } from "@/components/layout/app-shell";

/** 端口默认值与站点和连接设置共用 expectedPorts。 */
const PORT_FIELDS = [
  { key: "http", label: "Nginx" },
  { key: "https", label: "Nginx (HTTPS)" },
  { key: "mysql", label: "MySQL" },
  { key: "redis", label: "Redis" },
  { key: "postgres", label: "PostgreSQL" },
  { key: "mongodb", label: "MongoDB" },
  { key: "apacheHttp", label: "Apache" },
  { key: "apacheHttps", label: "Apache (HTTPS)" },
  { key: "caddy", label: "Caddy" },
  { key: "caddyHttps", label: "Caddy (HTTPS)" },
] as const;

/** 左侧分区导航：设置项多了以后，一屏铺 8 张卡很难扫读 */
const SECTIONS = [
  { id: "appearance", icon: Palette, labelKey: "settings.section.appearance" },
  { id: "general", icon: Settings2, labelKey: "settings.section.general" },
  { id: "services", icon: Server, labelKey: "settings.section.services" },
  { id: "logs", icon: ScrollText, labelKey: "settings.section.logs" },
  { id: "storage", icon: FolderTree, labelKey: "settings.section.storage" },
  { id: "updates", icon: Download, labelKey: "settings.section.updates" },
  { id: "advanced", icon: SlidersHorizontal, labelKey: "settings.section.advanced" },
] as const;

const CODE_SIZES = [10, 11, 11.5, 12, 13, 14, 16];
const UI_SCALES = [0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.25];

/**
 * 字体选择：内置预设 + 「扫描本机字体」拿到的系统字体 + 手动输入字体名。
 * 本机字体以 `local:<字体族名>` 存进设置（见 appearance.ts），无权限时也能手填。
 */
function FontSelect({
  label,
  value,
  presets,
  localFonts,
  onChange,
  customLabel,
}: {
  label: string;
  value: string;
  presets: readonly { id: string; label: string }[];
  localFonts: string[];
  onChange: (v: string) => void;
  customLabel: string;
}) {
  const isLocal = value.startsWith("local:");
  const [customOpen, setCustomOpen] = React.useState(false);
  const [customDraft, setCustomDraft] = React.useState(isLocal ? value.slice("local:".length) : "");
  React.useEffect(() => { setCustomDraft(isLocal ? value.slice("local:".length) : ""); }, [value, isLocal]);
  const t = useT();
  // 重启应用后扫描列表还没回来：把当前值临时注入，保证下拉框显示不空
  const known = localFonts.some((f) => `local:${f}` === value);
  const locals = React.useMemo(
    () => (isLocal && !known ? [value.slice("local:".length), ...localFonts] : localFonts),
    [localFonts, isLocal, known, value]
  );

  return (
    <div className="flex max-w-full flex-col gap-1.5">
      <Select
        searchable
        searchPlaceholder={t("appearance.searchFonts")}
        value={customOpen ? "__custom__" : value}
        onValueChange={(v) => {
          if (v === "__custom__") {
            setCustomOpen(true);
            return;
          }
          setCustomOpen(false);
          onChange(v);
        }}
      >
        <SelectTrigger aria-label={label} className="h-8 w-52 max-w-full text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup><SelectLabel>{t("appearance.fontPresets")}</SelectLabel>{presets.map((f) => (
            <SelectItem key={f.id} value={f.id}>
              {f.label}
            </SelectItem>
          ))}</SelectGroup>
          {locals.length > 0 && (
            <SelectGroup>
              <SelectSeparator />
              <SelectLabel>{t("appearance.localFonts")}</SelectLabel>
              {locals.map((f) => (
                <SelectItem key={f} value={`local:${f}`}>
                  {f}
                </SelectItem>
              ))}
            </SelectGroup>
          )}
          <SelectSeparator />
          <SelectItem value="__custom__">{customLabel}</SelectItem>
        </SelectContent>
      </Select>
      {(customOpen || isLocal) && (
        <Input
          autoFocus={customOpen}
          value={customDraft}
          onChange={(event) => setCustomDraft(event.target.value)}
          aria-label={`${label} · ${customLabel}`}
          placeholder={customLabel}
          className="h-7 w-52 max-w-full font-mono text-[11px]"
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          onBlur={(e) => {
            const fam = e.target.value.trim().replace(/"/g, "");
            if (fam) {
              if (`local:${fam}` !== value) onChange(`local:${fam}`);
              setCustomOpen(false);
            }
          }}
        />
      )}
    </div>
  );
}

export default function SettingsPage() {
  const t = useT();
  const { setTheme, resolvedTheme } = useTheme();
  const setLang = useUI((s) => s.setLang);
  const setCodeDefaults = useUI((s) => s.setCodeDefaults);
  const setOnboardingOpen = useUI((s) => s.setOnboardingOpen);
  const queryClient = useQueryClient();
  const [settings, setSettings] = React.useState<AppSettings | null>(null);
  const [portDrafts, setPortDrafts] = React.useState<Record<string, string>>({});
  const [savingPorts, setSavingPorts] = React.useState<Record<string, boolean>>({});
  const [checking, setChecking] = React.useState(false);
  const [manifestSyncing, setManifestSyncing] = React.useState(false);
  const [dataDir, setDataDir] = React.useState("");
  const [appVersion, setAppVersion] = React.useState("");
  const [dragging, setDragging] = React.useState(false);
  const [updateOpen, setUpdateOpen] = React.useState(false);
  const [active, setActive] = React.useState<string>("appearance");
  const [importConfirm, setImportConfirm] = React.useState<string | null>(null);
  const [migrationTarget, setMigrationTarget] = React.useState<string | null>(null);
  const [migrating, setMigrating] = React.useState(false);
  const [migrationChecking, setMigrationChecking] = React.useState(true);
  const migrationBusy = React.useRef(false);
  const [migrationResult, setMigrationResult] = React.useState<api.DataDirMigration | null>(null);
  const [migrationError, setMigrationError] = React.useState<string | null>(null);
  const [migrationNeedsReopen, setMigrationNeedsReopen] = React.useState(false);
  const migrationErrorRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { if (migrationError) migrationErrorRef.current?.focus(); }, [migrationError]);
  const [localFonts, setLocalFonts] = React.useState<string[]>([]);
  const manifestQuery = useQuery({
    queryKey: ["manifest-status"],
    queryFn: api.manifestStatus,
    enabled: active === "updates",
    staleTime: 0,
    retry: false,
  });

  // 清单快照由桌面端立即生效；让当前会话中的套件、服务和环境查询
  // 同步失效，否则用户刚拉到的新版本要等离开应用或缓存过期才会出现。
  const invalidateManifestConsumers = React.useCallback(async () => {
    await Promise.all([
      "packages",
      "version-catalogs",
      "services",
      "stacks",
      "pathenv",
      "databases",
      "db-users",
    ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
  }, [queryClient]);

  const syncManifest = async () => {
    if (!settings || !isDesktop || manifestSyncing) return;
    const url = settings.manifestUrl.trim();
    if (!url) return;
    setManifestSyncing(true);
    try {
      // 保存后再拉取，确保点击同步时使用的地址与下次启动读取的设置一致。
      await api.setSetting("manifestUrl", url);
      queryClient.setQueryData<AppSettings>(["settings"], (current) => current ? { ...current, manifestUrl: url } : current);
      const result = await api.refreshRemoteManifest(url);
      await invalidateManifestConsumers();
      await manifestQuery.refetch();
      const revision = typeof result?.revision === "number" ? result.revision : "?";
      const packages = typeof result?.packages === "number" ? result.packages : "?";
      toast.success(t("settings.syncManifestDone").replace("{revision}", String(revision)).replace("{packages}", String(packages)));
    } catch (error) {
      toastError(error);
    } finally {
      setManifestSyncing(false);
    }
  };

  const resetManifest = async () => {
    if (manifestSyncing || !isDesktop) return;
    setManifestSyncing(true);
    try {
      await api.resetRemoteManifest();
      await invalidateManifestConsumers();
      await manifestQuery.refetch();
      toast.success(t("settings.resetManifestDone"));
    } catch (error) {
      toastError(error);
    } finally {
      setManifestSyncing(false);
    }
  };

  const load = React.useCallback(async () => {
    try {
      const s = await api.getSettings();
      setSettings(s);
      // 设置页使用本地草稿，但其它页面通过 useSettings 读取 React Query。
      // 每次重新读取都同步缓存，避免返回站点向导/项目扫描时继续使用旧值。
      queryClient.setQueryData<AppSettings>(["settings"], s);
      setLang(s.language);
      // 外观统一走 applyAppearance，避免只生效一半（主题色变了字体没变这类）
      applyAppearance(s);
      setCodeDefaults({ lineNumbers: s.codeLineNumbers, wrap: s.codeWrap, theme: s.codeTheme, bg: s.codeBg });
    } catch (e) {
      toastError(e);
    }
  }, [queryClient, setLang, setCodeDefaults]);

  React.useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    let preparedReceived = false;
    const restoreMigration = (pending: api.DataDirMigration) => {
      if (!active) return;
      setMigrationTarget(pending.path);
      setMigrationResult(pending);
    };
    load();
    api.getAppVersion().then(setAppVersion).catch(() => undefined);
    void (async () => {
      // 先订阅再查询，覆盖复制过程中刷新页面、查询后才完成复制的情况。
      try {
        const stop = await listen<api.DataDirMigration>("data-dir://prepared", (pending) => {
          preparedReceived = true;
          restoreMigration(pending);
        });
        if (!active) { stop(); return; }
        unlisten = stop;
      } catch (error) {
        if (active) toastError(error);
      }
      if (!active) return;
      try {
        const pending = await api.pendingDataDirMigration();
        if (pending && !preparedReceived) restoreMigration(pending);
      } catch (error) {
        if (active) toastError(error);
      } finally {
        if (active) setMigrationChecking(false);
      }
    })();
    api.getDataDir().then(setDataDir).catch(() => setDataDir(""));
    return () => { active = false; unlisten?.(); };
  }, [load]);

  const update = async (key: keyof AppSettings, value: unknown) => {
    if (!settings) return;
    const previous = settings;
    const next = { ...settings, [key]: value } as AppSettings;
    setSettings(next);
    // 先乐观更新共享缓存，让设置保存后立刻影响向导、扫描器和其它页面。
    queryClient.setQueryData<AppSettings>(["settings"], next);
    applyAppearance(next);
    if (
      key === "codeLineNumbers" ||
      key === "codeWrap" ||
      key === "codeTheme" ||
      key === "codeBg"
    ) {
      setCodeDefaults({
        lineNumbers: next.codeLineNumbers,
        wrap: next.codeWrap,
        theme: next.codeTheme,
        bg: next.codeBg,
      });
    }
    try {
      await api.setSetting(key, value);
      if (key === "portProfile") refreshPortConsumers();
    } catch (e) {
      // 只在当前值仍是本次写入的值时回滚，避免较慢的旧请求覆盖用户后续的新选择。
      setSettings((current) => {
        if (!current || current[key] !== value) return current;
        const restored = { ...current, [key]: previous[key] } as AppSettings;
        applyAppearance(restored);
        if (
          key === "codeLineNumbers" ||
          key === "codeWrap" ||
          key === "codeTheme" ||
          key === "codeBg"
        ) {
          setCodeDefaults({
            lineNumbers: restored.codeLineNumbers,
            wrap: restored.codeWrap,
            theme: restored.codeTheme,
            bg: restored.codeBg,
          });
        }
        return restored;
      });
      queryClient.setQueryData<AppSettings>(["settings"], (current) => {
        if (!current || current[key] !== value) return current;
        return { ...current, [key]: previous[key] } as AppSettings;
      });
      toastError(e);
    }
  };

  /** 本机字体：进设置页先做零权限 canvas 探测（不用点按钮就有列表）；
      「扫描本机字体」再做原生枚举 + 探测合并。两条路都拿不到才提示手填。 */
  const loadLocalFonts = React.useCallback(() => {
    setLocalFonts(detectLocalFonts());
  }, []);

  React.useEffect(() => {
    loadLocalFonts();
  }, [loadLocalFonts]);

  const scanLocalFonts = React.useCallback(async () => {
    try {
      const { families, native } = await scanFonts();
      if (families.length === 0) throw new Error("empty");
      setLocalFonts(families);
      toast.success(t("appearance.scanDone").replace("{n}", String(families.length)), {
        description: native ? undefined : t("appearance.scanCanvasHint"),
      });
    } catch {
      toast.error(t("appearance.scanFail"), { description: t("appearance.scanFailHint") });
    }
  }, [t]);

  /** 导入成功后的统一收尾：重载设置 + 通知其它页面刷新缓存 */
  const afterImport = React.useCallback(
    (r: api.ConfigImportReport) => {
      const desc = [
        `${t("settings.backup.rptSites")}: ${r.sites}`,
        `${t("settings.backup.rptSettings")}: ${r.settings}`,
        `${t("settings.backup.rptStacks")}: ${r.stacks}`,
        ...(r.certAutomations > 0 ? [`${t("settings.backup.rptCertAuto")}: ${r.certAutomations}`] : []),
        ...(r.certMonitors > 0 ? [`${t("settings.backup.rptCertMon")}: ${r.certMonitors}`] : []),
        ...(r.skippedSites > 0 ? [`${t("settings.backup.rptSkipped")}: ${r.skippedSites}`] : []),
      ].join(" · ");
      const notices = [...(r.warnings ?? [])];
      if (r.missingPackages.length > 0) {
        notices.unshift(`${t("settings.backup.missing")}: ${r.missingPackages.join(", ")}`);
      }
      if (notices.length > 0) {
        toast.warning(t("settings.backup.importDone"), {
          description: [desc, ...notices].join("\n"),
          duration: 10000,
        });
      } else {
        toast.success(t("settings.backup.importDone"), { description: desc });
      }
      load();
      // 端口/栈/站点都可能变了，让挂着这些查询的页面重新拉一次
      window.dispatchEvent(new CustomEvent("nsb:config-imported"));
    },
    [t, load]
  );

  /**
   * 使用 HTML5 文件拖放读取备份文本，浏览器与 Wails 桌面端共用后端校验。
   */
  const onDrop = React.useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const file = e.dataTransfer.files?.[0];
      if (!file) return;
      if (!file.name.toLowerCase().endsWith(".json")) {
        toast.error(t("settings.backup.dropWrongType"));
        return;
      }
      try {
        // WebView 拿不到拖进来文件的真实路径 → 读文本交给后端解析
        const text = await file.text();
        const r = await api.importConfigText(text);
        afterImport(r);
      } catch (err) {
        toastError(err, t("settings.backup.dropFailed"));
      }
    },
    [t, afterImport]
  );

  if (!settings) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-faint">{t("common.loading")}</div>
    );
  }

  const profile: "safe" | "standard" = settings.portProfile === "safe" ? "safe" : "standard";
  const overrides = settings.portOverrides ?? {};
  const defaults = expectedPorts(profile);

  function refreshPortConsumers() {
    for (const key of ["services", "sites", "stacks"]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  }

  const setPort = async (key: string, value: number | null) => {
    if (savingPorts[key]) return;
    try {
      if (value === (overrides[key] ?? null)) return;
      if (value !== null && (value < 1 || value > 65535 || !Number.isInteger(value))) {
        toast.error(t("settings.ports.invalid"));
        return;
      }
      setSavingPorts((current) => ({ ...current, [key]: true }));
      await api.setPortOverride(key, value);
      const saved = (current: AppSettings) => {
        const portOverrides = { ...current.portOverrides };
        if (value === null) delete portOverrides[key];
        else portOverrides[key] = value;
        return { ...current, portOverrides };
      };
      setSettings((current) => current && saved(current));
      queryClient.setQueryData<AppSettings>(["settings"], (current) => saved(current ?? settings));
      refreshPortConsumers();
      toast.success(value === null ? t("settings.ports.resetDone") : t("settings.ports.saved"));
    } catch (e) {
      toastError(e);
    } finally {
      setSavingPorts((current) => ({ ...current, [key]: false }));
      setPortDrafts((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    }
  };

  const chooseDataDirMigration = async () => {
    if (!isDesktop) {
      toast.info(t("settings.migrate.desktopOnly"));
      return;
    }
    try {
      const { open } = await import("@/lib/desktop-dialog");
      const selected = await open({
        title: t("settings.migrate.chooseTitle"),
        directory: true,
        multiple: false,
      });
      if (!selected || typeof selected !== "string") return;
      const normalize = (value: string) => value.replace(/[\\/]+$/, "").toLowerCase();
      if (normalize(selected) === normalize(dataDir)) {
        toast.info(t("settings.migrate.same"));
        return;
      }
      setMigrationTarget(selected);
      setMigrationResult(null);
      setMigrationError(null);
    } catch (error) {
      toastError(error);
    }
  };

  const migrateDataDir = async () => {
    if (!migrationTarget || migrationBusy.current) return;
    migrationBusy.current = true;
    setMigrating(true);
    setMigrationError(null);
    let copied = migrationResult;
    try {
      if (migrationNeedsReopen) {
        await api.quitApp();
        return;
      }
      if (!copied) {
        copied = await api.migrateDataDir(migrationTarget);
        setMigrationResult(copied);
      }
      // 复制成功而重启失败时保留结果，重试只启动新进程，不再复制到非空目录。
      await api.restartApp(copied.path);
      setMigrationTarget(null);
    } catch (error) {
      const message = normalizeError(error);
      if (["RESTART_CHILD_CLEANUP_FAILED", "DATA_DIR_ROLLBACK_FAILED", "DATA_DIR_RELOCATED"].includes(message.code)) setMigrationNeedsReopen(true);
      setMigrationError([copied ? t("settings.migrate.restartFailed") : t("settings.migrate.failed"), message.message, message.hint].filter(Boolean).join("\n"));
    } finally {
      migrationBusy.current = false;
      setMigrating(false);
    }
  };

  const cancelMigration = async () => {
    if (migrationBusy.current) return;
    migrationBusy.current = true;
    setMigrating(true);
    try {
      if (!migrationNeedsReopen) await api.cancelDataDirMigration();
      setMigrationTarget(null);
      setMigrationResult(null);
      setMigrationError(null);
      setMigrationNeedsReopen(false);
    } catch (error) {
      const message = normalizeError(error);
      setMigrationError([message.message, message.hint].filter(Boolean).join("\n"));
    } finally {
      migrationBusy.current = false;
      setMigrating(false);
    }
  };

  const resetAppearance = async () => {
    const defaults: Partial<AppSettings> = {
      accentHue: 211,
      accentHex: "",
      uiFont: "sf",
      uiScale: 1,
      codeFont: "sf-mono",
      codeFontSize: 11.5,
      codeLineNumbers: true,
      codeWrap: true,
      codeTheme: "auto",
      codeBg: "",
      hideScrollbars: true,
    };
    const next = { ...settings, ...defaults } as AppSettings;
    setSettings(next);
    queryClient.setQueryData<AppSettings>(["settings"], next);
    applyAppearance(next);
    setCodeDefaults({ lineNumbers: true, wrap: true, theme: "auto", bg: "" });
    const failed: string[] = [];
    for (const [k, v] of Object.entries(defaults)) {
      try {
        await api.setSetting(k, v);
      } catch (error) {
        failed.push(`${k}: ${normalizeError(error).message}`);
      }
    }
    if (failed.length > 0) {
      // 部分写入失败时以磁盘实际值恢复，避免页面和其它页面继续显示未保存的默认值。
      await load();
      toast.error(t("appearance.resetFailed"), { description: failed.join("\n") });
      return;
    }
    toast.success(t("appearance.resetDone"));
  };

  return (
    <div
      className="relative pb-8"
      onDragOver={(e) => {
        // 只有拖文件才亮投放区，避免拖文本/链接误触发
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setDragging(false);
      }}
      onDrop={onDrop}
    >
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/70 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-primary/60 bg-card px-12 py-10">
            <FileJson className="h-10 w-10 text-primary" strokeWidth={1.4} />
            <p className="text-sm font-medium">{t("settings.backup.dropHere")}</p>
            <p className="text-[11.5px] text-faint">{t("settings.backup.dropHint")}</p>
          </div>
        </div>
      )}

      <PageHeader title={t("settings.title")} subtitle={t("settings.subtitle")} actions={<Button variant="secondary" onClick={() => setOnboardingOpen(true)}>{t("ob.open")}</Button>} />

      {/* 窄窗口：左侧竖排导航放不下，改为横向一排 —— 不然除「外观」外的分区根本进不去 */}
      <div className="mb-4 flex gap-1 overflow-x-auto pb-1 lg:hidden">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setActive(s.id)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] transition-colors",
              active === s.id
                ? "border-primary/40 bg-primary-soft font-medium text-primary"
                : "border-border bg-card-2/40 text-muted hover:text-foreground"
            )}
          >
            <s.icon className="h-3.5 w-3.5" />
            {t(s.labelKey as never)}
          </button>
        ))}
      </div>

      <div className="flex gap-6">
        {/* 左侧分区导航：设置项一多，卡片平铺就难找了 */}
        <nav className="sticky top-0 hidden h-fit w-[172px] shrink-0 flex-col gap-0.5 lg:flex">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setActive(s.id)}
              className={cn(
                "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] transition-colors",
                active === s.id
                  ? "bg-card-2 font-medium text-foreground"
                  : "text-muted hover:bg-fill hover:text-foreground"
              )}
            >
              <s.icon className="h-3.5 w-3.5 shrink-0" />
              {t(s.labelKey as never)}
            </button>
          ))}
        </nav>

        <div className="flex min-w-0 flex-1 flex-col gap-5">
          {/* ==================== 外观 ==================== */}
          {active === "appearance" && (
            <>
              <Card>
                <CardHeader className="flex-row items-center gap-3">
                  <Palette className="h-4 w-4 text-primary" />
                  <CardTitle className="text-[13px]">{t("settings.appearance")}</CardTitle>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto h-7 text-[11px] text-faint hover:text-foreground"
                    onClick={resetAppearance}
                  >
                    <RotateCcw className="h-3 w-3" /> {t("appearance.reset")}
                  </Button>
                </CardHeader>
                <CardContent className="flex flex-col gap-5">
                  <SettingRow label={t("settings.theme")}>
                    <div className="flex gap-1 rounded-lg bg-card-2/60 p-1">
                      {(
                        [
                          { v: "dark", icon: Moon, label: t("settings.appearance.dark") },
                          { v: "light", icon: Sun, label: t("settings.appearance.light") },
                          { v: "system", icon: Monitor, label: t("settings.appearance.system") },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.v}
                          onClick={() => {
                            setTheme(opt.v);
                            update("appearance", opt.v);
                          }}
                          className={cn(
                            "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-all",
                            settings.appearance === opt.v
                              ? "bg-surface text-foreground shadow-sm"
                              : "text-faint hover:text-secondary"
                          )}
                        >
                          <opt.icon className="h-3 w-3" />
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </SettingRow>

                  {/* 主题色：预设色卡 + 自定义取色器 */}
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[12.5px] text-secondary">{t("settings.accent")}</span>
                      <span className="font-mono text-[10.5px] text-faint">
                        {settings.accentHex || `hue ${effectiveHue(settings)}`}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {ACCENT_PRESETS.map((p) => {
                        const on = matchingPreset(settings) === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            title={p.label}
                            onClick={() => {
                              const next = { ...settings, accentHue: p.hue, accentHex: "" };
                              setSettings(next);
                              queryClient.setQueryData<AppSettings>(["settings"], next);
                              applyAppearance(next);
                              void Promise.all([
                                api.setSetting("accentHue", p.hue),
                                api.setSetting("accentHex", ""),
                              ]).catch(async (error) => {
                                await load();
                                toastError(error);
                              });
                            }}
                            className={cn(
                              "group/sw relative flex h-9 w-9 items-center justify-center rounded-full border transition-all",
                              on ? "border-foreground/30 ring-2 ring-primary/40" : "border-border hover:scale-105"
                            )}
                            style={{ background: `hsl(${p.hue} 82% ${resolvedTheme === "dark" ? 62 : 55}%)` }}
                          >
                            {on && <Check className="h-3.5 w-3.5 text-white drop-shadow" />}
                          </button>
                        );
                      })}
                      {/* 自定义：原生取色器 + 十六进制输入 */}
                      <div
                        className={cn(
                          "flex items-center gap-1.5 rounded-full border px-2 py-1",
                          settings.accentHex ? "border-primary/40 bg-primary-soft" : "border-dashed border-border"
                        )}
                      >
                        <label
                          className="relative h-6 w-6 cursor-pointer overflow-hidden rounded-full border border-border"
                          style={{
                            background:
                              settings.accentHex ||
                              `hsl(${settings.accentHue} 82% ${resolvedTheme === "dark" ? 62 : 55}%)`,
                          }}
                        >
                          <input
                            type="color"
                            value={settings.accentHex || hslToHex(settings.accentHue, 82, 55)}
                            onChange={(e) => {
                              const hex = e.target.value;
                              const next = { ...settings, accentHex: hex };
                              setSettings(next);
                              applyAppearance(next);
                            }}
                            onBlur={(e) => update("accentHex", e.target.value)}
                            className="absolute inset-0 cursor-pointer opacity-0"
                          />
                        </label>
                        <span className="text-[11px] text-faint">{t("appearance.accentCustom")}</span>
                        <HexInput
                          value={settings.accentHex}
                          onCommit={(hex) => update("accentHex", hex)}
                          invalidLabel={t("appearance.accentInvalid")}
                        />
                      </div>
                    </div>
                    <p className="text-[10.5px] text-faint">{t("appearance.accentCustomHint")}</p>
                  </div>

                  <Divider />

                  {/* 字体与字号 */}
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center gap-2">
                      <Type className="h-3.5 w-3.5 text-faint" />
                      <span className="text-[12.5px] font-medium text-secondary">{t("appearance.fonts")}</span>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="ml-auto h-6 text-[11px] text-faint hover:text-foreground"
                        onClick={() => void scanLocalFonts()}
                      >
                        <RefreshCw className="h-3 w-3" /> {t("appearance.scanFonts")}
                      </Button>
                    </div>
                    <SettingRow label={t("appearance.uiFont")}>
                      <FontSelect
                        label={t("appearance.uiFont")}
                        value={settings.uiFont}
                        presets={UI_FONT_OPTIONS}
                        localFonts={localFonts}
                        onChange={(v) => update("uiFont", v)}
                        customLabel={t("appearance.customFont")}
                      />
                    </SettingRow>
                    <SettingRow label={t("appearance.uiScale")}>
                      <Select value={String(settings.uiScale)} onValueChange={(v) => update("uiScale", Number(v))}>
                        <SelectTrigger className="h-8 w-52 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {UI_SCALES.map((s) => (
                            <SelectItem key={s} value={String(s)}>
                              {Math.round(s * 100)}%
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </SettingRow>
                    <SettingRow label={t("appearance.codeFont")}>
                      <FontSelect
                        label={t("appearance.codeFont")}
                        value={settings.codeFont}
                        presets={MONO_FONT_OPTIONS}
                        localFonts={localFonts}
                        onChange={(v) => update("codeFont", v)}
                        customLabel={t("appearance.customFont")}
                      />
                    </SettingRow>
                    <SettingRow label={t("appearance.codeFontSize")}>
                      <Select
                        value={String(settings.codeFontSize)}
                        onValueChange={(v) => update("codeFontSize", Number(v))}
                      >
                        <SelectTrigger className="h-8 w-52 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {CODE_SIZES.map((s) => (
                            <SelectItem key={s} value={String(s)}>
                              {s} px
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </SettingRow>
                  </div>

                  {/* 实时预览 */}
                  <div className="overflow-hidden rounded-xl border border-border">
                    <div className="border-b border-border bg-card-2/30 px-3 py-1.5 text-[10.5px] font-medium uppercase tracking-wide text-faint">
                      {t("appearance.preview")}
                    </div>
                    <div className="flex flex-col gap-3 p-4">
                      <p className="text-[15px] font-semibold tracking-tight">{t("appearance.previewText")}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm">{t("common.confirm")}</Button>
                        <Button size="sm" variant="secondary">
                          {t("common.cancel")}
                        </Button>
                        <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-fg">
                          {t("update.badge")}
                        </span>
                        <Badge variant="running">{t("common.running")}</Badge>
                      </div>
                      {/* 实时预览走真正的 CodeBlock：代码主题/背景/字体/换行/行号改了立刻能看到 */}
                      <CodeBlock
                        compact
                        lang="nginx"
                        code={`# 预览：站点配置长这样\nserver {\n    listen ${profile === "safe" ? 8080 : 80};\n    server_name demo.${settings.defaultTld};\n    root "/www/demo";\n}`}
                      />
                      <p className="text-[11px] text-faint">{t("appearance.previewHint")}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* 显示与代码块默认形态 */}
              <Card>
                <CardHeader className="flex-row items-center gap-3">
                  <StretchHorizontal className="h-4 w-4 text-primary" />
                  <CardTitle className="text-[13px]">{t("appearance.display")}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <ToggleRow
                    label={t("appearance.hideScrollbars")}
                    hint={t("appearance.hideScrollbarsHint")}
                    checked={settings.hideScrollbars}
                    onChange={(v) => update("hideScrollbars", v)}
                  />
                  <ToggleRow
                    label={t("settings.reduceMotion")}
                    checked={settings.reduceMotion}
                    onChange={(v) => update("reduceMotion", v)}
                  />
                  <Divider />
                  <div className="flex items-center gap-2">
                    <FileJson className="h-3.5 w-3.5 text-faint" />
                    <span className="text-[12.5px] font-medium text-secondary">
                      {t("appearance.codeDefaults")}
                    </span>
                  </div>
                  <SettingRow label={t("appearance.codeTheme")}>
                    <Select value={settings.codeTheme} onValueChange={(v) => update("codeTheme", v)}>
                      <SelectTrigger className="h-8 w-52 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CODE_THEME_OPTIONS.map((th) => (
                          <SelectItem key={th.id} value={th.id}>
                            {th.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </SettingRow>
                  <SettingRow label={t("appearance.codeBg")}>
                    <div className="flex items-center gap-2">
                      <label
                        className="relative h-6 w-6 cursor-pointer overflow-hidden rounded-md border border-border"
                        style={{ background: settings.codeBg || "var(--card-2)" }}
                        title={t("appearance.codeBg")}
                      >
                        <input
                          type="color"
                          value={settings.codeBg || "#0a0c0f"}
                          onChange={(e) => setSettings({ ...settings, codeBg: e.target.value })}
                          onBlur={(e) => update("codeBg", e.target.value)}
                          className="absolute inset-0 cursor-pointer opacity-0"
                        />
                      </label>
                      <HexInput
                        value={settings.codeBg}
                        onCommit={(hex) => update("codeBg", hex)}
                        invalidLabel={t("appearance.accentInvalid")}
                      />
                      {settings.codeBg && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 text-[11px] text-faint hover:text-foreground"
                          onClick={() => update("codeBg", "")}
                        >
                          <RotateCcw className="h-3 w-3" /> {t("appearance.codeBgReset")}
                        </Button>
                      )}
                    </div>
                  </SettingRow>
                  <p className="text-[10.5px] text-faint">{t("appearance.codeThemeHint")}</p>
                  <ToggleRow
                    label={t("code.lineNumbers")}
                    checked={settings.codeLineNumbers}
                    onChange={(v) => update("codeLineNumbers", v)}
                  />
                  <ToggleRow
                    label={t("code.wrap")}
                    checked={settings.codeWrap}
                    onChange={(v) => update("codeWrap", v)}
                  />
                </CardContent>
              </Card>
            </>
          )}

          {/* ==================== 通用 ==================== */}
          {active === "general" && (
            <Card>
              <CardHeader className="flex-row items-center gap-3">
                <Settings2 className="h-4 w-4 text-primary" />
                <CardTitle className="text-[13px]">{t("settings.general")}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <SettingRow label={t("settings.tld")}>
                  <Input
                    value={settings.defaultTld}
                    onChange={(e) => setSettings({ ...settings, defaultTld: e.target.value })}
                    onBlur={(e) => update("defaultTld", e.target.value)}
                    className="h-8 w-28 font-mono text-xs"
                  />
                </SettingRow>
                <SettingRow label={t("settings.webServer")}>
                  <Select value={settings.defaultWebServer} onValueChange={(v) => update("defaultWebServer", v)}>
                    <SelectTrigger className="h-8 w-32 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="nginx">Nginx</SelectItem>
                      <SelectItem value="apache">Apache</SelectItem>
                      <SelectItem value="caddy">Caddy</SelectItem>
                    </SelectContent>
                  </Select>
                </SettingRow>
                <SettingRow label={t("settings.language")}>
                  <Select
                    value={settings.language}
                    onValueChange={(v) => {
                      update("language", v);
                      setLang(v as "zh" | "en");
                    }}
                  >
                    <SelectTrigger className="h-8 w-32 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="zh">简体中文</SelectItem>
                      <SelectItem value="en">English</SelectItem>
                    </SelectContent>
                  </Select>
                </SettingRow>
                <Divider />
                <AutostartSetting />
                <SettingRow label={t("settings.minimizeToTray")}>
                  <Switch checked={settings.minimizeToTray} onCheckedChange={(v) => update("minimizeToTray", v)} />
                </SettingRow>
                <StartupStackSetting />
              </CardContent>
            </Card>
          )}

          {/* ==================== 服务与端口 ==================== */}
          {active === "services" && (
            <>
              <Card>
                <CardHeader className="flex-row items-center gap-3">
                  <Network className="h-4 w-4 text-primary" />
                  <CardTitle className="text-[13px]">{t("settings.ports")}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <SettingRow label={t("settings.ports")}>
                    <Select value={settings.portProfile} onValueChange={(v) => update("portProfile", v)}>
                      <SelectTrigger className="h-8 w-full sm:w-72 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="standard">{t("settings.ports.standard")}</SelectItem>
                        <SelectItem value="safe">{t("settings.ports.safe")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </SettingRow>
                  <p className="text-[11.5px] text-faint">{t("settings.ports.hint")}</p>

                  <div className="overflow-hidden rounded-xl border border-border">
                    <div className="flex items-center justify-between border-b border-border bg-card-2/25 px-3 py-2">
                      <span className="text-[12px] font-medium text-secondary">
                        {t("settings.ports.individual")}
                      </span>
                      <span className="text-[10.5px] text-faint">{t("settings.ports.default")}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2">
                      {PORT_FIELDS.map((f, idx) => {
                        const custom = overrides[f.key];
                        const fallback = defaults[f.key];
                        return (
                          <div
                            key={f.key}
                            className={cn(
                              "flex flex-wrap items-center justify-between gap-2 px-3 py-2",
                              idx < PORT_FIELDS.length - (PORT_FIELDS.length % 2 === 0 ? 2 : 1) &&
                                "border-b border-border",
                              idx % 2 === 0 && "sm:border-r sm:border-border"
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="truncate text-[12px] text-secondary">{f.label}</span>
                              {custom != null && <Badge variant="default">{t("settings.ports.override")}</Badge>}
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <Input
                                type="number"
                                min={1}
                                max={65535}
                                aria-label={f.label}
                                disabled={savingPorts[f.key]}
                                value={portDrafts[f.key] ?? custom ?? fallback}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  setPortDrafts((current) => ({ ...current, [f.key]: raw }));
                                }}
                                onBlur={(e) => {
                                  if (portDrafts[f.key] === undefined) return;
                                  const raw = e.target.value.trim();
                                  const n = e.target.validity.badInput ? NaN : raw ? Number(raw) : fallback;
                                  void setPort(f.key, n === fallback ? null : n);
                                }}
                                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                                className={cn(
                                  "h-7 w-24 font-mono text-[11.5px]",
                                  custom != null && "border-primary/40 text-foreground"
                                )}
                              />
                              {custom != null && (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  title={t("settings.ports.reset")}
                                  disabled={savingPorts[f.key]}
                                  onMouseDown={(e) => e.preventDefault()}
                                  className="text-faint hover:text-foreground"
                                  onClick={() => setPort(f.key, null)}
                                >
                                  <RefreshCw className="h-3 w-3" />
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex-row items-center gap-3">
                  <Rocket className="h-4 w-4 text-primary" />
                  <CardTitle className="text-[13px]">{t("settings.startup")}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <ToggleRow
                    label={
                      <span className="flex items-center gap-2">
                        <ShieldAlert className="h-3.5 w-3.5 text-faint" />
                        {t("settings.autoClosePort")}
                      </span>
                    }
                    hint={t("settings.autoClosePortHint")}
                    checked={settings.autoClosePortOnStart}
                    onChange={(v) => update("autoClosePortOnStart", v)}
                  />
                  <WatchdogPanel
                    enabled={settings.watchdogEnabled === true}
                    onChange={(value) => setSettings((current) => current ? { ...current, watchdogEnabled: value } : current)}
                  />
                </CardContent>
              </Card>
            </>
          )}

          {/* ==================== 日志与交互 ==================== */}
          {active === "logs" && (
            <Card>
              <CardHeader className="flex-row items-center gap-3">
                <ScrollText className="h-4 w-4 text-primary" />
                <CardTitle className="text-[13px]">{t("settings.logs")}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <SettingRow label={t("settings.logTailLines")}>
                  <Select
                    value={String(settings.logTailLines)}
                    onValueChange={(v) => update("logTailLines", Number(v))}
                  >
                    <SelectTrigger className="h-8 w-32 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[200, 500, 1000, 2000].map((n) => (
                        <SelectItem key={n} value={String(n)}>
                          {n}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </SettingRow>
                <SettingRow label={t("settings.logAutoRefresh")}>
                  <Switch checked={settings.logAutoRefresh} onCheckedChange={(v) => update("logAutoRefresh", v)} />
                </SettingRow>
                <ToggleRow
                  label={t("settings.confirmKill")}
                  hint={t("settings.confirmKillHint")}
                  checked={settings.confirmKill}
                  onChange={(v) => update("confirmKill", v)}
                />
              </CardContent>
            </Card>
          )}

          {/* ==================== 数据与备份 ==================== */}
          {active === "storage" && (
            <>
              <Card>
                <CardHeader className="flex-row items-center gap-3">
                  <FolderTree className="h-4 w-4 text-primary" />
                  <CardTitle className="text-[13px]">{t("settings.dataDir")}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <p className="text-[11.5px] text-faint">{t("settings.dataDirHint")}</p>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <code className="min-w-0 flex-1 break-all rounded-lg bg-card-2/50 px-3 py-2 font-mono text-[12px] text-secondary">
                      {dataDir || t("settings.dataDirUnknown")}
                    </code>
                    <div className="flex flex-wrap items-center gap-2">
                      <CopyButton text={dataDir} />
                      <Button variant="secondary" onClick={() => api.openInFolder(dataDir || ".").catch(toastError)}>
                        {t("common.open")}
                      </Button>
                      <Button variant="outline" disabled={migrating || migrationChecking} onClick={() => void chooseDataDirMigration()}>
                        {t("settings.migrate")}
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex-row items-center gap-3">
                  <Download className="h-4 w-4 text-primary" />
                  <CardTitle className="text-[13px]">{t("settings.mirror")}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <SettingRow label={t("settings.mirror")}>
                    <Select value={settings.mirror} onValueChange={(v) => update("mirror", v)}>
                      <SelectTrigger className="h-8 w-56 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="official">{t("settings.mirror.official")}</SelectItem>
                        <SelectItem value="ghproxy">{t("settings.mirror.ghproxy")}</SelectItem>
                        <SelectItem value="custom">{t("settings.mirror.custom")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </SettingRow>

                  {/* 工具链镜像：与套件下载镜像分开，因为它影响的是用户项目里的包管理器 */}
                  <div className="mt-4 border-t border-border pt-4">
                    <ToolMirrorCard />
                  </div>
                  {settings.mirror === "custom" && (
                    <Input
                      value={settings.customMirror}
                      onChange={(e) => setSettings({ ...settings, customMirror: e.target.value })}
                      onBlur={(e) => update("customMirror", e.target.value)}
                      placeholder="https://mirror.example.com/"
                      className="font-mono text-xs"
                    />
                  )}
                </CardContent>
              </Card>

              {/* 配置导入/导出（支持拖拽） */}
              <Card>
                <CardHeader className="flex-row items-center gap-3">
                  <Archive className="h-4 w-4 text-primary" />
                  <CardTitle className="text-[13px]">{t("settings.backup.title")}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <p className="text-[11.5px] text-faint">{t("settings.backup.hint")}</p>
                  <div><EnvironmentImportButton detailed /></div>

                  {/* 常驻投放区：提示「这里可以拖」 */}
                  <div
                    className={cn(
                      "flex items-center gap-3 rounded-xl border-2 border-dashed px-4 py-3 transition-colors",
                      dragging ? "border-primary/70 bg-primary-soft" : "border-border bg-card-2/20"
                    )}
                  >
                    <FileJson className="h-5 w-5 shrink-0 text-faint" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-medium text-secondary">{t("settings.backup.dropHere")}</p>
                      <p className="text-[10.5px] text-faint">{t("settings.backup.dropHint")}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      disabled={!isDesktop}
                      onClick={async () => {
                        try {
                          const { save } = await import("@/lib/desktop-dialog");
                          const now = new Date();
                          const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
                          const path = await save({
                            title: t("settings.backup.exportTitle"),
                            defaultPath: `nsb-backup-${stamp}.json`,
                            filters: [{ name: "NiceEnv Backup", extensions: ["json"] }],
                          });
                          if (!path) return;
                          const n = await api.exportConfig(path);
                          toast.success(t("settings.backup.exportDone"), {
                            description: `${n} ${t("settings.backup.items")}`,
                          });
                        } catch (e) {
                          toastError(e);
                        }
                      }}
                    >
                      <HardDriveDownload className="h-3.5 w-3.5" /> {t("settings.backup.export")}
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={!isDesktop}
                      onClick={async () => {
                        try {
                          const { open } = await import("@/lib/desktop-dialog");
                          const path = await open({
                            title: t("settings.backup.importTitle"),
                            multiple: false,
                            filters: [{ name: "NiceEnv Backup", extensions: ["json"] }],
                          });
                          if (!path || typeof path !== "string") return;
                          setImportConfirm(path);
                        } catch (e) {
                          toastError(e);
                        }
                      }}
                    >
                      <Upload className="h-3.5 w-3.5" /> {t("settings.backup.import")}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </>
          )}

          {/* ==================== 更新 ==================== */}
          {active === "updates" && (
            <Card>
              <CardHeader className="flex-row items-center gap-3">
                <RefreshCw className="h-4 w-4 text-primary" />
                <CardTitle className="text-[13px]">{t("settings.updates")}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <div className="flex items-center justify-between gap-4 rounded-xl bg-fill p-3.5">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card">
                      <Globe className="h-4 w-4 text-primary" strokeWidth={1.8} />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[12.5px] text-secondary">
                        {t("settings.currentVersion")}{" "}
                        <code className="font-mono text-foreground">{formatAppVersion(appVersion || bundledAppVersion)}</code>
                      </span>
                      <span className="text-[10.5px] text-faint">{t("settings.manifestHint")}</span>
                    </div>
                  </div>
                  <Button
                    disabled={checking}
                    onClick={() => {
                      setUpdateOpen(true);
                    }}
                  >
                    <RefreshCw className={cn("h-3.5 w-3.5", checking && "animate-spin")} />
                    {t("settings.checkUpdate")}
                  </Button>
                </div>

                <ToggleRow
                  label={t("update.checkOnLaunch")}
                  hint={t("update.checkOnLaunchHint")}
                  checked={settings.checkUpdateOnLaunch}
                  onChange={(v) => update("checkUpdateOnLaunch", v)}
                />
                <ToggleRow
                  label={t("update.autoDownload")}
                  hint={t("update.autoDownloadHint")}
                  checked={settings.autoDownloadUpdate}
                  onChange={(v) => update("autoDownloadUpdate", v)}
                />

                <Divider />

                <SettingRow label={t("settings.manifestUrl")}>
                  <Input
                    value={settings.manifestUrl}
                    onChange={(e) => setSettings({ ...settings, manifestUrl: e.target.value })}
                    onBlur={(e) => update("manifestUrl", e.target.value)}
                    placeholder="https://…/packages.json"
                    className="h-8 w-full font-mono text-[11px] sm:w-80"
                  />
                </SettingRow>
                <div className="flex items-center gap-2">
                  <p className="min-w-0 flex-1 text-[10.5px] text-faint">{t("settings.manifestUrlHint")}</p>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-[11px] text-faint hover:text-foreground"
                      disabled={!isDesktop || manifestSyncing || !settings.manifestUrl.trim()}
                      title={t("settings.syncManifestHint")}
                      onClick={() => void syncManifest()}
                    >
                      <RefreshCw className={cn("h-3 w-3", manifestSyncing && "animate-spin")} />
                      {manifestSyncing ? t("settings.syncManifesting") : t("settings.syncManifest")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-[11px] text-faint hover:text-foreground"
                      disabled={!isDesktop || manifestSyncing}
                      onClick={() => void resetManifest()}
                    >
                      <RotateCcw className="h-3 w-3" /> {t("settings.resetManifest")}
                    </Button>
                  </div>
                </div>
                <div className="flex flex-col gap-2 rounded-xl border border-border/60 bg-card-2/20 px-3.5 py-3 text-[11px]" role="status">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-secondary">{t("settings.manifestStatus.title")}</span>
                    <Button variant="ghost" size="sm" className="h-7 text-[11px]" disabled={manifestQuery.isFetching} onClick={() => void manifestQuery.refetch()}>
                      <RefreshCw className={cn("h-3 w-3", manifestQuery.isFetching && "animate-spin")} />
                      {t("settings.manifestStatus.refresh")}
                    </Button>
                  </div>
                  {manifestQuery.isPending ? <p className="text-faint">{t("common.loading")}</p> : manifestQuery.error ? <p className="text-error [overflow-wrap:anywhere]">{normalizeError(manifestQuery.error).message}</p> : manifestQuery.data && <>
                    <p className="text-muted">{manifestQuery.data.remoteActive ? t("settings.manifestStatus.remote") : t("settings.manifestStatus.bundled")}</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10.5px] text-faint">
                      <span>{t("settings.manifestStatus.effective")} r{manifestQuery.data.effectiveRevision} · {manifestQuery.data.effectivePackages}</span>
                      <span>{t("settings.manifestStatus.bundled")} r{manifestQuery.data.bundledRevision} · {manifestQuery.data.bundledPackages}</span>
                    </div>
                    {manifestQuery.data.userModules.some((module) => !module.valid) && <p className="text-warn">{t("settings.manifestStatus.invalidModule")}</p>}
                  </>}
                </div>
              </CardContent>
            </Card>
          )}

          {/* ==================== 高级 ==================== */}
          {active === "advanced" && (
            <>
            <Card>
              <CardHeader className="flex-row items-center gap-3">
                <SlidersHorizontal className="h-4 w-4 text-primary" />
                <CardTitle className="text-[13px]">{t("settings.section.advanced")}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <p className="text-[11.5px] text-faint">{t("settings.advancedHint")}</p>
                <Divider />
                <div className="flex items-center justify-between gap-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[12.5px] text-secondary">{t("about.desc")}</span>
                    <span className="text-[10.5px] text-faint">
                      {t("settings.currentVersion")} {formatAppVersion(appVersion || bundledAppVersion)}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => api.openInFolder(dataDir || ".").catch(toastError)}
                    >
                      <FolderTree className="h-3.5 w-3.5" /> {t("appmenu.dataDir")}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
            <IntegrationToolsPanel />
            </>
          )}
        </div>
      </div>

      <UpdateDialog open={updateOpen} onOpenChange={setUpdateOpen} />

      <ConfirmDialog
        open={migrationTarget !== null}
        onOpenChange={(open) => { if (!migrating && !open) void cancelMigration(); }}
        title={t("settings.migrate.confirmTitle")}
        description={t("settings.migrate.confirmDesc")}
        confirmText={t(migrationNeedsReopen ? "settings.migrate.closeOld" : migrationResult ? "settings.migrate.retryRestart" : "settings.migrate.confirmButton")}
        loading={migrating}
        onConfirm={() => void migrateDataDir()}
      >
        <div className="rounded-lg border border-border bg-fill px-3 py-2 font-mono text-[11px] leading-relaxed text-secondary [overflow-wrap:anywhere]">
          {migrationTarget}
        </div>
        {migrationResult && <div className="space-y-2 text-xs text-muted">
          <p>{t("settings.migrate.copySummary").replace("{files}", String(migrationResult.files)).replace("{size}", fmtBytes(migrationResult.bytes)).replace("{configs}", String(migrationResult.rewrittenFiles))}</p>
          <p role="status">{t(migrating ? "settings.migrate.waitingWindow" : migrationNeedsReopen ? "settings.migrate.reopenRequired" : "settings.migrate.copyReady")}</p>
        </div>}
        {migrationError && <div ref={migrationErrorRef} tabIndex={-1} role="alert" className="rounded-lg border border-error/30 bg-error-soft p-3 text-xs text-error whitespace-pre-wrap [overflow-wrap:anywhere]">{migrationError}</div>}
      </ConfirmDialog>

      <ConfirmDialog
        open={importConfirm !== null}
        onOpenChange={(o) => !o && setImportConfirm(null)}
        title={t("confirm.importConfig")}
        description={t("confirm.importConfigDesc")}
        confirmText={t("settings.backup.import")}
        onConfirm={async () => {
          if (!importConfirm) return;
          try {
            const r = await api.importConfig(importConfirm);
            afterImport(r);
          } catch (e) {
            toastError(e);
          } finally {
            setImportConfirm(null);
          }
        }}
      />
    </div>
  );
}

/* ---------- 小组件 ---------- */

function integrationCliCommand(tools: api.IntegrationTools): string | null {
  if (!tools.cli.available) return null;
  if (tools.platform === "windows") {
    // PowerShell 也把弯单引号视为字符串边界，必须一并转义。
    const quote = (value: string) => `'${value.replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&")}'`;
    return `& ${quote(tools.cli.path)} --remote --niceenv-data-home ${quote(tools.dataDir)} --command list_service_status`;
  }
  const quote = (value: string) => `'${value.replace(/'/g, `'"'"'`)}'`;
  return `${quote(tools.cli.path)} --remote --niceenv-data-home ${quote(tools.dataDir)} --command list_service_status`;
}

function integrationMcpConfig(tools: api.IntegrationTools, format: "standard" | "vscode" = "standard"): string | null {
  if (!tools.mcp.available) return null;
  const server = {
    command: tools.mcp.path,
    args: ["--mcp", "--niceenv-data-home", tools.dataDir],
  };
  return JSON.stringify(format === "vscode" ? { servers: { niceenv: { type: "stdio", ...server } } } : { mcpServers: { niceenv: server } }, null, 2);
}

function IntegrationToolsPanel() {
  const t = useT();
  const [mcpFormat, setMcpFormat] = React.useState<"standard" | "vscode">("standard");
  const query = useQuery({
    queryKey: ["integration-tools"],
    queryFn: api.getIntegrationTools,
    enabled: isDesktop,
    networkMode: "always",
    staleTime: 0,
    retry: false,
  });
  const data = query.isError ? undefined : query.data;
  const problem = query.isError ? normalizeError(query.error) : null;
  const cliCommand = data ? integrationCliCommand(data) : null;
  const mcpConfig = data ? integrationMcpConfig(data, mcpFormat) : null;
  return <Card className="min-w-0">
    <CardHeader className="flex-row flex-wrap items-center gap-3">
      <Terminal className="h-4 w-4 shrink-0 text-primary" />
      <CardTitle className="min-w-0 flex-1 text-[13px]">{t("settings.integration.title")}</CardTitle>
      {isDesktop && <Button size="sm" variant="secondary" disabled={query.isFetching} onClick={() => void query.refetch()}>
        <RefreshCw className={cn("h-3.5 w-3.5", query.isFetching && "animate-spin")} />{t("settings.integration.refresh")}
      </Button>}
    </CardHeader>
    <CardContent className="min-w-0 space-y-4">
      <p className="text-[11.5px] leading-relaxed text-faint">{t("settings.integration.hint")}</p>
      {!isDesktop ? <p role="status" className="rounded-lg bg-fill p-3 text-xs leading-relaxed text-muted">{t("settings.integration.preview")}</p>
        : query.isPending ? <p role="status" className="text-xs text-faint">{t("common.loading")}</p>
        : problem ? <div role="alert" className="space-y-1 text-xs text-error [overflow-wrap:anywhere]">
          <p>{t("settings.integration.failed")}</p><p>{problem.message}</p>
          {problem.hint && <p>{problem.hint}</p>}
        </div>
        : data && <>
          <div className="space-y-1">
            <p className="text-xs text-secondary">{t("settings.integration.dataDir")}</p>
            <p className="font-mono text-[11px] text-muted [overflow-wrap:anywhere]">{data.dataDir}</p>
          </div>
          {(["cli", "mcp"] as const).map((kind) => {
            const tool = data[kind];
            const code = kind === "cli" ? cliCommand : mcpConfig;
            return <section key={kind} className="min-w-0 space-y-3 border-t border-dashed border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[12.5px] font-medium">{kind === "cli" ? "NiceEnv CLI" : "NiceEnv MCP"}</h3>
                <Badge variant={tool.error ? "error" : tool.available ? "running" : "warn"}>
                  {t(tool.error ? "settings.integration.unavailable" : tool.available ? "settings.integration.found" : "settings.integration.missing")}
                </Badge>
              </div>
              <p className="text-[11.5px] leading-relaxed text-faint">{t(kind === "cli" ? "settings.integration.cliHint" : "settings.integration.mcpHint")}</p>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <p className="min-w-0 flex-1 basis-60 font-mono text-[11px] text-muted [overflow-wrap:anywhere]">{tool.path}</p>
                {tool.available && <Button size="sm" variant="ghost" onClick={() => api.openInFolder(tool.path).catch(toastError)}>
                  <FolderTree className="h-3.5 w-3.5" />{t("settings.integration.openFolder")}
                </Button>}
              </div>
              {!tool.available && <div role="status" className="space-y-1 text-xs leading-relaxed text-muted [overflow-wrap:anywhere]">
                {tool.error && <p className="text-error">{tool.error.message}</p>}
                <p>{t("settings.integration.missingHint")}</p>
              </div>}
              {kind === "mcp" && <>
                {tool.available && <McpConnectionCheck key={`${tool.path}:${data.dataDir}:${query.dataUpdatedAt}`} />}
                <McpClientsPanel toolAvailable={tool.available} />
              </>}
              {code && <>
                {kind === "mcp" ? <details className="min-w-0 space-y-3">
                  <summary className="cursor-pointer rounded-md py-1 text-xs text-secondary focus-visible:outline-2 focus-visible:outline-primary">{t("settings.integration.manual")}</summary>
                  <Select value={mcpFormat} onValueChange={(value) => setMcpFormat(value === "vscode" ? "vscode" : "standard")}>
                    <SelectTrigger aria-label={t("settings.integration.configFormat")} className="h-8 w-full max-w-72 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="standard">Claude Desktop / Cursor</SelectItem>
                      <SelectItem value="vscode">VS Code</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[11.5px] leading-relaxed text-faint">{t("settings.integration.configHint")}</p>
                  <CodeBlock code={code} lang="json" wrap showLineNumbers={false} title={mcpFormat === "vscode" ? "VS Code · servers" : "Claude Desktop / Cursor · mcpServers"} />
                </details> : <>
                <p className="text-[11.5px] leading-relaxed text-faint">{t(data.platform === "windows" ? "settings.integration.powershellHint" : "settings.integration.shellHint")}</p>
                <CodeBlock code={code} lang="shell" wrap showLineNumbers={false}
                  title={data.platform === "windows" ? "PowerShell" : "sh / bash / zsh"} />
                </>}
              </>}
            </section>;
          })}
          <p className="text-[11px] leading-relaxed text-faint">{t("settings.integration.changedPath")}</p>
        </>}
    </CardContent>
  </Card>;
}

function McpConnectionCheck() {
  const t = useT();
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const mounted = React.useRef(true);
  const [report, setReport] = React.useState<api.McpConnectionReport | null>(null);
  const [error, setError] = React.useState<ReturnType<typeof normalizeError> | null>(null);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const check = async () => {
    if (busyRef.current || !isDesktop) return;
    busyRef.current = true;
    setBusy(true); setReport(null); setError(null);
    try {
      const result = await api.checkMcpConnection();
      if (mounted.current) setReport(result);
    } catch (failure) {
      if (mounted.current) setError(normalizeError(failure));
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  return <div className="min-w-0 space-y-3 rounded-lg bg-fill/50 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-xs font-medium">{t("settings.integration.checkTitle")}</h4>
      <Button size="sm" variant="secondary" disabled={busy || !isDesktop} onClick={() => void check()}>
        <RefreshCw className={cn("h-3.5 w-3.5", busy && "animate-spin motion-reduce:animate-none")} />
        {t(busy ? "settings.integration.checking" : report || error ? "settings.integration.checkAgain" : "settings.integration.checkAction")}
      </Button>
    </div>
    <p className="text-[11px] leading-relaxed text-faint">{t("settings.integration.checkHint")}</p>
    {busy && <p role="status" className="text-xs text-muted">{t("settings.integration.checkPending")}</p>}
    {error && <div role="alert" className="space-y-1 text-xs text-error [overflow-wrap:anywhere]">
      <p>{error.message}</p>{error.hint && <p>{error.hint}</p>}
    </div>}
    {report && <div role="status" className="space-y-2 text-xs">
      <p className="font-medium text-running">{t("settings.integration.checkPassed")}</p>
      <dl className="grid min-w-0 grid-cols-1 gap-3 text-[11px] sm:grid-cols-2">
        {[
          [t("settings.integration.checkVersion"), report.version],
          [t("settings.integration.checkProtocol"), report.protocol],
          [t("settings.integration.checkTools"), String(report.toolCount)],
          [t("settings.integration.checkServices"), String(report.serviceCount)],
        ].map(([label, value]) => <div key={label} className="flex min-w-0 flex-wrap justify-between gap-2">
          <dt className="text-muted">{label}</dt><dd className="font-mono text-secondary [overflow-wrap:anywhere]">{value}</dd>
        </div>)}
      </dl>
    </div>}
  </div>;
}

function McpClientsPanel({ toolAvailable }: { toolAvailable: boolean }) {
  const t = useT();
  const client = useQueryClient();
  const [busy, setBusy] = React.useState<string | null>(null);
  const busyRef = React.useRef(false);
  const [replaceTarget, setReplaceTarget] = React.useState<api.McpClientStatus | null>(null);
  const [failure, setFailure] = React.useState<{ id: string; message: string; hint?: string } | null>(null);
  const [backupPath, setBackupPath] = React.useState<string | null>(null);
  const query = useQuery({ queryKey: ["mcp-clients"], queryFn: api.getMcpClients, enabled: isDesktop, networkMode: "always", staleTime: 0, retry: false });
  const run = async (row: api.McpClientStatus, action: "connect" | "remove", replace = false) => {
    if (busyRef.current || !row.revision) return;
    busyRef.current = true;
    setBusy(row.id);
    setFailure(null);
    try {
      const result = await api.configureMcpClient(row.id, action, row.revision, replace);
      client.setQueryData<api.McpClientStatus[]>(["mcp-clients"], (rows) => rows?.map((existing) => existing.id === row.id ? result.client : existing));
      setBackupPath(result.backupPath);
      if (result.client.status !== (action === "connect" ? "connected" : "missing")) {
        setFailure({ id: row.id, message: t("settings.integration.stateChanged"), hint: result.client.error?.message });
        setReplaceTarget(null);
        return;
      }
      toast.success(t(action === "connect" ? "settings.integration.connectedDone" : "settings.integration.removedDone"));
      setReplaceTarget(null);
    } catch (error) {
      const problem = normalizeError(error);
      setFailure({ id: row.id, message: problem.message, hint: problem.hint });
      setReplaceTarget(null);
    } finally { busyRef.current = false; setBusy(null); }
  };
  return <div className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-xs font-medium">{t("settings.integration.clients")}</h4>
      <Button variant="ghost" size="sm" disabled={query.isFetching || busy !== null} onClick={() => { setFailure(null); void query.refetch(); }}>
        <RefreshCw className={cn("h-3 w-3", query.isFetching && "animate-spin")} />{t("settings.integration.refresh")}
      </Button>
    </div>
    <p className="text-[11px] leading-relaxed text-faint">{t("settings.integration.clientsHint")}</p>
    {query.isPending ? <p role="status" className="text-xs text-faint">{t("common.loading")}</p>
      : query.isError ? <p role="alert" className="text-xs text-error [overflow-wrap:anywhere]">{normalizeError(query.error).message}</p>
      : <ul className="min-w-0 space-y-3">
        {query.data?.map((row) => <li key={row.id} className="min-w-0 rounded-lg bg-fill/50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-xs font-medium">{row.name}</span>
              <Badge variant={row.status === "connected" ? "running" : row.status === "error" ? "error" : row.status === "different" ? "warn" : "muted"}>
                {t(`settings.integration.client.${row.status}`)}
              </Badge>
            </div>
            {row.revision && row.status !== "error" && row.status !== "unavailable" && <Button size="sm" variant={row.status === "connected" ? "outline" : "secondary"}
              disabled={busy !== null || query.isFetching || (row.status !== "connected" && !toolAvailable)}
              onClick={() => row.status === "different" ? setReplaceTarget(row) : void run(row, row.status === "connected" ? "remove" : "connect")}>
              {busy === row.id && <RefreshCw className="h-3 w-3 animate-spin" />}
              {t(row.status === "connected" ? "settings.integration.remove" : row.status === "different" ? "settings.integration.replace" : "settings.integration.connect")}
            </Button>}
          </div>
          <p className="mt-2 font-mono text-[10.5px] text-faint [overflow-wrap:anywhere]">{row.path}</p>
          {row.status === "unavailable" && <p className="mt-2 text-[11px] leading-relaxed text-muted">{t("settings.integration.clientMissingHint")}</p>}
          {row.error && <p role="alert" className="mt-2 text-xs text-error [overflow-wrap:anywhere]">{row.error.message}{row.error.hint && ` ${row.error.hint}`}</p>}
          {failure?.id === row.id && <div role="alert" className="mt-2 space-y-1 text-xs text-error [overflow-wrap:anywhere]">
            <p>{failure.message}</p>{failure.hint && <p>{failure.hint}</p>}
          </div>}
        </li>)}
      </ul>}
    {backupPath && <div role="status" className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
      <span>{t("settings.integration.backupSaved")}</span>
      <Button variant="ghost" size="sm" onClick={() => api.openInFolder(backupPath).catch(toastError)}>{t("settings.integration.showBackup")}</Button>
    </div>}
    <ConfirmDialog open={replaceTarget !== null} onOpenChange={(open) => { if (!open && !busyRef.current) setReplaceTarget(null); }}
      title={t("settings.integration.replaceTitle")} description={t("settings.integration.replaceHint")}
      confirmText={t("settings.integration.replace")} loading={busy !== null}
      onConfirm={() => { if (replaceTarget) void run(replaceTarget, "connect", true); }}>
      <p className="font-mono text-xs text-muted [overflow-wrap:anywhere]">{replaceTarget?.path}</p>
    </ConfirmDialog>
  </div>;
}

function WatchdogPanel({ enabled, onChange }: { enabled: boolean; onChange: (value: boolean) => void }) {
  const t = useT();
  const switchId = React.useId();
  const busyRef = React.useRef(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const query = useQuery({
    queryKey: ["watchdog"],
    queryFn: async () => {
      const [status, services] = await Promise.all([api.watchdogStatus(), api.listServiceStatus()]);
      return { ...status, watched: status.watched.filter((entry) => entry.enabled).map((entry) => ({
        ...entry, label: services.find((service) => service.id === entry.id)?.label ?? entry.id,
      })) };
    },
    enabled,
    refetchInterval: enabled ? 3000 : false,
    staleTime: 0,
    retry: false,
  });
  const change = async (value: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy("toggle");
    try {
      await api.watchdogSetEnabled(value);
      onChange(value);
    } catch (error) { toastError(error); }
    finally { busyRef.current = false; setBusy(null); }
  };
  const retry = async (id: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(id);
    try {
      await api.watchdogReset(id);
      toast.success(t("settings.watchdogQueued"));
      await query.refetch();
    } catch (error) { toastError(error); }
    finally { busyRef.current = false; setBusy(null); }
  };
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <label htmlFor={switchId} className="flex items-center gap-2 text-[12.5px] text-secondary">
            <Activity className="h-3.5 w-3.5 shrink-0 text-faint" />{t("settings.watchdog")}
          </label>
          <p className="max-w-[42rem] text-[10.5px] leading-relaxed text-faint">{t("settings.watchdogHint")}</p>
        </div>
        <Switch id={switchId} checked={enabled} onCheckedChange={change} disabled={busy !== null} className="mt-0.5 shrink-0" />
      </div>
      {enabled && (
        <div className="space-y-3 border-t border-dashed border-border pt-3">
          <p className="text-xs font-medium">{t("settings.watchdogStatus")}</p>
          {!isDesktop && <p className="text-[11px] leading-relaxed text-faint">{t("settings.watchdogPreview")}</p>}
          {query.isPending ? <p role="status" className="text-xs text-faint">{t("settings.watchdogLoading")}</p>
            : query.isError ? <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-error">
              <span className="min-w-0 break-words">{t("settings.watchdogLoadFailed")}</span>
              <Button size="sm" variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>{t("settings.watchdogReload")}</Button>
            </div>
            : query.data?.watched.length === 0 ? <p className="text-xs leading-relaxed text-faint">{t("settings.watchdogEmpty")}</p>
            : <ul className="space-y-2" aria-label={t("settings.watchdogStatus")}>
              {query.data?.watched.map((entry) => (
                <li key={entry.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md bg-fill px-3 py-2.5">
                  <div className="min-w-0 flex-1 basis-40 space-y-1">
                    <p className="break-words text-xs font-medium">{entry.label}</p>
                    <p className="text-[11px] text-faint">{t("settings.watchdogAttempts").replace("{count}", String(entry.attempts)).replace("{max}", String(query.data.maxAttempts))}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={entry.exhausted ? "error" : entry.running ? "running" : "warn"}>
                      {t(entry.exhausted ? "settings.watchdogExhausted" : entry.running ? "settings.watchdogRunning" : "settings.watchdogWaiting")}
                    </Badge>
                    {entry.exhausted && <Button size="sm" variant="outline" disabled={busy !== null || !isDesktop || !query.data.enabled} onClick={() => void retry(entry.id)}>
                      {busy === entry.id ? <RefreshCw className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
                      {t("settings.watchdogRetry")}
                    </Button>}
                  </div>
                </li>
              ))}
            </ul>}
        </div>
      )}
    </div>
  );
}

function StartupStackSetting() {
  const t = useT();
  const client = useQueryClient();
  const stacks = useStacks();
  const busyRef = React.useRef(false);
  const mounted = React.useRef(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<ReturnType<typeof normalizeError> | null>(null);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const options = { queryKey: ["startup-stack-setting"], queryFn: async () => {
    const value = await api.getStartStackOnLaunch();
    if (typeof value !== "string") throw { code: "STARTUP_SETTING_INVALID", message: t("settings.startStackReadFailed") };
    return value;
  }, networkMode: "always" as const, staleTime: 0, retry: false };
  const query = useQuery(options);
  const ready = typeof query.data === "string" && !query.error;
  const stacksReady = stacks.dataUpdatedAt > 0 && !stacks.error;
  const missing = ready && query.data !== "" && stacksReady && !stacks.data.some((stack) => stack.id === query.data);
  const problem = error ?? (query.error ? normalizeError(query.error) : stacks.error ? normalizeError(stacks.error) : null);
  const run = async (id?: string) => {
    if (busyRef.current || (id !== undefined && (!ready || query.isFetching || (id !== "" && (!stacksReady || !stacks.data.some((stack) => stack.id === id)))))) return;
    busyRef.current = true; setBusy(true); setError(null);
    let failure: ReturnType<typeof normalizeError> | null = null;
    try {
      if (id !== undefined) {
        try { await api.setSetting("startStackOnLaunch", id); }
        catch (error) { failure = normalizeError(error); }
      }
      await client.cancelQueries({ queryKey: options.queryKey });
      try {
        const actual = await client.fetchQuery(options);
        client.setQueryData<AppSettings>(["settings"], (previous) => previous ? { ...previous, startStackOnLaunch: actual } : previous);
        if (!failure && id !== undefined && actual !== id) failure = { code: "STARTUP_SETTING_CHANGED", message: t("settings.startStackChanged") };
      } catch (error) { failure ??= normalizeError(error); }
      await stacks.refetch();
      if (mounted.current) {
        setError(failure);
        if (failure) toast.error(failure.message);
        else if (id !== undefined) toast.success(t("settings.saved"));
      }
    } finally { busyRef.current = false; if (mounted.current) setBusy(false); }
  };
  return <div className="space-y-2">
    <SettingRow label={t("settings.startStack")}>
      {ready ? <Select value={query.data || "__none__"} disabled={busy || query.isFetching} onValueChange={(value) => void run(value === "__none__" ? "" : value)}>
        <SelectTrigger className="h-auto min-h-8 w-full text-xs sm:w-60" aria-label={t("settings.startStack")}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="__none__">{t("settings.startStackNone")}</SelectItem>
          {query.data && !stacks.data.some((stack) => stack.id === query.data) && <SelectItem value={query.data} disabled>{t(stacks.error ? "packages.statusUnknown" : stacksReady ? "settings.startStackUnavailable" : "common.loading")}</SelectItem>}
          {stacks.data.map((stack) => <SelectItem key={stack.id} value={stack.id} disabled={!stacksReady}>{stack.name}</SelectItem>)}
        </SelectContent>
      </Select> : <span role="status" className="text-xs text-muted">{t(query.isFetching ? "common.loading" : "packages.statusUnknown")}</span>}
    </SettingRow>
    <p className="text-[11.5px] leading-relaxed text-faint">{t("settings.startStackHint")}</p>
    {busy && <p role="status" className="text-xs text-muted">{t("common.loading")}</p>}
    {missing && <p role="alert" className="text-xs text-warn">{t("settings.startStackMissing")}</p>}
    {problem && <div role="alert" className="space-y-2 rounded-lg bg-error-soft p-3 text-xs text-error [overflow-wrap:anywhere]">
      <p>{problem.message}</p>{problem.hint && <p>{problem.hint}</p>}
      <Button size="sm" variant="secondary" disabled={busy || query.isFetching} onClick={() => void run()}>{t("packages.reload")}</Button>
    </div>}
  </div>;
}

function AutostartSetting() {
  const t = useT();
  const queryClient = useQueryClient();
  const busyRef = React.useRef(false);
  const mounted = React.useRef(true);
  const [busy, setBusy] = React.useState<"read" | "save" | null>(null);
  const [error, setError] = React.useState<ReturnType<typeof normalizeError> | null>(null);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const options = {
    queryKey: ["autostart"],
    queryFn: async () => {
      const value = await api.getAutostartStatus();
      if (typeof value !== "boolean") throw { code: "AUTOSTART_READ_FAILED", message: t("settings.autostartReadFailed") };
      return value;
    },
    networkMode: "always" as const,
    staleTime: 0,
    retry: false,
  };
  const query = useQuery({ ...options, enabled: isDesktop });
  const ready = typeof query.data === "boolean" && !query.error;
  const problem = error ?? (query.error ? normalizeError(query.error) : null);
  const read = async () => {
    await queryClient.cancelQueries({ queryKey: options.queryKey });
    const actual = await queryClient.fetchQuery(options);
    queryClient.setQueryData<AppSettings>(["settings"], (previous) => previous ? { ...previous, autostart: actual } : previous);
    return actual;
  };
  const run = async (enabled?: boolean) => {
    if (!isDesktop || busyRef.current || (enabled !== undefined && (!ready || query.isFetching))) return;
    busyRef.current = true;
    setBusy(enabled === undefined ? "read" : "save");
    setError(null);
    let failure: ReturnType<typeof normalizeError> | null = null;
    try {
      if (enabled !== undefined) {
        try { await api.setSetting("autostart", enabled); }
        catch (error) { failure = normalizeError(error); }
      }
      try {
        const actual = await read();
        if (!failure && enabled !== undefined && actual !== enabled) {
          failure = { code: "AUTOSTART_STATE_CHANGED", message: t("settings.autostartChanged") };
        }
      } catch (error) { failure ??= normalizeError(error); }
      if (mounted.current) setError(failure);
      if (failure) toast.error(failure.message);
      else if (enabled !== undefined) toast.success(t("settings.saved"));
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(null);
    }
  };
  return <div className="space-y-2">
    <SettingRow label={t("settings.autostart")}>
      {!isDesktop ? <span className="text-xs text-muted">{t("settings.autostartDesktopOnly")}</span>
        : ready ? <Switch aria-label={t("settings.autostart")} checked={query.data} disabled={busy !== null || query.isFetching}
          onCheckedChange={(value) => void run(value)} />
          : <span role="status" className="text-xs text-muted">{t(query.isFetching || busy === "read" ? "common.loading" : "packages.statusUnknown")}</span>}
    </SettingRow>
    <p className="text-[11.5px] leading-relaxed text-faint [overflow-wrap:anywhere]">{t("settings.autostartHint")}</p>
    {busy === "save" && <p role="status" className="text-xs text-muted">{t("settings.autostartSaving")}</p>}
    {isDesktop && problem && <div role="alert" className="space-y-2 rounded-lg bg-error-soft p-3 text-xs text-error [overflow-wrap:anywhere]">
      <p>{problem.message}</p>
      {problem.hint && <p>{problem.hint}</p>}
      <Button size="sm" variant="secondary" disabled={busy !== null || query.isFetching} onClick={() => void run()}>{t("packages.reload")}</Button>
    </div>}
  </div>;
}

function SettingRow({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 [&>*]:max-w-full">
      <span className="text-[12.5px] text-secondary">{label}</span>
      {children}
    </div>
  );
}

/** 开关行：左边标题（可带说明），右边 Switch —— 比 SettingRow 更能承载解释文案 */
function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: React.ReactNode;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex flex-col gap-0.5">
        <span className="text-[12.5px] text-secondary">{label}</span>
        {hint && <p className="max-w-[42rem] text-[10.5px] leading-snug text-faint">{hint}</p>}
      </div>
      <Switch checked={checked} onCheckedChange={onChange} className="mt-0.5 shrink-0" />
    </div>
  );
}

function Divider() {
  return <div className="h-px bg-border" />;
}

/** 十六进制色值输入：失焦/回车才提交，非法值给提示且不落库 */
function HexInput({
  value,
  onCommit,
  invalidLabel,
}: {
  value: string;
  onCommit: (hex: string) => void;
  invalidLabel: string;
}) {
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const s = draft.trim();
    if (!s) {
      onCommit("");
      return;
    }
    const withHash = s.startsWith("#") ? s : `#${s}`;
    if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(withHash)) {
      toast.error(invalidLabel);
      setDraft(value);
      return;
    }
    onCommit(withHash.toLowerCase());
  };
  return (
    <input
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
      placeholder="#3b82f6"
      className="h-6 w-[74px] rounded-md border border-border bg-card px-1.5 font-mono text-[11px] outline-none placeholder:text-faint focus:border-primary"
    />
  );
}
