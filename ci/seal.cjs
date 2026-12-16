'use strict';
// The repository is public. Send only sealed development builds to the
// short-lived CI artifact store. The private recipient key stays off GitHub.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=process.argv[2];
const publicKey=fs.readFileSync(path.join(__dirname,'recipient.pem'));
const names=fs.readdirSync(root).filter(n=>/\.(msi|dmg|zip)$/.test(n)).sort();
if(!names.length) throw Error('Missing package');
fs.mkdirSync('sealed',{recursive:true});
for (const name of names) {
  const data=fs.readFileSync(path.join(root,name));
  const digest=crypto.createHash('sha256').update(data).digest('hex');
  console.log('PACKAGE SHA256',digest,name,data.length);
  const key=crypto.randomBytes(32),iv=crypto.randomBytes(12);
  const wrap=crypto.publicEncrypt({key:publicKey,oaepHash:'sha256'},key);
  const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(name));
  const output=Buffer.concat([wrap,iv,cipher.update(data),cipher.final(),cipher.getAuthTag()]);
  fs.writeFileSync(path.join('sealed',name+'.sealed'),output);
}
