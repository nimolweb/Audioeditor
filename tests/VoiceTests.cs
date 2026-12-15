using System;
using System.IO;
using System.Linq;
using System.Threading;
using Wavecut;
class VoiceTests {
    const int Rate=48000;
    static readonly CancellationToken ct=CancellationToken.None;
    static void Check(bool ok,string msg){if(!ok)throw new Exception(msg);Console.WriteLine("PASS "+msg);}
    static float[] Read(Engine engine, Part p){
        var samples=new float[p.length*2];
        for(int offset=0;offset<p.length;offset+=Rate*5){
            var part=new Part{id=p.id,start=p.start+offset,length=Math.Min(Rate*5,p.length-offset)};
            byte[] b=Convert.FromBase64String(engine.Samples(new[]{part}));
            Buffer.BlockCopy(b,0,samples,offset*8,b.Length);
        }
        return samples;
    }
    static double Rms(float[] data,int offset,int length){
        double total=0;
        for(int i=offset*2;i<(offset+length)*2;i++)total+=data[i]*data[i];
        return Math.Sqrt(total/length/2);
    }
    static double Db(double v){return 20*Math.Log10(v+1e-15);}
    static Part Run(Engine e, double amount,params Part[] pieces) {
        return e.ProcessEffect(new Request{parts=pieces,effect="rnnoise",args=new double[]{amount}},ct);
    }
    static void Main(string[] args) {
        var dir=Directory.CreateDirectory(args[0]).FullName;
        using(var e=new Engine(dir,Path.GetFullPath("deps/ffmpeg.exe"))){
            var raw=e.Import(Path.GetFullPath("app/Practice.flac"),ct).part;
            var voice=new float[(raw.length+Rate*3)*2];
            Array.Copy(Read(e,raw),0,voice,3*Rate,raw.length*2);
            int frames=voice.Length/2;
            var rand=new Random(5285);
            var noisy=voice.Select(v=>(float)(v+.01*Math.Sqrt(3)*(2*rand.NextDouble()-1))).ToArray();
            var bytes=new byte[noisy.Length*4];Buffer.BlockCopy(noisy,0,bytes,0,bytes.Length);
            var src=e.Temp();File.WriteAllBytes(src,bytes);
            var input=e.Register(src,ct);
            var cleaned=Run(e,100,input);
            Check(cleaned.length==frames,"Full duration "+frames+" frames");
            var output=Read(e,cleaned);
            Check(output.All(x=>!float.IsNaN(x)&&!float.IsInfinity(x)),"Valid stereo PCM");
            int tail=frames-5*Rate/4;
            double drop=Db(Rms(noisy,tail,Rate)/Rms(output,tail,Rate));
            Check(drop>10,"Noise in the final pause reduced by "+drop.ToString("F2")+" dB");
            double sum=0;int count=0;
            for(int i=0;i<frames-4800;i+=4800){
                double refLevel=Rms(voice,i,4800);
                if(Db(refLevel)<-26)continue;
                sum+=Db(Rms(output,i,4800)/refLevel);count++;
            }
            Check(count>20&&Math.Abs(sum/count)<4,"Mean speech level change "+(sum/count).ToString("F2")+" dB across "+count+" voiced blocks");
            int lag=0;double best=double.MinValue;
            for(int offset=-1400;offset<=1400;offset++){
                double corr=0;
                for(int i=80000;i<230000;i+=13)corr+=voice[2*i]*output[2*(i+offset)];
                if(corr>best){lag=offset;best=corr;}
            }
            Check(Math.Abs(lag)<3,"Speech timing shift "+lag+" samples");
            Part a=new Part{id=input.id,length=19507},b=new Part{id=input.id,start=19507,length=92368};
            var partial=Read(e,Run(e,100,a,b));
            Check(partial.Take(210000).SequenceEqual(output.Take(210000)),"Frame state continues across irregular clip boundaries");
            Check(Read(e,Run(e,0,a,b)).SequenceEqual(noisy.Take(partial.Length)),"Dry mix aligns exactly with processed signal");
            foreach(int n in new[]{1,479,480,481,19199,19200,19201}){
                var part=new Part{id=input.id,length=n};
                Check(Run(e,100,part).length==n,"Exact length for "+n+" frames");
            }
            var leftOnly=new float[Rate*2];
            for(int i=0;i<Rate;i++)leftOnly[2*i]=voice[2*(i+Rate*2)];
            var mono=new byte[leftOnly.Length*4];Buffer.BlockCopy(leftOnly,0,mono,0,mono.Length);
            string path=e.Temp();File.WriteAllBytes(path,mono);
            var sides=Read(e,Run(e,100,e.Register(path,ct)));
            Check(sides.Where((v,i)=>i%2==1).All(v=>v==0)&&sides.Max()>.01,"No stereo channel bleed");
            using(var source=new CancellationTokenSource()){
                source.Cancel();
                try{e.ProcessEffect(new Request{effect="rnnoise",parts=new[]{input}},source.Token);throw new Exception("Cancel failed");}
                catch(OperationCanceledException){Console.WriteLine("PASS Cancel");}
            }
            foreach(var clip in new[]{input,cleaned}){
                string wav=Path.Combine(dir,clip==input?"Before.wav":"RNNoise.wav");
                e.Save(new Request{op="export",parts=new[]{clip},format="wav",rate=Rate,channels=2},wav,ct);
                Check(e.Import(wav,ct).part.length==frames,"Reopened "+Path.GetFileName(wav));
            }
        }
    }
}
