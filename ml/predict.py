"""Quick CLI test for the exported Brahmi ONNX classifier.

Usage:
    ml/.venv/Scripts/python ml/predict.py "path/to/glyph.png"
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort

from preprocessing import pil_to_tensor_array, preprocess_glyph


def softmax(x: np.ndarray) -> np.ndarray:
    e = np.exp(x - np.max(x))
    return e / e.sum()


def predict_image(image_path: Path, model_path: Path, labels_path: Path, img_size: int = 64, top_k: int = 3):
    labels = json.loads(labels_path.read_text(encoding="utf-8"))
    session = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])

    gray = preprocess_glyph(image_path, img_size=img_size)
    tensor = pil_to_tensor_array(gray)[np.newaxis, :, :, :].astype(np.float32)

    t0 = time.perf_counter()
    logits = session.run(["logits"], {"input": tensor})[0][0]
    latency_ms = (time.perf_counter() - t0) * 1000.0

    probs = softmax(logits)
    top_indices = np.argsort(probs)[::-1][:top_k]
    predictions = [
        {
            "folder": labels[int(i)]["folder"],
            "phonetic": labels[int(i)]["phonetic"],
            "sinhala": labels[int(i)]["sinhala"],
            "confidence": round(float(probs[int(i)]) * 100.0, 2),
        }
        for i in top_indices
    ]
    return predictions, latency_ms


def main() -> None:
    parser = argparse.ArgumentParser(description="Run ONNX inference on a Brahmi character image.")
    parser.add_argument("image", type=str, help="Path to a character image.")
    parser.add_argument("--model", type=str, default="ml/artifacts/brahmi_classifier.onnx")
    parser.add_argument("--labels", type=str, default="ml/artifacts/labels.json")
    parser.add_argument("--img-size", type=int, default=64)
    args = parser.parse_args()

    preds, ms = predict_image(Path(args.image), Path(args.model), Path(args.labels), img_size=args.img_size)
    print(f"Inference time: {ms:.2f} ms")
    for rank, p in enumerate(preds, 1):
        print(f"  #{rank}: {p['folder']}  ({p['confidence']:.2f}%)")


if __name__ == "__main__":
    main()
