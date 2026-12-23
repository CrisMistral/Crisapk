"""VideoBot · Escucha el sonido y apunta cada palabra con su momento (para los subtítulos).

Uso: python transcribir.py voz.wav palabras.json [modelo] [idioma]
Usa faster-whisper en el procesador (int8). Si no se dice idioma, lo detecta.
No imprime nada: lo que dice el vídeo no debe aparecer en los registros públicos.
"""
import json
import sys
import wave

import numpy as np
from faster_whisper import WhisperModel


def leer_wav(ruta):
    """WAV 16 kHz mono 16 bits (lo prepara FFmpeg) → muestras float32. Así no hace falta
    PyAV, que cambia a menudo y a veces no encaja con faster-whisper."""
    with wave.open(ruta, "rb") as w:
        if w.getframerate() != 16000 or w.getnchannels() != 1 or w.getsampwidth() != 2:
            raise ValueError("se esperaba WAV 16 kHz mono 16 bits")
        datos = w.readframes(w.getnframes())
    return np.frombuffer(datos, dtype=np.int16).astype(np.float32) / 32768.0


def main():
    wav, salida = sys.argv[1], sys.argv[2]
    modelo = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else "small"
    idioma = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] else None
    m = WhisperModel(modelo, device="cpu", compute_type="int8")
    segmentos, info = m.transcribe(
        leer_wav(wav),
        language=idioma,
        word_timestamps=True,
        vad_filter=True,
        beam_size=5,
        condition_on_previous_text=False,
    )
    palabras = []
    for s in segmentos:
        for w in s.words or []:
            palabras.append({"t0": round(w.start, 3), "t1": round(w.end, 3), "w": w.word})
    with open(salida, "w", encoding="utf-8") as f:
        json.dump({"idioma": info.language, "palabras": palabras}, f, ensure_ascii=False)


if __name__ == "__main__":
    main()
