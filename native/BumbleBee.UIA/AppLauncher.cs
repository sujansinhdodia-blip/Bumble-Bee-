using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using Microsoft.Win32;

namespace BumbleBee.UIA
{
    internal static class AppLauncher
    {
        private static readonly Dictionary<string, string[]> KnownAppAliases = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase)
        {
            { "chrome", new[] { "chrome.exe", @"C:\Program Files\Google\Chrome\Application\chrome.exe", @"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" } },
            { "google chrome", new[] { "chrome.exe" } },
            { "edge", new[] { "msedge.exe", @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" } },
            { "microsoft edge", new[] { "msedge.exe" } },
            { "word", new[] { "Winword.exe", "winword.exe" } },
            { "microsoft word", new[] { "Winword.exe", "winword.exe" } },
            { "excel", new[] { "excel.exe", "EXCEL.EXE" } },
            { "microsoft excel", new[] { "excel.exe", "EXCEL.EXE" } },
            { "powerpoint", new[] { "powerpnt.exe", "POWERPNT.EXE" } },
            { "microsoft powerpoint", new[] { "powerpnt.exe", "POWERPNT.EXE" } },
            { "onenote", new[] { "OneNote.exe", "onenote.exe" } },
            { "vscode", new[] { "Code.exe", Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\Microsoft VS Code\Code.exe") } },
            { "vs code", new[] { "Code.exe", Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\Microsoft VS Code\Code.exe") } },
            { "visual studio code", new[] { "Code.exe", Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\Microsoft VS Code\Code.exe") } },
            { "notepad", new[] { "notepad.exe" } },
            { "calculator", new[] { "calc.exe" } },
            { "calc", new[] { "calc.exe" } },
            { "explorer", new[] { "explorer.exe" } },
            { "file explorer", new[] { "explorer.exe" } },
            { "whatsapp", new[] { "whatsapp:", Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"WhatsApp\WhatsApp.exe") } },
            { "vlc", new[] { "vlc.exe" } },
            { "acrobat", new[] { "Acrobat.exe" } },
            { "outlook", new[] { "outlook.exe", "OUTLOOK.EXE" } },
            { "teams", new[] { "ms-teams:", "Teams.exe" } },
            { "spotify", new[] { "spotify:", Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), @"Spotify\Spotify.exe") } },
            { "settings", new[] { "ms-settings:" } }
        };

        private static readonly HashSet<string> AllowedSettingsPages = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "display", "sound", "notifications", "powersleep", "batterysaver",
            "storagesense", "network-wifi", "network-ethernet", "bluetooth",
            "connecteddevices", "personalization", "privacy", "privacy-microphone",
            "windowsupdate", "appsfeatures", "defaultapps", "about"
        };

        public static Dictionary<string, object> LaunchApplication(string target, string args)
        {
            if (string.IsNullOrWhiteSpace(target))
                throw new InvalidOperationException("Application target cannot be empty.");

            string clean = target.Trim();

            // Block arbitrary shell interpreters
            string lower = Path.GetFileName(clean).ToLowerInvariant();
            if (lower == "cmd.exe" || lower == "cmd" || lower == "powershell.exe" || lower == "powershell" || lower == "pwsh.exe" || lower == "wscript.exe" || lower == "cscript.exe" || lower == "mshta.exe")
                throw new UnauthorizedAccessException("Direct shell execution is disabled by Bumble Bee security policy.");

            // Check direct existing file/document path (e.g. .docx, .pdf, .txt, .exe)
            if (File.Exists(clean) || Directory.Exists(clean))
            {
                var psi = new ProcessStartInfo
                {
                    FileName = clean,
                    Arguments = args ?? "",
                    UseShellExecute = true
                };
                var proc = Process.Start(psi);
                return new Dictionary<string, object>
                {
                    { "launched", true },
                    { "resolvedPath", clean },
                    { "pid", proc != null ? proc.Id : 0 }
                };
            }

            // Check known aliases and registry App Paths
            string resolved = ResolveTarget(clean);
            if (string.IsNullOrEmpty(resolved))
                throw new InvalidOperationException("Could not find installed application: " + clean);

            var startInfo = new ProcessStartInfo
            {
                FileName = resolved,
                Arguments = args ?? "",
                UseShellExecute = true
            };
            var started = Process.Start(startInfo);
            return new Dictionary<string, object>
            {
                { "launched", true },
                { "resolvedPath", resolved },
                { "pid", started != null ? started.Id : 0 }
            };
        }

        public static Dictionary<string, object> OpenWindowsSettings(string page)
        {
            string p = (page ?? "display").Trim().ToLowerInvariant();
            if (!AllowedSettingsPages.Contains(p))
                throw new InvalidOperationException("Unsupported or unapproved settings page: " + p);

            Process.Start(new ProcessStartInfo
            {
                FileName = "ms-settings:" + p,
                UseShellExecute = true
            });
            return new Dictionary<string, object> { { "opened", "ms-settings:" + p } };
        }

        public static List<Dictionary<string, object>> ListInstalledApps(string query)
        {
            var results = new List<Dictionary<string, object>>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            string q = (query ?? "").Trim().ToLowerInvariant();

            // 1. Registry App Paths
            ScanAppPaths(Registry.LocalMachine, results, seen, q);
            ScanAppPaths(Registry.CurrentUser, results, seen, q);

            // 2. Start Menu Shortcuts
            string[] startDirs = {
                Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms),
                Environment.GetFolderPath(Environment.SpecialFolder.Programs)
            };

            foreach (var dir in startDirs)
            {
                if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) continue;
                try
                {
                    foreach (var lnk in Directory.GetFiles(dir, "*.lnk", SearchOption.AllDirectories))
                    {
                        string name = Path.GetFileNameWithoutExtension(lnk);
                        if (!string.IsNullOrEmpty(q) && !name.ToLowerInvariant().Contains(q)) continue;
                        if (seen.Add(name))
                        {
                            results.Add(new Dictionary<string, object> { { "name", name }, { "path", lnk }, { "source", "start_menu" } });
                        }
                    }
                }
                catch { }
            }

            return results;
        }

        private static void ScanAppPaths(RegistryKey root, List<Dictionary<string, object>> results, HashSet<string> seen, string q)
        {
            try
            {
                using (var key = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths"))
                {
                    if (key == null) return;
                    foreach (var sub in key.GetSubKeyNames())
                    {
                        using (var sk = key.OpenSubKey(sub))
                        {
                            object val = sk != null ? sk.GetValue(null) : null;
                            if (val == null) continue;
                            string path = val.ToString().Trim('"');
                            string name = Path.GetFileNameWithoutExtension(sub);
                            if (!string.IsNullOrEmpty(q) && !name.ToLowerInvariant().Contains(q) && !sub.ToLowerInvariant().Contains(q)) continue;
                            if (seen.Add(name) && File.Exists(path))
                            {
                                results.Add(new Dictionary<string, object> { { "name", name }, { "path", path }, { "source", "registry" } });
                            }
                        }
                    }
                }
            }
            catch { }
        }

        private static string ResolveTarget(string clean)
        {
            if (KnownAppAliases.ContainsKey(clean))
            {
                foreach (var candidate in KnownAppAliases[clean])
                {
                    if (candidate.EndsWith(":")) return candidate;
                    if (File.Exists(candidate)) return candidate;
                    string fromReg = LookupAppPathRegistry(candidate);
                    if (!string.IsNullOrEmpty(fromReg)) return fromReg;
                    string fromPath = LookupSystemPath(candidate);
                    if (!string.IsNullOrEmpty(fromPath)) return fromPath;
                }
            }

            string directReg = LookupAppPathRegistry(clean.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? clean : clean + ".exe");
            if (!string.IsNullOrEmpty(directReg)) return directReg;

            string directPath = LookupSystemPath(clean.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? clean : clean + ".exe");
            if (!string.IsNullOrEmpty(directPath)) return directPath;

            // Search Start Menu shortcuts
            var apps = ListInstalledApps(clean);
            if (apps.Count > 0) return apps[0]["path"].ToString();

            return null;
        }

        private static string LookupAppPathRegistry(string exeName)
        {
            foreach (var root in new[] { Registry.LocalMachine, Registry.CurrentUser })
            {
                try
                {
                    using (var key = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exeName))
                    {
                        if (key != null)
                        {
                            var val = key.GetValue(null);
                            if (val != null)
                            {
                                string p = val.ToString().Trim('"');
                                if (File.Exists(p)) return p;
                            }
                        }
                    }
                }
                catch { }
            }
            return null;
        }

        private static string LookupSystemPath(string exeName)
        {
            string sys = Path.Combine(Environment.SystemDirectory, exeName);
            if (File.Exists(sys)) return sys;
            string win = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), exeName);
            if (File.Exists(win)) return win;
            return null;
        }
    }
}

