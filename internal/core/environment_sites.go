package core

import (
	"context"
	"io"
	"net/netip"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

var environmentPHP = regexp.MustCompile(`(?i)(?:php(?:[-_ ](?:rewrite-default|select|fpm|cgi))?[-_ ./@:]*(?:fpm[-_. ]*)?|fcgi://127\.0\.0\.1:90)([578])\.?([0-9])(?:\D|$)`)
var environmentDomain = regexp.MustCompile(`^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$`)

func (s *environmentSite) directive(words []string) {
	if len(words) < 2 {
		return
	}
	value := words[1]
	switch strings.ToLower(words[0]) {
	case "server_name", "servername", "serveralias":
		s.Domains = append(s.Domains, words[1:]...)
	case "root", "documentroot":
		s.Root = Path(words[len(words)-1])
	case "listen":
		s.HTTPS = s.HTTPS || strings.HasSuffix(value, "443") || slices.Contains(words, "ssl")
	case "sslengine":
		s.HTTPS = s.HTTPS || strings.EqualFold(value, "on")
	case "tls":
		s.HTTPS = true
	case "proxy_pass", "reverse_proxy", "proxypass":
		if len(words) > 2 && (value == "/" || value == "*") {
			value = words[2]
		}
		if target, err := siteProxyURL(value); err == nil {
			s.Proxy = target
		} else {
			s.Issue = "unsupported"
		}
	case "include", "import", "sethandler", "fastcgi_pass", "php_fastcgi":
		if m := environmentPHP.FindStringSubmatch(strings.Join(words, " ")); m != nil {
			s.PHP = m[1] + "." + m[2]
		} else if s.PHP == "" && (words[0] == "php_fastcgi" || words[0] == "fastcgi_pass" || strings.Contains(strings.ToLower(value), "php")) {
			s.PHP = "?"
		}
	}
}

func parseEnvironmentSites(server, body string) ([]environmentSite, error) {
	var result []environmentSite
	switch server {
	case "nginx":
		nodes, err := parseNginx(body)
		if err != nil {
			return nil, err
		}
		for _, node := range nodes {
			if node.words[0] == "http" {
				nodes = append(nodes, node.children...)
			}
		}
		for _, node := range nodes {
			if node.words[0] != "server" || node.open < 0 {
				continue
			}
			s := environmentSite{Server: server}
			for _, d := range node.children {
				s.directive(d.words)
				if d.words[0] == "location" {
					for _, sub := range d.children {
						if sub.words[0] == "fastcgi_pass" || sub.words[0] == "include" || (len(d.words) == 2 && d.words[1] == "/" && (sub.words[0] == "proxy_pass" || sub.words[0] == "root")) {
							s.directive(sub.words)
						}
					}
				}
			}
			result = append(result, s)
		}
	case "apache":
		var s *environmentSite
		for _, line := range strings.Split(body, "\n") {
			trim := strings.ToLower(strings.TrimSpace(line))
			if strings.HasPrefix(trim, "<virtualhost ") {
				s = &environmentSite{Server: server, HTTPS: strings.Contains(trim, ":443")}
				continue
			}
			if s == nil {
				continue
			}
			if trim == "</virtualhost>" {
				result = append(result, *s)
				s = nil
				continue
			}
			words, err := moveTokens(line)
			if err != nil {
				return nil, err
			}
			var values []string
			for _, word := range words {
				values = append(values, word.value)
			}
			if len(values) > 1 && strings.EqualFold(values[0], "ProxyPass") && values[1] != "/" {
				continue
			}
			s.directive(values)
		}
	case "caddy":
		tokens, err := caddyTokens(body)
		if err != nil {
			return nil, err
		}
		var s *environmentSite
		for i := 0; i < len(tokens); {
			t := tokens[i]
			i++
			if t.depth == 0 && t.value == "}" {
				if s != nil {
					result = append(result, *s)
					s = nil
				}
				continue
			}
			if t.value == "{" || t.value == "}" {
				continue
			}
			words := []string{strings.Trim(t.value, "\"`")}
			for i < len(tokens) && tokens[i].value != "{" && tokens[i].value != "}" && (!strings.Contains(body[tokens[i-1].end:tokens[i].start], "\n") || strings.HasSuffix(tokens[i-1].value, ",")) {
				words = append(words, strings.Trim(tokens[i].value, "\"`"))
				i++
			}
			if t.depth == 0 && i < len(tokens) && tokens[i].value == "{" && !strings.HasPrefix(t.value, "(") {
				s = &environmentSite{Server: server}
				for _, addr := range strings.Split(strings.Join(words, ","), ",") {
					if addr == "" {
						continue
					}
					host, port, _ := strings.Cut(strings.TrimPrefix(strings.TrimPrefix(addr, "https://"), "http://"), ":")
					s.Domains = append(s.Domains, host)
					s.HTTPS = s.HTTPS || (!strings.HasPrefix(addr, "http://") && port != "80")
				}
			} else if s != nil && t.depth > 0 {
				s.directive(words)
			}
		}
	}
	return result, nil
}

func (r *environmentScan) addSite(s environmentSite) {
	domains := []string{}
	for _, d := range s.Domains {
		d = strings.ToLower(strings.TrimSuffix(d, "."))
		ip, _ := netip.ParseAddr(d)
		if len(d) <= 253 && (environmentDomain.MatchString(d) || d == "localhost" || ip.Is4() && ip.IsLoopback()) && !slices.Contains(domains, d) {
			domains = append(domains, d)
		}
	}
	if len(domains) == 0 || len(domains) > 100 || len(r.Sites) >= 500 {
		r.Skipped++
		return
	}
	s.Domains = domains
	root := DisplayPath(string(s.Root))
	if root != "" || s.Proxy == "" {
		root = filepath.Clean(root)
		if !filepath.IsAbs(root) || strings.HasPrefix(filepath.ToSlash(root), "//") || strings.ContainsAny(root, "\x00\r\n\t\"$;{}") {
			r.Skipped++
			return
		}
		s.Root = Path(root)
		if !plainProjectDirectory(root) {
			s.Issue = "missing"
		}
	}
	if s.Rewrite == "" {
		s.Rewrite = "none"
	}
	for i, existing := range r.Sites {
		if !slices.ContainsFunc(domains, func(d string) bool { return slices.Contains(existing.Domains, d) }) {
			continue
		}
		if projectPathKey(root) == projectPathKey(string(existing.Root)) {
			if existing.Server == s.Server {
				r.Sites[i].HTTPS = existing.HTTPS || s.HTTPS
			}
			if existing.PHP == "?" && s.PHP != "" {
				r.Sites[i].PHP = s.PHP
			}
			for _, d := range domains {
				if !slices.Contains(r.Sites[i].Domains, d) {
					r.Sites[i].Domains = append(r.Sites[i].Domains, d)
				}
			}
			return
		}
		if existing.Issue == "missing" && s.Issue == "" {
			r.Sites[i] = s
			return
		}
		s.Issue = "conflict"
	}
	if s.Proxy == "" && s.Issue == "" {
		project := root
		if filepath.Base(root) == "public" {
			project = filepath.Dir(root)
		}
		if p, err := detectProject(project, nil); err == nil && p != nil && p.SiteKind == "php" {
			if s.PHP == "" {
				s.PHP = "?"
			}
			s.Rewrite = p.Rewrite
		}
	}
	r.Sites = append(r.Sites, s)
}

func (r *environmentScan) scanWWW(ctx context.Context, dir string) {
	if !plainProjectDirectory(dir) {
		return
	}
	f, err := os.Open(dir)
	if err != nil {
		r.Skipped++
		return
	}
	defer f.Close()
	entries, err := f.ReadDir(501)
	if err != nil && err != io.EOF {
		r.Skipped++
		return
	}
	for _, entry := range entries {
		if ctx.Err() != nil || !entry.IsDir() || strings.HasPrefix(entry.Name(), ".") {
			continue
		}
		p, err := detectProject(filepath.Join(dir, entry.Name()), nil)
		if err != nil || p == nil || !p.DocumentRootReady || p.NeedsDevServer {
			r.Skipped++
			continue
		}
		domain := strings.ToLower(entry.Name())
		if !environmentDomain.MatchString(domain) {
			domain = p.SuggestedDomain
		}
		r.addSite(environmentSite{Domains: []string{domain}, Root: p.DocumentRoot, Server: "nginx", Rewrite: p.Rewrite})
	}
}
