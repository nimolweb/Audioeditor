using System;
using System.IO;
using System.Net;
using System.Text;
using System.Collections.Generic;
using System.Collections.Concurrent;
using System.Globalization;
using System.Linq;
using System.Diagnostics;
using System.Threading;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;

namespace Wavecut {
public class Part {
    public string id {get;set;}
    public long start {get;set;}
    public long length {get;set;}
}
public class Request {
    public int seq {get;set;}
    public string op {get;set;}
    public string name {get;set;}
    public Part[] parts {get;set;}
    public Part[] mix {get;set;}
    public int width {get;set;}
    public string effect {get;set;}
    public double[] args {get;set;}
    public string format {get;set;}
    public int rate {get;set;}
    public int channels {get;set;}
    public int bitrate {get;set;}
    public string data {get;set;}
    public Dictionary<string,string> tags {get;set;}
    public string[] keep {get;set;}
    public long[] positions {get;set;}
}
public class Document {
    public string name {get;set;}
    public Part part {get;set;}
    public Dictionary<string,string> tags {get;set;}
    public long[] positions {get;set;}
}
public static class Json {
    public static JavaScriptSerializer New() { return new JavaScriptSerializer {MaxJsonLength=16000000}; }
}

// Every materialized clip is immutable interleaved stereo float32. Only the host knows the filenames.
public sealed partial class Engine : IDisposable {
    public const int Rate=48000, Frame=8, Block=256;
    const string Raw=" -f f32le -ar 48000 -ac 2 ";
    public static readonly string[] TagNames={"title","artist","album","date","genre","track","comment"};
    public static readonly string[] Formats={"wav","wav24","mp3","flac","m4a","ogg","opus"};
    public readonly string Dir;
    readonly string ff;
    class Source { public string file; public long length; public float[] peaks; }
    readonly ConcurrentDictionary<string,Source> sources=new ConcurrentDictionary<string,Source>();
    public Engine(string root, string exe) {
        Dir=Path.Combine(root,Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Dir);
        ff=exe;
    }
    public void Dispose() {
        try {Directory.Delete(Dir,true);} catch(IOException) {} catch(UnauthorizedAccessException){}
    }
    public string Temp(string ext=".pcm") { return Path.Combine(Dir,Guid.NewGuid().ToString("N")+ext); }
    public void Release(string[] ids) {
        if(ids==null) return;
        foreach(var pair in sources) if(!ids.Contains(pair.Key)) {
            Source old;
            if(sources.TryRemove(pair.Key,out old)) { try{File.Delete(old.file);} catch(IOException){} }
        }
    }
    public static long Size(Part[] parts) {return parts.Sum(p=>p.length);}
    static string N(double x) {return x.ToString("0.#########",CultureInfo.InvariantCulture);}
    static string Q(string s) {
        return "\"" + Regex.Replace(s.Replace("\0",""), "(\\\\*)\"","$1$1\\\"").TrimEnd('\\') + "\"";
    }
    static int ReadFull(Stream s,byte[] a,int count) {
        int used=0;
        while(used<count) {
            int n=s.Read(a,used,count-used);
            if(n==0) throw new EndOfStreamException("The clip is incomplete.");
            used+=n;
        }
        return used;
    }
    Source Get(Part p) {
        Source s;
        if(!sources.TryGetValue(p.id,out s) || p.length<0 || p.start<0 || p.length>s.length || p.start>s.length-p.length)
            throw new InvalidDataException("The audio range is unavailable.");
        return s;
    }
    void Copy(Part[] parts,Stream output,CancellationToken ct) {
        var a=new byte[262144];
        foreach(var p in parts) using(var f=File.OpenRead(Get(p).file)) {
            f.Position=p.start*Frame;
            for(long left=p.length*Frame;left>0;) {
                ct.ThrowIfCancellationRequested();
                int n=ReadFull(f,a,(int)Math.Min(left,a.Length));
                output.Write(a,0,n); left-=n;
            }
        }
    }
    public string Samples(Part[] parts) {
        if(Size(parts)>Rate*6) throw new InvalidDataException();
        using(var ms=new MemoryStream()) {
            Copy(parts,ms,CancellationToken.None);
            return Convert.ToBase64String(ms.GetBuffer(),0,(int)ms.Length);
        }
    }
    public Part Register(string path,CancellationToken ct) {
        long frames=new FileInfo(path).Length/Frame;
        if(frames<=0) throw new InvalidDataException("No audio remains. Try a shorter selection or a lower threshold.");
        float[] peaks=new float[checked((int)((frames+Block-1)/Block)*4)];
        byte[] bytes=new byte[Frame*32768];
        float[] values=new float[65536];
        int idx=0;
        using(var stream=File.OpenRead(path)) while(stream.Position<frames*Frame) {
            ct.ThrowIfCancellationRequested();
            int n=ReadFull(stream,bytes,(int)Math.Min(bytes.Length,frames*Frame-stream.Position));
            Buffer.BlockCopy(bytes,0,values,0,n);
            for(int j=0;j<n/4;j+=2*Block) {
                float l0=0,l1=0,r0=0,r1=0;
                for(int i=j, end=Math.Min(n/4,j+Block*2);i<end;i+=2) {
                    float a=values[i],b=values[i+1];
                    if(a<l0)l0=a;if(a>l1)l1=a;if(b<r0)r0=b;if(b>r1)r1=b;
                }
                peaks[idx++]=l0;peaks[idx++]=l1;peaks[idx++]=r0;peaks[idx++]=r1;
            }
        }
        var id=Guid.NewGuid().ToString("N");
        sources[id]=new Source{file=path,length=frames,peaks=peaks};
        return new Part{id=id,length=frames};
    }
    public string Peaks(Part[] parts,int w) {
        w=Math.Max(1,Math.Min(10000,w));
        long length=Size(parts),offset=0;
        float[] peaks=new float[w*4];
        bool detail=length<(long)w*Block*2;
        byte[] b=new byte[Frame*32768];
        float[] a=new float[65536];
        foreach(var p in parts) {
            var s=Get(p);
            if(!detail) {
                long end=p.start+p.length;
                for(long i=p.start;i<end;i=(i/Block+1)*Block) {
                    int k=(int)(i/Block)*4, x=(int)((offset+i-p.start)*w/length)*4;
                    for(int c=0;c<4;c+=2){
                        if(s.peaks[k+c]<peaks[x+c])peaks[x+c]=s.peaks[k+c];
                        if(s.peaks[k+c+1]>peaks[x+c+1])peaks[x+c+1]=s.peaks[k+c+1];
                    }
                }
            } else using(var stream=File.OpenRead(s.file)) {
                stream.Position=p.start*Frame;
                for(long done=0;done<p.length;) {
                    int n=ReadFull(stream,b,(int)Math.Min(b.Length,(p.length-done)*Frame));
                    Buffer.BlockCopy(b,0,a,0,n);
                    for(int j=0;j<n/Frame;j++) {
                        int x=(int)((offset+done+j)*w/length)*4;
                        for(int c=0;c<2;c++){
                            float v=a[j*2+c];int k=x+c*2;
                            if(v<peaks[k])peaks[k]=v;if(v>peaks[k+1])peaks[k+1]=v;
                        }
                    }
                    done+=n/Frame;
                }
            }
            offset+=p.length;
        }
        byte[] raw=new byte[peaks.Length*4];Buffer.BlockCopy(peaks,0,raw,0,raw.Length);
        return Convert.ToBase64String(raw);
    }
    void Run(string args,Part[] stdin,CancellationToken ct) {
        ct.ThrowIfCancellationRequested();
        var info=new ProcessStartInfo(ff,"-hide_banner -loglevel error -nostdin -y "+args) {
            UseShellExecute=false,CreateNoWindow=true,RedirectStandardError=true,
            RedirectStandardInput=stdin!=null,StandardErrorEncoding=Encoding.UTF8
        };
        using(var proc=Process.Start(info))
        using(ct.Register(()=>{try{if(!proc.HasExited)proc.Kill();}catch(InvalidOperationException){} })) {
            var log=proc.StandardError.ReadToEndAsync();
            Exception failure=null;
            try {
                if(stdin!=null) using(var output=proc.StandardInput.BaseStream) Copy(stdin,output,ct);
            } catch(Exception ex) {failure=ex;}
            finally { proc.WaitForExit(); }
            ct.ThrowIfCancellationRequested();
            if(proc.ExitCode!=0) {
                string message=log.Result.Trim();
                throw new InvalidDataException(message.Length==0?"Audio conversion failed.":message.Substring(0,Math.Min(message.Length,450)));
            }
            if(failure!=null)throw failure;
        }
    }
    public Document ImportUrl(string address,CancellationToken ct) {
        Uri url;
        if(!Uri.TryCreate(address,UriKind.Absolute,out url)||
            (url.Scheme!="https" && url.Scheme!="http") || url.UserInfo!="")
            throw new InvalidDataException("Enter a direct HTTP or HTTPS link to an audio file.");
        string temp=Temp(".download");
        const long limit=1024L*1024*1024;
        try {
            var request=(HttpWebRequest)WebRequest.Create(url);
            request.Timeout=30000;request.ReadWriteTimeout=30000;request.MaximumAutomaticRedirections=5;
            request.UserAgent="Wavecut/1.0";request.UseDefaultCredentials=false;
            using(ct.Register(request.Abort))
            using(var response=(HttpWebResponse)request.GetResponse())
            using(var input=response.GetResponseStream())
            using(var file=File.Create(temp)){
                if(response.ContentLength>limit)throw new InvalidDataException("For files larger than 1 GB, download the audio first and open it locally.");
                if(response.ContentType.StartsWith("text/",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("That link leads to a page. Use a direct link to the audio file.");
                byte[] buf=new byte[65536];
                int n;
                while((n=input.Read(buf,0,buf.Length))!=0){
                    ct.ThrowIfCancellationRequested();
                    if(file.Length+n>limit)throw new InvalidDataException("The download exceeds 1 GB.");
                    file.Write(buf,0,n);
                }
            }
            var doc=Import(temp,ct);
            string name=Path.GetFileName(url.LocalPath);
            doc.name=string.IsNullOrEmpty(name)?"Imported audio":name;
            return doc;
        }catch(WebException){ct.ThrowIfCancellationRequested();throw;}
        finally{File.Delete(temp);}
    }
    public Document Import(string path,CancellationToken ct) {
        var doc=new Document{name=Path.GetFileName(path),tags=new Dictionary<string,string>()};
        string dst=Temp(), meta=Temp(".txt");
        try {
            if(path.EndsWith(".wavecut",StringComparison.OrdinalIgnoreCase)){
                using(var f=File.OpenRead(path))using(var br=new BinaryReader(f)) {
                    if(br.ReadInt32()!=0x31564357) throw new InvalidDataException("Unrecognized Wavecut session.");
                    int n=br.ReadInt32();
                    if(n<2||n>1048576||f.Length<=n+8||(f.Length-n-8)%Frame!=0)throw new InvalidDataException("Incomplete session.");
                    var header=Json.New().Deserialize<Document>(Encoding.UTF8.GetString(br.ReadBytes(n)));
                    doc.tags=header.tags; doc.positions=header.positions;
                    using(var o=File.Create(dst)) f.CopyTo(o);
                }
            } else {
                Run("-protocol_whitelist file -format_whitelist wav,mp3,ogg,flac,aac,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,asf,aiff,ape,wv,ac3,amr,caf,au,avi,mpc,mpc8,mpeg,mpegts,flv,tta,w64 -i "+Q(path)+
                    " -map 0:a:0 -vn -sn -dn -acodec pcm_f32le "+Raw+Q(dst)+" -map_metadata 0 -f ffmetadata "+Q(meta),null,ct);
                foreach(string line in File.ReadLines(meta)){
                    if(line.StartsWith("["))break;
                    int eq=line.IndexOf('=');
                    if(eq<=0) continue;
                    string key=line.Substring(0,eq).ToLowerInvariant();
                    if(TagNames.Contains(key))doc.tags[key]=Regex.Replace(line.Substring(eq+1),@"\\(.)","$1");
                }
            }
            doc.part=Register(dst,ct);return doc;
        } catch {File.Delete(dst);throw;}
        finally{File.Delete(meta);}
    }
    // Stream selected pieces into filters. Never interpolate free-form filter text from the UI.
    public Part ProcessEffect(Request r,CancellationToken ct,IProgress<int> progress=null) {
        long frames=Size(r.parts);
        var a=r.args??new double[0];
        if(a.Any(v=>double.IsInfinity(v)||double.IsNaN(v)||Math.Abs(v)>1000000))throw new InvalidDataException();
        Func<int,string> v0=i=>N(a[i]);
        Func<int,string> db=i=>N(Math.Pow(10,a[i]/20));
        string filter=null, dest=Temp(),aux=Temp();
        try{
            switch(r.effect) {
                case "silence":
                    using(var f=File.Create(dest))f.SetLength(checked((long)(Math.Min(a[0],3600)*Rate)*Frame));
                    break;
                case "mute": using(var f=File.Create(dest))f.SetLength(frames*Frame);break;
                case "reverse": Reverse(r.parts,dest,ct);break;
                case "trimSilence": TrimSilence(r.parts,dest,a,ct);break;
                case "normalize":
                    double peak=Peak(r.parts,ct);
                    if(peak<1e-10)throw new InvalidOperationException("This range is silent.");
                    filter="volume="+N(Math.Pow(10,a[0]/20)/peak);break;
                case "gain":filter="volume="+v0(0)+"dB";break;
                case "fadein":case "fadeout": filter="afade=t="+(r.effect=="fadein"?"in":"out")+":ns="+Math.Max(1,frames-1)+":curve="+new[]{"tri","qsin","exp"}[(int)a[0]];break;
                case "invert":filter="volume=-1";break;
                case "swap":filter="pan=stereo|c0=c1|c1=c0";break;
                case "mono":filter="pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1";break;
                case "left":filter="pan=stereo|c0=c0|c1=c0";break;
                case "right":filter="pan=stereo|c0=c1|c1=c1";break;
                case "speed":filter=a[1]==1?"rubberband=tempo="+v0(0):"asetrate="+N(Math.Round(Rate*a[0]))+",aresample=48000";break;
                case "pitch":filter="rubberband=pitch="+N(Math.Pow(2,a[0]/12));break;
                case "compressor":filter="acompressor=threshold="+db(0)+":ratio="+v0(1)+":attack="+v0(2)+":release="+v0(3)+":makeup="+db(4);break;
                case "limiter":filter="alimiter=limit="+db(0)+":attack="+v0(1)+":release="+v0(2)+":level=0:latency=1";break;
                case "distortion":filter="volume="+v0(0)+"dB,asoftclip=type=tanh:output="+db(1);break;
                case "rnnoise":CleanVoice(r.parts,dest,a.Length==0?100:a[0],ct,progress);break;
                case "denoise":filter="highpass=f="+v0(2)+",apad=pad_len=1200,afftdn=nr="+v0(0)+":nf="+v0(1)+":gs=5,atrim=start_sample=1200:end_sample="+(frames+1200);break;
                case "delay":filter="aecho=1:1:"+v0(0)+":"+N(a[1]/100);break;
                case "reverb":
                    double[] taps={19,31,43,61,87,113,167,223,277,349,419,503,599,709,823,953,1091,1279,1427,1637,1901,2251};
                    filter="aecho=1:0.91:"+string.Join("|",taps.Select(t=>N(Math.Round(t*a[0]/2))))+":"+string.Join("|",taps.Select(t=>N(a[1]/135*Math.Exp(-t/435))));
                    break;
                case "eq10":case "eq20":
                    int[] hz=r.effect=="eq10"?new[]{31,63,125,250,500,1000,2000,4000,8000,16000}:new[]{31,44,63,88,125,177,250,354,500,707,1000,1414,2000,2828,4000,5657,8000,11314,16000,20000};
                    filter=string.Join(",",hz.Select((h,i)=>"equalizer=f="+h+":t=o:w="+(hz.Length==10?"1":"0.5")+":g="+v0(i)));break;
                case "parametric":
                    filter=string.Join(",",Enumerable.Range(0,a.Length/3).Select(i=>"equalizer=f="+v0(i*3)+":t=q:w="+v0(i*3+2)+":g="+v0(i*3+1)));break;
                case "mix":
                    using(var o=File.Create(aux)) Copy(r.mix,o,ct);
                    Run(Raw+"-i pipe:0 "+Raw+"-i "+Q(aux)+" -filter_complex "+Q("amix=inputs=2:normalize=0:weights='1 "+db(0)+"'")+Raw+Q(dest),r.parts,ct);break;
                default:throw new InvalidOperationException("Unknown effect.");
            }
            if(filter!=null)Run(Raw+"-i pipe:0 -af "+Q(filter)+Raw+Q(dest),r.parts,ct);
            return Register(dest,ct);
        }catch{File.Delete(dest);throw;}
        finally{File.Delete(aux);}
    }
    double Peak(Part[] parts,CancellationToken ct) {
        double peak=0;
        foreach(var p in parts) using(var f=File.OpenRead(Get(p).file)) {
            f.Position=p.start*Frame;
            byte[] b=new byte[Frame*32768];float[] a=new float[b.Length/4];
            for(long left=p.length*Frame;left>0;){
                ct.ThrowIfCancellationRequested();
                int n=ReadFull(f,b,(int)Math.Min(b.Length,left));left-=n;
                Buffer.BlockCopy(b,0,a,0,n);
                for(int i=0;i<n/4;i++)if(Math.Abs(a[i])>peak) peak=Math.Abs(a[i]);
            }
        }
        return peak;
    }
    void Reverse(Part[] parts,string dst,CancellationToken ct) {
        byte[] a=new byte[Frame*32768];long[] samples=new long[32768];
        using(var o=File.Create(dst))foreach(var p in parts.Reverse())using(var f=File.OpenRead(Get(p).file)) {
            for(long left=p.length;left>0;){
                ct.ThrowIfCancellationRequested();
                int n=(int)Math.Min(samples.Length,left);left-=n;f.Position=(p.start+left)*Frame;
                ReadFull(f,a,n*Frame);Buffer.BlockCopy(a,0,samples,0,n*Frame);Array.Reverse(samples,0,n);
                Buffer.BlockCopy(samples,0,a,0,n*Frame);o.Write(a,0,n*Frame);
            }
        }
    }
    void TrimSilence(Part[] parts,string dst,double[] args,CancellationToken ct) {
        double limit=Math.Pow(10,args[0]/20);
        int min=(int)(args[1]*48),keep=(int)Math.Min(args[2]*48,min);
        byte[] b=new byte[480*Frame];float[] a=new float[960];
        using(var o=File.Create(dst)){
            long quiet=0;
            Action flush=()=>{
                if(quiet>=min) {o.Position-=Frame*(quiet-keep);o.SetLength(o.Position);}
                quiet=0;
            };
            foreach(var p in parts)using(var f=File.OpenRead(Get(p).file)){
                f.Position=p.start*Frame;
                for(long left=p.length;left>0;){
                    ct.ThrowIfCancellationRequested();
                    int n=(int)Math.Min(left,480);left-=n;
                    ReadFull(f,b,n*Frame);Buffer.BlockCopy(b,0,a,0,n*Frame);
                    bool silent=true;
                    for(int j=0;j<n*2;j++)if(Math.Abs(a[j])>limit){silent=false;break;}
                    if(silent)quiet+=n;else flush();
                    o.Write(b,0,n*Frame);
                }
            }
            flush();
        }
    }
    public void Save(Request r,string path,CancellationToken ct) {
        string ext=Path.GetExtension(path);
        string temp=Path.Combine(Path.GetDirectoryName(path),".wavecut-"+Guid.NewGuid().ToString("N")+ext);
        try {
            if(r.op=="save") {
                var header=Encoding.UTF8.GetBytes(Json.New().Serialize(new Document{tags=r.tags,positions=r.positions}));
                using(var s=File.Create(temp))using(var w=new BinaryWriter(s)){
                    w.Write(0x31564357);w.Write(header.Length);w.Write(header);Copy(r.parts,s,ct);
                }
            } else {
                int index=Array.IndexOf(Formats,r.format);
                if(index<0 || !new[]{22050,32000,44100,48000,96000}.Contains(r.rate) || (r.channels!=1 && r.channels!=2)) throw new InvalidDataException();
                string codec=new[]{"pcm_s16le","pcm_s24le","libmp3lame","flac","aac","libvorbis","libopus"}[index];
                string settings=" -c:a "+codec+" -ac "+r.channels+" -ar "+(index==6?48000:r.rate);
                // LAME requires bounded encoder input; keep float32 in the editor and use integer PCM only for MP3 export.
                if(index==2)settings+=" -sample_fmt s32p";
                // Bound lossy float encoder inputs after rate/channel conversion; lossless formats and sessions stay unchanged.
                if(index==4||index==5||index==6) {
                    int rate=index==6?48000:r.rate;
                    string layout=r.channels==1?"mono":"stereo";
                    string sampleFormat=index==6?"flt":"fltp";
                    settings+=" -af aresample="+rate+":osf=s32:ochl="+layout+",aresample=osf="+sampleFormat;
                }
                if(index==5)settings+=" -q:a "+N(Math.Max(1,Math.Min(10,(r.bitrate-64)/32.0)));
                else if(index==2||index==4||index==6)settings+=" -b:a "+Math.Max(32,Math.Min(r.bitrate,320))+"k";
                if(r.tags!=null)foreach(var t in r.tags)if(TagNames.Contains(t.Key)&&!string.IsNullOrWhiteSpace(t.Value))settings+=" -metadata "+Q(t.Key+"="+t.Value.Substring(0,Math.Min(t.Value.Length,1024)));
                Run(Raw+"-i pipe:0"+settings+" -f "+new[]{"wav","wav","mp3","flac","ipod","ogg","opus"}[index]+" "+Q(temp),r.parts,ct);
            }
            ct.ThrowIfCancellationRequested();
            if(File.Exists(path)) File.Replace(temp,path,null);else File.Move(temp,path);
        } finally{File.Delete(temp);}
    }
}
}
