using System;
using System.IO;
using System.Threading;
using Wavecut;

// Generate independent reference PCM with the unchanged Windows production code.
public static class VoiceGolden {
    const int Rate = 48000;
    static readonly CancellationToken Token = CancellationToken.None;

    static byte[] Read(Engine engine, Part part) {
        var bytes = new byte[checked((int)part.length * 8)];
        for (int i = 0; i < part.length; i += 5 * Rate) {
            var chunk = new Part { id = part.id, start = part.start + i, length = Math.Min(5 * Rate, part.length - i) };
            var data = Convert.FromBase64String(engine.Samples(new[] { chunk }));
            Buffer.BlockCopy(data, 0, bytes, i * 8, data.Length);
        }
        return bytes;
    }

    static Part Store(Engine engine, string root, string name, float[] values) {
        var data = new byte[values.Length * 4];
        Buffer.BlockCopy(values, 0, data, 0, data.Length);
        string path = engine.Temp();
        File.WriteAllBytes(path, data);
        File.WriteAllBytes(Path.Combine(root, name + ".pcm"), data);
        return engine.Register(path, Token);
    }

    static void Render(Engine engine, string root, string name, double percent, params Part[] parts) {
        var result = engine.ProcessEffect(new Request {
            parts = parts, effect = "rnnoise", args = new[] { percent }
        }, Token);
        if (result.length != Engine.Size(parts)) throw new InvalidDataException("Duration " + name);
        File.WriteAllBytes(Path.Combine(root, name + ".pcm"), Read(engine, result));
        Console.WriteLine("PASS Windows voice fixture " + name + " frames=" + result.length);
    }

    public static void Main(string[] args) {
        string root = Directory.CreateDirectory(args[0]).FullName;
        using (var e = new Engine(root, Path.GetFullPath("deps/ffmpeg.exe"))) {
            var raw = Read(e, e.Import(Path.GetFullPath("app/Practice.flac"), Token).part);
            var speech = new float[raw.Length / 4 + 6 * Rate];
            Buffer.BlockCopy(raw, 0, speech, 3 * Rate * 4, raw.Length);
            Store(e, root, "speech", speech);
            var noisy = new float[speech.Length];
            var rng = new Random(5285);
            for (int i = 0; i < speech.Length; i++)
                noisy[i] = (float)(speech[i] + .01 * Math.Sqrt(3) * (2 * rng.NextDouble() - 1));
            var src = Store(e, root, "noisy", noisy);
            Render(e, root, "full", 100, src);
            var a = new Part { id = src.id, start = 72013, length = 19507 };
            var b = new Part { id = src.id, start = 113111, length = 92368 };
            Render(e, root, "mix", 37.5, a, b);
            Render(e, root, "dry", 0, a, b);
            foreach (int n in new[] { 1, 479, 480, 481, 19199, 19200, 19201 })
                Render(e, root, "edge-" + n, 100, new Part { id = src.id, start = 96000, length = n });
            for (int ch = 0; ch < 2; ch++) {
                var isolated = new float[Rate * 2];
                for (int i = 0; i < Rate; i++)
                    isolated[2 * i + ch] = speech[2 * (i + 2 * Rate)];
                var side = Store(e, root, "input-" + ch, isolated);
                Render(e, root, "side-" + ch, 100, side);
            }
        }
    }
}
