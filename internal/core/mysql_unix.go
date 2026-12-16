//go:build !windows

package core

func mysqlDataPath(raw string) string { return raw }
