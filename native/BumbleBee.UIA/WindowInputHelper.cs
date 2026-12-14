using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace BumbleBee.UIA
{
    internal static class WindowInputHelper
    {
        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        [DllImport("user32.dll")]
        private static extern bool SetCursorPos(int X, int Y);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

        private const int SW_RESTORE = 9;
        private const int SW_MINIMIZE = 6;
        private const int SW_MAXIMIZE = 3;
        private const uint WM_CLOSE = 0x0010;

        private const uint INPUT_MOUSE = 0;
        private const uint INPUT_KEYBOARD = 1;
        private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
        private const uint MOUSEEVENTF_LEFTUP = 0x0004;
        private const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
        private const uint MOUSEEVENTF_RIGHTUP = 0x0010;
        private const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
        private const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
        private const uint MOUSEEVENTF_WHEEL = 0x0800;

        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const uint KEYEVENTF_UNICODE = 0x0004;
        private const uint KEYEVENTF_EXTENDEDKEY = 0x0001;

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left, Top, Right, Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct INPUT
        {
            public uint type;
            public InputUnion U;
        }

        [StructLayout(LayoutKind.Explicit)]
        private struct InputUnion
        {
            [FieldOffset(0)] public MOUSEINPUT mi;
            [FieldOffset(0)] public KEYBDINPUT ki;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MOUSEINPUT
        {
            public int dx;
            public int dy;
            public uint mouseData;
            public uint dwFlags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct KEYBDINPUT
        {
            public ushort wVk;
            public ushort wScan;
            public uint dwFlags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        public static List<Dictionary<string, object>> ListWindows()
        {
            var list = new List<Dictionary<string, object>>();
            IntPtr fg = GetForegroundWindow();

            EnumWindows((hWnd, lParam) =>
            {
                if (!IsWindowVisible(hWnd)) return true;
                int len = GetWindowTextLength(hWnd);
                if (len <= 0) return true;

                var sb = new StringBuilder(len + 1);
                GetWindowText(hWnd, sb, sb.Capacity);
                string title = sb.ToString().Trim();
                if (string.IsNullOrEmpty(title)) return true;

                uint pid;
                GetWindowThreadProcessId(hWnd, out pid);
                string procName = "unknown";
                try { procName = Process.GetProcessById((int)pid).ProcessName; } catch { }

                RECT r;
                GetWindowRect(hWnd, out r);
                if (r.Right - r.Left <= 0 || r.Bottom - r.Top <= 0) return true;

                list.Add(new Dictionary<string, object>
                {
                    { "hwnd", "0x" + hWnd.ToInt64().ToString("X") },
                    { "pid", (int)pid },
                    { "processName", procName },
                    { "title", title },
                    { "isMinimized", IsIconic(hWnd) },
                    { "isForeground", hWnd == fg },
                    { "bounds", new Dictionary<string, object>
                        {
                            { "x", r.Left },
                            { "y", r.Top },
                            { "width", r.Right - r.Left },
                            { "height", r.Bottom - r.Top }
                        }
                    }
                });
                return true;
            }, IntPtr.Zero);

            return list;
        }

        public static IntPtr ResolveWindow(string hwndHex, string query)
        {
            if (!string.IsNullOrWhiteSpace(hwndHex))
            {
                string clean = hwndHex.Trim().Replace("0x", "").Replace("0X", "");
                long val;
                if (long.TryParse(clean, System.Globalization.NumberStyles.HexNumber, null, out val))
                {
                    return new IntPtr(val);
                }
            }

            if (string.IsNullOrWhiteSpace(query))
            {
                return GetForegroundWindow();
            }

            string q = query.Trim().ToLowerInvariant();
            var windows = ListWindows();
            foreach (var w in windows)
            {
                string title = w["title"].ToString().ToLowerInvariant();
                string proc = w["processName"].ToString().ToLowerInvariant();
                if (title.Contains(q) || proc.Contains(q))
                {
                    string h = w["hwnd"].ToString().Replace("0x", "");
                    long val;
                    if (long.TryParse(h, System.Globalization.NumberStyles.HexNumber, null, out val))
                        return new IntPtr(val);
                }
            }
            return IntPtr.Zero;
        }

        public static Dictionary<string, object> FocusWindow(string hwndHex, string query)
        {
            IntPtr hWnd = ResolveWindow(hwndHex, query);
            if (hWnd == IntPtr.Zero)
                throw new InvalidOperationException("Window not found matching: " + (query ?? hwndHex));

            if (IsIconic(hWnd)) ShowWindow(hWnd, SW_RESTORE);

            IntPtr fg = GetForegroundWindow();
            uint dummy;
            uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out dummy) : 0;
            uint curThread = GetCurrentThreadId();

            if (fgThread != 0 && fgThread != curThread) AttachThreadInput(curThread, fgThread, true);
            SetForegroundWindow(hWnd);
            if (fgThread != 0 && fgThread != curThread) AttachThreadInput(curThread, fgThread, false);

            var sb = new StringBuilder(256);
            GetWindowText(hWnd, sb, sb.Capacity);
            return new Dictionary<string, object>
            {
                { "focused", true },
                { "hwnd", "0x" + hWnd.ToInt64().ToString("X") },
                { "title", sb.ToString() }
            };
        }

        public static Dictionary<string, object> PerformWindowAction(string action, string hwndHex, string query)
        {
            IntPtr hWnd = ResolveWindow(hwndHex, query);
            if (hWnd == IntPtr.Zero)
                throw new InvalidOperationException("Target window not found.");

            switch ((action ?? "").ToLowerInvariant())
            {
                case "minimize":
                    ShowWindow(hWnd, SW_MINIMIZE);
                    break;
                case "maximize":
                    ShowWindow(hWnd, SW_MAXIMIZE);
                    break;
                case "restore":
                    ShowWindow(hWnd, SW_RESTORE);
                    break;
                case "close":
                    PostMessage(hWnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
                    break;
                default:
                    throw new InvalidOperationException("Unsupported window action: " + action);
            }

            return new Dictionary<string, object>
            {
                { "action", action },
                { "hwnd", "0x" + hWnd.ToInt64().ToString("X") }
            };
        }

        public static Rectangle GetForegroundBounds()
        {
            IntPtr fg = GetForegroundWindow();
            RECT r;
            if (fg != IntPtr.Zero && GetWindowRect(fg, out r))
            {
                return new Rectangle(r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top);
            }
            return Rectangle.Empty;
        }

        public static Dictionary<string, object> MoveMouse(int x, int y)
        {
            SetCursorPos(x, y);
            return new Dictionary<string, object> { { "x", x }, { "y", y } };
        }

        public static Dictionary<string, object> ClickMouse(string button, int? x, int? y)
        {
            if (x.HasValue && y.HasValue) SetCursorPos(x.Value, y.Value);

            var inputs = new List<INPUT>();
            switch ((button ?? "left").ToLowerInvariant())
            {
                case "right":
                    inputs.Add(MouseBtn(MOUSEEVENTF_RIGHTDOWN));
                    inputs.Add(MouseBtn(MOUSEEVENTF_RIGHTUP));
                    break;
                case "middle":
                    inputs.Add(MouseBtn(MOUSEEVENTF_MIDDLEDOWN));
                    inputs.Add(MouseBtn(MOUSEEVENTF_MIDDLEUP));
                    break;
                case "double":
                    inputs.Add(MouseBtn(MOUSEEVENTF_LEFTDOWN));
                    inputs.Add(MouseBtn(MOUSEEVENTF_LEFTUP));
                    inputs.Add(MouseBtn(MOUSEEVENTF_LEFTDOWN));
                    inputs.Add(MouseBtn(MOUSEEVENTF_LEFTUP));
                    break;
                default:
                    inputs.Add(MouseBtn(MOUSEEVENTF_LEFTDOWN));
                    inputs.Add(MouseBtn(MOUSEEVENTF_LEFTUP));
                    break;
            }

            SendInput((uint)inputs.Count, inputs.ToArray(), Marshal.SizeOf(typeof(INPUT)));
            return new Dictionary<string, object> { { "clicked", button }, { "x", x }, { "y", y } };
        }

        public static Dictionary<string, object> ScrollMouse(int delta, int? x, int? y)
        {
            if (x.HasValue && y.HasValue) SetCursorPos(x.Value, y.Value);
            var inp = new INPUT
            {
                type = INPUT_MOUSE,
                U = new InputUnion
                {
                    mi = new MOUSEINPUT { dwFlags = MOUSEEVENTF_WHEEL, mouseData = unchecked((uint)delta) }
                }
            };
            SendInput(1, new[] { inp }, Marshal.SizeOf(typeof(INPUT)));
            return new Dictionary<string, object> { { "scrolled", delta } };
        }

        public static Dictionary<string, object> TypeText(string text, int delayMs)
        {
            if (string.IsNullOrEmpty(text)) return new Dictionary<string, object> { { "typedLength", 0 } };
            foreach (char ch in text)
            {
                if (ch == '\r') continue;
                if (ch == '\n')
                {
                    SendKeyCombo(new ushort[] { 0x0D });
                    continue;
                }
                var down = new INPUT
                {
                    type = INPUT_KEYBOARD,
                    U = new InputUnion { ki = new KEYBDINPUT { wVk = 0, wScan = ch, dwFlags = KEYEVENTF_UNICODE } }
                };
                var up = new INPUT
                {
                    type = INPUT_KEYBOARD,
                    U = new InputUnion { ki = new KEYBDINPUT { wVk = 0, wScan = ch, dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP } }
                };
                SendInput(2, new[] { down, up }, Marshal.SizeOf(typeof(INPUT)));
                if (delayMs > 0) Thread.Sleep(delayMs);
            }
            return new Dictionary<string, object> { { "typedLength", text.Length } };
        }

        public static Dictionary<string, object> SendShortcut(string[] keys)
        {
            if (keys == null || keys.Length == 0) throw new InvalidOperationException("No keys supplied.");
            var vks = new List<ushort>();
            foreach (var k in keys)
            {
                ushort vk = MapKey(k);
                if (vk == 0) throw new InvalidOperationException("Unsupported key: " + k);
                vks.Add(vk);
            }
            SendKeyCombo(vks.ToArray());
            return new Dictionary<string, object> { { "keys", keys } };
        }

        public static Dictionary<string, object> SendMediaKey(string action)
        {
            ushort vk;
            switch ((action ?? "").ToLowerInvariant())
            {
                case "play_pause": vk = 0xB3; break;
                case "next": vk = 0xB0; break;
                case "prev": vk = 0xB1; break;
                case "stop": vk = 0xB2; break;
                default: throw new InvalidOperationException("Unknown media action: " + action);
            }
            SendKeyCombo(new[] { vk });
            return new Dictionary<string, object> { { "mediaAction", action } };
        }

        private static void SendKeyCombo(ushort[] vks)
        {
            var inputs = new List<INPUT>();
            foreach (var vk in vks)
            {
                inputs.Add(new INPUT
                {
                    type = INPUT_KEYBOARD,
                    U = new InputUnion { ki = new KEYBDINPUT { wVk = vk, dwFlags = IsExtended(vk) ? KEYEVENTF_EXTENDEDKEY : 0 } }
                });
            }
            for (int i = vks.Length - 1; i >= 0; i--)
            {
                ushort vk = vks[i];
                inputs.Add(new INPUT
                {
                    type = INPUT_KEYBOARD,
                    U = new InputUnion { ki = new KEYBDINPUT { wVk = vk, dwFlags = KEYEVENTF_KEYUP | (IsExtended(vk) ? KEYEVENTF_EXTENDEDKEY : 0) } }
                });
            }
            SendInput((uint)inputs.Count, inputs.ToArray(), Marshal.SizeOf(typeof(INPUT)));
        }

        private static INPUT MouseBtn(uint flag)
        {
            return new INPUT
            {
                type = INPUT_MOUSE,
                U = new InputUnion { mi = new MOUSEINPUT { dwFlags = flag } }
            };
        }

        private static bool IsExtended(ushort vk)
        {
            return (vk >= 0x21 && vk <= 0x2E) || vk == 0x5B || vk == 0x5C;
        }

        private static ushort MapKey(string name)
        {
            string k = (name ?? "").Trim().ToLowerInvariant();
            switch (k)
            {
                case "ctrl": case "control": return 0x11;
                case "alt": case "menu": return 0x12;
                case "shift": return 0x10;
                case "win": case "meta": case "lwin": return 0x5B;
                case "enter": case "return": return 0x0D;
                case "tab": return 0x09;
                case "esc": case "escape": return 0x1B;
                case "space": return 0x20;
                case "backspace": return 0x08;
                case "delete": case "del": return 0x2E;
                case "home": return 0x24;
                case "end": return 0x23;
                case "pageup": return 0x21;
                case "pagedown": return 0x22;
                case "left": return 0x25;
                case "up": return 0x26;
                case "right": return 0x27;
                case "down": return 0x28;
                case "f1": return 0x70;
                case "f2": return 0x71;
                case "f3": return 0x72;
                case "f4": return 0x73;
                case "f5": return 0x74;
                case "f6": return 0x75;
                case "f7": return 0x76;
                case "f8": return 0x77;
                case "f9": return 0x78;
                case "f10": return 0x79;
                case "f11": return 0x7A;
                case "f12": return 0x7B;
                default:
                    if (k.Length == 1)
                    {
                        char c = char.ToUpperInvariant(k[0]);
                        if ((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) return (ushort)c;
                    }
                    return 0;
            }
        }
    }
}

