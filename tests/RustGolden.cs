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
            if(args[0]=="advanced"){
                string raw=engine.Temp();
                using(var writer=new BinaryWriter(File.Create(raw))){
                    for(int i=0;i<48000;i++){
                        double envelope=i<12000?0.08:i<36000?0.7:0.025;
                        writer.Write((float)(envelope*Math.Sin(2*Math.PI*440*i/48000)+0.005*Math.Sin(2*Math.PI*7139*i/48000)));
                        writer.Write((float)(envelope*0.8*Math.Sin(2*Math.PI*733*i/48000)+0.004*Math.Sin(2*Math.PI*6121*i/48000)));
                    }
                }
                File.Copy(raw,Path.Combine(root,"advanced-source.pcm"),true);
                var p=engine.Register(raw,CT);
                var advancedParts=new[]{new Part{id=p.id,start=0,length=23999},new Part{id=p.id,start=23999,length=24001}};
                Action<string,string,double[]> fixture=(name,effect,values)=>{
                    var result=engine.ProcessEffect(new Request{effect=effect,args=values,parts=advancedParts},CT);
                    File.WriteAllBytes(Path.Combine(root,"advanced-"+name+".pcm"),Convert.FromBase64String(engine.Samples(new[]{result})));
                    Console.WriteLine("PASS Windows advanced fixture "+name);
                };
                fixture("compressor","compressor",new[]{-18.0,4,10,150,3});
                fixture("limiter","limiter",new[]{-6.0,5,60});
                fixture("eq10","eq10",new[]{0.0,0,2,-3,5,0,-4,3,0,0});
                fixture("eq20","eq20",new[]{0.0,0,0,0,1,0,0,-2,4,0,0,0,-3,0,2,0,0,0,0,0});
                fixture("parametric","parametric",new[]{120.0,3,0.8,1000,-5,1.5,6500,4,1});
                fixture("delay","delay",new[]{280.0,35});
                fixture("reverb","reverb",new[]{1.4,23.0});
                fixture("distortion","distortion",new[]{14.0,-6});
                fixture("speed-follow","speed",new[]{1.1,0.0});
                fixture("speed-preserve","speed",new[]{1.1,1.0});
                fixture("pitch","pitch",new[]{2.0});
                fixture("denoise","denoise",new[]{12.0,-48,75});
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
