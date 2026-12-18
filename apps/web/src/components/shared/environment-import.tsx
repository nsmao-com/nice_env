"use client";

import * as React from "react";
import { ArrowRight, CheckCircle2, Database, FolderOpen, Globe, Import, Loader2, RefreshCw } from "lucide-react";
import type { DatabaseEngine, PackageView } from "@nsb/schema";
import * as api from "@/lib/api";
import { isDesktop, normalizeError } from "@/lib/backend";
import { useInvalidate, usePackages, useServices, useSites } from "@/lib/hooks";
import { useT } from "@/lib/store";
import { cmpVersionDesc, fmtBytes } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Draft = api.EnvironmentSite & { selected: boolean; version: string; imported?: boolean };
type DatabaseChoice = api.SourceDb & { selected: boolean; exists: boolean };
type Result = { sites: number; skipped: number; databases: string[]; installed: number };

function versions(packages: PackageView[], id: string) {
  return packages.filter(p => p.id === id).sort((a, b) => Number(!!b.install) - Number(!!a.install) || cmpVersionDesc(a.version, b.version));
}

function planSites(scan: api.EnvironmentScan, packages: PackageView[], occupied: Set<string>): Draft[] {
  const php = versions(packages, "php");
  return scan.sites.map(site => {
    const issue = site.issue || (site.domains.some(d => occupied.has(d.toLowerCase())) ? "conflict" : "");
    const version = php.find(p => p.version === site.php || p.version.startsWith(`${site.php}.`))?.version ?? "";
    return { ...site, issue, version, selected: !issue && (!site.php || !!site.proxy || !!version) };
  });
}

export function EnvironmentImportButton({ detailed = false }: { detailed?: boolean }) {
  const [open, setOpen] = React.useState(false);
  const t = useT();
  return <Dialog open={open} onOpenChange={setOpen}>
    <Button variant="secondary" onClick={() => setOpen(true)} title={t("envImport.title")}><Import className="size-4" />{t(detailed ? "envImport.title" : "envImport.open")}</Button>
    {open && <EnvironmentImport onClose={() => setOpen(false)} />}
  </Dialog>;
}

function EnvironmentImport({ onClose }: { onClose: () => void }) {
  const t = useT();
  const invalidate = useInvalidate();
  const packages = usePackages();
  const sites = useSites();
  const services = useServices(5000);
  const [source, setSource] = React.useState<api.EnvironmentSource>("FlyEnv");
  const [scan, setScan] = React.useState<api.EnvironmentScan>();
  const [rows, setRows] = React.useState<Draft[]>([]);
  const [filter, setFilter] = React.useState("");
  const [limit, setLimit] = React.useState(8);
  const [server, setServer] = React.useState("auto");
  const [install, setInstall] = React.useState(true);
  const [extras, setExtras] = React.useState<string[]>([]);
  const [includeDb, setIncludeDb] = React.useState(false);
  const [connection, setConnection] = React.useState({ port: "3306", user: "root", password: "" });
  const [targetId, setTargetId] = React.useState("");
  const [probe, setProbe] = React.useState<{ target: string; choices: DatabaseChoice[] }>();
  const [error, setError] = React.useState("");
  const [progress, setProgress] = React.useState("");
  const [result, setResult] = React.useState<Result>();
  const lock = React.useRef(false);
  const busy = !!progress;
  const php = React.useMemo(() => versions(packages.data, "php"), [packages.data]);
  const selected = rows.filter(r => r.selected);
  const visible = rows.filter(r => [...r.domains, r.rootDir].join(" ").toLowerCase().includes(filter.trim().toLowerCase()));
  const selectable = visible.filter(r => !r.issue && (!r.php || r.proxy || r.version));
  const all = selectable.length > 0 && selectable.every(r => r.selected);
  const webServer = (r: Draft) => server === "auto" ? r.server : server;
  const downloads = new Set<string>();
  const dependencies = new Set(selected.map(webServer));
  for (const id of dependencies) {
    const pkg = versions(packages.data, id)[0];
    if (pkg && !pkg.install) downloads.add(`${id}@${pkg.version}`);
  }
  for (const r of selected) {
    if (r.php && !r.proxy && !php.some(p => p.version === r.version && p.install)) downloads.add(`php@${r.version}`);
  }
  const suggestions = React.useMemo(() => {
    const mapped = new Map<string, string>();
    for (const key of scan?.packages ?? []) {
      const [id, version] = key.split("@");
      const minor = version.split(".").slice(0, 2).join(".");
      const pkg = versions(packages.data, id).find(p => p.version === minor || p.version.startsWith(`${minor}.`));
      if (pkg && !pkg.install) mapped.set(`${id}@${pkg.version}`, key);
    }
    return mapped;
  }, [packages.data, scan]);
  const extraChoices = [...suggestions].filter(([id]) => !downloads.has(id));
  const queue = new Set(install ? downloads : []);
  for (const [id] of extraChoices) if (extras.includes(id)) queue.add(id);
  const targets = services.data.filter(s => /^(mysql|mariadb)(@|$)/.test(s.id) && s.state === "running" && s.port && s.pids.length);
  const target = targets.find(s => s.id === targetId) ?? (!targetId ? targets[0] : undefined);
  const signature = target && `${target.id}:${target.version}:${target.port}:${target.pids[0]}`;
  const engine: DatabaseEngine = target?.id.startsWith("mariadb") ? "mariadb" : "mysql";
  const samePort = Number(connection.port) === target?.port;
  const dbs = includeDb ? probe?.choices.filter(d => d.selected).map(d => d.name) ?? [] : [];
  const dbReady = !includeDb || (!!probe && !!target && signature === probe.target && !samePort && dbs.length > 0);
  const run = async (message: string, action: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true; setProgress(message); setError("");
    try { await action(); } catch (err) {
      const failure = normalizeError(err);
      setError([failure.message, failure.hint].filter(Boolean).join(" · "));
    } finally { lock.current = false; setProgress(""); }
  };
  const detect = (next: api.EnvironmentSource, pick = false, root = "") => run(t("scanner.scan"), async () => {
    if (pick) {
      const { open } = await import("@/lib/desktop-dialog");
      const dir = await open({ directory: true, multiple: false, title: t("scanner.pickTitle") });
      if (typeof dir !== "string") return;
      root = dir;
    }
    setSource(next); setScan(undefined); setRows([]); setProbe(undefined); setResult(undefined);
    setFilter(""); setLimit(8); setServer("auto"); setIncludeDb(false); setExtras([]);
    setConnection({ port: "3306", user: "root", password: "" });
    const [found, catalog, current] = await Promise.all([api.scanEnvironment(next, root), packages.refetch({ throwOnError: true }), sites.refetch({ throwOnError: true })]);
    if (!catalog.data || !current.data) throw new Error(t("common.retry"));
    setRows(planSites(found, catalog.data, new Set(current.data.flatMap(s => s.domains.map(d => d.toLowerCase())))));
    setScan(found); setConnection(c => ({ ...c, port: String(found.ports[0] ?? 3306) }));
  });
  React.useEffect(() => { if (isDesktop) void detect("FlyEnv"); }, []);

  const connect = () => run(t("dbImport.connect"), async () => {
    if (!target || !signature || samePort) return;
    setProbe(undefined);
    const existing = await api.dbList(target.version, engine);
    const occupied = new Set(existing.map(db => db.name.toLowerCase()));
    const available = await api.migrateListSource("127.0.0.1", Number(connection.port), connection.user.trim(), connection.password, target.version, engine);
    setProbe({ target: signature, choices: available.map(db => {
      const exists = occupied.has(db.name.toLowerCase());
      return { ...db, exists, selected: !exists };
    }) });
  });

  const migrate = () => run(t("envImport.running"), async () => {
    if (!dbReady || (!selected.length && !dbs.length && !queue.size)) return;
    const report: Result = { sites: 0, skipped: 0, databases: [], installed: 0 };
    setResult(undefined);
    try {
      for (const id of queue) {
        setProgress(`${t("envImport.installing")} ${id}`);
        await api.installPackage(id);
        report.installed++;
        setExtras(old => old.filter(key => key !== id));
      }
      if (selected.length) {
        setProgress(t("envImport.running"));
        const imported = await api.importConfigText(JSON.stringify({ format: "niceservbay/backup-v1", sites: selected.map(r => ({
          name: r.domains[0], domains: r.domains, rootDir: r.rootDir, https: r.https, rewrite: r.proxy ? "none" : r.rewrite,
          runtime: { webServer: webServer(r), kind: r.proxy ? "reverse-proxy" : r.php ? "php" : "static",
            ...(r.proxy ? { proxyTarget: r.proxy } : r.php ? { phpVersion: r.version } : {}) },
        })) }));
        report.sites = imported.sites; report.skipped = imported.skippedSites;
        setRows(old => old.map(r => r.selected ? { ...r, selected: false, issue: "conflict", imported: !imported.skippedSites } : r));
      }
      if (dbs.length && target?.port) {
        setProgress(t("envImport.copying"));
        const imported = await api.migrateImport("127.0.0.1", Number(connection.port), connection.user.trim(), connection.password, dbs, target.version, engine,
          { targetPort: target.port, targetPid: target.pids[0] });
        report.databases = imported.imported;
        if (imported.failed.length) setError(imported.failed.map(([name, reason]) => `${name}: ${reason}`).join(" · "));
        setProbe(undefined); setConnection(old => ({ ...old, password: "" }));
      }
    } finally {
      if (report.sites || report.skipped || report.databases.length || report.installed) setResult(report);
      invalidate("packages", "services", "sites", "databases", "db-backups");
    }
  });

  const patch = (row: Draft, change: Partial<Draft>) => setRows(old => old.map(r => r === row ? { ...r, ...change } : r));
  const changeConnection = (field: keyof typeof connection, value: string) => {
    setConnection(old => ({ ...old, [field]: value })); setProbe(undefined); setError("");
  };
  const dbChanged = !!probe && signature !== probe.target;
  return <DialogContent className="flex max-w-3xl flex-col overflow-hidden p-4 sm:p-6" hideClose={busy}
    onEscapeKeyDown={event => { if (lock.current) event.preventDefault(); }} onInteractOutside={event => event.preventDefault()}>
    <DialogHeader className="pr-7">
      <DialogTitle>{t("envImport.title")}</DialogTitle>
      <DialogDescription>{t("envImport.desc")}</DialogDescription>
    </DialogHeader>
    <div className="min-h-0 space-y-4 overflow-y-auto pr-1 text-xs [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex gap-1 rounded-xl bg-fill p-1" role="group" aria-label={t("dbImport.environment")}>
          {(["FlyEnv", "ServBay"] as const).map(name => <Button key={name} variant={source === name ? "secondary" : "ghost"} size="sm"
            aria-pressed={source === name} disabled={busy || !isDesktop} onClick={() => void detect(name)}>{name}</Button>)}
        </div>
        <ArrowRight className="size-4 text-faint" /><strong>NiceEnv</strong>
        <div className="ml-auto flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" disabled={!isDesktop || busy} onClick={() => void detect(source, false, scan?.root)}><RefreshCw className="size-3.5" />{t(scan ? "envImport.refresh" : "envImport.auto")}</Button>
          <Button size="sm" variant="outline" disabled={!isDesktop || busy} onClick={() => void detect(source, true)}><FolderOpen className="size-3.5" />{t("scanner.browse")}</Button>
        </div>
      </div>
      <p className="text-muted">{scan ? <span className="font-mono">{scan.root}</span> : t(isDesktop ? "envImport.select" : "envImport.needDesktop")}</p>
      {scan && <>
        <section className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="flex flex-wrap items-center gap-2 bg-card-2 px-3 py-2.5">
            <Globe className="size-4 text-primary" /><h3 className="font-medium">{t("sites.title")} · {selected.length}/{rows.length}</h3>
            {rows.length > 0 && <>
              <Select value={server} onValueChange={setServer} disabled={busy}><SelectTrigger className="ml-auto h-8 w-auto gap-2 text-xs" aria-label={t("envImport.server")}><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="auto">{t("envImport.keep")}</SelectItem>{["nginx", "caddy", "apache"].map(id => <SelectItem value={id} key={id}>{id}</SelectItem>)}</SelectContent>
              </Select>
              <Button size="sm" variant="ghost" disabled={busy || !selectable.length} onClick={() => setRows(old => old.map(r => selectable.includes(r) ? { ...r, selected: !all } : r))}>{t(all ? "scanner.clearAll" : "scanner.selectAll")}</Button>
            </>}
          </div>
          {rows.length > 8 && <div className="p-2"><Input aria-label={t("scanSetup.search")} placeholder={t("scanSetup.search")} value={filter} onChange={e => {setFilter(e.target.value); setLimit(8);}} /></div>}
          {!visible.length && <p role="status" className="p-4 text-muted">{t(rows.length ? "scanSetup.noResults" : "scanner.noneFound")}</p>}
          {visible.slice(0, limit).map(r => <div key={`${r.domains[0]}:${r.rootDir}`} className="flex flex-wrap items-center gap-3 border-t border-border px-3 py-3">
            <label className="flex min-w-0 flex-1 basis-52 items-start gap-3">
              <input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" checked={r.selected} disabled={busy || !!r.issue || !!(r.php && !r.proxy && !r.version)} onChange={e => patch(r, { selected: e.target.checked })} />
              <span className="min-w-0 space-y-1"><strong className="block font-medium text-foreground">{r.domains.join(" · ")}</strong>
                <span className="block font-mono text-[11px] text-muted">{r.proxy || r.rootDir}</span>
                <span className="block text-faint">{webServer(r)} · {r.https ? "HTTPS" : "HTTP"}{r.php && !r.proxy ? ` · PHP ${r.php === "?" ? t("envImport.unknown") : r.php}` : ""}{r.rewrite !== "none" && ` · ${r.rewrite}`}</span>
              </span>
            </label>
            {r.imported ? <span className="text-running">{t("scanner.already")}</span> : r.issue ? <span className="text-warn">{t(`envImport.${r.issue}`)}</span> : r.php && !r.proxy && <div className="max-w-full space-y-1">
              <Select value={r.version} disabled={busy || !php.length} onValueChange={version => patch(r, { version, selected: true })}>
                <SelectTrigger className="h-8 w-44 max-w-full text-xs" aria-label={`${r.domains[0]} · PHP`}><SelectValue placeholder={t("envImport.php")} /></SelectTrigger>
                <SelectContent>{php.map(p => <SelectItem key={p.version} value={p.version}>PHP {p.version} · {t(p.install ? "envImport.installed" : "envImport.download")}</SelectItem>)}</SelectContent>
              </Select>
              {!r.version && <p className="text-warn">{t("envImport.noMatch")}</p>}
            </div>}
          </div>)}
          {limit < visible.length && <Button size="sm" variant="ghost" className="w-full" onClick={() => setLimit(n => n + 16)}>{t("envImport.more")}</Button>}
        </section>
        {!!scan.skipped && <p className="text-warn">{t("envImport.skip").replace("{n}", String(scan.skipped))}</p>}
        {!!downloads.size && <div className="rounded-xl bg-fill p-3">
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" className="size-4 accent-primary" checked={install} disabled={busy} onChange={e => setInstall(e.target.checked)} />{t("envImport.package")}</label>
          <p className="mt-1.5 font-mono text-muted">{[...downloads].join(" · ")}</p>
          {!install && <p className="mt-1 text-warn">{t("envImport.pending")}</p>}
        </div>}
        {!!extraChoices.length && <details className="rounded-xl border border-border p-3">
          <summary className="cursor-pointer font-medium">{t("envImport.extras")} · {extraChoices.filter(([key]) => extras.includes(key)).length}/{extraChoices.length}</summary>
          <p className="my-2 text-muted">{t("envImport.versions")}</p>
          <div className="grid gap-2 sm:grid-cols-2">{extraChoices.map(([key, original]) => <label key={key} className="flex items-center gap-2 font-mono text-[11px]">
            <input type="checkbox" className="size-4 shrink-0 accent-primary" disabled={busy} checked={extras.includes(key)} onChange={e => setExtras(e.target.checked ? [...extras, key] : extras.filter(k => k !== key))} />
            {original}{key !== original && ` → ${key.split("@")[1]}`}
          </label>)}</div>
        </details>}
        <section className="space-y-3 rounded-2xl border border-border bg-card p-3">
          <label className="flex items-center gap-2 font-medium"><Database className="size-4 text-primary" />{t("envImport.db")}<input type="checkbox" className="ml-auto size-4 accent-primary" checked={includeDb} disabled={busy} onChange={e => {setIncludeDb(e.target.checked); changeConnection("password", "");}} /></label>
          {includeDb && <>
            <p className="leading-relaxed text-muted">{t("envImport.dbDesc")}</p>
            {!targets.length ? <p className="text-warn">{t("envImport.noTarget")}</p> : <>
              <p className="font-medium">{t("envImport.target")}</p>
              <Select value={target?.id ?? ""} disabled={busy} onValueChange={id => {setTargetId(id); setProbe(undefined);}}>
                <SelectTrigger aria-label={t("envImport.target")}><SelectValue placeholder={t("envImport.target")} /></SelectTrigger><SelectContent>{targets.map(s => <SelectItem key={s.id} value={s.id}>{s.label} · {s.version} · 127.0.0.1:{s.port}</SelectItem>)}</SelectContent>
              </Select>
              <div className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_1.5fr_auto]">
                <label>{source} · {t("dbImport.port")}<Input className="mt-1" inputMode="numeric" list="source-ports" disabled={busy} value={connection.port} onChange={e => changeConnection("port",e.target.value)} /></label>
                <datalist id="source-ports">{scan.ports.map(port => <option key={port} value={port} />)}</datalist>
                <label>{t("dbImport.user")}<Input className="mt-1" disabled={busy} value={connection.user} onChange={e => changeConnection("user",e.target.value)} /></label>
                <label>{t("dbImport.password")}<Input className="mt-1" autoComplete="off" type="password" disabled={busy} value={connection.password} onChange={e => changeConnection("password",e.target.value)} /></label>
                <Button variant="secondary" disabled={busy || !target || samePort || !connection.user.trim() || !/^\d{1,5}$/.test(connection.port) || Number(connection.port) < 1 || Number(connection.port)>65535} onClick={() => void connect()}>{t("dbImport.detect")}</Button>
              </div>
              {samePort && <p className="text-warn">{t("envImport.same")}</p>}
              {dbChanged && <p className="text-warn">{t("dbImport.targetChanged")}</p>}
              {probe && !dbChanged && <div className="max-h-48 space-y-2 overflow-y-auto">
                {!probe.choices.length && <p>{t("dbImport.none")}</p>}
                {probe.choices.map(d => <label className="flex items-center gap-2" key={d.name}>
                  <input type="checkbox" className="size-4 accent-primary" disabled={busy || d.exists} checked={d.selected} onChange={e => setProbe({ ...probe, choices: probe.choices.map(v => v === d ? { ...v, selected: e.target.checked } : v) })} />
                  <span className="font-mono">{d.name}</span><span className="ml-auto text-muted">{d.exists ? t("envImport.exists") : fmtBytes((d.sizeKb ?? 0)*1024)}</span>
                </label>)}
              </div>}
            </>}
          </>}
        </section>
        <p className="leading-relaxed text-muted">{t("envImport.details")}</p>
      </>}
    </div>
    <div className="space-y-2 border-t border-border pt-3 text-xs [overflow-wrap:anywhere]">
      {error && <p role="alert" className="max-h-24 overflow-y-auto text-error">{error}</p>}
      {result && <p role="status" className="flex items-center gap-2 text-running"><CheckCircle2 className="size-4 shrink-0" />{t("envImport.report").replace("{sites}",String(result.sites)).replace("{db}",String(result.databases.length)).replace("{skip}",String(result.skipped)).replace("{pkg}",String(result.installed))}</p>}
      <DialogFooter className="items-center gap-2">
        <span role="status" className="mr-auto flex items-center gap-2 text-muted">{busy ? <><Loader2 className="size-4 animate-spin" />{progress}</> : t("envImport.count").replace("{sites}", String(selected.length)).replace("{db}",String(dbs.length)).replace("{pkg}",String(queue.size))}</span>
        <Button variant="ghost" onClick={onClose} disabled={busy}>{t("common.close")}</Button>
        <Button disabled={busy || !scan || !dbReady || (!selected.length && !dbs.length && !queue.size)} onClick={() => void migrate()}><Import className="size-4" />{t("envImport.run")}</Button>
      </DialogFooter>
    </div>
  </DialogContent>;
}
