package core

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
)

type environmentSite struct {
	Domains []string `json:"domains"`
	Root    Path     `json:"rootDir"`
	Server  string   `json:"server"`
	PHP     string   `json:"php"`
	Proxy   string   `json:"proxy"`
	HTTPS   bool     `json:"https"`
	Rewrite string   `json:"rewrite"`
	Issue   string   `json:"issue"`
}

type environmentScan struct {
	Root     Path              `json:"root"`
	Sites    []environmentSite `json:"sites"`
	Ports    []int             `json:"ports"`
	Packages []string          `json:"packages"`
	Skipped  int               `json:"skipped"`
}

var environmentPackage = regexp.MustCompile(`(?i)^(nginx|apache|caddy|php|mysql|mariadb|postgresql|redis|nodejs|node|python|composer|mongodb|memcached)[-_ ]v?([0-9]+(?:\.[0-9]+){1,3})$`)

// Only suggest packages with an explicit version. Installation always uses
// the NiceEnv catalog, never an executable or download URL from the source.
func environmentPackages(root, source string) []string {
	base := filepath.Join(root, "package")
	if source == "FlyEnv" {
		base = filepath.Join(filepath.Dir(root), "app")
	}
	list := func(dir string) []os.DirEntry {
		if !plainProjectDirectory(dir) {
			return nil
		}
		f, err := os.Open(dir)
		if err != nil {
			return nil
		}
		defer f.Close()
		entries, err := f.ReadDir(512)
		if err != nil && err != io.EOF {
			return nil
		}
		return entries
	}
	items := []string{}
	add := func(name string) {
		if m := environmentPackage.FindStringSubmatch(name); m != nil {
			id := strings.ToLower(m[1])
			if id == "nodejs" {
				id = "node"
			}
			items = append(items, id+"@"+m[2])
		}
	}
	for _, entry := range list(base) {
		if !entry.IsDir() {
			continue
		}
		add(entry.Name())
		if source == "ServBay" && environmentPackage.MatchString(entry.Name()+"-0.0") {
			for _, child := range list(filepath.Join(base, entry.Name())) {
				if child.IsDir() {
					add(entry.Name() + "-" + child.Name())
				}
			}
		}
	}
	slices.Sort(items)
	return slices.Compact(items)
}

// FlyEnv still uses the PhpWebStudy profile on existing installations. Read
// only the runtime locations; host.json may be encrypted. Never run source tools.
func environmentRoots(source string) []string {
	var paths []string
	if source == "FlyEnv" {
		if config, err := os.UserConfigDir(); err == nil {
			for _, name := range []string{"FlyEnv", "PhpWebStudy"} {
				profile := filepath.Join(config, name)
				text, err := readConfigText(filepath.Join(profile, "user.json"))
				var pref struct {
					Server map[string]struct {
						Current struct {
							Path Path `json:"path"`
						} `json:"current"`
					} `json:"server"`
				}
				if err == nil && json.Unmarshal([]byte(text), &pref) == nil {
					for _, id := range []string{"nginx", "php", "mysql", "caddy", "apache", "mariadb"} {
						dir := filepath.Dir(DisplayPath(string(pref.Server[id].Current.Path)))
						if strings.EqualFold(filepath.Base(dir), "app") {
							paths = append(paths, filepath.Dir(dir))
						}
					}
				}
				paths = append(paths, profile)
			}
		}
		if home, err := os.UserHomeDir(); err == nil {
			paths = append(paths, filepath.Join(home, "Library", "PhpWebStudy"), filepath.Join(home, "Library", "FlyEnv"))
		}
	} else if runtime.GOOS == "darwin" {
		paths = append(paths, "/Applications/ServBay")
	}
	if runtime.GOOS == "windows" {
		for _, drive := range []string{`C:\`, `D:\`, `E:\`} {
			if source == "ServBay" {
				paths = append(paths, filepath.Join(drive, "ServBay"))
			} else {
				paths = append(paths, filepath.Join(drive, "PhpWebStudy-Data"), filepath.Join(drive, "FlyEnv-Data"), filepath.Join(drive, "FlyEnv"))
			}
		}
	}
	return paths
}

func environmentRoot(source, selected string) string {
	paths := []string{selected}
	if selected == "" {
		paths = environmentRoots(source)
	}
	for _, dir := range paths {
		dir = filepath.Clean(DisplayPath(dir))
		if !filepath.IsAbs(dir) || strings.HasPrefix(filepath.ToSlash(dir), "//") {
			continue
		}
		if source == "FlyEnv" {
			if plainProjectDirectory(filepath.Join(dir, "server")) {
				dir = filepath.Join(dir, "server")
			}
			if plainProjectDirectory(filepath.Join(dir, "vhost")) || (strings.EqualFold(filepath.Base(dir), "server") && plainProjectDirectory(filepath.Join(dir, "www"))) {
				return dir
			}
		} else {
			if strings.EqualFold(filepath.Base(dir), "etc") {
				dir = filepath.Dir(dir)
			}
			if plainProjectDirectory(filepath.Join(dir, "package", "etc")) || plainProjectDirectory(filepath.Join(dir, "etc")) || plainProjectDirectory(filepath.Join(dir, "www")) {
				return dir
			}
		}
	}
	return ""
}

var sourcePort = regexp.MustCompile(`(?im)^\s*port\s*=\s*['"]?([0-9]{1,5})['"]?\s*(?:[#;].*)?$`)

func (c *Core) scanEnvironment(ctx context.Context, raw json.RawMessage) (any, error) {
	in, err := decode[struct {
		Source string `json:"source"`
		Root   Path   `json:"root"`
	}](raw)
	if err != nil {
		return nil, err
	}
	if in.Source != "ServBay" && in.Source != "FlyEnv" {
		return nil, invalid("请选择 FlyEnv 或 ServBay")
	}
	if !c.projectChecks.TryLock() {
		return nil, serviceBusy()
	}
	defer c.projectChecks.Unlock()
	root := environmentRoot(in.Source, string(in.Root))
	if root == "" {
		return nil, invalid("未找到 " + in.Source + " 数据，请手动选择安装目录或数据目录")
	}
	out := environmentScan{Root: Path(root), Sites: []environmentSite{}, Ports: []int{}, Packages: environmentPackages(root, in.Source)}
	etc, web := root, filepath.Join(root, "vhost")
	if in.Source == "ServBay" {
		etc = filepath.Join(root, "etc")
		// ServBay's etc alias normally points to package/etc.
		if plainProjectDirectory(filepath.Join(root, "package", "etc")) {
			etc = filepath.Join(root, "package", "etc")
		}
		web = etc
	}
	// Only scan known config trees. No log/data trees, arbitrary includes or
	// recursive links. Bound both directory listings and total parser input.
	budget, remaining := int64(16<<20), 3000
	var visit func(string, string, int)
	visit = func(dir, kind string, depth int) {
		if !plainProjectDirectory(dir) || ctx.Err() != nil || remaining <= 0 || budget <= 0 {
			return
		}
		f, err := os.Open(dir)
		if err != nil {
			out.Skipped++
			return
		}
		entries, err := f.ReadDir(remaining + 1)
		f.Close()
		if err != nil && err != io.EOF {
			out.Skipped++
			return
		}
		slices.SortFunc(entries, func(a, b os.DirEntry) int { return strings.Compare(a.Name(), b.Name()) })
		for _, entry := range entries {
			if remaining <= 0 || budget <= 0 || ctx.Err() != nil {
				out.Skipped++
				return
			}
			remaining--
			name := strings.ToLower(entry.Name())
			if entry.Type()&os.ModeSymlink != 0 || strings.HasPrefix(name, ".") {
				continue
			}
			p := filepath.Join(dir, entry.Name())
			if entry.IsDir() {
				if depth < 4 && !strings.HasPrefix(name, "data") && !slices.Contains([]string{"logs", "backup", "cache", "temp", "ssl"}, name) {
					visit(p, kind, depth+1)
				}
				continue
			}
			db := kind == "mysql" || kind == "mariadb"
			ext := filepath.Ext(name)
			if db && ext != ".cnf" && ext != ".ini" || !db && ext != ".conf" && !(kind == "caddy" && (name == "caddyfile" || ext == ".caddy" || ext == ".caddyfile")) {
				continue
			}
			info, err := entry.Info()
			if err != nil || !info.Mode().IsRegular() || info.Size() > 1<<20 || info.Size() > budget {
				out.Skipped++
				continue
			}
			budget -= info.Size()
			body, err := readConfigText(p)
			if err != nil {
				out.Skipped++
				continue
			}
			if db {
				for _, m := range sourcePort.FindAllStringSubmatch(body, 16) {
					port, _ := strconv.Atoi(m[1])
					if port > 0 && port <= 65535 && !slices.Contains(out.Ports, port) {
						out.Ports = append(out.Ports, port)
					}
				}
				continue
			}
			sites, err := parseEnvironmentSites(kind, strings.TrimPrefix(body, "\ufeff"))
			if err != nil {
				out.Skipped++
				continue
			}
			for _, site := range sites {
				out.addSite(site)
			}
		}
	}
	for _, kind := range []string{"nginx", "caddy", "apache"} {
		visit(filepath.Join(web, kind), kind, 0)
	}
	for _, kind := range []string{"mysql", "mariadb"} {
		visit(filepath.Join(etc, kind), kind, 0)
	}
	if len(out.Sites) == 0 {
		out.scanWWW(ctx, filepath.Join(root, "www"))
	}
	return out, ctx.Err()
}
