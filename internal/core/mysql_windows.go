package core

import (
	"unicode/utf8"

	"golang.org/x/sys/windows"
)

// Windows mysqld and native Redis can report paths as system-code-page bytes.
// Decode only this server path, and still verify the directory's file identity.
func databaseDataPath(raw string) string {
	if utf8.ValidString(raw) || len(raw) > 32768 {
		return raw
	}
	b := []byte(raw)
	wide := make([]uint16, len(b))
	const rejectInvalid = 0x8 // MB_ERR_INVALID_CHARS
	n, err := windows.MultiByteToWideChar(0, rejectInvalid, &b[0], int32(len(b)), &wide[0], int32(len(wide)))
	if err != nil || n == 0 {
		return raw
	}
	return windows.UTF16ToString(wide[:n])
}
