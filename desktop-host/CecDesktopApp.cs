using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Printing;
using System.Drawing.Text;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Renombramiento Clínico CEC")]
[assembly: AssemblyDescription("Aplicación de Escritorio para Renombramiento Masivo de Facturas Clínicas CEC")]
[assembly: AssemblyCompany("Carlos Eduardo Correa Baloco")]
[assembly: AssemblyProduct("Renombramiento Clínico CEC")]
[assembly: AssemblyCopyright("Copyright © Carlos Eduardo Correa Baloco")]
[assembly: AssemblyVersion("1.1.2.0")]
[assembly: AssemblyFileVersion("1.1.2.0")]

namespace CecDesktopHost
{
    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
    internal class FileOpenDialogRCW { }

    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IFileOpenDialog
    {
        [PreserveSig] int Show([In] IntPtr parent);
        void SetFileTypes();
        void SetFileTypeIndex([In] uint iFileType);
        void GetFileTypeIndex(out uint piFileType);
        void Advise();
        void Unadvise();
        void SetOptions([In] uint fos);
        void GetOptions(out uint pfos);
        void SetDefaultFolder(IShellItem psi);
        void SetFolder(IShellItem psi);
        void GetFolder(out IShellItem ppsi);
        void GetCurrentSelection(out IShellItem ppsi);
        void SetFileName([In, MarshalAs(UnmanagedType.LPWStr)] string pszName);
        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
        void SetTitle([In, MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
        void SetOkButtonLabel([In, MarshalAs(UnmanagedType.LPWStr)] string pszText);
        void SetFileNameLabel([In, MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
        void GetResult(out IShellItem ppsi);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IShellItem
    {
        void BindToHandler();
        void GetParent(out IShellItem ppsi);
        void GetDisplayName([In] uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
        void GetAttributes([In] uint sfgaoMask, out uint psfgaoAttribs);
        void Compare(IShellItem psi, uint hint, out int piOrder);
    }

    internal static class NativeWin32
    {
        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        [DllImport("user32.dll", CharSet = CharSet.Auto)]
        public static extern IntPtr SendMessage(IntPtr hWnd, int Msg, IntPtr wParam, IntPtr lParam);

        [DllImport("shell32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern int SetCurrentProcessExplicitAppUserModelID([MarshalAs(UnmanagedType.LPWStr)] string AppID);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool SetDllDirectory(string lpPathName);

        [DllImport("shlwapi.dll", CharSet = CharSet.Unicode)]
        public static extern int StrCmpLogicalW(string psz1, string psz2);
    }

    internal sealed class NaturalStringComparer : IComparer<string>
    {
        public static readonly NaturalStringComparer Instance = new NaturalStringComparer();
        public int Compare(string x, string y)
        {
            return NativeWin32.StrCmpLogicalW(x ?? "", y ?? "");
        }
    }

    internal static class Program
    {
        public const string AppVersion = "1.1.2";
        public const string GithubRepoSlug = "Carlos545225/Renombramiento-Clinico-CEC";
        public static volatile bool JustUpdated = false;
        private static string RuntimeBinDir;
        public static Form MainWindowRef;

        [STAThread]
        public static int Main(string[] args)
        {
            try { ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072 | (SecurityProtocolType)768; } catch { }
            try { NativeWin32.SetCurrentProcessExplicitAppUserModelID("CarlosCorrea.RenombramientoClinicoCEC.LogoCEC.v3"); } catch { }
            try { NativeWin32.SetProcessDPIAware(); } catch { }

            // Modo reemplazo silencioso de auto-actualización (--finish-update <rutaExeDestino> <pidAnterior>)
            if (args != null && args.Length >= 2 && string.Equals(args[0], "--finish-update", StringComparison.OrdinalIgnoreCase))
            {
                return FinishSelfUpdate(args);
            }

            if (args != null && args.Any(a => string.Equals(a, "--updated-ok", StringComparison.OrdinalIgnoreCase)))
            {
                JustUpdated = true;
                CleanupPendingUpdateFilesAsync();
            }

            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            RuntimeBinDir = Path.Combine(localAppData, "Renombramiento-CEC", "runtime");
            Directory.CreateDirectory(RuntimeBinDir);

            ExtractNativeLoaderIfNeeded();
            NativeWin32.SetDllDirectory(RuntimeBinDir);
            string currentPath = Environment.GetEnvironmentVariable("PATH") ?? "";
            if (currentPath.IndexOf(RuntimeBinDir, StringComparison.OrdinalIgnoreCase) < 0)
            {
                Environment.SetEnvironmentVariable("PATH", RuntimeBinDir + ";" + currentPath);
            }

            AppDomain.CurrentDomain.AssemblyResolve += ResolveEmbeddedAssembly;

            // Modo diagnóstico integral para verificación automatizada de salud (--self-test [archivoSalida])
            if (args != null && args.Any(a => string.Equals(a, "--self-test", StringComparison.OrdinalIgnoreCase)))
            {
                string outFile = null;
                for (int i = 0; i < args.Length - 1; i++)
                {
                    if (string.Equals(args[i], "--self-test", StringComparison.OrdinalIgnoreCase))
                    {
                        outFile = args[i + 1];
                        break;
                    }
                }
                return RunSelfTest(outFile);
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            LaunchDesktopWindow();
            return 0;
        }

        private static void ExtractNativeLoaderIfNeeded()
        {
            string targetLoader = Path.Combine(RuntimeBinDir, "WebView2Loader.dll");
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("native.WebView2Loader.dll"))
            {
                if (s == null) return;
                bool write = !File.Exists(targetLoader) || new FileInfo(targetLoader).Length != s.Length;
                if (write)
                {
                    try
                    {
                        using (FileStream fs = new FileStream(targetLoader, FileMode.Create, FileAccess.Write, FileShare.Read))
                        {
                            s.CopyTo(fs);
                        }
                    }
                    catch { }
                }
            }
        }

        private static Assembly ResolveEmbeddedAssembly(object sender, ResolveEventArgs args)
        {
            string shortName = new AssemblyName(args.Name).Name;
            string resName = "lib." + shortName + ".dll";
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(resName))
            {
                if (s == null) return null;
                byte[] raw = new byte[s.Length];
                int read = 0;
                while (read < raw.Length)
                {
                    int n = s.Read(raw, read, raw.Length - read);
                    if (n <= 0) break;
                    read += n;
                }
                return Assembly.Load(raw);
            }
        }

        private static int FinishSelfUpdate(string[] args)
        {
            try
            {
                string targetExe = args[1];
                int oldPid = 0;
                if (args.Length >= 3) int.TryParse(args[2], out oldPid);

                if (oldPid > 0)
                {
                    try
                    {
                        var oldProc = Process.GetProcessById(oldPid);
                        oldProc.WaitForExit(15000);
                    }
                    catch { }
                }

                string sourceExe = Application.ExecutablePath;
                bool copied = false;
                for (int attempt = 0; attempt < 30; attempt++)
                {
                    try
                    {
                        File.Copy(sourceExe, targetExe, true);
                        copied = true;
                        break;
                    }
                    catch
                    {
                        Thread.Sleep(250);
                    }
                }

                if (copied)
                {
                    // Si en la misma carpeta también existe la copia espejo Renombramiento-CEC.exe, mantenerla al día
                    try
                    {
                        string dir = Path.GetDirectoryName(targetExe) ?? "";
                        string legacySibling = Path.Combine(dir, "Renombramiento-CEC.exe");
                        if (!string.Equals(Path.GetFullPath(targetExe), Path.GetFullPath(legacySibling), StringComparison.OrdinalIgnoreCase) &&
                            File.Exists(legacySibling))
                        {
                            File.Copy(sourceExe, legacySibling, true);
                        }
                    }
                    catch { }

                    Process.Start(new ProcessStartInfo
                    {
                        FileName = targetExe,
                        Arguments = "--updated-ok",
                        WorkingDirectory = Path.GetDirectoryName(targetExe) ?? "",
                        UseShellExecute = true
                    });
                    return 0;
                }
                return 1;
            }
            catch
            {
                return 2;
            }
        }

        private static void CleanupPendingUpdateFilesAsync()
        {
            ThreadPool.QueueUserWorkItem(_ =>
            {
                Thread.Sleep(2000);
                try
                {
                    string updDir = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                        "Renombramiento-CEC",
                        "updates"
                    );
                    if (Directory.Exists(updDir))
                    {
                        foreach (string f in Directory.GetFiles(updDir, "*.exe"))
                        {
                            try { File.Delete(f); } catch { }
                        }
                    }
                }
                catch { }
            });
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static void LaunchDesktopWindow()
        {
            var form = new Form
            {
                Text = "Renombramiento Clínico CEC v" + AppVersion,
                Width = 1320,
                Height = 840,
                MinimumSize = new Size(760, 600),
                StartPosition = FormStartPosition.CenterScreen,
                BackColor = Color.FromArgb(245, 244, 240)
            };

            IntPtr hIconBig = IntPtr.Zero;
            IntPtr hIconSmall = IntPtr.Zero;
            using (Stream logoPngStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.logo.png"))
            {
                if (logoPngStream != null)
                {
                    using (var masterLogo = Image.FromStream(logoPngStream))
                    using (var bmpBig = new Bitmap(64, 64))
                    using (var bmpSmall = new Bitmap(32, 32))
                    {
                        using (var gBig = Graphics.FromImage(bmpBig))
                        {
                            gBig.SmoothingMode = SmoothingMode.HighQuality;
                            gBig.InterpolationMode = InterpolationMode.HighQualityBicubic;
                            gBig.DrawImage(masterLogo, 0, 0, 64, 64);
                        }
                        using (var gSmall = Graphics.FromImage(bmpSmall))
                        {
                            gSmall.SmoothingMode = SmoothingMode.HighQuality;
                            gSmall.InterpolationMode = InterpolationMode.HighQualityBicubic;
                            gSmall.DrawImage(masterLogo, 0, 0, 32, 32);
                        }
                        hIconBig = bmpBig.GetHicon();
                        hIconSmall = bmpSmall.GetHicon();
                        form.Icon = (Icon)Icon.FromHandle(hIconBig).Clone();
                    }
                }
            }

            if (form.Icon == null)
            {
                try { form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            }

            if (hIconBig != IntPtr.Zero)
            {
                try { NativeWin32.SendMessage(form.Handle, 0x0080, (IntPtr)1, hIconBig); } catch { }
            }
            if (hIconSmall != IntPtr.Zero)
            {
                try { NativeWin32.SendMessage(form.Handle, 0x0080, (IntPtr)0, hIconSmall); } catch { }
            }

            MainWindowRef = form;

            var server = new LocalBridgeServer(
                () => MainWindowRef != null && !MainWindowRef.IsDisposed ? MainWindowRef.Handle : IntPtr.Zero,
                MainWindowRef
            );
            server.Start();

            var webView = new WebView2
            {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = Color.FromArgb(245, 244, 240)
            };
            form.Controls.Add(webView);

            form.Load += async (s, e) =>
            {
                try
                {
                    string userDataDir = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                        "Renombramiento-CEC",
                        "webview2_data"
                    );
                    Directory.CreateDirectory(userDataDir);

                    var env = await CoreWebView2Environment.CreateAsync(null, userDataDir);
                    await webView.EnsureCoreWebView2Async(env);

                    webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
                    webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
                    webView.CoreWebView2.Settings.IsZoomControlEnabled = true;
                    webView.CoreWebView2.Navigate("http://127.0.0.1:" + server.Port + "/");
                }
                catch (Exception ex)
                {
                    MessageBox.Show(
                        "No se pudo inicializar el motor gráfico WebView2:\n" + ex.Message,
                        "Renombramiento Clínico CEC",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                }
            };

            form.FormClosed += (s, e) =>
            {
                ThreadPool.QueueUserWorkItem(_ =>
                {
                    Thread.Sleep(180);
                    server.Dispose();
                });
            };

            Application.Run(form);
        }

        private static int RunSelfTest(string reportFile)
        {
            string tempRoot = Path.Combine(Path.GetTempPath(), "cec_selftest_" + Guid.NewGuid().ToString("N"));
            try
            {
                using (var srv = new LocalBridgeServer(() => IntPtr.Zero, null, false))
                {
                    srv.Start();
                    string baseUrl = "http://127.0.0.1:" + srv.Port;
                    using (var wc = new WebClient())
                    {
                        wc.Encoding = Encoding.UTF8;
                        string ping = wc.DownloadString(baseUrl + "/__cec_fs/ping");
                        string html = wc.DownloadString(baseUrl + "/");
                        if (!ping.Contains("cec-v2") || !html.Contains("root"))
                            throw new InvalidOperationException("Ping o HTML inválido.");

                        // Crear estructura clínica temporal de prueba
                        string srcMain = Path.Combine(tempRoot, "LOTE_PRUEBA");
                        string facDir = Path.Combine(srcMain, "SOAT", "FC729401");
                        string dstParent = Path.Combine(tempRoot, "DESTINO_ENVIO");
                        Directory.CreateDirectory(facDir);
                        Directory.CreateDirectory(dstParent);

                        byte[] dummyPdf = Encoding.ASCII.GetBytes("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF — contenido suficiente para validación de consolidado clínico CEC 1234567890");
                        File.WriteAllBytes(Path.Combine(facDir, "FC729401.pdf"), dummyPdf);
                        File.WriteAllBytes(Path.Combine(facDir, "ADC_830510991_FC729401.pdf"), dummyPdf);
                        File.WriteAllText(Path.Combine(facDir, "ad_001.xml"), "<AttachedDocument/>", Encoding.UTF8);

                        var json = new JavaScriptSerializer();

                        // 1. Probar escaneo con token dinámico {FACTURA} y modo XML_NIT_FC
                        wc.Headers[HttpRequestHeader.ContentType] = "application/json; charset=utf-8";
                        string scanResp = wc.UploadString(baseUrl + "/__cec_fs/scan", json.Serialize(new Dictionary<string, object> {
                            { "rootDir", srcMain },
                            { "prefix", "FEV" },
                            { "nit", "830510991" },
                            { "mask", "{PREFIJO}_{NIT}_{FACTURA}.pdf" },
                            { "fomagName", "Anexo_FOMAG.pdf" },
                            { "allowedPrefixes", new[] { "FVS", "FEV" } },
                            { "pdxList", new[] { "ADC_{NIT}_{FACTURA}" } },
                            { "pdeList", new string[0] },
                            { "crcList", new string[0] },
                            { "opfList", new string[0] },
                            { "xmlMode", "XML_NIT_FC" }
                        }));
                        if (!scanResp.Contains("FEV_830510991_FC729401.pdf") || !scanResp.Contains("XML_830510991_FC729401.xml") || !scanResp.Contains("ADC_830510991_FC729401.pdf"))
                            throw new InvalidOperationException("Fallo en validación de /scan: " + scanResp);

                        var scanObj = json.DeserializeObject(scanResp) as Dictionary<string, object>;
                        var itemsArr = scanObj["items"] as object[];
                        var firstItem = itemsArr[0] as Dictionary<string, object>;

                        // 2. Probar renombrado PDF + XML
                        wc.Headers[HttpRequestHeader.ContentType] = "application/json; charset=utf-8";
                        string renResp = wc.UploadString(baseUrl + "/__cec_fs/rename", json.Serialize(new Dictionary<string, object> {
                            { "item", firstItem },
                            { "fomagActive", false },
                            { "xmlRenames", new[] {
                                new Dictionary<string, object> { { "origName", "ad_001.xml" }, { "targetName", "XML_830510991_FC729401.xml" } }
                            }}
                        }));
                        if (!File.Exists(Path.Combine(facDir, "FEV_830510991_FC729401.pdf")) || !File.Exists(Path.Combine(facDir, "XML_830510991_FC729401.xml")))
                            throw new InvalidOperationException("Fallo en renombrado físico PDF/XML: " + renResp);

                        // 3. Probar lectura + escritura consolidado PDX
                        wc.Headers[HttpRequestHeader.ContentType] = "application/json; charset=utf-8";
                        string readPdfs = wc.UploadString(baseUrl + "/__cec_fs/read-pdfs", json.Serialize(new Dictionary<string, object> {
                            { "folderPath", facDir },
                            { "orderedNames", new[] { "ADC_830510991_FC729401.pdf" } }
                        }));
                        if (!readPdfs.Contains("base64"))
                            throw new InvalidOperationException("Fallo en /read-pdfs");

                        wc.Headers[HttpRequestHeader.ContentType] = "application/json; charset=utf-8";
                        wc.UploadString(baseUrl + "/__cec_fs/write-pdx", json.Serialize(new Dictionary<string, object> {
                            { "folderPath", facDir },
                            { "consolidatedPrefix", "PDX" },
                            { "invoiceCode", "FC729401" },
                            { "outputName", "PDX_830510991_FC729401.pdf" },
                            { "pdfBase64", Convert.ToBase64String(dummyPdf) },
                            { "sourceNames", new[] { "ADC_830510991_FC729401.pdf" } },
                            { "keepOriginals", false }
                        }));
                        if (!File.Exists(Path.Combine(facDir, "PDX_830510991_FC729401.pdf")) || File.Exists(Path.Combine(facDir, "ADC_830510991_FC729401.pdf")))
                            throw new InvalidOperationException("Fallo en /write-pdx");

                        // 4. Probar guardado de reporte Excel
                        wc.Headers[HttpRequestHeader.ContentType] = "application/json; charset=utf-8";
                        wc.UploadString(baseUrl + "/__cec_fs/write-excel-report", json.Serialize(new Dictionary<string, object> {
                            { "rootDir", srcMain },
                            { "fileName", "Reporte_Facturas_LOTE_PRUEBA.xlsx" },
                            { "fallbackFileName", "Reporte_Alterno.xlsx" },
                            { "excelBase64", Convert.ToBase64String(new byte[] { 0x50, 0x4B, 0x03, 0x04 }) }
                        }));
                        if (!File.Exists(Path.Combine(srcMain, "Reporte_Facturas_LOTE_PRUEBA.xlsx")))
                            throw new InvalidOperationException("Fallo en /write-excel-report");

                        // 5. Probar envío/copia íntegra de carpeta revisada
                        wc.Headers[HttpRequestHeader.ContentType] = "application/json; charset=utf-8";
                        wc.UploadString(baseUrl + "/__cec_fs/copy-folder", json.Serialize(new Dictionary<string, object> {
                            { "sourceDir", srcMain },
                            { "targetParentDir", dstParent }
                        }));
                        if (!File.Exists(Path.Combine(dstParent, "LOTE_PRUEBA", "SOAT", "FC729401", "FEV_830510991_FC729401.pdf")) ||
                            !File.Exists(Path.Combine(dstParent, "LOTE_PRUEBA", "Reporte_Facturas_LOTE_PRUEBA.xlsx")))
                            throw new InvalidOperationException("Fallo en /copy-folder");

                        // 6. Probar consulta de impresoras del sistema
                        string prnResp = wc.DownloadString(baseUrl + "/__cec_fs/printers");
                        if (!prnResp.Contains("printers"))
                            throw new InvalidOperationException("Fallo en /printers");

                        // 7. Probar renombrado seguro en 2 fases para multiples XML sin sobrescritura cruzada
                        string multiXmlDir = Path.Combine(srcMain, "SOAT", "FC729402");
                        Directory.CreateDirectory(multiXmlDir);
                        File.WriteAllText(Path.Combine(multiXmlDir, "a.xml"), "<A/>", Encoding.UTF8);
                        File.WriteAllText(Path.Combine(multiXmlDir, "b.xml"), "<B/>", Encoding.UTF8);
                        File.WriteAllText(Path.Combine(multiXmlDir, "FC729402_2.xml"), "<C/>", Encoding.UTF8);
                        File.WriteAllBytes(Path.Combine(multiXmlDir, "doc.pdf"), dummyPdf);
                        File.WriteAllBytes(Path.Combine(multiXmlDir, "doc_2.pdf"), dummyPdf);
                        File.WriteAllBytes(Path.Combine(multiXmlDir, "Resultados\u00A0a  Procedimientos \u2013 DGW.pdf"), dummyPdf);

                        wc.Headers[HttpRequestHeader.ContentType] = "application/json; charset=utf-8";
                        string scanMulti = wc.UploadString(baseUrl + "/__cec_fs/scan", json.Serialize(new Dictionary<string, object> {
                            { "rootDir", multiXmlDir },
                            { "prefix", "FVS" },
                            { "nit", "830510991" },
                            { "mask", "{PREFIJO}_{NIT}_{FACTURA}.pdf" },
                            { "fomagName", "" },
                            { "allowedPrefixes", new[] { "FVS" } },
                            { "pdxList", new[] { "doc", "Resultados a Procedimientos - DGW.pdf" } },
                            { "pdeList", new string[0] },
                            { "crcList", new[] { "doc_2" } },
                            { "opfList", new string[0] },
                            { "xmlMode", "FC" }
                        }));
                        var scanMultiObj = json.DeserializeObject(scanMulti) as Dictionary<string, object>;
                        var multiItems = scanMultiObj["items"] as object[];
                        var itemMulti = multiItems[0] as Dictionary<string, object>;
                        var pdxMulti = itemMulti["archivosPdxOrdenados"] as object[];
                        var crcMulti = itemMulti["archivosCrcOrdenados"] as object[];
                        if (pdxMulti == null || pdxMulti.Length != 2 || Convert.ToString(pdxMulti[0]) != "doc.pdf" ||
                            crcMulti == null || crcMulti.Length != 1 || Convert.ToString(crcMulti[0]) != "doc_2.pdf")
                        {
                            throw new InvalidOperationException("Fallo en prioridad por especificidad o normalizacion Unicode: " + scanMulti);
                        }

                        wc.Headers[HttpRequestHeader.ContentType] = "application/json; charset=utf-8";
                        wc.UploadString(baseUrl + "/__cec_fs/rename", json.Serialize(new Dictionary<string, object> {
                            { "item", itemMulti },
                            { "fomagActive", false },
                            { "xmlRenames", new[] {
                                new Dictionary<string, object> { { "origName", "FC729402_2.xml" }, { "targetName", "FC729402_3.xml" } },
                                new Dictionary<string, object> { { "origName", "a.xml" }, { "targetName", "FC729402.xml" } },
                                new Dictionary<string, object> { { "origName", "b.xml" }, { "targetName", "FC729402_2.xml" } }
                            }}
                        }));
                        if (File.ReadAllText(Path.Combine(multiXmlDir, "FC729402.xml"), Encoding.UTF8) != "<A/>" ||
                            File.ReadAllText(Path.Combine(multiXmlDir, "FC729402_2.xml"), Encoding.UTF8) != "<B/>" ||
                            File.ReadAllText(Path.Combine(multiXmlDir, "FC729402_3.xml"), Encoding.UTF8) != "<C/>")
                        {
                            throw new InvalidOperationException("Fallo en renombrado 2-fases de multiples XML.");
                        }
                    }

                    string msg = "SELF_TEST_OK:PORT=" + srv.Port + ";ALL_ENDPOINTS_VERIFIED";
                    if (!string.IsNullOrEmpty(reportFile)) File.WriteAllText(reportFile, msg, Encoding.UTF8);
                    Console.WriteLine(msg);
                    return 0;
                }
            }
            catch (Exception ex)
            {
                string err = "SELF_TEST_FAILED:" + ex.Message;
                if (!string.IsNullOrEmpty(reportFile))
                {
                    try { File.WriteAllText(reportFile, err, Encoding.UTF8); } catch { }
                }
                Console.Error.WriteLine(err);
                return 2;
            }
            finally
            {
                try { if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, true); } catch { }
            }
        }
    }

    internal sealed class LocalBridgeServer : IDisposable
    {
        private TcpListener _listener;
        private readonly Func<IntPtr> _ownerHandleProvider;
        private readonly Control _uiInvoker;
        private readonly bool _preferFixedPort;
        private volatile bool _running;
        private static readonly object ConfigLock = new object();
        public int Port { get; private set; }

        private static readonly Regex RxExactFolder = new Regex(@"^FC\d+$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxTokenFolder = new Regex(@"(?:^|[\s_-])(FC\d+)(?:$|[\s_-])", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxExactPdf = new Regex(@"^(?:FEV_)?(FC\d+)\.pdf$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxXmlCode = new Regex(@"(?:^|[^A-Z0-9])(FC\d+)(?:$|[^A-Z0-9])", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        public LocalBridgeServer(Func<IntPtr> ownerHandleProvider, Control uiInvoker, bool preferFixedPort = true)
        {
            _ownerHandleProvider = ownerHandleProvider;
            _uiInvoker = uiInvoker;
            _preferFixedPort = preferFixedPort;
        }

        public void Start()
        {
            if (_preferFixedPort)
            {
                try
                {
                    _listener = new TcpListener(IPAddress.Loopback, 14280);
                    _listener.Start();
                }
                catch
                {
                    _listener = new TcpListener(IPAddress.Loopback, 0);
                    _listener.Start();
                }
            }
            else
            {
                _listener = new TcpListener(IPAddress.Loopback, 0);
                _listener.Start();
            }
            Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
            _running = true;
            var acceptThread = new Thread(AcceptLoop) { IsBackground = true };
            acceptThread.Start();
        }

        public void Dispose()
        {
            _running = false;
            try { _listener.Stop(); } catch { }
        }

        private void AcceptLoop()
        {
            while (_running)
            {
                try
                {
                    TcpClient client = _listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(_ => HandleClient(client));
                }
                catch
                {
                    if (!_running) break;
                }
            }
        }

        private static JavaScriptSerializer CreateJson()
        {
            return new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 128 };
        }

        private void HandleClient(TcpClient client)
        {
            using (client)
            {
                try
                {
                    client.ReceiveTimeout = 60000;
                    client.SendTimeout = 60000;
                    using (NetworkStream ns = client.GetStream())
                    {
                        string method, rawPath;
                        byte[] bodyBytes;
                        if (!ReadHttpRequest(ns, out method, out rawPath, out bodyBytes))
                        {
                            return;
                        }

                        string cleanPath = (rawPath ?? "/").Split('?')[0];

                        if (method == "OPTIONS")
                        {
                            WriteHttpResponse(ns, 200, "text/plain", new byte[0]);
                            return;
                        }

                        if (cleanPath.Contains("/__cec_fs/"))
                        {
                            HandleApiRequest(ns, method, cleanPath, bodyBytes);
                            return;
                        }

                        ServeEmbeddedStaticAsset(ns, cleanPath);
                    }
                }
                catch { }
            }
        }

        private static bool ReadHttpRequest(NetworkStream ns, out string method, out string path, out byte[] body)
        {
            method = "GET";
            path = "/";
            body = new byte[0];

            using (var headerMs = new MemoryStream())
            {
                byte[] buf = new byte[1];
                int matchState = 0;
                while (headerMs.Length < 65536)
                {
                    int r = ns.Read(buf, 0, 1);
                    if (r <= 0) return false;
                    headerMs.WriteByte(buf[0]);
                    byte b = buf[0];
                    if (matchState == 0 && b == '\r') matchState = 1;
                    else if (matchState == 1 && b == '\n') matchState = 2;
                    else if (matchState == 2 && b == '\r') matchState = 3;
                    else if (matchState == 3 && b == '\n') { matchState = 4; break; }
                    else matchState = (b == '\r') ? 1 : 0;
                }
                if (matchState != 4) return false;

                string headerText = Encoding.ASCII.GetString(headerMs.ToArray());
                string[] lines = headerText.Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
                if (lines.Length == 0) return false;

                string[] reqParts = lines[0].Split(' ');
                if (reqParts.Length >= 2)
                {
                    method = reqParts[0].Trim().ToUpperInvariant();
                    path = Uri.UnescapeDataString(reqParts[1].Trim());
                }

                int contentLength = 0;
                for (int i = 1; i < lines.Length; i++)
                {
                    int colon = lines[i].IndexOf(':');
                    if (colon > 0)
                    {
                        string hName = lines[i].Substring(0, colon).Trim();
                        string hVal = lines[i].Substring(colon + 1).Trim();
                        if (string.Equals(hName, "Content-Length", StringComparison.OrdinalIgnoreCase))
                        {
                            int.TryParse(hVal, out contentLength);
                        }
                    }
                }

                if (contentLength > 0)
                {
                    body = new byte[contentLength];
                    int offset = 0;
                    while (offset < contentLength)
                    {
                        int n = ns.Read(body, offset, contentLength - offset);
                        if (n <= 0) break;
                        offset += n;
                    }
                }
                return true;
            }
        }

        private static void WriteHttpResponse(NetworkStream ns, int statusCode, string contentType, byte[] payload)
        {
            string statusText = statusCode == 200 ? "OK" : statusCode == 400 ? "Bad Request" : statusCode == 404 ? "Not Found" : "Internal Server Error";
            string header =
                "HTTP/1.1 " + statusCode + " " + statusText + "\r\n" +
                "Content-Type: " + contentType + "\r\n" +
                "Content-Length: " + payload.Length + "\r\n" +
                "Cache-Control: no-cache\r\n" +
                "Connection: close\r\n\r\n";
            byte[] hBytes = Encoding.ASCII.GetBytes(header);
            ns.Write(hBytes, 0, hBytes.Length);
            if (payload.Length > 0)
            {
                ns.Write(payload, 0, payload.Length);
            }
            ns.Flush();
        }

        private static void WriteJson(NetworkStream ns, int statusCode, object obj)
        {
            string json = CreateJson().Serialize(obj);
            WriteHttpResponse(ns, statusCode, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json));
        }

        private static void ServeEmbeddedStaticAsset(NetworkStream ns, string urlPath)
        {
            string rel = (urlPath ?? "/").TrimStart('/');
            if (string.IsNullOrEmpty(rel)) rel = "index.html";
            rel = rel.Replace('\\', '/');

            string resKey = "web." + rel.Replace('/', '.');
            Assembly asm = Assembly.GetExecutingAssembly();
            Stream s = asm.GetManifestResourceStream(resKey);

            if (s == null)
            {
                // Coincidencia insensible a mayúsculas o SPA fallback
                string match = asm.GetManifestResourceNames()
                    .FirstOrDefault(n => string.Equals(n, resKey, StringComparison.OrdinalIgnoreCase));
                if (match != null) s = asm.GetManifestResourceStream(match);
            }

            if (s == null)
            {
                s = asm.GetManifestResourceStream("web.index.html");
                rel = "index.html";
            }

            if (s == null)
            {
                WriteHttpResponse(ns, 404, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Not found"));
                return;
            }

            using (s)
            using (var ms = new MemoryStream())
            {
                s.CopyTo(ms);
                WriteHttpResponse(ns, 200, GetMimeType(rel), ms.ToArray());
            }
        }

        private static string GetMimeType(string file)
        {
            string ext = Path.GetExtension(file ?? "").ToLowerInvariant();
            switch (ext)
            {
                case ".html": return "text/html; charset=utf-8";
                case ".js":
                case ".mjs": return "application/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".json": return "application/json; charset=utf-8";
                case ".png": return "image/png";
                case ".ico": return "image/x-icon";
                case ".svg": return "image/svg+xml";
                case ".woff2": return "font/woff2";
                default: return "application/octet-stream";
            }
        }

        private static Dictionary<string, object> ParseJsonBody(byte[] bodyBytes)
        {
            if (bodyBytes == null || bodyBytes.Length == 0) return new Dictionary<string, object>();
            string txt = Encoding.UTF8.GetString(bodyBytes);
            if (string.IsNullOrWhiteSpace(txt)) return new Dictionary<string, object>();
            var obj = CreateJson().DeserializeObject(txt) as Dictionary<string, object>;
            return obj ?? new Dictionary<string, object>();
        }

        private static string GetStr(Dictionary<string, object> d, string key, string def = "")
        {
            object val;
            if (d != null && d.TryGetValue(key, out val) && val != null) return Convert.ToString(val);
            return def;
        }

        private static bool GetBool(Dictionary<string, object> d, string key, bool def = false)
        {
            object val;
            if (d != null && d.TryGetValue(key, out val) && val != null)
            {
                if (val is bool) return (bool)val;
                bool b;
                if (bool.TryParse(Convert.ToString(val), out b)) return b;
            }
            return def;
        }

        private static List<string> GetStrList(Dictionary<string, object> d, string key)
        {
            var list = new List<string>();
            object val;
            if (d != null && d.TryGetValue(key, out val) && val is IEnumerable && !(val is string))
            {
                foreach (object item in (IEnumerable)val)
                {
                    if (item != null) list.Add(Convert.ToString(item));
                }
            }
            return list;
        }

        private static List<string> GetConfigDirs()
        {
            var dirs = new List<string>();
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (!string.IsNullOrEmpty(appData)) dirs.Add(Path.Combine(appData, "Renombramiento-CEC"));
            if (!string.IsNullOrEmpty(localApp)) dirs.Add(Path.Combine(localApp, "Renombramiento-CEC"));
            try
            {
                string exeDir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
                if (!string.IsNullOrEmpty(exeDir)) dirs.Add(Path.Combine(exeDir, ".cec-config"));
            }
            catch { }
            return dirs;
        }

        private static Dictionary<string, object> ReadCandidateJson(string path)
        {
            try
            {
                if (!File.Exists(path)) return null;
                string raw = File.ReadAllText(path, Encoding.UTF8);
                if (string.IsNullOrWhiteSpace(raw)) return null;
                var parsed = CreateJson().DeserializeObject(raw) as Dictionary<string, object>;
                if (parsed != null && !string.IsNullOrWhiteSpace(GetStr(parsed, "nit"))) return parsed;
            }
            catch { }
            return null;
        }

        private static void WriteAtomicJson(string dir, Dictionary<string, object> data)
        {
            Directory.CreateDirectory(dir);
            string target = Path.Combine(dir, "parametrizacion.json");
            string backup = Path.Combine(dir, "parametrizacion.json.bak");
            string temp = Path.Combine(dir, "parametrizacion." + Guid.NewGuid().ToString("N") + ".tmp");
            string json = CreateJson().Serialize(data);
            File.WriteAllText(temp, json, Encoding.UTF8);
            if (File.Exists(target))
            {
                try { File.Copy(target, backup, true); } catch { }
                File.Delete(target);
            }
            File.Move(temp, target);
        }

        private void HandleApiRequest(NetworkStream ns, string method, string url, byte[] bodyBytes)
        {
            try
            {
                if (url.EndsWith("/__cec_fs/ping"))
                {
                    WriteJson(ns, 200, new Dictionary<string, object> {
                        { "ok", true },
                        { "cecBridge", "cec-v2" },
                        { "version", Program.AppVersion },
                        { "isExe", true },
                        { "repo", Program.GithubRepoSlug }
                    });
                    return;
                }

                if (url.EndsWith("/__cec_fs/check-update") && method == "GET")
                {
                    HandleCheckUpdate(ns);
                    return;
                }

                if (url.EndsWith("/__cec_fs/apply-update") && method == "POST")
                {
                    HandleApplyUpdate(ns, bodyBytes);
                    return;
                }

                if (url.EndsWith("/__cec_fs/config"))
                {
                    var dirs = GetConfigDirs();
                    if (method == "GET")
                    {
                        Dictionary<string, object> best = null;
                        lock (ConfigLock)
                        {
                            long bestTs = -1;
                            foreach (string d in dirs)
                            {
                                foreach (var cand in new[] {
                                    ReadCandidateJson(Path.Combine(d, "parametrizacion.json")),
                                    ReadCandidateJson(Path.Combine(d, "parametrizacion.json.bak"))
                                })
                                {
                                    if (cand == null) continue;
                                    long ts = 0;
                                    object tsObj;
                                    if (cand.TryGetValue("actualizadoEn", out tsObj) && tsObj != null)
                                    {
                                        long.TryParse(Convert.ToString(tsObj), out ts);
                                    }
                                    if (best == null || ts > bestTs)
                                    {
                                        best = cand;
                                        bestTs = ts;
                                    }
                                }
                            }

                            if (best != null)
                            {
                                string fomagPath = GetStr(best, "archivoFomagRuta").Trim();
                                if (string.IsNullOrEmpty(fomagPath) || !File.Exists(fomagPath))
                                {
                                    foreach (string d in dirs)
                                    {
                                        string cf = Path.Combine(d, "fomag_permanente.pdf");
                                        if (File.Exists(cf)) { best["archivoFomagRuta"] = cf; break; }
                                    }
                                }
                                foreach (string d in dirs)
                                {
                                    try { WriteAtomicJson(d, best); } catch { }
                                }
                            }
                        }

                        if (best != null)
                        {
                            WriteJson(ns, 200, best);
                        }
                        else
                        {
                            WriteJson(ns, 200, new Dictionary<string, object> { { "empty", true } });
                        }
                        return;
                    }

                    if (method == "POST")
                    {
                        var body = ParseJsonBody(bodyBytes);
                        string fomagSavedPath = GetStr(body, "archivoFomagRuta").Trim();
                        string rawB64 = GetStr(body, "archivoFomagBase64").Trim();
                        byte[] fomagBytes = null;

                        if (!string.IsNullOrEmpty(rawB64))
                        {
                            string cleanB64 = rawB64.Contains(",") ? rawB64.Split(',')[1] : rawB64;
                            byte[] decoded = Convert.FromBase64String(cleanB64);
                            if (decoded.Length > 32) fomagBytes = decoded;
                        }

                        string lastPath = "";
                        lock (ConfigLock)
                        {
                            if (fomagBytes == null && !string.IsNullOrEmpty(fomagSavedPath) && File.Exists(fomagSavedPath))
                            {
                                try { fomagBytes = File.ReadAllBytes(fomagSavedPath); } catch { }
                            }

                            if (fomagBytes != null)
                            {
                                foreach (string d in dirs)
                                {
                                    try
                                    {
                                        Directory.CreateDirectory(d);
                                        string dstPdf = Path.Combine(d, "fomag_permanente.pdf");
                                        string tmpPdf = Path.Combine(d, "fomag_" + Guid.NewGuid().ToString("N") + ".tmp");
                                        File.WriteAllBytes(tmpPdf, fomagBytes);
                                        if (File.Exists(dstPdf)) File.Delete(dstPdf);
                                        File.Move(tmpPdf, dstPdf);
                                        fomagSavedPath = dstPdf;
                                    }
                                    catch { }
                                }
                            }
                            else if (string.IsNullOrEmpty(fomagSavedPath) || !File.Exists(fomagSavedPath))
                            {
                                foreach (string d in dirs)
                                {
                                    string ex = Path.Combine(d, "fomag_permanente.pdf");
                                    if (File.Exists(ex)) { fomagSavedPath = ex; break; }
                                }
                            }

                            body["archivoFomagRuta"] = fomagSavedPath ?? "";
                            body["archivoFomagBase64"] = "";
                            if (!body.ContainsKey("actualizadoEn"))
                            {
                                body["actualizadoEn"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                            }

                            int savedCount = 0;
                            foreach (string d in dirs)
                            {
                                try
                                {
                                    WriteAtomicJson(d, body);
                                    lastPath = Path.Combine(d, "parametrizacion.json");
                                    savedCount++;
                                }
                                catch { }
                            }
                            if (savedCount == 0) throw new IOException("No fue posible guardar la parametrización en disco.");
                        }

                        WriteJson(ns, 200, new Dictionary<string, object> {
                            { "ok", true },
                            { "path", lastPath },
                            { "fomagSavedPath", string.IsNullOrEmpty(fomagSavedPath) ? null : fomagSavedPath }
                        });
                        return;
                    }
                }

                if (url.EndsWith("/__cec_fs/read-fomag") && method == "POST")
                {
                    var body = ParseJsonBody(bodyBytes);
                    var candidates = new List<string> { GetStr(body, "fomagSourcePath").Trim() };
                    foreach (string d in GetConfigDirs()) candidates.Add(Path.Combine(d, "fomag_permanente.pdf"));
                    string found = candidates.FirstOrDefault(p => !string.IsNullOrEmpty(p) && File.Exists(p));
                    if (found == null)
                    {
                        WriteJson(ns, 404, new Dictionary<string, object> { { "error", "Archivo FOMAG no encontrado." } });
                        return;
                    }
                    WriteJson(ns, 200, new Dictionary<string, object> {
                        { "base64", Convert.ToBase64String(File.ReadAllBytes(found)) },
                        { "path", found }
                    });
                    return;
                }

                if (url.EndsWith("/__cec_fs/pick-folder") && method == "POST")
                {
                    var body = ParseJsonBody(bodyBytes);
                    string title = GetStr(body, "title", "Seleccionar carpeta");
                    string selected = null;

                    Action pickAction = () =>
                    {
                        IntPtr owner = _ownerHandleProvider != null ? _ownerHandleProvider() : IntPtr.Zero;
                        selected = ShowModernFolderDialog(owner, title);
                    };

                    if (_uiInvoker != null && _uiInvoker.InvokeRequired)
                        _uiInvoker.Invoke(pickAction);
                    else
                        pickAction();

                    WriteJson(ns, 200, new Dictionary<string, object> {
                        { "path", string.IsNullOrWhiteSpace(selected) ? null : selected }
                    });
                    return;
                }

                if (url.EndsWith("/__cec_fs/scan") && method == "POST")
                {
                    var body = ParseJsonBody(bodyBytes);
                    string rootDir = GetStr(body, "rootDir").Trim();
                    if (string.IsNullOrEmpty(rootDir) || !Directory.Exists(rootDir))
                    {
                        WriteJson(ns, 400, new Dictionary<string, object> {
                            { "error", "La carpeta \"" + rootDir + "\" no existe o no es válida." }
                        });
                        return;
                    }

                    var items = new List<Dictionary<string, object>>();
                    ScanRecursive(
                        rootDir,
                        GetStr(body, "prefix", "FVS"),
                        GetStr(body, "nit", ""),
                        GetStr(body, "mask", "{PREFIJO}_{NIT}_{FACTURA}.pdf"),
                        GetStr(body, "fomagName", ""),
                        GetStrList(body, "allowedPrefixes"),
                        GetStrList(body, "pdxList"),
                        GetStrList(body, "pdeList"),
                        GetStrList(body, "crcList"),
                        GetStrList(body, "opfList"),
                        GetStr(body, "xmlMode", "FC") == "XML_NIT_FC" ? "XML_NIT_FC" : "FC",
                        items
                    );

                    WriteJson(ns, 200, new Dictionary<string, object> { { "items", items } });
                    return;
                }

                if (url.EndsWith("/__cec_fs/read-pdfs") && method == "POST")
                {
                    var body = ParseJsonBody(bodyBytes);
                    string folderPath = GetStr(body, "folderPath");
                    var names = GetStrList(body, "orderedNames");
                    var filesOut = new List<Dictionary<string, object>>();
                    foreach (string nombre in names)
                    {
                        string full = Path.Combine(folderPath, nombre);
                        filesOut.Add(new Dictionary<string, object> {
                            { "nombre", nombre },
                            { "base64", Convert.ToBase64String(File.ReadAllBytes(full)) }
                        });
                    }
                    WriteJson(ns, 200, new Dictionary<string, object> { { "files", filesOut } });
                    return;
                }

                if (url.EndsWith("/__cec_fs/list-folder-files") && method == "POST")
                {
                    var body = ParseJsonBody(bodyBytes);
                    string folderPath = GetStr(body, "folderPath").Trim();
                    var names = new List<string>();
                    if (!string.IsNullOrEmpty(folderPath) && Directory.Exists(folderPath))
                    {
                        names = Directory.GetFiles(folderPath)
                            .Select(Path.GetFileName)
                            .OrderBy(x => x, NaturalStringComparer.Instance)
                            .ToList();
                    }
                    WriteJson(ns, 200, new Dictionary<string, object> {
                        { "ok", true },
                        { "files", names }
                    });
                    return;
                }

                if (url.EndsWith("/__cec_fs/write-text-file") && method == "POST")
                {
                    var body = ParseJsonBody(bodyBytes);
                    string folderPath = GetStr(body, "folderPath").Trim();
                    string fileName = Path.GetFileName(GetStr(body, "fileName").Trim());
                    string content = GetStr(body, "content", "");
                    if (string.IsNullOrEmpty(folderPath) || string.IsNullOrEmpty(fileName) || !Directory.Exists(folderPath))
                    {
                        WriteJson(ns, 400, new Dictionary<string, object> { { "ok", false } });
                        return;
                    }
                    string fullPath = Path.Combine(folderPath, fileName);
                    string tmpPath = fullPath + ".tmp";
                    File.WriteAllText(tmpPath, content, new UTF8Encoding(false));
                    if (File.Exists(fullPath)) File.Delete(fullPath);
                    File.Move(tmpPath, fullPath);
                    WriteJson(ns, 200, new Dictionary<string, object> { { "ok", true } });
                    return;
                }

                if (url.EndsWith("/__cec_fs/write-pdx") && method == "POST")
                {
                    var body = ParseJsonBody(bodyBytes);
                    string folderPath = GetStr(body, "folderPath");
                    string consolidatedPrefix = GetStr(body, "consolidatedPrefix", "PDX").Trim().ToUpperInvariant();
                    string invoiceCode = GetStr(body, "invoiceCode").Trim();
                    string outputName = GetStr(body, "outputName").Trim();
                    string pdfBase64 = GetStr(body, "pdfBase64");
                    var sourceNames = GetStrList(body, "sourceNames");
                    bool keepOriginals = GetBool(body, "keepOriginals", false);

                    byte[] outBytes = Convert.FromBase64String(pdfBase64.Contains(",") ? pdfBase64.Split(',')[1] : pdfBase64);
                    if (outBytes.Length < 64) throw new InvalidOperationException("El archivo consolidado generado está incompleto.");

                    Regex rxPrevio = !string.IsNullOrEmpty(invoiceCode)
                        ? new Regex("^" + Regex.Escape(consolidatedPrefix) + "_.*" + Regex.Escape(invoiceCode) + @"\.pdf$", RegexOptions.IgnoreCase)
                        : new Regex("^" + Regex.Escape(consolidatedPrefix) + @"_[^\\/]+\.pdf$", RegexOptions.IgnoreCase);

                    if (Directory.Exists(folderPath))
                    {
                        foreach (string f in Directory.GetFiles(folderPath))
                        {
                            string fn = Path.GetFileName(f);
                            if (string.Equals(fn, outputName, StringComparison.OrdinalIgnoreCase) || rxPrevio.IsMatch(fn))
                            {
                                File.Delete(f);
                            }
                        }
                    }

                    File.WriteAllBytes(Path.Combine(folderPath, outputName), outBytes);

                    if (!keepOriginals)
                    {
                        foreach (string src in sourceNames)
                        {
                            if (!string.Equals(src.Trim(), outputName, StringComparison.OrdinalIgnoreCase))
                            {
                                string sp = Path.Combine(folderPath, src);
                                if (File.Exists(sp)) File.Delete(sp);
                            }
                        }
                    }

                    WriteJson(ns, 200, new Dictionary<string, object> { { "ok", true } });
                    return;
                }

                if (url.EndsWith("/__cec_fs/rename") && method == "POST")
                {
                    var body = ParseJsonBody(bodyBytes);
                    var item = body.ContainsKey("item") ? body["item"] as Dictionary<string, object> : new Dictionary<string, object>();
                    string origPath = GetStr(item, "rutaPdfOriginal");
                    string targetPath = GetStr(item, "rutaPdfNuevo");
                    string carpeta = GetStr(item, "rutaCarpeta");

                    if (!string.IsNullOrWhiteSpace(origPath))
                    {
                        if (!File.Exists(origPath))
                        {
                            WriteJson(ns, 400, new Dictionary<string, object> {
                                { "exitoso", false },
                                { "mensaje", "No se encontró el archivo original: " + origPath }
                            });
                            return;
                        }
                        SafeMoveOrRename(origPath, targetPath, carpeta, ".pdf");
                    }

                    bool xmlRenombrado = false;
                    object xmlRenObj;
                    if (body.TryGetValue("xmlRenames", out xmlRenObj) && xmlRenObj is IEnumerable && !string.IsNullOrWhiteSpace(carpeta))
                    {
                        var paresXml = new List<KeyValuePair<string, string>>();
                        foreach (object entry in (IEnumerable)xmlRenObj)
                        {
                            var d = entry as Dictionary<string, object>;
                            if (d == null) continue;
                            string oName = GetStr(d, "origName").Trim();
                            string tName = GetStr(d, "targetName").Trim();
                            if (string.IsNullOrEmpty(oName) || string.IsNullOrEmpty(tName) || oName == tName) continue;
                            string srcXml = Path.Combine(carpeta, oName);
                            if (!File.Exists(srcXml)) throw new FileNotFoundException("No se encontró el archivo XML: " + srcXml);
                            paresXml.Add(new KeyValuePair<string, string>(srcXml, Path.Combine(carpeta, tName)));
                        }

                        var tempsXml = new List<string[]>();
                        try
                        {
                            for (int xi = 0; xi < paresXml.Count; xi++)
                            {
                                string srcX = paresXml[xi].Key;
                                string dstX = paresXml[xi].Value;
                                string tmpX = Path.Combine(carpeta, "__cec_tmp_xml_" + Guid.NewGuid().ToString("N") + ".xml");
                                File.Move(srcX, tmpX);
                                tempsXml.Add(new[] { srcX, tmpX, dstX });
                            }
                        }
                        catch
                        {
                            foreach (var t in tempsXml)
                            {
                                try
                                {
                                    if (File.Exists(t[1]) && !File.Exists(t[0])) File.Move(t[1], t[0]);
                                }
                                catch { }
                            }
                            throw;
                        }

                        foreach (var t in tempsXml)
                        {
                            if (File.Exists(t[2])) File.Delete(t[2]);
                            File.Move(t[1], t[2]);
                            xmlRenombrado = true;
                        }
                    }

                    bool fomagCopiado = false;
                    bool fomagActive = GetBool(body, "fomagActive", false);
                    bool tieneFomag = GetBool(item, "tieneFomag", false);
                    string fomagFileName = GetStr(body, "fomagFileName").Trim();
                    string fomagSourcePath = GetStr(body, "fomagSourcePath").Trim();
                    string fomagBase64 = GetStr(body, "fomagBase64").Trim();

                    if (fomagActive && !tieneFomag && !string.IsNullOrEmpty(fomagFileName) && !string.IsNullOrEmpty(carpeta))
                    {
                        string destFomag = Path.Combine(carpeta, fomagFileName);
                        if (!File.Exists(destFomag))
                        {
                            if (!string.IsNullOrEmpty(fomagSourcePath) && File.Exists(fomagSourcePath))
                            {
                                File.Copy(fomagSourcePath, destFomag, false);
                                fomagCopiado = true;
                            }
                            else if (!string.IsNullOrEmpty(fomagBase64))
                            {
                                string b64 = fomagBase64.Contains(",") ? fomagBase64.Split(',')[1] : fomagBase64;
                                File.WriteAllBytes(destFomag, Convert.FromBase64String(b64));
                                fomagCopiado = true;
                            }
                            else
                            {
                                foreach (string cfgDir in GetConfigDirs())
                                {
                                    string fallbackFomag = Path.Combine(cfgDir, "fomag_permanente.pdf");
                                    if (File.Exists(fallbackFomag))
                                    {
                                        File.Copy(fallbackFomag, destFomag, false);
                                        fomagCopiado = true;
                                        break;
                                    }
                                }
                            }
                        }
                    }

                    WriteJson(ns, 200, new Dictionary<string, object> {
                        { "exitoso", true },
                        { "mensaje", "Factura " + GetStr(item, "codigoFactura") + " procesada" },
                        { "fomagCopiado", fomagCopiado },
                        { "xmlRenombrado", xmlRenombrado }
                    });
                    return;
                }

                if (url.EndsWith("/__cec_fs/copy-folder") && method == "POST")
                {
                    var body = ParseJsonBody(bodyBytes);
                    string sourceDir = GetStr(body, "sourceDir").Trim();
                    string targetParentDir = GetStr(body, "targetParentDir").Trim();

                    if (string.IsNullOrEmpty(sourceDir) || !Directory.Exists(sourceDir))
                    {
                        WriteJson(ns, 400, new Dictionary<string, object> { { "ok", false }, { "error", "La carpeta de origen no existe." } });
                        return;
                    }
                    if (string.IsNullOrEmpty(targetParentDir))
                    {
                        WriteJson(ns, 400, new Dictionary<string, object> { { "ok", false }, { "error", "Indique la ruta de destino." } });
                        return;
                    }

                    string fullSrc = Path.GetFullPath(sourceDir.TrimEnd('\\', '/'));
                    string folderName = Path.GetFileName(fullSrc);
                    if (string.IsNullOrEmpty(folderName)) folderName = "Facturas_Enviadas";
                    string fullParentDst = Path.GetFullPath(targetParentDir.TrimEnd('\\', '/'));
                    string finalDest = Path.Combine(fullParentDst, folderName);

                    if (string.Equals(fullSrc, finalDest, StringComparison.OrdinalIgnoreCase) ||
                        finalDest.StartsWith(fullSrc + "\\", StringComparison.OrdinalIgnoreCase))
                    {
                        WriteJson(ns, 400, new Dictionary<string, object> {
                            { "ok", false },
                            { "error", "La carpeta de destino no puede ser la misma carpeta de origen ni estar dentro de ella." }
                        });
                        return;
                    }

                    int filesCopied = 0, foldersCopied = 0;
                    CopyDirectoryRecursive(fullSrc, finalDest, ref filesCopied, ref foldersCopied);

                    WriteJson(ns, 200, new Dictionary<string, object> {
                        { "ok", true },
                        { "destinationPath", finalDest },
                        { "filesCopied", filesCopied },
                        { "foldersCopied", foldersCopied }
                    });
                    return;
                }

                if (url.EndsWith("/__cec_fs/write-excel-report") && method == "POST")
                {
                    var body = ParseJsonBody(bodyBytes);
                    string rootDir = GetStr(body, "rootDir").Trim();
                    string fileName = Path.GetFileName(GetStr(body, "fileName", "Reporte_Facturas.xlsx").Trim());
                    string fallbackName = Path.GetFileName(GetStr(body, "fallbackFileName", "Reporte_Facturas_Copia.xlsx").Trim());
                    byte[] excelBytes = Convert.FromBase64String(GetStr(body, "excelBase64"));

                    if (string.IsNullOrEmpty(rootDir) || !Directory.Exists(rootDir))
                    {
                        WriteJson(ns, 400, new Dictionary<string, object> { { "ok", false }, { "error", "Carpeta principal no válida." } });
                        return;
                    }

                    try
                    {
                        File.WriteAllBytes(Path.Combine(rootDir, fileName), excelBytes);
                        WriteJson(ns, 200, new Dictionary<string, object> { { "ok", true }, { "savedFileName", fileName } });
                    }
                    catch
                    {
                        File.WriteAllBytes(Path.Combine(rootDir, fallbackName), excelBytes);
                        WriteJson(ns, 200, new Dictionary<string, object> { { "ok", true }, { "savedFileName", fallbackName } });
                    }
                    return;
                }

                if (url.EndsWith("/__cec_fs/printers") && method == "GET")
                {
                    string defPrinter = new PrinterSettings().PrinterName ?? "";
                    var printers = new List<string>();
                    foreach (string p in PrinterSettings.InstalledPrinters) printers.Add(p);
                    WriteJson(ns, 200, new Dictionary<string, object> {
                        { "ok", true },
                        { "defaultPrinter", defPrinter },
                        { "printers", printers }
                    });
                    return;
                }

                if (url.EndsWith("/__cec_fs/print-relation") && method == "POST")
                {
                    var body = ParseJsonBody(bodyBytes);
                    int sheetsPrinted = PrintInvoiceRelation(body);
                    WriteJson(ns, 200, new Dictionary<string, object> {
                        { "ok", true },
                        { "totalSheetsPrinted", sheetsPrinted }
                    });
                    return;
                }

                if (url.EndsWith("/__cec_fs/save-pdf-relation") && method == "POST")
                {
                    var body = ParseJsonBody(bodyBytes);
                    string suggestedName = Path.GetFileName(GetStr(body, "suggestedFileName", "Relacion_Facturas_CEC.pdf").Trim());
                    if (string.IsNullOrEmpty(suggestedName)) suggestedName = "Relacion_Facturas_CEC.pdf";
                    if (!suggestedName.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase)) suggestedName += ".pdf";

                    string defaultDir = GetStr(body, "defaultDir").Trim();
                    string rawPdfB64 = GetStr(body, "pdfBase64").Trim();
                    if (string.IsNullOrEmpty(rawPdfB64))
                    {
                        WriteJson(ns, 400, new Dictionary<string, object> { { "ok", false }, { "error", "El contenido PDF está vacío." } });
                        return;
                    }

                    string cleanB64 = rawPdfB64.Contains(",") ? rawPdfB64.Split(',')[1] : rawPdfB64;
                    byte[] pdfBytes = Convert.FromBase64String(cleanB64);

                    string chosenPath = null;
                    Action showSaveAction = () =>
                    {
                        using (var sfd = new SaveFileDialog())
                        {
                            sfd.Title = "Guardar relación de facturas en PDF";
                            sfd.Filter = "Documento PDF (*.pdf)|*.pdf";
                            sfd.DefaultExt = "pdf";
                            sfd.AddExtension = true;
                            sfd.OverwritePrompt = true;
                            sfd.FileName = suggestedName;
                            if (!string.IsNullOrEmpty(defaultDir) && Directory.Exists(defaultDir))
                            {
                                sfd.InitialDirectory = defaultDir;
                            }
                            DialogResult dr = (_uiInvoker != null && !_uiInvoker.IsDisposed)
                                ? sfd.ShowDialog(_uiInvoker)
                                : sfd.ShowDialog();
                            if (dr == DialogResult.OK && !string.IsNullOrWhiteSpace(sfd.FileName))
                            {
                                chosenPath = sfd.FileName;
                            }
                        }
                    };

                    if (_uiInvoker != null && _uiInvoker.InvokeRequired)
                    {
                        _uiInvoker.Invoke(showSaveAction);
                    }
                    else if (Thread.CurrentThread.GetApartmentState() == ApartmentState.STA)
                    {
                        showSaveAction();
                    }
                    else
                    {
                        var staThread = new Thread(() => showSaveAction());
                        staThread.SetApartmentState(ApartmentState.STA);
                        staThread.Start();
                        staThread.Join();
                    }

                    if (string.IsNullOrWhiteSpace(chosenPath))
                    {
                        WriteJson(ns, 200, new Dictionary<string, object> {
                            { "ok", true },
                            { "cancelled", true }
                        });
                        return;
                    }

                    string parentDir = Path.GetDirectoryName(chosenPath);
                    if (!string.IsNullOrEmpty(parentDir)) Directory.CreateDirectory(parentDir);
                    File.WriteAllBytes(chosenPath, pdfBytes);

                    WriteJson(ns, 200, new Dictionary<string, object> {
                        { "ok", true },
                        { "cancelled", false },
                        { "savedPath", chosenPath }
                    });
                    return;
                }

                if (url.EndsWith("/__cec_fs/ollama") && method == "POST")
                {
                    var body = ParseJsonBody(bodyBytes);
                    string action = GetStr(body, "action", "tags").Trim().ToLowerInvariant();
                    string baseUrl = GetStr(body, "baseUrl", "http://127.0.0.1:11434").Trim().TrimEnd('/');
                    try
                    {
                        if (action == "ensure")
                        {
                            string targetModel = GetStr(body, "model", "qwen2.5:3b").Trim();
                            if (string.IsNullOrEmpty(targetModel)) targetModel = "qwen2.5:3b";
                            bool autoPull = GetBool(body, "autoPull", false);
                            StartOllamaAutoProvision(baseUrl, targetModel, autoPull);
                            WriteJson(ns, 200, GetOllamaProvisionStatus());
                            return;
                        }

                        if (action == "pull-model")
                        {
                            string targetModel = GetStr(body, "model", "qwen2.5:3b").Trim();
                            if (string.IsNullOrEmpty(targetModel)) targetModel = "qwen2.5:3b";
                            StartOllamaAutoProvision(baseUrl, targetModel, true);
                            WriteJson(ns, 200, GetOllamaProvisionStatus());
                            return;
                        }

                        if (action == "setup-status")
                        {
                            WriteJson(ns, 200, GetOllamaProvisionStatus());
                            return;
                        }

                        if (action == "tags")
                        {
                            var reqHttp = (HttpWebRequest)WebRequest.Create(baseUrl + "/api/tags");
                            reqHttp.Method = "GET";
                            reqHttp.Timeout = 4000;
                            reqHttp.ReadWriteTimeout = 4000;
                            using (var respHttp = (HttpWebResponse)reqHttp.GetResponse())
                            using (var sr = new StreamReader(respHttp.GetResponseStream(), Encoding.UTF8))
                            {
                                string raw = sr.ReadToEnd();
                                var parsed = CreateJson().DeserializeObject(raw) as Dictionary<string, object>;
                                var modelsOut = new List<string>();
                                object mObj;
                                if (parsed != null && parsed.TryGetValue("models", out mObj) && mObj is IEnumerable)
                                {
                                    foreach (object entry in (IEnumerable)mObj)
                                    {
                                        var d = entry as Dictionary<string, object>;
                                        string mn = GetStr(d, "name").Trim();
                                        if (!string.IsNullOrEmpty(mn)) modelsOut.Add(mn);
                                    }
                                }
                                WriteJson(ns, 200, new Dictionary<string, object> {
                                    { "ok", true },
                                    { "models", modelsOut }
                                });
                            }
                            return;
                        }

                        if (action == "generate")
                        {
                            var payloadObj = new Dictionary<string, object> {
                                { "model", GetStr(body, "model", "qwen2.5:3b") },
                                { "prompt", GetStr(body, "prompt", "") },
                                { "stream", false },
                                { "format", "json" },
                                { "options", new Dictionary<string, object> { { "temperature", 0 }, { "num_predict", 96 } } }
                            };
                            var imgs = GetStrList(body, "images");
                            if (imgs.Count > 0) payloadObj["images"] = imgs;

                            byte[] payloadBytes = Encoding.UTF8.GetBytes(CreateJson().Serialize(payloadObj));
                            var reqHttp = (HttpWebRequest)WebRequest.Create(baseUrl + "/api/generate");
                            reqHttp.Method = "POST";
                            reqHttp.ContentType = "application/json; charset=utf-8";
                            reqHttp.Timeout = 25000;
                            reqHttp.ReadWriteTimeout = 25000;
                            reqHttp.ContentLength = payloadBytes.Length;
                            using (var reqStream = reqHttp.GetRequestStream())
                            {
                                reqStream.Write(payloadBytes, 0, payloadBytes.Length);
                            }
                            using (var respHttp = (HttpWebResponse)reqHttp.GetResponse())
                            using (var sr = new StreamReader(respHttp.GetResponseStream(), Encoding.UTF8))
                            {
                                string raw = sr.ReadToEnd();
                                var parsed = CreateJson().DeserializeObject(raw) as Dictionary<string, object>;
                                WriteJson(ns, 200, new Dictionary<string, object> {
                                    { "ok", true },
                                    { "response", GetStr(parsed, "response", "") }
                                });
                            }
                            return;
                        }

                        WriteJson(ns, 400, new Dictionary<string, object> { { "ok", false }, { "error", "Acción Ollama no soportada" } });
                    }
                    catch (Exception ollamaEx)
                    {
                        WriteJson(ns, 200, new Dictionary<string, object> {
                            { "ok", false },
                            { "models", new string[0] },
                            { "response", "" },
                            { "error", ollamaEx.Message }
                        });
                    }
                    return;
                }

                if (url.EndsWith("/__cec_fs/ocr-image") && method == "POST")
                {
                    var body = ParseJsonBody(bodyBytes);
                    string rawB64 = GetStr(body, "imageBase64").Trim();
                    string cleanB64 = rawB64.Contains(",") ? rawB64.Split(',')[1] : rawB64;
                    if (string.IsNullOrEmpty(cleanB64))
                    {
                        WriteJson(ns, 200, new Dictionary<string, object> { { "ok", true }, { "text", "" } });
                        return;
                    }

                    string tmpPng = Path.Combine(Path.GetTempPath(), "cec_ocr_" + Guid.NewGuid().ToString("N") + ".png");
                    try
                    {
                        File.WriteAllBytes(tmpPng, Convert.FromBase64String(cleanB64));
                        string safePng = tmpPng.Replace("'", "''");
                        string psScript =
                            "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\r\n" +
                            "Add-Type -AssemblyName System.Runtime.WindowsRuntime\r\n" +
                            "$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]\r\n" +
                            "function Await($op, $rt) { $t = $asTask.MakeGenericMethod($rt).Invoke($null, @($op)); $t.Wait(); return $t.Result }\r\n" +
                            "[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime] | Out-Null\r\n" +
                            "[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null\r\n" +
                            "[Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime] | Out-Null\r\n" +
                            "$fs = [System.IO.File]::OpenRead('" + safePng + "')\r\n" +
                            "try {\r\n" +
                            "  $ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fs)\r\n" +
                            "  $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])\r\n" +
                            "  $sb = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])\r\n" +
                            "  $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language('es-ES')))\r\n" +
                            "  if (-not $eng) { $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language('es-MX'))) }\r\n" +
                            "  if (-not $eng) { $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }\r\n" +
                            "  if ($eng) { $res = Await ($eng.RecognizeAsync($sb)) ([Windows.Media.Ocr.OcrResult]); Write-Output $res.Text }\r\n" +
                            "} finally { $fs.Dispose() }\r\n";

                        string encoded = Convert.ToBase64String(Encoding.Unicode.GetBytes(psScript));
                        var psi = new ProcessStartInfo
                        {
                            FileName = "powershell.exe",
                            Arguments = "-NoProfile -ExecutionPolicy Bypass -EncodedCommand " + encoded,
                            UseShellExecute = false,
                            RedirectStandardOutput = true,
                            RedirectStandardError = true,
                            CreateNoWindow = true,
                            StandardOutputEncoding = Encoding.UTF8
                        };
                        string ocrText = "";
                        using (var proc = Process.Start(psi))
                        {
                            if (proc != null)
                            {
                                ocrText = proc.StandardOutput.ReadToEnd() ?? "";
                                proc.WaitForExit(25000);
                            }
                        }
                        WriteJson(ns, 200, new Dictionary<string, object> {
                            { "ok", true },
                            { "text", ocrText.Trim() }
                        });
                    }
                    catch (Exception ocrEx)
                    {
                        WriteJson(ns, 200, new Dictionary<string, object> {
                            { "ok", false },
                            { "text", "" },
                            { "error", ocrEx.Message }
                        });
                    }
                    finally
                    {
                        try { if (File.Exists(tmpPng)) File.Delete(tmpPng); } catch { }
                    }
                    return;
                }

                WriteJson(ns, 404, new Dictionary<string, object> { { "error", "Endpoint no encontrado" } });
            }
            catch (Exception ex)
            {
                WriteJson(ns, 500, new Dictionary<string, object> {
                    { "ok", false },
                    { "exitoso", false },
                    { "error", ex.Message },
                    { "mensaje", ex.Message }
                });
            }
        }

        private static readonly object OllamaSetupLock = new object();
        private static bool OllamaSetupRunning = false;
        private static string OllamaSetupState = "idle";
        private static string OllamaSetupMessage = "";
        private static string OllamaSetupModel = "qwen2.5:3b";
        private static List<string> OllamaSetupModels = new List<string>();

        private static Dictionary<string, object> GetOllamaProvisionStatus()
        {
            lock (OllamaSetupLock)
            {
                return new Dictionary<string, object> {
                    { "ok", true },
                    { "state", OllamaSetupState },
                    { "message", OllamaSetupMessage },
                    { "activeModel", OllamaSetupModel },
                    { "models", new List<string>(OllamaSetupModels) }
                };
            }
        }

        private static void SetOllamaProvisionStatus(string state, string message, List<string> models, string activeModel)
        {
            lock (OllamaSetupLock)
            {
                OllamaSetupState = state;
                OllamaSetupMessage = message ?? "";
                if (models != null) OllamaSetupModels = models;
                if (!string.IsNullOrEmpty(activeModel)) OllamaSetupModel = activeModel;
            }
        }

        private static List<string> QueryOllamaTagsSync(string baseUrl)
        {
            try
            {
                var reqHttp = (HttpWebRequest)WebRequest.Create(baseUrl + "/api/tags");
                reqHttp.Method = "GET";
                reqHttp.Timeout = 3000;
                reqHttp.ReadWriteTimeout = 3000;
                using (var respHttp = (HttpWebResponse)reqHttp.GetResponse())
                using (var sr = new StreamReader(respHttp.GetResponseStream(), Encoding.UTF8))
                {
                    string raw = sr.ReadToEnd();
                    var parsed = CreateJson().DeserializeObject(raw) as Dictionary<string, object>;
                    var list = new List<string>();
                    object mObj;
                    if (parsed != null && parsed.TryGetValue("models", out mObj) && mObj is IEnumerable)
                    {
                        foreach (object entry in (IEnumerable)mObj)
                        {
                            var d = entry as Dictionary<string, object>;
                            string mn = GetStr(d, "name").Trim();
                            if (!string.IsNullOrEmpty(mn)) list.Add(mn);
                        }
                    }
                    return list;
                }
            }
            catch
            {
                return null;
            }
        }

        private static string FindInstalledOllamaExe()
        {
            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates = new[] {
                Path.Combine(localApp, "Programs", "Ollama", "ollama.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Ollama", "ollama.exe")
            };
            foreach (string c in candidates)
            {
                if (!string.IsNullOrEmpty(c) && File.Exists(c)) return c;
            }
            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string dir in pathEnv.Split(';'))
            {
                try
                {
                    string p = Path.Combine(dir.Trim(), "ollama.exe");
                    if (File.Exists(p)) return p;
                }
                catch { }
            }
            return null;
        }

        private static void StartOllamaAutoProvision(string baseUrl, string targetModel, bool autoPullModel)
        {
            lock (OllamaSetupLock)
            {
                if (OllamaSetupRunning || OllamaSetupState == "ready") return;
                if (!autoPullModel && OllamaSetupState == "needs_model") return;
                OllamaSetupRunning = true;
                OllamaSetupState = autoPullModel ? "pulling" : "checking";
                OllamaSetupMessage = autoPullModel
                    ? "Descargando modelo IA local (" + targetModel + ")..."
                    : "Verificando Ollama local...";
                OllamaSetupModel = targetModel;
            }

            ThreadPool.QueueUserWorkItem(_ =>
            {
                try
                {
                    // 1. Verificar si Ollama ya está respondiendo
                    List<string> models = QueryOllamaTagsSync(baseUrl);
                    string ollamaExe = FindInstalledOllamaExe();

                    // 2. Si no está instalado, descargar e instalar silenciosamente (sin UAC, en AppData)
                    if (models == null && string.IsNullOrEmpty(ollamaExe))
                    {
                        SetOllamaProvisionStatus("downloading", "Descargando instalador oficial de Ollama...", null, targetModel);
                        string updDir = Path.Combine(
                            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                            "Renombramiento-CEC",
                            "updates"
                        );
                        Directory.CreateDirectory(updDir);
                        string setupExe = Path.Combine(updDir, "OllamaSetup.exe");

                        using (var wc = new WebClient())
                        {
                            wc.Headers.Add("User-Agent", "Renombramiento-Clinico-CEC");
                            wc.DownloadFile("https://ollama.com/download/OllamaSetup.exe", setupExe);
                        }

                        SetOllamaProvisionStatus("installing", "Instalando Ollama en el equipo (solo la primera vez)...", null, targetModel);
                        var instPsi = new ProcessStartInfo
                        {
                            FileName = setupExe,
                            Arguments = "/VERYSILENT /NORESTART /SUPPRESSMSGBOXES /SP-",
                            UseShellExecute = false,
                            CreateNoWindow = true
                        };
                        using (var instProc = Process.Start(instPsi))
                        {
                            if (instProc != null) instProc.WaitForExit(300000);
                        }
                        try { if (File.Exists(setupExe)) File.Delete(setupExe); } catch { }

                        // Cerrar la ventana gráfica "ollama app" que pide iniciar sesión (no se requiere cuenta para uso local)
                        try
                        {
                            Thread.Sleep(1500);
                            foreach (var guiProc in Process.GetProcessesByName("ollama app"))
                            {
                                try { guiProc.Kill(); } catch { }
                            }
                        }
                        catch { }

                        ollamaExe = FindInstalledOllamaExe();
                    }

                    // 3. Si Ollama está instalado pero no está escuchando aún, iniciarlo en segundo plano
                    models = QueryOllamaTagsSync(baseUrl);
                    if (models == null && !string.IsNullOrEmpty(ollamaExe))
                    {
                        SetOllamaProvisionStatus("starting", "Iniciando servicio local de Ollama...", null, targetModel);
                        try
                        {
                            Process.Start(new ProcessStartInfo
                            {
                                FileName = ollamaExe,
                                Arguments = "serve",
                                UseShellExecute = false,
                                CreateNoWindow = true,
                                WindowStyle = ProcessWindowStyle.Hidden
                            });
                        }
                        catch { }

                        for (int attempt = 0; attempt < 20; attempt++)
                        {
                            Thread.Sleep(500);
                            models = QueryOllamaTagsSync(baseUrl);
                            if (models != null) break;
                        }
                    }

                    if (models == null)
                    {
                        SetOllamaProvisionStatus("error", "No se pudo iniciar Ollama local. Se continuará con el motor OCR de Windows.", new List<string>(), targetModel);
                        return;
                    }

                    // 4. Si Ollama está instalado pero sin modelo y no se pidió descarga explícita, avisar al usuario
                    if (models.Count == 0 && !autoPullModel)
                    {
                        SetOllamaProvisionStatus("needs_model", "Ollama está instalado. ¿Deseas configurar la IA local ahora?", models, targetModel);
                        return;
                    }

                    // 5. Si el usuario confirmó configurar, descargar el modelo vía API HTTP /api/pull
                    if (models.Count == 0 && autoPullModel)
                    {
                        SetOllamaProvisionStatus("pulling", "Descargando modelo IA local (" + targetModel + ")...", models, targetModel);
                        byte[] pullBody = Encoding.UTF8.GetBytes(CreateJson().Serialize(new Dictionary<string, object> {
                            { "name", targetModel },
                            { "stream", true }
                        }));
                        var pullReq = (HttpWebRequest)WebRequest.Create(baseUrl + "/api/pull");
                        pullReq.Method = "POST";
                        pullReq.ContentType = "application/json; charset=utf-8";
                        pullReq.Timeout = 600000;
                        pullReq.ReadWriteTimeout = 120000;
                        pullReq.ContentLength = pullBody.Length;
                        using (var reqStream = pullReq.GetRequestStream())
                        {
                            reqStream.Write(pullBody, 0, pullBody.Length);
                        }
                        using (var pullResp = (HttpWebResponse)pullReq.GetResponse())
                        using (var sr = new StreamReader(pullResp.GetResponseStream(), Encoding.UTF8))
                        {
                            string line;
                            int lastPct = -1;
                            while ((line = sr.ReadLine()) != null)
                            {
                                if (string.IsNullOrWhiteSpace(line)) continue;
                                try
                                {
                                    var chunk = CreateJson().DeserializeObject(line) as Dictionary<string, object>;
                                    if (chunk == null) continue;
                                    string st = GetStr(chunk, "status").Trim();
                                    object compObj, totObj;
                                    long comp = 0, tot = 0;
                                    if (chunk.TryGetValue("completed", out compObj) && compObj != null) long.TryParse(Convert.ToString(compObj), out comp);
                                    if (chunk.TryGetValue("total", out totObj) && totObj != null) long.TryParse(Convert.ToString(totObj), out tot);
                                    if (tot > 0 && comp >= 0)
                                    {
                                        int pct = (int)Math.Min(100, (comp * 100L) / tot);
                                        if (pct != lastPct)
                                        {
                                            lastPct = pct;
                                            SetOllamaProvisionStatus("pulling", "Descargando modelo IA local (" + targetModel + "): " + pct + "%", models, targetModel);
                                        }
                                    }
                                    else if (!string.IsNullOrEmpty(st) && st == "success")
                                    {
                                        break;
                                    }
                                }
                                catch { }
                            }
                        }
                        models = QueryOllamaTagsSync(baseUrl) ?? new List<string>();
                    }

                    if (models.Count > 0)
                    {
                        string chosen = models.Contains(targetModel) ? targetModel : models[0];
                        SetOllamaProvisionStatus("ready", "IA local Ollama lista y activa (" + chosen + ").", models, chosen);
                    }
                    else
                    {
                        SetOllamaProvisionStatus("error", "Ollama quedó instalado pero sin modelo descargado. Ejecuta: ollama pull " + targetModel, models, targetModel);
                    }
                }
                catch (Exception ex)
                {
                    SetOllamaProvisionStatus("error", "No se pudo aprovisionar Ollama: " + ex.Message, new List<string>(), targetModel);
                }
                finally
                {
                    lock (OllamaSetupLock) { OllamaSetupRunning = false; }
                }
            });
        }

        private static void SafeMoveOrRename(string srcPath, string dstPath, string folder, string ext)
        {
            if (string.Equals(srcPath, dstPath, StringComparison.Ordinal)) return;
            if (string.Equals(srcPath, dstPath, StringComparison.OrdinalIgnoreCase))
            {
                string tmp = Path.Combine(folder, "__cec_tmp_" + Guid.NewGuid().ToString("N") + ext);
                File.Move(srcPath, tmp);
                File.Move(tmp, dstPath);
            }
            else
            {
                if (File.Exists(dstPath)) File.Delete(dstPath);
                File.Move(srcPath, dstPath);
            }
        }

        private static void CopyDirectoryRecursive(string srcDir, string dstDir, ref int filesCopied, ref int foldersCopied)
        {
            Directory.CreateDirectory(dstDir);
            foreach (string file in Directory.GetFiles(srcDir))
            {
                string destFile = Path.Combine(dstDir, Path.GetFileName(file));
                File.Copy(file, destFile, true);
                filesCopied++;
            }
            foreach (string sub in Directory.GetDirectories(srcDir))
            {
                string destSub = Path.Combine(dstDir, Path.GetFileName(sub));
                foldersCopied++;
                CopyDirectoryRecursive(sub, destSub, ref filesCopied, ref foldersCopied);
            }
        }

        private static string ShowModernFolderDialog(IntPtr owner, string title)
        {
            var dlg = (IFileOpenDialog)(new FileOpenDialogRCW());
            try
            {
                uint opts;
                dlg.GetOptions(out opts);
                dlg.SetOptions(opts | 0x20u | 0x40u | 0x08u);
                if (!string.IsNullOrEmpty(title)) dlg.SetTitle(title);
                int hr = dlg.Show(owner);
                if (hr != 0) return null;
                IShellItem item;
                dlg.GetResult(out item);
                if (item == null) return null;
                string selected;
                item.GetDisplayName(0x80058000u, out selected);
                Marshal.ReleaseComObject(item);
                return selected;
            }
            finally
            {
                Marshal.ReleaseComObject(dlg);
            }
        }

        // ==================== MOTOR DE ESCANEO CLÍNICO ====================

        private static bool IsInvisibleFormatChar(char ch)
        {
            return (ch >= '\u200B' && ch <= '\u200F') ||
                   (ch >= '\u202A' && ch <= '\u202E') ||
                   ch == '\u2060' ||
                   ch == '\uFEFF';
        }

        private static bool IsUnicodeDashChar(char ch)
        {
            return (ch >= '\u2010' && ch <= '\u2015') || ch == '\u2212';
        }

        private static string StripInvisibleChars(string text)
        {
            if (string.IsNullOrEmpty(text)) return "";
            var sb = new StringBuilder(text.Length);
            foreach (char ch in text)
            {
                if (!IsInvisibleFormatChar(ch)) sb.Append(ch);
            }
            return sb.ToString();
        }

        private static string NormalizeKey(string text)
        {
            string formD = StripInvisibleChars(text).Normalize(NormalizationForm.FormD);
            var sb = new StringBuilder(formD.Length);
            bool prevSpace = false;
            foreach (char ch in formD)
            {
                if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark)
                    continue;
                if (IsUnicodeDashChar(ch))
                {
                    sb.Append('-');
                    prevSpace = false;
                }
                else if (char.IsWhiteSpace(ch))
                {
                    if (!prevSpace && sb.Length > 0)
                    {
                        sb.Append(' ');
                        prevSpace = true;
                    }
                }
                else
                {
                    sb.Append(char.ToLowerInvariant(ch));
                    prevSpace = false;
                }
            }
            return sb.ToString().Trim().Normalize(NormalizationForm.FormC);
        }

        private static string NormalizePdfNameCmp(string name)
        {
            string cleaned = StripInvisibleChars(name);
            var sb = new StringBuilder(cleaned.Length);
            bool prevSpace = false;
            foreach (char ch in cleaned)
            {
                if (IsUnicodeDashChar(ch))
                {
                    sb.Append('-');
                    prevSpace = false;
                }
                else if (char.IsWhiteSpace(ch))
                {
                    if (!prevSpace && sb.Length > 0)
                    {
                        sb.Append(' ');
                        prevSpace = true;
                    }
                }
                else
                {
                    sb.Append(ch);
                    prevSpace = false;
                }
            }
            string res = sb.ToString().Trim();
            res = Regex.Replace(res, @"\s+\.pdf$", ".pdf", RegexOptions.IgnoreCase);
            return res.ToUpperInvariant();
        }

        private static string ExtractFolderCode(string name)
        {
            string clean = (name ?? "").Trim();
            if (RxExactFolder.IsMatch(clean)) return clean.ToUpperInvariant();
            Match m = RxTokenFolder.Match(clean);
            return m.Success ? m.Groups[1].Value.ToUpperInvariant() : null;
        }

        private static string BuildInvoiceName(string prefix, string nit, string invoice, string mask)
        {
            string cleanPref = string.IsNullOrWhiteSpace(prefix) ? "FVS" : prefix.Trim().ToUpperInvariant();
            string cleanInv = (invoice ?? "").Trim().ToUpperInvariant();
            if (cleanPref == "FEV_FC" || cleanPref == "FEV_FCXXXXXX")
                return "FEV_" + cleanInv + ".pdf";
            string tpl = string.IsNullOrWhiteSpace(mask) ? "{PREFIJO}_{NIT}_{FACTURA}.pdf" : mask;
            string res = Regex.Replace(tpl, @"\{\s*PREFIJO\s*\}", cleanPref, RegexOptions.IgnoreCase);
            res = Regex.Replace(res, @"\{\s*NIT\s*\}", (nit ?? "").Trim(), RegexOptions.IgnoreCase);
            res = Regex.Replace(res, @"\{\s*FACTURA\s*\}", cleanInv, RegexOptions.IgnoreCase);
            if (!res.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase)) res += ".pdf";
            return res;
        }

        private static string InterpolatePattern(string pattern, string invoice, string nit, string prefix)
        {
            string res = (pattern ?? "").Trim();
            if (string.IsNullOrEmpty(res)) return res;
            if (!string.IsNullOrWhiteSpace(invoice))
                res = Regex.Replace(res, @"\{\s*FACTURA\s*\}", invoice.Trim().ToUpperInvariant(), RegexOptions.IgnoreCase);
            res = Regex.Replace(res, @"\{\s*NIT\s*\}", (nit ?? "").Trim(), RegexOptions.IgnoreCase);
            if (!string.IsNullOrWhiteSpace(prefix))
                res = Regex.Replace(res, @"\{\s*PREFIJO\s*\}", prefix.Trim().ToUpperInvariant(), RegexOptions.IgnoreCase);
            return res;
        }

        private static int? GetPdxSuffixOrder(string fileName, string rawPattern, string invoice, string nit, string prefix)
        {
            string clean = StripInvisibleChars(fileName).Trim();
            if (!clean.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase)) return null;
            string interp = InterpolatePattern(rawPattern, invoice, nit, prefix);
            if (Regex.IsMatch(interp, @"\{\s*(?:FACTURA|NIT|PREFIJO)\s*\}", RegexOptions.IgnoreCase)) return null;

            string fileNoExt = NormalizeKey(clean.Substring(0, clean.Length - 4));
            string baseRaw = interp.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase)
                ? interp.Substring(0, interp.Length - 4)
                : interp;
            string baseKey = NormalizeKey(baseRaw);
            if (string.IsNullOrEmpty(baseKey)) return null;
            if (fileNoExt == baseKey) return -1;

            bool endsDigit = char.IsDigit(baseKey[baseKey.Length - 1]);
            string rxStr = endsDigit
                ? "^" + Regex.Escape(baseKey) + @"(?:[\s_-]+(\d+)|\s*\((\d+)\))$"
                : "^" + Regex.Escape(baseKey) + @"(?:[\s_-]*(\d+)|\s*\((\d+)\))$";
            Match m = Regex.Match(fileNoExt, rxStr, RegexOptions.IgnoreCase);
            if (!m.Success) return null;
            string numStr = m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value;
            int n;
            return int.TryParse(numStr, out n) ? (int?)n : null;
        }

        private static List<string> ResolvePdxOrdered(
            List<string> files,
            List<string> pdxList,
            IEnumerable<string> excluded,
            string invoice,
            string nit,
            string prefix)
        {
            var output = new List<string>();
            if (pdxList == null || pdxList.Count == 0) return output;

            var exSet = new HashSet<string>(
                excluded.Where(s => !string.IsNullOrWhiteSpace(s)).Select(s => s.Trim().ToUpperInvariant()),
                StringComparer.OrdinalIgnoreCase
            );
            var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            foreach (string entry in pdxList)
            {
                if (string.IsNullOrWhiteSpace(entry)) continue;
                var group = new List<KeyValuePair<string, int>>();
                foreach (string f in files)
                {
                    string up = f.Trim().ToUpperInvariant();
                    if (exSet.Contains(up) || used.Contains(up) ||
                        ((up.StartsWith("PDX_") || up.StartsWith("PDE_") || up.StartsWith("CRC_") || up.StartsWith("OPF_") || up.StartsWith("LDP_")) && up.EndsWith(".PDF")))
                    {
                        continue;
                    }
                    int? ord = GetPdxSuffixOrder(f, entry, invoice, nit, prefix);
                    if (ord.HasValue) group.Add(new KeyValuePair<string, int>(f, ord.Value));
                }
                group.Sort((a, b) =>
                {
                    int cmp = a.Value.CompareTo(b.Value);
                    return cmp != 0 ? cmp : NaturalStringComparer.Instance.Compare(a.Key, b.Key);
                });
                foreach (var g in group)
                {
                    used.Add(g.Key.Trim().ToUpperInvariant());
                    output.Add(g.Key);
                }
            }
            return output;
        }

        private static List<string>[] ResolveFourGroups(
            List<string> files,
            List<string> pdxList,
            List<string> pdeList,
            List<string> crcList,
            List<string> opfList,
            List<string> excludedBase,
            string invoice,
            string nit,
            string prefix)
        {
            var listas = new[] { pdxList, pdeList, crcList, opfList };
            var exBaseSet = new HashSet<string>(
                excludedBase.Where(s => !string.IsNullOrWhiteSpace(s)).Select(s => s.Trim().ToUpperInvariant()),
                StringComparer.OrdinalIgnoreCase
            );
            var exactosPorGrupo = new HashSet<string>[4];
            for (int i = 0; i < 4; i++)
            {
                var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                if (listas[i] != null)
                {
                    foreach (string f in files)
                    {
                        string up = f.Trim().ToUpperInvariant();
                        if (exBaseSet.Contains(up) ||
                            ((up.StartsWith("PDX_") || up.StartsWith("PDE_") || up.StartsWith("CRC_") || up.StartsWith("OPF_") || up.StartsWith("LDP_")) && up.EndsWith(".PDF")))
                        {
                            continue;
                        }
                        foreach (string entry in listas[i])
                        {
                            if (string.IsNullOrWhiteSpace(entry)) continue;
                            int? ord = GetPdxSuffixOrder(f, entry, invoice, nit, prefix);
                            if (ord.HasValue && ord.Value == -1)
                            {
                                set.Add(up);
                                break;
                            }
                        }
                    }
                }
                exactosPorGrupo[i] = set;
            }

            var yaTomados = new List<string>();
            var resultados = new List<string>[4];
            for (int i = 0; i < 4; i++)
            {
                var exGrupo = new List<string>(excludedBase);
                exGrupo.AddRange(yaTomados);
                for (int j = i + 1; j < 4; j++)
                {
                    foreach (string up in exactosPorGrupo[j])
                    {
                        if (!exactosPorGrupo[i].Contains(up))
                        {
                            exGrupo.Add(up);
                        }
                    }
                }
                var res = ResolvePdxOrdered(files, listas[i], exGrupo, invoice, nit, prefix);
                resultados[i] = res;
                yaTomados.AddRange(res);
            }
            return resultados;
        }

        private static string BuildXmlName(string modoXml, string nit, string invoice, int extraIdx)
        {
            string baseName = modoXml == "XML_NIT_FC"
                ? "XML_" + (nit ?? "").Trim() + "_" + invoice.Trim().ToUpperInvariant()
                : invoice.Trim().ToUpperInvariant();
            return extraIdx > 0 ? baseName + "_" + (extraIdx + 1) + ".xml" : baseName + ".xml";
        }

        private static List<KeyValuePair<string, string>> PlanXmlFolder(List<string> xmlFiles, string modoXml, string nit, string invoice)
        {
            var result = new List<KeyValuePair<string, string>>();
            var clean = xmlFiles.Where(x => x.Trim().EndsWith(".xml", StringComparison.OrdinalIgnoreCase)).ToList();
            if (clean.Count == 0) return result;
            string primaryUpper = BuildXmlName(modoXml, nit, invoice, 0).ToUpperInvariant();
            clean.Sort((a, b) =>
            {
                int aP = string.Equals(a.Trim(), primaryUpper, StringComparison.OrdinalIgnoreCase) ? 0 : 1;
                int bP = string.Equals(b.Trim(), primaryUpper, StringComparison.OrdinalIgnoreCase) ? 0 : 1;
                return aP != bP ? aP.CompareTo(bP) : NaturalStringComparer.Instance.Compare(a, b);
            });
            for (int i = 0; i < clean.Count; i++)
            {
                result.Add(new KeyValuePair<string, string>(clean[i], BuildXmlName(modoXml, nit, invoice, i)));
            }
            return result;
        }

        private static string FormatBytes(long bytes)
        {
            if (bytes <= 0) return "0 B";
            string[] units = { "B", "KB", "MB", "GB" };
            int idx = (int)Math.Floor(Math.Log(bytes) / Math.Log(1024));
            if (idx >= units.Length) idx = units.Length - 1;
            double val = bytes / Math.Pow(1024, idx);
            return val.ToString("0.0", CultureInfo.InvariantCulture) + " " + units[idx];
        }

        private static string FindExistingConsolidated(List<string> archivos, string pref, string targetName, string invoice, bool requireInvoice)
        {
            string exact = archivos.FirstOrDefault(n => string.Equals(n.Trim(), targetName.Trim(), StringComparison.OrdinalIgnoreCase));
            if (exact != null) return exact;
            Regex rxFac = new Regex("^" + Regex.Escape(pref) + "_.*" + Regex.Escape((invoice ?? "").Trim()) + @"\.pdf$", RegexOptions.IgnoreCase);
            string byFac = archivos.FirstOrDefault(n => rxFac.IsMatch(n.Trim()));
            if (byFac != null) return byFac;
            if (!requireInvoice)
            {
                Regex rxGen = new Regex("^" + Regex.Escape(pref) + @"_[^\\/]+\.pdf$", RegexOptions.IgnoreCase);
                return archivos.FirstOrDefault(n => rxGen.IsMatch(n.Trim()));
            }
            return null;
        }

        private static void ScanRecursive(
            string dirActual,
            string prefijo,
            string nit,
            string mascara,
            string fomagName,
            List<string> prefijosPermitidos,
            List<string> pdxList,
            List<string> pdeList,
            List<string> crcList,
            List<string> opfList,
            string modoXml,
            List<Dictionary<string, object>> resultados)
        {
            string[] filePaths, subDirPaths;
            try
            {
                filePaths = Directory.GetFiles(dirActual);
                subDirPaths = Directory.GetDirectories(dirActual);
            }
            catch { return; }

            var archivos = filePaths.Select(Path.GetFileName).OrderBy(x => x, NaturalStringComparer.Instance).ToList();
            var subdirs = subDirPaths.Select(Path.GetFileName).OrderBy(x => x, NaturalStringComparer.Instance).ToList();

            string nombreCarpeta = Path.GetFileName(dirActual.TrimEnd('\\', '/'));
            if (string.IsNullOrEmpty(nombreCarpeta)) nombreCarpeta = dirActual;
            string codigoCarpeta = ExtractFolderCode(nombreCarpeta);

            if (!string.IsNullOrEmpty(codigoCarpeta))
            {
                string nombreLdpObj = "LDP_" + (nit ?? "").Trim() + "_" + codigoCarpeta + ".pdf";
                bool tieneFomag = archivos.Any(n => string.Equals(n.Trim(), nombreLdpObj, StringComparison.OrdinalIgnoreCase));

                var allSupportPatterns = new List<string>();
                allSupportPatterns.AddRange(pdxList);
                allSupportPatterns.AddRange(pdeList);
                allSupportPatterns.AddRange(crcList);
                allSupportPatterns.AddRange(opfList);

                var reservados = new HashSet<string>(
                    ResolvePdxOrdered(archivos, allSupportPatterns, new[] { codigoCarpeta + ".PDF", nombreLdpObj, fomagName }, codigoCarpeta, nit, prefijo)
                        .Select(x => x.Trim().ToUpperInvariant()),
                    StringComparer.OrdinalIgnoreCase
                );

                string exactOrig = NormalizePdfNameCmp(codigoCarpeta + ".PDF");
                string archivoElegido = archivos.FirstOrDefault(n => NormalizePdfNameCmp(n) == exactOrig);

                if (archivoElegido == null)
                {
                    var ordenPrefijos = new List<string> { prefijo, "FVS", "FEV", "FEV_FC" };
                    foreach (string p in prefijosPermitidos)
                        if (!ordenPrefijos.Any(x => string.Equals(x, p, StringComparison.OrdinalIgnoreCase)))
                            ordenPrefijos.Add(p);

                    foreach (string p in ordenPrefijos)
                    {
                        string cand = NormalizePdfNameCmp(BuildInvoiceName(p, nit, codigoCarpeta, mascara));
                        bool esBase = string.Equals(p.Trim(), prefijo.Trim(), StringComparison.OrdinalIgnoreCase) ||
                                      string.Equals(p.Trim(), "FVS", StringComparison.OrdinalIgnoreCase) ||
                                      string.Equals(p.Trim(), "FEV", StringComparison.OrdinalIgnoreCase) ||
                                      string.Equals(p.Trim(), "FEV_FC", StringComparison.OrdinalIgnoreCase);
                        string found = archivos.FirstOrDefault(n =>
                            NormalizePdfNameCmp(n) == cand &&
                            (esBase || !reservados.Contains(n.Trim().ToUpperInvariant()))
                        );
                        if (found != null) { archivoElegido = found; break; }
                    }
                }

                string nuevoNombre = BuildInvoiceName(prefijo, nit, codigoCarpeta, mascara);
                string nombrePdxObj = "PDX_" + (nit ?? "").Trim() + "_" + codigoCarpeta + ".pdf";
                string nombrePdeObj = "PDE_" + (nit ?? "").Trim() + "_" + codigoCarpeta + ".pdf";
                string nombreCrcObj = "CRC_" + (nit ?? "").Trim() + "_" + codigoCarpeta + ".pdf";
                string nombreOpfObj = "OPF_" + (nit ?? "").Trim() + "_" + codigoCarpeta + ".pdf";

                string archPdxEx = FindExistingConsolidated(archivos, "PDX", nombrePdxObj, codigoCarpeta, false);
                string archPdeEx = FindExistingConsolidated(archivos, "PDE", nombrePdeObj, codigoCarpeta, false);
                string archCrcEx = FindExistingConsolidated(archivos, "CRC", nombreCrcObj, codigoCarpeta, false);
                string archOpfEx = FindExistingConsolidated(archivos, "OPF", nombreOpfObj, codigoCarpeta, false);

                bool tienePdxGen = archPdxEx != null;
                bool tienePdeGen = archPdeEx != null;
                bool tieneCrcGen = archCrcEx != null;
                bool tieneOpfGen = archOpfEx != null;

                var excluidosBase = new List<string> {
                    archivoElegido ?? "", nuevoNombre,
                    nombrePdxObj, nombrePdeObj, nombreCrcObj, nombreOpfObj,
                    archPdxEx ?? "", archPdeEx ?? "", archCrcEx ?? "", archOpfEx ?? "",
                    nombreLdpObj, fomagName
                };
                var gruposOrd = ResolveFourGroups(archivos, pdxList, pdeList, crcList, opfList, excluidosBase, codigoCarpeta, nit, prefijo);
                var pdxOrd = gruposOrd[0];
                var pdeOrd = gruposOrd[1];
                var crcOrd = gruposOrd[2];
                var opfOrd = gruposOrd[3];

                var xmlEnCarpeta = archivos.Where(n => n.Trim().EndsWith(".xml", StringComparison.OrdinalIgnoreCase)).ToList();
                var planXml = PlanXmlFolder(xmlEnCarpeta, modoXml, nit, codigoCarpeta);
                bool hasXml = planXml.Count > 0;
                bool xmlPend = planXml.Any(kv => kv.Key.Trim() != kv.Value.Trim());

                if (archivoElegido != null || xmlEnCarpeta.Count > 0 || pdxOrd.Count > 0 || pdeOrd.Count > 0 || crcOrd.Count > 0 || opfOrd.Count > 0 || tienePdxGen || tienePdeGen || tieneCrcGen || tieneOpfGen || tieneFomag)
                {
                    string rutaOrig = archivoElegido != null ? Path.Combine(dirActual, archivoElegido) : "";
                    string rutaNuevo = archivoElegido != null ? Path.Combine(dirActual, nuevoNombre) : "";
                    string rutaXmlOrig = hasXml ? Path.Combine(dirActual, planXml[0].Key) : "";
                    string rutaXmlNuevo = hasXml ? Path.Combine(dirActual, planXml[0].Value) : "";
                    string tamLegible = archivoElegido != null && File.Exists(rutaOrig)
                        ? FormatBytes(new FileInfo(rutaOrig).Length)
                        : (hasXml && File.Exists(rutaXmlOrig) ? FormatBytes(new FileInfo(rutaXmlOrig).Length) : "SOPORTES");
                    bool facPend = archivoElegido != null && !string.Equals(archivoElegido.Trim(), nuevoNombre.Trim(), StringComparison.OrdinalIgnoreCase);

                    resultados.Add(new Dictionary<string, object> {
                        { "id", "node-" + dirActual + "-" + codigoCarpeta },
                        { "codigoFactura", codigoCarpeta },
                        { "nombreCarpeta", nombreCarpeta },
                        { "rutaCarpeta", dirActual },
                        { "archivosEnCarpeta", archivos },
                        { "archivoPdfOriginal", archivoElegido ?? "" },
                        { "rutaPdfOriginal", rutaOrig },
                        { "nuevoNombrePdf", archivoElegido != null ? nuevoNombre : (hasXml ? planXml[0].Value : (pdxOrd.Count > 0 ? nombrePdxObj : (pdeOrd.Count > 0 ? nombrePdeObj : (crcOrd.Count > 0 ? nombreCrcObj : nombreOpfObj)))) },
                        { "rutaPdfNuevo", rutaNuevo },
                        { "archivosXmlEnCarpeta", xmlEnCarpeta },
                        { "archivoXmlOriginal", hasXml ? planXml[0].Key : "" },
                        { "rutaXmlOriginal", rutaXmlOrig },
                        { "nuevoNombreXml", hasXml ? planXml[0].Value : "" },
                        { "rutaXmlNuevo", rutaXmlNuevo },
                        { "xmlRenombrado", false },
                        { "tieneFomag", tieneFomag },
                        { "fomagCopiado", false },
                        { "nombreLdpObjetivo", nombreLdpObj },
                        { "archivosPdxOrdenados", pdxOrd },
                        { "nombrePdxObjetivo", nombrePdxObj },
                        { "tienePdxGenerado", tienePdxGen },
                        { "archivoPdxExistente", archPdxEx ?? "" },
                        { "pdxUnido", false },
                        { "archivosPdeOrdenados", pdeOrd },
                        { "nombrePdeObjetivo", nombrePdeObj },
                        { "tienePdeGenerado", tienePdeGen },
                        { "archivoPdeExistente", archPdeEx ?? "" },
                        { "pdeUnido", false },
                        { "archivosCrcOrdenados", crcOrd },
                        { "nombreCrcObjetivo", nombreCrcObj },
                        { "tieneCrcGenerado", tieneCrcGen },
                        { "archivoCrcExistente", archCrcEx ?? "" },
                        { "crcUnido", false },
                        { "archivosOpfOrdenados", opfOrd },
                        { "nombreOpfObjetivo", nombreOpfObj },
                        { "tieneOpfGenerado", tieneOpfGen },
                        { "archivoOpfExistente", archOpfEx ?? "" },
                        { "opfUnido", false },
                        { "estado", (facPend || xmlPend) ? "PENDIENTE" : "OMITIDO" },
                        { "tamanoLegible", tamLegible }
                    });
                }
            }
            else
            {
                var pdxFac = pdxList.Where(x => Regex.IsMatch(x ?? "", @"\{\s*FACTURA\s*\}", RegexOptions.IgnoreCase)).ToList();
                var pdeFac = pdeList.Where(x => Regex.IsMatch(x ?? "", @"\{\s*FACTURA\s*\}", RegexOptions.IgnoreCase)).ToList();
                var crcFac = crcList.Where(x => Regex.IsMatch(x ?? "", @"\{\s*FACTURA\s*\}", RegexOptions.IgnoreCase)).ToList();
                var opfFac = opfList.Where(x => Regex.IsMatch(x ?? "", @"\{\s*FACTURA\s*\}", RegexOptions.IgnoreCase)).ToList();

                var xmlByCode = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
                foreach (string n in archivos)
                {
                    if (!n.Trim().EndsWith(".xml", StringComparison.OrdinalIgnoreCase)) continue;
                    string sinExt = n.Trim().Substring(0, n.Trim().Length - 4);
                    string cod = RxExactFolder.IsMatch(sinExt) ? sinExt.ToUpperInvariant() : null;
                    if (cod == null)
                    {
                        Match mx = RxXmlCode.Match(sinExt);
                        if (mx.Success) cod = mx.Groups[1].Value.ToUpperInvariant();
                    }
                    if (cod != null)
                    {
                        List<string> l;
                        if (!xmlByCode.TryGetValue(cod, out l)) { l = new List<string>(); xmlByCode[cod] = l; }
                        l.Add(n);
                    }
                }

                foreach (string nombreArch in archivos)
                {
                    Match m = RxExactPdf.Match(NormalizePdfNameCmp(nombreArch));
                    if (!m.Success) continue;
                    string codigoExacto = m.Groups[1].Value.ToUpperInvariant();
                    string rutaOrig = Path.Combine(dirActual, nombreArch);
                    string nuevoNombre = BuildInvoiceName(prefijo, nit, codigoExacto, mascara);
                    string rutaNuevo = Path.Combine(dirActual, nuevoNombre);
                    bool yaRen = string.Equals(nombreArch.Trim(), nuevoNombre.Trim(), StringComparison.OrdinalIgnoreCase);

                    List<string> xmlAsoc;
                    if (!xmlByCode.TryGetValue(codigoExacto, out xmlAsoc)) xmlAsoc = new List<string>();
                    else xmlByCode.Remove(codigoExacto);

                    var planXml = PlanXmlFolder(xmlAsoc, modoXml, nit, codigoExacto);
                    bool hasXml = planXml.Count > 0;
                    bool xmlPend = planXml.Any(kv => kv.Key.Trim() != kv.Value.Trim());

                    string nombrePdxObj = "PDX_" + (nit ?? "").Trim() + "_" + codigoExacto + ".pdf";
                    string nombrePdeObj = "PDE_" + (nit ?? "").Trim() + "_" + codigoExacto + ".pdf";
                    string nombreCrcObj = "CRC_" + (nit ?? "").Trim() + "_" + codigoExacto + ".pdf";
                    string nombreOpfObj = "OPF_" + (nit ?? "").Trim() + "_" + codigoExacto + ".pdf";
                    string nombreLdpFac = "LDP_" + (nit ?? "").Trim() + "_" + codigoExacto + ".pdf";
                    bool tieneFomagFac = archivos.Any(n => string.Equals(n.Trim(), nombreLdpFac, StringComparison.OrdinalIgnoreCase));

                    string archPdxEx = FindExistingConsolidated(archivos, "PDX", nombrePdxObj, codigoExacto, true);
                    string archPdeEx = FindExistingConsolidated(archivos, "PDE", nombrePdeObj, codigoExacto, true);
                    string archCrcEx = FindExistingConsolidated(archivos, "CRC", nombreCrcObj, codigoExacto, true);
                    string archOpfEx = FindExistingConsolidated(archivos, "OPF", nombreOpfObj, codigoExacto, true);

                    var exPlano = new List<string> {
                        nombreArch, nuevoNombre,
                        nombrePdxObj, nombrePdeObj, nombreCrcObj, nombreOpfObj,
                        archPdxEx ?? "", archPdeEx ?? "", archCrcEx ?? "", archOpfEx ?? "",
                        nombreLdpFac, fomagName
                    };
                    var gruposPlano = ResolveFourGroups(archivos, pdxFac, pdeFac, crcFac, opfFac, exPlano, codigoExacto, nit, prefijo);
                    var pdxOrd = gruposPlano[0];
                    var pdeOrd = gruposPlano[1];
                    var crcOrd = gruposPlano[2];
                    var opfOrd = gruposPlano[3];

                    resultados.Add(new Dictionary<string, object> {
                        { "id", "node-" + dirActual + "-" + nombreArch },
                        { "codigoFactura", codigoExacto },
                        { "nombreCarpeta", nombreCarpeta },
                        { "rutaCarpeta", dirActual },
                        { "archivosEnCarpeta", archivos },
                        { "archivoPdfOriginal", nombreArch },
                        { "rutaPdfOriginal", rutaOrig },
                        { "nuevoNombrePdf", nuevoNombre },
                        { "rutaPdfNuevo", rutaNuevo },
                        { "archivosXmlEnCarpeta", xmlAsoc },
                        { "archivoXmlOriginal", hasXml ? planXml[0].Key : "" },
                        { "rutaXmlOriginal", hasXml ? Path.Combine(dirActual, planXml[0].Key) : "" },
                        { "nuevoNombreXml", hasXml ? planXml[0].Value : "" },
                        { "rutaXmlNuevo", hasXml ? Path.Combine(dirActual, planXml[0].Value) : "" },
                        { "xmlRenombrado", false },
                        { "tieneFomag", tieneFomagFac },
                        { "fomagCopiado", false },
                        { "nombreLdpObjetivo", nombreLdpFac },
                        { "archivosPdxOrdenados", pdxOrd },
                        { "nombrePdxObjetivo", nombrePdxObj },
                        { "tienePdxGenerado", archPdxEx != null },
                        { "archivoPdxExistente", archPdxEx ?? "" },
                        { "pdxUnido", false },
                        { "archivosPdeOrdenados", pdeOrd },
                        { "nombrePdeObjetivo", nombrePdeObj },
                        { "tienePdeGenerado", archPdeEx != null },
                        { "archivoPdeExistente", archPdeEx ?? "" },
                        { "pdeUnido", false },
                        { "archivosCrcOrdenados", crcOrd },
                        { "nombreCrcObjetivo", nombreCrcObj },
                        { "tieneCrcGenerado", archCrcEx != null },
                        { "archivoCrcExistente", archCrcEx ?? "" },
                        { "crcUnido", false },
                        { "archivosOpfOrdenados", opfOrd },
                        { "nombreOpfObjetivo", nombreOpfObj },
                        { "tieneOpfGenerado", archOpfEx != null },
                        { "archivoOpfExistente", archOpfEx ?? "" },
                        { "opfUnido", false },
                        { "estado", (!yaRen || xmlPend) ? "PENDIENTE" : "OMITIDO" },
                        { "tamanoLegible", File.Exists(rutaOrig) ? FormatBytes(new FileInfo(rutaOrig).Length) : "0 B" }
                    });
                }

                foreach (var kv in xmlByCode)
                {
                    var planXml = PlanXmlFolder(kv.Value, modoXml, nit, kv.Key);
                    if (planXml.Count == 0) continue;
                    bool xmlPend = planXml.Any(p => p.Key.Trim() != p.Value.Trim());
                    string nombreLdpXml = "LDP_" + (nit ?? "").Trim() + "_" + kv.Key + ".pdf";
                    bool tieneFomagXml = archivos.Any(n => string.Equals(n.Trim(), nombreLdpXml, StringComparison.OrdinalIgnoreCase));
                    string rOrig = Path.Combine(dirActual, planXml[0].Key);
                    resultados.Add(new Dictionary<string, object> {
                        { "id", "node-" + dirActual + "-xml-" + kv.Key },
                        { "codigoFactura", kv.Key },
                        { "nombreCarpeta", nombreCarpeta },
                        { "rutaCarpeta", dirActual },
                        { "archivosEnCarpeta", archivos },
                        { "archivoPdfOriginal", "" },
                        { "rutaPdfOriginal", "" },
                        { "nuevoNombrePdf", planXml[0].Value },
                        { "rutaPdfNuevo", "" },
                        { "archivosXmlEnCarpeta", kv.Value },
                        { "archivoXmlOriginal", planXml[0].Key },
                        { "rutaXmlOriginal", rOrig },
                        { "nuevoNombreXml", planXml[0].Value },
                        { "rutaXmlNuevo", Path.Combine(dirActual, planXml[0].Value) },
                        { "xmlRenombrado", false },
                        { "tieneFomag", tieneFomagXml },
                        { "fomagCopiado", false },
                        { "nombreLdpObjetivo", nombreLdpXml },
                        { "archivosPdxOrdenados", new List<string>() },
                        { "nombrePdxObjetivo", "PDX_" + (nit ?? "").Trim() + "_" + kv.Key + ".pdf" },
                        { "tienePdxGenerado", false },
                        { "pdxUnido", false },
                        { "archivosPdeOrdenados", new List<string>() },
                        { "nombrePdeObjetivo", "PDE_" + (nit ?? "").Trim() + "_" + kv.Key + ".pdf" },
                        { "tienePdeGenerado", false },
                        { "pdeUnido", false },
                        { "archivosCrcOrdenados", new List<string>() },
                        { "nombreCrcObjetivo", "CRC_" + (nit ?? "").Trim() + "_" + kv.Key + ".pdf" },
                        { "tieneCrcGenerado", false },
                        { "crcUnido", false },
                        { "archivosOpfOrdenados", new List<string>() },
                        { "nombreOpfObjetivo", "OPF_" + (nit ?? "").Trim() + "_" + kv.Key + ".pdf" },
                        { "tieneOpfGenerado", false },
                        { "opfUnido", false },
                        { "estado", xmlPend ? "PENDIENTE" : "OMITIDO" },
                        { "tamanoLegible", File.Exists(rOrig) ? FormatBytes(new FileInfo(rOrig).Length) : "XML" }
                    });
                }
            }

            foreach (string sub in subdirs)
            {
                ScanRecursive(Path.Combine(dirActual, sub), prefijo, nit, mascara, fomagName, prefijosPermitidos, pdxList, pdeList, crcList, opfList, modoXml, resultados);
            }
        }

        // ==================== MOTOR NATIVO DE IMPRESIÓN GDI+ ====================

        private sealed class PrintColInfo
        {
            public string NombreCarpeta;
            public List<string> Facturas;
            public int TotalReal;
        }

        private sealed class LogicalPageSpec
        {
            public List<PrintColInfo> Cols;
            public int RowStart;
            public int RowCount;
            public bool ShowTotals;
        }

        private static int PrintInvoiceRelation(Dictionary<string, object> body)
        {
            string printerName = GetStr(body, "printerName").Trim();
            if (string.IsNullOrEmpty(printerName)) throw new InvalidOperationException("Seleccione una impresora.");

            string paperType = GetStr(body, "paperType", "CARTA").Trim().ToUpperInvariant();
            string orientPref = GetStr(body, "orientation", "AUTO").Trim().ToUpperInvariant();
            bool useDuplex = GetBool(body, "duplex", false);
            int copies = Math.Min(50, Math.Max(1, Convert.ToInt32(body.ContainsKey("copies") ? body["copies"] : 1)));
            int maxSheetsPerCopy = body.ContainsKey("maxSheetsPerCopy") ? Convert.ToInt32(body["maxSheetsPerCopy"]) : 0;
            string mainFolderName = GetStr(body, "mainFolderName", "CARPETA PRINCIPAL");
            string destinationPath = GetStr(body, "destinationPath", "");
            string nit = GetStr(body, "nit", "");
            string generatedAt = DateTime.Now.ToString("dd/MM/yyyy HH:mm");

            string paperLabel = "Carta";
            PaperKind paperKind = PaperKind.Letter;
            int paperW100 = 850, paperH100 = 1100;
            int rowsPortrait = 38, rowsLandscape = 26;
            int maxColsPortrait = 4, maxColsLandscape = 8;
            int marginVal = 36;
            float scaleFactor = 1.0f;

            switch (paperType)
            {
                case "OFICIO":
                    paperLabel = "Oficio"; paperKind = PaperKind.Folio;
                    paperW100 = 850; paperH100 = 1300; rowsPortrait = 48; rowsLandscape = 26; break;
                case "LEGAL":
                    paperLabel = "Legal"; paperKind = PaperKind.Legal;
                    paperW100 = 850; paperH100 = 1400; rowsPortrait = 52; rowsLandscape = 26; break;
                case "A4":
                    paperLabel = "A4"; paperKind = PaperKind.A4;
                    paperW100 = 827; paperH100 = 1169; rowsPortrait = 41; rowsLandscape = 25;
                    marginVal = 35; scaleFactor = 0.98f; break;
                case "MEDIA_CARTA":
                    paperLabel = "Media Carta"; paperKind = PaperKind.Statement;
                    paperW100 = 550; paperH100 = 850; rowsPortrait = 25; rowsLandscape = 16;
                    maxColsPortrait = 3; maxColsLandscape = 5; marginVal = 26; scaleFactor = 0.84f; break;
                case "TABLOIDE":
                    paperLabel = "Tabloide"; paperKind = PaperKind.Tabloid;
                    paperW100 = 1100; paperH100 = 1700; rowsPortrait = 66; rowsLandscape = 38;
                    maxColsPortrait = 6; maxColsLandscape = 11; marginVal = 40; scaleFactor = 1.08f; break;
            }

            var rawCols = new List<PrintColInfo>();
            int totalInvoices = 0;
            if (body.ContainsKey("columns") && body["columns"] is IEnumerable)
            {
                foreach (object colObj in (IEnumerable)body["columns"])
                {
                    var cd = colObj as Dictionary<string, object>;
                    if (cd == null) continue;
                    var facs = GetStrList(cd, "facturas");
                    totalInvoices += facs.Count;
                    rawCols.Add(new PrintColInfo {
                        NombreCarpeta = GetStr(cd, "nombreCarpeta", "Carpeta"),
                        Facturas = facs,
                        TotalReal = facs.Count
                    });
                }
            }

            var displayCols = new List<PrintColInfo>();
            if (rawCols.Count == 1 && rawCols[0].Facturas.Count > rowsPortrait)
            {
                var allInv = rawCols[0].Facturas;
                string baseName = rawCols[0].NombreCarpeta;
                int numSub = Math.Min(maxColsPortrait, (int)Math.Ceiling(allInv.Count / (double)rowsPortrait));
                int perSub = (int)Math.Ceiling(allInv.Count / (double)numSub);
                for (int s = 0; s < numSub; s++)
                {
                    int start = s * perSub;
                    if (start >= allInv.Count) break;
                    int take = Math.Min(perSub, allInv.Count - start);
                    var slice = allInv.GetRange(start, take);
                    displayCols.Add(new PrintColInfo {
                        NombreCarpeta = numSub > 1 ? baseName + " (" + (s + 1) + "/" + numSub + ")" : baseName,
                        Facturas = slice,
                        TotalReal = slice.Count
                    });
                }
            }
            else
            {
                displayCols.AddRange(rawCols);
            }

            if (displayCols.Count == 0) throw new InvalidOperationException("No hay facturas para imprimir en la relación.");

            bool useLandscape = orientPref == "HORIZONTAL" ? true : (orientPref == "VERTICAL" ? false : (displayCols.Count > maxColsPortrait));
            int maxColsGroup = useLandscape ? maxColsLandscape : maxColsPortrait;
            int rowsPerPage = useLandscape ? rowsLandscape : rowsPortrait;

            var logicalPages = new List<LogicalPageSpec>();
            for (int i = 0; i < displayCols.Count; i += maxColsGroup)
            {
                int count = Math.Min(maxColsGroup, displayCols.Count - i);
                var grp = displayCols.GetRange(i, count);
                int maxRowsGrp = Math.Max(1, grp.Max(c => c.Facturas.Count));
                int vPages = (int)Math.Ceiling(maxRowsGrp / (double)rowsPerPage);
                for (int vp = 0; vp < vPages; vp++)
                {
                    logicalPages.Add(new LogicalPageSpec {
                        Cols = grp,
                        RowStart = vp * rowsPerPage,
                        RowCount = rowsPerPage,
                        ShowTotals = (vp == vPages - 1)
                    });
                }
            }

            if (maxSheetsPerCopy > 0 && logicalPages.Count > maxSheetsPerCopy)
            {
                logicalPages = logicalPages.GetRange(0, maxSheetsPerCopy);
            }

            int totalLogical = logicalPages.Count;

            for (int cp = 1; cp <= copies; cp++)
            {
                int copyNum = cp;
                using (var doc = new PrintDocument())
                {
                    doc.DocumentName = "Relacion_Facturas_" + mainFolderName;
                    doc.PrintController = new StandardPrintController();
                    doc.PrinterSettings.PrinterName = printerName;
                    doc.PrinterSettings.Copies = 1;

                    if (!doc.PrinterSettings.IsValid)
                        throw new InvalidOperationException("La impresora '" + printerName + "' no está disponible.");

                    if (doc.PrinterSettings.CanDuplex)
                    {
                        doc.PrinterSettings.Duplex = useDuplex
                            ? (useLandscape ? Duplex.Horizontal : Duplex.Vertical)
                            : Duplex.Simplex;
                    }

                    PaperSize chosenPaper = null;
                    foreach (PaperSize ps in doc.PrinterSettings.PaperSizes)
                    {
                        if (ps.Kind == paperKind) { chosenPaper = ps; break; }
                    }
                    if (chosenPaper == null)
                    {
                        foreach (PaperSize ps in doc.PrinterSettings.PaperSizes)
                        {
                            if (Math.Abs(ps.Width - paperW100) <= 18 && Math.Abs(ps.Height - paperH100) <= 25)
                            {
                                chosenPaper = ps; break;
                            }
                        }
                    }
                    if (chosenPaper == null) chosenPaper = new PaperSize(paperLabel, paperW100, paperH100);

                    doc.DefaultPageSettings.PaperSize = chosenPaper;
                    doc.DefaultPageSettings.Landscape = useLandscape;
                    doc.DefaultPageSettings.Margins = new Margins(marginVal, marginVal, marginVal, marginVal);

                    int pageIdx = 0;
                    doc.PrintPage += (sender, e) =>
                    {
                        Graphics g = e.Graphics;
                        g.SmoothingMode = SmoothingMode.AntiAlias;
                        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;

                        LogicalPageSpec spec = logicalPages[pageIdx];
                        var cols = spec.Cols;

                        Rectangle pageB = e.PageBounds;
                        Rectangle bounds = (pageB.Width > 0 && pageB.Height > 0)
                            ? new Rectangle(marginVal, marginVal, pageB.Width - 2 * marginVal, pageB.Height - 2 * marginVal)
                            : e.MarginBounds;

                        float x0 = bounds.Left;
                        float y = bounds.Top;
                        float w = bounds.Width;
                        float bottomLimit = bounds.Bottom;

                        float colWUnit = w / Math.Max(1, cols.Count);
                        float density = colWUnit < 125f ? 0.85f : (colWUnit < 160f ? 0.92f : 1.0f);
                        float finalScale = scaleFactor * density;

                        using (var brushForestDark = new SolidBrush(Color.FromArgb(22, 58, 44)))
                        using (var brushForestHeader = new SolidBrush(Color.FromArgb(31, 81, 61)))
                        using (var brushMetaBg = new SolidBrush(Color.FromArgb(235, 243, 239)))
                        using (var brushZebra = new SolidBrush(Color.FromArgb(246, 250, 248)))
                        using (var brushTotalBg = new SolidBrush(Color.FromArgb(220, 236, 228)))
                        using (var brushInk = new SolidBrush(Color.FromArgb(15, 23, 42)))
                        using (var brushMuted = new SolidBrush(Color.FromArgb(71, 85, 105)))
                        using (var penBorder = new Pen(Color.FromArgb(203, 213, 225), 0.8f))
                        using (var penStrong = new Pen(Color.FromArgb(22, 58, 44), 1.2f))
                        using (var penSign = new Pen(Color.FromArgb(30, 41, 59), 1.0f))
                        using (var fontTitle = new Font("Segoe UI", 11.2f * scaleFactor, FontStyle.Bold))
                        using (var fontMeta = new Font("Segoe UI", 8.0f * scaleFactor, FontStyle.Regular))
                        using (var fontColHeader = new Font("Segoe UI", Math.Max(7.0f, 9.0f * finalScale), FontStyle.Bold))
                        using (var fontCell = new Font("Consolas", Math.Max(7.2f, 9.0f * finalScale), FontStyle.Regular))
                        using (var fontTotal = new Font("Segoe UI", Math.Max(7.2f, 8.5f * finalScale), FontStyle.Bold))
                        using (var fontSign = new Font("Segoe UI", Math.Max(7.5f, 8.5f * scaleFactor), FontStyle.Bold))
                        using (var fontFooter = new Font("Segoe UI", 7.5f * scaleFactor, FontStyle.Regular))
                        using (var sfLeft = new StringFormat { Alignment = StringAlignment.Near, LineAlignment = StringAlignment.Center, Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap })
                        using (var sfCenter = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center, Trimming = StringTrimming.EllipsisCharacter })
                        using (var sfRight = new StringFormat { Alignment = StringAlignment.Far, LineAlignment = StringAlignment.Center })
                        {
                            float bannerH = 28f * scaleFactor;
                            g.FillRectangle(brushForestDark, new RectangleF(x0, y, w, bannerH));
                            g.DrawString("RELACIÓN DE FACTURAS — " + mainFolderName.ToUpperInvariant(), fontTitle, Brushes.White, new RectangleF(x0 + 8, y, w - 16, bannerH), sfLeft);
                            y += bannerH;

                            float metaH = 19f * scaleFactor;
                            g.FillRectangle(brushMetaBg, new RectangleF(x0, y, w, metaH));
                            g.DrawRectangle(penBorder, x0, y, w, metaH);
                            string destInfo = !string.IsNullOrEmpty(destinationPath) ? "  ·  Enviado a: " + destinationPath : "";
                            string metaStr = "NIT: " + nit + "  ·  Total facturas: " + totalInvoices + "  ·  Fecha: " + generatedAt + destInfo;
                            g.DrawString(metaStr, fontMeta, brushInk, new RectangleF(x0 + 8, y, w - 16, metaH), sfLeft);
                            y += metaH + 6f * scaleFactor;

                            int colCount = cols.Count;
                            float colW = w / colCount;
                            float headerH = 26f * scaleFactor;

                            for (int c = 0; c < colCount; c++)
                            {
                                float cx = x0 + c * colW;
                                g.FillRectangle(brushForestHeader, new RectangleF(cx, y, colW, headerH));
                                g.DrawRectangle(penBorder, cx, y, colW, headerH);
                                g.DrawString(cols[c].NombreCarpeta, fontColHeader, Brushes.White, new RectangleF(cx + 3, y + 2, colW - 6, headerH - 4), sfCenter);
                            }
                            y += headerH;

                            float totBarH = 21f * scaleFactor;
                            float sigAreaH = 62f * scaleFactor;
                            float footBarH = 18f * scaleFactor;
                            float footerReserve = (spec.ShowTotals ? (totBarH + 8f * scaleFactor) : (6f * scaleFactor)) + sigAreaH + footBarH;
                            float availH = bottomLimit - y - footerReserve;

                            int maxRowsPage = 1;
                            for (int c = 0; c < colCount; c++)
                            {
                                int vis = Math.Min(spec.RowCount, Math.Max(0, cols[c].Facturas.Count - spec.RowStart));
                                if (vis > maxRowsPage) maxRowsPage = vis;
                            }

                            float rowH = Math.Min(20f * scaleFactor, Math.Max(12.5f * scaleFactor, availH / maxRowsPage));

                            for (int r = 0; r < maxRowsPage; r++)
                            {
                                float ry = y + r * rowH;
                                Brush bg = (r % 2 == 0) ? Brushes.White : brushZebra;
                                int globalRow = spec.RowStart + r;

                                for (int c = 0; c < colCount; c++)
                                {
                                    float cx = x0 + c * colW;
                                    var rCell = new RectangleF(cx, ry, colW, rowH);
                                    g.FillRectangle(bg, rCell);
                                    g.DrawRectangle(penBorder, cx, ry, colW, rowH);
                                    if (globalRow < cols[c].Facturas.Count)
                                    {
                                        g.DrawString(cols[c].Facturas[globalRow], fontCell, brushInk, rCell, sfCenter);
                                    }
                                }
                            }
                            y += maxRowsPage * rowH;

                            if (spec.ShowTotals)
                            {
                                for (int c = 0; c < colCount; c++)
                                {
                                    float cx = x0 + c * colW;
                                    var rTot = new RectangleF(cx, y, colW, totBarH);
                                    g.FillRectangle(brushTotalBg, rTot);
                                    g.DrawRectangle(penStrong, cx, y, colW, totBarH);
                                    int cantCol = cols[c].TotalReal;
                                    string lbl = cantCol == 1 ? "Total: 1 factura" : "Total: " + cantCol + " facturas";
                                    g.DrawString(lbl, fontTotal, brushForestDark, rTot, sfCenter);
                                }
                            }

                            float footerY = bottomLimit - footBarH;

                            // Espacios inferiores de firma: Radicador (izquierda) y Empaquetador (derecha)
                            float sigLineW = Math.Min(230f * scaleFactor, w * 0.36f);
                            float sigLeftX = x0 + (w * 0.5f - sigLineW) * 0.5f;
                            float sigRightX = x0 + w * 0.5f + (w * 0.5f - sigLineW) * 0.5f;
                            float sigLineY = footerY - (22f * scaleFactor);
                            float sigLblH = 16f * scaleFactor;

                            g.DrawLine(penSign, sigLeftX, sigLineY, sigLeftX + sigLineW, sigLineY);
                            g.DrawString(
                                "FIRMA DEL RADICADOR",
                                fontSign,
                                brushInk,
                                new RectangleF(sigLeftX - 10f, sigLineY + (3f * scaleFactor), sigLineW + 20f, sigLblH),
                                sfCenter
                            );

                            g.DrawLine(penSign, sigRightX, sigLineY, sigRightX + sigLineW, sigLineY);
                            g.DrawString(
                                "FIRMA DEL EMPAQUETADOR",
                                fontSign,
                                brushInk,
                                new RectangleF(sigRightX - 10f, sigLineY + (3f * scaleFactor), sigLineW + 20f, sigLblH),
                                sfCenter
                            );

                            string copyTxt = copies > 1 ? " · Copia " + copyNum + "/" + copies : "";
                            string orientLbl = useLandscape ? "Horizontal" : "Vertical";
                            g.DrawString("Facturación Clínica CEC · Hoja " + paperLabel + " (" + orientLbl + ")", fontFooter, brushMuted, new RectangleF(x0, footerY, w * 0.65f, footBarH), sfLeft);
                            g.DrawString("Página " + (pageIdx + 1) + " de " + totalLogical + copyTxt, fontFooter, brushMuted, new RectangleF(x0 + w * 0.65f, footerY, w * 0.35f, footBarH), sfRight);
                        }

                        pageIdx++;
                        e.HasMorePages = (pageIdx < totalLogical);
                    };

                    doc.Print();
                }
            }

            int sheetsPerCopyPhysical = useDuplex ? (int)Math.Ceiling(totalLogical / 2.0) : totalLogical;
            return sheetsPerCopyPhysical * copies;
        }

        private static int CompareSemVer(string vA, string vB)
        {
            string cleanA = Regex.Replace((vA ?? "").Trim(), @"^[vV]", "").Split('-')[0];
            string cleanB = Regex.Replace((vB ?? "").Trim(), @"^[vV]", "").Split('-')[0];
            string[] partsA = cleanA.Split('.');
            string[] partsB = cleanB.Split('.');
            int len = Math.Max(partsA.Length, partsB.Length);
            for (int i = 0; i < len; i++)
            {
                int nA = 0, nB = 0;
                if (i < partsA.Length) int.TryParse(partsA[i], out nA);
                if (i < partsB.Length) int.TryParse(partsB[i], out nB);
                if (nA != nB) return nA > nB ? 1 : -1;
            }
            return 0;
        }

        private static string ComputeSha256Hex(string filePath)
        {
            using (var sha = SHA256.Create())
            using (var fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                byte[] hash = sha.ComputeHash(fs);
                var sb = new StringBuilder(hash.Length * 2);
                for (int i = 0; i < hash.Length; i++) sb.Append(hash[i].ToString("x2"));
                return sb.ToString();
            }
        }

        private static string HttpGetTextFromGithub(string url, int timeoutMs = 12000)
        {
            var req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = "GET";
            req.UserAgent = "Renombramiento-Clinico-CEC/" + Program.AppVersion;
            req.Accept = "application/vnd.github+json";
            req.Timeout = timeoutMs;
            req.ReadWriteTimeout = timeoutMs;
            req.AllowAutoRedirect = true;
            req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;

            using (var resp = (HttpWebResponse)req.GetResponse())
            using (var sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                return sr.ReadToEnd();
            }
        }

        private void HandleCheckUpdate(NetworkStream ns)
        {
            bool wasJustUpdated = Program.JustUpdated;
            Program.JustUpdated = false;
            string repoUrl = "https://github.com/" + Program.GithubRepoSlug;
            string apiUrl = "https://api.github.com/repos/" + Program.GithubRepoSlug + "/releases/latest";

            try
            {
                string rawJson = HttpGetTextFromGithub(apiUrl, 12000);
                var rel = CreateJson().DeserializeObject(rawJson) as Dictionary<string, object>;
                if (rel == null)
                {
                    WriteJson(ns, 200, new Dictionary<string, object> {
                        { "ok", true },
                        { "isExe", true },
                        { "justUpdated", wasJustUpdated },
                        { "currentVersion", Program.AppVersion },
                        { "latestVersion", Program.AppVersion },
                        { "updateAvailable", false },
                        { "repoUrl", repoUrl }
                    });
                    return;
                }

                string tagName = GetStr(rel, "tag_name");
                string latestVersion = Regex.Replace(tagName.Trim(), @"^[vV]", "");
                if (string.IsNullOrEmpty(latestVersion)) latestVersion = Program.AppVersion;

                string releaseName = GetStr(rel, "name", "Versión " + latestVersion);
                string releaseNotes = GetStr(rel, "body", "");
                string publishedAt = GetStr(rel, "published_at", "");
                string releaseHtmlUrl = GetStr(rel, "html_url", repoUrl + "/releases");

                string exeDownloadUrl = "";
                string exeAssetName = "";
                long exeAssetSize = 0;
                string manifestDownloadUrl = "";

                object assetsObj;
                if (rel.TryGetValue("assets", out assetsObj) && assetsObj is IEnumerable && !(assetsObj is string))
                {
                    foreach (object aObj in (IEnumerable)assetsObj)
                    {
                        var asset = aObj as Dictionary<string, object>;
                        if (asset == null) continue;
                        string aName = GetStr(asset, "name");
                        string aUrl = GetStr(asset, "browser_download_url");
                        long aSize = 0;
                        object szObj;
                        if (asset.TryGetValue("size", out szObj) && szObj != null) long.TryParse(Convert.ToString(szObj), out aSize);

                        if (string.Equals(aName, "version.json", StringComparison.OrdinalIgnoreCase))
                        {
                            manifestDownloadUrl = aUrl;
                        }
                        else if (aName.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                        {
                            if (string.IsNullOrEmpty(exeDownloadUrl) ||
                                string.Equals(aName, "Renombramiento-Clinico-CEC.exe", StringComparison.OrdinalIgnoreCase))
                            {
                                exeDownloadUrl = aUrl;
                                exeAssetName = aName;
                                exeAssetSize = aSize;
                            }
                        }
                    }
                }

                string expectedSha256 = "";
                if (!string.IsNullOrEmpty(manifestDownloadUrl))
                {
                    try
                    {
                        string manifestTxt = HttpGetTextFromGithub(manifestDownloadUrl, 8000);
                        var manifest = CreateJson().DeserializeObject(manifestTxt) as Dictionary<string, object>;
                        if (manifest != null)
                        {
                            expectedSha256 = GetStr(manifest, "sha256").Trim();
                            if (string.IsNullOrWhiteSpace(releaseNotes))
                            {
                                releaseNotes = GetStr(manifest, "notas");
                            }
                        }
                    }
                    catch { }
                }

                bool updateAvailable =
                    CompareSemVer(latestVersion, Program.AppVersion) > 0 &&
                    !string.IsNullOrEmpty(exeDownloadUrl);

                WriteJson(ns, 200, new Dictionary<string, object> {
                    { "ok", true },
                    { "isExe", true },
                    { "justUpdated", wasJustUpdated },
                    { "currentVersion", Program.AppVersion },
                    { "latestVersion", latestVersion },
                    { "updateAvailable", updateAvailable },
                    { "releaseName", releaseName },
                    { "releaseNotes", releaseNotes },
                    { "publishedAt", publishedAt },
                    { "releaseUrl", releaseHtmlUrl },
                    { "downloadUrl", exeDownloadUrl },
                    { "assetName", exeAssetName },
                    { "assetSize", exeAssetSize },
                    { "sha256", expectedSha256 },
                    { "repoUrl", repoUrl }
                });
            }
            catch (WebException wex)
            {
                var httpResp = wex.Response as HttpWebResponse;
                if (httpResp != null && httpResp.StatusCode == HttpStatusCode.NotFound)
                {
                    WriteJson(ns, 200, new Dictionary<string, object> {
                        { "ok", true },
                        { "isExe", true },
                        { "justUpdated", wasJustUpdated },
                        { "currentVersion", Program.AppVersion },
                        { "latestVersion", Program.AppVersion },
                        { "updateAvailable", false },
                        { "repoUrl", repoUrl }
                    });
                    return;
                }

                WriteJson(ns, 200, new Dictionary<string, object> {
                    { "ok", false },
                    { "isExe", true },
                    { "justUpdated", wasJustUpdated },
                    { "currentVersion", Program.AppVersion },
                    { "latestVersion", Program.AppVersion },
                    { "updateAvailable", false },
                    { "error", "No se pudo conectar con GitHub para verificar actualizaciones." },
                    { "repoUrl", repoUrl }
                });
            }
            catch (Exception ex)
            {
                WriteJson(ns, 200, new Dictionary<string, object> {
                    { "ok", false },
                    { "isExe", true },
                    { "justUpdated", wasJustUpdated },
                    { "currentVersion", Program.AppVersion },
                    { "latestVersion", Program.AppVersion },
                    { "updateAvailable", false },
                    { "error", ex.Message },
                    { "repoUrl", repoUrl }
                });
            }
        }

        private void HandleApplyUpdate(NetworkStream ns, byte[] bodyBytes)
        {
            var body = ParseJsonBody(bodyBytes);
            string downloadUrl = GetStr(body, "downloadUrl").Trim();
            string expectedSha256 = GetStr(body, "sha256").Trim();

            if (string.IsNullOrEmpty(downloadUrl))
            {
                WriteJson(ns, 400, new Dictionary<string, object> { { "ok", false }, { "error", "URL de actualización vacía." } });
                return;
            }

            Uri parsedUri;
            if (!Uri.TryCreate(downloadUrl, UriKind.Absolute, out parsedUri) ||
                !string.Equals(parsedUri.Scheme, "https", StringComparison.OrdinalIgnoreCase) ||
                (!parsedUri.Host.EndsWith("github.com", StringComparison.OrdinalIgnoreCase) &&
                 !parsedUri.Host.EndsWith("githubusercontent.com", StringComparison.OrdinalIgnoreCase)))
            {
                WriteJson(ns, 400, new Dictionary<string, object> { { "ok", false }, { "error", "Origen de descarga no autorizado." } });
                return;
            }

            try
            {
                string updDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Renombramiento-CEC",
                    "updates"
                );
                Directory.CreateDirectory(updDir);
                string tempExe = Path.Combine(updDir, "Renombramiento-Clinico-CEC." + Guid.NewGuid().ToString("N").Substring(0, 8) + ".new.exe");

                var req = (HttpWebRequest)WebRequest.Create(downloadUrl);
                req.Method = "GET";
                req.UserAgent = "Renombramiento-Clinico-CEC/" + Program.AppVersion;
                req.Timeout = 120000;
                req.ReadWriteTimeout = 120000;
                req.AllowAutoRedirect = true;

                using (var resp = (HttpWebResponse)req.GetResponse())
                using (var netStream = resp.GetResponseStream())
                using (var fs = new FileStream(tempExe, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    byte[] buffer = new byte[65536];
                    int read;
                    while ((read = netStream.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        fs.Write(buffer, 0, read);
                    }
                }

                var fi = new FileInfo(tempExe);
                if (!fi.Exists || fi.Length < 200 * 1024)
                {
                    try { File.Delete(tempExe); } catch { }
                    WriteJson(ns, 500, new Dictionary<string, object> { { "ok", false }, { "error", "El archivo descargado está incompleto." } });
                    return;
                }

                byte[] headerMz = new byte[2];
                using (var fsCheck = new FileStream(tempExe, FileMode.Open, FileAccess.Read, FileShare.Read))
                {
                    fsCheck.Read(headerMz, 0, 2);
                }
                if (headerMz[0] != 0x4D || headerMz[1] != 0x5A)
                {
                    try { File.Delete(tempExe); } catch { }
                    WriteJson(ns, 500, new Dictionary<string, object> { { "ok", false }, { "error", "El paquete descargado no es un ejecutable válido de Windows." } });
                    return;
                }

                if (!string.IsNullOrEmpty(expectedSha256))
                {
                    string actualSha = ComputeSha256Hex(tempExe);
                    if (!string.Equals(actualSha, expectedSha256, StringComparison.OrdinalIgnoreCase))
                    {
                        try { File.Delete(tempExe); } catch { }
                        WriteJson(ns, 500, new Dictionary<string, object> { { "ok", false }, { "error", "La verificación de integridad SHA-256 no coincidió." } });
                        return;
                    }
                }

                string currentExe = Application.ExecutablePath;
                int currentPid = Process.GetCurrentProcess().Id;

                WriteJson(ns, 200, new Dictionary<string, object> { { "ok", true }, { "restarting", true } });

                ThreadPool.QueueUserWorkItem(_ =>
                {
                    Thread.Sleep(350);
                    try
                    {
                        Process.Start(new ProcessStartInfo
                        {
                            FileName = tempExe,
                            Arguments = "--finish-update \"" + currentExe + "\" " + currentPid,
                            CreateNoWindow = true,
                            UseShellExecute = false
                        });
                    }
                    catch { }

                    try
                    {
                        if (Program.MainWindowRef != null && !Program.MainWindowRef.IsDisposed)
                        {
                            Program.MainWindowRef.BeginInvoke((Action)(() =>
                            {
                                try { Program.MainWindowRef.Close(); } catch { }
                            }));
                        }
                    }
                    catch { }

                    Thread.Sleep(1200);
                    Environment.Exit(0);
                });
            }
            catch (Exception ex)
            {
                WriteJson(ns, 500, new Dictionary<string, object> { { "ok", false }, { "error", "Error al descargar actualización: " + ex.Message } });
            }
        }
    }
}
