//! The renderer can name audio clips, never filesystem locations.
use serde::Deserialize;
use serde_json::Value;
use wavecut_audio_core::{AudioFormat, CodecTags};

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Slice {
    pub id: u32,
    pub start: u64,
    pub length: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Status { Dirty, Clean }

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub enum Op {
    Ready {},
    CheckRecovery {},
    Recover {},
    ForgetRecovery {},
    ClearSnapshot {},
    Snapshot { parts: Vec<Slice>, tags: CodecTags, positions: [u64;3] },
    State { name: Option<String>, data: Status },
    Cancel {},
    UpdateInfo {},
    Release { keep: Vec<u32> },
    Pcm { parts: Vec<Slice> },
    Peaks { parts: Vec<Slice>, width: u32 },
    RecStart {},
    RecBlock { data: String, #[serde(default)] batch: bool },
    RecCancel {},
    RecFinish {},
    Effect {
        effect: String, args: Vec<f64>, parts: Vec<Slice>,
        #[serde(default)] mix: Vec<Slice>,
    },
    Demo {},
    Open {},
    OpenTracks {},
    DropTracks { grant: u32 },
    Startup {},
    Drop { grant: u32 },
    Save { parts: Vec<Slice>, name: String, tags: CodecTags, positions: [u64; 3] },
    Export {
        parts: Vec<Slice>, name: String, tags: CodecTags,
        format: String, rate: u32, channels: u8, bitrate: u32,
        #[serde(default)] preview: bool,
        #[serde(rename = "maxBytes")] max_bytes: Option<u64>,
    },
}

impl Op {
    pub fn job(&self) -> bool {
        matches!(self, Self::Snapshot { .. } | Self::Recover {} | Self::RecFinish {} | Self::Effect { .. } | Self::Demo {} |
            Self::Open {} | Self::OpenTracks {} | Self::DropTracks { .. } | Self::Startup {} | Self::Drop { .. } | Self::Save { .. } | Self::Export { .. })
    }

    pub fn parse(message: &str) -> Result<(Option<u32>, Self), &'static str> {
        const INVALID: &str = "Invalid desktop request.";
        if message.len() > 4 * 1024 * 1024 {
            return Err("Request too large.");
        }
        let mut value: Value = serde_json::from_str(message).map_err(|_| INVALID)?;
        let seq = match value.as_object_mut().ok_or(INVALID)?.remove("seq") {
            None => None,
            Some(v) => Some(v.as_u64().filter(|n| (1..=i32::MAX as u64).contains(n))
                .ok_or(INVALID)? as u32),
        };
        let op: Op = serde_json::from_value(value).map_err(|_| INVALID)?;
        if seq.is_none() != matches!(op, Self::Cancel {} | Self::Release { .. } | Self::State { .. }) {
            return Err(INVALID);
        }
        Ok((seq, op))
    }
}

pub fn format(key: &str) -> Option<(AudioFormat, &'static str)> {
    use AudioFormat::*;
    Some(match key {
        "wav" => (Wav16, "wav"), "wav24" => (Wav24, "wav"),
        "mp3" => (Mp3, "mp3"), "flac" => (Flac, "flac"),
        "m4a" => (M4a, "m4a"), "ogg" => (Ogg, "ogg"), "opus" => (Opus, "opus"),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strict_wire_contract() {
        for invalid in [
            r#"{"op":"shot","seq":1}"#, r#"{"op":"compact","seq":2}"#,
            r#"{"op":"done"}"#, r#"{"op":"open","seq":1,"path":"a.wav"}"#,
            r#"{"op":"open","seq":0}"#, r#"{"op":"open","seq":2147483648}"#,
            r#"{"op":"drop","seq":1,"grant":"a.wav"}"#, r#"{"op":"url","seq":1}"#,
            r#"{"op":"effect","effect":"gain","args":[],"parts":[]}"#,
            r#"{"op":"cancel","seq":1}"#, r#"{"op":"release","keep":[],"seq":1}"#,
            r#"{"op":"pcm","seq":1,"parts":[{"id":1,"start":-1,"length":0}]}"#,
            r#"{"op":"ready","seq":1,"other":true}"#,
        ] {
            assert!(Op::parse(invalid).is_err(), "{invalid}");
        }
        assert!(Op::parse(r#"{"op":"state","name":null,"data":"clean"}"#).is_ok());
        assert!(Op::parse(r#"{"op":"recStart","seq":1}"#).is_ok());
        assert!(Op::parse(&"x".repeat(4 * 1024 * 1024 + 1)).is_err());
    }
}
