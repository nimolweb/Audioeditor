// One encoder per isolated export worker. Use fixed buffers for 20 ms frames.
#include <emscripten.h>
#include <opus.h>

static OpusEncoder *encoder;
static float samples[960 * 2];
static unsigned char packet[4000];

EM_JS(void, expose, (float *pcm, unsigned char *out), {
    Module['pcm'] = HEAPF32.subarray(pcm >> 2, (pcm >> 2) + 1920);
    Module['packet'] = HEAPU8.subarray(out, out + 4000);
});

EMSCRIPTEN_KEEPALIVE int start_encoder(int channels, int bitrate) {
    int err = 0, skip = 0;
    if (encoder || (channels != 1 && channels != 2)) return -1;
    encoder = opus_encoder_create(48000, channels, OPUS_APPLICATION_AUDIO, &err);
    if (!encoder || err != OPUS_OK ||
        opus_encoder_ctl(encoder, OPUS_SET_BITRATE(bitrate)) != OPUS_OK ||
        opus_encoder_ctl(encoder, OPUS_GET_LOOKAHEAD(&skip)) != OPUS_OK) return -1;
    expose(samples, packet);
    return skip;
}

EMSCRIPTEN_KEEPALIVE int write_frame(void) {
    if (!encoder) return -1;
    return opus_encode_float(encoder, samples, 960, packet, sizeof(packet));
}
