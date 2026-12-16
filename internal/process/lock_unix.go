//go:build linux || darwin

package process

import (
	"errors"
	"os"
	"syscall"
)

func FileBusy(err error) bool { return errors.Is(err, syscall.EBUSY) }

func Lock(path string) (func() error, error) {
	file, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err = syscall.Flock(int(file.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		file.Close()
		if errors.Is(err, syscall.EWOULDBLOCK) {
			return nil, ErrLocked
		}
		return nil, err
	}
	return func() error { return file.Close() }, nil
}
