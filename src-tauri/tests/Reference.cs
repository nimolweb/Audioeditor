// Compiled together with the preserved C# engine in the Windows test job.
using System;
using System.IO;
using System.Threading;
using System.Collections.Generic;
using Wavecut;
class Reference {
    static void Main() {
        var ct = CancellationToken.None;
        var root = Path.GetFullPath("target/desktop-check");
        var cases = Json.New().Deserialize<Dictionary<string,Request>>(
            File.ReadAllText(Path.Combine(root, "requests.json")));
        var target = Directory.CreateDirectory(Path.Combine(root, "reference")).FullName;
        using (var engine = new Engine(root, Path.GetFullPath("target/debug/runtime/ffmpeg.exe"))) {
            var speech = engine.Import(Path.GetFullPath("../app/Practice.flac"), ct).part;
            string raw = engine.Temp();
            File.Copy(Path.Combine(root, "calibration.pcm"), raw);
            var calibration = engine.Register(raw, ct);
            var silence = engine.ProcessEffect(new Request {
                effect="silence", parts=new Part[0], args=new double[]{1}
            }, ct);
            var clips = new[]{speech, calibration, silence};
            foreach (var pair in cases) {
                var r = pair.Value;
                foreach (var list in new[]{r.parts, r.mix ?? new Part[0]})
                    foreach (var p in list) p.id=clips[int.Parse(p.id)-1].id;
                var result = engine.ProcessEffect(r, ct);
                File.WriteAllBytes(Path.Combine(target, pair.Key+".pcm"),
                    Convert.FromBase64String(engine.Samples(new[]{result})));
            }
        }
    }
}
