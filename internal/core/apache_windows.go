//go:build windows

package core

import (
	"errors"
	"fmt"

	"golang.org/x/sys/windows"
	"niceenv/internal/process"
)

// The winnt MPM can bind its socket before creating its control events.
func apacheControlReady(child *process.Child) (bool, error) {
	for _, action := range []string{"shutdown", "restart"} {
		handle, err := apacheControlEvent(child, action)
		if errors.Is(err, windows.ERROR_FILE_NOT_FOUND) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		windows.CloseHandle(handle)
	}
	return true, nil
}

// Signal only the retained child identity, never the global Windows service.
func apacheControlEvent(child *process.Child, action string) (windows.Handle, error) {
	owned, err := child.OwnsPID(child.PID)
	if err != nil {
		return 0, err
	}
	if !owned {
		return 0, invalid("Apache 受管进程已退出")
	}
	name, err := windows.UTF16PtrFromString(fmt.Sprintf("ap%d_%s", child.PID, action))
	if err != nil {
		return 0, err
	}
	return windows.OpenEvent(windows.EVENT_MODIFY_STATE, false, name)
}

func signalApache(child *process.Child, reload bool) error {
	action := "shutdown"
	if reload {
		action = "restart"
	}
	handle, err := apacheControlEvent(child, action)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(handle)
	return windows.SetEvent(handle)
}
