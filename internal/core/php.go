package core

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"

	"niceenv/internal/process"
)

const phpPoolWorkers = 4

func reserveServicePorts(used map[int]bool, e *serviceEntry) {
	ports, err := e.monitoredPorts()
	if err != nil {
		ports = []int{e.status.Port}
	}
	for _, port := range ports {
		used[port] = true
	}
}

// Planning does no socket I/O. Startup additionally checks the actual listeners.
func choosePHPPool(preferred int, fixed bool, used map[int]bool, available func([]int) bool) ([]int, error) {
	pool := func(base int) []int {
		if base < 1 || base > 65535-phpPoolWorkers+1 {
			return nil
		}
		ports := make([]int, phpPoolWorkers)
		for offset := range ports {
			ports[offset] = base + offset
			if used[base+offset] {
				return nil
			}
		}
		if available != nil && !available(ports) {
			return nil
		}
		return ports
	}
	if ports := pool(preferred); ports != nil {
		return ports, nil
	}
	if fixed {
		return nil, &AppError{Code: "PHP_POOL_PORT_CONFLICT", Message: "指定的 PHP 四端口池存在冲突，请调整端口"}
	}
	for base := 9100; base+phpPoolWorkers <= 9200; base += phpPoolWorkers {
		if ports := pool(base); ports != nil {
			return ports, nil
		}
	}
	return nil, &AppError{Code: "NO_FREE_PORT", Message: "PHP 端口池 9100–9199 没有可用的连续四端口"}
}

// Live listeners and explicit settings take precedence, then previously assigned
// pools, then new installations. Uninstalled versions cannot reserve ports.
func planPHPPools(next, current map[string]*serviceEntry, prefs servicePortPreferences) {
	used := map[int]bool{}
	var pending []string
	for id, e := range next {
		if old := current[id]; old != nil && old.child != nil {
			reserveServicePorts(used, old)
		} else if _, fixed := prefs.settings["portOverride."+id]; e.pkg.ID != "php" || fixed || e.status.LastError != nil {
			reserveServicePorts(used, e)
		} else {
			pending = append(pending, id)
		}
	}
	sort.Slice(pending, func(i, j int) bool {
		_, a := prefs.assigned[pending[i]]
		_, b := prefs.assigned[pending[j]]
		if a != b {
			return a
		}
		return pending[i] < pending[j]
	})
	for _, id := range pending {
		e := next[id]
		ports, err := choosePHPPool(e.status.Port, false, used, nil)
		if err != nil {
			e.status.Port, e.status.State, e.status.LastError = 0, "error", publicError(err)
			continue
		}
		e.status.Port = ports[0]
		for _, port := range ports {
			used[port] = true
		}
	}
}

func phpIniQuote(path string) (string, error) {
	value := filepath.ToSlash(DisplayPath(path))
	if strings.ContainsAny(value, "\r\n\x00\"") || strings.Contains(value, "${") {
		return "", invalid("PHP 配置路径含无法安全表达的字符")
	}
	return `"` + value + `"`, nil
}

// Windows PHP reads extension_dir from php.ini as ANSI bytes. Pass the
// generated UTF-8 path through argv instead, leaving custom settings alone.
func phpIniArgs(program, ini string) []string {
	args := []string{"-c", DisplayPath(ini)}
	if runtime.GOOS != "windows" {
		return args
	}
	ext, err := phpIniQuote(filepath.Join(filepath.Dir(program), "ext"))
	if err != nil || strings.IndexFunc(ext, func(r rune) bool { return r > 127 }) < 0 {
		return args
	}
	text, err := readConfigText(ini)
	if err != nil {
		return args
	}
	var value string
	for line := range strings.SplitSeq(text, "\n") {
		key, raw, ok := strings.Cut(line, "=")
		if ok && strings.EqualFold(strings.TrimSpace(key), "extension_dir") {
			value = strings.TrimSpace(raw)
		}
	}
	if value == ext {
		args = append(args, "-d", "extension_dir="+ext)
	}
	return args
}

func (c *Core) preparePHP(ctx context.Context, e *serviceEntry, r *resolvedService) error {
	if err := c.ensurePHPIni(ctx, e, r); err != nil {
		return err
	}
	lockDir := filepath.Join(c.Home, "service-locks")
	unlock, err := process.Lock(filepath.Join(lockDir, "php-pool-allocation.lock"))
	if err != nil {
		return err
	}
	defer unlock()
	used := map[int]bool{}
	c.services.mu.RLock()
	for _, other := range c.services.entries {
		if other != e {
			reserveServicePorts(used, other)
		}
	}
	c.services.mu.RUnlock()
	_, fixed, err := c.Store.setting(ctx, "portOverride."+e.status.ID)
	if err != nil {
		return err
	}
	ports, err := choosePHPPool(r.port, fixed, used, func(ports []int) bool {
		return checkServicePorts(ctx, ports) == nil
	})
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil {
		return err
	}
	base := ports[0]
	if _, err = c.Store.db.ExecContext(ctx, "INSERT INTO port_assign(service_id,base_port) VALUES(?,?) ON CONFLICT(service_id) DO UPDATE SET base_port=excluded.base_port", e.status.ID, base); err != nil {
		return err
	}
	r.port, r.ports = base, ports
	r.env["PHPRC"] = DisplayPath(r.etc)
	r.env["PHP_INI_SCAN_DIR"] = ""
	// A worker exiting after N requests would take its entire owned pool down.
	// Lifecycle and memory recycling are explicit service restarts instead.
	r.env["PHP_FCGI_MAX_REQUESTS"] = "0"
	c.services.mu.Lock()
	e.status.Port = base
	c.services.mu.Unlock()
	return nil
}

func (c *Core) ensurePHPIni(ctx context.Context, e *serviceEntry, r *resolvedService) error {
	// Restored or reset php.ini files can predate the managed session directory.
	if err := managedDirectory(c.Home, filepath.Join(r.data, "sess")); err != nil {
		return err
	}
	path := filepath.Join(r.etc, "php.ini")
	if _, err := readConfigText(path); err == nil {
		return nil
	} else if !os.IsNotExist(err) {
		return err
	}
	text, err := defaultPHPIni(e, r)
	if err != nil {
		return err
	}
	target := configTarget{spec: configSpecs[3], key: "php-ini@" + e.pkg.Version, path: path, program: r.program, version: e.pkg.Version}
	return c.writeConfigExpected(ctx, target, text, nil, true)
}

func defaultPHPIni(e *serviceEntry, r *resolvedService) (string, error) {
	sessionDir := filepath.Join(r.data, "sess")
	values := make([]string, 3)
	for i, path := range []string{filepath.Join(filepath.Dir(r.program), "ext"), filepath.Join(filepath.Dir(r.log), "php_errors.log"), sessionDir} {
		var err error
		values[i], err = phpIniQuote(path)
		if err != nil {
			return "", err
		}
	}
	text := fmt.Sprintf("; NiceEnv managed php.ini (%s)\n[PHP]\nengine=On\nexpose_php=Off\nmemory_limit=256M\nerror_reporting=E_ALL\ndisplay_errors=On\ndisplay_startup_errors=On\nlog_errors=On\nextension_dir=%s\nerror_log=%s\nmax_execution_time=300\nmax_input_time=300\npost_max_size=128M\nupload_max_filesize=128M\ndefault_charset=\"UTF-8\"\ncgi.force_redirect=0\ncgi.fix_pathinfo=1\nfastcgi.impersonate=1\nfastcgi.logging=0\nvariables_order=\"EGPCS\"\nrequest_order=\"GP\"\ndate.timezone=Asia/Shanghai\nopcache.enable=1\nopcache.enable_cli=0\n[Session]\nsession.save_handler=files\nsession.save_path=%s\n[Extensions]\n", e.pkg.Version, values[0], values[1], values[2])
	for _, name := range []string{"curl", "fileinfo", "gd", "gd2", "mbstring", "mysqli", "openssl", "pdo_mysql", "sockets"} {
		for _, filename := range []string{"php_" + name + ".dll", name + ".so"} {
			if info, err := os.Stat(filepath.Join(filepath.Dir(r.program), "ext", filename)); err == nil && info.Mode().IsRegular() {
				text += "extension=" + name + "\n"
				break
			}
		}
	}
	return text, nil
}
