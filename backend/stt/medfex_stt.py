import argparse
import json
import sys
import wave


def probe():
    result = {"fasterWhisper": False, "sileroVad": False, "deepFilterNet": False}
    try:
        import faster_whisper
        result["fasterWhisper"] = True
    except Exception:
        pass
    try:
        import silero_vad
        result["sileroVad"] = True
    except Exception:
        pass
    try:
        import df.enhance
        result["deepFilterNet"] = True
    except Exception:
        pass
    print(json.dumps(result))
    return 0


def read_wav_int16(path):
    with wave.open(path, "rb") as handle:
        frames = handle.readframes(handle.getnframes())
        params = handle.getparams()
    return frames, params


def write_wav_int16(path, raw, params):
    with wave.open(path, "wb") as handle:
        handle.setnchannels(params.nchannels)
        handle.setsampwidth(params.sampwidth)
        handle.setframerate(params.framerate)
        handle.writeframes(raw)


def denoise_with_deepfilter(input_path, output_path):
    from df.enhance import enhance, init_df
    from df.io import load_audio, write_audio

    model, df_state, _ = init_df()
    audio, _ = load_audio(input_path, sr=df_state.sr())
    enhanced = enhance(model, df_state, audio)
    write_audio(output_path, enhanced, sr=df_state.sr())


def load_silero_model():
    from silero_vad import load_silero_vad

    for kwargs in (
        {"onnx_provider": "CPUExecutionProvider"},
        {"onnx": True},
        {},
    ):
        try:
            return load_silero_vad(**kwargs)
        except TypeError:
            continue
    return load_silero_vad()


def preprocess(args):
    info = {"vadMode": "none", "denoised": False, "speechFound": None, "segments": 0}
    source = args.input
    if args.denoise:
        try:
            denoise_with_deepfilter(args.input, args.output)
            info["denoised"] = True
            source = args.output
        except Exception as err:
            print(f"deepfilternet no disponible: {err}", file=sys.stderr)
    try:
        import numpy as np
        from silero_vad import get_speech_timestamps

        raw, params = read_wav_int16(source)
        samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
        model = load_silero_model()
        timestamps = get_speech_timestamps(samples, model, sampling_rate=16000)
        info["vadMode"] = "silero"
        info["segments"] = len(timestamps)
        if not timestamps:
            info["speechFound"] = False
            if source != args.output:
                write_wav_int16(args.output, raw, params)
            print(json.dumps(info))
            return 0
        info["speechFound"] = True
        pad = int(0.3 * 16000)
        start = max(0, int(timestamps[0]["start"]) - pad)
        end = min(len(samples), int(timestamps[-1]["end"]) + pad)
        trimmed = (samples[start:end] * 32768.0).clip(-32768, 32767).astype(np.int16)
        write_wav_int16(args.output, trimmed.tobytes(), params)
    except Exception as err:
        print(f"silero vad no disponible: {err}", file=sys.stderr)
        if source != args.output:
            raw, params = read_wav_int16(source)
            write_wav_int16(args.output, raw, params)
        elif args.output != args.input:
            raw, params = read_wav_int16(args.input)
            write_wav_int16(args.output, raw, params)
    print(json.dumps(info))
    return 0


def transcribe(args):
    from faster_whisper import WhisperModel

    model = WhisperModel(
        args.model,
        device="cpu",
        compute_type="int8",
        download_root=args.download_root or None,
    )
    import numpy as np

    raw, _params = read_wav_int16(args.input)
    samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    segments, info = model.transcribe(
        samples,
        language=args.lang or None,
        beam_size=1,
        best_of=1,
        condition_on_previous_text=False,
        vad_filter=True,
        vad_parameters={"threshold": 0.5, "min_silence_duration_ms": 500},
    )
    text = " ".join(segment.text.strip() for segment in segments).strip()
    print(json.dumps({"text": text, "language": getattr(info, "language", args.lang), "engine": "faster-whisper"}))
    return 0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["probe", "preprocess", "transcribe"])
    parser.add_argument("--input", default="")
    parser.add_argument("--output", default="")
    parser.add_argument("--model", default="small")
    parser.add_argument("--lang", default="es")
    parser.add_argument("--download-root", default="")
    parser.add_argument("--denoise", action="store_true")
    args = parser.parse_args()
    if args.mode == "probe":
        return probe()
    if args.mode == "preprocess":
        return preprocess(args)
    return transcribe(args)


if __name__ == "__main__":
    raise SystemExit(main())
