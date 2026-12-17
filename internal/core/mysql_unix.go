//go:build !windows

package core

func databaseDataPath(raw string) string { return raw }
