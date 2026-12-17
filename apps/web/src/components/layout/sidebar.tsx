"use client";

import * as React from "react";
import { Link, useLocation } from "react-router-dom";
import { motion } from "motion/react";
import {
  FileCog, Network, Terminal, DatabaseBackup, Stethoscope, CalendarClock, Radio, Brain, FileCode2,
  LayoutDashboard,
  Globe,
  Boxes,
  Layers,
  Database,
  ShieldCheck,
  Waypoints,
  Wrench,
  ScrollText,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useUI, useT } from "@/lib/store";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDesktopWindow } from "./titlebar";
import { AppMenu } from "./app-menu";

const NAV = [
  {
    group: "dev",
    items: [
      { href: "/", icon: LayoutDashboard, key: "nav.dashboard" as const },
      { href: "/sites", icon: Globe, key: "nav.sites" as const },
      { href: "/packages", icon: Boxes, key: "nav.packages" as const },
      { href: "/stacks", icon: Layers, key: "nav.stacks" as const },
      { href: "/configuration", icon: FileCog, key: "nav.configuration" as const },
      { href: "/rewrites", icon: FileCode2, key: "nav.rewrites" as const },
    ],
  },
  {
    group: "ops",
    items: [
      { href: "/databases", icon: Database, key: "nav.databases" as const },
      { href: "/tls", icon: ShieldCheck, key: "nav.tls" as const },
      { href: "/proxy", icon: Waypoints, key: "nav.proxy" as const },
      { href: "/network", icon: Network, key: "nav.network" as const },
      { href: "/environment", icon: Terminal, key: "nav.environment" as const },
      { href: "/tasks", icon: CalendarClock, key: "nav.tasks" as const },
      { href: "/tunnels", icon: Radio, key: "nav.tunnels" as const },
      { href: "/models", icon: Brain, key: "nav.models" as const },
      { href: "/backups", icon: DatabaseBackup, key: "nav.backups" as const },
      { href: "/diagnostics", icon: Stethoscope, key: "nav.diagnostics" as const },
      { href: "/tools", icon: Wrench, key: "nav.tools" as const },
      { href: "/logs", icon: ScrollText, key: "nav.logs" as const },
    ],
  },
];

export function Sidebar() {
  const preferredCollapsed = useUI((s) => s.sidebarCollapsed);
  const [narrow, setNarrow] = React.useState(false);
  React.useEffect(() => {
    // 侧栏展开态需要约 232px；在中等窗口保留内容宽度，避免顶栏和表单互相挤压。
    const media = window.matchMedia("(max-width: 1023px)");
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const collapsed = narrow || preferredCollapsed;
  const toggle = useUI((s) => s.toggleSidebar);
  const t = useT();
  const toggleLabel = t(collapsed ? "palette.expand" : "palette.collapse");
  const { pathname } = useLocation();
  const { isMac, isDesktop } = useDesktopWindow();
  const navRef = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [pathname, collapsed]);

  return (
    <motion.aside
      animate={{ width: collapsed ? 68 : 232 }}
      transition={{ type: "spring", stiffness: 420, damping: 36 }}
      className="nsb-sidebar relative z-20 flex h-full shrink-0 select-none flex-col"
    >
      {/* 品牌行整行可拖动窗口；菜单按钮可点击，双击最大化由 Wails 处理。 */}
      <div
        className={cn(
          "nsb-sidebar-brand flex shrink-0 items-center gap-2 px-4",
          collapsed && "justify-center px-2",
          isDesktop && isMac && !collapsed && "pl-[78px]",
          isDesktop && isMac && collapsed && "px-0"
        )}
        data-window-drag-region="deep"
      >
        {!(isDesktop && isMac && collapsed) && <AppMenu collapsed={collapsed} />}
        {!collapsed && <div className="h-full min-w-2 flex-1 self-stretch" />}
      </div>

      <nav ref={navRef} className="nsb-no-drag flex flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-2.5 py-1.5 no-scrollbar">
        {NAV.map((section) => (
          <div key={section.group} className="flex flex-col gap-0.5">
            {!collapsed && (
              // Apple 分组标题：小号次级文字，不做全大写
              <span className="mb-1 px-2.5 text-[11px] font-medium text-faint">
                {t(`nav.group.${section.group}` as "nav.group.dev")}
              </span>
            )}
            {section.items.map((item) => {
              const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(`${item.href}/`));
              const label = t(item.key);
              const body = (
                <Link
                  to={item.href}
                  aria-label={label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group relative flex h-9 items-center gap-2.5 rounded-full px-2.5 text-[13px] font-medium transition-colors active:scale-[0.98]",
                    active
                      ? "text-foreground"
                      : "text-secondary hover:bg-fill hover:text-foreground",
                    collapsed && "justify-center px-0"
                  )}
                >
                  {active && (
                    /* 悬浮选中胶囊：白色（深色抬升）+ 极淡投影 —— Apple 侧栏选中态，
                       不再用强调色指示条与光晕 */
                    <motion.span
                      layoutId="nav-active"
                      className="absolute inset-0 rounded-full bg-[var(--thumb-bg)] shadow-[var(--thumb-shadow)]"
                      transition={{ type: "spring", stiffness: 500, damping: 38 }}
                    />
                  )}
                  <item.icon
                    className={cn(
                      "relative h-[17px] w-[17px] shrink-0 transition-colors",
                      active ? "text-primary" : "text-faint group-hover:text-secondary"
                    )}
                    strokeWidth={active ? 2.15 : 1.8}
                  />
                  {!collapsed && <span className="relative truncate">{label}</span>}
                </Link>
              );
              return collapsed ? (
                <Tooltip key={item.href}>
                  <TooltipTrigger asChild>{body}</TooltipTrigger>
                  <TooltipContent side="right">{label}</TooltipContent>
                </Tooltip>
              ) : (
                <React.Fragment key={item.href}>{body}</React.Fragment>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="nsb-no-drag flex items-center gap-0.5 p-2.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              to="/settings"
              aria-label={t("nav.settings")}
              aria-current={pathname === "/settings" ? "page" : undefined}
              className={cn(
                "flex h-9 flex-1 items-center gap-2.5 rounded-full px-2.5 text-[13px] font-medium transition-colors",
                pathname === "/settings"
                  ? "bg-[var(--thumb-bg)] text-foreground shadow-[var(--thumb-shadow)]"
                  : "text-secondary hover:bg-fill hover:text-foreground",
                collapsed && "justify-center px-0"
              )}
            >
              <Settings className="h-[17px] w-[17px] shrink-0" strokeWidth={1.8} />
              {!collapsed && <span>{t("nav.settings")}</span>}
            </Link>
          </TooltipTrigger>
          {collapsed && <TooltipContent side="right">{t("nav.settings")}</TooltipContent>}
        </Tooltip>
        {!narrow && <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={toggle}
              aria-label={toggleLabel}
              aria-expanded={!collapsed}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-fill hover:text-secondary"
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">{toggleLabel}</TooltipContent>
        </Tooltip>}
      </div>
    </motion.aside>
  );
}
