//! Restricted JSON grammar for WCV1 metadata, not a general JSON parser.
//! Rejects unknown fields, duplicate fields/keys, nested values outside the schema,
//! invalid UTF-8/escapes, fractional/negative positions and overlong strings.
use crate::{AudioError,AudioResult,MAX_HEADER_BYTES};
use std::collections::BTreeMap;
const MAX_TAGS:usize=64;
const MAX_KEY:usize=128;
const MAX_VALUE:usize=16_384;
#[derive(Debug,Clone,Default,PartialEq,Eq)]
pub struct SessionMetadata {pub tags:BTreeMap<String,String>,pub positions:Option<[u64;3]>}
fn valid_text(s:&str,max:usize)->bool{s.len()<=max&&!s.contains('\0')}
impl SessionMetadata {
    pub fn validate(&self,frames:u64)->AudioResult<()> {
        if self.tags.len()>MAX_TAGS||self.tags.iter().any(|(k,v)|k.is_empty()||!valid_text(k,MAX_KEY)||!valid_text(v,MAX_VALUE)){return Err(AudioError::Session);}
        if let Some([a,b,c])=self.positions {if a>b||b>frames||c>frames{return Err(AudioError::Session);}}
        Ok(())
    }
    pub fn parse(text:&str,frames:u64)->AudioResult<Self>{
        if text.len()>MAX_HEADER_BYTES{return Err(AudioError::Session);}
        let mut p=Parser{text,at:0};
        let mut result=Self::default();let mut seen=0u8;
        p.take(b'{')?;
        if !p.eat(b'}'){
            loop {
                let key=p.string(32)?;p.take(b':')?;
                let bit=match key.as_str(){
                    "tags"=>{result.tags=p.tags()?;1},
                    "positions"=>{result.positions=p.positions()?;2},
                    // Legacy Document serializes these fields as null. Name is inert.
                    "name"=>{if !p.null(){p.string(MAX_VALUE)?;}4},
                    "part"=>{if !p.null(){return Err(AudioError::Session);}8},
                    _=>return Err(AudioError::Session),
                };
                if seen&bit!=0{return Err(AudioError::Session);}seen|=bit;
                if p.eat(b'}'){break;}p.take(b',')?;
            }
        }
        p.ws();if p.at!=text.len(){return Err(AudioError::Session);}
        result.validate(frames)?;Ok(result)
    }
    pub fn encode(&self,frames:u64)->AudioResult<String>{
        self.validate(frames)?;
        let mut out=String::from("{\"name\":null,\"part\":null,\"tags\":{");
        for (i,(k,v)) in self.tags.iter().enumerate(){
            if i>0{out.push(',');}quote(&mut out,k);out.push(':');quote(&mut out,v);
            if out.len()>MAX_HEADER_BYTES{return Err(AudioError::Session);}
        }
        out.push_str("},\"positions\":");
        if let Some([a,b,c])=self.positions{out.push_str(&format!("[{},{},{}]",a,b,c));}else{out.push_str("null");}
        out.push('}');
        if out.len()>MAX_HEADER_BYTES{return Err(AudioError::Session);}Ok(out)
    }
}
fn quote(out:&mut String,s:&str){
    out.push('"');
    for c in s.chars(){match c{
        '"'=>out.push_str("\\\""),'\\'=>out.push_str("\\\\"),
        c if (c as u32)<32=>out.push_str(&format!("\\u{:04x}",c as u32)),
        c=>out.push(c)
    }}
    out.push('"');
}
struct Parser<'a>{text:&'a str,at:usize}
impl Parser<'_>{
    fn ws(&mut self){while matches!(self.text.as_bytes().get(self.at),Some(b' '|b'\n'|b'\r'|b'\t')){self.at+=1;}}
    fn eat(&mut self,b:u8)->bool{self.ws();if self.text.as_bytes().get(self.at)==Some(&b){self.at+=1;true}else{false}}
    fn take(&mut self,b:u8)->AudioResult<()>{if self.eat(b){Ok(())}else{Err(AudioError::Session)}}
    fn byte(&mut self)->AudioResult<u8>{let b=*self.text.as_bytes().get(self.at).ok_or(AudioError::Session)?;self.at+=1;Ok(b)}
    fn null(&mut self)->bool{self.ws();if self.text.as_bytes()[self.at..].starts_with(b"null"){self.at+=4;true}else{false}}
    fn hex4(&mut self)->AudioResult<u32>{
        let mut value=0;
        for _ in 0..4{let b=self.byte()?;value=value*16+match b{b'0'..=b'9'=>(b-b'0') as u32,b'a'..=b'f'=>(b-b'a'+10) as u32,b'A'..=b'F'=>(b-b'A'+10) as u32,_=>return Err(AudioError::Session)};}
        Ok(value)
    }
    fn string(&mut self,max:usize)->AudioResult<String>{
        self.take(b'"')?;let mut out=String::new();
        loop{
            let b=self.byte()?;
            let c=match b{
                b'"'=>break,
                b'\\'=>match self.byte()?{
                    b'"'=>'"',b'\\'=>'\\',b'/'=>'/',b'b'=>'\u{8}',b'f'=>'\u{c}',b'n'=>'\n',b'r'=>'\r',b't'=>'\t',
                    b'u'=>{
                        let mut v=self.hex4()?;
                        if (0xd800..=0xdbff).contains(&v){
                            if self.byte()?!=b'\\'||self.byte()?!=b'u'{return Err(AudioError::Session);}
                            let low=self.hex4()?;if !(0xdc00..=0xdfff).contains(&low){return Err(AudioError::Session);}
                            v=0x10000+(v-0xd800)*1024+(low-0xdc00);
                        }
                        char::from_u32(v).ok_or(AudioError::Session)?
                    },
                    _=>return Err(AudioError::Session)
                },
                0..=31=>return Err(AudioError::Session),
                32..=127=>b as char,
                _=>{self.at-=1;let c=self.text.get(self.at..).and_then(|s|s.chars().next()).ok_or(AudioError::Session)?;self.at+=c.len_utf8();c}
            };
            if c=='\0'||out.len()+c.len_utf8()>max{return Err(AudioError::Session);}out.push(c);
        }
        Ok(out)
    }
    fn number(&mut self)->AudioResult<u64>{
        self.ws();let start=self.at;
        while matches!(self.text.as_bytes().get(self.at),Some(b'0'..=b'9')){self.at+=1;if self.at-start>20{return Err(AudioError::Session);}}
        let s=&self.text[start..self.at];
        if s.is_empty()||(s.len()>1&&s.starts_with('0')){return Err(AudioError::Session);}
        s.parse().map_err(|_|AudioError::Session)
    }
    fn positions(&mut self)->AudioResult<Option<[u64;3]>>{
        if self.null(){return Ok(None);}
        self.take(b'[')?;let a=self.number()?;self.take(b',')?;let b=self.number()?;self.take(b',')?;let c=self.number()?;self.take(b']')?;Ok(Some([a,b,c]))
    }
    fn tags(&mut self)->AudioResult<BTreeMap<String,String>>{
        let mut tags=BTreeMap::new();if self.null(){return Ok(tags);}
        self.take(b'{')?;if self.eat(b'}'){return Ok(tags);}
        loop{
            let k=self.string(MAX_KEY)?;self.take(b':')?;let v=self.string(MAX_VALUE)?;
            if k.is_empty()||tags.len()>=MAX_TAGS||tags.insert(k,v).is_some(){return Err(AudioError::Session);}
            if self.eat(b'}'){break;}self.take(b',')?;
        }
        Ok(tags)
    }
}
