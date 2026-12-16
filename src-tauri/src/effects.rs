//! Convert the existing editor's effect keys and ordered control values to DSP types.
use wavecut_audio_core::{
    AdvancedEffect as A, AudioError::InvalidEffect, AudioResult, BasicEffect as B, EqBand, FadeCurve,
};

#[derive(Debug)]
pub enum Effect {
    Basic(B),
    Advanced(A),
    Voice(f64),
}

fn curve(n: f64) -> AudioResult<FadeCurve> {
    match n {
        0.0 => Ok(FadeCurve::Linear),
        1.0 => Ok(FadeCurve::Smooth),
        2.0 => Ok(FadeCurve::Exponential),
        _ => Err(InvalidEffect),
    }
}

pub fn parse(key: &str, args: &[f64]) -> AudioResult<Effect> {
    use Effect::*;
    if !args.iter().all(|v| v.is_finite()) {
        return Err(InvalidEffect);
    }
    let effect = match (key, args) {
        ("gain", &[db]) => Basic(B::Gain(db)),
        ("normalize", &[db]) => Basic(B::Normalize(db)),
        ("fadein", &[n]) => Basic(B::FadeIn(curve(n)?)),
        ("fadeout", &[n]) => Basic(B::FadeOut(curve(n)?)),
        ("mute", []) => Basic(B::Mute),
        ("reverse", []) => Basic(B::Reverse),
        ("invert", []) => Basic(B::Invert),
        ("swap", []) => Basic(B::Swap),
        ("mono", []) => Basic(B::Mono),
        ("left", []) => Basic(B::Left),
        ("right", []) => Basic(B::Right),
        ("mix", &[db]) => Basic(B::Mix(db)),
        ("silence", &[s]) => Basic(B::Silence(s)),
        ("trimSilence", &[threshold_db, minimum_ms, keep_ms]) => Basic(B::TrimSilence {
            threshold_db, minimum_ms, keep_ms,
        }),
        ("compressor", &[threshold_db, ratio, attack_ms, release_ms, makeup_db]) =>
            Advanced(A::Compressor { threshold_db, ratio, attack_ms, release_ms, makeup_db }),
        ("limiter", &[ceiling_db, attack_ms, release_ms]) =>
            Advanced(A::Limiter { ceiling_db, attack_ms, release_ms }),
        ("eq10", a) => Advanced(A::Eq10(a.try_into().map_err(|_| InvalidEffect)?)),
        ("eq20", a) => Advanced(A::Eq20(a.try_into().map_err(|_| InvalidEffect)?)),
        ("parametric", a) if a.len() == 9 => Advanced(A::Parametric(std::array::from_fn(|i| {
            EqBand { hz: a[3*i], gain_db: a[3*i+1], q: a[3*i+2] }
        }))),
        ("delay", &[ms, amount]) => Advanced(A::Delay { ms, amount }),
        ("reverb", &[seconds, amount]) => Advanced(A::Reverb { seconds, amount }),
        ("distortion", &[drive_db, output_db]) => Advanced(A::Distortion { drive_db, output_db }),
        ("speed", &[factor, mode]) if mode == 0.0 || mode == 1.0 =>
            Advanced(A::Speed { factor, preserve_pitch: mode == 1.0 }),
        ("pitch", &[semitones]) => Advanced(A::Pitch { semitones }),
        ("denoise", &[reduction_db, floor_db, low_cut_hz]) =>
            Advanced(A::Denoise { reduction_db, floor_db, low_cut_hz }),
        ("rnnoise", &[percent]) if (1.0..=100.0).contains(&percent) => Voice(percent),
        _ => return Err(InvalidEffect),
    };
    if let Advanced(a) = effect {
        a.validate()?;
    }
    // Basic parameters are range-checked by PcmStore::apply_basic before rendering.
    Ok(effect)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_editor_controls() {
        assert!(matches!(parse("fadeout", &[2.0]), Ok(Effect::Basic(B::FadeOut(FadeCurve::Exponential)))));
        assert!(matches!(parse("speed", &[1.2, 1.0]), Ok(Effect::Advanced(A::Speed { preserve_pitch: true, .. }))));
        assert!(parse("eq20", &[1.0; 20]).is_ok());
        assert!(parse("parametric", &[120., 1., 0.9, 1000., 0., 1., 6500., -5., 2.]).is_ok());
    }

    #[test]
    fn rejects_untyped_or_malformed_parameters() {
        for (key, args) in [
            ("custom", &[][..]), ("reverse", &[1.]), ("gain", &[f64::NAN]),
            ("eq20", &[0.; 19]), ("fadein", &[0.5]), ("speed", &[1., 2.]),
            ("delay", &[2001., 1.]), ("rnnoise", &[101.]), ("rnnoise", &[]),
        ] {
            assert!(parse(key, args).is_err(), "{key}");
        }
    }
}
