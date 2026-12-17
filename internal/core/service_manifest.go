package core

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"

	"niceenv/internal/process"
)

var argumentPlaceholder = regexp.MustCompile(`\{[a-zA-Z][a-zA-Z0-9_+-]*\}`)

func packagePath(root, value string) string {
	if strings.TrimSpace(value) == "" || strings.ContainsAny(value, "\r\n{}") || runtime.GOOS == "windows" && strings.ContainsAny(value, `<>"|?*`) {
		return ""
	}
	clean, err := relativePath(".", value)
	if err != nil || clean == "." || !filepath.IsLocal(clean) {
		return ""
	}
	return filepath.Join(root, clean)
}

func missingPackageEntry(id, version string) error {
	return &AppError{Code: "ENTRY_INVALID", Message: id + " " + version + " 的程序入口缺失或无效", Hint: "请检查该版本的安装目录和套件描述，或重新安装该版本。"}
}

func validatePackageLayout(pkg Package) error {
	bad := func(field string) error {
		return &AppError{Code: "MANIFEST_INVALID", Message: "套件 " + pkg.ID + " 的安装或启动参数无效：" + field, Hint: "请刷新套件清单，或检查自定义模块的对应字段。"}
	}
	if packagePath(".", pkg.Entry) == "" {
		return bad("entry")
	}
	run := pkg.Run
	if run == nil {
		return nil
	}
	if runtime.GOOS == "windows" && !windowsServiceProgram(pkg.Entry) {
		return bad("entry")
	}
	if (run.InitBin != "" || run.InitMarker != "") && len(run.InitArgs) == 0 {
		return bad("run.initArgs")
	}
	if runtime.GOOS == "windows" && run.InitBin != "" && !windowsServiceProgram(run.InitBin) {
		return bad("run.initBin")
	}
	if run.Health != "" && run.Health != "tcp" && run.Health != "process" && run.Health != "none" {
		return bad("run.health")
	}
	if pkg.DefaultPort < 0 || pkg.DefaultPort > 65535 || pkg.DefaultPort == 0 && run.Health != "process" && run.Health != "none" {
		return bad("defaultPort")
	}
	if run.HealthTimeoutSec < 0 || run.HealthTimeoutSec > 300 {
		return bad("run.healthTimeoutSec")
	}
	if run.ConfigTemplate != "" && run.ConfigFile == "" {
		return bad("run.configFile")
	}
	for field, value := range map[string]string{"dataDir": run.DataDir, "configFile": run.ConfigFile, "initMarker": run.InitMarker, "initBin": run.InitBin} {
		if value != "" && packagePath(".", value) == "" {
			return bad("run." + field)
		}
	}
	for _, directory := range run.InitDirs {
		if packagePath(".", directory) == "" {
			return bad("run.initDirs")
		}
	}
	preview := resolvedService{port: pkg.DefaultPort, httpPort: 80, program: filepath.Join(os.TempDir(), "bin", "program"), data: os.TempDir(), etc: os.TempDir(), log: os.TempDir()}
	check := func(value string) bool {
		if strings.ContainsRune(value, 0) {
			return false
		}
		for _, token := range argumentPlaceholder.FindAllString(value, -1) {
			if !serviceToken.MatchString(token) {
				return false
			}
		}
		_, err := preview.expand(value)
		return err == nil
	}
	for field, args := range map[string][]string{"args": run.Args, "stopArgs": run.StopArgs, "initArgs": run.InitArgs} {
		for _, arg := range args {
			if !check(arg) {
				return bad("run." + field)
			}
		}
	}
	for key, value := range run.Env {
		if key == "" || strings.ContainsAny(key, "=\x00") || !check(value) {
			return bad("run.env")
		}
	}
	if run.Cwd != "" {
		cwd, err := preview.expand(run.Cwd)
		if err != nil || !check(run.Cwd) || !filepath.IsAbs(cwd) {
			return bad("run.cwd")
		}
	}
	return nil
}

func windowsServiceProgram(name string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	return ext == ".exe" || ext == ".bat" || ext == ".cmd"
}

// Both fresh installs and recovered snapshots must have a usable service and
// initializer. Look up relative names inside the package, including parent links.
func validateServicePrograms(dir string, pkg Package, entry os.FileInfo) error {
	if pkg.Run == nil {
		return nil
	}
	if runtime.GOOS != "windows" && entry.Mode().Perm()&0111 == 0 {
		return &AppError{Code: "ENTRY_NOT_EXECUTABLE", Message: "服务入口没有执行权限", Detail: pkg.Entry}
	}
	if pkg.Run.InitBin == "" {
		return nil
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return err
	}
	defer root.Close()
	program, err := relativePath(".", pkg.Entry)
	if err != nil {
		return err
	}
	name, err := relativePath(filepath.Dir(program), pkg.Run.InitBin)
	if err != nil {
		return err
	}
	info, err := root.Lstat(name)
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
		return &AppError{Code: "ENTRY_MISSING", Message: "套件缺少可用的服务初始化程序", Detail: pkg.ID + "@" + pkg.Version + "：" + name}
	}
	if runtime.GOOS != "windows" && info.Mode().Perm()&0111 == 0 {
		return &AppError{Code: "ENTRY_NOT_EXECUTABLE", Message: "服务初始化程序没有执行权限", Detail: name}
	}
	return nil
}

func (c *Core) prepareManifestService(ctx context.Context, e *serviceEntry, r *resolvedService) error {
	if isMySQLEngine(e.pkg.ID) {
		return nil
	}
	switch e.pkg.ID {
	case "php", "nginx", "redis", "apache", "caddy", "postgresql", "coredns", "qdrant", "mongodb", "mihomo", "rabbitmq", "tomcat", "neo4j", "elasticsearch", "sftpgo", "minio", "consul":
		return nil
	}
	run := e.pkg.Run
	if run == nil {
		return nil
	}
	if run.ConfigTemplate != "" {
		path, err := relativePath(r.etc, run.ConfigFile)
		if err != nil {
			return err
		}
		if info, err := os.Lstat(path); err == nil {
			if !info.Mode().IsRegular() {
				return invalid("服务配置不是普通文件")
			}
		} else if !os.IsNotExist(err) {
			return err
		} else {
			content, err := r.expand(run.ConfigTemplate)
			if err != nil {
				return err
			}
			if err = c.writeConfigExpected(ctx, configTarget{key: e.pkg.ID + "-" + e.pkg.Version, path: path}, content, nil, true); err != nil {
				return err
			}
		}
	}
	if len(run.InitArgs) == 0 {
		return nil
	}
	marker := run.InitMarker
	if marker == "" {
		marker = ".niceenv-initialized"
	}
	path, err := relativePath(r.data, marker)
	if err != nil {
		return err
	}
	if info, err := os.Lstat(path); err == nil {
		if !info.Mode().IsRegular() {
			return invalid("服务初始化标记无效")
		}
		return nil
	} else if !os.IsNotExist(err) {
		return err
	}
	program := r.program
	if run.InitBin != "" {
		program, err = relativePath(filepath.Dir(r.program), run.InitBin)
		if err != nil {
			return err
		}
	}
	args, err := r.expandArgs(run.InitArgs)
	if err != nil {
		return err
	}
	resolved, err := filepath.EvalSymlinks(program)
	if err != nil {
		return err
	}
	if !pathWithin(filepath.Dir(r.program), resolved) {
		return invalid("初始化程序超出已安装程序目录")
	}
	if info, err := os.Stat(resolved); err != nil {
		return err
	} else if !info.Mode().IsRegular() {
		return invalid("初始化程序不是普通文件")
	}
	pending := filepath.Join(r.data, ".niceenv-init-in-progress")
	file, err := os.OpenFile(pending, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if os.IsExist(err) {
		return &AppError{Code: "SERVICE_INIT_INTERRUPTED", Message: "上次服务初始化未完成，未再次执行初始化命令", Hint: "请核对数据目录和服务日志，恢复或移走不完整数据后再试。"}
	}
	if err != nil {
		return err
	}
	if err = file.Close(); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	out := process.NewLimitedBuffer(32768)
	child, err := process.Start(ctx, process.Spec{Program: program, Args: args, Directory: r.cwd, Environment: r.env, RemoveEnvironment: r.removeEnvironment, Stdout: out, Stderr: out})
	if err != nil {
		return errors.Join(err, os.Remove(pending))
	}
	result := child.Wait()
	if result.Err != nil || result.Code != 0 {
		return &AppError{Code: "SERVICE_INIT_FAILED", Message: "服务初始化失败，已保留中断标记以避免重复修改数据", Detail: redactDiagnostic(out.String())}
	}
	if err = managedDirectory(c.Home, filepath.Dir(path)); err != nil {
		return err
	}
	if err = atomicWrite(path, []byte("initialized\n")); err != nil {
		return err
	}
	return errors.Join(ctx.Err(), os.Remove(pending))
}
