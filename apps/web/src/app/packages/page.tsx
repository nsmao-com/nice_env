"use client";

import * as React from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Server,
  Boxes,
  Database,
  Zap,
  Wrench,
  Trash2,
  Download,
  Loader2,
  Search,
  Check,
  LayoutGrid,
  Play,
  Square,
  RotateCw,
  Power,
  Sparkles,
  Bot,
  Container,
  Waypoints,
  Network,
  Mail,
  Globe2,
  UploadCloud,
  FolderArchive,
  HardDrive,
  Stethoscope,
  RefreshCw,
  ScanSearch,
  ExternalLink,
} from "lucide-react";
import type { PackageView, PackageCategory, ServiceStatus, BulkReport, BulkTarget, VersionCatalog } from "@nsb/schema";
import { PACKAGE_CATEGORY_ORDER, PackageUninstallPreview } from "@nsb/schema";
import { cn, fmtBytes, fmtSpeed, isPlatformCompatible, bulkTarget, mergeBulkReport, normalizeVersion, sameVersion } from "@/lib/utils";
import { useUI, useT } from "@/lib/store";
import { usePackages, useServices, useSettings, useVersionCatalogs, serviceHasProcess } from "@/lib/hooks";
import { isDesktop, normalizeError, type AppErrorShape } from "@/lib/backend";
import { useInstallTasks, activeProgressFor } from "@/lib/install-tasks";
import * as api from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { RingProgress } from "@/components/shared/ring-progress";
import { VersionPicker, type VersionItem, type VersionAction } from "@/components/shared/version-picker";
import { PhpExtensionsDialog, PhpExtBadge } from "@/components/shared/php-extensions";
import { LogPane } from "@/components/shared/log-pane";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/shared/misc";
import { SftpgoConfigButton } from "@/components/shared/sftpgo-config-button";
import { BulkResult, BulkTargetList } from "@/components/shared/bulk-actions";
import { InstallDialog, InstallTasksPanel, type InstallTarget } from "@/components/shared/install-dialog";
import { ServiceIcon } from "@/components/shared/service-icon";
import { ServiceDiagnostics } from "@/components/shared/service-diagnostics";
import { ServiceWebButton } from "@/components/shared/service-web-button";
import { ServiceConfigButton } from "@/components/shared/service-config-button";
import { ServiceDataDirButton } from "@/components/shared/service-data-dir-button";
import { ServiceAutoStartButton } from "@/components/shared/service-auto-start-button";
import { SortableCollection } from "@/components/shared/sortable-collection";
import { PageHeader } from "@/components/layout/app-shell";
import { cmpVersionDesc, isPrerelease } from "@/lib/utils";

const CATEGORY_ICONS: Record<string, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  "web-server": Server,
  runtime: Boxes,
  database: Database,
  cache: Zap,
  tool: Wrench,
  "ai-coding": Bot,
  ai: Sparkles,
  container: Container,
  tunnel: Waypoints,
  "service-mesh": Network,
  mail: Mail,
  dns: Globe2,
  ftp: UploadCloud,
  search: Search,
  "object-storage": HardDrive,
  other: FolderArchive,
};

/** 分类 → 大类归属（大类+小类两级筛选）；清单新出现的未知类别自动落进「其他」 */
const CATEGORY_GROUP: Record<string, string> = {
  "web-server": "web",
  "service-mesh": "web",
  runtime: "runtime",
  database: "data",
  cache: "data",
  search: "data",
  "object-storage": "data",
  dns: "net",
  ftp: "net",
  mail: "net",
  tunnel: "net",
  ai: "ai",
  "ai-coding": "ai",
  tool: "tools",
  container: "tools",
  other: "other",
};

/** 大类展示顺序；只有清单里真正出现的才会出现 */
const CATEGORY_GROUPS = [
  { id: "web", icon: Server },
  { id: "runtime", icon: Boxes },
  { id: "data", icon: Database },
  { id: "net", icon: Waypoints },
  { id: "ai", icon: Sparkles },
  { id: "tools", icon: Wrench },
  { id: "other", icon: FolderArchive },
] as const;

/**
 * 服务语义完全由清单声明驱动：
 *  - 包带有 `run` 描述 = 守护进程型（可启停）
 *  - `run.singleInstance` 决定「切换使用版本」还是「多实例并行」
 * 这样新增服务只需改清单，前端不用改代码。
 */
function isService(p: PackageView) {
  return !!p.run;
}

function serviceIdOf(p: Pick<PackageView, "id" | "version" | "run">): string | null {
  if (!p.run) return null;
  return p.run.singleInstance === false ? `${p.id}@${p.version}` : p.id;
}

interface PackageGroup {
  id: string;
  displayName: string;
  description: string;
  homepage?: string;
  category: string;
  defaultPort?: number;
  /** 清单声明了 run → 可启停服务 */
  isService: boolean;
  /** 清单声明 run.singleInstance=false → 多实例并行（如 PHP/MySQL） */
  multiInstance: boolean;
  versions: {
    version: string;
    sizeBytes: number;
    installed: boolean;
    installPath?: string;
    active: boolean;
    serviceId: string | null;
    /** 该清单条目不支持当前平台（下载前会被后端拦截） */
    incompatible?: boolean;
  }[];
}

type PackageFilter = "all" | "installed" | "running" | "updates";

/** 筛选、更新入口和下拉共用同一份版本元数据，本地平台限制不能被远程重复项覆盖。 */
function packageVersionItems(group: PackageGroup, catalog?: Pick<VersionCatalog, "remote">): VersionItem[] {
  const versions = new Map<string, VersionItem>();
  for (const version of group.versions) {
    const key = normalizeVersion(version.version);
    const existing = versions.get(key);
    if (existing && (existing.installed || !version.installed)) continue;
    versions.set(key, { ...version, running: false, prerelease: isPrerelease(version.version) });
  }
  for (const remote of catalog?.remote ?? []) {
    const key = normalizeVersion(remote.version);
    const current = versions.get(key);
    if (current) {
      // 远程目录是下载元数据的最新来源，但不能覆盖本地的安装、运行和平台状态。
      // 清单里已有的版本也要挂上 remote，避免沿用已经失效的旧链接。
      versions.set(key, {
        ...current,
        remote,
        sizeBytes: current.installed ? current.sizeBytes : (remote.sizeBytes ?? current.sizeBytes),
        note: remote.note ?? current.note,
        prerelease: current.prerelease || remote.prerelease || isPrerelease(remote.version),
      });
    } else {
      versions.set(key, {
        version: normalizeVersion(remote.version), installed: false, active: false, running: false,
        remote, sizeBytes: remote.sizeBytes, note: remote.note,
        prerelease: remote.prerelease || isPrerelease(remote.version),
      });
    }
  }
  return [...versions.values()].sort((a, b) => cmpVersionDesc(a.version, b.version));
}

function packageUpdate(items: VersionItem[]): VersionItem | undefined {
  const installed = items.find((item) => item.installed);
  if (!installed) return;
  return items.find((item) => !item.installed && !item.incompatible && !item.prerelease
    && cmpVersionDesc(item.version, installed.version) < 0);
}

function packageServices(group: PackageGroup, services: ServiceStatus[]) {
  const ids = new Set(group.versions.filter((version) => version.installed).map((version) => version.serviceId));
  return services.filter((service) => ids.has(service.id));
}

function groupPackages(packages: PackageView[], defaultTld?: string): PackageGroup[] {
  const map = new Map<string, PackageGroup>();
  for (const p of packages) {
    let g = map.get(p.id);
    if (!g) {
      g = {
        id: p.id,
        // 分组名称不绑定内置清单第一条的旧版本；固定大版本的套件仍保留名称。
        displayName: ["php", "node", "python", "go", "mysql", "mongodb", "postgresql", "composer", "adminer", "mariadb", "gradle", "tomcat", "erlang", "bun", "k6", "neo4j"].includes(p.id)
          ? p.displayName.replace(/\s+\d[\d.]*\s*(?:LTS)?$/, "")
          : p.displayName,
        description: ["php", "node", "python"].includes(p.id)
          ? p.description.replace(/^(PHP|Node\.js|Python)\s+[\d.]+(?: LTS)?/, "$1")
          : p.description,
        homepage: p.homepage,
        category: p.category,
        defaultPort: p.defaultPort,
        isService: isService(p),
        multiInstance: p.run?.singleInstance === false,
        versions: [],
      };
      map.set(p.id, g);
    }
    if (!g.description && p.description) g.description = p.description;
    if (!g.homepage && p.homepage) g.homepage = p.homepage;
    g.versions.push({
      version: p.version,
      sizeBytes: p.sizeBytes,
      installed: !!p.install,
      installPath: p.install?.installPath,
      active: !!p.active,
      serviceId: serviceIdOf(p),
      incompatible: !isPlatformCompatible(p.os as string[] | undefined, p.arch as string[] | undefined),
    });
  }
  for (const g of map.values()) {
    g.description = g.description.replaceAll("{tld}", defaultTld || "…");
    // 清单、快照和旧安装记录可能使用不同的 v 前缀；合并前先按规范化版本去重，
    // 并优先保留带真实安装记录的一项，避免同一版本在「已安装」筛选里出现两次。
    const deduped = new Map<string, PackageGroup["versions"][number]>();
    for (const version of g.versions) {
      const key = normalizeVersion(version.version);
      const current = deduped.get(key);
      if (!current || (!current.installed && version.installed)) deduped.set(key, version);
    }
    g.versions = [...deduped.values()];
    g.versions.sort((a, b) => cmpVersionDesc(a.version, b.version));
  }
  return [...map.values()];
}

export default function PackagesPage() {
  const t = useT();
  const [uninstalling, setUninstalling] = React.useState(false);
  const uninstallRef = React.useRef(false);
  const uninstallOpener = React.useRef<HTMLButtonElement | null>(null);
  const installOpener = React.useRef<HTMLButtonElement | null>(null);
  const [uninstallError, setUninstallError] = React.useState<AppErrorShape | null>(null);
  const [uninstallPathPending, setUninstallPathPending] = React.useState(false);
  const packageQuery = usePackages();
  const serviceQuery = useServices(2000);
  const settings = useSettings();
  const packages = packageQuery.data;
  const services = serviceQuery.data;
  const queryClient = useQueryClient();
  const refreshState = React.useCallback((includeCatalogs = false) => Promise.all(
    ["packages", "services", "pathenv", "stacks", "databases", "db-users", ...(includeCatalogs ? ["version-catalogs"] : [])].map(
      (key) => queryClient.invalidateQueries({ queryKey: [key] })
    )
  ), [queryClient]);
  const statusKnown = serviceQuery.dataUpdatedAt > 0 && !serviceQuery.error;
  const dataReady = packageQuery.dataUpdatedAt > 0 && !packageQuery.error && statusKnown;
  const [bulkSelection, setBulkTarget] = React.useState<{ action: "start" | "stop" | "restart"; targets: BulkTarget[] } | null>(null);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const bulkRef = React.useRef(false);
  const [bulkReport, setBulkReport] = React.useState<BulkReport | null>(null);
  const [bulkError, setBulkError] = React.useState<AppErrorShape | null>(null);
  const installTasks = useInstallTasks((s) => s.tasks);
  const {
    byId: catalogById,
    refresh: refreshCatalogs,
    refreshAll: refreshAllCatalogs,
  } = useVersionCatalogs(packages.map((p) => p.id), packages.filter((p) => p.install).map((p) => p.id));
  const [catalogRefreshing, setCatalogRefreshing] = React.useState(false);
  const catalogRefreshRef = React.useRef(false);
  const [reconciling, setReconciling] = React.useState(false);
  const reconcileRef = React.useRef(false);
  const [catalogRefreshIssue, setCatalogRefreshIssue] = React.useState<{ message: string; hint?: string; failures: { id: string; error: string }[] } | null>(null);
  const [query, setQuery] = React.useState("");
  const [packageFilter, setPackageFilter] = React.useState<PackageFilter>("all");
  const [category, setCategory] = React.useState("all");
  const [uninstallTarget, setUninstallTarget] = React.useState<{ id: string; version: string; name: string } | null>(null);
  const [installTarget, setInstallTarget] = React.useState<InstallTarget | null>(null);
  const [bulkUpdateQueue, setBulkUpdateQueue] = React.useState<InstallTarget[]>([]);
  const [bulkUpdateIndex, setBulkUpdateIndex] = React.useState(0);
  const uninstallPreview = useQuery({
    queryKey: ["package-uninstall-preview", uninstallTarget?.id, uninstallTarget?.version],
    queryFn: async () => {
      if (!uninstallTarget) throw { code: "UNINSTALL_PREVIEW_UNCONFIRMED", message: t("packages.uninstallPreviewFailed") };
      const result = PackageUninstallPreview.safeParse(await api.previewPackageUninstall(`${uninstallTarget.id}@${uninstallTarget.version}`));
      if (!result.success || result.data.installed.id !== uninstallTarget.id || !sameVersion(result.data.installed.version, uninstallTarget.version)) {
        throw { code: "UNINSTALL_PREVIEW_UNCONFIRMED", message: t("packages.uninstallPreviewFailed") };
      }
      return result.data;
    },
    enabled: !!uninstallTarget && !uninstallPathPending && !uninstalling,
    networkMode: "always",
    staleTime: 0,
    retry: false,
  });
  const uninstallPreviewReady = !!uninstallPreview.data && !uninstallPreview.isFetching && !uninstallPreview.error
    && uninstallPreview.data.installed.id === uninstallTarget?.id && sameVersion(uninstallPreview.data.installed.version, uninstallTarget?.version);
  const uninstallBlocked = !uninstallPreviewReady || !!uninstallPreview.data?.blockers.length;
  const uninstallPreviewError = uninstallPreview.error ? normalizeError(uninstallPreview.error) : null;

  // 迁移数据目录、恢复旧备份或切换远程清单后，安装记录可能落后于真实运行时目录。
  // 首次读取套件列表后自动核对一次，避免用户必须先知道并点击“重新识别已安装版本”。
  // 该操作只在桌面端执行，且每个页面会话只触发一次；没有变化时不会刷新或打扰用户。
  const autoReconcileRef = React.useRef(false);
  React.useEffect(() => {
    if (!isDesktop || autoReconcileRef.current || packageQuery.dataUpdatedAt === 0 || packageQuery.error) return;
    autoReconcileRef.current = true;
    reconcileRef.current = true;
    setReconciling(true);
    void api.reconcileInstalledPackages()
      .then((report) => {
        if (report.imported.length > 0 || report.refreshed.length > 0) {
          return refreshState(true);
        }
      })
      .catch(() => {
        // 自动核对是增强路径；失败时保留已读取的列表，由手动按钮提供可见重试和错误反馈。
      })
      .finally(() => {
        reconcileRef.current = false;
        setReconciling(false);
      });
  }, [packageQuery.dataUpdatedAt, packageQuery.error, refreshState]);

  const [searchParams] = useSearchParams();
  const requestedSearch = searchParams.get("search")?.trim();
  // 同页再次跳转也接收新搜索词；手动编辑搜索框不会被普通重渲染覆盖。
  React.useEffect(() => {
    if (requestedSearch) setQuery(requestedSearch);
  }, [requestedSearch]);
  const openInstall = (target: InstallTarget, trigger: HTMLButtonElement | null) => {
    setBulkUpdateQueue([]);
    setBulkUpdateIndex(0);
    installOpener.current = trigger;
    setInstallTarget(target);
  };
  const uninstallInstalling = !!uninstallTarget && Object.values(installTasks).some((task) =>
    task.status === "running" && task.id === uninstallTarget.id
    && (!task.version || sameVersion(task.version, uninstallTarget.version))
  );
  const actionsDisabled = !dataReady || bulkBusy || uninstalling || reconciling || bulkUpdateQueue.length > 0;

  const defaultTld = settings.error ? undefined : settings.data?.defaultTld;
  const groups = React.useMemo(() => groupPackages(packages, defaultTld), [packages, defaultTld]);
  const updates = React.useMemo(() => new Map(groups.flatMap((group) => {
    const update = packageUpdate(packageVersionItems(group, catalogById.get(group.id)));
    return update ? [[group.id, update] as const] : [];
  })), [groups, catalogById]);
  const bulkUpdateTargets = React.useMemo(
    () => groups.flatMap((group) => {
      const update = updates.get(group.id);
      if (!update) return [];
      return [{
        id: group.id,
        displayName: group.displayName,
        version: update.version,
        sizeBytes: update.sizeBytes,
        reinstall: false,
      } satisfies InstallTarget];
    }),
    [groups, updates]
  );
  const catalogsLoading = [...catalogById.values()].some((catalog) => catalog.loading);
  const updatesLoading = packageFilter === "updates" && catalogsLoading;
  const filterUnavailable = packageFilter === "running" && !statusKnown;
  const hasFilters = !!query.trim() || packageFilter !== "all" || category !== "all";
  const resetFilters = () => { setQuery(""); setPackageFilter("all"); setCategory("all"); };
  const startBulkUpdates = () => {
    if (!dataReady || catalogsLoading || bulkUpdateQueue.length > 0 || bulkUpdateTargets.length === 0) return;
    setBulkUpdateQueue(bulkUpdateTargets);
    setBulkUpdateIndex(0);
    installOpener.current = null;
    setInstallTarget(bulkUpdateTargets[0]);
  };
  const handleInstallDone = () => {
    void refreshState(true);
    if (bulkUpdateQueue.length === 0) return;
    const nextIndex = bulkUpdateIndex + 1;
    if (nextIndex < bulkUpdateQueue.length) {
      setBulkUpdateIndex(nextIndex);
      setInstallTarget(bulkUpdateQueue[nextIndex]);
      return;
    }
    setInstallTarget(null);
    setBulkUpdateQueue([]);
    setBulkUpdateIndex(0);
    toast.success(t("packages.bulkUpdatesDone"));
  };
  const refreshAllVersions = async () => {
    if (!isDesktop || catalogRefreshRef.current || packages.length === 0) return;
    catalogRefreshRef.current = true;
    setCatalogRefreshing(true);
    setCatalogRefreshIssue(null);
    try {
      const catalogs = await refreshAllCatalogs();
      const failures = catalogs.filter((catalog) => !!catalog.error).map((catalog) => ({ id: catalog.id, error: catalog.error! }));
      const succeeded = catalogs.filter((catalog) => catalog.online && !catalog.error).length;
      if (failures.length > 0) {
        const message = t("packages.versionsPartiallyRefreshed").replace("{ok}", String(succeeded)).replace("{failed}", String(failures.length));
        setCatalogRefreshIssue({ message, failures });
        if (succeeded > 0) toast.warning(message); else toast.error(message);
      } else if (succeeded > 0) toast.success(t("packages.versionsRefreshed"));
      else toast.info(t("packages.noRemoteVersions"));
    } catch (error) {
      const problem = normalizeError(error);
      setCatalogRefreshIssue({ message: problem.message, hint: problem.hint, failures: [] });
      toast.error(problem.message);
    } finally {
      catalogRefreshRef.current = false;
      setCatalogRefreshing(false);
    }
  };
  const reconcileInstalled = async () => {
    if (!isDesktop || reconcileRef.current || reconciling) return;
    reconcileRef.current = true;
    setReconciling(true);
    try {
      const report = await api.reconcileInstalledPackages();
      await refreshState(true);
      const count = report.imported.length + report.refreshed.length;
      if (count > 0) {
        toast.success(t("packages.reconcileDone").replace("{count}", String(count)));
      } else {
        toast.info(t("packages.reconcileNone"));
      }
    } catch (error) {
      toast.error(normalizeError(error).message);
    } finally {
      reconcileRef.current = false;
      setReconciling(false);
    }
  };
  const filtered = React.useMemo(() => {
    if (filterUnavailable) return [];
    const q = query.trim().toLowerCase();
    return groups.filter((g) => {
      if (packageFilter === "installed" && !g.versions.some((version) => version.installed)) return false;
      if (packageFilter === "running" && !packageServices(g, services).some((service) => service.state === "running")) return false;
      if (packageFilter === "updates" && !updates.has(g.id)) return false;
      return !q || g.displayName.toLowerCase().includes(q) || g.id.toLowerCase().includes(q)
        || g.description.toLowerCase().includes(q) || g.versions.some((version) => version.version.toLowerCase().includes(q));
    });
  }, [groups, query, packageFilter, services, filterUnavailable, updates]);

  const runningServices = React.useMemo(
    () => new Set(services.filter((s) => statusKnown && s.state === "running").map((s) => s.id)),
    [services, statusKnown]
  );

  /** 大类（第一行胶囊）→ 小类（选中大类后出现的第二行胶囊）。
      归属见 CATEGORY_GROUP；某个大类下只剩一个分类时不再显示小类行。 */
  const catGroups = React.useMemo(() => {
    type CatItem = { value: string; label: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> };
    const used = new Set(groups.map((g) => g.category));
    const byGroup = new Map<string, CatItem[]>();
    const push = (gid: string, item: CatItem) => {
      const arr = byGroup.get(gid) ?? [];
      arr.push(item);
      byGroup.set(gid, arr);
    };
    // 先按 schema 的固定顺序归位，保证小类行顺序稳定
    for (const c of PACKAGE_CATEGORY_ORDER) {
      if (!used.has(c)) continue;
      push(CATEGORY_GROUP[c] ?? "other", {
        value: c,
        label: t(`packages.cat.${c}` as never),
        icon: CATEGORY_ICONS[c] ?? Boxes,
      });
    }
    // 清单里新出现的未知类别 → 归入「其他」（前向兼容远程更新的清单）
    for (const c of used) {
      if (PACKAGE_CATEGORY_ORDER.includes(c as PackageCategory)) continue;
      push("other", { value: c, label: c, icon: Boxes });
    }
    return CATEGORY_GROUPS.filter((g) => byGroup.has(g.id)).map((g) => ({
      id: g.id,
      icon: g.icon,
      subs: byGroup.get(g.id) ?? [],
    }));
  }, [groups, t]);

  const catCount = (v: string) => filtered.filter((g) => g.category === v).length;
  const groupCount = (gid: string) => {
    const grp = catGroups.find((x) => x.id === gid);
    return grp ? filtered.filter((g) => grp.subs.some((s) => s.value === g.category)).length : 0;
  };

  const openBulk = (action: "start" | "stop" | "restart") => {
    if (!dataReady || bulkRef.current || uninstallRef.current) return;
    const installedIds = new Set(groups
      .filter((g) => g.isService)
      .flatMap((g) => g.versions.filter((v) => v.installed).map((v) => v.serviceId))
      .filter((id): id is string => !!id));
    const ids = action === "start"
      ? [...installedIds].filter((id) => !runningServices.has(id))
      : services.filter((s) => installedIds.has(s.id) && serviceHasProcess(s)).map((s) => s.id);
    if (ids.length === 0) {
      toast.info(t(action === "start" ? "packages.nothingToStart" : "packages.nothingToStop"));
      return;
    }
    setBulkReport(null);
    setBulkError(null);
    const targets = ids.map((id) => services.find((s) => s.id === id)).filter((s): s is ServiceStatus => !!s).map(bulkTarget);
    if (targets.length !== ids.length) { toast.error(t("bulk.selectionUnavailable")); void refreshState(); return; }
    setBulkTarget({ action, targets });
  };

  const runBulk = async () => {
    if (!bulkSelection || bulkRef.current || !dataReady) return;
    const targets = bulkReport ? bulkSelection.targets.filter((target) => bulkReport.failed.some((item) => item.serviceId === target.id)) : bulkSelection.targets;
    if (targets.length === 0) return;
    bulkRef.current = true;
    setBulkBusy(true);
    setBulkError(null);
    try {
      const result = await (
        bulkSelection.action === "start"
          ? api.bulkStart(targets)
          : bulkSelection.action === "restart"
            ? api.bulkRestart(targets)
            : api.bulkStop(targets)
      );
      setBulkReport((previous) => previous ? mergeBulkReport(previous, result) : result);
      if (result.failed.length === 0) {
        toast.success(t("bulk.done").replace("{action}", t(`bulk.${bulkSelection.action}` as never))
          .replace("{n}", String(bulkSelection.targets.length)));
        setBulkTarget(null);
      }
    } catch (error) {
      setBulkError(normalizeError(error));
    } finally {
      await refreshState();
      bulkRef.current = false;
      setBulkBusy(false);
    }
  };

  const openUninstall = (group: PackageGroup, version: string, trigger: HTMLButtonElement | null) => {
    if (actionsDisabled) return;
    uninstallOpener.current = trigger;
    setUninstallError(null);
    setUninstallPathPending(false);
    setUninstallTarget({ id: group.id, version, name: group.displayName });
  };

  const uninstall = async () => {
    if (!uninstallTarget || uninstallRef.current || (!uninstallPathPending && (!dataReady || uninstallInstalling || uninstallBlocked))) return;
    uninstallRef.current = true;
    setUninstalling(true);
    setUninstallError(null);
    try {
      if (uninstallPathPending) {
        const result = await api.pathenvReapply();
        queryClient.setQueryData(["pathenv"], result);
        toast.success(t("packages.pathCleaned"));
      } else {
        await api.uninstallPackage(`${uninstallTarget.id}@${uninstallTarget.version}`);
        toast.success(`${uninstallTarget.name} ${uninstallTarget.version} ${t("packages.uninstalled")}`);
      }
      setUninstallTarget(null);
    } catch (error) {
      const normalized = normalizeError(error);
      if (normalized.code === "UNINSTALL_PATH_SYNC_FAILED") setUninstallPathPending(true);
      setUninstallError(normalized);
    } finally {
      await refreshState(true);
      uninstallRef.current = false;
      setUninstalling(false);
    }
  };

  const readStatus = !dataReady && (
    <div role={packageQuery.error || serviceQuery.error ? "alert" : "status"} className="mb-4 flex flex-col items-start gap-3 rounded-xl border border-border bg-card p-3 text-xs leading-relaxed [overflow-wrap:anywhere] sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        {packageQuery.error && <p className="text-error">{t("packages.readFailed")}</p>}
        {serviceQuery.error && <p className="text-error">{t("packages.servicesReadFailed")}</p>}
        {!packageQuery.error && !serviceQuery.error && <p className="text-muted">{t("common.loading")}</p>}
      </div>
      {(packageQuery.error || serviceQuery.error) && (
        <Button size="sm" variant="secondary" disabled={packageQuery.isFetching || serviceQuery.isFetching || bulkBusy || uninstalling}
          onClick={() => void Promise.all([packageQuery.refetch(), serviceQuery.refetch()])}>
          {t("packages.reload")}
        </Button>
      )}
    </div>
  );

  const installedPackageCount = groups.filter((group) => group.versions.some((version) => version.installed)).length;
  const runningServiceCount = services.filter((service) => service.state === "running").length;
  const catalogValues = [...catalogById.values()];
  const remoteCatalogCount = catalogValues.filter((catalog) => catalog.online && !catalog.error).length;
  const catalogFailureCount = catalogValues.filter((catalog) => !!catalog.error).length;
  const catalogSource = catalogsLoading
    ? t("packages.overview.remoteLoading")
    : catalogFailureCount > 0
      ? remoteCatalogCount > 0
        ? t("packages.overview.remotePartial").replace("{ready}", String(remoteCatalogCount)).replace("{failed}", String(catalogFailureCount))
        : t("packages.overview.remoteFailed")
    : remoteCatalogCount > 0
      ? remoteCatalogCount === groups.length
        ? t("packages.overview.remoteReady")
        : t("packages.overview.remoteProgress").replace("{ready}", String(remoteCatalogCount)).replace("{total}", String(groups.length))
      : t("packages.overview.manifestSource");

  const empty = <div className="flex flex-col items-center gap-3 px-3 py-10 text-center text-[13px] text-muted">
    <p role="status">{filterUnavailable ? t("packages.runningUnavailable") : t(updatesLoading ? "common.loading" : packageFilter === "updates" ? "packages.noUpdates" : "packages.noMatches")}</p>
    {hasFilters && <Button variant="secondary" size="sm" onClick={resetFilters}>{t("packages.resetFilters")}</Button>}
  </div>;

  return (
    <div className="pb-8">
      <PageHeader
        title={t("packages.title")}
        subtitle={t("packages.subtitle")}
        actions={
          <>
            <Button variant="ghost" size="sm" disabled={!isDesktop || !dataReady || catalogRefreshing} onClick={() => void refreshAllVersions()} title={t("packages.refreshVersionsHint")}>
              <RefreshCw className={cn("h-3.5 w-3.5", catalogRefreshing && "animate-spin")} /> {t("packages.refreshVersions")}
            </Button>
            <Button variant="ghost" size="sm" disabled={!isDesktop || reconciling || !dataReady} onClick={() => void reconcileInstalled()} title={t("packages.reconcileInstalledHint")}>
              <ScanSearch className={cn("h-3.5 w-3.5", reconciling && "animate-spin")} /> {t("packages.reconcileInstalled")}
            </Button>
            {bulkUpdateTargets.length > 0 && <Button variant="secondary" size="sm" disabled={!dataReady || catalogsLoading || bulkUpdateQueue.length > 0} onClick={startBulkUpdates}>
              <Download className={cn("h-3.5 w-3.5", bulkUpdateQueue.length > 0 && "animate-bounce")} />
              {bulkUpdateQueue.length > 0 ? `${t("packages.updating")} ${bulkUpdateIndex + 1}/${bulkUpdateQueue.length}` : `${t("packages.installAllUpdates")} (${bulkUpdateTargets.length})`}
            </Button>}
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:min-w-[180px] sm:flex-1">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("packages.search")}
            aria-label={t("packages.search")}
            className="h-8 w-full rounded-lg border border-border bg-card pl-8 pr-3 text-[13px] outline-none transition-colors placeholder:text-faint focus:border-primary"
          />
        </div>
        <Select value={packageFilter} onValueChange={(value) => setPackageFilter(value as PackageFilter)}>
          <SelectTrigger aria-label={t("packages.filter")} className="h-8 w-full text-xs sm:w-36"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("packages.filterAll")}</SelectItem>
            <SelectItem value="installed">{t("versions.installed")}</SelectItem>
            <SelectItem value="running">{t("state.running")}</SelectItem>
            <SelectItem value="updates">{t("packages.hasNewer")}</SelectItem>
          </SelectContent>
        </Select>
        {hasFilters && <Button variant="ghost" size="sm" onClick={resetFilters}>{t("packages.resetFilters")}</Button>}
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <Button variant="outline" size="sm" disabled={actionsDisabled} onClick={() => openBulk("start")}>
            <Play className="h-3.5 w-3.5" /> {t("packages.startAll")}
          </Button>
          <Button variant="outline" size="sm" disabled={actionsDisabled} onClick={() => openBulk("stop")}>
            <Square className="h-3 w-3" /> {t("packages.stopAll")}
          </Button>
          <Button variant="outline" size="sm" disabled={actionsDisabled} onClick={() => openBulk("restart")}>
            <RotateCw className="h-3.5 w-3.5" /> {t("packages.restartAll")}
          </Button>
        </div>
      </div>

      {readStatus}

      {dataReady && <PackageOverview
        installed={installedPackageCount}
        running={runningServiceCount}
        updates={bulkUpdateTargets.length}
        available={groups.length}
        source={catalogSource}
        loading={catalogsLoading}
        remote={remoteCatalogCount > 0}
        issue={catalogFailureCount > 0}
      />}

      {packageFilter === "updates" && <p className="mb-4 text-xs leading-relaxed text-muted [overflow-wrap:anywhere]">{t("packages.updatesHint")}</p>}

      {catalogRefreshIssue && <div role="alert" className="mb-4 space-y-2 rounded-xl border border-warn/30 bg-warn-soft p-3 text-xs leading-relaxed [overflow-wrap:anywhere]">
        <p className="font-medium text-foreground">{catalogRefreshIssue.message}</p>
        {catalogRefreshIssue.hint && <p className="text-secondary">{catalogRefreshIssue.hint}</p>}
        {catalogRefreshIssue.failures.length > 0 && <>
          <p className="text-secondary">{t("packages.versionsRefreshRecovery")}</p>
          <details><summary className="cursor-pointer text-secondary">{t("packages.failedVersionSources")}</summary>
            <ul className="mt-2 max-h-52 space-y-2 overflow-y-auto pr-2">
              {catalogRefreshIssue.failures.map((failure) => <li key={failure.id}>
                <p className="font-medium">{groups.find((group) => group.id === failure.id)?.displayName ?? failure.id}</p>
                <p className="text-secondary">{failure.error}</p>
              </li>)}
            </ul>
          </details>
        </>}
      </div>}

      <InstallTasksPanel onInspect={openInstall} />

      {packageQuery.dataUpdatedAt > 0 && <Tabs value={category} onValueChange={setCategory}>
        {/* 第一行：大类（全部 + 分组）；小类在选中大类后出现在第二行 */}
        <TabsList className="max-w-full flex-wrap justify-start rounded-2xl">
          <TabsTrigger value="all">
            <LayoutGrid className="h-3.5 w-3.5" />
            {t("packages.cat.all")}
            <span className="text-[10.5px] tabular text-faint">{filterUnavailable ? "—" : filtered.length}</span>
          </TabsTrigger>
          {catGroups.map((g) => (
            <TabsTrigger key={g.id} value={g.id}>
              <g.icon className="h-3.5 w-3.5" />
              {t(`packages.group.${g.id}` as never)}
              <span className="text-[10.5px] tabular text-faint">{filterUnavailable ? "—" : groupCount(g.id)}</span>
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="all" className="mt-4">
          <PackageRows
            allIds={groups.map((group) => group.id)}
            list={filtered}
            services={services}
            runningServices={runningServices}
            catalogById={catalogById}
            onRefresh={refreshCatalogs}
            onUninstallTarget={openUninstall}
            onInstall={openInstall}
            empty={empty}
            disabled={actionsDisabled}
            statusKnown={statusKnown}
          />
        </TabsContent>

        {catGroups.map((g) => {
          const rows = filtered.filter((x) => g.subs.some((s) => s.value === x.category));
          return (
            <TabsContent key={g.id} value={g.id} className="mt-4">
              {g.subs.length > 1 ? (
                // 小类行：嵌套一层 Tabs，默认「全部」，各小类独立过滤
                <Tabs defaultValue="__all__">
                  <TabsList className="mb-3 max-w-full flex-wrap justify-start rounded-2xl">
                    <TabsTrigger value="__all__">
                      {t("packages.cat.all")}
                      <span className="text-[10.5px] tabular text-faint">{filterUnavailable ? "—" : rows.length}</span>
                    </TabsTrigger>
                    {g.subs.map((s) => (
                      <TabsTrigger key={s.value} value={s.value}>
                        <s.icon className="h-3.5 w-3.5" />
                        {s.label}
                        <span className="text-[10.5px] tabular text-faint">{filterUnavailable ? "—" : catCount(s.value)}</span>
                      </TabsTrigger>
                    ))}
                  </TabsList>
                  <TabsContent value="__all__">
                    <PackageRows
                      allIds={groups.map((group) => group.id)}
                      list={rows}
                      services={services}
                      runningServices={runningServices}
                      catalogById={catalogById}
                      onRefresh={refreshCatalogs}
                      onUninstallTarget={openUninstall}
                      onInstall={openInstall}
                      empty={empty}
                      disabled={actionsDisabled}
                      statusKnown={statusKnown}
                    />
                  </TabsContent>
                  {g.subs.map((s) => (
                    <TabsContent key={s.value} value={s.value}>
                      <PackageRows
                        allIds={groups.map((group) => group.id)}
                        list={filtered.filter((x) => x.category === s.value)}
                        services={services}
                        runningServices={runningServices}
                        catalogById={catalogById}
                        onRefresh={refreshCatalogs}
                        onUninstallTarget={openUninstall}
                        onInstall={openInstall}
                        empty={empty}
                        disabled={actionsDisabled}
                        statusKnown={statusKnown}
                      />
                    </TabsContent>
                  ))}
                </Tabs>
              ) : (
                <PackageRows
                  allIds={groups.map((group) => group.id)}
                  list={rows}
                  services={services}
                  runningServices={runningServices}
                  catalogById={catalogById}
                  onRefresh={refreshCatalogs}
                  onUninstallTarget={openUninstall}
                  onInstall={openInstall}
                  empty={empty}
                  disabled={actionsDisabled}
                  statusKnown={statusKnown}
                />
              )}
            </TabsContent>
          );
        })}
      </Tabs>}

      <ConfirmDialog
        open={!!bulkSelection}
        onOpenChange={(open) => { if (!open && !bulkRef.current) setBulkTarget(null); }}
        title={t(bulkSelection?.action === "stop" ? "packages.stopAll" : bulkSelection?.action === "restart" ? "packages.restartAll" : "packages.startAll")}
        description={t(bulkSelection?.action === "stop" ? "packages.bulkStopConfirm" : bulkSelection?.action === "restart" ? "packages.bulkRestartConfirm" : "packages.bulkStartConfirm")
          .replace("{count}", String(bulkSelection?.targets.length ?? 0))}
        confirmText={t(bulkReport?.failed.length ? "bulk.retryFailed" : bulkSelection?.action === "stop" ? "bulk.stop" : bulkSelection?.action === "restart" ? "bulk.restart" : "bulk.start")}
        danger={bulkSelection?.action === "stop"}
        loading={bulkBusy}
        confirmDisabled={!dataReady}
        onConfirm={() => void runBulk()}
      >
        {!bulkReport && <BulkTargetList targets={bulkSelection?.targets ?? []} />}
        {readStatus}
        <BulkResult report={bulkReport} error={bulkError} services={services} targets={bulkSelection?.targets} busy={bulkBusy} />
      </ConfirmDialog>

      <ConfirmDialog
        open={!!uninstallTarget}
        onOpenChange={(o) => !o && !uninstallRef.current && setUninstallTarget(null)}
        onCloseAutoFocus={(event) => {
          if (uninstallOpener.current?.isConnected) {
            event.preventDefault();
            uninstallOpener.current.focus();
          }
        }}
        title={`${t("packages.uninstall")} ${uninstallTarget?.name ?? ""} ${uninstallTarget?.version ?? ""}`}
        description={t(uninstallPathPending ? "packages.uninstalledPathPending" : "packages.uninstallConfirm")}
        confirmText={t(uninstallPathPending ? "packages.retryPathCleanup" : "packages.uninstall")}
        danger={!uninstallPathPending}
        loading={uninstalling}
        confirmDisabled={!uninstallPathPending && (!dataReady || uninstallInstalling || uninstallBlocked)}
        onConfirm={() => void uninstall()}
      >
        {uninstallInstalling && !uninstallPathPending && <p role="status" className="text-xs text-muted">{t("packages.installing")}</p>}
        {!uninstallPathPending && readStatus}
        {!uninstallPathPending && <div className="space-y-3 text-xs leading-relaxed [overflow-wrap:anywhere]" aria-busy={uninstallPreview.isFetching}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium text-secondary">{t("packages.uninstallImpact")}</p>
            <Button size="sm" variant="ghost" disabled={uninstallPreview.isFetching || uninstalling}
              onClick={() => void uninstallPreview.refetch()}>{t("packages.reload")}</Button>
          </div>
          {uninstallPreview.isFetching && <p role="status" className="text-muted">{t("packages.uninstallChecking")}</p>}
          {uninstallPreviewError && <div role="alert" className="space-y-1 text-error">
            <p>{t("packages.uninstallPreviewFailed")}</p>
            {uninstallPreviewError.message !== t("packages.uninstallPreviewFailed") && <p>{uninstallPreviewError.message}</p>}
            {uninstallPreviewError.hint && <p>{uninstallPreviewError.hint}</p>}
          </div>}
          {uninstallPreviewReady && uninstallPreview.data && <>
            <dl className="space-y-1 rounded-lg bg-fill/40 p-3">
              <dt className="text-muted">{t("packages.uninstallRuntimePath")}</dt>
              <dd className="font-mono text-foreground">{uninstallPreview.data.runtimePath}</dd>
            </dl>
            {uninstallPreview.data.service && serviceHasProcess(uninstallPreview.data.service) && <p className="text-warn">
              {t("packages.uninstallStopsService").replace("{name}", `${uninstallPreview.data.service.label} ${uninstallPreview.data.service.version ?? ""}`)}
            </p>}
            {uninstallPreview.data.blockers.length > 0 ? <div role="status" className="space-y-2">
              <p className="text-warn">{t("packages.uninstallBlocked")}</p>
              <ul className="space-y-2 rounded-lg bg-fill/40 p-3">
                {uninstallPreview.data.blockers.map((item, index) => <li key={`${item.kind}:${index}`} className="flex flex-wrap gap-x-2 gap-y-1">
                  <span className="text-muted">{t(`packages.uninstallRef.${item.kind}`)}</span>
                  <span className="min-w-0 text-foreground">{item.name}</span>
                </li>)}
              </ul>
              <p className="text-muted">{t("packages.uninstallResolve")}</p>
            </div> : <p role="status" className="text-muted">{t("packages.uninstallNoReferences")}</p>}
          </>}
        </div>}
        {uninstallError && <div role="alert" className="rounded-lg bg-error-soft p-3 text-xs text-error [overflow-wrap:anywhere]">
          <p>{uninstallError.message}</p>
          {uninstallError.hint && <p className="mt-1">{uninstallError.hint}</p>}
        </div>}
      </ConfirmDialog>

      {/* 安装走向导弹窗：阶段时间线 + 真实进度 + 完成后可直接启动 */}
      <InstallDialog
        target={installTarget}
        onOpenChange={(o) => {
          if (!o) {
            setInstallTarget(null);
            setBulkUpdateQueue([]);
            setBulkUpdateIndex(0);
          }
        }}
        onCloseAutoFocus={(event) => {
          if (installOpener.current?.isConnected) {
            event.preventDefault();
            installOpener.current.focus();
          }
        }}
        onDone={handleInstallDone}
        startableAs={
          installTarget
            ? (() => {
                const g = groups.find((x) => x.id === installTarget.id);
                const taskKey = installTarget.taskKey ?? (installTarget.version ? `${installTarget.id}@${installTarget.version}` : installTarget.id);
                const version = installTasks[taskKey]?.resolvedVersion ?? installTarget.version;
                const v = g?.versions.find((x) => sameVersion(x.version, version) && x.installed);
                return v?.serviceId ?? null;
              })()
            : null
        }
      />
    </div>
  );
}

/* ============ 服务条：一包一行，版本下拉点选安装/切换/启停 ============ */
function PackageRow({
  group,
  dragHandle,
  disabled,
  statusKnown,
  services,
  runningServices,
  catalog,
  onRefresh,
  onUninstall,
  onInstall,
}: {
  group: PackageGroup;
  dragHandle?: React.ReactNode;
  disabled: boolean;
  statusKnown: boolean;
  services: ServiceStatus[];
  runningServices: Set<string>;
  catalog?: ReturnType<typeof useVersionCatalogs>["byId"] extends Map<string, infer Catalog> ? Catalog : never;
  onRefresh: () => Promise<void> | void;
  onUninstall: (version: string, trigger: HTMLButtonElement | null) => void;
  onInstall: (target: InstallTarget, trigger: HTMLButtonElement | null) => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  // 只订阅本套件的下载进度：其它包的进度事件不会让这一行重渲染
  const task = useInstallTasks((s) => activeProgressFor(s.progress, group.id));
  const cancelInstall = useInstallTasks((s) => s.cancel);
  const installTasks = useInstallTasks((s) => s.tasks);
  // PHP 扩展面板：挂在已安装且被选为「使用中」的那个版本上
  // （扩展的开关写进该版本的 php.ini，所以必须明确是哪一个版本）
  const [extVersion, setExtVersion] = React.useState<string | null>(null);
  const [logService, setLogService] = React.useState<ServiceStatus | null>(null);
  const [diagnosticService, setDiagnosticService] = React.useState<ServiceStatus | null>(null);
  const actionRef = React.useRef(false);
  const [actionBusy, setActionBusy] = React.useState(false);
  const [updateError, setUpdateError] = React.useState<AppErrorShape | null>(null);

  const installedCount = group.versions.filter((v) => v.installed).length;
  const svc = group.isService;
  const currentServices = packageServices(group, services);
  // 该包任一版本运行中 → 行首状态灯
  const anyRunning = group.versions.some((v) => (v.serviceId ? runningServices.has(v.serviceId) : false));
  /** 扩展面板作用的版本：优先「使用中」，其次任一已装版本 */
  const phpActiveVersion = React.useMemo(() => {
    const active = group.versions.find((v) => v.installed && v.active);
    const fallback = group.versions.find((v) => v.installed);
    return active?.version ?? fallback?.version ?? null;
  }, [group.versions]);

  const items = React.useMemo(() => packageVersionItems(group, catalog).map((item) => {
    const version = group.versions.find((version) => sameVersion(version.version, item.version));
    const service = version?.installed ? services.find((service) => service.id === version.serviceId
      && sameVersion(service.version, version.version)) : undefined;
    return {
      ...item,
      installing: Object.values(installTasks).some((task) => task.status === "running"
        && task.id === group.id && (!task.version || sameVersion(task.version, item.version))),
      running: service?.state === "running",
      canStop: !!service && serviceHasProcess(service),
      transitioning: !!version?.installed && services.some((service) => service.id === version.serviceId
        && ["starting", "stopping"].includes(service.state)),
    };
  }), [group, catalog, services, installTasks]);
  const update = packageUpdate(items);
  const installedVersions = React.useMemo(
    () => items.filter((item) => item.installed).map((item) => item.version),
    [items]
  );
  const latestStable = items.find((item) => !item.prerelease && !item.incompatible);
  const showLatestSummary = !!latestStable && (catalog?.online || !!catalog?.cachedAt || installedVersions.length > 0);
  const latestSource = latestStable?.remote
    ? t(catalog?.online && !catalog.error ? "versions.fromRemote" : "versions.fromCache")
    : t(latestStable?.installed ? "versions.installed" : "versions.fromManifest");
  const packageInstalling = Object.values(installTasks).some((task) => task.id === group.id && task.status === "running");

  const pct = task && task.total > 0 ? Math.min(100, (task.received / task.total) * 100) : 0;
  const downloading = task?.state === "downloading";
  const activeInstallTask = task?.requestId ? Object.values(installTasks).find((item) => item.status === "running" && item.requestId === task.requestId) : undefined;
  const cancelling = !!activeInstallTask?.cancelRequested;
  const stageLabel = task?.state === "extracting" ? t("install.stage.extract")
    : task?.state === "waiting" ? t("install.stage.waiting")
    : task?.state === "configuring" ? t("install.stage.config")
    : task?.state === "downloaded" || task?.state === "verifying" ? t("install.stage.verify")
    : t("install.stage.download");
  const activeVersion = task ? task.taskId.slice(group.id.length + 1) : null;

  const clickVersion = async (item: VersionItem, action: VersionAction, trigger: HTMLButtonElement | null) => {
    if (disabled || item.installing || actionRef.current) return;
    actionRef.current = true;
    setActionBusy(true);
    const { version } = item;
    try {
      // 首次执行和失败重试都读取最新状态，但始终保持原来的动作和版本。
      // 安装或切换纯运行时（Node/PHP/Composer 等）不依赖服务状态；
      // 服务状态接口短暂失败时仍应允许用户安装和设置默认版本。
      const [packages, services] = await Promise.all([
        queryClient.fetchQuery({ queryKey: ["packages"], queryFn: api.listPackages, staleTime: 0, retry: false, networkMode: "always" }),
        group.isService && action !== "install"
          ? queryClient.fetchQuery({ queryKey: ["services"], queryFn: api.listServiceStatus, staleTime: 0, retry: false, networkMode: "always" })
          : Promise.resolve<ServiceStatus[]>([]),
      ]);
      if (Object.values(useInstallTasks.getState().tasks).some((task) => task.status === "running"
        && task.id === group.id && (action === "install" || !task.version || sameVersion(task.version, version)))) {
        throw { code: "PACKAGE_BUSY", message: t("packages.installing") };
      }
      const targets = packages.filter((pkg) => pkg.id === group.id && sameVersion(pkg.version, version));
      const target = targets.find((pkg) => pkg.install) ?? targets.find((pkg) => sameVersion(pkg.version, version)) ?? targets[0];
      if (action === "install") {
        if (target?.install) throw { code: "VERSION_STATE_CHANGED", message: t("versions.alreadyInstalled") };
        if (item.incompatible || (target && !isPlatformCompatible(target.os, target.arch))) {
          throw { code: "PLATFORM_UNSUPPORTED", message: t("versions.incompatible") };
        }
        // 安装走向导弹窗（阶段时间线 + 实时进度 + 完成后可直接启动）
        onInstall({
          id: group.id,
          displayName: group.displayName,
          version,
          sizeBytes: target?.sizeBytes ?? item.sizeBytes,
          reinstall: false,
        }, trigger);
        return;
      }
      if (!target?.install) throw { code: "NOT_INSTALLED", message: t("versions.noLongerInstalled") };
      const sid = serviceIdOf(target);
      const current = services.find((service) => service.id === sid);
      if (action === "active") {
        // 选择默认版本不触发多实例服务启停；单实例切换仍要求先停止。
        if (current && target.run?.singleInstance !== false && !sameVersion(current.version, version) && serviceHasProcess(current)) {
          throw { code: "SERVICE_BUSY", message: `${group.displayName} ${t("packages.switchRunning")}` };
        }
        // 即使默认选择已保存，仍需重试 PATH 同步失败的后续步骤。
        await api.setActiveVersion(group.id, version);
        toast.success(`${group.displayName} ${t(group.multiInstance || !group.isService ? "versions.defaultSaved" : "packages.switchedTo")} ${version}`);
        return;
      }
      if (!sid || !current) throw { code: "UNKNOWN_SERVICE", message: t("svc.notFound") };
      if (!sameVersion(current.version, version)) throw { code: "SERVICE_TARGET_CHANGED", message: t("versions.serviceChanged") };
      if (current.state === "starting" || current.state === "stopping") {
        throw { code: "SERVICE_BUSY", message: t(current.state === "starting" ? "state.starting" : "state.stopping") };
      }
      if (current.state === "unknown") throw { code: "SERVICE_STATE_UNKNOWN", message: t("packages.statusUnknown") };
      if (action === "stop") {
        if (serviceHasProcess(current)) await api.stopService(sid, current.version);
        toast.success(`${group.displayName} ${version} ${t("common.stopped")}`);
      } else {
        if (current.state !== "running") {
          if (serviceHasProcess(current)) throw { code: "SERVICE_BUSY", message: t("svc.processStillRunning") };
          if (current.missingRequires.length) throw { code: "MISSING_DEPENDENCIES", message: t("svc.needDepsHint") };
          toast.info(`${t("packages.starting")} ${group.displayName} ${version}`);
          await api.startService(sid, current.version);
        }
        toast.success(`${group.displayName} ${version} ${t("common.running")}`);
      }
    } finally {
      // PATH 同步失败时版本选择可能已保存，必须重新读取实际结果。
      try {
        await Promise.all(["packages", "services", "stacks", "pathenv", "databases", "db-users"].map(
          (key) => queryClient.invalidateQueries({ queryKey: [key] })
        ));
      } finally {
        actionRef.current = false;
        setActionBusy(false);
      }
    }
  };

  const installUpdate = async (trigger: HTMLButtonElement) => {
    if (!update || disabled || actionRef.current || packageInstalling) return;
    setUpdateError(null);
    try {
      await clickVersion(update, "install", trigger);
    } catch (error) {
      const problem = normalizeError(error);
      setUpdateError(problem);
      // 状态重读可能使该行退出“可更新”筛选，仍需给出失败反馈。
      toast.error(problem.message);
    }
  };

  const openInstallFolder = async (item: VersionItem) => {
    if (!item.installPath) return;
    try {
      await api.openInFolder(item.installPath);
    } catch (error) {
      toast.error(normalizeError(error).message);
    }
  };

  // 筛选立即卸载旧行，不能让退出动画保留过期的服务和安装操作。
  return (
    <div>
      <Card className="flex flex-col gap-2.5 p-3.5 transition-colors hover:border-border-strong lg:flex-row lg:items-center">
        {/* 左：图标 + 名称/描述 */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {dragHandle}
          <div className="relative shrink-0">
            <div
              className={cn(
                "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                installedCount > 0 ? "border-primary/30 bg-primary-soft" : "border-border bg-card-2/60"
              )}
            >
              <ServiceIcon
                id={group.id}
                className={cn("h-[18px] w-[18px]", installedCount > 0 ? "" : "opacity-55")}
              />
            </div>
            {anyRunning && (
              <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-running" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="break-words text-[13.5px] font-medium [overflow-wrap:anywhere]">{group.displayName}</span>
              {update && (
                <span
                  className="rounded-full border border-info/40 px-1.5 py-px text-[9px] text-info"
                  title={t("packages.hasNewer")}
                >
                  {t("packages.hasNewer")}
                </span>
              )}
              {installedCount > 0 && (
                <Badge variant="outline" className="shrink-0 text-[10px]">
                  {installedCount} {t("packages.installedCount")}
                </Badge>
              )}
            </div>
            <p className="mt-1 break-words text-[11.5px] leading-relaxed text-faint [overflow-wrap:anywhere]">
              {group.description}
            </p>
            {showLatestSummary && (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] leading-relaxed text-muted" aria-label={`${group.displayName} ${t("versions.installed")} / ${t("versions.latest")}`}>
                <span className="inline-flex min-w-0 items-center gap-1">
                  <span className="text-faint">{t("versions.installed")}:</span>
                  <span className="max-w-full break-all font-mono text-secondary">
                    {installedVersions.length > 0 ? installedVersions.join(" · ") : "—"}
                  </span>
                </span>
                {latestStable && (
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <span className="text-faint">{t("versions.latest")}:</span>
                    <span className={cn("break-all font-mono", update ? "text-info" : "text-secondary")}>
                      {latestStable.version}
                    </span>
                    <span className="max-w-full truncate rounded-full border border-border px-1 py-px text-[9px] text-faint" title={latestSource}>{latestSource}</span>
                  </span>
                )}
              </div>
            )}
            {["node", "npm", "pnpm"].includes(group.id) && <Button size="sm" variant="ghost" className="mt-1 px-0 text-primary" asChild>
              <Link to="/environment">{t("tools.nodeVersionTitle")}</Link>
            </Button>}
            {update && <div className="mt-2 space-y-1.5">
              <Button type="button" size="sm" variant="secondary"
                className="h-auto min-h-8 max-w-full py-1.5 text-left text-xs whitespace-normal [overflow-wrap:anywhere]"
                disabled={disabled || actionBusy || packageInstalling}
                aria-label={`${group.displayName} · ${t("packages.installUpdate")} ${update.version}`}
                onClick={(event) => void installUpdate(event.currentTarget)}>
                {actionBusy ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <Download className="h-3.5 w-3.5 shrink-0" />}
                <span className="min-w-0">{t("packages.installUpdate")} <span className="font-mono">{update.version}</span></span>
              </Button>
              <p className="text-[11px] leading-relaxed text-muted [overflow-wrap:anywhere]">{t("packages.installUpdateHint")}</p>
              {update.remote && (!catalog?.online || catalog.error) && <p className="text-[11px] text-warn">{t("packages.updateFromCache")}</p>}
            </div>}
            {updateError && <div role="alert" className="mt-2 text-xs text-error [overflow-wrap:anywhere]">
              <p>{updateError.message}</p>
              {updateError.hint && <p className="mt-1">{updateError.hint}</p>}
            </div>}
            {svc && installedCount > 0 ? (
              <div className="mt-2 space-y-1 text-[11px]">
                {!statusKnown || currentServices.length === 0 ? <p className="text-muted">{t("packages.statusUnknown")}</p>
                  : currentServices.map((service) => <div key={service.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className={cn(service.state === "error" ? "text-error" : service.state === "running" ? "text-running" : "text-muted")}>{t(`state.${service.state}`)}</span>
                    {service.version && <span className="break-all font-mono text-secondary">{service.version}</span>}
                    {service.port != null && <span className="font-mono text-muted">:{service.port}</span>}
                    {service.pids.length > 0 && serviceHasProcess(service) && <span className="break-all font-mono text-faint">PID {service.pids.join(", ")}</span>}
                    <button type="button" onClick={() => setLogService(service)} aria-label={t("packages.viewLogs").replace("{name}", service.label)}
                      className="rounded px-1 py-1 text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">{t("logs.title")}</button>
                    <button type="button" aria-label={t("svc.diag.title").replace("{name}", `${service.label}${service.version ? ` ${service.version}` : ""}`)}
                      className="inline-flex min-h-8 items-center gap-1 rounded px-1 py-1 text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                      onClick={() => setDiagnosticService(service)}><Stethoscope className="h-3 w-3 shrink-0" />{t("svc.diagnose")}</button>
                    <ServiceConfigButton service={service} disabled={disabled || actionBusy} />
                    <ServiceDataDirButton service={service} disabled={disabled || actionBusy} />
                    <ServiceAutoStartButton service={service} disabled={disabled || actionBusy} />
                    <ServiceWebButton service={service} disabled={disabled} />
                    <SftpgoConfigButton service={service} disabled={disabled} />
                    {service.lastError && service.state === "error" && <div role="alert" className="w-full break-words text-error [overflow-wrap:anywhere]">
                      <p>{service.lastError.message}</p>
                      {service.lastError.hint && <p className="mt-1 text-error/80">{service.lastError.hint}</p>}
                    </div>}
                  </div>)}
              </div>
            ) : group.defaultPort != null ? <p className="mt-1 text-[11px] text-muted">{t("packages.defaultPort")} :{group.defaultPort}</p> : null}
          </div>
        </div>

        {/* PHP：扩展面板入口。放在版本下拉左边，和「选版本」是同一类操作 */}
        {group.id === "php" && phpActiveVersion && (
          <PhpExtBadge version={phpActiveVersion} onOpen={() => { if (!disabled) setExtVersion(phpActiveVersion); }} />
        )}

        {group.homepage && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="shrink-0 text-muted hover:text-foreground"
            title={t("packages.openHomepage")}
            aria-label={`${t("packages.openHomepage")} · ${group.displayName}`}
            disabled={disabled}
            onClick={() => {
              void api.openInBrowser(group.homepage!).catch((error) => toast.error(normalizeError(error).message));
            }}
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </Button>
        )}

        {/* 右：版本下拉（清单内置 + 远程枚举的完整版本历史） */}
        <VersionPicker
          group={{ id: group.id, displayName: group.displayName, multiInstance: group.multiInstance, isService: svc }}
          items={items}
          disabled={disabled || actionBusy}
          statusKnown={statusKnown}
          catalog={
            catalog
              ? {
                  online: catalog.online,
                  cachedAt: catalog.cachedAt,
                  error: catalog.error,
                  loading: catalog.loading,
                }
              : undefined
          }
          onRefresh={onRefresh}
          onPick={clickVersion}
          onOpenFolder={openInstallFolder}
          onUninstall={onUninstall}
        />

        {/* 下载进度（仅一条激活） */}
        {task && (
          <div className="flex w-full items-center gap-3 rounded-xl border border-info/25 bg-info-soft p-2 lg:w-72">
            <RingProgress value={pct} size={38} strokeWidth={4} indeterminate={!downloading || task.total === 0}>
              <span className="text-[9px] font-semibold tabular text-info">{downloading && task.total > 0 ? `${pct.toFixed(0)}%` : "…"}</span>
            </RingProgress>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-[10px]">
              <span className="truncate font-mono text-info">
                {activeVersion} · {cancelling ? t("install.cancelling") : stageLabel}
              </span>
              <span className="tabular text-faint">
                {downloading ? `${fmtBytes(task.received)}${task.total > 0 ? ` / ${fmtBytes(task.total)}` : ""} · ${fmtSpeed(task.speedBps)}` : t("install.keepOpen")}
              </span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-[10px] text-faint"
              onClick={() => { if (activeInstallTask) void cancelInstall(activeInstallTask.key); }}
              disabled={!activeInstallTask || cancelling || task.state === "configuring"}
            >
              {t("common.cancel")}
            </Button>
          </div>
        )}

        {!svc && group.id !== "composer" && (
          <span className="hidden text-[10px] text-faint xl:inline">{t("packages.runtimeNote")}</span>
        )}
      </Card>

      {group.id === "php" && (
        <PhpExtensionsDialog
          version={extVersion}
          open={extVersion != null}
          onOpenChange={(v) => !v && setExtVersion(null)}
        />
      )}
      <Dialog open={!!logService} onOpenChange={(open) => { if (!open) setLogService(null); }}><DialogContent className="max-h-[90dvh] max-w-5xl overflow-y-auto"><DialogHeader><DialogTitle>{logService?.label} {logService?.version} · {t("logs.title")}</DialogTitle></DialogHeader>{logService && <LogPane key={logService.id} serviceId={logService.id} height={420} />}</DialogContent></Dialog>
      {diagnosticService && <ServiceDiagnostics service={diagnosticService} open onOpenChange={(open) => { if (!open) setDiagnosticService(null); }} />}
    </div>
  );
}

function PackageOverview({
  installed,
  running,
  updates,
  available,
  source,
  loading,
  remote,
  issue,
}: {
  installed: number;
  running: number;
  updates: number;
  available: number;
  source: string;
  loading: boolean;
  remote: boolean;
  issue: boolean;
}) {
  const t = useT();
  const metrics = [
    { label: t("packages.overview.installed"), value: installed, icon: Boxes, tone: "text-primary" },
    { label: t("packages.overview.running"), value: running, icon: Play, tone: "text-running" },
    { label: t("packages.overview.updates"), value: updates, icon: Download, tone: updates > 0 ? "text-info" : "text-muted" },
    { label: t("packages.overview.available"), value: available, icon: Server, tone: "text-secondary" },
  ] as const;
  return (
    <section className="mb-4 min-w-0 rounded-2xl border border-border bg-card p-2" aria-label={t("packages.title")}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {metrics.map(({ label, value, icon: Icon, tone }) => (
          <div key={label} className="min-w-0 rounded-xl bg-fill/55 px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[10.5px] text-muted">
              <Icon className={cn("h-3.5 w-3.5 shrink-0", tone)} strokeWidth={1.9} />
              <span className="truncate">{label}</span>
            </div>
            <p className="mt-1 tabular text-lg font-semibold tracking-tight">{value}</p>
          </div>
        ))}
      </div>
      <div className={cn("mt-2 flex min-w-0 items-center gap-2 border-t border-dashed border-separator px-2 pt-2 text-[10.5px]", issue ? "text-warn" : "text-faint")} role="status" aria-live="polite" title={source}>
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", loading ? "animate-pulse bg-info" : issue ? "bg-warn" : remote ? "bg-running" : "bg-faint/60")} />
        <span className="min-w-0 truncate">{source}</span>
      </div>
    </section>
  );
}

/** 包组列表（大类/小类/全部 共用的渲染块） */
function PackageRows({
  list,
  allIds,
  disabled,
  statusKnown,
  services,
  runningServices,
  catalogById,
  onRefresh,
  onUninstallTarget,
  onInstall,
  empty,
}: {
  list: PackageGroup[];
  allIds: string[];
  disabled: boolean;
  statusKnown: boolean;
  services: ServiceStatus[];
  runningServices: Set<string>;
  catalogById: ReturnType<typeof useVersionCatalogs>["byId"];
  onRefresh: (id: string) => Promise<void>;
  onUninstallTarget: (g: PackageGroup, version: string, trigger: HTMLButtonElement | null) => void;
  onInstall: (target: InstallTarget, trigger: HTMLButtonElement | null) => void;
  empty: React.ReactNode;
}) {
  return (
    <>
      <SortableCollection items={list} allIds={allIds} scope="packages" label={(g) => g.displayName} disabled={disabled} className="flex flex-col gap-2.5">
        {(g, handle) => (
          <PackageRow
            key={g.id}
            dragHandle={handle}
            group={g}
            disabled={disabled}
            statusKnown={statusKnown}
            services={services}
            runningServices={runningServices}
            catalog={catalogById.get(g.id)}
            onRefresh={() => onRefresh(g.id)}
            onUninstall={(v, trigger) => onUninstallTarget(g, v, trigger)}
            onInstall={onInstall}
          />
        )}
      </SortableCollection>
      {list.length === 0 && empty}
    </>
  );
}
