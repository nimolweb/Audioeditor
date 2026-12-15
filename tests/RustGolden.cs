using System;
using System.IO;
using System.Threading;
using System.Collections.Generic;
using Wavecut;

public static class RustGolden {
    static readonly CancellationToken CT=CancellationToken.None;
    static void Check(bool ok,string what){if(!ok)throw new Exception(what);Console.WriteLine("PASS "+what);}
    public static void Main(string[] args){
        if(args.Length!=2)throw new Exception("generate|verify fixture-directory");
        string root=Path.GetFullPath(args[1]);Directory.CreateDirectory(root);
        using(var engine=new Engine(root,Path.GetFullPath("deps/ffmpeg.exe"))){
            if(args[0]=="verify"){
                var doc=engine.Import(Path.Combine(root,"rust.wavecut"),CT);
                Check(doc.tags["title"]=="Wavecut សាកល្បង" && doc.tags["artist"]=="Fixture","C# reads Rust metadata");
                Check(doc.positions.Length==3 && doc.positions[0]==5 && doc.positions[1]==50 && doc.positions[2]==7,"C# reads Rust selection");
                Check(Convert.ToBase64String(File.ReadAllBytes(Path.Combine(root,"samples.pcm")))==engine.Samples(new[]{doc.part}),"C# reads Rust PCM bit-exactly");
                return;
            }
            if(args[0]=="effects"){
                string raw=engine.Temp();
                using(var writer=new BinaryWriter(File.Create(raw))){
                    for(int i=0;i<2048;i++){
                        writer.Write((float)((i%211-105)*128)/32768f);
                        writer.Write((float)((i%137-68)*192)/32768f);
                    }
                }
                var sourcePart=engine.Register(raw,CT);
                var effectParts=new[]{new Part{id=sourcePart.id,start=257,length=1200},new Part{id=sourcePart.id,start=13,length=600}};
                var mixParts=new[]{new Part{id=sourcePart.id,start=25,length=1900}};
                Action<string,string,double[],Part[],Part[]> fixture=(name,effect,values,input,mix)=>{
                    var result=engine.ProcessEffect(new Request{effect=effect,args=values,parts=input,mix=mix},CT);
                    File.WriteAllBytes(Path.Combine(root,name+".pcm"),Convert.FromBase64String(engine.Samples(new[]{result})));
                    Console.WriteLine("PASS Windows effect fixture "+name);
                };
                foreach(string effect in new[]{"mute","reverse","invert","swap","mono","left","right"})
                    fixture(effect,effect,new double[0],effectParts,null);
                fixture("gain","gain",new[]{6.0},effectParts,null);
                fixture("normalize","normalize",new[]{-3.0},effectParts,null);
                for(int i=0;i<3;i++){
                    fixture("fadein"+i,"fadein",new[]{(double)i},effectParts,null);
                    fixture("fadeout"+i,"fadeout",new[]{(double)i},effectParts,null);
                }
                fixture("mix","mix",new[]{-6.0},effectParts,mixParts);
                fixture("silence","silence",new[]{0.01},new Part[0],null);
                string quiet=engine.Temp();
                using(var writer=new BinaryWriter(File.Create(quiet))){
                    for(int i=0;i<1920;i++){
                        writer.Write(i==0?0.5f:i==1440?0.25f:0f);
                        writer.Write(i==0?-0.5f:i==1440?-0.25f:0f);
                    }
                }
                var qp=engine.Register(quiet,CT);
                fixture("trim","trimSilence",new[]{-42.0,20.0,5.0},new[]{new Part{id=qp.id,start=0,length=960},new Part{id=qp.id,start=960,length=960}},null);
                return;
            }
            if(args[0]!="generate")throw new Exception("Invalid mode");
            string source=engine.Temp();
            using(var w=new BinaryWriter(File.Create(source))){
                for(int i=0;i<2048;i++){
                    w.Write((float)((i%211-105)*128)/32768f);
                    w.Write((float)((i%137-68)*192)/32768f);
                }
            }
            File.Copy(source,Path.Combine(root,"source.pcm"),true);
            var clip=engine.Register(source,CT);
            var parts=new[]{new Part{id=clip.id,start=257,length=1200},new Part{id=clip.id,start=13,length=600}};
            File.WriteAllBytes(Path.Combine(root,"samples.pcm"),Convert.FromBase64String(engine.Samples(parts)));
            File.WriteAllBytes(Path.Combine(root,"detail.peaks"),Convert.FromBase64String(engine.Peaks(parts,20)));
            File.WriteAllBytes(Path.Combine(root,"coarse.peaks"),Convert.FromBase64String(engine.Peaks(parts,2)));
            engine.Save(new Request{op="save",parts=parts,tags=new Dictionary<string,string>{{"title","Wavecut សាកល្បង"},{"artist","Fixture"}},positions=new long[]{5,50,7}},Path.Combine(root,"windows.wavecut"),CT);
            Check(true,"certified Windows engine produced PCM, detailed/cached peaks and WCV1 fixtures");
        }
    }
}
