"use client";

import * as React from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, RefreshCw, Loader2, Bot } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useUI } from "@/lib/store";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { DesktopWindowProvider, useDesktopWindow, WindowControls } from "./titlebar";
import { toastError, useInvalidate, useSettings } from "@/lib/hooks";
import { toast } from "sonner";
import { useT } from "@/lib/store";
import { desktopRuntime, isDesktop, listen } from "@/lib/backend";
import { cn } from "@/lib/utils";
import * as api from "@/lib/api";
import { Button } from "@/components/ui/button";

const CommandPalette = React.lazy(() => import("./command-palette").then((m) => ({ default: m.CommandPalette })));
const SiteWizard = React.lazy(() => import("@/components/sites/site-wizard").then((m) => ({ default: m.SiteWizard })));
const Onboarding = React.lazy(() => import("@/components/sites/onboarding").then((m) => ({ default: m.Onboarding })));
const UpdateDialog = React.lazy(() => import("@/components/shared/update-dialog").then((m) => ({ default: m.UpdateDialog })));
const AssistantPanel = React.lazy(() => import("@/components/shared/assistant-panel").then((m) => ({ default: m.AssistantPanel })));

function ShellFrame({ children }: { children: React.ReactNode }) {
  const [assistantOpen, setAssistantOpen] = React.useState(false);
  const [assistantLoaded, setAssistantLoaded] = React.useState(false);
  const english = useUI((s) => s.lang) === "en";
  const navigate = useNavigate();
  const wizardOpen = useUI((s) => s.wizardOpen);
  const [wizardLoaded, setWizardLoaded] = React.useState(false);
  React.useEffect(() => { if (wizardOpen) setWizardLoaded(true); }, [wizardOpen]);
  const wizardKind = useUI((s) => s.wizardKind);
  const wizardProject = useUI((s) => s.wizardProject);
  const wizardProjectDefaults = useUI((s) => s.wizardProjectDefaults);
  const setWizardOpen = useUI((s) => s.setWizardOpen);
  const invalidate = useInvalidate();
  const t = useT();
  const { isDesktop, isMac, maximized } = useDesktopWindow();
  const flushChrome = isDesktop && maximized;

  /* 托盘菜单点「总览 / 套件 / 端口工具…」时后端会发这个事件把窗口带到前台并跳页 */
  React.useEffect(() => {
    let un: (() => void) | undefined;
    let disposed = false;
    listen<{ path: string }>("tray://navigate", (p) => {
      if (!disposed && p?.path) navigate(p.path);
    }).then((u) => { if (disposed) u(); else un = u; });
    return () => { disposed = true; un?.(); };
  }, [navigate]);

  /* 启动服务时自动收掉了端口占用者 → 必须让用户知道（悄悄结束别人的进程不可接受） */
  React.useEffect(() => {
    let un: (() => void) | undefined;
    let disposed = false;
    listen<{ serviceId: string; freed: number[] }>("ports://auto-freed", (p) => {
      if (disposed || !p?.freed?.length) return;
      toast.info(t("svc.autoFreedTitle"), {
        description: `${p.freed.map((x) => `:${x}`).join(" ")} — ${t("svc.autoFreedHint")}`,
        duration: 9000,
      });
      invalidate("services");
    }).then((u) => { if (disposed) u(); else un = u; });
    return () => { disposed = true; un?.(); };
  }, [t, invalidate]);

  /* 导入配置后端口/栈/站点都可能变，统一让相关查询失效 */
  React.useEffect(() => {
    const onImported = () => invalidate("settings", "startup-stack-setting", "stacks", "sites", "hosts", "certs", "services", "packages");
    window.addEventListener("nsb:config-imported", onImported);
    return () => window.removeEventListener("nsb:config-imported", onImported);
  }, [invalidate]);

  return (
    <div
      className={cn(
        "nsb-shell relative flex h-screen w-full overflow-hidden",
        isDesktop && "nsb-shell-desktop",
        isDesktop ? (isMac ? "nsb-shell-mac" : "nsb-shell-win") : "nsb-shell-web",
        flushChrome && "nsb-shell-maximized"
      )}
    >
      {/* 工作区上方的留白也必须参与原生窗口拖动；侧栏和窗口按钮位于其上方。 */}
      {isDesktop && <div className={cn("absolute inset-x-0 top-0 z-10 select-none", isMac ? "h-[var(--workspace-inset)]" : "h-[var(--caption-height)]", isMac && maximized && "hidden")} data-window-drag-region="deep" aria-hidden="true" />}
      <Sidebar />
      <div className="nsb-workspace relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <Topbar />
        {desktopRuntime === "wails" && typeof window !== "undefined" && !("__NICEENV_PRODUCTION__" in window && window.__NICEENV_PRODUCTION__ === true) && <p role="status" className="border-b border-border bg-warn-soft px-4 py-2 text-xs text-warn">
          {english ? "Wails development build · Separate data directory." : "Wails 开发版 · 当前使用独立数据目录。"}
        </p>}
        <main className="relative min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
          {/* 路由内容由 React Router 管理，页面加载时保留侧栏和窗口控件。 */}
          <div className="workspace-body mx-auto h-full min-w-0 w-full max-w-[1240px] px-3 py-4 sm:px-6 sm:py-6">
            <RecoveryAlert />
            <StartupStackAlert />
            {children}
          </div>
        </main>
      </div>
      <React.Suspense fallback={null}><CommandPalette /></React.Suspense>
      <CertAlertListener />
      <React.Suspense fallback={null}>{(wizardOpen || wizardLoaded) && <SiteWizard
        open={wizardOpen}
        initialKind={wizardKind}
        existingProject={wizardProject}
        existingDefaults={wizardProjectDefaults}
        onOpenChange={setWizardOpen}
        onCreated={() => invalidate("sites", "hosts", "certs", "databases")}
      />}</React.Suspense>
      <React.Suspense fallback={null}><Onboarding /></React.Suspense>
      <UpdateWatcher />
      <Button className="assistant-launcher fixed bottom-5 right-5 z-40 rounded-full shadow-lg" size="icon" title={english ? "AI Assistant" : "AI 助手"} aria-expanded={assistantOpen} onClick={() => { setAssistantLoaded(true); setAssistantOpen(!assistantOpen); }} aria-label={english ? "Open AI assistant" : "打开 AI 环境助手"}>
        <Bot className="h-5 w-5" />
      </Button>
      {assistantLoaded && <React.Suspense fallback={null}><AssistantPanel open={assistantOpen} onOpenChange={setAssistantOpen} /></React.Suspense>}
      <WindowControls />
    </div>
  );
}

function StartupStackAlert() {
  const t = useT();
  const [dismissed, setDismissed] = React.useState(false);
  const query = useQuery({
    queryKey: ["startup-stack-status"], queryFn: api.startupStackStatus, enabled: isDesktop,
    networkMode: "always", retry: false,
    refetchInterval: (state) => ["waiting", "running"].includes(state.state.data?.phase ?? "waiting") && !state.state.error ? 1000 : false,
  });
  const status = query.data;
  const running = status?.phase === "running";
  if (!isDesktop || dismissed || (!query.error && !running && status?.phase !== "partial" && status?.phase !== "failed")) return null;
  const problem = query.error ? t("startupStack.readFailed") : status?.error?.message;
  const report = status?.report;
  return <section role={running && !query.error ? "status" : "alert"} className="mb-5 min-w-0 space-y-3 rounded-xl border border-warn/25 bg-warn-soft px-4 py-3 [overflow-wrap:anywhere]">
    <div className="flex items-start gap-2 text-warn">
      {running && !query.error ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
      <div className="min-w-0 flex-1">
        <h2 className="text-[13px] font-medium">{t(query.error ? "startupStack.unknown" : running ? "startupStack.running" : "startupStack.incomplete")}</h2>
        {(status?.stackName || status?.stackId) && <p className="mt-1 text-xs text-secondary">{status.stackName ?? status.stackId}</p>}
      </div>
    </div>
    {problem && <p className="text-xs text-error">{problem}</p>}
    {!query.error && status?.error?.hint && <p className="text-xs text-muted">{status.error.hint}</p>}
    {report && <>
      <p className="text-xs text-secondary">{t("bulk.resultSummary").replace("{ok}", String(report.started.length)).replace("{already}", String(report.alreadyRunning.length)).replace("{fail}", String(report.failed.length))}</p>
      <ul className="max-h-40 space-y-2 overflow-y-auto text-xs leading-relaxed">
        {report.failed.map(({ serviceId, error }) => <li key={serviceId} className="space-y-1">
          <p className="text-error">{serviceId} · {error.message}</p>
          {error.hint && <p className="text-muted">{error.hint}</p>}
          <Link className="inline-block underline underline-offset-2" to={`/logs?service=${encodeURIComponent(serviceId)}`}>{t("logs.title")}</Link>
        </li>)}
        {report.skipped.map((id) => <li key={`missing:${id}`} className="text-warn">
          {id} · {t("bulk.unavailable")} · <Link className="underline underline-offset-2" to={`/packages?search=${encodeURIComponent(id.split("@")[0])}`}>{t("nav.packages")}</Link>
        </li>)}
      </ul>
    </>}
    {!running && <p className="text-xs text-muted">{t("startupStack.recoveryHint")}</p>}
    <div className="flex flex-wrap items-center gap-2">
      {query.error && <Button size="sm" variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>{t("packages.reload")}</Button>}
      <Button size="sm" variant="outline" asChild><Link to="/stacks">{t("stack.title")}</Link></Button>
      {(!running || query.error) && <Button size="sm" variant="ghost" onClick={() => setDismissed(true)}>{t("common.close")}</Button>}
    </div>
  </section>;
}

function RecoveryAlert() {
  const t = useT();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["process-recovery"], queryFn: api.processRecoveryStatus, staleTime: Infinity, retry: false });
  const busyRef = React.useRef(false);
  const [busy, setBusy] = React.useState(false);
  const retry = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      if (query.isError) {
        await query.refetch();
      } else {
        const report = await api.recoverProcesses();
        client.setQueryData(["process-recovery"], report);
        await Promise.all(["services", "sites", "watchdog"].map((key) => client.invalidateQueries({ queryKey: [key] })));
        if (report.unresolved.length === 0) toast.success(t("recovery.done"));
      }
    } catch (error) { toastError(error); }
    finally { busyRef.current = false; setBusy(false); }
  };
  if (!query.isError && !query.data?.unresolved.length) return null;
  return (
    <section role="alert" className="mb-5 min-w-0 space-y-3 rounded-xl border border-warn/25 bg-warn-soft px-4 py-3">
      <div className="flex items-start gap-2 text-warn">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <h2 className="min-w-0 text-[13px] font-medium">{t(query.isError ? "recovery.loadFailed" : "recovery.title")}</h2>
      </div>
      <p className="text-xs leading-relaxed text-secondary">{t("recovery.hint")}</p>
      {!query.isError && <ul className="max-h-36 space-y-1 overflow-y-auto break-words text-xs leading-relaxed text-secondary">
        {query.data?.unresolved.map((message, index) => <li key={`${index}:${message}`}>{message}</li>)}
      </ul>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={busy || (!isDesktop && !query.isError)} onClick={() => void retry()}>
          <RefreshCw className={cn("h-3.5 w-3.5", busy && "animate-spin")} />
          {t(busy ? "recovery.checking" : query.isError ? "recovery.reload" : "recovery.retry")}
        </Button>
        <Button size="sm" variant="ghost" asChild><Link to="/tools">{t("recovery.tools")}</Link></Button>
      </div>
      {!isDesktop && <p className="text-[11px] text-faint">{t("recovery.preview")}</p>}
    </section>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <DesktopWindowProvider>
      <ShellFrame>{children}</ShellFrame>
    </DesktopWindowProvider>
  );
}

/**
 * 证书监控告警：后端 certmonitor://alert 事件 → 全局 toast。
 * 后端按状态跃迁去重；恢复后再次故障仍需展示。
 */
function CertAlertListener() {
  const t = useT();
  React.useEffect(() => {
    let un: (() => void) | undefined;
    let disposed = false;
    listen<{ host: string; state: string; message: string }>("certmonitor://alert", (p) => {
      if (disposed || !p?.host) return;
      const expired = p.state === "expired";
      const error = p.state === "error";
      (expired ? toast.error : error ? toast.error : toast.warning)(
        `${p.host} · ${t(expired ? "monitor.expired" : error ? "monitor.checkFailed" : "monitor.expiring")}`,
        { description: p.message, duration: 10000 }
      );
    }).then((u) => { if (disposed) u(); else un = u; });
    return () => { disposed = true; un?.(); };
  }, [t]);
  return null;
}

/**
 * 启动自动检查更新：桌面端在设置开启时跑一次，
 * 有新版才弹窗（没新版不打扰用户）；自动下载也会在这里触发。
 */
function UpdateWatcher() {
  const [open, setOpen] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  const checked = React.useRef(false);
  React.useEffect(() => { if (open) setLoaded(true); }, [open]);
  const { data: settings } = useSettings();
  const checkOnLaunch = settings?.checkUpdateOnLaunch === true;

  React.useEffect(() => {
    if (!isDesktop || !checkOnLaunch || checked.current) return;
    let disposed = false;
    // 延迟几秒，避开启动时的并发请求高峰
    const id = setTimeout(async () => {
      checked.current = true;
      try {
        const r = await api.checkUpdates();
        if (!disposed && r.appUpdate) setOpen(true);
      } catch {
        /* 网络不通就不打扰 */
      }
    }, 4000);
    return () => { disposed = true; clearTimeout(id); };
  }, [checkOnLaunch]);

  return open || loaded ? <React.Suspense fallback={null}><UpdateDialog open={open} onOpenChange={setOpen} /></React.Suspense> : null;
}

/** 页面标题区（每个页面顶部） */
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 flex-1 basis-[180px]">
        <h1 className="flex items-center gap-2 text-[19px] font-semibold tracking-[-0.02em]">
          {/* 强调色小竖条：给标题一个视觉锚点，也随主题色变化（无光晕，Apple 克制） */}
          <span
            aria-hidden
            className="h-[18px] w-[3px] shrink-0 rounded-full bg-primary"
          />
          <span className="min-w-0 break-words">{title}</span>
        </h1>
        {subtitle && <p className="mt-1.5 pl-[11px] text-[13px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
