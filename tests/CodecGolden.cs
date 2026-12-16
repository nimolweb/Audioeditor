using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using Wavecut;

public static class CodecGolden {
    static readonly CancellationToken Token = CancellationToken.None;
    const string Title = "Wave \"Test\" សាកល្បង";
    static void VerifyText(Document doc, string format) {
        if (format == "mp3" && (!doc.tags.ContainsKey("title") || doc.tags["title"] != Title))
            throw new InvalidDataException("Lost quoted Unicode title");
    }
    public static void Main(string[] args) {
        string dir = Directory.CreateDirectory(args[1]).FullName;
        using (var e = new Engine(dir, Path.GetFullPath("deps/ffmpeg.exe"))) {
            if (args[0] == "verify") {
                foreach (string store in new[] { "memory", "disk" }) {
                    foreach (string format in Engine.Formats) {
                        string stem = Path.Combine(dir, store + "-" + format);
                        var doc = e.Import(stem + "." + (format == "wav24" ? "wav" : format), Token);
                        VerifyText(doc, format);
                        if (e.Samples(new[] { doc.part }) != Convert.ToBase64String(File.ReadAllBytes(stem + ".pcm")))
                            throw new InvalidDataException("Rust export diverged on reopen " + stem);
                        Console.WriteLine("PASS codec C# reopens " + store + " " + format);
                    }
                }
                return;
            }
            if (args[0] != "generate") throw new ArgumentException();
            var source = e.Import(Path.GetFullPath("app/Practice.flac"), Token).part;
            var selection = new[] { new Part { id = source.id, start = 48000, length = 144000 } };
            File.WriteAllBytes(Path.Combine(dir, "source.pcm"), Convert.FromBase64String(e.Samples(selection)));
            var tags = new Dictionary<string, string> { { "title", Title }, { "artist", "Wavecut" } };
            foreach (string format in Engine.Formats) {
                string path = Path.Combine(dir, "original-" + format + "." + (format == "wav24" ? "wav" : format));
                e.Save(new Request { op = "export", parts = selection, format = format, rate = format == "opus" ? 48000 : 44100,
                    channels = 2, bitrate = 192, tags = tags }, path, Token);
                var doc = e.Import(path, Token);
                VerifyText(doc, format);
                File.WriteAllBytes(Path.Combine(dir, "ref-" + format + ".pcm"), Convert.FromBase64String(e.Samples(new[] { doc.part })));
                Console.WriteLine("PASS codec Windows fixture " + format);
            }
        }
    }
}
