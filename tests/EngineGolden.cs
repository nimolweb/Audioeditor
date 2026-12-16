using System;
using System.IO;
using System.Threading;
using Wavecut;

// Exercise one complete edit in the unchanged engine. Read back the Rust
// sessions and exports separately so a bad codec cannot mask a DSP mismatch.
public static class EngineGolden {
    static readonly CancellationToken Token = CancellationToken.None;
    static Part Effect(Engine e, Part[] input, string op, params double[] args) {
        return e.ProcessEffect(new Request { effect = op, args = args, parts = input }, Token);
    }
    public static void Main(string[] args) {
        string dir = Path.GetFullPath(args[1]);
        using (var e = new Engine(dir, Path.GetFullPath("deps/ffmpeg.exe"))) {
            if (args[0] == "generate") {
                var source = e.Import(Path.Combine(dir, "original-flac.flac"), Token).part;
                var edits = new[] {
                    new Part { id = source.id, start = 50000, length = 66559 },
                    new Part { id = source.id, start = 206, length = 38017 }
                };
                var basic = Effect(e, edits, "invert");
                var eq = Effect(e, new[] { basic }, "eq10", 0, 0, 2, -3, 5, 0, -4, 3, 0, 0);
                var comp = Effect(e, new[] { eq }, "compressor", -18, 4, 10, 150, 3);
                var clean = Effect(e, new[] { comp }, "rnnoise", 72.5);
                if (clean.length != 104576) throw new InvalidDataException("Reference duration");
                File.WriteAllBytes(Path.Combine(dir, "engine-reference.pcm"),
                    Convert.FromBase64String(e.Samples(new[] { clean })));
                return;
            }
            if (args[0] != "verify") throw new ArgumentException();
            foreach (string backend in new[] { "memory", "disk" }) {
                string stem = Path.Combine(dir, "pipeline-" + backend);
                var doc = e.Import(stem + ".wavecut", Token);
                var wav = e.Import(stem + ".wav", Token);
                if (doc.positions.Length != 3 || doc.positions[0] != 19 || doc.positions[1] != 100000 ||
                    doc.positions[2] != 480 || doc.tags["title"] != "Wave \"Test\" សាកល្បង" ||
                    wav.tags["title"] != doc.tags["title"] || wav.tags["artist"] != "Wavecut" ||
                    doc.part.length != 104576 || wav.part.length != doc.part.length ||
                    e.Samples(new[] { doc.part }) != Convert.ToBase64String(File.ReadAllBytes(stem + ".pcm")) ||
                    e.Samples(new[] { wav.part }) != Convert.ToBase64String(File.ReadAllBytes(stem + "-wav.pcm")))
                    throw new InvalidDataException("Pipeline readback " + backend);
                Console.WriteLine("PASS pipeline original engine reopens session and WAV " + backend);
            }
        }
    }
}
