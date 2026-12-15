using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Drawing;
using System.Windows.Forms;
using System.Threading;
using System.Threading.Tasks;
using System.Reflection;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
[assembly: AssemblyTitle("Wavecut")]
[assembly: AssemblyProduct("Wavecut Audio Editor")]
[assembly: AssemblyVersion("1.2.2.0")]

namespace Wavecut {
class MainForm : Form {
    static readonly string Home=AppDomain.CurrentDomain.BaseDirectory;
    static readonly string Local=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Wavecut");
    const string Origin="https://wavecut.local/";
    readonly WebView2 view=new WebView2();
    readonly Engine engine;
    readonly Updates updates=new Updates(Home);
    Updates.Result lastCheck;
    CancellationTokenSource updateJob;
    bool dirty,recording;
    string startup,recordFile;
    FileStream recordingStream;
    CancellationTokenSource current;
    public MainForm(string file){
        startup=file;
        engine=new Engine(Path.Combine(Local,"Scratch"),Path.Combine(Home,"ffmpeg.exe"));
        BackColor=Color.FromArgb(16,19,24);
        Text="Wavecut";
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition=FormStartPosition.CenterScreen;
        AutoScaleMode=AutoScaleMode.Dpi;
        AutoScaleDimensions=new SizeF(96,96);
        MinimumSize=new Size(900,625);
        Size=new Size(1360,860);
        if(Screen.PrimaryScreen.WorkingArea.Width<1400||Screen.PrimaryScreen.WorkingArea.Height<890)WindowState=FormWindowState.Maximized;
        view.DefaultBackgroundColor=BackColor;
        view.Dock=DockStyle.Fill;
        Controls.Add(view);
        Shown+=async (sender,e)=>{
            try{
#if CHECK
                var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Home,"TestWebView"));
#else
                var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Local,"WebView"));
#endif
                await view.EnsureCoreWebView2Async(env);
                var core=view.CoreWebView2;
                core.Settings.AreDefaultContextMenusEnabled=false;
                core.Settings.AreBrowserAcceleratorKeysEnabled=false;
                core.Settings.IsZoomControlEnabled=false;
                core.Settings.IsPinchZoomEnabled=false;
                core.Settings.AreDevToolsEnabled=false;
                core.Settings.IsStatusBarEnabled=false;
                core.SetVirtualHostNameToFolderMapping("wavecut.local",Path.Combine(Home,"app"),CoreWebView2HostResourceAccessKind.Deny);
                core.NavigationStarting+=(o,x)=>{if(x.Uri!=Origin+"index.html")x.Cancel=true;};
                core.NewWindowRequested+=(o,x)=>x.Handled=true;
                core.PermissionRequested+=(o,x)=>{
                    if(x.PermissionKind!=CoreWebView2PermissionKind.Microphone||!x.Uri.StartsWith(Origin,StringComparison.OrdinalIgnoreCase))
                        x.State=CoreWebView2PermissionState.Deny;
                };
                core.WebMessageReceived+=Receive;
                core.Navigate(Origin+"index.html");
            }catch(Exception ex){
                ReportFailure("Wavecut needs the Microsoft Edge WebView2 Runtime for Windows.\r\n"+ex.Message);
            }
        };
        FormClosing+=(o,e)=>{
            if(dirty||recording||current!=null){
                e.Cancel=MessageBox.Show(this,recording?"Discard the current recording and exit?":current!=null?"Cancel the current operation and exit?":"Close without saving your changes?", "Wavecut",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes;
            }
            if(!e.Cancel && current!=null)current.Cancel();
            if(!e.Cancel && updateJob!=null)updateJob.Cancel();
        };
        FormClosed+=(o,e)=>{if(recordingStream!=null)recordingStream.Dispose();engine.Dispose();};
    }
    void ReportFailure(string error){
#if CHECK
        File.WriteAllText(Path.Combine(Home,"failure.txt"),error);Environment.Exit(1);
#else
        MessageBox.Show(this,error,"Wavecut",MessageBoxButtons.OK,MessageBoxIcon.Error);Close();
#endif
    }
    void Reply(int id,object result,string error=null) {
        if(!IsDisposed && view.CoreWebView2!=null)view.CoreWebView2.PostWebMessageAsJson(Json.New().Serialize(new {seq=id,result=result,error=error}));
    }
    string PickFile() {
        using(var d=new OpenFileDialog()){
            d.Title="Open audio or a Wavecut session";
            d.Filter="Audio and sessions|*.wav;*.mp3;*.flac;*.m4a;*.aac;*.ogg;*.opus;*.aif;*.aiff;*.wma;*.webm;*.mp4;*.mov;*.mkv;*.wavecut|All files|*.*";
            return d.ShowDialog(this)==DialogResult.OK?d.FileName:null;
        }
    }
    string PickDestination(Request r) {
        string ext=r.op=="save"?"wavecut":r.format=="wav24"?"wav":r.format;
        if(ext!="wavecut"&&!Engine.Formats.Contains(ext))throw new InvalidDataException();
        using(var d=new SaveFileDialog()){
            d.Title=r.op=="save"?"Save Wavecut session":"Export audio";
            d.Filter=ext.ToUpperInvariant()+" files|*."+ext;
            d.DefaultExt=ext;
            d.FileName=Path.GetFileNameWithoutExtension(r.name)+(r.op=="save"?"":"-edited")+"."+ext;
            d.AddExtension=true;
            d.OverwritePrompt=true;
            if(d.ShowDialog(this)!=DialogResult.OK)return null;
            if(!string.Equals(Path.GetExtension(d.FileName),"."+ext,StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("Save with the ."+ext+" extension.");
            return d.FileName;
        }
    }
    async void Receive(object sender, CoreWebView2WebMessageReceivedEventArgs e) {
        if(e.Source!=Origin+"index.html")return;
        int seq=0;
        try{
            var r=Json.New().Deserialize<Request>(e.WebMessageAsJson);
            seq=r.seq;
            // Defer modal dialogs until the WebView callback has returned.
            string dropped=null;
            if(r.op=="drop"&&e.AdditionalObjects.Count>0){
                var f=e.AdditionalObjects[0] as CoreWebView2File;
                if(f!=null)dropped=f.Path;
            }
            await Task.Yield();
            object result=null;
            switch(r.op){
                case "updateInfo":
                    result=new {version=Updates.Current,source=updates.DefaultSource,installed=updates.Installed};break;
                case "updateBrowse":
                    using(var picker=new OpenFileDialog{Title="Choose the Wavecut release file",Filter="Wavecut release file|*.json",FileName=Updates.Manifest}){
                        if(picker.ShowDialog(this)==DialogResult.OK)result=picker.FileName;
                    }
                    break;
                case "updateCancel":if(updateJob!=null)updateJob.Cancel();return;
                case "updateCheck":case "updateSave":
                    if(updateJob!=null)updateJob.Cancel();
                    using(var job=new CancellationTokenSource()){
                        updateJob=job;
                        try {
                            if(r.op=="updateCheck"){
                                lastCheck=null;
                                var found=await Task.Run(()=>updates.Check(r.data,job.Token));
                                job.Token.ThrowIfCancellationRequested();
                                lastCheck=found;result=found;
                            }else{
                                var found=lastCheck;
                                if(found==null||!found.available)throw new InvalidOperationException("Check for updates again.");
                                using(var save=new SaveFileDialog()){
                                    save.Title="Save Wavecut "+found.latest;
                                    save.FileName="Wavecut-"+found.latest+(updates.Installed?"-Setup-x64.msi":"-Portable-x64.zip");
                                    save.Filter=updates.Installed?"Windows installer|*.msi":"Portable archive|*.zip";
                                    if(save.ShowDialog(this)!=DialogResult.OK)break;
                                    string path=save.FileName;
                                    await Task.Run(()=>updates.Save(found,path,job.Token));
                                    result=path;
                                }
                            }
                        }finally{if(updateJob==job)updateJob=null;}
                    }
                    break;
                case "state":
                    dirty=r.data=="dirty";Text=(dirty?"* ":"")+(r.name==null?"":r.name+"  —  ")+"Wavecut";return;
                case "ready":
#if CHECK
                    await view.CoreWebView2.ExecuteScriptAsync(File.ReadAllText(Path.Combine(Home,"ui-check.js")));
#endif
                    result=startup!=null;break;
#if CHECK
                case "shot":
                    using(var file=File.Create(Path.Combine(Home,r.name+".png")))await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,file);
                    break;
                case "compact":
                    WindowState=FormWindowState.Normal;Size=new Size(910,630);
                    break;
                case "done":File.WriteAllText(Path.Combine(Home,"result.txt"),r.data);dirty=false;recording=false;Close();return;
#endif
                case "cancel":if(current!=null)current.Cancel();return;
                case "release":engine.Release(r.keep);return;
                case "pcm":result=await Task.Run(()=>engine.Samples(r.parts));break;
                case "peaks":result=await Task.Run(()=>engine.Peaks(r.parts,r.width));break;
                case "recStart":
                    if(recording)throw new InvalidOperationException();
                    recordFile=engine.Temp();recordingStream=File.Create(recordFile);recording=true;break;
                case "recBlock":
                    var bytes=Convert.FromBase64String(r.data);
                    if(!recording||bytes.Length%8!=0)throw new InvalidDataException();
                    recordingStream.Write(bytes,0,bytes.Length);break;
                case "recCancel":
                    if(recordingStream!=null)recordingStream.Dispose();
                    if(recording&&recordFile!=null)File.Delete(recordFile);recording=false;break;
                default:
                    if(current!=null)throw new InvalidOperationException("An operation is already in progress.");
                    using(current=new CancellationTokenSource()){
                        try{
                            var ct=current.Token;
                            switch(r.op){
                                case "recFinish":
                                    recordingStream.Dispose();recording=false;
                                    result=await Task.Run(()=>engine.Register(recordFile,ct));break;
                                case "url":result=await Task.Run(()=>engine.ImportUrl(r.data,ct));break;
                                case "demo":case "open":case "startup":case "drop":
                                    string path=r.op=="demo"?Path.Combine(Home,"app","Practice.flac"):r.op=="open"?PickFile():r.op=="startup"?startup:dropped;
                                    if(path!=null)result=await Task.Run(()=>engine.Import(path,ct));break;
                                case "export":case "save":
                                    var dest=PickDestination(r);
                                    if(dest!=null){await Task.Run(()=>engine.Save(r,dest,ct));result=Path.GetFileName(dest);}
                                    break;
                                case "effect":
                                    var progress=new Progress<int>(value=>{
                                        if(!IsDisposed&&view.CoreWebView2!=null)
                                            view.CoreWebView2.PostWebMessageAsJson(Json.New().Serialize(new {seq=r.seq,percent=value}));
                                    });
                                    result=await Task.Run(()=>engine.ProcessEffect(r,ct,progress));break;
                                default:throw new InvalidOperationException("Unknown action.");
                            }
                        }finally{current=null;}
                    }
                    break;
            }
            Reply(seq,result);
        }catch(OperationCanceledException){Reply(seq,null,"Cancelled");}
        catch(Exception ex){Reply(seq,null,ex.Message);}
    }

    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd,int attr,ref int value,int size);
    protected override void OnHandleCreated(EventArgs e){
        base.OnHandleCreated(e);int dark=1; DwmSetWindowAttribute(Handle,20,ref dark,4);
    }
    [STAThread] public static void Main(string[] args) {
        System.Net.ServicePointManager.SecurityProtocol=(System.Net.SecurityProtocolType)0;
        try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch(EntryPointNotFoundException){}
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new MainForm(args.Length>0&&File.Exists(args[0])?Path.GetFullPath(args[0]):null));
    }
}
}

