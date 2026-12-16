package core

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"context"
	"errors"
	"io"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/bodgit/sevenzip"
	"github.com/klauspost/compress/zstd"
)

const maxExtractBytes int64 = 16 * 1024 * 1024 * 1024
const maxArchiveFiles = 300000

type contextReader struct {
	ctx    context.Context
	reader io.Reader
}

func (r contextReader) Read(data []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.reader.Read(data)
}

func archivePath(root, name string) (string, error) {
	name = strings.ReplaceAll(name, `\`, "/")
	if strings.HasPrefix(name, "/") || strings.ContainsAny(name, ":\x00") {
		return "", invalid("压缩包含有绝对路径或特殊文件名")
	}
	for _, part := range strings.Split(name, "/") {
		if part == ".." {
			return "", invalid("压缩包含有越界路径")
		}
		if part == "" || part == "." {
			continue
		}
		if runtime.GOOS == "windows" {
			base := strings.ToUpper(strings.SplitN(part, ".", 2)[0])
			if strings.ContainsAny(part, `<>"|?*`) || strings.HasSuffix(part, ".") || strings.HasSuffix(part, " ") || base == "CON" || base == "PRN" || base == "AUX" || base == "NUL" || len(base) == 4 && (strings.HasPrefix(base, "COM") || strings.HasPrefix(base, "LPT")) && base[3] >= '1' && base[3] <= '9' {
				return "", invalid("压缩包包含 Windows 不支持的文件名")
			}
		}
	}
	clean := path.Clean(name)
	if clean == "." {
		return root, nil
	}
	return relativePath(root, clean)
}

type archiveWriter struct {
	ctx   context.Context
	root  string
	bytes int64
	files int
	links map[string]string
}

func (w *archiveWriter) queueLink(name, target string) error {
	w.files++
	if w.files > maxArchiveFiles || len(w.links) >= 4096 {
		return &AppError{Code: "ARCHIVE_LIMIT", Message: "压缩包文件或链接数量超过限制"}
	}
	link, err := archivePath(w.root, name)
	if err != nil {
		return err
	}
	relative, err := filepath.Rel(w.root, link)
	if err != nil || relative == "." || !filepath.IsLocal(relative) || target == "" || len(target) > 4096 || strings.ContainsAny(target, "\\:\x00") || strings.HasPrefix(target, "/") {
		return invalid("套件链接路径无效")
	}
	target = filepath.FromSlash(target)
	if !filepath.IsLocal(filepath.Join(filepath.Dir(relative), target)) {
		return invalid("套件链接指向安装目录之外")
	}
	if w.links == nil {
		w.links = make(map[string]string)
	}
	if _, exists := w.links[relative]; exists {
		return invalid("套件链接路径重复")
	}
	w.links[relative] = target
	return nil
}

func (w *archiveWriter) finishLinks() error {
	if len(w.links) == 0 {
		return nil
	}
	root, err := os.OpenRoot(w.root)
	if err != nil {
		return err
	}
	defer root.Close()
	for name := range w.links {
		if err := root.MkdirAll(filepath.Dir(name), 0755); err != nil {
			return err
		}
	}
	for name := range w.links {
		if _, err := root.Lstat(name); err == nil {
			return &AppError{Code: "ARCHIVE_SPECIAL_FILE", Message: "套件链接与已有文件或目录冲突", Detail: name}
		} else if !os.IsNotExist(err) {
			return err
		}
	}
	for name, target := range w.links {
		if err := w.ctx.Err(); err != nil {
			return err
		}
		if err := root.Symlink(target, name); err != nil {
			return err
		}
	}
	for name := range w.links {
		info, err := root.Stat(name)
		if err != nil || !info.Mode().IsRegular() {
			return &AppError{Code: "ARCHIVE_SPECIAL_FILE", Message: "套件链接必须指向安装目录中的普通文件", Detail: name}
		}
	}
	return nil
}

func (w *archiveWriter) write(name string, size int64, mode os.FileMode, reader io.Reader) error {
	if err := w.ctx.Err(); err != nil {
		return err
	}
	w.files++
	if w.files > maxArchiveFiles || size < 0 || size > maxExtractBytes-w.bytes {
		return &AppError{Code: "ARCHIVE_LIMIT", Message: "压缩包展开体积或文件数量超过限制"}
	}
	target, err := archivePath(w.root, name)
	if err != nil {
		return err
	}
	if mode.IsDir() {
		return os.MkdirAll(target, 0755)
	}
	if !mode.IsRegular() {
		return &AppError{Code: "ARCHIVE_SPECIAL_FILE", Message: "压缩包包含链接或特殊文件，未安装"}
	}
	if target == w.root {
		return invalid("压缩包文件名为空")
	}
	if err = os.MkdirAll(filepath.Dir(target), 0755); err != nil {
		return err
	}
	permissions := os.FileMode(0644)
	if mode&0111 != 0 {
		permissions = 0755
	}
	file, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, permissions)
	if err != nil {
		return err
	}
	written, copyErr := io.Copy(file, io.LimitReader(contextReader{w.ctx, reader}, size+1))
	closeErr := file.Close()
	if copyErr != nil || closeErr != nil {
		return errors.Join(copyErr, closeErr)
	}
	if written != size {
		return &AppError{Code: "ARCHIVE_SIZE", Message: "压缩包文件长度与清单不一致"}
	}
	w.bytes += written
	return nil
}

// Conda v2 stores payload and metadata in two zstd tar streams. Only copy
// explicitly requested files; never run package scripts or create links.
func extractCondaFiles(ctx context.Context, archive, destination, distribution string, wanted map[string]string) error {
	z, err := zip.OpenReader(archive)
	if err != nil {
		return err
	}
	defer z.Close()
	w := archiveWriter{ctx: ctx, root: destination}
	for _, entry := range z.File {
		if entry.Name != "pkg-"+distribution+".tar.zst" && entry.Name != "info-"+distribution+".tar.zst" {
			continue
		}
		if entry.UncompressedSize64 > 64<<20 || !entry.Mode().IsRegular() {
			return invalid("Conda 组件格式或大小无效")
		}
		src, err := entry.Open()
		if err != nil {
			return err
		}
		err = w.readCondaStream(src, wanted)
		if err = errors.Join(err, src.Close()); err != nil {
			return err
		}
	}
	if len(wanted) != 0 {
		return invalid("Conda 组件缺少所需的程序、动态库或许可证：" + distribution)
	}
	return nil
}

func (w *archiveWriter) readCondaStream(src io.Reader, wanted map[string]string) error {
	decoder, err := zstd.NewReader(contextReader{w.ctx, src}, zstd.WithDecoderConcurrency(1), zstd.WithDecoderMaxMemory(64<<20))
	if err != nil {
		return err
	}
	defer decoder.Close()
	stream := &io.LimitedReader{R: decoder, N: 128<<20 + 1}
	reader := tar.NewReader(stream)
	for count := 0; count < 10000; count++ {
		header, err := reader.Next()
		if errors.Is(err, io.EOF) {
			if _, err = io.Copy(io.Discard, stream); err != nil {
				return err
			}
			if stream.N == 0 {
				return invalid("Conda 组件展开体积超过限制")
			}
			return nil
		}
		if err != nil {
			return err
		}
		name, ok := wanted[header.Name]
		if !ok {
			continue
		}
		if header.Typeflag != tar.TypeReg || header.Size <= 0 || header.Size > 64<<20 {
			return invalid("Conda 组件文件无效：" + name)
		}
		if err := w.write(name, header.Size, header.FileInfo().Mode(), reader); err != nil {
			return err
		}
		delete(wanted, header.Name)
	}
	return invalid("Conda 组件文件数量超过限制")
}

func extractPackage(ctx context.Context, archive, destination, kind, entry, sourceURL string) error {
	return extractPackageTree(ctx, archive, destination, kind, entry, sourceURL, "")
}

func extractPackageTree(ctx context.Context, archive, destination, kind, entry, sourceURL, prefix string) error {
	w := archiveWriter{ctx: ctx, root: destination}
	switch kind {
	case "sevenzip":
		reader, err := sevenzip.OpenReader(archive)
		if err != nil {
			return err
		}
		defer reader.Close()
		if len(reader.File) > maxArchiveFiles {
			return &AppError{Code: "ARCHIVE_LIMIT", Message: "压缩包文件数量超过限制"}
		}
		for _, file := range reader.File {
			if file.UncompressedSize > uint64(maxExtractBytes) {
				return &AppError{Code: "ARCHIVE_LIMIT", Message: "压缩包文件过大"}
			}
			input, err := file.Open()
			if err != nil {
				return err
			}
			err = w.write(file.Name, int64(file.UncompressedSize), file.Mode(), input)
			closeErr := input.Close()
			if err != nil || closeErr != nil {
				return errors.Join(err, closeErr)
			}
		}
		return nil
	case "archive":
		reader, err := zip.OpenReader(archive)
		if err != nil {
			return err
		}
		defer reader.Close()
		for _, file := range reader.File {
			if file.UncompressedSize64 > uint64(maxExtractBytes) {
				return &AppError{Code: "ARCHIVE_LIMIT", Message: "压缩包文件过大"}
			}
			input, err := file.Open()
			if err != nil {
				return err
			}
			err = w.write(file.Name, int64(file.UncompressedSize64), file.Mode(), input)
			closeErr := input.Close()
			if err != nil || closeErr != nil {
				return errors.Join(err, closeErr)
			}
		}
		return nil
	case "targz":
		file, err := os.Open(archive)
		if err != nil {
			return err
		}
		defer file.Close()
		gzipReader, err := gzip.NewReader(contextReader{ctx, file})
		if err != nil {
			return err
		}
		defer gzipReader.Close()
		lower := strings.ToLower(strings.SplitN(sourceURL, "?", 2)[0])
		if strings.HasSuffix(lower, ".gz") && !strings.HasSuffix(lower, ".tar.gz") {
			target, err := archivePath(destination, entry)
			if err != nil {
				return err
			}
			if err = os.MkdirAll(filepath.Dir(target), 0755); err != nil {
				return err
			}
			output, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0755)
			if err != nil {
				return err
			}
			n, copyErr := io.Copy(output, io.LimitReader(contextReader{ctx, gzipReader}, maxExtractBytes+1))
			closeErr := output.Close()
			if n > maxExtractBytes {
				return &AppError{Code: "ARCHIVE_LIMIT", Message: "解压文件超过限制"}
			}
			return errors.Join(copyErr, closeErr)
		}
		reader := tar.NewReader(gzipReader)
		for {
			header, err := reader.Next()
			if errors.Is(err, io.EOF) {
				// Read through gzip's trailer so CRC/truncation errors cannot hide
				// behind tar's earlier end marker.
				remaining := maxExtractBytes - w.bytes
				n, drainErr := io.Copy(io.Discard, io.LimitReader(contextReader{ctx, gzipReader}, remaining+1))
				if n > remaining {
					return &AppError{Code: "ARCHIVE_LIMIT", Message: "压缩包尾部展开体积超过限制"}
				}
				if drainErr != nil {
					return drainErr
				}
				return w.finishLinks()
			}
			if err != nil {
				return err
			}
			if prefix != "" {
				// Rust distributions wrap each component with a separate install
				// script and metadata. Only unpack its relocatable payload.
				name, ok := strings.CutPrefix(header.Name, prefix)
				if !ok || name == "" || name == "manifest.in" {
					w.files++
					if w.files > maxArchiveFiles || header.Size < 0 || header.Size > maxExtractBytes-w.bytes {
						return &AppError{Code: "ARCHIVE_LIMIT", Message: "压缩包展开体积或文件数量超过限制"}
					}
					w.bytes += header.Size
					continue
				}
				header.Name = name
			}
			if header.Typeflag == tar.TypeSymlink && entry != "" && prefix == "" {
				if err = w.queueLink(header.Name, header.Linkname); err != nil {
					return err
				}
				continue
			}
			if header.Typeflag != tar.TypeReg && header.Typeflag != tar.TypeRegA && header.Typeflag != tar.TypeDir {
				return &AppError{Code: "ARCHIVE_SPECIAL_FILE", Message: "压缩包包含链接或特殊文件，未安装"}
			}
			if err = w.write(header.Name, header.Size, header.FileInfo().Mode(), reader); err != nil {
				return err
			}
		}
	case "binary":
		file, err := os.Open(archive)
		if err != nil {
			return err
		}
		defer file.Close()
		info, err := file.Stat()
		if err != nil {
			return err
		}
		return w.write(entry, info.Size(), 0755, file)
	default:
		return &AppError{Code: "ARCHIVE_FORMAT_PENDING", Message: "此压缩格式的 Go 解压器尚在迁移", Detail: kind}
	}
}
