using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;

namespace Wavecut {
public sealed partial class Engine {
    // Xiph RNNoise 0.2 takes 10 ms of mono PCM per call, in 16-bit amplitude units.
    // This pinned build delays output by two frames. Pad the input and discard
    // that latency once per selection, even when it spans several edits.
    const int Chunk=480, Delay=2*Chunk, Batch=Chunk*40;
    sealed class Denoiser : IDisposable {
        const DllImportSearchPath Paths=DllImportSearchPath.AssemblyDirectory|DllImportSearchPath.System32;
        [DefaultDllImportSearchPaths(Paths),DllImport("rnnoise.dll",CallingConvention=CallingConvention.Cdecl)]
        static extern int rnnoise_get_frame_size();
        [DefaultDllImportSearchPaths(Paths),DllImport("rnnoise.dll",CallingConvention=CallingConvention.Cdecl)]
        static extern IntPtr rnnoise_create(IntPtr model);
        [DefaultDllImportSearchPaths(Paths),DllImport("rnnoise.dll",CallingConvention=CallingConvention.Cdecl)]
        static extern float rnnoise_process_frame(IntPtr state,[Out] float[] output,[In] float[] input);
        [DefaultDllImportSearchPaths(Paths),DllImport("rnnoise.dll",CallingConvention=CallingConvention.Cdecl)]
        static extern void rnnoise_destroy(IntPtr state);
        readonly IntPtr state;
        readonly float[] dry=new float[Delay],input=new float[Chunk],output=new float[Chunk];
        int head;
        public Denoiser() {
            if(rnnoise_get_frame_size()!=Chunk)throw new InvalidDataException("This version of RNNoise is incompatible with Wavecut.");
            state=rnnoise_create(IntPtr.Zero);
            if(state==IntPtr.Zero)throw new InvalidOperationException("Unable to initialize the RNNoise model.");
        }
        public void Dispose(){rnnoise_destroy(state);}
        public void Process(float[] audio,int channel,int count,float mix,CancellationToken ct) {
            for(int k=0;k<count;k+=Chunk){
                ct.ThrowIfCancellationRequested();
                for(int i=0;i<Chunk;i++){
                    int p=(i+k)*2+channel;
                    float sample=audio[p];
                    if(float.IsNaN(sample)||float.IsInfinity(sample))sample=0;
                    input[i]=Math.Max(-32768,Math.Min(32767,sample*32768));
                    audio[p]=dry[head+i];
                    dry[head+i]=sample;
                }
                head=(head+Chunk)%Delay;
                rnnoise_process_frame(state,output,input);
                for(int i=0;i<Chunk;i++){
                    int p=(i+k)*2+channel;
                    audio[p]=(1-mix)*audio[p]+mix*output[i]/32768;
                }
            }
        }
    }
    void CleanVoice(Part[] parts,string dest,double percent,CancellationToken ct,IProgress<int> progress) {
        long frames=Size(parts);
        if(frames<1||percent<0||percent>100)throw new InvalidDataException("Select audio and a strength between 0 and 100 percent.");
        float mix=(float)(percent/100);
        var buffer=new byte[Batch*Frame];
        var audio=new float[Batch*2];
        long processed=0;int filled=0,last=-1;
        try {
            using(var left=new Denoiser())
            using(var right=new Denoiser())
            using(var stream=File.Create(dest)){
                Action<int> render=count=>{
                    Buffer.BlockCopy(buffer,0,audio,0,count*Frame);
                    Parallel.Invoke(new ParallelOptions{CancellationToken=ct},
                        ()=>left.Process(audio,0,count,mix,ct),()=>right.Process(audio,1,count,mix,ct));
                    int skip=(int)Math.Max(0,Delay-processed);
                    int write=(int)Math.Min(count-skip,frames+Delay-processed-skip);
                    if(write>0){
                        Buffer.BlockCopy(audio,skip*Frame,buffer,0,write*Frame);
                        stream.Write(buffer,0,write*Frame);
                    }
                    processed+=count;filled=0;
                    int pct=(int)Math.Min(99,processed*100/(frames+Delay));
                    if(progress!=null&&pct!=last)progress.Report(last=pct);
                };
                foreach(var p in parts)using(var src=File.OpenRead(Get(p).file)){
                    src.Position=p.start*Frame;
                    for(long remain=p.length*Frame;remain>0;){
                        ct.ThrowIfCancellationRequested();
                        int bytes=src.Read(buffer,filled,(int)Math.Min(buffer.Length-filled,remain));
                        if(bytes==0)throw new EndOfStreamException("The audio clip is incomplete.");
                        remain-=bytes;filled+=bytes;
                        if(filled==buffer.Length)render(Batch);
                    }
                }
                while(processed<frames+Delay){
                    int count=(int)Math.Min(Batch,((frames+Delay-processed+Chunk-1)/Chunk)*Chunk);
                    Array.Clear(buffer,filled,count*Frame-filled);
                    render(count);
                }
                if(stream.Length!=frames*Frame)throw new InvalidDataException("Unexpected voice cleanup duration.");
            }
        } catch(DllNotFoundException ex){
            throw new InvalidOperationException("RNNoise requires rnnoise.dll next to Wavecut.exe and the Microsoft Visual C++ x64 runtime. Restore these files or use manual noise reduction.",ex);
        }
    }
}
}
