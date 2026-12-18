package core

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"gopkg.in/yaml.v3"
	"niceenv/internal/process"
)

type configSpec struct {
	kind, pkg, file, language, label string
	shared                           bool
}

var (
	nginxSpec    = configSpec{"nginx-main", "nginx", "nginx.conf", "nginx", "Nginx 主配置", true}
	apacheSpec   = configSpec{"apache-conf", "apache", "httpd.conf", "apache", "Apache 主配置", true}
	phpSpec      = configSpec{"php-ini", "php", "php.ini", "ini", "PHP 配置", false}
	mysqlSpec    = configSpec{"mysql-ini", "mysql", "my.ini", "ini", "MySQL 配置", false}
	mariadbSpec  = configSpec{"mariadb-ini", "mariadb", "my.ini", "ini", "MariaDB 配置", false}
	redisSpec    = configSpec{"redis-conf", "redis", "redis.conf", "conf", "Redis 配置", false}
	postgresSpec = configSpec{"postgres-conf", "postgresql", "postgresql.conf", "ini", "PostgreSQL 配置", false}
	mongoSpec    = configSpec{"mongo-conf", "mongodb", "mongod.conf", "yaml", "MongoDB 配置", false}
	qdrantSpec   = configSpec{"qdrant-conf", "qdrant", "config.yaml", "yaml", "Qdrant 配置", false}
	caddySpec    = configSpec{"caddy-conf", "caddy", "Caddyfile", "caddy", "Caddy 配置", false}
)

var configSpecs = []configSpec{nginxSpec, apacheSpec, phpSpec, mysqlSpec, mariadbSpec, redisSpec, postgresSpec, mongoSpec, qdrantSpec, caddySpec}

type configTarget struct {
	spec                        configSpec
	key, path, program, version string
	installRoot                 Path
}
type configIssue struct {
	Line     int    `json:"line"`
	Severity string `json:"severity"`
	Message  string `json:"message"`
}
type configValidation struct {
	OK           bool          `json:"ok"`
	Messages     []string      `json:"messages"`
	Issues       []configIssue `json:"issues"`
	SavedContent *string       `json:"savedContent,omitempty"`
}

func (c *Core) configTargets(ctx context.Context) ([]configTarget, error) {
	views, err := c.packageViews(ctx)
	if err != nil {
		return nil, err
	}
	out := []configTarget{}
	for _, view := range views {
		installation, ok := view["install"].(map[string]any)
		if !ok {
			continue
		}
		id, _ := view["id"].(string)
		version, _ := view["version"].(string)
		for _, spec := range configSpecs {
			if spec.pkg != id || spec.shared && view["active"] != true {
				continue
			}
			if !safePart(id) || !safePart(version) {
				return nil, invalid("配置对应的套件版本无效")
			}
			// Config paths are independent of the executable. A legacy install
			// without a snapshot must not block unrelated configs or backups.
			root, _ := installation["installPath"].(Path)
			var program string
			if spec.native() {
				entry, _ := view["entry"].(string)
				if filepath.IsAbs(string(root)) {
					program = packagePath(string(root), entry)
				}
			}
			key := spec.kind
			path := filepath.Join(c.Home, "etc", id, spec.file)
			if !spec.shared {
				key += "@" + version
				path = filepath.Join(c.Home, "etc", id, version, spec.file)
			}
			if id == "postgresql" {
				path = filepath.Join(c.Home, "data", id, version, spec.file)
			}
			out = append(out, configTarget{spec: spec, key: key, path: path, program: program, version: version, installRoot: root})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].key < out[j].key })
	return out, nil
}
func (c *Core) configTarget(ctx context.Context, key string) (configTarget, error) {
	kind, version, exact := strings.Cut(key, "@")
	var spec *configSpec
	for i := range configSpecs {
		if configSpecs[i].kind == kind || configSpecs[i].pkg == kind {
			spec = &configSpecs[i]
			break
		}
	}
	if spec == nil || exact && (!safePart(version) || spec.shared) {
		return configTarget{}, invalid("配置类型或版本无效")
	}
	targets, err := c.configTargets(ctx)
	if err != nil {
		return configTarget{}, err
	}
	chosen := ""
	if !exact && !spec.shared {
		chosen, _, err = c.Store.setting(ctx, "active"+spec.pkg+"Version")
		if err != nil {
			return configTarget{}, err
		}
	}
	var selected *configTarget
	for i := range targets {
		target := &targets[i]
		if target.spec.kind != spec.kind || exact && canonicalVersion(target.version) != canonicalVersion(version) {
			continue
		}
		if exact || spec.shared || canonicalVersion(target.version) == canonicalVersion(chosen) {
			return *target, nil
		}
		if selected == nil || newerVersion(target.version, selected.version) {
			selected = target
		}
	}
	if selected != nil {
		return *selected, nil
	}
	return configTarget{}, &AppError{Code: "NOT_INSTALLED", Message: "该配置对应的套件版本尚未安装"}
}
func readConfigText(path string) (string, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() || info.Size() > maxTextFile {
		return "", invalid("配置不是普通文件或超过 8 MiB")
	}
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxTextFile+1))
	if err != nil {
		return "", err
	}
	if len(data) > maxTextFile || !utf8.Valid(data) {
		return "", invalid("配置不是有效的 UTF-8 文本或超过大小限制")
	}
	return string(data), nil
}

func (c *Core) registerConfigs() {
	c.handle("config_list", func(ctx context.Context, _ json.RawMessage) (any, error) {
		targets, err := c.configTargets(ctx)
		if err != nil {
			return nil, err
		}
		out := []map[string]any{}
		statuses := c.serviceStatuses()
		for _, target := range targets {
			exists := false
			var size int64
			info, err := os.Lstat(target.path)
			if err == nil {
				if !info.Mode().IsRegular() {
					return nil, invalid("配置路径不是普通文件")
				}
				exists = true
				size = info.Size()
			} else if !os.IsNotExist(err) {
				return nil, err
			}
			var registered, used any
			for _, status := range statuses {
				base, _, _ := strings.Cut(status.ID, "@")
				if base != target.spec.pkg || canonicalVersion(status.Version) != canonicalVersion(target.version) {
					continue
				}
				registered = status.ID
				if len(status.PIDs) > 0 {
					used = status.ID
				}
				break
			}
			native := target.spec.native() && target.program != ""
			out = append(out, map[string]any{
				"kind": target.key, "label": target.spec.label + " " + target.version,
				"description": "保存前检查内容并备份原文件；已运行服务需要重新加载配置。",
				"path":        Path(target.path), "exists": exists, "sizeBytes": size, "language": target.spec.language,
				"validated": native, "serviceId": registered, "usedByService": used,
				"requiresPackage": target.spec.pkg, "resettable": registered != nil && configResettable(target.spec.pkg),
			})
		}
		return out, nil
	})
	c.handle("config_read", func(ctx context.Context, data json.RawMessage) (any, error) {
		in, err := decode[struct {
			Kind string `json:"kind"`
		}](data)
		if err != nil {
			return nil, err
		}
		target, err := c.configTarget(ctx, in.Kind)
		if err != nil {
			return nil, err
		}
		return readConfigText(target.path)
	})
	c.handle("config_validate", func(ctx context.Context, data json.RawMessage) (any, error) {
		in, err := decode[struct {
			Kind    string `json:"kind"`
			Content string `json:"content"`
		}](data)
		if err != nil {
			return nil, err
		}
		if !c.services.lifecycle.TryLock() {
			return nil, serviceBusy()
		}
		defer c.services.lifecycle.Unlock()
		target, err := c.configTarget(ctx, in.Kind)
		if err != nil {
			return nil, err
		}
		validation, _, err := c.validateConfigDraft(ctx, target, in.Content)
		return validation, err
	})
	c.handle("config_save", func(ctx context.Context, data json.RawMessage) (any, error) {
		in, err := decode[struct {
			Kind            string  `json:"kind"`
			Content         string  `json:"content"`
			Force           bool    `json:"force"`
			ExpectedContent *string `json:"expectedContent"`
		}](data)
		if err != nil {
			return nil, err
		}
		if !c.services.lifecycle.TryLock() {
			return nil, serviceBusy()
		}
		defer c.services.lifecycle.Unlock()
		target, err := c.configTarget(ctx, in.Kind)
		if err != nil {
			return nil, err
		}
		validation, content, err := c.validateConfigDraft(ctx, target, in.Content)
		if err != nil {
			return nil, err
		}
		if !validation.OK && !in.Force {
			return nil, &AppError{Code: "CONFIG_INVALID", Message: "配置校验未通过，未写入", Detail: strings.Join(validation.Messages, "\n")}
		}
		if content != in.Content {
			validation.SavedContent = &content
		}
		return validation, c.writeConfig(ctx, target, content, in.ExpectedContent)
	})
	c.handle("config_backups", func(ctx context.Context, data json.RawMessage) (any, error) {
		in, err := decode[struct {
			Kind *string `json:"kind"`
		}](data)
		if err != nil {
			return nil, err
		}
		selected := ""
		if in.Kind != nil {
			target, err := c.configTarget(ctx, *in.Kind)
			if err != nil {
				return nil, err
			}
			selected = target.key
		}
		return c.configBackups(ctx, selected)
	})
	c.registerConfigRestore()
	c.registerConfigReset()
	c.handle("config_apply", c.applyConfig)
}

// A draft can predate an installed runtime or PHP pool. Retry an invalid
// draft with the managed directives repaired, but never normalize a valid
// custom config or replace the native diagnostics if repair also fails.
func (c *Core) validateConfigDraft(ctx context.Context, target configTarget, content string) (configValidation, string, error) {
	result, err := c.validateConfig(ctx, target, content)
	if err != nil || result.OK || target.spec.pkg != "nginx" {
		return result, content, err
	}
	updated, repairErr := c.completeNginxConfig(content, target.program)
	if repairErr != nil || updated == content {
		return result, content, nil
	}
	repaired, err := c.validateConfig(ctx, target, updated)
	if err != nil || !repaired.OK {
		return result, content, err
	}
	repaired.Issues = append(repaired.Issues, configIssue{Severity: "warning", Message: "受管的 Nginx 引用需要更新，保存或启动时会自动修正。"})
	return repaired, updated, nil
}

func (c *Core) applyConfig(ctx context.Context, data json.RawMessage) (any, error) {
	in, err := decode[struct {
		Kind            string `json:"kind"`
		ExpectedPath    string `json:"expectedPath"`
		ExpectedContent string `json:"expectedContent"`
		ServiceID       string `json:"serviceId"`
		Revision        string `json:"revision"`
		Start           bool   `json:"start"`
		Restart         bool   `json:"restart"`
	}](data)
	if err != nil {
		return nil, err
	}
	if !c.services.lifecycle.TryLock() {
		return nil, serviceBusy()
	}
	defer c.services.lifecycle.Unlock()
	target, err := c.configTarget(ctx, in.Kind)
	if err != nil {
		return nil, err
	}
	if DisplayPath(in.ExpectedPath) != DisplayPath(target.path) {
		return nil, invalid("配置目标已变化")
	}
	current, err := readConfigText(target.path)
	if err != nil {
		return nil, err
	}
	if current != in.ExpectedContent {
		return nil, &AppError{Code: "CONFIG_CONFLICT", Message: "磁盘配置与确认内容不一致，请重新读取"}
	}
	e, err := c.serviceEntry(in.ServiceID, target.version)
	if err != nil {
		return nil, err
	}
	c.services.mu.RLock()
	valid := e.pkg.ID == target.spec.pkg && e.revision == in.Revision && in.Revision != ""
	port := e.status.Port
	if in.Start {
		// A reload request must never implicitly start a stopped service.
		valid = valid && !in.Restart && e.child == nil && len(e.status.PIDs) == 0 && (e.status.State == "stopped" || e.status.State == "error")
	} else {
		valid = valid && e.child != nil && e.status.State == "running"
	}
	c.services.mu.RUnlock()
	if !valid {
		return nil, &AppError{Code: "SERVICE_TARGET_CHANGED", Message: "配置对应的运行实例已变化，请重新确认"}
	}
	// Preflight the same managed PHP pools and listener that startup will use.
	if target.spec.pkg == "nginx" {
		current, err = c.nginxRuntimeConfig(ctx, current, target.program, port)
		if err != nil {
			return nil, err
		}
	}
	validation, err := c.validateConfig(ctx, target, current)
	if err != nil {
		return nil, err
	}
	if !validation.OK {
		return nil, &AppError{Code: "CONFIG_INVALID", Message: "配置校验失败，未应用", Detail: strings.Join(validation.Messages, "\n")}
	}
	if in.Start {
		return true, c.startService(ctx, e)
	}
	if in.Restart {
		if err = c.stopOwned(ctx, e, false); err != nil {
			return nil, err
		}
		return true, c.startService(ctx, e)
	}
	if e.pkg.ID == "nginx" {
		return true, c.reloadNginxPools(ctx)
	}
	if e.pkg.ID == "apache" {
		return true, c.reloadApache(ctx)
	}
	if e.pkg.ID == "caddy" {
		return true, c.reloadCaddy(ctx)
	}
	return nil, &AppError{Code: "CONFIG_RESTART_REQUIRED", Message: "此服务需要重启才能应用配置，请选择重启"}
}

func (s configSpec) native() bool {
	return s.pkg == "nginx" || s.pkg == "apache" || s.pkg == "caddy"
}

func (c *Core) validateConfig(ctx context.Context, target configTarget, content string) (configValidation, error) {
	result := configValidation{OK: true, Messages: []string{}, Issues: []configIssue{}}
	if len(content) > maxTextFile || !utf8.ValidString(content) || strings.ContainsRune(content, 0) {
		return result, invalid("配置内容不是有效文本或超过大小限制")
	}
	if target.spec.language == "ini" {
		for index, line := range strings.Split(content, "\n") {
			line = strings.TrimSpace(line)
			if line == "" || strings.HasPrefix(line, ";") || strings.HasPrefix(line, "#") || strings.HasPrefix(line, "!") {
				continue
			}
			if strings.HasPrefix(line, "[") {
				if strings.Contains(line, "]") {
					continue
				}
				result.Issues = append(result.Issues, configIssue{Line: index + 1, Severity: "error", Message: "配置节名称缺少右方括号"})
				continue
			}
			if !strings.Contains(line, "=") {
				result.Issues = append(result.Issues, configIssue{Line: index + 1, Severity: "warning", Message: "此行没有等号，可能是原生服务支持的无值选项"})
			}
		}
		for _, issue := range result.Issues {
			if issue.Severity == "error" {
				result.OK = false
			}
		}
		result.Messages = append(result.Messages, "仅完成 INI 结构检查；选项名称、扩展依赖和实际可运行性需由服务原生检查确认。")
		return result, nil
	}
	if !target.spec.native() {
		if target.spec.language == "yaml" {
			decoder := yaml.NewDecoder(strings.NewReader(content))
			var document map[string]any
			err := decoder.Decode(&document)
			if err == nil {
				var extra any
				if next := decoder.Decode(&extra); next != io.EOF {
					err = next
					if err == nil {
						err = errors.New("服务配置只能包含一个 YAML 文档")
					}
				}
			}
			if err != nil && err != io.EOF {
				result.OK = false
				result.Issues = append(result.Issues, configIssue{Severity: "error", Message: err.Error()})
			}
		} else if target.spec.pkg == "redis" {
			for index, line := range strings.Split(content, "\n") {
				if !validRedisConfigLine(strings.TrimSpace(line)) {
					result.OK = false
					result.Issues = append(result.Issues, configIssue{Line: index + 1, Severity: "error", Message: "引号未闭合，或引号后的参数缺少空格"})
				}
			}
		}
		result.Messages = append(result.Messages, "已完成基础格式检查；选项名称、外部文件和完整配置是否生效需由对应服务确认。")
		return result, nil
	}
	if target.program == "" {
		return result, missingPackageEntry(target.spec.pkg, target.version)
	}
	// Targets built directly by resolveService have already passed this check.
	if target.installRoot != "" {
		if err := checkPackageEntry(string(target.installRoot), target.program, target.spec.pkg, target.version, true); err != nil {
			return result, err
		}
	}
	if err := managedDirectory(c.Home, filepath.Dir(target.path)); err != nil {
		return result, err
	}
	if target.spec.pkg == "nginx" {
		// nginx -t opens the configured log even before the first service start.
		for _, dir := range []string{filepath.Join(c.Home, "logs", "nginx"), filepath.Join(c.Home, "etc", "nginx", "sites")} {
			if err := managedDirectory(c.Home, dir); err != nil {
				return result, err
			}
		}
	}
	if target.spec.pkg == "caddy" {
		expanded, err := c.caddyRuntimeText(content, nil)
		if err != nil {
			return result, err
		}
		content = expanded
	}
	file, err := os.CreateTemp(filepath.Dir(target.path), ".niceenv-validate-")
	if err != nil {
		return result, err
	}
	name := file.Name()
	defer os.Remove(name)
	_, writeErr := file.WriteString(content)
	closeErr := file.Close()
	if err = errors.Join(writeErr, closeErr); err != nil {
		return result, err
	}
	root := filepath.Dir(target.program)
	args := []string{}
	switch target.spec.pkg {
	case "nginx":
		root, args, err = nginxCommandPaths(target.program, name)
		if err != nil {
			return result, err
		}
		args = append(args, "-t")
	case "apache":
		root = filepath.Dir(root)
		args = []string{"-d", DisplayPath(root), "-f", DisplayPath(name), "-t"}
	case "caddy":
		args = []string{"validate", "--config", DisplayPath(name), "--adapter", "caddyfile"}
	}
	checkCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	output := process.NewLimitedBuffer(64 * 1024)
	var environment map[string]string
	if target.spec.pkg == "caddy" {
		xdg := filepath.Join(c.Home, "data", "caddy", "xdg")
		if err := managedDirectory(c.Home, xdg); err != nil {
			return result, err
		}
		environment = map[string]string{"XDG_DATA_HOME": DisplayPath(xdg), "XDG_CONFIG_HOME": DisplayPath(xdg)}
	}
	child, err := process.Start(checkCtx, process.Spec{Program: target.program, Args: args, Directory: root, Environment: environment, Stdout: output, Stderr: output})
	if err != nil {
		return result, err
	}
	exit := child.Wait()
	if checkCtx.Err() != nil {
		return result, checkCtx.Err()
	}
	if exit.Err != nil {
		return result, exit.Err
	}
	result.OK = exit.Code == 0
	message := strings.TrimSpace(output.String())
	// The validation copy is removed below. Point diagnostics to the editable file.
	message = strings.ReplaceAll(message, filepath.Base(name), filepath.Base(target.path))
	result.Messages = append(result.Messages, message)
	if !result.OK {
		result.Issues = append(result.Issues, configIssue{Severity: "error", Message: "服务原生配置校验失败，原文件未修改"})
	}
	return result, nil
}

// Match Redis sdssplitargs quoting without interpreting directives or secrets.
func validRedisConfigLine(line string) bool {
	if line == "" || strings.HasPrefix(line, "#") {
		return true
	}
	var quote byte
	for i := 0; i < len(line); i++ {
		ch := line[i]
		if quote == 0 {
			if ch == '\'' || ch == '"' {
				quote = ch
			}
			continue
		}
		if ch == '\\' && i+1 < len(line) && (quote == '"' || line[i+1] == '\'') {
			i++
			continue
		}
		if ch == quote {
			quote = 0
			if i+1 < len(line) && !strings.ContainsRune(" \t\r\n\v\f", rune(line[i+1])) {
				return false
			}
		}
	}
	return quote == 0
}

func (c *Core) writeConfig(ctx context.Context, target configTarget, content string, expected *string) error {
	return c.writeConfigExpected(ctx, target, content, expected, false)
}

func (c *Core) writeConfigExpected(ctx context.Context, target configTarget, content string, expected *string, requireAbsent bool) error {
	lockDir := filepath.Join(c.Home, "config-locks")
	if err := managedDirectory(c.Home, lockDir); err != nil {
		return err
	}
	unlock, err := process.Lock(filepath.Join(lockDir, hex.EncodeToString([]byte(target.key))+".lock"))
	if errors.Is(err, process.ErrLocked) {
		return &AppError{Code: "CONFIG_BUSY", Message: "其他实例正在修改此配置，请稍后重试"}
	}
	if err != nil {
		return err
	}
	defer unlock()
	if err := managedDirectory(c.Home, filepath.Dir(target.path)); err != nil {
		return err
	}
	before, err := readConfigText(target.path)
	exists := err == nil
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	if expected != nil && (!exists || before != *expected) {
		return &AppError{Code: "CONFIG_CONFLICT", Message: "配置已被其他操作修改，未覆盖当前文件"}
	}
	if requireAbsent && exists {
		return &AppError{Code: "CONFIG_CONFLICT", Message: "配置文件已由其他操作创建，请重新预览"}
	}
	if exists && before == content {
		return nil
	}
	if exists {
		dir := filepath.Join(c.Home, "backup", "config")
		if err = managedDirectory(c.Home, dir); err != nil {
			return err
		}
		file, err := os.CreateTemp(dir, hex.EncodeToString([]byte(target.key))+"-"+time.Now().UTC().Format("20060102150405")+"-*.bak")
		if err != nil {
			return err
		}
		_, writeErr := file.WriteString(before)
		syncErr := file.Sync()
		closeErr := file.Close()
		if err = errors.Join(writeErr, syncErr, closeErr); err != nil {
			return err
		}
	}
	current, err := readConfigText(target.path)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	if (err == nil) != exists || current != before {
		return &AppError{Code: "CONFIG_CONFLICT", Message: "配置在保存前发生变化，未覆盖"}
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	return atomicWrite(target.path, []byte(content))
}
func (c *Core) configBackups(ctx context.Context, selected string) ([]map[string]any, error) {
	entries, err := c.listFileBackups(ctx)
	out := []map[string]any{}
	if err != nil {
		return nil, err
	}
	// Resolve installed targets once for the complete history, not per backup.
	targets, err := c.configTargets(ctx)
	if err != nil {
		return nil, err
	}
	snapshot := &configBackupSnapshot{targets: targets}
	for _, entry := range entries {
		if !entry["restorable"].(bool) {
			continue
		}
		name := entry["name"].(string)
		_, _, target, _, err := c.configBackupSource(ctx, name, snapshot)
		if err != nil || strings.HasPrefix(target.key, "file@") {
			continue
		}
		key := target.key
		if selected != "" && key != selected {
			continue
		}
		if strings.HasPrefix(name, "config/") {
			name = strings.TrimPrefix(name, "config/")
		} else if !strings.HasPrefix(name, "files/") {
			name = "legacy/" + name
		}
		out = append(out, map[string]any{"name": name, "path": entry["path"], "sizeBytes": entry["sizeBytes"], "createdAt": entry["modifiedAt"].(int64) / 1000, "target": key})
	}
	sort.Slice(out, func(i, j int) bool { return out[i]["createdAt"].(int64) > out[j]["createdAt"].(int64) })
	if len(out) > 30 {
		out = out[:30]
	}
	return out, nil
}
