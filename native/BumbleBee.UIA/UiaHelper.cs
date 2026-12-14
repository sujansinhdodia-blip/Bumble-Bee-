using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Automation;

namespace BumbleBee.UIA
{
    internal static class UiaHelper
    {
        public static Dictionary<string, object> InspectWindow(string hwndHex, string query, int maxElements)
        {
            IntPtr hWnd = WindowInputHelper.ResolveWindow(hwndHex, query);
            if (hWnd == IntPtr.Zero)
                throw new InvalidOperationException("Target window not found for UI inspection.");

            AutomationElement root = AutomationElement.FromHandle(hWnd);
            if (root == null)
                throw new InvalidOperationException("Unable to attach Windows UI Automation to window.");

            var elements = new List<Dictionary<string, object>>();
            WalkTree(root, elements, maxElements, 0);

            return new Dictionary<string, object>
            {
                { "windowName", root.Current.Name ?? "" },
                { "className", root.Current.ClassName ?? "" },
                { "count", elements.Count },
                { "elements", elements }
            };
        }

        public static Dictionary<string, object> ClickElement(string hwndHex, string query, string name, string automationId, string controlType)
        {
            AutomationElement target = FindTargetElement(hwndHex, query, name, automationId, controlType);
            if (target == null)
                throw new InvalidOperationException("UI element not found: " + (name ?? automationId));

            object pat;
            if (target.TryGetCurrentPattern(InvokePattern.Pattern, out pat))
            {
                ((InvokePattern)pat).Invoke();
                return Result(target, "invoke_pattern");
            }
            if (target.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pat))
            {
                ((SelectionItemPattern)pat).Select();
                return Result(target, "selection_item_pattern");
            }
            if (target.TryGetCurrentPattern(TogglePattern.Pattern, out pat))
            {
                ((TogglePattern)pat).Toggle();
                return Result(target, "toggle_pattern");
            }

            Rect rect = target.Current.BoundingRectangle;
            if (rect.IsEmpty || rect.Width <= 0 || rect.Height <= 0)
                throw new InvalidOperationException("Element has no clickable bounding rectangle.");

            int cx = (int)(rect.Left + rect.Width / 2);
            int cy = (int)(rect.Top + rect.Height / 2);
            WindowInputHelper.ClickMouse("left", cx, cy);
            return Result(target, "mouse_click_center");
        }

        public static Dictionary<string, object> SetElementText(string hwndHex, string query, string name, string automationId, string text)
        {
            AutomationElement target = FindTargetElement(hwndHex, query, name, automationId, null);
            if (target == null)
                throw new InvalidOperationException("UI text element not found: " + (name ?? automationId));

            object pat;
            if (target.TryGetCurrentPattern(ValuePattern.Pattern, out pat))
            {
                var vp = (ValuePattern)pat;
                if (!vp.Current.IsReadOnly)
                {
                    vp.SetValue(text ?? "");
                    return Result(target, "value_pattern");
                }
            }

            Rect rect = target.Current.BoundingRectangle;
            if (!rect.IsEmpty && rect.Width > 0 && rect.Height > 0)
            {
                WindowInputHelper.ClickMouse("left", (int)(rect.Left + rect.Width / 2), (int)(rect.Top + rect.Height / 2));
                WindowInputHelper.SendShortcut(new[] { "ctrl", "a" });
                WindowInputHelper.TypeText(text ?? "", 2);
                return Result(target, "focus_and_type");
            }

            throw new InvalidOperationException("Element does not support text entry.");
        }

        private static AutomationElement FindTargetElement(string hwndHex, string query, string name, string automationId, string controlType)
        {
            IntPtr hWnd = WindowInputHelper.ResolveWindow(hwndHex, query);
            if (hWnd == IntPtr.Zero) return null;

            WindowInputHelper.FocusWindow("0x" + hWnd.ToInt64().ToString("X"), null);
            AutomationElement root = AutomationElement.FromHandle(hWnd);
            if (root == null) return null;

            var queue = new Queue<AutomationElement>();
            queue.Enqueue(root);
            int visited = 0;

            string wantName = (name ?? "").Trim().ToLowerInvariant();
            string wantId = (automationId ?? "").Trim().ToLowerInvariant();
            string wantType = (controlType ?? "").Trim().ToLowerInvariant();

            while (queue.Count > 0 && visited < 400)
            {
                var el = queue.Dequeue();
                visited++;
                try
                {
                    var cur = el.Current;
                    string elName = (cur.Name ?? "").ToLowerInvariant();
                    string elId = (cur.AutomationId ?? "").ToLowerInvariant();
                    string elType = (cur.ControlType != null ? cur.ControlType.ProgrammaticName : "").ToLowerInvariant();

                    bool idMatch = string.IsNullOrEmpty(wantId) || elId == wantId || elId.Contains(wantId);
                    bool nameMatch = string.IsNullOrEmpty(wantName) || elName == wantName || elName.Contains(wantName);
                    bool typeMatch = string.IsNullOrEmpty(wantType) || elType.Contains(wantType);

                    if ((!string.IsNullOrEmpty(wantId) || !string.IsNullOrEmpty(wantName)) && idMatch && nameMatch && typeMatch && cur.IsEnabled)
                    {
                        return el;
                    }

                    var children = el.FindAll(TreeScope.Children, Condition.TrueCondition);
                    foreach (AutomationElement child in children) queue.Enqueue(child);
                }
                catch { }
            }
            return null;
        }

        private static void WalkTree(AutomationElement root, List<Dictionary<string, object>> output, int maxElements, int depth)
        {
            var queue = new Queue<Tuple<AutomationElement, int>>();
            queue.Enqueue(Tuple.Create(root, 0));
            int visited = 0;

            while (queue.Count > 0 && output.Count < maxElements && visited < 350)
            {
                var item = queue.Dequeue();
                var el = item.Item1;
                int d = item.Item2;
                visited++;

                try
                {
                    var cur = el.Current;
                    string elName = cur.Name ?? "";
                    string elId = cur.AutomationId ?? "";
                    string typeName = cur.ControlType != null ? cur.ControlType.ProgrammaticName.Replace("ControlType.", "") : "";
                    Rect rect = cur.BoundingRectangle;

                    bool interesting = !string.IsNullOrWhiteSpace(elName) || !string.IsNullOrWhiteSpace(elId);
                    if (d > 0 && interesting && !rect.IsEmpty && rect.Width > 0 && rect.Height > 0)
                    {
                        output.Add(new Dictionary<string, object>
                        {
                            { "name", elName },
                            { "automationId", elId },
                            { "controlType", typeName },
                            { "className", cur.ClassName ?? "" },
                            { "isEnabled", cur.IsEnabled },
                            { "bounds", new Dictionary<string, object>
                                {
                                    { "x", (int)rect.Left },
                                    { "y", (int)rect.Top },
                                    { "width", (int)rect.Width },
                                    { "height", (int)rect.Height }
                                }
                            }
                        });
                    }

                    if (d < 6)
                    {
                        var children = el.FindAll(TreeScope.Children, Condition.TrueCondition);
                        foreach (AutomationElement child in children)
                        {
                            queue.Enqueue(Tuple.Create(child, d + 1));
                        }
                    }
                }
                catch { }
            }
        }

        private static Dictionary<string, object> Result(AutomationElement el, string method)
        {
            return new Dictionary<string, object>
            {
                { "method", method },
                { "name", el.Current.Name ?? "" },
                { "automationId", el.Current.AutomationId ?? "" }
            };
        }
    }
}

