package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"sort"
	"strings"
	"time"

	"niceenv/manifest"
)

type Catalog struct {
	Revision    int              `json:"revision"`
	Updated     string           `json:"updated"`
	Packages    []map[string]any `json:"packages"`
	legacyRedis map[string]any
}

// An upgrade can still have a cached manifest, installed snapshots and stack
// references. Ignore retired packages without deleting the user's files.
func retiredPackage(key string) bool {
	id, _, _ := strings.Cut(key, "@")
	return strings.EqualFold(strings.TrimSpace(id), "mihomo")
}

func activePackageRows(rows []map[string]any) []map[string]any {
	return slices.DeleteFunc(rows, func(row map[string]any) bool {
		id, _ := row["id"].(string)
		return retiredPackage(id)
	})
}

func compatible(entry map[string]any) bool {
	if id, _ := entry["id"].(string); retiredPackage(id) {
		return false
	}
	osName := runtime.GOOS
	if osName == "darwin" {
		osName = "macos"
	}
	arch := runtime.GOARCH
	if arch == "amd64" {
		arch = "x64"
	}
	for field, desired := range map[string]string{"os": osName, "arch": arch} {
		values, _ := entry[field].([]any)
		if len(values) == 0 {
			continue
		}
		found := false
		for _, v := range values {
			if v == desired {
				found = true
				break
			}
		}
		if !found {
			return false
		}
	}
	return true
}

func canonicalVersion(version string) string { return strings.TrimLeft(version, "vV") }

// Older online installs copied the template's display version into the snapshot.
// Repair version suffixes only; keep product names and unversioned labels intact.
var packageLabelVersion = regexp.MustCompile(` (v*)([0-9]+(?:\.[0-9]+)*(?:[-+][a-zA-Z0-9.+-]+)?|RELEASE\.[0-9TZ-]+)( LTS)?$`)

func packageLabel(name, version string) string {
	match := packageLabelVersion.FindStringSubmatch(name)
	if match == nil || version == "" {
		return name
	}
	value := canonicalVersion(version)
	prefix := strings.TrimSuffix(name, match[0]) + " "
	if match[1] != "" {
		prefix += "v"
	}
	if value == match[2] || strings.HasPrefix(value, match[2]+".") {
		return prefix + match[2] + match[3]
	}
	return prefix + value
}

func packageKey(entry map[string]any) string {
	id, _ := entry["id"].(string)
	version, _ := entry["version"].(string)
	return id + "@" + canonicalVersion(version)
}

func loadCatalog(home string) (Catalog, error) {
	file := "packages.win.json"
	if runtime.GOOS == "darwin" {
		file = "packages.mac.json"
	}
	if runtime.GOOS != "windows" && runtime.GOOS != "darwin" {
		return Catalog{}, &AppError{Code: "PLATFORM_UNSUPPORTED", Message: "当前套件清单只支持 Windows 和 macOS"}
	}
	data, err := manifest.Files.ReadFile(file)
	if err != nil {
		return Catalog{}, err
	}
	var result Catalog
	if err = json.Unmarshal(data, &result); err != nil {
		return result, err
	}
	layers := []string{filepath.Join(home, "etc", "manifest.json")}
	users, err := globUnder(home, "user-modules/*.json")
	if err != nil {
		return result, err
	}
	sort.Strings(users)
	layers = append(layers, users...)
	entries := map[string]map[string]any{}
	order := []string{}
	merge := func(packages []map[string]any) {
		for _, entry := range packages {
			if !compatible(entry) {
				continue
			}
			id, _ := entry["id"].(string)
			version, _ := entry["version"].(string)
			if !safePart(id) || !safePart(version) || canonicalVersion(version) == "" {
				continue
			}
			// Older manifests paired a fixed checksum with the rolling dist URL.
			if id == "rust" && entry["url"] == rustupLatestURL && safePart(canonicalVersion(version)) {
				entry["url"] = rustupArchiveURL(canonicalVersion(version))
			}
			key := packageKey(entry)
			if _, found := entries[key]; !found {
				order = append(order, key)
			}
			entries[key] = entry
		}
	}
	merge(result.Packages)
	// Pre-0.2.164 Windows installs recorded this exact archive as 5.0.14.
	// Only reuse the bundled definition, never an override or a nearby version.
	if runtime.GOOS == "windows" {
		if redis := entries["redis@5.0.14.1"]; redis["entry"] == "redis-server.exe" && redis["sha256"] == "018ea18a35876383cbb5f4cd0258adfc87747cf9d619bce1cf73a2e36f720ccf" {
			result.legacyRedis = redis
		}
	}
	for _, path := range layers {
		layer, valid := readManifestLayer(path)
		if !valid {
			// Invalid optional layers are reported by manifest_status. They must
			// not replace working bundled packages or prevent desktop startup.
			continue
		}
		merge(layer.Packages)
		if layer.Revision > result.Revision {
			result.Revision, result.Updated = layer.Revision, layer.Updated
		}
	}
	result.Packages = make([]map[string]any, 0, len(order))
	for _, key := range order {
		result.Packages = append(result.Packages, entries[key])
	}
	return result, nil
}

func installedSnapshot(dir, key string) map[string]any {
	path := filepath.Join(dir, ".niceenv-package.json")
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > 1024*1024 {
		return nil
	}
	data, err := os.ReadFile(path)
	var snapshot map[string]any
	if err != nil || json.Unmarshal(data, &snapshot) != nil || packageKey(snapshot) != key {
		return nil
	}
	return snapshot
}

func (c *Core) installedDefinition(dir, key string) map[string]any {
	snapshot := installedSnapshot(dir, key)
	if snapshot != nil || key != "redis@5.0.14" || c.catalog.legacyRedis == nil {
		return snapshot
	}
	info, err := os.Lstat(filepath.Join(dir, "redis-server.exe"))
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
		return nil
	}
	legacy := maps.Clone(c.catalog.legacyRedis)
	legacy["version"] = "5.0.14"
	return legacy
}

func (c *Core) installedManifest(dir, id, version string) (map[string]any, error) {
	key := id + "@" + canonicalVersion(version)
	if snapshot := c.installedDefinition(dir, key); snapshot != nil {
		return snapshot, nil
	}
	entry, err := c.findPackage(key)
	if err != nil {
		return nil, missingPackageEntry(id, version)
	}
	return entry, nil
}

func (c *Core) registerCatalog() {
	c.handle("list_packages", func(ctx context.Context, _ json.RawMessage) (any, error) { return c.packageViews(ctx) })
	c.handle("set_active_version", func(ctx context.Context, data json.RawMessage) (any, error) {
		if !c.services.lifecycle.TryLock() {
			return nil, serviceBusy()
		}
		defer c.services.lifecycle.Unlock()
		args, err := decode[struct {
			ID      string `json:"id"`
			Version string `json:"version"`
		}](data)
		if err != nil {
			return nil, err
		}
		if args.ID == "" || args.Version == "" {
			return nil, invalid("套件和版本不能为空")
		}
		if retiredPackage(args.ID) || !safePart(args.ID) || !safePart(args.Version) {
			return nil, invalid("套件或版本标识无效")
		}
		var selected, category, dir string
		err = c.Store.db.QueryRowContext(ctx, `SELECT version,category,install_path FROM installed
			WHERE id=? AND ltrim(version, 'vV')=? ORDER BY version=? DESC, version LIMIT 1`,
			args.ID, canonicalVersion(args.Version), args.Version).Scan(&selected, &category, &dir)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, &AppError{Code: "PACKAGE_NOT_INSTALLED", Message: "该版本尚未安装，不能切换"}
		}
		if err != nil {
			return nil, err
		}
		// A versioned service has its own entry and port. Changing the default
		// does not replace it; a live unversioned entry must stay on its version.
		c.services.mu.RLock()
		entry := c.services.entries[args.ID]
		busy := entry != nil && entry.child != nil && canonicalVersion(entry.status.Version) != canonicalVersion(selected)
		c.services.mu.RUnlock()
		if busy {
			return nil, &AppError{Code: "SERVICE_BUSY", Message: "服务运行中，请停止后再切换版本"}
		}
		// Validate before persisting the choice, including when PATH sync is off.
		p := Package{ID: args.ID, Version: selected, Category: category, Install: &Installation{Version: selected, InstallPath: dir}}
		manifest, err := c.installedManifest(dir, args.ID, selected)
		if err != nil {
			return nil, err
		}
		p.Entry, _ = manifest["entry"].(string)
		if err := checkPackageEntry(dir, packagePath(dir, p.Entry), args.ID, selected, manifest["run"] != nil); err != nil {
			return nil, err
		}
		if projectRuntimePackage(p) {
			if _, err := runtimeDirectory(p); err != nil {
				return nil, &AppError{Code: "TERMINAL_RUNTIME_UNAVAILABLE", Message: runtimeLabel(p) + " " + selected + " 无法切换：" + publicError(err).Message}
			}
		}
		key := "active" + args.ID + "Version"
		previous, existed, err := c.Store.setting(ctx, key)
		if err != nil {
			return nil, err
		}
		if err = c.Store.saveSetting(ctx, key, selected); err != nil {
			return nil, err
		}
		err = c.refreshServices(ctx)
		if err == nil {
			err = c.syncPath(ctx)
		}
		if err != nil {
			recovery, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			var rollbackErr error
			if existed {
				rollbackErr = c.Store.saveSetting(recovery, key, previous)
			} else {
				_, rollbackErr = c.Store.db.ExecContext(recovery, "DELETE FROM settings WHERE key=?", key)
			}
			rollbackErr = errors.Join(rollbackErr, c.refreshServices(recovery))
			if rollbackErr != nil {
				return nil, &AppError{Code: "VERSION_RECOVERY_REQUIRED", Message: "版本切换失败，恢复原选择时出现错误", Detail: errors.Join(err, rollbackErr).Error()}
			}
			return nil, err
		}
		return true, nil
	})
}

func (c *Core) packageViews(ctx context.Context) ([]map[string]any, error) {
	installed, err := c.Store.tableRows(ctx, `SELECT id,version,category,install_path AS installPath,config_path AS configPath,installed_at AS installedAt FROM installed ORDER BY id,version`, nil, nil)
	if err != nil {
		return nil, err
	}
	// Clone the immutable startup catalog; callers never mutate shared maps.
	data, err := json.Marshal(c.catalog.Packages)
	if err != nil {
		return nil, err
	}
	var entries []map[string]any
	if err = json.Unmarshal(data, &entries); err != nil {
		return nil, err
	}
	indices := map[string]int{}
	for i, entry := range entries {
		indices[packageKey(entry)] = i
	}
	active := map[string]string{}
	installations := map[string]map[string]any{}
	for _, record := range activePackageRows(installed) {
		id := record["id"].(string)
		version := record["version"].(string)
		key := id + "@" + canonicalVersion(version)
		installations[key] = record
		if active[id] == "" || newerVersion(version, active[id]) {
			active[id] = version
		}
		snapshot := c.installedDefinition(record["installPath"].(string), key)
		index, found := indices[key]
		if snapshot != nil {
			if name, ok := snapshot["displayName"].(string); ok {
				snapshot["displayName"] = packageLabel(name, version)
			}
			// Older snapshots may omit presentation metadata. Keep their exact
			// executable/run definition; only fill missing display fields.
			defaults := map[string]any{"displayName": id, "description": "已安装的历史版本", "os": []any{}, "arch": []any{}, "sizeBytes": float64(0)}
			for field, fallback := range defaults {
				if snapshot[field] != nil {
					continue
				}
				if found && entries[index][field] != nil {
					fallback = entries[index][field]
				}
				snapshot[field] = fallback
			}
			if found {
				entries[index] = snapshot
			} else {
				indices[key] = len(entries)
				entries = append(entries, snapshot)
			}
		} else if !found {
			indices[key] = len(entries)
			entries = append(entries, map[string]any{"id": id, "version": version, "category": record["category"], "displayName": id, "description": "已安装的历史版本，缺少运行描述", "kind": "binary", "os": []string{}, "arch": []string{}, "entry": "", "url": "", "sizeBytes": 0})
		}
	}
	for id := range active {
		selected, found, err := c.Store.setting(ctx, "active"+id+"Version")
		if err != nil {
			return nil, err
		}
		if found {
			if _, installed := installations[id+"@"+canonicalVersion(selected)]; installed {
				active[id] = selected
			}
		}
	}
	versions := map[string][]string{}
	for _, entry := range entries {
		id, _ := entry["id"].(string)
		version, _ := entry["version"].(string)
		versions[id] = append(versions[id], canonicalVersion(version))
	}
	for _, values := range versions {
		sort.Slice(values, func(i, j int) bool { return newerVersion(values[i], values[j]) })
	}
	for _, entry := range entries {
		id, _ := entry["id"].(string)
		version, _ := entry["version"].(string)
		entry["active"] = active[id] != "" && canonicalVersion(active[id]) == canonicalVersion(version)
		entry["availableVersions"] = versions[id]
		if installation, ok := installations[packageKey(entry)]; ok {
			entry["install"] = map[string]any{"version": installation["version"], "installPath": Path(installation["installPath"].(string)), "configPath": Path(installation["configPath"].(string)), "installedAt": installation["installedAt"]}
		}
	}
	return entries, nil
}
