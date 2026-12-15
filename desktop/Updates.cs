using System;
using System.IO;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32;

namespace Wavecut {
// The manifest contains version metadata and hashes only. Package names are
// fixed here, so a manifest cannot choose a program to launch or a save path.
public class Release {
    public string product {get;set;}
    public string version {get;set;}
    public string notes {get;set;}
    public string installerSha256 {get;set;}
    public string portableSha256 {get;set;}
}
public sealed class Updates {
    public const string Manifest="wavecut-update.json";
    public static readonly string Current=Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
    public readonly string DefaultSource;
    public readonly bool Installed;
    public readonly string Package;
    public readonly string Extension;
    internal readonly Version Running;
    public Updates(string home) {
        Running=new Version(Current);
        const string key=@"HKEY_CURRENT_USER\Software\Wavecut";
        string install=Registry.GetValue(key,"InstallDirectory",null) as string;
        string original=Registry.GetValue(key,"UpdateOrigin",null) as string;
        Installed=!string.IsNullOrEmpty(install)&&string.Equals(install.TrimEnd('\\'),home.TrimEnd('\\'),StringComparison.OrdinalIgnoreCase);
        string folder=Path.GetFullPath(Path.Combine(home,".."));
        if(Installed)folder=IsLocal(original)?Path.GetDirectoryName(original):null;
        DefaultSource=folder==null?"":Path.Combine(folder,Manifest);
        Package=Installed?"Wavecut-Setup-x64.msi":"Wavecut-Portable-x64.zip";
        Extension=Path.GetExtension(Package);
    }
    internal static bool IsLocal(string s){
        return !string.IsNullOrEmpty(s)&&Regex.IsMatch(s,@"\A[a-zA-Z]:[\\/]")&&s.IndexOf(':',2)<0;
    }
    static Uri SecureUrl(string address,bool redirect) {
        Uri uri;
        if(!Uri.TryCreate(address,UriKind.Absolute,out uri)||uri.Scheme!=Uri.UriSchemeHttps
           ||!string.IsNullOrEmpty(uri.UserInfo)||uri.Fragment.Length!=0||(!redirect&&uri.Query.Length!=0))
            throw new InvalidDataException("Choose a local JSON file or enter a trusted HTTPS address without credentials or query parameters.");
        return uri;
    }
    static void CopyBounded(Stream input,Stream output,long limit,CancellationToken ct){
        var buf=new byte[65536];
        long total=0;
        while(true){
            ct.ThrowIfCancellationRequested();
            int n=input.Read(buf,0,buf.Length);
            if(n==0)break;
            total+=n;
            if(total>limit)throw new InvalidDataException("The update file exceeds its size limit.");
            output.Write(buf,0,n);
        }
    }
    static void Read(string source,string package,Stream output,CancellationToken ct){
        long limit=package==null?65536:512L*1024*1024;
        if(IsLocal(source)){
            string manifest=Path.GetFullPath(source);
            if(!manifest.EndsWith(".json",StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("Choose the wavecut-update.json release file.");
            string path=package==null?manifest:Path.Combine(Path.GetDirectoryName(manifest),package);
            if(!File.Exists(path))throw new FileNotFoundException(package==null?
                "No release file was found here. Choose wavecut-update.json in your release folder.":"This release folder is missing "+package+".");
            using(var file=File.OpenRead(path))CopyBounded(file,output,limit,ct);
            return;
        }
        var uri=SecureUrl(source,false);
        if(package!=null)uri=new Uri(uri,package);
        for(int redirects=0;redirects<=5;redirects++){
            ct.ThrowIfCancellationRequested();
            var req=(HttpWebRequest)WebRequest.Create(uri);
            req.UserAgent="Wavecut/"+Current;req.AllowAutoRedirect=false;
            req.Timeout=12000;req.ReadWriteTimeout=15000;req.UseDefaultCredentials=false;
            req.CachePolicy=new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.NoCacheNoStore);
            try{
                using(ct.Register(req.Abort))
                using(var res=(HttpWebResponse)req.GetResponse()){
                    if((int)res.StatusCode>=300&&(int)res.StatusCode<400){
                        string location=res.Headers["Location"];
                        if(string.IsNullOrEmpty(location))break;
                        uri=SecureUrl(new Uri(uri,location).AbsoluteUri,true);continue;
                    }
                    if(res.StatusCode!=HttpStatusCode.OK)throw new InvalidDataException("The release server did not return a complete file.");
                    using(var stream=res.GetResponseStream())CopyBounded(stream,output,limit,ct);
                    return;
                }
            }catch(WebException ex){
                if(ex.Response!=null)ex.Response.Dispose();
                ct.ThrowIfCancellationRequested();
                throw new IOException("Could not reach the release file. Check the HTTPS address and your connection.",ex);
            }
        }
        throw new InvalidDataException("The update server returned an invalid redirect.");
    }
    public sealed class Result {
        public string latest {get;set;}
        public string notes {get;set;}
        public bool available {get;set;}
        internal string source,hash;
    }
    public Result Check(string source,CancellationToken ct){
        source=(source??"").Trim();
        if(source.Length==0)throw new InvalidDataException("Choose a release file or enter an HTTPS address first.");
        Release release;
        using(var data=new MemoryStream()){
            Read(source,null,data,ct);
            try{
                var parser=Json.New();parser.RecursionLimit=6;
                release=parser.Deserialize<Release>(Encoding.UTF8.GetString(data.ToArray()).TrimStart('\uFEFF'));
            }catch(Exception ex){throw new InvalidDataException("This is not a valid Wavecut release file.",ex);}
        }
        Version latest;
        if(release==null||release.product!="Wavecut"||!Version.TryParse(release.version,out latest)
           ||latest.Build<0||latest.Revision>=0||latest.ToString(3)!=release.version)
            throw new InvalidDataException("This file has no valid Wavecut release version.");
        string hash=Installed?release.installerSha256:release.portableSha256;
        if(!Regex.IsMatch(hash??"", @"\A[0-9A-Fa-f]{64}\z"))throw new InvalidDataException("The release is missing a valid package checksum.");
        return new Result {latest=release.version,available=latest>Running,notes=release.notes??"",hash=hash,source=source};
    }
    public void Save(Result result,string path,CancellationToken ct){
        if(result==null||!result.available)throw new InvalidOperationException("Check for a newer version first.");
        if(!string.Equals(Path.GetExtension(path),Extension,StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Save this package as a "+Extension+" file.");
        if(IsLocal(result.source)&&string.Equals(Path.GetFullPath(path),Path.Combine(Path.GetDirectoryName(Path.GetFullPath(result.source)),Package),StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Choose a different destination from the original package.");
        string temp=Path.Combine(Path.GetDirectoryName(path),".wavecut-"+Guid.NewGuid().ToString("N")+".tmp");
        try {
            using(var stream=new FileStream(temp,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)){
                Read(result.source,Package,stream,ct);
                stream.Position=0;
                using(var sha=SHA256.Create()){
                    string digest=BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","");
                    if(stream.Length==0||!string.Equals(digest,result.hash,StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("The package did not match its SHA-256 checksum. Check for updates again.");
                }
            }
            ct.ThrowIfCancellationRequested();
            if(File.Exists(path))File.Replace(temp,path,null);else File.Move(temp,path);
        }finally{File.Delete(temp);}
    }
}
}
