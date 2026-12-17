"use client";

import * as React from "react";
import { useNavigate } from "react-router-dom";
import { version as bundledAppVersion } from "../../../package.json";
import {
  ChevronDown,
  RefreshCw,
  Github,
  Plus,
  Rocket,
  Square,
  RotateCw,
  Star,
  Database,
  Globe2,
  Settings,
  Boxes,
  ScrollText,
  Stethoscope,
  FileCog,
  Layers,
  FolderOpen,
  Info,
  LogOut,
  EyeOff,
  ExternalLink,
} from "lucide-react";
import { useUI, useT } from "@/lib/store";
import { useServices, useStacks, useSites, useSettings, serviceHasProcess, toastError, useQuickServiceActions } from "@/lib/hooks";
import * as api from "@/lib/api";
import { isDesktop, listen, normalizeError, type AppErrorShape } from "@/lib/backend";
import { cn, bulkTarget, mergeBulkReport, formatAppVersion } from "@/lib/utils";
import { ConfirmDialog } from "@/components/shared/misc";
import { BulkResult, BulkTargetList } from "@/components/shared/bulk-actions";
import type { BulkReport, BulkTarget } from "@nsb/schema";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useDesktopWindow } from "./titlebar";

const REPO_URL = "https://github.com/nsmao-com/nice_env";
const RELEASES_URL = `${REPO_URL}/releases`;
const UpdateDialog = React.lazy(() => import("@/components/shared/update-dialog").then((m) => ({ default: m.UpdateDialog })));

export function AppLogo({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "relative flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-primary text-primary-fg shadow-sm",
        className
      )}
    >
      <svg
        viewBox="0 0 24 24"
        className="h-4 w-4 text-primary-fg"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 7l8-4 8 4-8 4z" />
        <path d="M4 12l8 4 8-4" />
        <path d="M4 17l8 4 8-4" />
      </svg>
    </div>
  );
}

export function AppMenu({ collapsed }: { collapsed: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const setWizardOpen = useUI((s) => s.setWizardOpen);
  const setOnboardingOpen = useUI((s) => s.setOnboardingOpen);
  const serviceQuery = useServices();
  const stackQuery = useStacks();
  const sitesQuery = useSites();
  const settingsQuery = useSettings();
  const services = serviceQuery.data;
  const stacks = stackQuery.data;
  const sites = sitesQuery.data;
  const quickStackId = useUI((s) => s.quickStackId);
  const selectedStack = stacks.find((stack) => stack.id === quickStackId) ?? stacks[0];
  const servicesReady = serviceQuery.dataUpdatedAt > 0 && !serviceQuery.error;
  const startReady = servicesReady && stackQuery.dataUpdatedAt > 0 && !stackQuery.error;
  const quick = useQuickServiceActions(services, stacks);
  const { isMac, minimize, close } = useDesktopWindow();
  const [aboutOpen, setAboutOpen] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [version, setVersion] = React.useState(bundledAppVersion);
  const [updateOpen, setUpdateOpen] = React.useState(false);
  const [updateLoaded, setUpdateLoaded] = React.useState(false);
  React.useEffect(() => { if (updateOpen) setUpdateLoaded(true); }, [updateOpen]);
  const [confirm, setConfirm] = React.useState<null | "stopAll" | "restartAll" | "quit">(null);
  const [busy, setBusy] = React.useState(false);
  const [restartBusy, setRestartBusy] = React.useState(false);
  const [restartTargets, setRestartTargets] = React.useState<BulkTarget[]>([]);
  const [restartReport, setRestartReport] = React.useState<BulkReport | null>(null);
  const [restartError, setRestartError] = React.useState<AppErrorShape | null>(null);
  const restartBusyRef = React.useRef(false);
  const quitBusy = React.useRef(false);
  const [quitError, setQuitError] = React.useState<string | null>(null);
  const quitErrorRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { if (quitError) quitErrorRef.current?.focus(); }, [quitError]);

  React.useEffect(() => {
    api.getAppVersion().then(setVersion).catch(() => undefined);
  }, []);

  /* 托盘「检查更新…」「关于」→ Rust 发事件，这里打开对应弹窗 */
  React.useEffect(() => {
    const uns: (() => void)[] = [];
    listen("tray://check-update", () => setUpdateOpen(true)).then((u) => uns.push(u));
    listen("tray://about", () => setAboutOpen(true)).then((u) => uns.push(u));
    return () => uns.forEach((u) => u());
  }, []);

  const run = (fn: () => unknown | Promise<unknown>) => {
    Promise.resolve(fn()).catch((e) => toastError(e));
  };

  const startStack = async () => {
    if (!startReady || busy || quick.busy) return;
    await quick.start(selectedStack);
  };

  /** 真正执行「全部停止」，确认弹窗点确认后调用 */
  const doStopAll = async () => {
    if (busy) return;
    const report = await quick.stop(quick.stopReport?.failed.map((failure) => failure.serviceId));
    if (report && report.failed.length === 0) setConfirm(null);
  };

  const runningTargets = React.useMemo(
    () => services
      .filter((service) => serviceHasProcess(service) && !["unknown", "starting", "stopping"].includes(service.state))
      .map(bulkTarget),
    [services]
  );
  const favoriteIds = settingsQuery.data?.favoriteSites ?? [];
  const favoriteSites = React.useMemo(() => {
    const order = new Map(favoriteIds.map((id, index) => [id, index]));
    return sites
      .filter((site) => order.has(site.id))
      .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  }, [sites, favoriteIds]);

  const prepareRestartAll = () => {
    if (!servicesReady || restartBusyRef.current || quick.busy || runningTargets.length === 0) return;
    setRestartTargets(runningTargets);
    setRestartReport(null);
    setRestartError(null);
    setConfirm("restartAll");
  };

  const restartAll = async () => {
    if (restartBusyRef.current || restartTargets.length === 0) return;
    restartBusyRef.current = true;
    setRestartBusy(true);
    setRestartError(null);
    try {
      const retryTargets = restartReport?.failed.length
        ? restartTargets.filter((target) => restartReport.failed.some((failure) => failure.serviceId === target.id))
        : restartTargets;
      const report = await api.bulkRestart(retryTargets);
      setRestartReport((previous) => previous && retryTargets.length < restartTargets.length ? mergeBulkReport(previous, report) : report);
      if (report.failed.length === 0) {
        setConfirm(null);
      }
      await Promise.all([serviceQuery.refetch(), stackQuery.refetch()]);
    } catch (error) {
      setRestartError(normalizeError(error));
    } finally {
      restartBusyRef.current = false;
      setRestartBusy(false);
    }
  };

  const checkUpdate = async () => {
    // 统一走更新弹窗（含在线下载与安装），不再只弹一个 toast
    setChecking(true);
    setUpdateOpen(true);
  };

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              "nsb-no-drag group relative z-10 flex min-w-0 items-center gap-2 rounded-lg px-1 py-1 text-left outline-none",
              "hover:bg-fill focus-visible:ring-2 focus-visible:ring-primary/30",
              collapsed && "justify-center px-0"
            )}
            aria-label={t("appmenu.label")}
          >
            <AppLogo />
            {!collapsed && (
              <>
                <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold tracking-tight">
                  NiceEnv
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-faint transition-transform group-data-[state=open]:rotate-180" />
              </>
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          collisionPadding={8}
          className="w-56 [&_[role=menuitem]]:py-1 [&_[role=separator]]:my-1"
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <DropdownMenuLabel>
            NiceEnv <span className="font-mono text-faint">{formatAppVersion(version)}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={checking} onSelect={() => run(checkUpdate)}>
            <RefreshCw className={cn(checking && "animate-spin")} />
            {checking ? t("settings.checking") : t("appmenu.checkUpdate")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => run(() => api.openInBrowser(REPO_URL))}>
            <Github /> {t("appmenu.repo")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => run(() => api.openInBrowser(RELEASES_URL))}>
            <ExternalLink /> {t("appmenu.releases")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setWizardOpen(true)}>
            <Plus /> {t("appmenu.newSite")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setOnboardingOpen(true)}><Rocket />{t("ob.open")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate("/sites")}>
            <Globe2 /> {t("appmenu.sites")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate("/stacks")}>
            <Layers /> {t("appmenu.stacks")}
          </DropdownMenuItem>
          {favoriteSites.length > 0 && <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel><span className="flex items-center gap-1.5"><Star className="h-3.5 w-3.5 text-amber-500" />{t("appmenu.favoriteSites")}</span></DropdownMenuLabel>
            {favoriteSites.slice(0, 6).map((site) => (
              <DropdownMenuItem key={site.id} onSelect={() => run(() => api.openSite(site.id))}>
                <Star className="text-amber-500" fill="currentColor" />
                <span className="min-w-0 flex-1 truncate">{site.name}</span>
                <span className="max-w-24 truncate text-[10px] text-faint">{site.domains[0] ?? ""}</span>
              </DropdownMenuItem>
            ))}
          </>}
          <DropdownMenuItem disabled={busy || quick.busy || !startReady} onSelect={() => run(startStack)}>
            <Rocket /><span className="min-w-0 [overflow-wrap:anywhere]">{selectedStack ? `${t("dash.startStack")}「${selectedStack.name}」` : t("appmenu.startStack")}</span>
          </DropdownMenuItem>
          <DropdownMenuItem disabled={busy || quick.busy || !servicesReady || runningTargets.length === 0 || restartBusy} onSelect={prepareRestartAll}>
            <RotateCw /> {t("appmenu.restartAll")}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={busy || quick.busy || !servicesReady || !quick.hasStopTargets} onSelect={async () => { if (await quick.prepareStop()) setConfirm("stopAll"); }}>
            <Square /> {t("appmenu.stopAll")}
          </DropdownMenuItem>
          {(serviceQuery.error || stackQuery.error) && <>
            <DropdownMenuLabel role="status" className="text-error [overflow-wrap:anywhere]">{t("stack.readFailed")}</DropdownMenuLabel>
            <DropdownMenuItem disabled={serviceQuery.isFetching || stackQuery.isFetching} onSelect={() => { void Promise.all([serviceQuery.refetch(), stackQuery.refetch()]); }}>
              <RefreshCw />{t("packages.reload")}
            </DropdownMenuItem>
          </>}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => navigate("/packages")}>
            <Boxes /> {t("appmenu.packages")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate("/configuration")}>
            <FileCog /> {t("appmenu.configuration")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate("/logs")}>
            <ScrollText /> {t("appmenu.logs")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate("/diagnostics")}>
            <Stethoscope /> {t("appmenu.diagnostics")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => navigate("/settings")}>
            <Settings /> {t("appmenu.settings")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate("/databases")}>
            <Database /> {t("appmenu.databaseTools")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() =>
              run(async () => {
                const dir = await api.getDataDir();
                await api.openInFolder(dir || ".");
              })
            }
          >
            <FolderOpen /> {t("appmenu.dataDir")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setAboutOpen(true)}>
            <Info /> {t("appmenu.about")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {!isMac && (
            <DropdownMenuItem onSelect={() => minimize()}>
              <EyeOff /> {t("titlebar.min")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => close()}>
            <EyeOff /> {t("appmenu.hide")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="text-error focus:text-error"
            disabled={busy || quick.busy}
            onSelect={() => {
              // 退出会停掉所有服务：先确认，避免误点导致站点全下线
              if (isDesktop) { setQuitError(null); setConfirm("quit"); }
              else close();
            }}
          >
            <LogOut /> {t("appmenu.quit")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <React.Suspense fallback={null}>{(updateOpen || updateLoaded) && <UpdateDialog open={updateOpen} onOpenChange={(open) => { setUpdateOpen(open); if (!open) setChecking(false); }} />}</React.Suspense>

      <ConfirmDialog
        open={confirm === "restartAll"}
        onOpenChange={(o) => { if (!o && !restartBusy) setConfirm(null); }}
        title={t("appmenu.restartAll")}
        description={t(restartReport?.failed.length ? "appmenu.restartRetryDesc" : "appmenu.restartAllDesc").replace("{count}", String(restartReport?.failed.length ?? restartTargets.length))}
        confirmText={t(restartReport?.failed.length ? "bulk.retryFailed" : "appmenu.restartAll")}
        loading={restartBusy}
        onConfirm={restartAll}
      >
        {!restartReport && <BulkTargetList targets={restartTargets} />}
        <BulkResult report={restartReport} error={restartError} services={services} targets={restartTargets} busy={restartBusy} />
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm === "stopAll"}
        onOpenChange={(o) => { if (!o && !quick.busy) setConfirm(null); }}
        title={t("confirm.stopAll")}
        description={quick.stopDescription}
        confirmText={t(quick.stopReport?.failed.length ? "bulk.retryFailed" : "dash.stopAll")}
        danger
        loading={quick.busy}
        onConfirm={doStopAll}
      >
        {!quick.stopReport && <BulkTargetList targets={quick.stopTargets} />}
        <BulkResult report={quick.stopReport} error={quick.stopError} services={services} targets={quick.stopTargets} busy={quick.busy} />
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm === "quit"}
        onOpenChange={(o) => !busy && !o && setConfirm(null)}
        title={t("confirm.quit")}
        description={t("confirm.quitDesc")}
        confirmText={t("appmenu.quit")}
        danger
        loading={busy}
        onConfirm={async () => {
          if (quitBusy.current) return;
          quitBusy.current = true;
          setQuitError(null);
          setBusy(true);
          try {
            await api.quitApp();
            setConfirm(null);
          } catch (e) {
            const error = normalizeError(e);
            setQuitError([error.message, error.hint].filter(Boolean).join("\n"));
          } finally {
            quitBusy.current = false;
            setBusy(false);
          }
        }}
      >
        {busy && <p role="status" className="text-xs leading-relaxed text-muted">{t("confirm.quittingHint")}</p>}
        {quitError && <div ref={quitErrorRef} tabIndex={-1} role="alert" className="rounded-lg border border-error/30 bg-error-soft p-3 text-xs text-error whitespace-pre-wrap [overflow-wrap:anywhere]">{quitError}</div>}
      </ConfirmDialog>

      <Dialog open={aboutOpen} onOpenChange={setAboutOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <div className="mb-2">
              <AppLogo className="h-9 w-9 rounded-xl" />
            </div>
            <DialogTitle>NiceEnv</DialogTitle>
            <DialogDescription>{t("about.desc")}</DialogDescription>
          </DialogHeader>
          <p className="text-[13px] text-secondary">
            {t("settings.currentVersion")}{" "}
            <code className="rounded bg-card-2 px-1.5 py-0.5 font-mono text-[12px]">{formatAppVersion(version)}</code>
          </p>
          <DialogFooter>
            <Button variant="secondary" onClick={() => api.openInBrowser(REPO_URL).catch(toastError)}>
              <Github className="h-3.5 w-3.5" /> GitHub
            </Button>
            <Button onClick={() => setAboutOpen(false)}>{t("common.close")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
