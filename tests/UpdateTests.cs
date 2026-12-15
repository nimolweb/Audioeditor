using System;
using System.IO;
using System.Security.Cryptography;
using System.Threading;
using Microsoft.Win32;
using Wavecut;

class UpdateTests {
    static readonly CancellationToken None=CancellationToken.None;
    static void Expect(bool ok,string name){
        if(!ok)throw new Exception(name);
        Console.WriteLine("PASS "+name);
    }
    static void Reject<T>(Action action,string name) where T:Exception {
        try{action();}catch(T){Console.WriteLine("PASS "+name);return;}
        throw new Exception("Unexpected success: "+name);
    }
    static string Digest(string file) {
        using(var sha=SHA256.Create())
        using(var stream=File.OpenRead(file))return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
    }
    static void CheckPackage(Updates updater,string dir) {
        string file=Path.Combine(dir,Updates.Manifest);
        string package=Path.Combine(dir,updater.Package);
        string output=Path.Combine(dir,"copy"+updater.Extension);
        File.WriteAllText(package,"Test package "+updater.Package);
        var release=new Release {product="Wavecut",version="1.10.0"};
        if(updater.Installed)release.installerSha256=Digest(package);
        else release.portableSha256=Digest(package);
        Action write=()=>File.WriteAllText(file,Json.New().Serialize(release));
        write();
        var newer=updater.Check(file,None);
        Expect(newer.available&&newer.latest=="1.10.0","numeric version comparison for "+updater.Package);
        Reject<InvalidDataException>(()=>updater.Save(newer,output+".txt",None),"invalid destination extension");
        Reject<InvalidDataException>(()=>updater.Save(newer,package,None),"cannot overwrite source");
        Reject<OperationCanceledException>(()=>updater.Save(newer,output,new CancellationToken(true)),"cancel before saving");
        Expect(!File.Exists(output),"cancelled save has no output");
        updater.Save(newer,output,None);
        Expect(Digest(output)==Digest(package),"verified copy of "+updater.Package);
        string previous=Digest(output);
        File.AppendAllText(package,"bad data");
        Reject<InvalidDataException>(()=>updater.Save(newer,output,None),"mismatched checksum");
        Expect(Digest(output)==previous&&Directory.GetFiles(dir,"*.tmp").Length==0,"destination preserved and temporary files removed");
        release.version="1.0.0";write();
        var old=updater.Check(file,None);
        Expect(!old.available,"no downgrade");
        Reject<InvalidOperationException>(()=>updater.Save(old,output,None),"older package blocked");
        release.version="1.2";write();
        Reject<InvalidDataException>(()=>updater.Check(file,None),"malformed version");
        release.version="1.10.0";release.product="Other";write();
        Reject<InvalidDataException>(()=>updater.Check(file,None),"wrong application");
        release.product="Wavecut";release.installerSha256=release.portableSha256="";write();
        Reject<InvalidDataException>(()=>updater.Check(file,None),"missing checksum");
        File.WriteAllText(file,new string(' ',65537));
        Reject<InvalidDataException>(()=>updater.Check(file,None),"oversized release metadata");
    }
    static void Main(string[] args){
        var updater=new Updates(args[1]);
        var actual=updater.Check(updater.DefaultSource,None);
        Expect(!updater.Installed&&actual.latest==Updates.Current&&!actual.available,"portable copy reads current dist release");
        Reject<FileNotFoundException>(()=>updater.Check(Path.Combine(args[0],"missing.json"),None),"missing file");
        Reject<InvalidDataException>(()=>updater.Check("http://example.invalid/feed.json",None),"unencrypted URL");
        Reject<InvalidDataException>(()=>updater.Check("https://user:pass@example.invalid/feed.json",None),"credentials in URL");
        CheckPackage(updater,args[0]);
        string home=Registry.GetValue(@"HKEY_CURRENT_USER\Software\Wavecut","InstallDirectory",null) as string;
        if(!string.IsNullOrEmpty(home)){
            var installed=new Updates(home);
            Expect(installed.Installed&&installed.Extension==".msi","installed edition offers MSI");
            CheckPackage(installed,args[0]);
        }
    }
}
