using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Speech.Synthesis;
using System.Windows.Forms;

namespace BumbleBee.UIA
{
    internal static class AudioAndSystemHelper
    {
        private static SpeechSynthesizer _synth;

        [DllImport("user32.dll")]
        private static extern bool LockWorkStation();

        // Core Audio COM interfaces for real master volume & mute control on Windows 10/11
        [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
        private class MMDeviceEnumerator { }

        [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDeviceEnumerator
        {
            int NotImpl1();
            [PreserveSig]
            int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
        }

        [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDevice
        {
            [PreserveSig]
            int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
        }

        [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioEndpointVolume
        {
            int RegisterControlChangeNotify(IntPtr pNotify);
            int UnregisterControlChangeNotify(IntPtr pNotify);
            int GetChannelCount(out uint pnChannelCount);
            int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
            int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
            int GetMasterVolumeLevel(out float pfLevelDB);
            int GetMasterVolumeLevelScalar(out float pfLevel);
            int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);
            int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);
            int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
            int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
            int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
            int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
        }

        private static IAudioEndpointVolume GetVolumeInterface()
        {
            var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumerator();
            IMMDevice device;
            int hr = enumerator.GetDefaultAudioEndpoint(0, 1, out device);
            if (hr != 0 || device == null) Marshal.ThrowExceptionForHR(hr);
            Guid iid = typeof(IAudioEndpointVolume).GUID;
            object o;
            hr = device.Activate(ref iid, 23, IntPtr.Zero, out o);
            if (hr != 0) Marshal.ThrowExceptionForHR(hr);
            return (IAudioEndpointVolume)o;
        }

        public static Dictionary<string, object> GetAudioStatus()
        {
            try
            {
                var vol = GetVolumeInterface();
                float scalar;
                bool muted;
                vol.GetMasterVolumeLevelScalar(out scalar);
                vol.GetMute(out muted);
                return new Dictionary<string, object>
                {
                    { "volumePercent", (int)Math.Round(scalar * 100) },
                    { "isMuted", muted }
                };
            }
            catch
            {
                return new Dictionary<string, object> { { "volumePercent", 50 }, { "isMuted", false } };
            }
        }

        public static Dictionary<string, object> SetVolume(int level)
        {
            int clamped = Math.Max(0, Math.Min(100, level));
            var vol = GetVolumeInterface();
            Guid g = Guid.Empty;
            vol.SetMasterVolumeLevelScalar(clamped / 100.0f, ref g);
            return GetAudioStatus();
        }

        public static Dictionary<string, object> SetMute(bool muted)
        {
            var vol = GetVolumeInterface();
            Guid g = Guid.Empty;
            vol.SetMute(muted, ref g);
            return GetAudioStatus();
        }

        public static Dictionary<string, object> LockWorkstation()
        {
            bool ok = LockWorkStation();
            return new Dictionary<string, object> { { "locked", ok } };
        }

        public static Dictionary<string, object> GetSystemMetrics()
        {
            var ps = SystemInformation.PowerStatus;
            int? batPct = ps.BatteryChargeStatus == BatteryChargeStatus.NoSystemBattery
                ? (int?)null
                : (int)Math.Round(ps.BatteryLifePercent * 100);
            bool? charging = ps.BatteryChargeStatus == BatteryChargeStatus.NoSystemBattery
                ? (bool?)null
                : (ps.PowerLineStatus == PowerLineStatus.Online);

            var audio = GetAudioStatus();
            var fgBounds = WindowInputHelper.GetForegroundBounds();
            var windows = WindowInputHelper.ListWindows();
            string fgTitle = "";
            string fgProc = "";
            foreach (var w in windows)
            {
                if ((bool)w["isForeground"])
                {
                    fgTitle = w["title"].ToString();
                    fgProc = w["processName"].ToString();
                    break;
                }
            }

            long totalDisk = 0, freeDisk = 0;
            try
            {
                var drive = new DriveInfo(Path.GetPathRoot(Environment.SystemDirectory));
                totalDisk = drive.TotalSize;
                freeDisk = drive.AvailableFreeSpace;
            }
            catch { }

            return new Dictionary<string, object>
            {
                { "batteryPercent", batPct },
                { "batteryCharging", charging },
                { "volumePercent", audio["volumePercent"] },
                { "isMuted", audio["isMuted"] },
                { "activeWindowTitle", fgTitle },
                { "activeProcessName", fgProc },
                { "diskTotalBytes", totalDisk },
                { "diskFreeBytes", freeDisk }
            };
        }

        public static Dictionary<string, object> SapiSpeak(string text, int rate, string voice)
        {
            if (_synth == null) _synth = new SpeechSynthesizer();
            _synth.SpeakAsyncCancelAll();
            _synth.Rate = Math.Max(-10, Math.Min(10, rate));
            if (!string.IsNullOrWhiteSpace(voice))
            {
                try { _synth.SelectVoice(voice); } catch { }
            }
            _synth.SpeakAsync(text ?? "");
            return new Dictionary<string, object> { { "speaking", true } };
        }

        public static Dictionary<string, object> SapiStop()
        {
            if (_synth != null) _synth.SpeakAsyncCancelAll();
            return new Dictionary<string, object> { { "stopped", true } };
        }

        public static List<string> SapiVoices()
        {
            var list = new List<string>();
            try
            {
                using (var s = new SpeechSynthesizer())
                {
                    foreach (var v in s.GetInstalledVoices())
                    {
                        try
                        {
                            if (v != null && v.Enabled && v.VoiceInfo != null && !string.IsNullOrEmpty(v.VoiceInfo.Name))
                                list.Add(v.VoiceInfo.Name);
                        }
                        catch { }
                    }
                }
            }
            catch { }
            return list;
        }

        public static Dictionary<string, object> InsertTextIntoWord(string text, string filePath)
        {
            dynamic wordApp = null;
            bool openedNew = false;
            try
            {
                wordApp = Marshal.GetActiveObject("Word.Application");
            }
            catch
            {
                Type wordType = Type.GetTypeFromProgID("Word.Application");
                if (wordType == null) throw new InvalidOperationException("Microsoft Word is not installed.");
                wordApp = Activator.CreateInstance(wordType);
                wordApp.Visible = true;
                openedNew = true;
            }

            dynamic doc;
            if (!string.IsNullOrWhiteSpace(filePath) && File.Exists(filePath))
            {
                doc = wordApp.Documents.Open(filePath);
            }
            else if (!openedNew && wordApp.Documents.Count > 0)
            {
                doc = wordApp.ActiveDocument;
            }
            else
            {
                doc = wordApp.Documents.Add();
            }

            dynamic range = doc.Content;
            range.Collapse(0); // wdCollapseEnd
            range.InsertAfter((text ?? "") + Environment.NewLine);
            if (!string.IsNullOrWhiteSpace(filePath))
            {
                doc.SaveAs2(filePath);
            }

            return new Dictionary<string, object>
            {
                { "inserted", true },
                { "documentName", (string)doc.Name },
                { "filePath", filePath ?? "" }
            };
        }
    }
}
