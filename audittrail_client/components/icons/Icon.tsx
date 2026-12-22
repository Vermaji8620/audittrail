import type { CSSProperties } from "react";

export type IconName = "activity" | "alert" | "arrow-down" | "arrow-right" | "arrow-up" | "ban" | "bell" | "bucket" | "building" | "calendar" | "check" | "check-circle" | "check-sm" | "chevron" | "chevron-down" | "chevron-left" | "chevron-up" | "clock" | "cloud-account" | "columns" | "control" | "copy" | "dashboard" | "download" | "edit" | "evidence" | "exception" | "external" | "eye" | "file" | "filter" | "finding" | "firewall" | "framework" | "globe" | "hash" | "help" | "info" | "key" | "keyboard" | "lock" | "logout" | "mail" | "menu" | "monitor" | "moon" | "more" | "package" | "pause" | "play" | "plus" | "printer" | "refresh" | "remediation" | "report" | "scan" | "search" | "server" | "settings" | "severity" | "sidebar" | "sort" | "sun" | "terminal" | "trail" | "trash" | "upload" | "user-switch" | "users" | "x";

export const ICON_PATHS: Record<IconName, string> = {
 "dashboard": "<rect class=\"d\" x=\"4\" y=\"4\" width=\"7\" height=\"9\" rx=\"1.5\"/><rect x=\"4\" y=\"4\" width=\"7\" height=\"9\" rx=\"1.5\"/><rect x=\"13\" y=\"4\" width=\"7\" height=\"5\" rx=\"1.5\"/><rect x=\"13\" y=\"11\" width=\"7\" height=\"9\" rx=\"1.5\"/><rect x=\"4\" y=\"15\" width=\"7\" height=\"5\" rx=\"1.5\"/>",
 "cloud-account": "<path class=\"d\" d=\"M7 16h10.5a3.5 3.5 0 0 0 .3-7A5.5 5.5 0 0 0 7.2 7.6 4.2 4.2 0 0 0 7 16z\"/><path d=\"M7 16h10.5a3.5 3.5 0 0 0 .3-7A5.5 5.5 0 0 0 7.2 7.6 4.2 4.2 0 0 0 7 16z\"/><path d=\"M12 16v4M8.5 20h7\"/>",
 "scan": "<circle class=\"d\" cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 12l6-6\"/><circle cx=\"12\" cy=\"12\" r=\".6\" fill=\"currentColor\"/>",
 "finding": "<path class=\"d\" d=\"M6 4h11.5l-2.5 4 2.5 4H6z\"/><path d=\"M6 21V4h11.5l-2.5 4 2.5 4H6\"/>",
 "remediation": "<circle class=\"d\" cx=\"15.5\" cy=\"8.5\" r=\"4.5\"/><path d=\"M18.6 11.6a4.5 4.5 0 0 1-5.4-6.4l2.6 2.6 1.6-.4.4-1.6-2.6-2.6a4.5 4.5 0 0 1 6.4 5.4z\"/><path d=\"M12.4 11.6 5 19a1.4 1.4 0 0 0 2 2l7.4-7.4\"/>",
 "terminal": "<rect class=\"d\" x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2.5\"/><rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2.5\"/><path d=\"M7 10l3 2.2L7 14.4M13 15h4\"/>",
 "check": "<rect class=\"d\" x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"3.5\"/><rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"3.5\"/><path d=\"M8.2 12.4l2.6 2.6 5-5.4\"/>",
 "framework": "<path class=\"d\" d=\"M12 4 3.5 8.5 12 13l8.5-4.5z\"/><path d=\"M12 4 3.5 8.5 12 13l8.5-4.5z\"/><path d=\"M3.5 12.5 12 17l8.5-4.5M3.5 16.5 12 21l8.5-4.5\"/>",
 "control": "<path class=\"d\" d=\"M12 3.5 19 6v5.5c0 4.4-3 7.7-7 9-4-1.3-7-4.6-7-9V6z\"/><path d=\"M12 3.5 19 6v5.5c0 4.4-3 7.7-7 9-4-1.3-7-4.6-7-9V6z\"/><path d=\"M9 12l2.2 2.2L15.2 10\"/>",
 "exception": "<path class=\"d\" d=\"M12 3.5 19 6v5.5c0 4.4-3 7.7-7 9-4-1.3-7-4.6-7-9V6z\"/><path d=\"M12 3.5 19 6v5.5c0 4.4-3 7.7-7 9-4-1.3-7-4.6-7-9V6z\"/><circle cx=\"12\" cy=\"11.5\" r=\"3.4\"/><path d=\"M12 9.8v1.9l1.2.8\"/>",
 "evidence": "<path class=\"d\" d=\"M6 3h8l4 4v14H6z\"/><path d=\"M6 3h8l4 4v14H6zM14 3v4h4\"/><path d=\"M9.2 17.5v-1.3a2.8 2.8 0 0 1 5.6 0v1.3M12 14.6v3\"/><path d=\"M9 12.2a4.2 4.2 0 0 1 6 0\"/>",
 "package": "<path class=\"d\" d=\"M4 8l8-4 8 4-8 4z\"/><path d=\"M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8\"/><path d=\"M8 6l8 4\"/>",
 "report": "<rect class=\"d\" x=\"4.5\" y=\"3\" width=\"15\" height=\"18\" rx=\"2\"/><rect x=\"4.5\" y=\"3\" width=\"15\" height=\"18\" rx=\"2\"/><path d=\"M8.5 17v-3M12 17v-7M15.5 17v-4.5\"/>",
 "activity": "<path class=\"d\" d=\"M3 12h4l2-5 4 10 2-5h6v8H3z\" fill-opacity=\".1\"/><path d=\"M3 12h4l2-5 4 10 2-5h6\"/>",
 "users": "<circle class=\"d\" cx=\"9\" cy=\"8\" r=\"3.5\"/><circle cx=\"9\" cy=\"8\" r=\"3.5\"/><path d=\"M2.8 20c0-3.4 2.8-5.6 6.2-5.6s6.2 2.2 6.2 5.6M15.5 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.7 3.2 2.5 3.2 5.2\"/>",
 "settings": "<circle class=\"d\" cx=\"16\" cy=\"7\" r=\"2.2\"/><circle class=\"d\" cx=\"9\" cy=\"17\" r=\"2.2\"/><path d=\"M4 7h9.8M18.2 7H20M4 17h2.8M11.2 17H20\"/><circle cx=\"16\" cy=\"7\" r=\"2.2\"/><circle cx=\"9\" cy=\"17\" r=\"2.2\"/>",
 "search": "<circle class=\"d\" cx=\"11\" cy=\"11\" r=\"6.5\"/><circle cx=\"11\" cy=\"11\" r=\"6.5\"/><path d=\"M16 16l4.5 4.5\"/>",
 "bell": "<path class=\"d\" d=\"M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z\"/><path d=\"M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0\"/>",
 "help": "<circle class=\"d\" cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M9.7 9.6a2.4 2.4 0 1 1 3.3 2.2c-.6.3-1 .8-1 1.5v.4\"/><circle cx=\"12\" cy=\"16.6\" r=\".5\" fill=\"currentColor\"/>",
 "bucket": "<path class=\"d\" d=\"M5 6.5h14l-1.6 12.6a1.5 1.5 0 0 1-1.5 1.3H8.1a1.5 1.5 0 0 1-1.5-1.3z\"/><path d=\"M5 6.5l1.6 12.6a1.5 1.5 0 0 0 1.5 1.3h7.8a1.5 1.5 0 0 0 1.5-1.3L19 6.5\"/><ellipse cx=\"12\" cy=\"6.5\" rx=\"7\" ry=\"2.3\"/>",
 "key": "<circle class=\"d\" cx=\"8\" cy=\"15.5\" r=\"4\"/><circle cx=\"8\" cy=\"15.5\" r=\"4\"/><path d=\"M10.9 12.6 19.5 4M16 7.5l2.5 2.5M18 5.5l2 2\"/>",
 "server": "<rect class=\"d\" x=\"4\" y=\"4\" width=\"16\" height=\"7\" rx=\"2\"/><rect x=\"4\" y=\"4\" width=\"16\" height=\"7\" rx=\"2\"/><rect x=\"4\" y=\"13\" width=\"16\" height=\"7\" rx=\"2\"/><path d=\"M8 7.5h.01M8 16.5h.01M12 7.5h4M12 16.5h4\"/>",
 "firewall": "<rect class=\"d\" x=\"3.5\" y=\"5\" width=\"17\" height=\"14\" rx=\"1.5\"/><rect x=\"3.5\" y=\"5\" width=\"17\" height=\"14\" rx=\"1.5\"/><path d=\"M3.5 9.7h17M3.5 14.3h17M9 5v4.7M15 5v4.7M12 9.7v4.6M7 14.3V19M17 14.3V19\"/>",
 "lock": "<rect class=\"d\" x=\"5\" y=\"10.5\" width=\"14\" height=\"10\" rx=\"2\"/><rect x=\"5\" y=\"10.5\" width=\"14\" height=\"10\" rx=\"2\"/><path d=\"M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5V17\"/>",
 "calendar": "<rect class=\"d\" x=\"4\" y=\"5.5\" width=\"16\" height=\"15\" rx=\"2\"/><rect x=\"4\" y=\"5.5\" width=\"16\" height=\"15\" rx=\"2\"/><path d=\"M4 10h16M8.5 3.5v4M15.5 3.5v4\"/>",
 "download": "<path class=\"d\" d=\"M5 16.5h14v3H5z\"/><path d=\"M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14\"/>",
 "trail": "<circle class=\"d\" cx=\"5\" cy=\"18.5\" r=\"2.2\"/><circle class=\"d\" cx=\"19\" cy=\"5.5\" r=\"2.2\"/><path d=\"M6.8 17.4c3-1.4 2.6-5.4 5.2-5.4s2.6-4.3 5.2-5.6\" stroke-dasharray=\"2 2.6\"/><circle cx=\"5\" cy=\"18.5\" r=\"2.2\"/><circle cx=\"19\" cy=\"5.5\" r=\"2.2\"/><circle cx=\"12\" cy=\"12\" r=\"1.2\" fill=\"currentColor\"/>",
 "severity": "<path class=\"d\" d=\"M12 4 21 19.5H3z\"/><path d=\"M10.7 5.2a1.5 1.5 0 0 1 2.6 0l7.6 13a1.5 1.5 0 0 1-1.3 2.3H4.4a1.5 1.5 0 0 1-1.3-2.3z\"/><path d=\"M12 10v4\"/><circle cx=\"12\" cy=\"16.8\" r=\".5\" fill=\"currentColor\"/>",
 "chevron": "<path d=\"M9 6l6 6-6 6\"/>",
 "plus": "<path d=\"M12 5v14M5 12h14\"/>",
 "sun": "<circle class=\"d\" cx=\"12\" cy=\"12\" r=\"4\"/><circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4\"/>",
 "moon": "<path class=\"d\" d=\"M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z\"/><path d=\"M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z\"/>",
 "building": "<path class=\"d\" d=\"M5 21V5.5L13 3v18\"/><path d=\"M5 21V5.5L13 3v18M13 9l6 2v10M3 21h18M8.5 8.5v.01M8.5 12v.01M8.5 15.5v.01\"/>",
 "x": "<path d=\"M6 6l12 12M18 6 6 18\"/>",
 "check-sm": "<path d=\"M5 12.5l4.5 4.5L19 7.5\"/>",
 "chevron-down": "<path d=\"M6 9l6 6 6-6\"/>",
 "chevron-left": "<path d=\"M15 6l-6 6 6 6\"/>",
 "chevron-up": "<path d=\"M6 15l6-6 6 6\"/>",
 "menu": "<path d=\"M4 7h16M4 12h16M4 17h16\"/>",
 "logout": "<path class=\"d\" d=\"M4 4h9v16H4z\"/><path d=\"M13 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7M16 8l4 4-4 4M20 12H10\"/>",
 "copy": "<rect class=\"d\" x=\"8\" y=\"8\" width=\"12\" height=\"12\" rx=\"2\"/><rect x=\"8\" y=\"8\" width=\"12\" height=\"12\" rx=\"2\"/><path d=\"M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2\"/>",
 "external": "<path d=\"M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4\"/>",
 "filter": "<path class=\"d\" d=\"M4 5h16l-6 7.5V19l-4-2v-4.5z\"/><path d=\"M4 5h16l-6 7.5V19l-4-2v-4.5z\"/>",
 "columns": "<rect class=\"d\" x=\"3.5\" y=\"4.5\" width=\"6\" height=\"15\" rx=\"1.5\"/><rect x=\"3.5\" y=\"4.5\" width=\"17\" height=\"15\" rx=\"2\"/><path d=\"M9.5 4.5v15M15 4.5v15\"/>",
 "more": "<circle cx=\"5.5\" cy=\"12\" r=\"1.3\" fill=\"currentColor\"/><circle cx=\"12\" cy=\"12\" r=\"1.3\" fill=\"currentColor\"/><circle cx=\"18.5\" cy=\"12\" r=\"1.3\" fill=\"currentColor\"/>",
 "sort": "<path d=\"M8 5v14M5 8l3-3 3 3M16 19V5M13 16l3 3 3-3\"/>",
 "arrow-up": "<path d=\"M12 19V5M6 11l6-6 6 6\"/>",
 "arrow-down": "<path d=\"M12 5v14M6 13l6 6 6-6\"/>",
 "arrow-right": "<path d=\"M5 12h14M13 6l6 6-6 6\"/>",
 "eye": "<path class=\"d\" d=\"M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z\"/><path d=\"M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>",
 "upload": "<path class=\"d\" d=\"M5 16.5h14v3H5z\"/><path d=\"M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14\"/>",
 "file": "<path class=\"d\" d=\"M6 3h8l4 4v14H6z\"/><path d=\"M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6\"/>",
 "clock": "<circle class=\"d\" cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M12 7.5V12l3 2\"/>",
 "refresh": "<path d=\"M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4\"/>",
 "sidebar": "<rect class=\"d\" x=\"3.5\" y=\"4.5\" width=\"6\" height=\"15\" rx=\"1.5\"/><rect x=\"3.5\" y=\"4.5\" width=\"17\" height=\"15\" rx=\"2\"/><path d=\"M9.5 4.5v15\"/>",
 "play": "<path class=\"d\" d=\"M8 5.5v13l10.5-6.5z\"/><path d=\"M8 5.5v13l10.5-6.5z\"/>",
 "printer": "<rect class=\"d\" x=\"4\" y=\"9\" width=\"16\" height=\"8\" rx=\"2\"/><path d=\"M7 9V4h10v5M7 17H6a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-1\"/><rect x=\"7\" y=\"14\" width=\"10\" height=\"6\" rx=\"1\"/>",
 "user-switch": "<circle class=\"d\" cx=\"10\" cy=\"8\" r=\"3.5\"/><circle cx=\"10\" cy=\"8\" r=\"3.5\"/><path d=\"M3.5 20c0-3.4 2.9-5.6 6.5-5.6 1.4 0 2.7.3 3.7.9M16 14l3 3-3 3M19 17h-5\"/>",
 "info": "<circle class=\"d\" cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M12 11v5.5\"/><circle cx=\"12\" cy=\"7.8\" r=\".6\" fill=\"currentColor\"/>",
 "alert": "<circle class=\"d\" cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M12 7.5v5.5\"/><circle cx=\"12\" cy=\"16.3\" r=\".6\" fill=\"currentColor\"/>",
 "check-circle": "<circle class=\"d\" cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M8.3 12.3l2.5 2.5 5-5.2\"/>",
 "ban": "<circle class=\"d\" cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M6 6l12 12\"/>",
 "pause": "<rect class=\"d\" x=\"6\" y=\"5\" width=\"4\" height=\"14\" rx=\"1\"/><rect x=\"6\" y=\"5\" width=\"4\" height=\"14\" rx=\"1\"/><rect x=\"14\" y=\"5\" width=\"4\" height=\"14\" rx=\"1\"/>",
 "monitor": "<rect class=\"d\" x=\"3\" y=\"4.5\" width=\"18\" height=\"12\" rx=\"2\"/><rect x=\"3\" y=\"4.5\" width=\"18\" height=\"12\" rx=\"2\"/><path d=\"M8.5 20h7M12 16.5V20\"/>",
 "globe": "<circle class=\"d\" cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M3.5 12h17M12 3.5c2.5 2.4 3.7 5.2 3.7 8.5s-1.2 6.1-3.7 8.5c-2.5-2.4-3.7-5.2-3.7-8.5S9.5 5.9 12 3.5z\"/>",
 "mail": "<rect class=\"d\" x=\"3.5\" y=\"5.5\" width=\"17\" height=\"13\" rx=\"2\"/><rect x=\"3.5\" y=\"5.5\" width=\"17\" height=\"13\" rx=\"2\"/><path d=\"M4 7l8 6 8-6\"/>",
 "trash": "<path class=\"d\" d=\"M6.5 7h11l-1 13h-9z\"/><path d=\"M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5\"/>",
 "edit": "<path class=\"d\" d=\"M4 20l1-4.5L15.5 5 19 8.5 8.5 19z\"/><path d=\"M4 20l1-4.5L15.5 5 19 8.5 8.5 19zM13.5 7l3.5 3.5\"/>",
 "hash": "<path d=\"M5 9h15M4 15h15M10 4 8 20M16 4l-2 16\"/>",
 "keyboard": "<rect class=\"d\" x=\"2.5\" y=\"6\" width=\"19\" height=\"12\" rx=\"2\"/><rect x=\"2.5\" y=\"6\" width=\"19\" height=\"12\" rx=\"2\"/><path d=\"M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7 14h10\"/>"
};

export function Icon({ name, size = 18, className = "", style, label }: { name: IconName; size?: number; className?: string; style?: CSSProperties; label?: string }) {
  return (
    <svg
      className={`ic shrink-0 ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={style}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] }}
    />
  );
}
