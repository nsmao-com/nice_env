package core

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"niceenv/internal/process"
)

type RunSpec struct {
	Args             []string          `json:"args"`
	Cwd              string            `json:"cwd"`
	Env              map[string]string `json:"env"`
	Health           string            `json:"health"`
	HealthTimeoutSec int               `json:"healthTimeoutSec"`
	ConfigFile       string            `json:"configFile"`
	ConfigTemplate   string            `json:"configTemplate"`
	StopArgs         []string          `json:"stopArgs"`
	InitArgs         []string          `json:"initArgs"`
	InitMarker       string            `json:"initMarker"`
	InitBin          string            `json:"initBin"`
	InitDirs         []string          `json:"initDirs"`
	SingleInstance   *bool             `json:"singleInstance"`
	DataDir          string            `json:"dataDir"`
	Requires         []string          `json:"requires"`
}
type Package struct {
	ID           string        `json:"id"`
	Version      string        `json:"version"`
	Category     string        `json:"category"`
	DisplayName  string        `json:"displayName"`
	Entry        string        `json:"entry"`
	DefaultPort  int           `json:"defaultPort"`
	Run          *RunSpec      `json:"run"`
	Active       bool          `json:"active"`
	Install      *Installation `json:"install"`
	RedisOpenSSL *redisOpenSSL `json:"redisOpenSSL,omitempty"`
}
type Installation struct {
	Version     string `json:"version"`
	InstallPath string `json:"installPath"`
	ConfigPath  string `json:"configPath"`
	InstalledAt int64  `json:"installedAt"`
}
type ServiceStatus struct {
	ID              string    `json:"id"`
	Label           string    `json:"label"`
	State           string    `json:"state"`
	PIDs            []int     `json:"pids"`
	Port            int       `json:"port,omitempty"`
	Version         string    `json:"version,omitempty"`
	UptimeSec       int64     `json:"uptimeSec,omitempty"`
	LastError       *AppError `json:"lastError,omitempty"`
	LogFile         Path      `json:"logFile,omitempty"`
	Category        string    `json:"category,omitempty"`
	AutoStart       bool      `json:"autoStart"`
	Requires        []string  `json:"requires"`
	MissingRequires []string  `json:"missingRequires"`
}
type serviceEntry struct {
	status        ServiceStatus // guarded by serviceManager.mu
	pkg           Package
	child         *process.Child
	cancel        context.CancelFunc
	done          chan struct{}
	started       time.Time
	revision      string
	resolved      *resolvedService
	application   *Site
	watch         serviceWatch // guarded by serviceManager.mu
	mongoRecovery bool         // guarded by serviceManager.lifecycle; never persisted
}
type serviceManager struct {
	lifecycle sync.RWMutex // mutations use TryLock; environment previews share TryRLock
	mu        sync.RWMutex
	entries   map[string]*serviceEntry
	history   []ServiceHistory
	closing   bool
	wg        sync.WaitGroup
}
type ServiceHistory struct {
	TS        int64  `json:"ts"`
	ServiceID string `json:"serviceId"`
	Detail    string `json:"detail"`
}

var packagePart = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,127}$`)

func safePart(value string) bool {
	return packagePart.MatchString(value) && !strings.HasSuffix(value, ".") && !strings.Contains(value, "..")
}

// Reject traversal instead of silently changing the meaning of a manifest path.
func relativePath(root, relative string) (string, error) {
	relative = strings.ReplaceAll(relative, `\`, "/")
	if relative == "" || strings.HasPrefix(relative, "/") || strings.ContainsAny(relative, ":\x00") {
		return "", invalid("套件相对路径无效")
	}
	for _, part := range strings.Split(relative, "/") {
		if part == ".." {
			return "", invalid("套件路径不能越过托管目录")
		}
	}
	return filepath.Join(root, filepath.FromSlash(relative)), nil
}

func (c *Core) initializeServices(ctx context.Context) error {
	c.services.entries = map[string]*serviceEntry{}
	c.services.history = []ServiceHistory{}
	return c.refreshServices(ctx)
}

// Only called while lifecycle operations are serialized. No refresh is done by
// list_service_status, so opening a page never walks files or all OS processes.
func (c *Core) refreshServices(ctx context.Context) error {
	views, err := c.packageViews(ctx)
	if err != nil {
		return err
	}
	data, err := json.Marshal(views)
	if err != nil {
		return err
	}
	var packages []Package
	if err = json.Unmarshal(data, &packages); err != nil {
		return err
	}
	auto := map[string]bool{}
	text, _, err := c.Store.setting(ctx, "autoStartServices")
	if err != nil {
		return err
	}
	var ids []string
	if text != "" && json.Unmarshal([]byte(text), &ids) == nil {
		for _, id := range ids {
			auto[id] = true
		}
	}
	installed := map[string]bool{}
	for _, p := range packages {
		if p.Install != nil {
			installed[p.ID] = true
		}
	}
	next := map[string]*serviceEntry{}
	preferences, err := c.servicePortPreferences(ctx)
	if err != nil {
		return err
	}
	for _, p := range packages {
		if p.Install == nil || p.Run == nil {
			continue
		}
		if !safePart(p.ID) || !safePart(p.Version) {
			return invalid("已安装套件标识或版本无效")
		}
		// Installed packages can retain an older launch snapshot. Upgrade only
		// exact built-in defaults without mutating the shared package record.
		if p.ID == "etcd" && len(p.Run.Env) == 0 && slices.Equal(p.Run.Args, []string{"--data-dir", "{data}", "--listen-client-urls", "http://127.0.0.1:{port}", "--advertise-client-urls", "http://127.0.0.1:{port}"}) {
			run := *p.Run
			run.Args = append(slices.Clone(run.Args), "--listen-peer-urls", "http://127.0.0.1:{port+1}", "--initial-advertise-peer-urls", "http://127.0.0.1:{port+1}", "--initial-cluster", "default=http://127.0.0.1:{port+1}")
			p.Run = &run
		}
		if p.ID == "rustfs" && slices.Equal(p.Run.Args, []string{"server", "--address", ":{port}", "--console-enable", "--console-address", ":{port+1}", "."}) {
			run := *p.Run
			run.Args = slices.Clone(run.Args)
			run.Args[2], run.Args[5] = "127.0.0.1:{port}", "127.0.0.1:{port+1}"
			p.Run = &run
		}
		id := p.ID
		multi := isMySQLEngine(p.ID) || p.ID == "php" || p.Run.SingleInstance != nil && !*p.Run.SingleInstance
		if multi {
			id += "@" + p.Version
		} else if !p.Active {
			continue
		}
		port, portErr := preferences.port(id, p)
		requires := append([]string{}, p.Run.Requires...)
		missing := []string{}
		for _, dep := range requires {
			if !installed[dep] {
				missing = append(missing, dep)
			}
		}
		status := ServiceStatus{ID: id, Label: p.DisplayName, State: "stopped", PIDs: []int{}, Port: port, Version: p.Version, Category: p.Category, AutoStart: auto[id], Requires: requires, MissingRequires: missing, LogFile: Path(filepath.Join(c.Home, "logs", strings.ReplaceAll(id, "@", "_"), "out.log"))}
		if portErr != nil {
			status.State = "error"
			status.LastError = publicError(portErr)
		}
		revision, err := newID("service")
		if err != nil {
			return err
		}
		next[id] = &serviceEntry{status: status, pkg: p, revision: revision}
	}
	sites, err := c.sites(ctx)
	if err != nil {
		return err
	}
	for _, site := range sites {
		if site.Runtime.Application == nil {
			continue
		}
		entry, err := c.siteApplicationEntry(site)
		if err != nil {
			return err
		}
		next[entry.status.ID] = entry
	}
	c.services.mu.Lock()
	defer c.services.mu.Unlock()
	if installed["php"] {
		planPHPPools(next, c.services.entries, preferences)
	}
	for id, old := range c.services.entries {
		if old.child != nil || old.status.State == "starting" || old.status.State == "stopping" {
			next[id] = old // the running version and port are immutable
		} else if candidate := next[id]; candidate != nil && candidate.status.Version == old.status.Version {
			if old.status.Port != candidate.status.Port || old.status.Label != candidate.status.Label {
				old.revision = candidate.revision
			}
			old.pkg = candidate.pkg
			old.application = candidate.application
			old.status.Label = candidate.status.Label
			old.status.AutoStart = candidate.status.AutoStart
			if candidate.status.LastError != nil {
				old.status.State, old.status.LastError = candidate.status.State, candidate.status.LastError
			} else if last := old.status.LastError; last != nil && old.status.State == "error" && old.status.Port != candidate.status.Port {
				// The previous bind failure describes the old port only. Preserve
				// configuration and process failures until an actual retry.
				switch last.Code {
				case "PORT_IN_USE", "PORT_OWNED_ELSEWHERE", "SERVICE_PORT_UNVERIFIED", "BAD_PORT", "PHP_POOL_PORT_CONFLICT", "NO_FREE_PORT":
					old.status.State, old.status.LastError = "stopped", nil
				}
			}
			old.status.Port = candidate.status.Port
			old.status.Requires = candidate.status.Requires
			old.status.MissingRequires = candidate.status.MissingRequires
			next[id] = old
		}
	}
	c.services.entries = next
	return nil
}

func publicError(err error) *AppError {
	var result AppError
	_ = json.Unmarshal(MarshalError(err), &result)
	return &result
}
func cloneStatus(e *serviceEntry) ServiceStatus {
	s := e.status
	s.PIDs = append([]int{}, s.PIDs...)
	s.Requires = append([]string{}, s.Requires...)
	s.MissingRequires = append([]string{}, s.MissingRequires...)
	if e.child != nil && !e.started.IsZero() {
		s.UptimeSec = max(0, int64(time.Since(e.started).Seconds()))
	}
	return s
}
func (c *Core) serviceStatuses() []ServiceStatus {
	c.services.mu.RLock()
	defer c.services.mu.RUnlock()
	result := make([]ServiceStatus, 0, len(c.services.entries))
	for _, e := range c.services.entries {
		result = append(result, cloneStatus(e))
	}
	sort.Slice(result, func(i, j int) bool { return result[i].ID < result[j].ID })
	return result
}
func (c *Core) serviceEntry(id, expected string) (*serviceEntry, error) {
	c.services.mu.RLock()
	defer c.services.mu.RUnlock()
	if c.services.closing {
		return nil, &AppError{Code: "SERVICE_SHUTDOWN", Message: "应用正在退出"}
	}
	e := c.services.entries[id]
	if e == nil {
		return nil, &AppError{Code: "UNKNOWN_SERVICE", Message: "服务未安装或已卸载，请刷新列表"}
	}
	if expected != "" && canonicalVersion(expected) != canonicalVersion(e.status.Version) {
		return nil, &AppError{Code: "SERVICE_TARGET_CHANGED", Message: "服务版本已变化，请刷新后重试"}
	}
	return e, nil
}

type servicePortPreferences struct {
	settings map[string]string
	assigned map[string]int
}

// Read one consistent plan per refresh instead of querying settings and
// assignments separately for every installed service.
func (c *Core) servicePortPreferences(ctx context.Context) (servicePortPreferences, error) {
	plan := servicePortPreferences{settings: map[string]string{}, assigned: map[string]int{}}
	rows, err := c.Store.db.QueryContext(ctx, `SELECT key, value, NULL FROM settings WHERE key='portProfile' OR key GLOB 'portOverride.*'
		UNION ALL SELECT service_id, '', base_port FROM port_assign`)
	if err != nil {
		return plan, err
	}
	defer rows.Close()
	for rows.Next() {
		var key, value string
		var port *int
		if err := rows.Scan(&key, &value, &port); err != nil {
			return plan, err
		}
		if port == nil {
			plan.settings[key] = value
		} else {
			plan.assigned[key] = *port
		}
	}
	return plan, rows.Err()
}

func (plan servicePortPreferences) port(id string, p Package) (int, error) {
	for _, name := range portOverrideKeys(id, p.ID) {
		if value, found := plan.settings["portOverride."+name]; found {
			port, err := strconv.Atoi(value)
			if err != nil || port < 1 || port > 65535 {
				return 0, &AppError{Code: "BAD_PORT", Message: "服务端口配置无效"}
			}
			return port, nil
		}
	}
	if assigned, ok := plan.assigned[id]; ok {
		if assigned < 1 || assigned > 65535 {
			return 0, &AppError{Code: "BAD_PORT", Message: "保存的服务端口无效"}
		}
		return assigned, nil
	}
	profile := plan.settings["portProfile"]
	standard := map[string]int{"nginx": 80, "apache": 8080, "caddy": 8080, "mysql": 3306, "redis": 6379, "postgresql": 5432, "mongodb": 27017}
	safe := map[string]int{"nginx": 8080, "apache": 8180, "caddy": 28080, "mysql": 23306, "redis": 26379, "postgresql": 25432, "mongodb": 28017}
	if profile == "safe" {
		if port, ok := safe[p.ID]; ok {
			return port, nil
		}
	} else if port, ok := standard[p.ID]; ok {
		return port, nil
	}
	if p.DefaultPort < 0 || p.DefaultPort > 65535 {
		return 0, invalid("清单端口超出范围")
	}
	return p.DefaultPort, nil
}

func portOverrideKeys(id, pkg string) []string {
	key := map[string]string{"nginx": "http", "apache": "apacheHttp", "postgresql": "postgres"}[pkg]
	if key == "" {
		key = pkg
	}
	keys := []string{id}
	if key != id {
		keys = append(keys, key)
	}
	return keys
}

func (c *Core) servicePortOverride(ctx context.Context, id, pkg string) (string, bool, error) {
	for _, name := range portOverrideKeys(id, pkg) {
		value, found, err := c.Store.setting(ctx, "portOverride."+name)
		if err != nil || found {
			return value, found, err
		}
	}
	return "", false, nil
}

// Refuse symlink/reparse redirection for paths written by service preparation.
func managedDirectory(home, path string) error {
	rel, err := filepath.Rel(DisplayPath(home), DisplayPath(path))
	if err != nil || !filepath.IsLocal(rel) {
		return invalid("服务目录超出应用数据目录")
	}
	current := home
	for _, part := range strings.Split(rel, string(filepath.Separator)) {
		current = filepath.Join(current, part)
		info, err := os.Lstat(current)
		if os.IsNotExist(err) {
			if err = os.Mkdir(current, 0700); err != nil && !os.IsExist(err) {
				return err
			}
			// Concurrent read requests may prepare the same directory. Recheck
			// its type and resolved boundary even when another request created it.
			info, err = os.Lstat(current)
		}
		if err != nil {
			return err
		}
		if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
			return invalid("服务目录包含链接或非目录文件")
		}
		resolved, err := filepath.EvalSymlinks(current)
		if err != nil {
			return err
		}
		if !pathWithin(home, resolved) {
			return invalid("服务目录重定向到应用目录之外")
		}
	}
	return nil
}
