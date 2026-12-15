class Capture extends AudioWorkletProcessor {
  constructor(){
    super();this.count=0;this.buffer=new Float32Array(16384);this.done=false;
    this.port.onmessage=()=>{this.done=true;this.send();this.port.postMessage(null);};
  }
  send(){
    if(!this.count)return;
    let block=this.buffer.slice(0,this.count).buffer;
    this.port.postMessage(block,[block]);this.count=0;
  }
  process(inputs){
    if(this.done)return false;
    const [l,r=l]=inputs[0];
    if(l)for(let i=0;i<l.length;i++){
      this.buffer[this.count++]=l[i];this.buffer[this.count++]=r[i];
      if(this.count===this.buffer.length)this.send();
    }
    return true;
  }
}
registerProcessor('capture',Capture);
