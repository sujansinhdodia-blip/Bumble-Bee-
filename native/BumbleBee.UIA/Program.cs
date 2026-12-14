using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace BumbleBee.UIA
{
    internal static class Program
    {
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 50 * 1024 * 1024 };

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [STAThread]
        static int Main(string[] args)
        {
            SetProcessDPIAware();
            Console.InputEncoding = Encoding.UTF8;
            Console.OutputEncoding = Encoding.UTF8;

            if (args.Length > 0 && args[0] == "--daemon")
            {
                RunDaemonLoop();
                return 0;
            }

            if (args.Length > 0 && args[0] == "--cmd")
            {
                string input = Console.In.ReadToEnd();
                if (string.IsNullOrWhiteSpace(input) && args.Length > 1)
                {
                    input = string.Join(" ", args, 1, args.Length - 1);
                }
                var resp = DispatchJson(input);
                Console.WriteLine(Json.Serialize(resp));
                return 0;
            }

            Console.WriteLine(Json.Serialize(new Dictionary<string, object>
            {
                { "ok", true },
                { "data", new Dictionary<string, object> { { "name", "BumbleBee.UIA" }, { "version", "1.0.0" } } }
            }));
            return 0;
        }

        private static void RunDaemonLoop()
        {
            string line;
            while ((line = Console.ReadLine()) != null)
            {
                if (string.IsNullOrWhiteSpace(line)) continue;
                var resp = DispatchJson(line);
                Console.WriteLine(Json.Serialize(resp));
                Console.Out.Flush();
            }
        }

        private static Dictionary<string, object> DispatchJson(string raw)
        {
            string reqId = null;
            try
            {
                var req = Json.Deserialize<Dictionary<string, object>>(raw);
                if (req == null) return Error(null, "Invalid JSON payload");

                reqId = req.ContainsKey("id") && req["id"] != null ? req["id"].ToString() : null;
                string cmd = req.ContainsKey("command") && req["command"] != null ? req["command"].ToString() : "";
                var payload = req.ContainsKey("payload") && req["payload"] is Dictionary<string, object>
                    ? (Dictionary<string, object>)req["payload"]
                    : new Dictionary<string, object>();

                object data = ExecuteCommand(cmd, payload);
                var result = new Dictionary<string, object>
                {
                    { "ok", true },
                    { "data", data }
                };
                if (reqId != null) result["id"] = reqId;
                return result;
            }
            catch (Exception ex)
            {
                return Error(reqId, ex.Message);
            }
        }

        private static Dictionary<string, object> Error(string id, string message)
        {
            var res = new Dictionary<string, object>
            {
                { "ok", false },
                { "error", message }
            };
            if (id != null) res["id"] = id;
            return res;
        }

        private static object ExecuteCommand(string cmd, Dictionary<string, object> p)
        {
            switch (cmd)
            {
                case "ping":
                    return new Dictionary<string, object>
                    {
                        { "status", "ready" },
                        { "pid", Process.GetCurrentProcess().Id },
                        { "clrVersion", Environment.Version.ToString() }
                    };

                case "list_windows":
                    return WindowInputHelper.ListWindows();

                case "focus_window":
                    return WindowInputHelper.FocusWindow(GetStr(p, "hwnd"), GetStr(p, "query"));

                case "window_action":
                    return WindowInputHelper.PerformWindowAction(GetStr(p, "action"), GetStr(p, "hwnd"), GetStr(p, "query"));

                case "launch_app":
                    return AppLauncher.LaunchApplication(GetStr(p, "target"), GetStr(p, "args"));

                case "list_installed_apps":
                    return AppLauncher.ListInstalledApps(GetStr(p, "query"));

                case "inspect_ui":
                    return UiaHelper.InspectWindow(GetStr(p, "hwnd"), GetStr(p, "query"), GetInt(p, "maxElements", 60));

                case "uia_click":
                    return UiaHelper.ClickElement(GetStr(p, "hwnd"), GetStr(p, "query"), GetStr(p, "name"), GetStr(p, "automationId"), GetStr(p, "controlType"));

                case "uia_set_text":
                    return UiaHelper.SetElementText(GetStr(p, "hwnd"), GetStr(p, "query"), GetStr(p, "name"), GetStr(p, "automationId"), GetStr(p, "text"));

                case "mouse_move":
                    return WindowInputHelper.MoveMouse(GetInt(p, "x", 0), GetInt(p, "y", 0));

                case "mouse_click":
                    return WindowInputHelper.ClickMouse(GetStr(p, "button", "left"), p.ContainsKey("x") ? (int?)GetInt(p, "x", 0) : null, p.ContainsKey("y") ? (int?)GetInt(p, "y", 0) : null);

                case "mouse_scroll":
                    return WindowInputHelper.ScrollMouse(GetInt(p, "delta", -360), p.ContainsKey("x") ? (int?)GetInt(p, "x", 0) : null, p.ContainsKey("y") ? (int?)GetInt(p, "y", 0) : null);

                case "keyboard_type":
                    return WindowInputHelper.TypeText(GetStr(p, "text"), GetInt(p, "delayMs", 2));

                case "keyboard_shortcut":
                    return WindowInputHelper.SendShortcut(GetStrArray(p, "keys"));

                case "capture_screen":
                    return CaptureScreen(GetStr(p, "mode", "full"), GetStr(p, "outPath"));

                case "get_audio_status":
                    return AudioAndSystemHelper.GetAudioStatus();

                case "set_volume":
                    return AudioAndSystemHelper.SetVolume(GetInt(p, "level", 50));

                case "set_mute":
                    return AudioAndSystemHelper.SetMute(GetBool(p, "muted", false));

                case "media_control":
                    return WindowInputHelper.SendMediaKey(GetStr(p, "action", "play_pause"));

                case "lock_workstation":
                    return AudioAndSystemHelper.LockWorkstation();

                case "open_settings":
                    return AppLauncher.OpenWindowsSettings(GetStr(p, "page", "display"));

                case "system_metrics":
                    return AudioAndSystemHelper.GetSystemMetrics();

                case "sapi_speak":
                    return AudioAndSystemHelper.SapiSpeak(GetStr(p, "text"), GetInt(p, "rate", 0), GetStr(p, "voice"));

                case "sapi_stop":
                    return AudioAndSystemHelper.SapiStop();

                case "sapi_voices":
                    return AudioAndSystemHelper.SapiVoices();

                case "office_word_insert":
                    return AudioAndSystemHelper.InsertTextIntoWord(GetStr(p, "text"), GetStr(p, "filePath"));

                default:
                    throw new InvalidOperationException("Unknown UIA command: " + cmd);
            }
        }

        private static object CaptureScreen(string mode, string outPath)
        {
            Rectangle bounds;
            if (mode == "active_window")
            {
                bounds = WindowInputHelper.GetForegroundBounds();
            }
            else
            {
                var vs = System.Windows.Forms.SystemInformation.VirtualScreen;
                bounds = new Rectangle(vs.Left, vs.Top, vs.Width, vs.Height);
            }

            if (bounds.Width <= 0 || bounds.Height <= 0)
            {
                bounds = System.Windows.Forms.Screen.PrimaryScreen.Bounds;
            }

            using (var bmp = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format24bppRgb))
            {
                using (var g = Graphics.FromImage(bmp))
                {
                    g.CopyFromScreen(bounds.Location, Point.Empty, bounds.Size);
                }

                // Scale down large screenshots slightly if > 1920px wide so vision LLM payload stays crisp and fast
                Bitmap finalBmp = bmp;
                bool disposed = false;
                if (bmp.Width > 1920)
                {
                    int newW = 1920;
                    int newH = (int)Math.Round(bmp.Height * (1920.0 / bmp.Width));
                    finalBmp = new Bitmap(bmp, new Size(newW, newH));
                    disposed = true;
                }

                try
                {
                    if (!string.IsNullOrWhiteSpace(outPath))
                    {
                        string dir = Path.GetDirectoryName(outPath);
                        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                        finalBmp.Save(outPath, ImageFormat.Png);
                    }

                    using (var ms = new MemoryStream())
                    {
                        finalBmp.Save(ms, ImageFormat.Png);
                        string base64 = Convert.ToBase64String(ms.ToArray());
                        return new Dictionary<string, object>
                        {
                            { "width", finalBmp.Width },
                            { "height", finalBmp.Height },
                            { "mode", mode },
                            { "outPath", outPath ?? "" },
                            { "base64Png", base64 }
                        };
                    }
                }
                finally
                {
                    if (disposed) finalBmp.Dispose();
                }
            }
        }

        internal static string GetStr(Dictionary<string, object> p, string key, string fallback = "")
        {
            if (p != null && p.ContainsKey(key) && p[key] != null) return p[key].ToString();
            return fallback;
        }

        internal static int GetInt(Dictionary<string, object> p, string key, int fallback)
        {
            if (p != null && p.ContainsKey(key) && p[key] != null)
            {
                int val;
                if (int.TryParse(p[key].ToString(), out val)) return val;
            }
            return fallback;
        }

        internal static bool GetBool(Dictionary<string, object> p, string key, bool fallback)
        {
            if (p != null && p.ContainsKey(key) && p[key] != null)
            {
                bool val;
                if (bool.TryParse(p[key].ToString(), out val)) return val;
            }
            return fallback;
        }

        internal static string[] GetStrArray(Dictionary<string, object> p, string key)
        {
            if (p == null || !p.ContainsKey(key) || p[key] == null) return new string[0];
            var objArr = p[key] as object[];
            if (objArr != null)
            {
                var list = new List<string>();
                foreach (var item in objArr) if (item != null) list.Add(item.ToString());
                return list.ToArray();
            }
            var arrList = p[key] as System.Collections.ArrayList;
            if (arrList != null)
            {
                var list = new List<string>();
                foreach (var item in arrList) if (item != null) list.Add(item.ToString());
                return list.ToArray();
            }
            return new string[0];
        }
    }
}

