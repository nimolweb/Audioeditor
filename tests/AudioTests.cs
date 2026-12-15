using System;
using System.IO;
using System.Threading;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading.Tasks;
using System.Collections.Generic;
using Wavecut;
public class AudioTests{
    static void Check(bool test,string label){
        if(!test)throw new Exception(label);
        Console.WriteLine("PASS "+label);
    }
    static double Rms(string encoded){
        byte[] bytes=Convert.FromBase64String(encoded);
        if(bytes.Length==0||bytes.Length%4!=0)throw new Exception("Invalid PCM length");
        float[] samples=new float[bytes.Length/4];
        Buffer.BlockCopy(bytes,0,samples,0,bytes.Length);
        double sum=0;
        foreach(float sample in samples){
            if(float.IsNaN(sample)||float.IsInfinity(sample))throw new Exception("Non-finite PCM sample");
            sum+=(double)sample*sample;
        }
        return Math.Sqrt(sum/samples.Length);
    }
    public static void Main(){
        var ct=CancellationToken.None;
        using(var engine=new Engine("work",Path.GetFullPath("deps/ffmpeg.exe"))){
            var original=engine.Import(Path.GetFullPath("app/Practice.flac"),ct);
            var part=new Part{id=original.part.id,length=Engine.Rate*3,start=Engine.Rate};
            var parts=new[]{part};
            var src=engine.Samples(parts);
            Check(src.Length>10000,"three-second range");
            double referenceRms=Rms(src);
            Check(referenceRms>0.001&&referenceRms<1,"finite non-silent source PCM");
            // Serve only our bundled spoken test clip, on loopback only.
            var listener=new TcpListener(IPAddress.Loopback,0);listener.Start();
            try {
                var port=((IPEndPoint)listener.LocalEndpoint).Port;
                var server=Task.Run(()=>{
                    using(var client=listener.AcceptTcpClient())
                    using(var stream=client.GetStream()){
                        var lines=new StreamReader(stream);
                        while(!string.IsNullOrEmpty(lines.ReadLine())){}
                        byte[] bytes=File.ReadAllBytes("app/Practice.flac");
                        byte[] headers=Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: audio/flac\r\nContent-Length: "+bytes.Length+"\r\nConnection: close\r\n\r\n");
                        stream.Write(headers,0,headers.Length);stream.Write(bytes,0,bytes.Length);
                    }
                });
                var linked=engine.ImportUrl("http://127.0.0.1:"+port+"/demo.flac",ct);
                server.Wait();
                Check(linked.name=="demo.flac"&&linked.part.length==original.part.length,"direct URL import of local practice clip");
            }finally{listener.Stop();}
            var tags=new Dictionary<string,string>{{"title","Wave \"Test\" សាកល្បង"},{"artist","Wavecut"}};
            foreach(string fmt in Engine.Formats){
                var output=Path.GetFullPath("work/sample."+(fmt=="wav24"?"24.wav":fmt));
                var r=new Request{op="export",parts=parts,format=fmt,rate=fmt=="opus"?48000:44100,channels=2,bitrate=192,tags=tags};
                engine.Save(r,output,ct);
                var check=engine.Import(output,ct);
                Check(Math.Abs(check.part.length-part.length)<2200,fmt+" roundtrip, frames "+check.part.length);
                double rms=Rms(engine.Samples(new[]{check.part}));
                Check(rms>referenceRms*0.25&&rms<referenceRms*2,fmt+" finite non-silent roundtrip PCM");
                if(fmt=="mp3")Check(check.tags.ContainsKey("title")&&check.tags["title"]==tags["title"],"MP3 Unicode and quote escaping");
            }
            var session=Path.GetFullPath("work/check.wavecut");
            engine.Save(new Request{op="save",parts=parts,tags=tags,positions=new long[]{123,456,321}},session,ct);
            var reopened=engine.Import(session,ct);
            Check(reopened.positions[2]==321&&reopened.tags["title"]==tags["title"]&&engine.Samples(new[]{reopened.part})==src,"session bit-exact audio, selection, cursor and tags");
            var effect=new Request{op="effect",parts=parts,effect="reverse"};
            var reversed=engine.ProcessEffect(effect,ct);effect.parts=new[]{reversed};
            Check(engine.Samples(new[]{engine.ProcessEffect(effect,ct)})==src,"reverse twice");
            effect.effect="normalize";effect.args=new[]{-3.0};
            var samples=Convert.FromBase64String(engine.Samples(new[]{engine.ProcessEffect(effect,ct)}));
            float[] a=new float[samples.Length/4];Buffer.BlockCopy(samples,0,a,0,samples.Length);
            Check(Math.Abs(a.Max(v=>Math.Abs(v))-Math.Pow(10,-.15))<.0001,"peak normalization to -3 dB");
            var cts=new CancellationTokenSource();cts.Cancel();
            try {engine.Save(new Request{op="save",parts=parts},session,cts.Token);throw new Exception("cancel failed");}catch(OperationCanceledException){}
            Check(engine.Import(session,ct).tags["title"]==tags["title"],"cancel preserves existing file");
        }
    }
}
