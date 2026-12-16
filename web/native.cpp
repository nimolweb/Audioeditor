// Interleaved float32 in and out. Only the host allocates the input/output buffers.
#include <algorithm>
#include <cmath>
#include <vector>
#include "rnnoise.h"
#include "rubberband-c.h"

extern "C" int voice(const float* input, int n, float* output, float strength) {
  if(n < 1 || rnnoise_get_frame_size()!=480 || !(strength>0 && strength<=1)) return 0;
  for(int ch=0; ch<2; ++ch) {
    auto *state=rnnoise_create(nullptr);
    if(!state) return 0;
    float dry[480], wet[480];
    for(int i=0; i<n+960; i+=480) {
      for(int k=0;k<480;k++)
        dry[k]=i+k<n?std::clamp(input[2*(i+k)+ch]*32768.f,-32768.f,32767.f):0.f;
      rnnoise_process_frame(state,wet,dry);
      if(i>=960) for(int k=0;k<480 && i+k-960<n;k++) {
        int idx=2*(i+k-960)+ch;
        output[idx]=(1-strength)*input[idx]+strength*(wet[k]/32768.f);
      }
    }
    rnnoise_destroy(state);
  }
  return n;
}

extern "C" int stretch(const float* input, int n, float* output, int capacity, double time, double pitch) {
  if(n<1 || !(time>=0.25 && time<=4 && pitch>=0.5 && pitch<=2)) return 0;
  auto state=rubberband_new(48000,2,RubberBandOptionProcessRealTime,time,pitch);
  if(!state) return 0;
  int block=rubberband_get_samples_required(state);
  if(block<=0 || block>65536){rubberband_delete(state);return 0;}
  std::vector<float> l(block),r(block);
  float* channels[]={l.data(),r.data()};
  int pos=0;
  for(int j=0;j<n;j+=block) {
    int len=std::min(block,n-j);
    for(int i=0;i<len;i++) {l[i]=input[(i+j)*2];r[i]=input[(i+j)*2+1];}
    rubberband_process(state,channels,len,j+len==n);
    while(rubberband_available(state)>0) {
      int got=rubberband_retrieve(state,channels,std::min(block,rubberband_available(state)));
      if(got<=0 || got>capacity-pos) {rubberband_delete(state);return 0;}
      for(int k=0;k<got;k++){output[2*pos]=l[k];output[2*pos+1]=r[k];++pos;}
    }
  }
  rubberband_delete(state);
  return pos;
}
