import type {
  MongoCredentials, MongoAuthView, MongoAuthApply, MongoOverview, MongoCollections, MongoDocuments, MongoDocumentDelete, MongoFilter, MongoDatabaseDeletePreview, MongoBackup, MongoBackupList, MongoRestorePreview, MongoRestoreResult, MongoImportPreview, MongoBackupRemoval,
  ServiceStatus,
  ServiceStopPreview,
  SftpgoConfigDirectories,
  Site,
  PackageView,
  PackageInstallResult,
  PackageReconcileResult,
  PackageUninstallPreview,
  SystemStats,
  PortDiagnosis,
  PortScanEntry,
  PortRangeScan,
  ListenerInfo,
  ClosePortOutcome,
  Stack,
  StackInput,
  StackStartReport,
  StackRetry,
  StartupStackStatus,
  HostsEntry,
  HostsFile,
  LogLine,
  DatabaseInfo,
  DatabaseEngine,
  DbUserInfo,
  PhpExtensionView,
  PhpExtensionChange,
  XdebugStatus,
  XdebugSetupResult,
  DbBackupFile,
  DbRestoreResult,
  WatchdogStatus,
  ProcessRecoveryReport,
  ScannedProject,
  ProjectPhpCompatibility,
  ProjectPlatformReport,
  RedisSettings,
  RedisSettingsView,
  MemcachedSettings,
  MemcachedSettingsView,
  RedisPersistence,
  RedisSnapshotReceipt,
  RedisBackup,
  RedisBackupList,
  RedisRestorePreview,
  RedisRestoreResult,
  RedisImportPreview,
  RedisBackupRemoval,
  RedisFlushReceipt,
  RedisPasswordView,
  RedisPasswordSave,
  ConfigFileInfo,
  ConfigValidation,
  ConfigBackup,
  CertReport,
  ImportedCert,
  SiteCertificateChoice,
  EnvFileView,
  EnvRestorePreview,
  DiagnosticsBundle,
  HealthReport,
  ServiceDiagnosticReport,
  BulkReport,
  BulkTarget,
  BulkSelectionSummary,
  SiteBulkReport,
  ToolMirrorStatus,
  CertRecord,
  ProxyProfile,
  ProxyGroupView,
  ProxyStatusInfo,
  AppSettings,
  CreateSiteInput,
  VersionCatalog,
  PathEnvStatus,
  TerminalEnvironment,
  ProjectRuntimeVersions,
  UpdateCheckResult,
  CertAutomation,
  CertMonitor,
  DownloadUpdateResult,
} from "@nsb/schema";
import { browserUrl, invoke, isDesktop, safe } from "./backend";

/* 服务 */
export const processRecoveryStatus = () => safe(invoke<ProcessRecoveryReport>("process_recovery_status"));
export const recoverProcesses = () => safe(invoke<ProcessRecoveryReport>("recover_processes"));
export const listServiceStatus = () =>
  safe(invoke<ServiceStatus[]>("list_service_status"));
export const setServiceAutoStart = (id: string, enabled: boolean) =>
  safe(invoke<boolean>("set_service_auto_start", { id, enabled }));
export interface ServiceHistoryEntry {
  ts: number;
  serviceId: string;
  detail: string;
}
export const serviceHistory = (limit = 200) =>
  safe(invoke<ServiceHistoryEntry[]>("service_history", { n: limit }));
export const serviceWebUrl = (id: string) =>
  safe(invoke<string>("service_web_url", { id }));
export const repairServiceWebUi = (id: string, version: string) =>
  safe(invoke<string>("repair_service_web_ui", { id, version }));
export const diagnoseService = (id: string, expectedVersion?: string) =>
  safe(invoke<ServiceDiagnosticReport>("diagnose_service", { id, expectedVersion }));
export const startService = (id: string, expectedVersion?: string) =>
  safe(invoke<boolean>("start_service", { id, expectedVersion }));
export const stopService = (id: string, expectedVersion?: string) =>
  safe(invoke<boolean>("stop_service", { id, expectedVersion }));
export const serviceStopPreview = (id: string, expectedVersion?: string) => safe(invoke<ServiceStopPreview>("service_stop_preview", { id, expectedVersion }));
export const forceStopService = (id: string, revision: string, expectedVersion?: string) => safe(invoke<boolean>("force_stop_service", { id, revision, expectedVersion }));
export const restartService = (id: string, expectedVersion?: string) =>
  safe(invoke<boolean>("restart_service", { id, expectedVersion }));
export const sftpgoConfigDirectories = () =>
  safe(invoke<SftpgoConfigDirectories>("sftpgo_config_directories"));
export const selectSftpgoConfig = (directory: string, version: string, expectedCurrent: string | null) =>
  safe(invoke<boolean>("select_sftpgo_config", { directory, version, expectedCurrent }));

/* 服务栈（用户自定义的一整套服务 + 一键启动） */
export const listStacks = () => safe(invoke<Stack[]>("list_stacks"));
export const saveStack = (input: StackInput) => safe(invoke<Stack>("save_stack", { input }));
export const duplicateStack = (id: string, name?: string) =>
  safe(invoke<Stack>("duplicate_stack", { id, name }));
export const deleteStack = (id: string) => safe(invoke<boolean>("delete_stack", { id }));
/** 一键启动整栈；逐项结果回报，单项失败不阻断其它项 */
export const startStack = (id: string) =>
  safe(invoke<StackStartReport>("start_stack", { id }));
export const stopStack = (id: string) =>
  safe(invoke<StackStartReport>("stop_stack", { id }));
export const retryStack = (id: string, action: "start" | "stop", retry: StackRetry) =>
  safe(invoke<StackStartReport>("retry_stack", { id, action, retry }));

/* 套件 */
export const listPackages = () => safe(invoke<PackageView[]>("list_packages"));
export const reconcileInstalledPackages = () => safe(invoke<PackageReconcileResult>("reconcile_installed_packages"));
export const installPackage = (id: string, requestId?: string) =>
  safe(invoke<PackageInstallResult>("install_package", { id, requestId }));
export const uninstallPackage = (id: string) =>
  safe(invoke<boolean>("uninstall_package", { id }));
export const previewPackageUninstall = (id: string) =>
  safe(invoke<PackageUninstallPreview>("preview_package_uninstall", { id }));
export const cancelDownload = (taskId: string, requestId?: string) =>
  safe(invoke<boolean>("cancel_download", { taskId, requestId }));
export const setActiveVersion = (id: string, version: string) =>
  safe(invoke<boolean>("set_active_version", { id, version }));

/* 远程版本目录：从上游枚举完整版本历史（带缓存） */
export const versionCatalog = (id: string, force = false, cachedOnly = false) =>
  safe(invoke<VersionCatalog>("version_catalog", { id, force, cachedOnly }));
export const versionCatalogs = (force = false) =>
  safe(invoke<VersionCatalog[]>("version_catalogs", { force }));

/* 站点 */
export const listSites = () => safe(invoke<Site[]>("list_sites"));
export const createSite = (input: CreateSiteInput, existingProject?: string, allowUnverifiedPhp = false) =>
  safe(invoke<Site>("create_site", { input, existingProject, allowUnverifiedPhp }));
export const siteAccessUrl = (id: string) => safe(invoke<string>("site_access_url", { id }));
export const openSite = (id: string) => openResolvedBrowserUrl(() => siteAccessUrl(id));
export const updateSite = (site: Partial<Site> & { id: string }) =>
  safe(invoke<Site>("update_site", { site }));
export const deleteSite = (id: string, opts: { hosts?: boolean; certs?: boolean }) =>
  safe(invoke<boolean>("delete_site", { id, ...opts }));
export const startSite = (id: string) => safe(invoke<boolean>("start_site", { id }));
export const stopSite = (id: string) => safe(invoke<boolean>("stop_site", { id }));

export interface SiteNetworkInfo {
  server: "nginx" | "apache" | "caddy";
  enabled: boolean;
  running: boolean;
  affectedSites: string[];
  addresses: { interface: string; address: string; listening: boolean }[];
  accessUrl: string | null;
  localCa: boolean;
}
export const siteNetworkInfo = (id: string) => safe(invoke<SiteNetworkInfo>("site_network_info", { id }));
export const siteNetworkApply = (id: string, server: SiteNetworkInfo["server"], enabled: boolean) =>
  safe(invoke<boolean>("site_network_apply", { id, server, enabled }));

/* hosts / 证书 */
export const readHosts = () => safe(invoke<HostsEntry[]>("read_hosts"));
export const readHostsFile = () => safe(invoke<HostsFile>("read_hosts_file"));
export const saveHostsFile = (content: string, expectedContent: string) =>
  safe(invoke<HostsFile>("save_hosts_file", { content, expectedContent }));
export const applyHosts = (entries: HostsEntry[], expectedEntries?: HostsEntry[]) =>
  safe(invoke<boolean>("apply_hosts", { entries, expectedEntries }));
export const listCerts = () => safe(invoke<CertRecord[]>("list_certs"));
export const issueCert = (domain: string, sans: string[] = []) =>
  safe(invoke<CertRecord>("issue_cert", { domain, sans }));
export const trustCa = () => safe(invoke<boolean>("trust_ca"));
export const deleteLocalCert = (id: string) => safe(invoke<boolean>("delete_local_cert", { id }));
/** 按当前站点重建 hosts（保留用户手动条目） */
export const rebuildHosts = () => safe(invoke<boolean>("rebuild_hosts"));
/** 补齐缺失/过期的站点证书，返回重新签发的域名 */
export const reissueSiteCerts = () => safe(invoke<string[]>("reissue_site_certs"));

/* 证书自动化（ACME 签发 / 定时续签 / 多平台部署） */
export const certAutoList = () => safe(invoke<CertAutomation[]>("certauto_list"));
export const certAutoSave = (a: CertAutomation) =>
  safe(invoke<CertAutomation>("certauto_save", { a }));
export const certAutoDelete = (id: string) =>
  safe(invoke<boolean>("certauto_delete", { id }));
export const certAutoSetEnabled = (id: string, enabled: boolean) =>
  safe(invoke<CertAutomation>("certauto_set_enabled", { id, enabled }));
/** 立即签发/续签：同步跑完整 ACME 流程（约 1–2 分钟），前端要提示等待 */
export const certAutoIssue = (id: string) =>
  safe(invoke<CertAutomation>("certauto_issue", { id }));
export const certAutoRetryDeploy = (id: string) =>
  safe(invoke<CertAutomation>("certauto_retry_deploy", { id }));
export const certDeployProbeSsh = (host: string, port: number) =>
  safe(invoke<{ host: string; port: number; fingerprint: string }>("certdeploy_probe_ssh", { host, port }));


/* 网站证书监控 */
export const certMonitorList = () => safe(invoke<CertMonitor[]>("certmonitor_list"));
export interface MonitorNotificationSettings { kind: string; url: string }
export const certMonitorNotificationGet = () => safe(invoke<MonitorNotificationSettings>("certmonitor_notification_get"));
export const certMonitorNotificationSave = (settings: MonitorNotificationSettings) =>
  safe(invoke<MonitorNotificationSettings>("certmonitor_notification_save", { settings }));
export const certMonitorAdd = (m: CertMonitor) =>
  safe(invoke<CertMonitor>("certmonitor_add", { m }));
export const certMonitorDelete = (id: string) =>
  safe(invoke<boolean>("certmonitor_delete", { id }));
/** 同步做一次 TLS 握手刷新到期时间 */
export const certMonitorCheck = (id: string) =>
  safe(invoke<CertMonitor>("certmonitor_check", { id }));
/** 导出本机证书为 PFX (PKCS#12)，返回保存路径；导入证书使用 imported:<id> 标识。 */
export const certExportPfx = (certId: string, password: string, outPath: string) =>
  safe(invoke<string>("cert_export_pfx", { certId, password, outPath }));
/** 导出 DER（二进制 X.509） */
export const certExportDer = (certId: string, outPath: string) =>
  safe(invoke<string>("cert_export_der", { certId, outPath }));
/** 导出 JKS（Java Keystore；密码至少 6 位） */
export const certExportJks = (certId: string, password: string, outPath: string) =>
  safe(invoke<string>("cert_export_jks", { certId, password, outPath }));
/** 导出 PEM 打包（证书链+私钥 单文件） */
export const certExportPem = (certId: string, outPath: string) =>
  safe(invoke<string>("cert_export_pem", { certId, outPath }));
/** 从文件夹批量导入证书（certd 输出目录 / 任意一堆 crt+key） */
export interface ImportedCertSummary {
  id: string;
  usable: boolean;
  problem?: string;
  usedBySites: string[];
  certPath: string;
  keyPath: string;
  subject: string;
  sans: string[];
  notBefore: number;
  notAfter: number;
  daysLeft: number;
}
export interface DirImportResult {
  imported: ImportedCertSummary[];
  skipped: string[];
}
export const certImportDir = (dir: string) =>
  safe(invoke<DirImportResult>("cert_import_dir", { dir }));

/* 日志 / 诊断 / 统计 */
export const tailLogs = (id: string, lines = 200) =>
  safe(invoke<LogLine[]>("tail_logs", { id, lines }));
export const diagnosePort = (port: number) =>
  safe(invoke<PortDiagnosis>("diagnose_port", { port }));
/** 全量端口体检：本应用所有待绑定端口 vs 实际占用者 */
export const scanPorts = () => safe(invoke<PortScanEntry[]>("scan_ports"));
/** 端口区间扫描（from == to 即单端口）：返回占用者与归属 */
export const scanPortRange = (from: number, to: number) =>
  safe(invoke<PortRangeScan>("scan_port_range", { from, to }));
/** 结束占用某端口的进程：本应用服务走优雅停止，外部进程直接结束 */
export const closePort = (port: number, expected: ListenerInfo[]) =>
  safe(invoke<ClosePortOutcome>("close_port", { port, expected }));
/** 启动冲突恢复也必须重新核对原占用者，并在确认无监听之后才能重试启动。 */
export async function resolvePortConflict(port: number, pid?: number) {
  const scan = await scanPortRange(port, port);
  const targets = scan.listeners.filter((row) => row.pid === pid);
  if (scan.listeners.length && !targets.length) throw { code: "PORT_TARGET_CHANGED", message: "端口占用者已变化或未记录，请到工具箱重新确认" };
  const outcome = await closePort(port, targets);
  if (!outcome.portFree || outcome.errors.length) throw { code: "PORT_NOT_FREED", message: outcome.errors.join("；") || `端口 ${port} 仍有监听者，请到工具箱检查` };
  return outcome;
}

/* 备份（配置变更前自动生成的 .bak） */
export interface BackupFile {
  name: string;
  path: string;
  sizeBytes: number;
  modifiedAt: number;
  targetPath: string | null;
  restorable: boolean;
  reason: string | null;
}
export interface BackupPreview {
  name: string;
  targetPath: string;
  targetRelative: string;
  currentExists: boolean;
  revision: string;
  backupContent: string | null;
  currentContent: string | null;
  backupSizeBytes: number;
  currentSizeBytes: number;
  changed: boolean;
}
export interface ConfigResetPreview {
  kind: string;
  label: string;
  path: string;
  content: string;
  language: string;
  currentExists: boolean;
  changed: boolean;
  revision: string;
  usedByService: string | null;
}
export const listBackups = () => safe(invoke<BackupFile[]>("list_backups"));
export const previewBackup = (name: string) => safe(invoke<BackupPreview>("preview_backup", { name }));
export const restoreBackup = (name: string, revision: string) => safe(invoke<string>("restore_backup", { name, revision }));
export const configResetPreview = (kind: string) => safe(invoke<ConfigResetPreview>("config_reset_preview", { kind }));
export const configReset = (kind: string, revision: string) => safe(invoke<ConfigResetPreview>("config_reset", { kind, revision }));
export const getSystemStats = () => safe(invoke<SystemStats>("get_system_stats"));

/* 打开外部 */
export const openInBrowser = (input: string): Promise<boolean> => openResolvedBrowserUrl(() => input);

async function openResolvedBrowserUrl(resolve: () => string | Promise<string>): Promise<boolean> {
  if (isDesktop) return safe(invoke<boolean>("open_in_browser", { url: browserUrl(await resolve()) }));
  // 必须在点击的同步阶段打开，不能经过 mock 延迟而丢失浏览器的用户手势。
  // 先隔离空白窗口的 opener，再导航；只有拿到窗口句柄才能识别弹窗被拦截。
  const opened = window.open("about:blank", "_blank");
  if (!opened) throw { code: "BROWSER_OPEN_BLOCKED", message: "浏览器拦截了新窗口，请允许本站弹窗后重试" };
  let url: string;
  try {
    opened.opener = null;
    url = browserUrl(await resolve());
  } catch (error) {
    opened.close();
    throw error;
  }
  try {
    const link = opened.document.createElement("a");
    link.href = url;
    link.rel = "noopener noreferrer";
    opened.document.body.append(link);
    link.click();
  } catch {
    opened.close();
    throw { code: "OPEN_FAILED", message: "浏览器未能打开网页，请重试" };
  }
  return true;
}
export const openInFolder = (path: string) =>
  safe(invoke<boolean>("open_in_folder", { path }));
export const openTerminal = (expectedRevision: string, siteId?: string) =>
  safe(invoke<boolean>("open_terminal", { expectedRevision, siteId }));

/* 数据库 */
export type DatabaseDataDirEngine = DatabaseEngine | "postgresql" | "mongodb" | "redis";
export const databaseDataDir = (engine: DatabaseDataDirEngine, version: string) =>
  safe(invoke<string>("database_data_dir", { engine, version }));
export const serviceDataDir = (serviceId: string) =>
  safe(invoke<string>("service_data_dir", { serviceId }));
export const dbList = (version?: string, engine: DatabaseEngine = "mysql") => safe(invoke<DatabaseInfo[]>("db_list", { version, engine }));
export const dbCreate = (name: string, version?: string, engine: DatabaseEngine = "mysql") => safe(invoke<boolean>("db_create", { name, version, engine }));
export const dbDrop = (name: string, version?: string, engine: DatabaseEngine = "mysql") => safe(invoke<boolean>("db_drop", { name, version, engine }));
export const dbUsers = (version?: string, engine: DatabaseEngine = "mysql") => safe(invoke<DbUserInfo[]>("db_users", { version, engine }));
export interface DatabaseGrantScope { scope: string; label: string; pattern: boolean; protected: boolean; privileges: string[]; grantOption: boolean; extraPrivileges: string[] }
export interface DatabaseGrants { username: string; host: string; scopes: DatabaseGrantScope[]; databases: string[]; available: string[]; partialRevokes: boolean; mariadb: boolean; globalPrivileges: boolean; protected: boolean; revision: string }
export interface DatabaseGrantInput { username: string; host: string; target: string; newDatabase: boolean; privileges: string[]; grantOption: boolean; revision: string }
export const dbGrants = (engine: DatabaseEngine, version: string, username: string, host: string) => safe(invoke<DatabaseGrants>("db_grants", { engine, version, username, host }));
export const dbGrantsSave = (engine: DatabaseEngine, version: string, input: DatabaseGrantInput) => safe(invoke<DatabaseGrants>("db_grants_save", { engine, version, input }));
export const dbCreateUser = (username: string, password: string, database: string, version?: string, engine: DatabaseEngine = "mysql") =>
  safe(invoke<boolean>("db_create_user", { username, password, database, version, engine }));
export interface DatabaseUserPasswordInfo { username: string; host: string; plugins: string[]; targetPlugin: string; supported: boolean; protected: boolean; otherAuthentication: boolean; revision: string }
export interface DatabaseUserDropInfo { username: string; host: string; protected: boolean; dependencies: { kind: "view" | "routine" | "trigger" | "event"; database: string; name: string }[]; moreDependencies: boolean; roleDependents: number; proxyDependents: number; usernameConnections: number; revision: string }
export interface DatabaseUserDropInput { username: string; host: string; confirmation: string; revision: string }
export const dbUserDropInfo = (engine: DatabaseEngine, version: string, username: string, host: string) => safe(invoke<DatabaseUserDropInfo>("db_user_drop_info", { engine, version, username, host }));
export const dbUserDrop = (engine: DatabaseEngine, version: string, input: DatabaseUserDropInput) => safe(invoke<void>("db_user_drop", { engine, version, input }));
export interface DatabaseUserPasswordInput { username: string; host: string; password: string; revision: string }
export const dbUserPasswordInfo = (engine: DatabaseEngine, version: string, username: string, host: string) => safe(invoke<DatabaseUserPasswordInfo>("db_user_password_info", { engine, version, username, host }));
export const dbUserPasswordSave = (engine: DatabaseEngine, version: string, input: DatabaseUserPasswordInput) => safe(invoke<DatabaseUserPasswordInfo>("db_user_password_save", { engine, version, input }));
export const dbResetRootPassword = (newPassword: string, version?: string, useExisting = false, engine: DatabaseEngine = "mysql") =>
  safe(invoke<boolean>("db_reset_root_password", { newPassword, version, useExisting, engine }));
export const dbRootPassword = (version?: string, engine: DatabaseEngine = "mysql") => safe(invoke<string>("db_root_password", { version, engine }));
export interface RedisStats {
  reachable: boolean;
  port: number;
  usedMemoryHuman?: string;
  keys?: number;
  uptimeDays?: number;
  connectedClients?: number;
}
export interface RedisKeyRequest { version: string; database: number; cursor: string; pattern: string; count: number }
export interface RedisKeyInfo { key: string; keyType: string; ttlMs: number }
export interface RedisKeyPage { version: string; database: number; cursor: string; nextCursor: string; pattern: string; items: RedisKeyInfo[] }
export interface RedisKeyPreviewRequest { version: string; database: number; key: string }
export interface RedisKeyPreview { version: string; database: number; key: string; keyType: string; ttlMs: number; memoryBytes?: number; elements?: number; value?: string; valueTruncated: boolean; revision: string }
export type RedisKeyTtlMode = "preserve" | "persist" | "duration";
export interface RedisKeyUpdateRequest { version: string; database: number; key: string; value: string | null; ttlMode: RedisKeyTtlMode; ttlMs: number; revision: string }
export interface RedisKeyUpdateReceipt { version: string; database: number; key: string; updated: boolean }
export interface RedisKeyDeleteReceipt { version: string; database: number; key: string; deleted: number }
export interface RedisConnectionInfo { version: string; username: string; hasPassword: boolean }
export const redisConnection = (version: string) => safe(invoke<RedisConnectionInfo>("redis_connection", { version }));
export const redisSaveConnection = (version: string, credentials: { username: string; password: string }) =>
  safe(invoke<RedisStats>("redis_save_connection", { version, credentials }));
export const redisKeys = (request: RedisKeyRequest) => safe(invoke<RedisKeyPage>("redis_keys", { request }));
export const redisKeyPreview = (request: RedisKeyPreviewRequest) => safe(invoke<RedisKeyPreview>("redis_key_preview", { request }));
export const redisKeyUpdate = (request: RedisKeyUpdateRequest) => safe(invoke<RedisKeyUpdateReceipt>("redis_key_update", { request }));
export const redisKeyDelete = (version: string, database: number, key: string, confirmation: string) =>
  safe(invoke<RedisKeyDeleteReceipt>("redis_key_delete", { request: { version, database, key, confirmation } }));
export const redisFlush = (version: string, database: number, confirmation: string) =>
  safe(invoke<RedisFlushReceipt>("redis_flush", { request: { version, database, confirmation } }));
export const redisSettings = (version: string) => safe(invoke<RedisSettingsView>("redis_settings", { version }));
export const redisPersistence = (version: string) => safe(invoke<RedisPersistence>("redis_persistence", { version }));
export const redisSnapshot = (version: string) => safe(invoke<RedisSnapshotReceipt>("redis_snapshot", { version }));
export const redisBackupList = () => safe(invoke<RedisBackupList>("redis_backup_list"));
export const redisPassword = (version: string) => safe(invoke<RedisPasswordView>("redis_password", { version }));
export const redisPasswordStop = (version: string) => safe(invoke<void>("redis_password_stop", { version }));
export const redisPasswordSave = (version: string, revision: string, password: string, acknowledgeDisable: boolean) => safe(invoke<RedisPasswordSave>("redis_password_save", { version, revision, password, acknowledgeDisable }));
export const redisBackupCreate = (version: string) => safe(invoke<RedisBackup>("redis_backup_create", { version }));
export const redisBackupInspectImport = (source: string) => safe(invoke<RedisImportPreview>("redis_backup_inspect_import", { source }));
export const redisBackupImport = (source: string, revision: string) => safe(invoke<RedisBackup>("redis_backup_import", { source, revision }));
export const redisBackupRemovalPreview = (id: string) => safe(invoke<RedisBackupRemoval>("redis_backup_removal_preview", { id }));
export const redisBackupDelete = (id: string, revision: string) => safe(invoke<void>("redis_backup_delete", { id, revision }));
export const redisBackupExport = (id: string, destination: string) => safe(invoke<string>("redis_backup_export", { id, destination }));
export const redisRestorePreview = (version: string, id: string) => safe(invoke<RedisRestorePreview>("redis_restore_preview", { version, id }));
export const redisBackupRestore = (version: string, id: string, revision: string, confirmation: string) => safe(invoke<RedisRestoreResult>("redis_backup_restore", { version, id, revision, confirmation }));
export const redisSettingsSave = (version: string, revision: string, settings: RedisSettings, acknowledgeDisable: boolean) =>
  safe(invoke<RedisSettingsView>("redis_settings_save", { version, revision, settings, acknowledgeDisable }));
export const redisStats = () => safe(invoke<RedisStats>("redis_stats"));

export interface MemcachedStats {
  reachable: boolean;
  port: number;
  processId: number;
  version: string;
  uptimeSeconds: number;
  currentItems: number;
  totalItems: number;
  bytes: number;
  limitMaxbytes: number;
  currentConnections: number;
  totalConnections: number;
  cmdGet: number;
  cmdSet: number;
  getHits: number;
  getMisses: number;
  evictions: number;
}
export const memcachedStats = () => safe(invoke<MemcachedStats>("memcached_stats"));
export const memcachedFlush = (version: string) => safe(invoke<MemcachedStats>("memcached_flush", { version }));
export const memcachedSettings = (version: string) => safe(invoke<MemcachedSettingsView>("memcached_settings", { version }));
export const memcachedSettingsSave = (version: string, revision: string, settings: MemcachedSettings) =>
  safe(invoke<MemcachedSettingsView>("memcached_settings_save", { version, revision, settings }));

export interface PostgresConnectionInfo {
  version: string; port: number; serverVersion: string; databaseCount: number; sizeBytes: number; passwordRequired: boolean;
}
export const postgresConnection = (version: string) => safe(invoke<PostgresConnectionInfo>("postgres_connection", { version }));
export interface PostgresQueryRequest { database: string; sql: string; confirmed?: boolean }
export interface PostgresQueryResult { columns: string[]; rows: string[][] }
export const postgresQuery = (version: string, request: PostgresQueryRequest) => safe(invoke<PostgresQueryResult>("postgres_query", { version, request }));
export const mongoOverview = (version: string) => safe(invoke<MongoOverview>("mongodb_browse", { version, request: { action: "overview" } }));
export const mongoBackupInspectImport = (source: string) => safe(invoke<MongoImportPreview>("mongodb_backup_inspect_import", { source }));
export const mongoBackupImport = (source: string, database: string, revision: string) => safe(invoke<MongoBackup>("mongodb_backup_import", { source, database, revision }));
export const mongoBackupExport = (id: string, destination: string) => safe(invoke<string>("mongodb_backup_export", { id, destination }));
export const mongoBackupRemovalPreview = (id: string) => safe(invoke<MongoBackupRemoval>("mongodb_backup_removal_preview", { id }));
export const mongoBackupDelete = (id: string, revision: string) => safe(invoke<void>("mongodb_backup_delete", { id, revision }));
export const mongoBackupList = () => safe(invoke<MongoBackupList>("mongodb_backup_list"));
export const mongoBackupCreate = (version: string, database: string) => safe(invoke<MongoBackup>("mongodb_backup_create", { version, database }));
export const mongoRestorePreview = (version: string, id: string, target: string) => safe(invoke<MongoRestorePreview>("mongodb_restore_preview", { version, id, target }));
export const mongoBackupRestore = (version: string, id: string, target: string, revision: string, confirmation: string) => safe(invoke<MongoRestoreResult>("mongodb_backup_restore", { version, id, target, revision, confirmation }));
export const mongoCollections = (version: string, database: string, search: string) => safe(invoke<MongoCollections>("mongodb_browse", { version, request: { action: "collections", database, search } }));
export const mongoDocuments = (version: string, database: string, collection: string, offset: number, limit: number, filter: MongoFilter | null) =>
  safe(invoke<MongoDocuments>("mongodb_browse", { version, request: { action: "documents", database, collection, offset, limit, filter } }));
export const mongoDeleteDocument = (version: string, database: string, collection: string, id: string) =>
  safe(invoke<MongoDocumentDelete>("mongodb_browse", { version, request: { action: "deleteDocument", database, collection, id, confirmed: true } }));
export const mongoDatabaseDeletePreview = (version: string, database: string) => safe(invoke<MongoDatabaseDeletePreview>("mongodb_database_delete_preview", { version, database }));
export const mongoDatabaseDelete = (version: string, database: string, revision: string, confirmation: string) => safe(invoke<void>("mongodb_database_delete", { version, database, revision, confirmation }));
export const postgresPassword = (version: string) => safe(invoke<string>("postgres_password", { version }));
export const postgresSetPassword = (version: string, password: string, useExisting: boolean, enablePasswordAuth: boolean) =>
  safe(invoke<void>("postgres_set_password", { version, password, useExisting, enablePasswordAuth }));
export interface PostgresDatabaseInfo { oid: number; name: string; owner: string; encoding: string; sizeBytes: number; protected: boolean; allowConnections: boolean }
export interface PostgresRoleInfo { oid: number; name: string; canLogin: boolean; connectionLimit: number; superuser: boolean; createDb: boolean; createRole: boolean; replication: boolean; bypassRls: boolean; protected: boolean; databases: string[] }
export interface PostgresRoleAccess { oid: number; name: string; canLogin: boolean; connectionLimit: number; activeConnections: number; protected: boolean; revision: string }
export interface PostgresRoleAccessInput { oid: number; name: string; canLogin: boolean; connectionLimit: number; revision: string; confirmRestriction: boolean }
export const postgresRoleAccess = (version: string, name: string, oid: number) => safe(invoke<PostgresRoleAccess>("postgres_role_access", { version, name, oid }));
export const postgresRoleAccessSave = (version: string, input: PostgresRoleAccessInput) => safe(invoke<PostgresRoleAccess>("postgres_role_access_save", { version, input }));
export const postgresDatabases = (version: string) => safe(invoke<PostgresDatabaseInfo[]>("postgres_databases", { version }));
export const postgresRoles = (version: string) => safe(invoke<PostgresRoleInfo[]>("postgres_roles", { version }));
export const postgresCreateDatabase = (version: string, name: string, owner: string) => safe(invoke<void>("postgres_create_database", { version, name, owner }));
export const postgresDropDatabase = (version: string, name: string, oid: number) => safe(invoke<void>("postgres_drop_database", { version, name, oid }));
export const postgresCreateRole = (version: string, name: string, password: string) => safe(invoke<void>("postgres_create_role", { version, name, password }));
export const postgresSetRolePassword = (version: string, name: string, oid: number, password: string) => safe(invoke<void>("postgres_set_role_password", { version, name, oid, password }));
export const postgresDropRole = (version: string, name: string, oid: number) => safe(invoke<void>("postgres_drop_role", { version, name, oid }));
export type PostgresBackupProgress = import("@nsb/schema").DbBackupProgress & { operationId: string };
export const postgresBackupList = () => safe(invoke<DbBackupFile[]>("postgres_backup_list"));
export const postgresBackupDir = () => safe(invoke<string>("postgres_backup_dir"));
export const postgresBackupDump = (version: string, name: string, oid: number, operationId: string) => safe(invoke<string>("postgres_backup_dump", { version, name, oid, operationId }));
export const postgresBackupRestore = (version: string, path: string, name: string, owner: string, trusted: boolean, operationId: string) => safe(invoke<void>("postgres_backup_restore", { version, path, name, owner, trusted, operationId }));
export const postgresBackupDelete = (name: string) => safe(invoke<void>("postgres_backup_delete", { name }));
export interface PostgresReplaceInput { path: string; name: string; oid: number; owner: string; confirmedName: string; trusted: boolean }
export interface PostgresReplaceResult { database: string; previousDatabase: string; safetyBackup: string }
export const postgresBackupReplace = (version: string, input: PostgresReplaceInput, operationId: string) => safe(invoke<PostgresReplaceResult>("postgres_backup_replace", { version, input, operationId }));
export interface BackupPlanConfig { enabled: boolean; frequency: "daily" | "weekly" | "monthly"; time: string; weekday: number; monthDay: number; keep: number }
export interface BackupPlan { config: BackupPlanConfig; nextAt: number | null; lastRunAt: number | null; finishedAt: number | null; state: string; message: string; files: string[] }
export type PostgresPlanConfig = BackupPlanConfig;
export type PostgresPlan = BackupPlan;
export const dbBackupPlan = (engine: DatabaseEngine, version: string) => safe(invoke<BackupPlan>("db_backup_plan", { engine, version }));
export const dbBackupPlanSave = (engine: DatabaseEngine, version: string, config: BackupPlanConfig) => safe(invoke<BackupPlan>("db_backup_plan_save", { engine, version, config }));
export const dbBackupPlanRun = (engine: DatabaseEngine, version: string) => safe(invoke<BackupPlan>("db_backup_plan_run", { engine, version }));
export const mongoAuthStatus = (version: string) => safe(invoke<MongoAuthView>("mongodb_auth_status", { version }));
export const mongoAuthConnection = (version: string, revision: string, credentials: MongoCredentials) => safe(invoke<MongoAuthView>("mongodb_auth_connection", { version, revision, credentials }));
export const mongoAuthApply = (version: string, input: MongoAuthApply) => safe(invoke<MongoAuthView>("mongodb_auth_apply", { version, input }));
export const mongoAuthPassword = (version: string, revision: string, password: string) => safe(invoke<MongoAuthView>("mongodb_auth_password", { version, revision, password }));
export const mongoAuthReset = (version: string, revision: string, password: string) => safe(invoke<MongoAuthView>("mongodb_auth_reset", { version, revision, password }));
export const mongoBackupPlan = (version: string) => safe(invoke<BackupPlan>("mongodb_backup_plan", { version }));
export const mongoBackupPlanSave = (version: string, config: BackupPlanConfig) => safe(invoke<BackupPlan>("mongodb_backup_plan_save", { version, config }));
export const mongoBackupPlanRun = (version: string) => safe(invoke<BackupPlan>("mongodb_backup_plan_run", { version }));
export const postgresBackupPlan = (version: string) => safe(invoke<PostgresPlan>("postgres_backup_plan", { version }));
export const postgresBackupPlanSave = (version: string, config: PostgresPlanConfig) => safe(invoke<PostgresPlan>("postgres_backup_plan_save", { version, config }));
export const postgresBackupPlanRun = (version: string) => safe(invoke<PostgresPlan>("postgres_backup_plan_run", { version }));

/* PHP 扩展 */
export const phpExtensions = (version: string) =>
  safe(invoke<PhpExtensionView>("php_extensions", { version }));
export const setPhpExtension = (version: string, name: string, enabled: boolean) =>
  safe(invoke<PhpExtensionChange>("set_php_extension", { version, name, enabled }));
export const setPhpIniToggle = (version: string, key: string, value: boolean) =>
  safe(invoke<boolean>("set_php_ini_toggle", { version, key, value }));

/* Xdebug */
export const xdebugStatus = (version: string) =>
  safe(invoke<XdebugStatus>("xdebug_status", { version }));
export const xdebugSetup = (input: {
  version: string;
  mode?: string;
  clientPort?: number;
  dllPath?: string | null;
}) => safe(invoke<XdebugSetupResult>("xdebug_setup", { input }));
export const xdebugToggle = (version: string, enabled: boolean, mode: string, port: number) =>
  safe(invoke<string[]>("xdebug_toggle", { version, enabled, mode, port }));

/* 数据库备份 / 还原 */
export const dbBackupList = () => safe(invoke<DbBackupFile[]>("db_backup_list"));
export const dbBackupDir = () => safe(invoke<string>("db_backup_dir"));
export const dbBackupDump = (databases: string[], outName?: string, version?: string, engine: DatabaseEngine = "mysql") =>
  safe(invoke<string>("db_backup_dump", { databases, outName: outName ?? null, version, engine }));
export const dbBackupRestore = (path: string, safetyBackup = true, version?: string, database?: string, engine: DatabaseEngine = "mysql") =>
  safe(invoke<DbRestoreResult>("db_backup_restore", { path, safetyBackup, version, database, engine }));
export const dbBackupDelete = (path: string) =>
  safe(invoke<boolean>("db_backup_delete", { path }));

/* 服务看门狗 */
export const watchdogStatus = () => safe(invoke<WatchdogStatus>("watchdog_status"));
export const watchdogSetEnabled = (enabled: boolean) =>
  safe(invoke<boolean>("watchdog_set_enabled", { enabled }));
export const watchdogReset = (id: string) => safe(invoke<boolean>("watchdog_reset", { id }));

/* 项目扫描 */
export const projectPlatformCheck = (target: { project?: string; siteId?: string }, version: string, includeDev: boolean) =>
  safe(invoke<ProjectPlatformReport>("project_platform_check", { ...target, version, includeDev }));
export const projectPhpCompatibility = (project: string) =>
  safe(invoke<ProjectPhpCompatibility>("project_php_compatibility", { project }));
export const scanProjects = (root: string) =>
  safe(invoke<ScannedProject[]>("scan_projects", { root }));

/* 配置文件编辑 */
export const configList = () => safe(invoke<ConfigFileInfo[]>("config_list"));
export const configRead = (kind: string) => safe(invoke<string>("config_read", { kind }));
export const configValidate = (kind: string, content: string) =>
  safe(invoke<ConfigValidation>("config_validate", { kind, content }));
export const configSave = (kind: string, content: string, force = false, expectedContent?: string) =>
  safe(invoke<ConfigValidation>("config_save", { kind, content, force, expectedContent }));
export const configBackups = (kind?: string) => safe(invoke<ConfigBackup[]>("config_backups", { kind }));
export const configRollback = (name: string, kind?: string, expectedContent?: string, preview?: Pick<BackupPreview, "targetPath" | "revision">) =>
  safe(invoke<boolean>("config_rollback", { name, kind, expectedContent, expectedPath: preview?.targetPath, revision: preview?.revision }));
export const configApply = (kind: string, expectedPath: string, expectedContent: string, serviceId: string, revision: string, restart: boolean) =>
  safe(invoke<boolean>("config_apply", { kind, expectedPath, expectedContent, serviceId, revision, start: !restart, restart }));

/* 证书体检 */
export const certHealth = () => safe(invoke<CertReport>("cert_health"));
export const certImport = (certPath: string, keyPath: string) =>
  safe(invoke<ImportedCert>("cert_import", { certPath, keyPath }));
export const certImportedList = () => safe(invoke<ImportedCert[]>("cert_imported_list"));
export const siteCertificateChoices = () => safe(invoke<SiteCertificateChoice[]>("site_certificate_choices"));
export const certImportedDelete = (certPath: string) =>
  safe(invoke<boolean>("cert_imported_delete", { certPath }));
export const certImportedReplace = (id: string, certPath: string, keyPath: string) =>
  safe(invoke<ImportedCert>("cert_imported_replace", { id, certPath, keyPath }));

/* 站点 .env */
export interface SiteFileScope { root: string; revision: string; excluded: string[] }
export interface SiteFileBackup {
  name: string; path: string; sizeBytes: number; createdAt: number; files: number;
  originalBytes: number; root: string; excluded: string[]; restorable: boolean; error?: string | null; automatic: boolean;
}
export interface SiteFilePlan { status: BackupPlan; project: boolean; excludeGenerated: boolean; scope: SiteFileScope | null; revision: string }
export const siteFilesPlan = (id: string) => safe(invoke<SiteFilePlan>("site_files_plan", { id }));
export const siteFilesPlanSave = (id: string, config: BackupPlanConfig, project: boolean, excludeGenerated: boolean, expectedRevision: string, scopeRevision: string | null, confirmed: boolean) =>
  safe(invoke<SiteFilePlan>("site_files_plan_save", { id, config, project, excludeGenerated, expectedRevision, scopeRevision, confirmed }));
export const siteFilesPlanRun = (id: string, operationId: string) => safe(invoke<SiteFilePlan>("site_files_plan_run", { id, operationId }));
export interface SiteFileProgress { operationId: string; siteId: string; phase: string; files: number; bytes: number }
export const siteFilesScope = (id: string, project: boolean, excludeGenerated: boolean) =>
  safe(invoke<SiteFileScope>("site_files_scope", { id, project, excludeGenerated }));
export const siteFilesList = (id: string) => safe(invoke<SiteFileBackup[]>("site_files_list", { id }));
export const siteFilesCreate = (id: string, project: boolean, excludeGenerated: boolean, revision: string, confirmed: boolean, operationId: string) =>
  safe(invoke<SiteFileBackup>("site_files_create", { id, project, excludeGenerated, revision, confirmed, operationId }));
export interface SiteFileRestorePreview {
  archive: SiteFileBackup; parent: string; revision: string; sha256: string; verifiedAt: number;
  entries: { path: string; directory: boolean; size: number }[]; totalEntries: number;
}
export const siteFilesInspectRestore = (id: string, name: string, parent: string | null, operationId: string) =>
  safe(invoke<SiteFileRestorePreview>("site_files_inspect_restore", { id, name, parent, operationId }));
export const siteFilesRestore = (id: string, name: string, parent: string | null, revision: string, trusted: boolean, operationId: string) =>
  safe(invoke<string>("site_files_restore", { id, name, parent, revision, trusted, operationId }));
export const siteFilesDelete = (id: string, name: string) => safe(invoke<void>("site_files_delete", { id, name }));

export interface SiteFileImportPreview {
  sourcePath: string; sourceSiteId: string; targetName: string; targetRoot: string;
  archive: SiteFileBackup; revision: string;
}
export const siteFilesInspectImport = (id: string, source: string, operationId: string) =>
  safe(invoke<SiteFileImportPreview>("site_files_inspect_import", { id, source, operationId }));
export const siteFilesImport = (id: string, source: string, revision: string, confirmed: boolean, operationId: string) =>
  safe(invoke<SiteFileBackup>("site_files_import", { id, source, revision, confirmed, operationId }));

export interface SiteFileEntry { name: string; path: string; directory: boolean; sizeBytes: number; modifiedAt: number }
export interface SiteDirectory { siteId: string; root: string; current: string; parent?: string | null; revision: string; entries: SiteFileEntry[] }
export interface SiteTextFile { siteId: string; path: string; sizeBytes: number; revision: string; content: string }
export const siteDirectory = (id: string, current?: string) =>
  safe(invoke<SiteDirectory>("site_directory", { id, current: current || null }));
export const siteFileRead = (id: string, path: string) =>
  safe(invoke<SiteTextFile>("site_file_read", { id, path }));
export const siteFileWrite = (id: string, path: string, content: string, expectedRevision: string) =>
  safe(invoke<SiteTextFile>("site_file_write", { id, path, content, expectedRevision }));
export interface SiteFileDeleteReceipt { siteId: string; path: string; directory: boolean }
export const siteFileDelete = (id: string, path: string, confirmation: string) =>
  safe(invoke<SiteFileDeleteReceipt>("site_file_delete", { id, path, confirmation }));
export interface SiteFileCreateReceipt { siteId: string; path: string; directory: boolean }
export const siteFileCreate = (id: string, path: string, directory: boolean) =>
  safe(invoke<SiteFileCreateReceipt>("site_file_create", { id, path, directory }));
export interface SiteFileRenameReceipt { siteId: string; from: string; path: string; directory: boolean }
export const siteFileRename = (id: string, path: string, newPath: string) =>
  safe(invoke<SiteFileRenameReceipt>("site_file_rename", { id, path, newPath }));
export interface SiteFileUploadReceipt { siteId: string; path: string; sizeBytes: number }
export const siteFileUpload = (id: string, source: string, path: string) =>
  safe(invoke<SiteFileUploadReceipt>("site_file_upload", { id, source, path }));
export interface SiteFileDownloadReceipt { siteId: string; path: string; destination: string; sizeBytes: number }
export const siteFileDownload = (id: string, path: string, destination: string) =>
  safe(invoke<SiteFileDownloadReceipt>("site_file_download", { id, path, destination }));

export const envRead = (siteId: string, fileName = ".env") => safe(invoke<EnvFileView>("env_read", { siteId, fileName }));
export const envSave = (siteId: string, changes: [string, string][], expectedRevision: string, fileName = ".env") =>
  safe(invoke<EnvFileView>("env_save", { siteId, changes, expectedRevision, fileName }));
export const envPreviewDb = (siteId: string, expectedRevision: string, fileName = ".env") =>
  safe(invoke<[string, string][]>("env_preview_db", { siteId, expectedRevision, fileName }));
export const envRestorePreview = (siteId: string, fileName: string, expectedRevision: string) =>
  safe(invoke<EnvRestorePreview>("env_restore_preview", { siteId, fileName, expectedRevision }));
export const envRestore = (siteId: string, fileName: string, expectedRevision: string, expectedBackupRevision: string) =>
  safe(invoke<EnvFileView>("env_restore", { siteId, fileName, expectedRevision, expectedBackupRevision }));
export const envApplyDb = (siteId: string) =>
  safe(invoke<string[]>("env_apply_db", { siteId }));

/* 诊断包 */
export const diagnosticsBuild = () => safe(invoke<DiagnosticsBundle>("diagnostics_build"));
export const diagnosticsSave = (bundle: DiagnosticsBundle) => safe(invoke<string>("diagnostics_save", { bundle }));

/* 环境体检 */
export const healthCheck = () => safe(invoke<HealthReport>("health_check"));

/* 批量服务操作 */
export const bulkStart = (targets: BulkTarget[]) => safe(invoke<BulkReport>("bulk_start", { targets }));
export const bulkStop = (targets: BulkTarget[]) => safe(invoke<BulkReport>("bulk_stop", { targets }));
export const ADMINER_CONSOLE_ID = "adminer-console";
export const stopAllServices = (targets: BulkTarget[]) => safe(invoke<BulkReport>("tray_stop_all", { targets }));
export const bulkRestart = (targets: BulkTarget[]) => safe(invoke<BulkReport>("bulk_restart", { targets }));
export const bulkSummary = (ids: string[]) =>
  safe(invoke<BulkSelectionSummary>("bulk_summary", { ids }));

/* 批量站点操作 */
export const sitesStartMany = (ids: string[]) =>
  safe(invoke<SiteBulkReport>("sites_start_many", { ids }));
export const sitesStopMany = (ids: string[]) =>
  safe(invoke<SiteBulkReport>("sites_stop_many", { ids }));

/* 日志导出 */
export const logExport = (serviceId: string, content: string, suggestedName?: string) =>
  safe(invoke<string>("log_export", { serviceId, content, suggestedName: suggestedName ?? null }));

/* 工具链镜像源 */
export const toolMirrors = () => safe(invoke<ToolMirrorStatus[]>("tool_mirrors"));
export const toolMirrorSet = (manager: string, url: string) =>
  safe(invoke<boolean>("tool_mirror_set", { manager, url }));
export const toolMirrorReset = (manager: string) =>
  safe(invoke<boolean>("tool_mirror_reset", { manager }));

/* 代理（Clash/mihomo） */
export const proxyStatus = () => safe(invoke<ProxyStatusInfo>("proxy_status"));
export const proxyStart = () => safe(invoke<boolean>("proxy_start"));
export const proxyStop = () => safe(invoke<boolean>("proxy_stop"));
export const proxySetSystem = (enabled: boolean) =>
  safe(invoke<boolean>("proxy_set_system", { enabled }));
export const proxySetMode = (mode: "rule" | "global" | "direct") =>
  safe(invoke<boolean>("proxy_set_mode", { mode }));
export const proxyProfiles = () => safe(invoke<ProxyProfile[]>("proxy_profiles"));
export const proxyImport = (name: string, url: string) =>
  safe(invoke<ProxyProfile>("proxy_import", { name, url }));
export const proxyActivateProfile = (id: string) =>
  safe(invoke<boolean>("proxy_activate_profile", { id }));
export const proxyDeleteProfile = (id: string) =>
  safe(invoke<boolean>("proxy_delete_profile", { id }));
export const proxyNodes = () => safe(invoke<ProxyGroupView[]>("proxy_nodes"));
export const proxySelectNode = (group: string, node: string) =>
  safe(invoke<boolean>("proxy_select_node", { group, node }));
export const proxyDelayTest = (node: string) =>
  safe(invoke<number>("proxy_delay_test", { node }));

/** mihomo 实时连接（GET /connections 直通） */
export interface ProxyConnection {
  id: string;
  upload: number;
  download: number;
  start: string;
  chains: string[];
  metadata?: {
    network?: string;
    type?: string;
    host?: string;
    destinationIP?: string;
    destinationPort?: string;
    sourceIP?: string;
  };
}
export interface ProxyConnectionsInfo {
  downloadTotal?: number;
  uploadTotal?: number;
  connections?: ProxyConnection[] | null;
}
export const proxyConnections = () =>
  safe(invoke<ProxyConnectionsInfo>("proxy_connections"));
/** 重新拉取订阅并覆盖原文件（激活中的订阅会自动重写主配置并重启内核） */
export const proxyUpdateProfile = (id: string) =>
  safe(invoke<boolean>("proxy_update_profile", { id }));

/* ================= 工具箱扩展（计划任务 / 快速隧道 / Ollama / Adminer） ================= */

export interface CronJob {
  id: string;
  name: string;
  command: string;
  intervalMin: number;
  enabled: boolean;
  createdAt: number;
  lastRunAt?: number | null;
  lastExit?: string | null;
  lastOutput?: string | null;
}
export const cronJobs = () => safe(invoke<CronJob[]>("cron_jobs"));
export const cronSave = (job: CronJob) =>
  safe(invoke<boolean>("cron_save", { job }));
export const cronDelete = (id: string) =>
  safe(invoke<boolean>("cron_delete", { id }));
export const cronSetEnabled = (id: string, enabled: boolean) =>
  safe(invoke<boolean>("cron_set_enabled", { id, enabled }));
export const cronRunNow = (id: string) =>
  safe(invoke<CronJob>("cron_run_now", { id }));
export const cronStop = (id: string) =>
  safe(invoke<boolean>("cron_stop", { id }));

export interface TunnelInfo {
  id: string;
  port: number;
  url?: string | null;
  startedAt: number;
  alive: boolean;
  state: "starting" | "connected" | "reconnecting" | "failed" | "stopped";
  target: string;
  siteId?: string | null;
  error?: string | null;
  logs: string[];
  localReachable?: boolean | null;
}
export const tunnelStart = (port: number) =>
  safe(invoke<TunnelInfo>("tunnel_start", { port }));
export const tunnelList = () => safe(invoke<TunnelInfo[]>("tunnel_list"));
export const tunnelStop = (id: string) =>
  safe(invoke<boolean>("tunnel_stop", { id }));
export const tunnelStartSite = (id: string) => safe(invoke<TunnelInfo>("tunnel_start_site", { id }));
export const tunnelRemove = (id: string) => safe(invoke<boolean>("tunnel_remove", { id }));

export interface OllamaModelRow {
  name: string;
  digest: string;
  size: number;
  modified: string;
  parameters: string;
  quantization: string;
}
export interface OllamaPullStatus {
  id: string;
  name: string;
  state: "pulling" | "cancelling" | "succeeded" | "failed" | "cancelled";
  phase: string;
  digest?: string | null;
  completed?: number | null;
  total?: number | null;
  error?: string | null;
  startedAt: number;
  endedAt?: number | null;
}
export const ollamaModels = () =>
  safe(invoke<OllamaModelRow[]>("ollama_models"));
export const ollamaDelete = (name: string) =>
  safe(invoke<boolean>("ollama_delete", { name }));
export const ollamaPull = (name: string) =>
  safe(invoke<OllamaPullStatus>("ollama_pull", { name }));
export const ollamaPullStatus = () => safe(invoke<OllamaPullStatus | null>("ollama_pull_status"));
export const ollamaCancelPull = (id: string) => safe(invoke<boolean>("ollama_cancel_pull", { id }));

export interface AdminerStatus { revision: string; packageId?: string; databaseServiceId?: string | null; port: number; file: string; url: string; phpVersion: string; adminerVersion: string }
export const adminerStart = (packageId: "adminer" | "phpmyadmin" = "adminer", targetServiceId?: string) => safe(invoke<AdminerStatus>("adminer_start", { package: packageId, targetServiceId }));
export const adminerStatus = () => safe(invoke<AdminerStatus | null>("adminer_status"));
export const adminerStop = () => safe(invoke<boolean>("adminer_stop"));

/* 环境变量注入（PATH） */
export const terminalEnvironment = (siteId?: string) => safe(invoke<TerminalEnvironment>("terminal_environment", { siteId }));
export const projectRuntimeVersions = (siteId: string) => safe(invoke<ProjectRuntimeVersions>("project_runtime_versions", { siteId }));
export const saveProjectRuntimeVersions = (siteId: string, versions: Record<string, string>, expectedRevision: string) =>
  safe(invoke<ProjectRuntimeVersions>("save_project_runtime_versions", { siteId, versions, expectedRevision }));
export const pathenvStatus = () => safe(invoke<PathEnvStatus>("pathenv_status"));
export const pathenvSetEnabled = (enabled: boolean) =>
  safe(invoke<PathEnvStatus>("pathenv_set_enabled", { enabled }));
export const pathenvSetSelected = (ids: string[]) =>
  safe(invoke<PathEnvStatus>("pathenv_set_selected", { ids }));
export const pathenvSetVersion = (id: string, version: string, selected: boolean) =>
  safe(invoke<PathEnvStatus>("pathenv_set_version", { id, version, selected }));
export const pathenvReapply = () => safe(invoke<PathEnvStatus>("pathenv_reapply"));

/* 设置 */
export const getSettings = () => safe(invoke<AppSettings>("get_settings"));
export const getAutostartStatus = () => safe(invoke<boolean>("get_autostart_status"));
export const startupStackStatus = () => safe(invoke<StartupStackStatus>("startup_stack_status"));
export const getStartStackOnLaunch = () => safe(invoke<string>("get_start_stack_on_launch"));
export const setSetting = (key: string, value: unknown) =>
  safe(invoke<boolean>("set_setting", { key, value }));
/** 覆盖单个端口；port = null 表示恢复档位默认 */
export const setPortOverride = (key: string, port: number | null) =>
  safe(invoke<boolean>("set_port_override", { key, port }));
export const getAppVersion = () => safe(invoke<string>("get_app_version"));
export const getDataDir = () => safe(invoke<string>("get_data_dir"));
export interface IntegrationTool {
  path: string;
  available: boolean;
  error: { code: string; message: string; hint?: string; detail?: string } | null;
}
export interface IntegrationTools {
  platform: "windows" | "macos" | "linux";
  dataDir: string;
  cli: IntegrationTool;
  mcp: IntegrationTool;
}
export const getIntegrationTools = () => safe(invoke<IntegrationTools>("get_integration_tools"));
export interface McpConnectionReport {
  version: string;
  protocol: string;
  toolCount: number;
  serviceCount: number;
  elapsedMs: number;
}
export const checkMcpConnection = () => safe(invoke<McpConnectionReport>("check_mcp_connection"));
export interface McpClientStatus {
  id: string;
  name: string;
  path: string;
  status: "unavailable" | "missing" | "connected" | "different" | "error";
  revision: string | null;
  error: IntegrationTool["error"];
}
export interface McpClientUpdate {
  client: McpClientStatus;
  changed: boolean;
  backupPath: string | null;
}
export const getMcpClients = () => safe(invoke<McpClientStatus[]>("get_mcp_clients"));
export const configureMcpClient = (id: string, action: "connect" | "remove", revision: string, replace = false) =>
  safe(invoke<McpClientUpdate>("configure_mcp_client", { id, action, revision, replace }));
export interface DataDirMigration {
  path: string;
  files: number;
  bytes: number;
  rewrittenFiles: number;
}
export const migrateDataDir = (path: string) =>
  safe(invoke<DataDirMigration>("migrate_data_dir", { path }));
export const pendingDataDirMigration = () => safe(invoke<DataDirMigration | null>("pending_data_dir_migration"));
export const cancelDataDirMigration = () => safe(invoke<boolean>("cancel_data_dir_migration"));
export const restartApp = (dataDir?: string) => safe(invoke<boolean>("restart_app", { dataDir: dataDir ?? null }));
export const frontendReady = () => safe(invoke<boolean>("frontend_ready"));
export const checkUpdates = () => safe(invoke<UpdateCheckResult>("check_updates"));

/** 拉取远端套件清单（设置项 manifestUrl）并落盘为快照；下次启动生效 */
export const refreshRemoteManifest = (url?: string) =>
  safe(
    invoke<{ revision: number; packages: number; path: string; takesEffect: "restart" }>(
      "refresh_remote_manifest",
      { url: url ?? null }
    )
  );
export interface ManifestStatus {
  bundledRevision: number;
  bundledPackages: number;
  effectiveRevision: number;
  effectivePackages: number;
  remoteActive: boolean;
  userModules: { file: string; valid: boolean }[];
}
export const manifestStatus = () => safe(invoke<ManifestStatus>("manifest_status"));
/** 删除远端清单快照，回退到内置清单；下次启动生效 */
export const resetRemoteManifest = () => safe(invoke<boolean>("reset_remote_manifest"));

/** 在线下载更新包；进度通过 `update://progress` 事件回报 */
export const downloadUpdate = (url: string, version: string, assetName?: string | null) =>
  safe(invoke<DownloadUpdateResult>("download_update", { url, version, assetName: assetName ?? null }));
/** 就地安装已下载的更新包（Windows 拉起安装器 / macOS 挂载 dmg），随后应用退出 */
export const installUpdate = (path: string) => safe(invoke<boolean>("install_update", { path }));
/** 打开更新包下载目录 */
export const openUpdateDir = () => safe(invoke<boolean>("open_update_dir"));

export const quitApp = () => safe(invoke<boolean>("quit_app"));

/* 配置导入/导出 */
export const exportConfig = (path: string) => safe(invoke<number>("export_config", { path }));
export interface ConfigImportReport {
  sites: number;
  skippedSites: number;
  settings: number;
  proxyProfiles: number;
  stacks: number;
  certAutomations: number;
  certMonitors: number;
  missingPackages: string[];
  warnings?: string[];
}
export const importConfig = (path: string) => safe(invoke<ConfigImportReport>("import_config", { path }));
/** 拖拽导入：WebView 拿不到文件真实路径，读文本交给后端解析 */
export const importConfigText = (json: string) =>
  safe(invoke<ConfigImportReport>("import_config_text", { json }));

export const exportLog = (id: string, dest: string) =>
  safe(invoke<number>("export_log", { id, dest }));

export interface ConfigCheck {
  kind: string;
  name: string;
  path: string | null;
  method: "native" | "readability" | "tcp" | "none";
  ok: boolean;
  status: "ok" | "warning" | "fail" | "skipped";
  detail: string;
  checkedAt: number;
}
export const validateConfigs = (only?: string[]) => safe(invoke<ConfigCheck[]>("validate_configs", { only: only ?? null }));

/* hosts 文件导入/导出用的纯文本读写 */
export const readTextFile = (path: string) => safe(invoke<string>("read_text_file", { path }));
export const writeTextFile = (path: string, content: string) =>
  safe(invoke<boolean>("write_text_file", { path, content }));

/* ===== 从其它环境（FlyEnv/phpStudy/ServBay/XAMPP）迁移 MySQL ===== */
export interface SourceDb {
  name: string;
  sizeKb?: number;
}
export interface DatabaseImportReport {
  imported: string[];
  failed: [string, string][];
}
export const migrateListSource = (host: string, port: number, user: string, password: string, version?: string, engine: DatabaseEngine = "mysql") =>
  safe(invoke<SourceDb[]>("migrate_list_source", { host, port, user, password, version, engine }));
export const migrateImport = (
  host: string, port: number, user: string, password: string, databases: string[], version?: string, engine: DatabaseEngine = "mysql"
) => safe(invoke<DatabaseImportReport>("migrate_import", { host, port, user, password, databases, version, engine }));

/* ===== DNS 一键接管（本地域名解析配套） ===== */
export const dnsInterfaces = () => safe(invoke<string[]>("dns_interfaces"));
export interface DnsConfiguration { interfaceId: string; automatic: boolean; servers: string[] }
export interface DnsInterfaceStatus { current: DnsConfiguration; backup: DnsConfiguration | null; local: boolean }
export const dnsStatusOf = (name: string) => safe(invoke<DnsInterfaceStatus>("dns_status_of", { name }));
export const dnsTakeover = (name: string) => safe(invoke<boolean>("dns_takeover", { name }));
export const dnsRestore = (name: string, automatic = false) => safe(invoke<boolean>("dns_restore", { name, automatic }));

export const fullLog = (id: string) => safe(invoke<string>("full_log", { id }));

export interface AssistantCall { id: string; type: "function"; function: { name: string; arguments: string } }
export interface AssistantMessage { role: "user" | "assistant" | "tool"; content: string | null; tool_calls?: AssistantCall[]; tool_call_id?: string }
export type AssistantReasoning = "default" | "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
export interface AssistantConnection { endpoint: string; model: string; apiKey: string; reasoningEffort?: AssistantReasoning; customInstructions?: string }
export interface AssistantApproval { token: string; title: string; detail: string }
export interface AssistantToolReply { result: string | null; approval: AssistantApproval | null }
export const assistantChat = (connection: AssistantConnection, messages: AssistantMessage[]) =>
  safe(invoke<AssistantMessage>("assistant_chat", { request: { ...connection, messages } }));
export const assistantModels = (connection: AssistantConnection) =>
  safe(invoke<string[]>("assistant_models", { request: { endpoint: connection.endpoint, apiKey: connection.apiKey } }));
export const assistantTool = (name: string, args: unknown) =>
  safe(invoke<AssistantToolReply>("assistant_tool", { name, args }));
export const assistantConfirm = (token: string, approved: boolean) =>
  safe(invoke<AssistantToolReply>("assistant_confirm", { token, approved }));

export interface DatabaseGrid { columns: string[]; rows: (string | null)[][] }
export interface DatabaseFilter { column: string; operator: "eq" | "ne" | "contains" | "gt" | "gte" | "lt" | "lte" | "null" | "not_null"; value?: string }
export interface DatabaseWorkspaceRequest { database: string; action: "tables" | "schema" | "rows" | "sql" | "update"; table?: string; offset?: number; sql?: string; confirmed?: boolean; column?: string; value?: string | null; original?: (string | null)[]; pageSize?: number; filters?: DatabaseFilter[]; sortColumn?: string; descending?: boolean }
export const databaseWorkspace = (engine: DatabaseEngine, version: string, request: DatabaseWorkspaceRequest) => safe(invoke<DatabaseGrid[]>("db_workspace", { engine, version, request }));
